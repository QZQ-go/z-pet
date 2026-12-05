#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAssetSource } from './asset-source.mjs';
import {
  expectedAssets,
  fileNameOf,
  looksLikeArtifactName,
} from './gitea-release.mjs';
import { verifyMinisign } from './minisign.mjs';
import {
  assertChannelVersion,
  collectReleaseAssets,
  inspectMacDmgPayload,
  loadReleasePlan,
  normaliseHttpsUrl,
  sha256Bytes,
} from './release-plan.mjs';
import {
  redactChannelUrl,
  stageChannel,
  upload,
} from './publish-update-channel.mjs';

/**
 * Publishes one planned release in the only order that cannot hand a client a
 * manifest pointing at bytes that are not there yet:
 *
 *   verify local assets -> store the version and its assets -> anonymous
 *   download of every asset -> publish the download index -> atomically replace
 *   the static feed -> anonymous readback of the feed and its packages.
 *
 * Where the bytes live is the asset source's business (see `asset-source.mjs`).
 * The store and the static feed are separate systems, so a release can be
 * public while the announcement is still the previous version. That state is
 * recoverable: a re-run reuses assets that hash-match and continues from the
 * feed step. Assets are never overwritten with different bytes, so a correction
 * is a new version, not a retry of an old one.
 */

export function usage() {
  return [
    'Usage: node ops/release/publish-release.mjs --plan <release-plan.json> [options]',
    '',
    'Options:',
    '  --artifact-dir <dir>       override the plan artifact directory',
    '  --allow-partial-platforms  test channel only; stable always needs both platforms',
    '  --check-anonymous          read-only preflight of every enabled source',
    '  --skip-feed                publish the release but leave the announcement untouched',
    '  --receipt <file>           receipt path (default local/release/receipts/)',
    '  --updater-config <file>    shipped tauri.conf.json that carries the updater key',
    '  --apply                    perform external writes; without it everything is a dry run',
    '',
    'Dry run by default. --apply needs the credentials the plan names in the environment:',
    'the token for a gitea source, the access key pair for an oss source.',
  ].join('\n');
}

