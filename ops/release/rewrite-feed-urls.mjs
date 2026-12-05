#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAnonymousReader, sha256Bytes } from './anonymous-reader.mjs';
import { fileNameOf, looksLikeArtifactName } from './gitea-release.mjs';
import { verifyMinisign } from './minisign.mjs';
import {
  redactChannelUrl,
  rewriteManifest,
} from './publish-update-channel.mjs';
import { loadUpdaterKey } from './publish-release.mjs';
import {
  assetUrl,
  loadReleasePlan,
} from './release-plan.mjs';

/**
 * Moves the package URLs of the live feed onto the plan's OSS source while
 * announcing the same version.
 *
 * A release is protected by its version guard: the feed may only move to a
 * strictly newer version. A rewrite keeps the version, so it needs a different
 * guarantee. The operator states the SHA-256 of the live manifest the rewrite
 * was prepared against; the local run proves that every package at its new
 * address is byte for byte what the feed hands out today, and the remote script
 * re-checks the baseline hash under the publication lock before replacing the
 * manifest atomically. Anything else on the host, and the feed stays as it is.
 */

export function usage() {
  return [
    'Usage: node ops/release/rewrite-feed-urls.mjs --plan <release-plan.json>',
    '       --expect-manifest-sha256 <sha256 of the live manifest> [options]',
    '',
    'Options:',
    '  --updater-config <file>  shipped tauri.conf.json that carries the updater key',
    '  --receipt <file>         receipt path (default local/release/receipts/)',
    '  --apply                  replace the live manifest; without it nothing is written',
    '',
    'The plan needs an enabled oss source: its asset address rule decides where',
    'each package moves. The announced version, signatures, pub_date and notes',
    'stay exactly as they are.',
  ].join('\n');
}

function parseArgs(argv) {
  const values = { flags: new Set() };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('-')) throw new Error(`unexpected argument: ${argument}`);
    const key = argument.replace(/^-+/, '');
    if (key === 'help' || key === 'h') {
      console.log(usage());
      process.exit(0);
    }
    if (key === 'apply') {
      values.flags.add('apply');
      continue;
    }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for --${key}`);
    values[key] = value;
    index += 1;
  }
  if (!values.plan) throw new Error('missing required option --plan');
  const expected = String(values['expect-manifest-sha256'] ?? '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) {
    throw new Error('--expect-manifest-sha256 must be the SHA-256 of the live manifest this rewrite was prepared against');
  }
  values['expect-manifest-sha256'] = expected;
  return values;
}

/** The manifest with every platform's `url` moved onto the source; nothing else may differ. */
export function planRewrite({ manifest, source }) {
  const platforms = Object.keys(manifest?.platforms ?? {});
  if (!platforms.length) throw new Error('the live manifest lists no platforms');
  const moves = platforms.map((platform) => {
    const oldUrl = manifest.platforms[platform].url;
    const name = fileNameOf(oldUrl);
    if (!looksLikeArtifactName(name)) {
      throw new Error(`the live manifest's ${platform} address does not name a release file: ${oldUrl}`);
    }
    const newUrl = assetUrl(source, { version: manifest.version, name });
    return { platform, name, oldUrl, newUrl };
  });
  const named = new Set();
  for (const move of moves) {
    if (named.has(move.name)) throw new Error(`the live manifest points more than one platform at ${move.name}; a rewrite needs one package per platform`);
    named.add(move.name);
  }
  const next = structuredClone(manifest);
  for (const move of moves) next.platforms[move.platform].url = move.newUrl;
  const withoutUrls = (document) => {
    const copy = structuredClone(document);
    for (const entry of Object.values(copy.platforms)) delete entry.url;
    return JSON.stringify(copy);
  };
  if (withoutUrls(manifest) !== withoutUrls(next)) {
    throw new Error('the rewritten manifest differs from the live one beyond its package URLs');
  }
  return { next, moves };
}

