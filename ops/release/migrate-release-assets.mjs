#!/usr/bin/env node

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAnonymousReader, sha256Bytes } from './anonymous-reader.mjs';
import { expectedAssets, fileNameOf } from './gitea-release.mjs';
import { OssAssetSource } from './oss-release.mjs';
import { OssError, createOssStore } from './oss-store.mjs';
import {
  assertArtifactSignature,
  loadUpdaterKey,
  verifyAnonymousAssets,
} from './publish-release.mjs';
import {
  PLATFORMS,
  collectReleaseAssets,
  inspectMacDmgPayload,
  normaliseHttpsUrl,
  normaliseOssSource,
  ossObjectKey,
} from './release-plan.mjs';
import { compareVersions, parseVersion } from './verify-updater-feed.mjs';

/**
 * Copies releases that are already public on a Gitea release repository into
 * the OSS asset source, and writes the offline archive on the way.
 *
 * Nothing here rebuilds or signs: a migrated file is the byte-for-byte file
 * users have been downloading. Each release is fetched the way an anonymous
 * user fetches it, laid out as an artifact directory inside the archive, and
 * put through the same inspection a release goes through (identity, updater
 * signature, disk image payload) before the first byte reaches the bucket.
 * That order matters: the bucket's public area is immutable for the publisher,
 * so a wrong object cannot be taken back with the publishing key.
 *
 * Dry run by default. A dry run reads the origin and the feed, fills the
 * archive and reports what would be stored; `--apply` writes the bucket.
 *
 * The archive keeps what a later rebuild needs and nothing else:
 *
 *   manifest.json            what was archived, with a digest for every file
 *   SHA256SUMS               the same digests for `sha256sum -c`
 *   feed-before/latest.json  the live feed as it was before anything moved
 *   releases/<tag>.json      the origin release as it was published
 *   <tag>/<file>             the release files under their original names
 */

export const MIGRATION_ARCHIVE_SCHEMA = 1;
/** The origin host may be slow: one updater package is allowed twenty minutes. */
export const ORIGIN_TIMEOUT_MS = 20 * 60 * 1000;

const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MANIFEST_KEYS = new Set([
  'task', 'rehearsal', 'origin', 'oss', 'assetBaseUrl', 'identifier', 'feedUrl', 'archiveDir', 'releases',
]);
const ORIGIN_KEYS = new Set(['provider', 'server', 'owner', 'repo']);
const RELEASE_KEYS = new Set(['version', 'tag', 'sourceCommit', 'sourceCommitBasis']);
const CREDENTIAL_KEY = /^(token|password|passphrase|secret|secretkey|privatekey|apikey|accesskey|accesskeyid|secretaccesskey)$/i;
const TASK_ID = /^ZP-\d{4}-\d{4}(?:\.\d+)?$/;

export function usage() {
  return [
    'Usage: node ops/release/migrate-release-assets.mjs --manifest <migration.json> [options]',
    '       node ops/release/migrate-release-assets.mjs --verify-archive <dir>',
    '',
    'Options:',
    '  --updater-config <file>  shipped tauri.conf.json that carries the updater key',
    '  --archive <dir>           archive directory (default: the manifest\'s archiveDir)',
    '  --receipt <file>         receipt path (default local/release/receipts/)',
    '  --skip-index              copy the assets only; leave the download index alone',
    '  --apply                  write the bucket; without it the run only reads',
    '',
    'The manifest names the public Gitea release repository to copy from, the',
    'releases to copy with the source commit each was built from, and the oss',
    'store to copy into. The origin is read without a token.',
  ].join('\n');
}

function fail(message) {
  throw new Error(message);
}

function rejectUnknown(object, allowed, label) {
  for (const key of Object.keys(object ?? {})) {
    if (allowed.has(key)) continue;
    if (CREDENTIAL_KEY.test(key)) fail(`${label} must never carry credentials inline; name an environment variable instead`);
    fail(`${label} has an unsupported field: ${key}`);
  }
}

