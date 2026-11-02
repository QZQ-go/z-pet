#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  GiteaError,
  GiteaReleaseSource,
  assetUrlsFrom,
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
 *   verify local assets -> draft and upload -> draft completeness ->
 *   publish release -> anonymous download of every asset -> atomically replace
 *   the static feed -> anonymous readback of the feed and its packages.
 *
 * Gitea and the static feed are separate systems, so a release can be public
 * while the announcement is still the previous version. That state is
 * recoverable: a re-run reuses a release whose assets hash-match and continues
 * from the feed step. Assets are never overwritten with different bytes, so a
 * correction is a new version, not a retry of an old one.
 */

export function usage() {
  return [
    'Usage: node ops/release/publish-release.mjs --plan <release-plan.json> [options]',
    '',
    'Options:',
    '  --artifact-dir <dir>       override the plan artifact directory',
    '  --allow-partial-platforms  test channel only; stable always needs both platforms',
    '  --check-anonymous          read-only preflight against the live Gitea server',
    '  --skip-feed                publish the release but leave the announcement untouched',
    '  --receipt <file>           receipt path (default local/release/receipts/)',
    '  --updater-config <file>    shipped tauri.conf.json that carries the updater key',
    '  --apply                    perform external writes; without it everything is a dry run',
    '',
    'Dry run by default. --apply needs the token named by the plan source in the environment.',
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
 * Re-derives a draft's identity from the API before anything is uploaded. A tag
 * that gained a different release between two runs must not be mistaken for
 * ours just because the name looks familiar.
 */
export function assertReleaseIdentity({ release, plan, source, notes }) {
  if (release.tag_name !== source.gitea.tag) {
    throw new Error(`release ${release.id} carries tag ${release.tag_name}, the plan publishes ${source.gitea.tag}`);
  }
  if (Boolean(release.prerelease) !== plan.prerelease) {
    throw new Error(`release ${release.id} prerelease=${Boolean(release.prerelease)} does not match the ${plan.channel} channel`);
  }
  if (notes && typeof release.body === 'string' && release.body.trim() && release.body.trim() !== notes.trim()) {
    throw new Error(`release ${release.id} carries different release notes than the plan`);
  }
  return release;
}

/** Reuses an existing draft or creates one; a published release is only reused after hashing. */
export async function ensureRelease({ client, plan, source, notes, apply, receipt }) {
  const existing = await client.releaseByTag(source.gitea.tag);
  if (existing) {
    assertReleaseIdentity({ release: existing, plan, source, notes });
    if (existing.draft) {
      phase(receipt, 'gitea-release', 'reused-draft', { releaseId: existing.id });
    } else {
      phase(receipt, 'gitea-release', 'reused-published', { releaseId: existing.id });
    }
    return { release: existing, published: !existing.draft };
  }
  if (!apply) {
    phase(receipt, 'gitea-release', 'planned', { tag: source.gitea.tag });
    return { release: null, published: false };
  }
  const created = await client.createDraft({
    tag: source.gitea.tag,
    targetCommitish: source.gitea.targetCommitish,
    name: `${plan.identifier} ${plan.version}`,
    body: notes,
    prerelease: plan.prerelease,
  });
  phase(receipt, 'gitea-release', 'created', { releaseId: created.id });
  return { release: created, published: false };
}

/**
 * Uploads only what is missing. An existing name is reused only when its bytes
 * hash to the planned digest; different content stops the run instead of being
 * overwritten, because a published version's assets are immutable.
 */
export async function ensureReleaseAssets({ client, release, assets, apply, receipt }) {
  const stored = await client.listAssets(release.id);
  const byName = new Map(stored.map((asset) => [asset.name, asset]));
  const uploaded = [];
  const reused = [];
  for (const asset of assets) {
    const present = byName.get(asset.name);
    if (present) {
      if (present.size && present.size !== asset.size) {
        throw new Error(`asset ${asset.name} already exists with ${present.size} bytes, expected ${asset.size}`);
      }
      const hash = await client.storedAssetSha256(present);
      if (hash !== asset.sha256) {
        throw new Error(`asset ${asset.name} already exists with different content; a correction needs a new version`);
      }
      reused.push(asset.name);
      continue;
    }
    if (!apply) continue;
    await client.uploadAsset(release.id, { name: asset.name, filePath: asset.path });
    uploaded.push(asset.name);
  }
  receipt.assets = { uploaded, reused };
  const status = !apply ? 'planned' : uploaded.length === 0 ? 'reused' : 'uploaded';
  phase(receipt, 'gitea-assets', status, { uploaded, reused });
  return { uploaded, reused };
}

/** A release is only published once every planned asset is stored with the right size. */
export async function assertDraftComplete({ client, release, assets }) {
  const stored = await client.listAssets(release.id);
  const byName = new Map(stored.map((asset) => [asset.name, asset]));
  for (const asset of assets) {
    const present = byName.get(asset.name);
    if (!present) throw new Error(`release ${release.id} is missing ${asset.name}`);
    if (present.size && present.size !== asset.size) {
      throw new Error(`release ${release.id} stores ${asset.name} with ${present.size} bytes, expected ${asset.size}`);
    }
  }
  return stored;
}

/**
 * Downloads everything the way an anonymous user would: hash, signature and
 * embedded identity. A login page, a short-lived signed URL or a truncated
 * transfer has to fail here, before the announcement moves.
 *
 * `assetUrls` comes from the release API. Gitea serves attachments from
 * per-asset addresses, so the manifest has to carry the exact URL that was
 * published rather than one built from a guessed path pattern.
 */
export async function verifyAnonymousAssets({ client, inventory, assetUrls, pubkey, receipt }) {
  const results = [];
  for (const platform of inventory.platforms) {
    for (const kind of ['installer', 'updater']) {
      const entry = platform[kind];
      if (!entry) continue;
      if (results.some((item) => item.name === entry.name)) continue;
      const url = assetUrls.get(entry.name);
      if (!url) throw new Error(`the release returned no download URL for ${entry.name}`);
      const { bytes, contentType } = await client.anonymousDownload(url);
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
export async function verifyPublicFeed({ feedUrl, expected, client, pubkey, receipt }) {
  const url = normaliseHttpsUrl(feedUrl, 'feed url');
  const manifest = await client.anonymousJson(url);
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
    const { bytes } = await client.anonymousDownload(announced.url);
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

/** Predicted only for a source whose assets live in one static directory. */
export function sourceUrlsFromPlan(source, assets) {
  if (!source.assetBaseUrl) return null;
  return new Map(assets.map((asset) => [asset.name, `${source.assetBaseUrl}/${encodeURIComponent(asset.name)}`]));
}

function feedArtifacts(inventory, assetUrls = null) {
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
  clientFactory = null,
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
  const receipt = {
    task: 'ZP-2026-0161',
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

  for (const source of plan.enabledSources) {
    const sourceReceipt = {
      id: source.id,
      provider: source.provider,
      feedUrl: redactChannelUrl(source.feed.url),
      phases: [],
    };
    receipt.sources.push(sourceReceipt);
    const client = clientFactory
      ? clientFactory(source)
      : new GiteaReleaseSource({
        server: source.gitea.server,
        owner: source.gitea.owner,
        repo: source.gitea.repo,
        token: env[source.gitea.tokenEnv] ?? null,
        tokenEnv: source.gitea.tokenEnv,
      });
    if (apply && !client.authenticated) {
      throw new GiteaError('gitea-token-missing', `--apply needs the token in ${source.gitea.tokenEnv}`);
    }

    if (checkAnonymous) {
      sourceReceipt.serverVersion = await client.serverVersion();
      const repository = await client.anonymousRepository();
      sourceReceipt.public = repository?.private === false;
      const published = await client.releaseByTag(source.gitea.tag);
      sourceReceipt.existingRelease = published
        ? { id: published.id, draft: Boolean(published.draft), url: published.html_url }
        : null;
      log(`gitea ${source.gitea.owner}/${source.gitea.repo} ${sourceReceipt.serverVersion}: anonymous repository ${sourceReceipt.public ? 'readable' : 'blocked'}`);
      if (published && !published.draft) {
        const assets = await client.listAssets(published.id);
        const probe = assets[0];
        if (probe) {
          const { bytes, contentType } = await client.anonymousDownload(probe.browser_download_url);
          sourceReceipt.anonymousProbe = {
            name: probe.name,
            size: bytes.length,
            contentType,
            url: probe.browser_download_url,
          };
          log(`anonymous download of ${probe.name} returned ${bytes.length} bytes (${contentType || 'no content type'})`);
        }
      }
      receipt.uncovered.push('the anonymous preflight reads only; upload, draft and publish behaviour is exercised by --apply');
    }

    const queryRelease = apply || checkAnonymous;
    let releaseOutcome = { release: null, published: false };
    if (queryRelease) {
      releaseOutcome = await ensureRelease({ client, plan, source, notes, apply, receipt: sourceReceipt });
    } else {
      phase(sourceReceipt, 'gitea-release', 'planned', { tag: source.gitea.tag });
    }
    const { release, published } = releaseOutcome;
    const assets = expectedAssets(inventory);

    let workingRelease = release;
    let assetUrls = sourceUrlsFromPlan(source, assets);
    if (apply) {
      if (!workingRelease) throw new Error('no draft release was created');
      await ensureReleaseAssets({ client, release: workingRelease, assets, apply, receipt: sourceReceipt });
      await assertDraftComplete({ client, release: workingRelease, assets });
      phase(sourceReceipt, 'gitea-draft-complete', 'verified', { assets: assets.length });
      if (!published) {
        workingRelease = await client.publishRelease(workingRelease.id);
        phase(sourceReceipt, 'gitea-published', 'published', { releaseId: workingRelease.id });
        log(`release ${source.gitea.tag} is now public on ${source.gitea.owner}/${source.gitea.repo}`);
      } else {
        phase(sourceReceipt, 'gitea-published', 'reused', { releaseId: workingRelease.id });
      }
      if (!assetUrls) {
        assetUrls = assetUrlsFrom(
          workingRelease,
          await client.listAssets(workingRelease.id),
          source.gitea.server,
          assets.map((asset) => asset.name),
        );
      }
    }
    if (!assetUrls) {
      receipt.uncovered.push(`${source.id}: package URLs exist only once the release does; --apply records the API values`);
    } else {
      sourceReceipt.assetUrls = Object.fromEntries([...assetUrls].map(([name, url]) => [name, redactChannelUrl(url)]));
    }
    if (workingRelease) {
      sourceReceipt.release = {
        id: workingRelease.id,
        tag: workingRelease.tag_name,
        url: workingRelease.html_url ?? null,
        draft: Boolean(workingRelease.draft),
      };
    }

    if (apply) {
      await verifyAnonymousAssets({ client, inventory, assetUrls, pubkey: updaterKey.pubkey, receipt: sourceReceipt });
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
        client,
        pubkey: updaterKey.pubkey,
        receipt: sourceReceipt,
      });
      log(`published and re-verified ${redactChannelUrl(source.feed.url)}`);
    }
  }
  for (const source of receipt.sources) receipt.phases.push(...source.phases);

  receipt.completedAt = new Date().toISOString();
  receipt.complete = receipt.sources.some((source) => source.anonymousFeed?.version === plan.version);
  const target = receiptPath(plan, options);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(receipt, null, 2)}\n`);
  receipt.receiptPath = path.relative(process.cwd(), target);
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
    console.error(error instanceof GiteaError
      ? `release publish blocked (${error.code}): ${error.message}`
      : `release publish blocked: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  });
}