export async function runRewrite({
  plan,
  planPath = null,
  options,
  reader,
  remote = rewriteManifest,
  log = console.log,
  stagingRoot = 'local/release/staging/rewrite',
  receiptRoot = 'local/release/receipts',
}) {
  const apply = options.flags.has('apply');
  const expected = String(options['expect-manifest-sha256']).toLowerCase();
  const source = plan.enabledSources.find((item) => item.provider === 'oss');
  if (!source) throw new Error('the plan needs an enabled oss source: a rewrite moves the package URLs onto it');
  const updaterKey = loadUpdaterKey(options['updater-config']);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const receipt = {
    task: plan.task ?? null,
    rehearsal: plan.rehearsal,
    plan: planPath ? path.relative(process.cwd(), planPath) : null,
    feedUrl: redactChannelUrl(source.feed.url),
    version: plan.version,
    apply,
    status: 'planned',
    phases: [],
  };
  const phase = (name, status, detail = null) => receipt.phases.push({ phase: name, status, at: new Date().toISOString(), detail });
  const target = options.receipt
    ? path.resolve(options.receipt)
    : path.resolve(receiptRoot, `${plan.version}-rewrite-${stamp}.json`);
  let step = 'live-baseline';
  try {
    // 1. The live manifest is exactly the one the operator prepared against.
    const live = await reader.download(source.feed.url);
    const oldHash = sha256Bytes(live.bytes);
    const manifest = JSON.parse(live.bytes.toString('utf8'));
    if (manifest.version !== plan.version) {
      throw new Error(`${receipt.feedUrl} announces ${manifest.version}; this rewrite is prepared for ${plan.version}`);
    }
    if (oldHash !== expected) {
      throw new Error(`${receipt.feedUrl} hashes to ${oldHash}, not the expected ${expected}; read it again and prepare the rewrite against the current manifest`);
    }
    receipt.oldManifestSha256 = oldHash;
    phase('live-baseline', 'verified', {
      sha256: oldHash,
      version: manifest.version,
      // Informational: whether a re-serialisation leaves every other byte as it is.
      roundTrips: `${JSON.stringify(manifest, null, 2)}\n` === live.bytes.toString('utf8'),
    });

    // 2. What the new addresses serve is what the feed hands out today, and it still verifies.
    step = 'package-equality';
    const { next, moves } = planRewrite({ manifest, source });
    const packages = [];
    for (const move of moves) {
      const [oldPackage, newPackage] = await Promise.all([reader.download(move.oldUrl), reader.download(move.newUrl)]);
      const oldSha256 = sha256Bytes(oldPackage.bytes);
      const sha256 = sha256Bytes(newPackage.bytes);
      if (oldSha256 !== sha256) {
        throw new Error(`${move.name} at ${move.newUrl} hashes to ${sha256}, while the live feed serves ${oldSha256}`);
      }
      const verified = verifyMinisign({ pubkey: updaterKey.pubkey, signature: manifest.platforms[move.platform].signature, data: newPackage.bytes });
      if (!verified.ok) {
        throw new Error(`${move.name} from ${move.newUrl} does not verify against the updater key: ${verified.message}`);
      }
      packages.push({ ...move, sha256, size: newPackage.bytes.length, keyId: verified.keyId });
    }
    receipt.packages = packages;
    phase('package-equality', 'verified', packages.map((item) => item.name));
    log('every package at its new address is byte for byte what the live feed serves, and verifies');

    // 3. The replacement, in the serialisation the feed has always been written with.
    step = 'feed-rewritten';
    const body = `${JSON.stringify(next, null, 2)}\n`;
    const newHash = sha256Bytes(Buffer.from(body, 'utf8'));
    receipt.newManifestSha256 = newHash;
    const stagingDir = path.resolve(stagingRoot, `${plan.version}-${stamp}`);
    mkdirSync(stagingDir, { recursive: true });
    const manifestFile = path.join(stagingDir, 'latest.json');
    writeFileSync(manifestFile, body);
    receipt.manifest = path.relative(process.cwd(), manifestFile);
    if (newHash === oldHash) {
      // The feed already points at the source: a re-run prepared against the rewritten feed.
      receipt.status = 'already-rewritten';
      phase('feed-rewritten', 'already-rewritten', { oldManifestSha256: oldHash, newManifestSha256: newHash });
      log(`${receipt.feedUrl} already points at ${source.assetBaseUrl}; nothing replaced`);
      return receipt;
    }
    if (!apply) {
      phase('feed-rewritten', 'planned', { oldManifestSha256: oldHash, newManifestSha256: newHash });
      log(`dry run: rewritten manifest staged at ${receipt.manifest}. Re-run with --apply to replace the live feed.`);
      return receipt;
    }

    // 4. The host decides, under the publication lock, whether the baseline still holds.
    const result = await remote({
      manifestFile,
      ssh: source.feed.ssh,
      remoteDir: source.feed.remoteDir,
      version: plan.version,
      expectedOldManifestHash: oldHash,
    });
    receipt.status = result.alreadyRewritten ? 'already-rewritten' : 'rewritten';
    phase('feed-rewritten', receipt.status, { oldManifestSha256: oldHash, newManifestSha256: newHash });

    // 5. Readback: the public feed is the staged manifest, link for link.
    step = 'anonymous-feed';
    const served = await reader.download(source.feed.url);
    const servedHash = sha256Bytes(served.bytes);
    if (servedHash !== newHash) {
      const error = new Error(`${receipt.feedUrl} does not serve the rewritten manifest: it hashes to ${servedHash}, expected ${newHash}`);
      error.detail = { sha256: servedHash, expected: newHash };
      throw error;
    }
    const servedManifest = JSON.parse(served.bytes.toString('utf8'));
    for (const item of packages) {
      if (servedManifest.platforms?.[item.platform]?.url !== item.newUrl) {
        throw new Error(`the public feed does not point ${item.platform} at ${item.newUrl}`);
      }
    }
    phase('anonymous-feed', 'verified', { sha256: newHash, packages: packages.map((item) => `${item.platform}:${item.name}:${item.sha256}`) });
    log(`rewrote ${receipt.feedUrl}: ${packages.map((item) => item.platform).join(', ')} now download from ${source.assetBaseUrl}`);
    return receipt;
  } catch (error) {
    // The manifest is already replaced when the readback is what failed; a re-run reports it as already rewritten.
    receipt.status = step === 'anonymous-feed' ? 'readback-mismatch' : 'refused';
    receipt.reason = error instanceof Error ? error.message : String(error);
    phase(step, step === 'anonymous-feed' ? 'mismatch' : 'refused', error?.detail ?? { reason: receipt.reason });
    throw error;
  } finally {
    receipt.completedAt = new Date().toISOString();
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(receipt, null, 2)}\n`);
    receipt.receiptPath = path.relative(process.cwd(), target);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { plan, path: planPath } = loadReleasePlan(options.plan);
  const receipt = await runRewrite({ plan, planPath, options, reader: createAnonymousReader() });
  console.log('');
  for (const item of receipt.phases) console.log(`  ${item.phase.padEnd(22)} ${item.status}`);
  console.log(`receipt ${receipt.receiptPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    const code = typeof error?.code === 'string' ? ` (${error.code})` : '';
    console.error(`feed rewrite blocked${code}: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  });
}