/** Validates a migration manifest and returns a normalised copy. */
export function validateMigration(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('migration manifest must be a JSON object');
  rejectUnknown(input, MANIFEST_KEYS, 'migration manifest');
  const task = input.task == null ? null : String(input.task).trim();
  if (task !== null && !TASK_ID.test(task)) fail('task must be a task id such as ZP-2026-0190');
  if (input.rehearsal !== undefined && typeof input.rehearsal !== 'boolean') fail('rehearsal must be true or false');
  const rehearsal = input.rehearsal === true;

  rejectUnknown(input.origin, ORIGIN_KEYS, 'origin');
  const originInput = input.origin ?? {};
  if (originInput.provider !== 'gitea') {
    fail('origin.provider must be gitea: the migration reads a published Gitea release the way an anonymous user does');
  }
  const server = normaliseHttpsUrl(originInput.server, 'origin.server');
  for (const field of ['owner', 'repo']) {
    if (!/^[A-Za-z0-9._-]+$/.test(String(originInput[field] ?? ''))) fail(`origin.${field} must be a plain repository identifier`);
  }

  const identifier = String(input.identifier ?? '').trim();
  if (!/^[A-Za-z0-9.-]+$/.test(identifier)) fail('migration manifest needs the application identifier');
  const feedUrl = normaliseHttpsUrl(input.feedUrl, 'feedUrl');
  if (!new URL(feedUrl).pathname.endsWith('/latest.json')) fail('feedUrl must point at a static latest.json manifest');
  const archiveDir = String(input.archiveDir ?? '').trim();
  if (!archiveDir) fail('migration manifest needs an archive directory');
  if (!Array.isArray(input.releases) || !input.releases.length) fail('migration manifest lists no releases');

  const seen = new Set();
  const releases = input.releases.map((release, index) => {
    const label = `releases[${index}]`;
    rejectUnknown(release, RELEASE_KEYS, label);
    const version = String(release?.version ?? '').trim();
    const parsed = parseVersion(version);
    if (!parsed || parsed.prerelease.length) fail(`${label} must be a finished semantic version`);
    const tag = String(release.tag ?? '').trim();
    if (tag !== `v${version}`) fail(`${label} has tag ${JSON.stringify(tag)}; a ${version} release is tagged v${version}`);
    if (seen.has(version)) fail(`${label} lists ${version} twice`);
    seen.add(version);
    const sourceCommit = String(release.sourceCommit ?? '').trim();
    if (!/^[0-9a-f]{7,40}$/.test(sourceCommit)) fail(`${label} needs the source commit the release was built from`);
    const sourceCommitBasis = release.sourceCommitBasis ?? 'recorded';
    if (!['recorded', 'inferred'].includes(sourceCommitBasis)) fail(`${label} sourceCommitBasis must be recorded or inferred`);
    return { version, tag, sourceCommit, sourceCommitBasis };
  });

  const source = normaliseOssSource(input.oss, { rehearsal, label: 'oss', assetBaseUrl: input.assetBaseUrl ?? null });
  return {
    task,
    rehearsal,
    origin: { provider: 'gitea', server, owner: String(originInput.owner), repo: String(originInput.repo) },
    identifier,
    feedUrl,
    archiveDir,
    releases,
    source,
  };
}