function parseArgs(argv) {
  const values = { flags: new Set() };
  const flags = new Set(['apply', 'allow-partial-platforms', 'check-anonymous', 'skip-feed', 'help', 'h']);
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('--')) throw new Error(`unexpected argument: ${argument}`);
    const key = argument.slice(2);
    if (flags.has(key)) {
      if (key === 'help' || key === 'h') {
        console.log(usage());
        process.exit(0);
      }
      values.flags.add(key);
      continue;
    }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for --${key}`);
    values[key] = value;
    index += 1;
  }
  if (!values.plan) throw new Error('missing required option --plan');
  return values;
}

function phase(target, name, status, detail = null) {
  target.phases.push({ phase: name, status, at: new Date().toISOString(), detail });
}

/** Loads the updater public key from the configuration the candidate build ships. */
export function loadUpdaterKey(configPath = 'src-tauri/tauri.conf.json') {
  const resolved = path.resolve(configPath);
  if (!existsSync(resolved)) throw new Error(`updater configuration not found: ${resolved}`);
  const config = JSON.parse(readFileSync(resolved, 'utf8'));
  const updater = config?.plugins?.updater;
  const pubkey = updater?.pubkey;
  if (typeof pubkey !== 'string' || !pubkey.trim()) throw new Error('updater configuration carries no public key');
  const endpoints = Array.isArray(updater?.endpoints) ? updater.endpoints : [];
  return { pubkey: pubkey.trim(), endpoints, path: resolved };
}

/**
 * Refuses an artifact the client would reject. The digest list is not proof of
 * authenticity; the updater key is. This runs before any external call, so a
 * build that lost its signature never reaches the release page.
 */
export function assertArtifactSignature({ inventory, pubkey }) {
  const keyIds = new Set();
  for (const platform of inventory.platforms) {
    if (!platform.updater) continue;
    const bytes = readFileSync(platform.updater.path);
    const result = verifyMinisign({ pubkey, signature: platform.updater.signature, data: bytes });
    if (!result.ok) {
      throw new Error(`${platform.updater.name} does not verify against the updater key: ${result.message}`);
    }
    platform.updater.signatureKeyId = result.keyId;
    platform.updater.signatureAlgorithm = result.algorithm;
    keyIds.add(result.keyId);
  }
  if (keyIds.size > 1) throw new Error('release artifacts are signed by more than one updater key');
  return inventory;
}

/**
 * Downloads everything the way an anonymous user would: hash, signature and
 * embedded identity. A login page, a short-lived signed URL or a truncated
 * transfer has to fail here, before the announcement moves.
 *
 * `assetUrls` is the address each asset is published under, taken from the
 * provider rather than built from a guessed path pattern.
 */
export async function verifyAnonymousAssets({ reader, inventory, assetUrls, pubkey, receipt }) {
  const results = [];
  for (const platform of inventory.platforms) {
    for (const kind of ['installer', 'updater']) {
      const entry = platform[kind];
      if (!entry) continue;
      if (results.some((item) => item.name === entry.name)) continue;
      const url = assetUrls.get(entry.name);
      if (!url) throw new Error(`the release returned no download URL for ${entry.name}`);
      const { bytes, contentType } = await reader.download(url);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      if (sha256 !== entry.sha256) {
        throw new Error(`anonymous download of ${entry.name} does not match the staged bytes`);
      }
      if (kind === 'updater') {
        const verified = verifyMinisign({ pubkey, signature: entry.signature, data: bytes });
        if (!verified.ok) {
          throw new Error(`anonymous ${entry.name} does not verify against the updater key: ${verified.message}`);
        }
      }
      results.push({ name: entry.name, sha256, size: bytes.length, contentType, url });
    }
  }
  receipt.anonymousAssets = results;
  phase(receipt, 'anonymous-assets', 'verified', { count: results.length });
  return results;
}

/**
 * Reads the published manifest over the public network and re-downloads both
 * packages from the URLs it carries. A 200 on the manifest proves nothing: the
 * bytes behind the links are what a client will install.
 */
export async function verifyPublicFeed({ feedUrl, expected, reader, pubkey, receipt }) {
  const url = normaliseHttpsUrl(feedUrl, 'feed url');
  const manifest = await reader.json(url);
  if (manifest.version !== expected.version) {
    throw new Error(`${redactChannelUrl(url)} announces ${manifest.version}, expected ${expected.version}`);
  }
  const verified = [];
  for (const platform of expected.platforms) {
    const announced = manifest.platforms?.[platform.key];
    if (!announced) throw new Error(`the published feed has no ${platform.key} package`);
    const name = fileNameOf(announced.url);
    if (looksLikeArtifactName(name) && name !== platform.updater.name) {
      throw new Error(`the published feed points ${platform.key} at ${name}, expected ${platform.updater.name}`);
    }
    const { bytes } = await reader.download(announced.url);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== platform.updater.sha256) {
      throw new Error(`the published ${name || platform.key} package does not match the verified release asset`);
    }
    const signature = verifyMinisign({ pubkey, signature: announced.signature, data: bytes });
    if (!signature.ok) {
      throw new Error(`the published feed signature for ${name || platform.key} is invalid: ${signature.message}`);
    }
    verified.push({ platform: platform.key, name, sha256, url: announced.url });
  }
  receipt.anonymousFeed = { url: redactChannelUrl(url), version: manifest.version, packages: verified };
  phase(receipt, 'anonymous-feed', 'verified', { version: manifest.version });
  return { manifest, verified };
}

function receiptPath(plan, options) {
  if (options.receipt) return path.resolve(options.receipt);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.resolve('local/release/receipts', `${plan.version}-${stamp}.json`);
}

function feedArtifacts(inventory, assetUrls) {
  return inventory.platforms
    .filter((platform) => platform.updater)
    .map((platform) => ({
      key: platform.key,
      label: platform.label,
      artifact: platform.updater.sourceName,
      signature: `${platform.updater.sourceName}.sig`,
      canonical: () => platform.updater.name,
      sourceDir: path.dirname(platform.updater.path),
      url: assetUrls ? assetUrls.get(platform.updater.name) ?? null : null,
    }));
}

export async function runRelease({
  plan,
  planPath = null,
  options = { flags: new Set() },
  env = process.env,
  sourceFactory = createAssetSource,
  clientFactory = null,
  storeFactory = null,
  readerFactory = null,
  feedPublisher = { stageChannel, upload },
  stagingRoot = 'local/release/staging',
  log = console.log,
}) {
  const apply = options.flags.has('apply');
  const checkAnonymous = options.flags.has('check-anonymous');
  if (options.flags.has('allow-partial-platforms') && plan.channel === 'stable') {
    throw new Error('--allow-partial-platforms is only valid for the controlled test channel');
  }
  if (!apply && plan.channel === 'stable' && !plan.currentVersion) {
    throw new Error('the plan needs currentVersion so a stable announcement can prove the version moves forward');
  }
  const updaterKey = loadUpdaterKey(options['updater-config']);
  // The receipt belongs to the task the plan names. A publisher that stamped its
  // own history onto every run would misattribute migrations and rewrites.
  const receipt = {
    task: plan.task ?? null,
    rehearsal: plan.rehearsal,
    plan: planPath ? path.relative(process.cwd(), planPath) : null,
    version: plan.version,
    channel: plan.channel,
    sourceCommit: plan.sourceCommit,
    identifier: plan.identifier,
    apply,
    phases: [],
    sources: [],
    uncovered: ['building the candidate artifacts is out of this command (Pi runtime and managed Python are prepared by the build)'],
  };
  if (!apply) receipt.uncovered.push('no external write was performed (dry run)');

  let failure = null;
  try {
    const inventory = collectReleaseAssets({
      plan,
      artifactDir: options['artifact-dir'] ?? plan.artifactDir,
      allowPartialPlatforms: options.flags.has('allow-partial-platforms'),
      inspectMacDmg: inspectMacDmgPayload,
    });
    assertArtifactSignature({ inventory, pubkey: updaterKey.pubkey });
    receipt.local = {
      platforms: inventory.platforms.map((platform) => ({
        key: platform.key,
        installer: platform.installer?.name ?? null,
        updater: platform.updater.name,
        updaterSha256: platform.updater.sha256,
        signatureSha256: platform.updater.signatureSha256,
        signatureKeyId: platform.updater.signatureKeyId,
        identity: platform.identity,
      })),
      findings: inventory.findings,
    };
    receipt.updaterKey = {
      endpoints: updaterKey.endpoints,
      keyId: inventory.platforms[0]?.updater.signatureKeyId ?? null,
    };
    phase(receipt, 'local-inventory', 'verified', {
      platforms: inventory.platforms.length,
      checksummed: Object.keys(inventory.checksums).length,
    });
    log(`local assets verified for ${plan.version}: ${inventory.platforms.map((item) => item.key).join(', ')}`);

    const notes = plan.notesFile && existsSync(path.resolve(plan.notesFile))
      ? readFileSync(path.resolve(plan.notesFile), 'utf8').trim()
      : plan.notes;
    const assets = expectedAssets(inventory);

    for (const source of plan.enabledSources) {
      const sourceReceipt = {
        id: source.id,
        provider: source.provider,
        feedUrl: redactChannelUrl(source.feed.url),
        phases: [],
      };
      receipt.sources.push(sourceReceipt);
      const assetSource = sourceFactory({ source, plan, env, clientFactory, storeFactory, readerFactory });
      if (apply) assetSource.requireCredentials();

      if (checkAnonymous) {
        Object.assign(sourceReceipt, await assetSource.preflight({ version: plan.version, assets, inventory, receipt: sourceReceipt, log }));
        receipt.uncovered.push('the anonymous preflight reads only; upload, draft and publish behaviour is exercised by --apply');
      }

      if (apply || checkAnonymous) {
        await assetSource.ensureVersion({ plan, inventory, notes, apply, receipt: sourceReceipt });
      } else {
        assetSource.planVersion({ plan, receipt: sourceReceipt });
      }

      const { assetUrls } = await assetSource.ensureAssets({ plan, inventory, assets, notes, apply, receipt: sourceReceipt });
      if (!assetUrls) {
        receipt.uncovered.push(`${source.id}: package URLs exist only once the release does; --apply records the API values`);
      } else {
        sourceReceipt.assetUrls = Object.fromEntries([...assetUrls].map(([name, url]) => [name, redactChannelUrl(url)]));
      }

      if (apply) {
        await verifyAnonymousAssets({ reader: assetSource.reader, inventory, assetUrls, pubkey: updaterKey.pubkey, receipt: sourceReceipt });
        log('every release asset downloads anonymously with a matching digest and signature');
      }

      if (options.flags.has('skip-feed')) {
        receipt.uncovered.push(`${source.id}: --skip-feed left the announcement untouched, so the published release is not announced yet`);
        continue;
      }

      const staged = feedPublisher.stageChannel({
        version: plan.version,
        artifacts: feedArtifacts(inventory, assetUrls),
        feedBaseUrl: source.feed.url.replace(/\/latest\.json$/, ''),
        stagingDir: path.resolve(stagingRoot, plan.channel, plan.version, source.id),
        notes,
      });
      sourceReceipt.feed = {
        url: redactChannelUrl(source.feed.url),
        manifest: path.relative(process.cwd(), path.join(staged.stagingDir, 'latest.json')),
        manifestSha256: sha256Bytes(readFileSync(path.join(staged.stagingDir, 'latest.json'))),
        previousVersion: plan.currentVersion,
      };

      // The human index is written only after the anonymous readback above proved
      // every asset, and always before the feed: a page may list a release that
      // is not announced yet; a feed must never point at a release the page lacks.
      if (typeof assetSource.publishDownloadIndex === 'function') {
        await assetSource.publishDownloadIndex({ plan, inventory, notes, pubDate: staged.manifest.pub_date, apply, receipt: sourceReceipt });
      }

      if (!apply) {
        phase(sourceReceipt, 'feed-published', 'planned', { feed: redactChannelUrl(source.feed.url) });
        log(`dry run: staged manifest written to ${sourceReceipt.feed.manifest}`);
      } else {
        const published = feedPublisher.upload(
          staged.stagingDir,
          source.feed.ssh,
          source.feed.remoteDir,
          staged,
          plan.version,
          undefined,
          { previousVersion: plan.currentVersion },
        );
        phase(sourceReceipt, 'feed-published', published?.alreadyAnnounced ? 'already-announced' : 'published', {
          feed: redactChannelUrl(source.feed.url),
        });
        await verifyPublicFeed({
          feedUrl: source.feed.url,
          expected: inventory,
          reader: assetSource.reader,
          pubkey: updaterKey.pubkey,
          receipt: sourceReceipt,
        });
        log(`published and re-verified ${redactChannelUrl(source.feed.url)}`);
      }
    }
  } catch (error) {
    // A run that stopped short is evidence too: name the source, the code and the reason.
    failure = error;
    receipt.blocked = {
      source: receipt.sources.at(-1)?.id ?? null,
      code: typeof error?.code === 'string' ? error.code : null,
      error: error?.name && error.name !== 'Error' ? error.name : null,
      reason: error instanceof Error ? error.message : String(error),
    };
    throw error;
  } finally {
    for (const source of receipt.sources) receipt.phases.push(...source.phases);

    receipt.completedAt = new Date().toISOString();
    receipt.complete = receipt.sources.some((source) => source.anonymousFeed?.version === plan.version);
    const target = receiptPath(plan, options);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(receipt, null, 2)}\n`);
    receipt.receiptPath = path.relative(process.cwd(), target);
    if (failure && typeof failure === 'object') failure.receiptPath = receipt.receiptPath;
  }
  return receipt;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { plan, path: planPath } = loadReleasePlan(options.plan);
  assertChannelVersion(plan.channel, plan.version);
  const receipt = await runRelease({ plan, planPath, options });
  console.log('');
  for (const item of receipt.phases) {
    console.log(`  ${item.phase.padEnd(22)} ${item.status}`);
  }
  console.log(`receipt ${receipt.receiptPath}`);
  if (!receipt.apply) {
    console.log('');
    console.log('dry run: nothing was uploaded and no announcement moved. Re-run with --apply to publish.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    const code = typeof error?.code === 'string' ? ` (${error.code})` : '';
    console.error(`release publish blocked${code}: ${error instanceof Error ? error.message : String(error)}`);
    if (error?.receiptPath) console.error(`receipt ${error.receiptPath}`);
    console.error(usage());
    process.exitCode = 1;
  });
}