export function loadMigration(file) {
  const resolved = path.resolve(file);
  if (!existsSync(resolved)) fail(`migration manifest does not exist: ${resolved}`);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(resolved, 'utf8'));
  } catch (error) {
    fail(`migration manifest is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { manifest: validateMigration(parsed), path: resolved };
}

/** One published release as a reader without a token sees it; this Gitea lists attachments separately. */
export async function readOriginRelease(reader, { origin, tag }) {
  const api = `${origin.server}/api/v1/repos/${origin.owner}/${origin.repo}`;
  const release = await reader.json(`${api}/releases/tags/${encodeURIComponent(tag)}`);
  if (release?.tag_name !== tag) fail(`${origin.owner}/${origin.repo} on ${origin.server} has no release named ${tag}`);
  if (release.draft || release.prerelease) {
    fail(`${tag} on the origin is a ${release.draft ? 'draft' : 'pre-release'}; only published releases migrate`);
  }
  if (!release.published_at || !Number.isInteger(release.id)) fail(`${tag} on the origin carries no publication date or id`);
  const attachments = await reader.json(`${api}/releases/${release.id}/assets`);
  if (!Array.isArray(attachments) || !attachments.length) fail(`${tag} on the origin has no attachments`);
  return {
    id: release.id,
    tag,
    name: String(release.name ?? ''),
    body: String(release.body ?? ''),
    publishedAt: release.published_at,
    htmlUrl: release.html_url ?? null,
    targetCommitish: release.target_commitish ?? null,
    assets: attachments.map((asset) => ({
      id: asset.id,
      uuid: asset.uuid ?? null,
      name: String(asset.name ?? ''),
      size: Number(asset.size),
      url: asset.browser_download_url,
    })),
  };
}

/**
 * Every package the live feed hands out must be among the migrated files:
 * once the origin repository is gone, a feed entry that points past the
 * migrated releases has nothing left to download.
 */
export function feedCoverage(manifest, feed) {
  const packages = [];
  for (const [platform, entry] of Object.entries(feed?.platforms ?? {})) {
    const name = fileNameOf(entry?.url);
    const definition = PLATFORMS.find((item) => item.key === platform);
    const release = definition
      ? manifest.releases.find((item) => item.version === feed.version && definition.updater.canonical(item.version) === name)
      : null;
    if (!release) {
      fail(`the feed hands ${platform} the file ${name || '(unnamed)'} of ${String(feed?.version)}, which none of the migrated releases provides; retiring the origin would break this update`);
    }
    packages.push({ platform, name, tag: release.tag });
  }
  if (!packages.length) fail('the live feed lists no platforms');
  return packages;
}

/**
 * Brings one origin asset into the archive: from the origin, or from an earlier
 * run's copy when it already has the size the origin reports. Either way the
 * release-level inspection that follows decides whether the bytes are trusted.
 */
async function acquireAsset(reader, asset, directory) {
  if (!SAFE_FILE_NAME.test(asset.name) || asset.name.includes('..') || typeof asset.url !== 'string') {
    fail(`${asset.name || 'an attachment'} is not a file name this migration can archive`);
  }
  const file = path.join(directory, asset.name);
  if (existsSync(file) && statSync(file).size === asset.size) return { file, source: 'archive' };
  const { bytes } = await reader.download(asset.url);
  if (bytes.length !== asset.size) {
    fail(`${asset.name} came from the origin with ${bytes.length} bytes, while the release lists ${asset.size}`);
  }
  writeFileSync(`${file}.part`, bytes);
  renameSync(`${file}.part`, file);
  return { file, source: 'origin' };
}

function phase(target, name, status, detail = null) {
  target.phases.push({ phase: name, status, at: new Date().toISOString(), detail });
}

function blockedBy(error) {
  return {
    code: typeof error?.code === 'string' ? error.code : null,
    error: error?.name && error.name !== 'Error' ? error.name : null,
    reason: error instanceof Error ? error.message : String(error),
  };
}

/** The feed as it was before anything moved. Written once: a later run that finds it changed says so. */
function archiveFeed(archiveDir, bytes) {
  const file = path.join(archiveDir, 'feed-before', 'latest.json');
  mkdirSync(path.dirname(file), { recursive: true });
  if (existsSync(file)) return { file, captured: false, sha256: sha256Bytes(readFileSync(file)) };
  writeFileSync(file, bytes);
  return { file, captured: true, sha256: sha256Bytes(bytes) };
}

function readArchiveDocument(manifestFile) {
  if (!existsSync(manifestFile)) return null;
  let document;
  try {
    document = JSON.parse(readFileSync(manifestFile, 'utf8'));
  } catch {
    return null;
  }
  return document?.schema === MIGRATION_ARCHIVE_SCHEMA && Array.isArray(document.releases) ? document : null;
}

/**
 * Writes the archive manifest. A run that could not read a release (the origin
 * may be gone by then) keeps what earlier runs archived: the manifest never
 * lists a file that no run verified, and never drops one either.
 */
function writeArchive(archiveDir, manifest, source, receipt, releases) {
  mkdirSync(path.join(archiveDir, 'releases'), { recursive: true });
  const manifestFile = path.join(archiveDir, 'manifest.json');
  const previous = readArchiveDocument(manifestFile);
  // Once the archive describes a real migration, a rehearsal only borrows its
  // files: it must not replace the real store's addresses with scratch ones.
  if (manifest.rehearsal && previous && previous.rehearsal !== true) return previous;
  const entries = new Map((previous?.releases ?? []).map((release) => [release.tag, release]));
  for (const release of releases) {
    const metadata = `releases/${release.tag}.json`;
    const body = Buffer.from(`${JSON.stringify({
      id: release.releaseId,
      tag: release.tag,
      name: release.name,
      body: release.notes,
      draft: false,
      prerelease: false,
      created_at: release.publishedAt,
      published_at: release.publishedAt,
      html_url: release.htmlUrl,
      target_commitish: release.targetCommitish,
      assets: release.assets.map((asset) => ({
        id: asset.id, uuid: asset.uuid, name: asset.name, size: asset.size, browser_download_url: asset.originUrl,
      })),
    }, null, 2)}\n`, 'utf8');
    writeFileSync(path.join(archiveDir, metadata), body);
    entries.set(release.tag, { ...release, metadata, metadataSha256: sha256Bytes(body) });
  }
  const merged = [...entries.values()].sort((left, right) => compareVersions(right.version, left.version));

  const sums = [];
  const record = (relative) => {
    const file = path.join(archiveDir, relative);
    if (existsSync(file)) sums.push(`${sha256Bytes(readFileSync(file))}  ${relative}`);
  };
  if (receipt.feed || previous?.feed) record('feed-before/latest.json');
  for (const release of merged) {
    record(release.metadata);
    for (const asset of release.assets) record(`${release.tag}/${asset.name}`);
  }
  writeFileSync(path.join(archiveDir, 'SHA256SUMS'), `${sums.join('\n')}\n`);

  const document = {
    schema: MIGRATION_ARCHIVE_SCHEMA,
    task: manifest.task,
    generatedAt: new Date().toISOString(),
    origin: manifest.origin,
    application: manifest.identifier,
    store: {
      bucket: source.oss.bucket,
      region: source.oss.region,
      endpoint: source.oss.endpoint,
      prefix: source.oss.prefix,
      publicBaseUrl: source.assetBaseUrl,
    },
    feed: receipt.feed
      ? { url: receipt.feed.url, sha256: receipt.feed.sha256, version: receipt.feed.version, file: 'feed-before/latest.json' }
      : previous?.feed ?? null,
    releases: merged,
    // A rehearsal copies into scratch space: it proves the run, not the migration, so it never completes the archive.
    complete: previous?.complete === true || (receipt.status === 'complete' && !manifest.rehearsal),
    rehearsal: manifest.rehearsal,
  };
  writeFileSync(manifestFile, `${JSON.stringify(document, null, 2)}\n`);
  return document;
}

/**
 * Reads an archive manifest and checks every file it lists: present, and the
 * bytes the digest says. This is the check to run before the origin is
 * deleted; it reads nothing but the archive.
 */
export function verifyArchive(directory) {
  const root = path.resolve(directory);
  const document = readArchiveDocument(path.join(root, 'manifest.json'));
  if (!document) fail(`no readable schema ${MIGRATION_ARCHIVE_SCHEMA} archive manifest under ${root}`);
  const problems = [];
  const files = [];
  const check = (relative, sha256) => {
    const file = path.join(root, relative);
    if (!existsSync(file)) {
      problems.push(`${relative} is missing`);
      return;
    }
    const actual = sha256Bytes(readFileSync(file));
    if (actual !== sha256) problems.push(`${relative} hashes to ${actual}, the manifest says ${sha256}`);
    files.push({ file: relative, size: statSync(file).size, sha256: actual });
  };
  if (document.feed) check(document.feed.file, document.feed.sha256);
  else problems.push('the manifest records no feed from before the migration');
  for (const release of document.releases) {
    check(release.metadata, release.metadataSha256);
    if (!release.assets?.length) problems.push(`${release.tag} lists no assets`);
    for (const asset of release.assets ?? []) check(`${release.tag}/${asset.name}`, asset.sha256);
  }
  return {
    root,
    task: document.task ?? null,
    releases: document.releases.length,
    files,
    ok: document.complete === true && problems.length === 0,
    problems,
  };
}

export async function runMigration({
  manifest,
  manifestPath = null,
  options = { flags: new Set() },
  env = process.env,
  reader = createAnonymousReader({ timeoutMs: ORIGIN_TIMEOUT_MS }),
  store,
  assetSourceFactory = (source, bucketStore, anonymous) => new OssAssetSource({ source, store: bucketStore, reader: anonymous }),
  collect = collectReleaseAssets,
  inspectMacDmg = inspectMacDmgPayload,
  log = console.log,
  receiptRoot = 'local/release/receipts',
}) {
  const apply = options.flags.has('apply');
  const skipIndex = options.flags.has('skip-index');
  const { source } = manifest;
  const updaterKey = loadUpdaterKey(options['updater-config']);
  const archiveDir = path.resolve(options.archive ?? manifest.archiveDir);
  const bucketStore = store === undefined ? createOssStore({ source, env }) : store;
  if (apply && !bucketStore) {
    throw new OssError('oss-credentials-missing', `--apply needs the access key pair in ${source.oss.accessKeyIdEnv} and ${source.oss.secretAccessKeyEnv}`);
  }
  const assetSource = assetSourceFactory(source, bucketStore, reader);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const receipt = {
    task: manifest.task,
    rehearsal: manifest.rehearsal,
    manifest: manifestPath ? path.relative(process.cwd(), manifestPath) : null,
    apply,
    status: 'planned',
    origin: manifest.origin,
    store: {
      bucket: source.oss.bucket,
      region: source.oss.region,
      endpoint: source.oss.endpoint,
      prefix: source.oss.prefix,
      publicBaseUrl: source.assetBaseUrl,
    },
    archive: path.relative(process.cwd(), archiveDir),
    releases: [],
    phases: [],
    uncovered: [],
  };
  if (!apply) receipt.uncovered.push('no byte reached the bucket (dry run)');
  if (skipIndex) receipt.uncovered.push('--skip-index left the download index alone, so the migrated releases are not listed for humans yet');
  const target = options.receipt ? path.resolve(options.receipt) : path.resolve(receiptRoot, `migration-${stamp}.json`);
  const archived = [];
  let step = 'feed-coverage';
  let current = null;
  let failure = null;

  const migrateRelease = async (release) => {
    // The record exists from the first read on, so a refusal is attributed to its release.
    current = { version: release.version, tag: release.tag, sourceCommit: release.sourceCommit, sourceCommitBasis: release.sourceCommitBasis, phases: [] };
    receipt.releases.push(current);
    const record = current;
    const plan = { version: release.version, channel: 'stable', sourceCommit: release.sourceCommit, task: manifest.task };
    const acquired = [];
    let releaseStep = 'origin-release';
    try {
      const origin = await readOriginRelease(reader, { origin: manifest.origin, tag: release.tag });
      record.origin = { id: origin.id, name: origin.name, publishedAt: origin.publishedAt, htmlUrl: origin.htmlUrl };
      phase(record, 'origin-release', 'verified', { attachments: origin.assets.length });

      releaseStep = 'local-assets';
      // Nothing is fetched that a release of this version never contains.
      const allowed = new Set(PLATFORMS.flatMap((item) => {
        const updater = item.updater.canonical(release.version);
        return [item.installer.canonical(release.version), updater, `${updater}.sig`];
      }));
      const foreign = origin.assets.filter((asset) => !allowed.has(asset.name));
      if (foreign.length) {
        fail(`${release.tag} on the origin lists [${foreign.map((asset) => asset.name).join(', ')}], which a ${release.version} release never has`);
      }
      const directory = path.resolve(archiveDir, release.tag);
      mkdirSync(directory, { recursive: true });
      for (const asset of origin.assets) {
        if (acquired.some((item) => item.name === asset.name)) fail(`${release.tag} lists ${asset.name} twice on the origin`);
        acquired.push({ ...asset, ...(await acquireAsset(reader, asset, directory)) });
      }
      // The same inspection a release goes through, on files that came from the origin.
      const inventory = collect({
        plan: { ...plan, identifier: manifest.identifier, targetPlatforms: PLATFORMS.map((item) => item.key) },
        artifactDir: directory,
        inspectMacDmg,
      });
      assertArtifactSignature({ inventory, pubkey: updaterKey.pubkey });
      const assets = expectedAssets(inventory);
      const expectedNames = assets.map((asset) => asset.name).sort();
      const listedNames = origin.assets.map((asset) => asset.name).sort();
      if (expectedNames.join('\n') !== listedNames.join('\n')) {
        fail(`${release.tag} on the origin lists [${listedNames.join(', ')}]; a ${release.version} release is [${expectedNames.join(', ')}]`);
      }
      record.assets = assets.map((asset) => ({
        name: asset.name,
        size: asset.size,
        sha256: asset.sha256,
        from: acquired.find((item) => item.name === asset.name).source,
      }));
      record.findings = inventory.findings;
      phase(record, 'local-assets', 'verified', { directory: path.relative(process.cwd(), directory), platforms: inventory.platforms.map((item) => item.key) });
      log(`${release.tag}: ${assets.length} files verified the way a release is (${inventory.findings.filter((item) => item.level === 'warning').length} warnings)`);

      releaseStep = 'source-tag';
      assetSource.ensureVersion({ plan, receipt: record });

      releaseStep = 'oss-assets';
      const { assetUrls } = await assetSource.ensureAssets({ plan, assets, apply, receipt: record });
      record.urls = Object.fromEntries(assetUrls);
      if (apply) {
        releaseStep = 'anonymous-assets';
        await verifyAnonymousAssets({ reader, inventory, assetUrls, pubkey: updaterKey.pubkey, receipt: record });
      }
      if (!skipIndex) {
        releaseStep = 'download-index';
        await assetSource.publishDownloadIndex({
          plan,
          inventory,
          notes: origin.body,
          pubDate: new Date(origin.publishedAt).toISOString(),
          apply,
          receipt: record,
        });
      }
      record.complete = apply && record.phases.some((item) => item.phase === 'anonymous-assets');
      archived.push({
        version: release.version,
        tag: release.tag,
        sourceCommit: release.sourceCommit,
        sourceCommitBasis: release.sourceCommitBasis,
        publishedAt: origin.publishedAt,
        name: origin.name,
        htmlUrl: origin.htmlUrl,
        releaseId: origin.id,
        targetCommitish: origin.targetCommitish,
        notes: origin.body,
        assets: assets.map((asset) => {
          const originAsset = acquired.find((item) => item.name === asset.name);
          return {
            id: originAsset.id,
            uuid: originAsset.uuid,
            name: asset.name,
            size: asset.size,
            sha256: asset.sha256,
            originUrl: originAsset.url,
            key: ossObjectKey(source, `v${release.version}`, asset.name),
            url: assetUrls.get(asset.name),
          };
        }),
      });
    } catch (error) {
      // Bytes that failed the inspection are not archive material; a later step leaves verified files in place.
      if (releaseStep === 'local-assets') {
        for (const item of acquired) if (item.source === 'origin') rmSync(item.file, { force: true });
      }
      record.blocked = blockedBy(error);
      phase(record, releaseStep, 'refused', { reason: record.blocked.reason });
      throw error;
    }
  };

  try {
    const feedBytes = (await reader.download(manifest.feedUrl)).bytes;
    const feed = JSON.parse(feedBytes.toString('utf8'));
    const packages = feedCoverage(manifest, feed);
    const captured = archiveFeed(archiveDir, feedBytes);
    receipt.feed = {
      url: manifest.feedUrl,
      version: feed.version,
      sha256: sha256Bytes(feedBytes),
      packages,
      archived: path.relative(process.cwd(), captured.file),
    };
    if (!captured.captured && captured.sha256 !== receipt.feed.sha256) {
      receipt.uncovered.push('the live feed changed since the archive captured the feed as it was before the migration');
    }
    phase(receipt, 'feed-coverage', 'verified', { version: feed.version, packages: packages.map((item) => `${item.platform}:${item.name}`) });
    log(`the live feed announces ${feed.version}; every package it hands out is among the migrated releases`);

    step = 'release';
    for (const release of manifest.releases) await migrateRelease(release);
    const migrated = receipt.releases.every((item) => item.complete);
    receipt.status = apply ? (migrated && !skipIndex ? 'complete' : 'partial') : 'planned';
  } catch (error) {
    failure = error;
    receipt.status = 'blocked';
    receipt.blocked = { ...blockedBy(error), release: current?.tag ?? null };
    if (step === 'feed-coverage') phase(receipt, step, 'refused', { reason: receipt.blocked.reason });
    throw error;
  } finally {
    receipt.completedAt = new Date().toISOString();
    receipt.complete = receipt.status === 'complete';
    writeArchive(archiveDir, manifest, source, receipt, archived);
    receipt.archiveManifest = path.relative(process.cwd(), path.join(archiveDir, 'manifest.json'));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(receipt, null, 2)}\n`);
    receipt.receiptPath = path.relative(process.cwd(), target);
    if (failure && typeof failure === 'object') failure.receiptPath = receipt.receiptPath;
  }
  return receipt;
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
    if (key === 'apply' || key === 'skip-index') {
      values.flags.add(key);
      continue;
    }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for --${key}`);
    values[key] = value;
    index += 1;
  }
  if (!values.manifest && !values['verify-archive']) throw new Error('missing required option --manifest (or --verify-archive <dir>)');
  if (values.manifest && values['verify-archive']) throw new Error('--manifest and --verify-archive are separate operations');
  return values;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options['verify-archive']) {
    const result = verifyArchive(options['verify-archive']);
    for (const item of result.files) console.log(`  ${item.sha256}  ${item.file}`);
    for (const problem of result.problems) console.error(`  ${problem}`);
    console.log(`${result.files.length} files of ${result.releases} releases under ${result.root}: ${result.ok ? 'complete and intact' : 'NOT intact'}`);
    if (!result.ok) process.exitCode = 1;
    return;
  }
  const { manifest, path: manifestPath } = loadMigration(options.manifest);
  const receipt = await runMigration({ manifest, manifestPath, options, reader: createAnonymousReader({ timeoutMs: ORIGIN_TIMEOUT_MS }) });
  console.log('');
  for (const item of receipt.phases) console.log(`  ${item.phase.padEnd(22)} ${item.status}`);
  for (const release of receipt.releases) {
    console.log(`  ${release.tag}`);
    for (const item of release.phases) console.log(`    ${item.phase.padEnd(22)} ${item.status}`);
  }
  console.log(`archive ${receipt.archiveManifest}`);
  console.log(`receipt ${receipt.receiptPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    const code = typeof error?.code === 'string' ? ` (${error.code})` : '';
    console.error(`asset migration blocked${code}: ${error instanceof Error ? error.message : String(error)}`);
    if (error?.receiptPath) console.error(`receipt ${error.receiptPath}`);
    console.error(usage());
    process.exitCode = 1;
  });
}
