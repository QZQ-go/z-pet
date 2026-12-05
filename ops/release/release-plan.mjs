#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { parseSignature, signedVersionOf } from './minisign.mjs';
import { parseVersion } from './verify-updater-feed.mjs';

/**
 * One description of a release that every publish step reads from.
 *
 * The publish path used to take its inputs as unrelated CLI flags, which made
 * it possible to build a manifest for one version, upload another version's
 * bytes and announce a third. A release plan fixes version, commit, identity,
 * assets, sources and feed targets in one reviewable file; the scripts below
 * only validate it and then act on it.
 *
 * Nothing here touches the network or decides that a release should happen.
 */

export const CHANNELS = ['stable', 'test'];
export const SUPPORTED_PROVIDERS = ['gitea', 'oss'];
/** Every provider a generated manifest can point its package URLs at. */
export const MANIFEST_PROVIDERS = ['gitea', 'github', 'static', 'oss'];
export const FEED_PROVIDERS = ['static-ssh'];
/** The probe's own scratch area; no plan writes there, rehearsals included. */
export const OSS_RESERVED_PREFIX = '_probe';
/**
 * Underscore-led object prefixes and feed directories are scratch space. The
 * publisher credential may delete them, so no public release may live there,
 * and a rehearsal may live nowhere else.
 */
const isScratchName = (name) => name.startsWith('_');

/**
 * A platform entry pairs the package a user installs once with the package the
 * updater downloads. On Windows the NSIS installer is both.
 */
export const PLATFORMS = [
  {
    key: 'darwin-aarch64',
    label: 'macOS Apple Silicon',
    arch: 'arm64',
    installer: { suffix: '.dmg', canonical: (version) => `z-pet_${version}_aarch64.dmg` },
    updater: { suffix: '.app.tar.gz', canonical: (version) => `z-pet_${version}_aarch64.app.tar.gz` },
  },
  {
    key: 'windows-x86_64',
    label: 'Windows x64 NSIS',
    arch: 'x86_64',
    installer: { suffix: '.exe', canonical: (version) => `z-pet_${version}_x64-setup.exe` },
    updater: { suffix: '.exe', canonical: (version) => `z-pet_${version}_x64-setup.exe` },
  },
];

const PLAN_KEYS = new Set([
  'version', 'channel', 'sourceCommit', 'identifier', 'artifactDir',
  'notesFile', 'notes', 'currentVersion', 'sources', 'targetPlatforms', 'task', 'rehearsal',
]);
const SOURCE_KEYS = new Set(['id', 'provider', 'enabled', 'gitea', 'oss', 'assetBaseUrl', 'feed']);
const GITEA_KEYS = new Set(['server', 'owner', 'repo', 'tag', 'targetCommitish', 'tokenEnv']);
const OSS_KEYS = new Set(['endpoint', 'bucket', 'region', 'prefix', 'accessKeyIdEnv', 'secretAccessKeyEnv']);
const FEED_KEYS = new Set(['url', 'ssh', 'remoteDir', 'provider']);
const CREDENTIAL_KEY = /^(token|password|passphrase|secret|secretkey|privatekey|apikey|accesskey|accesskeyid|secretaccesskey)$/i;
const VERSION_IN_NAME = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?/;

function fail(message) {
  throw new Error(message);
}

function rejectUnknownKeys(object, allowed, label) {
  for (const key of Object.keys(object)) {
    if (CREDENTIAL_KEY.test(key)) {
      fail(`${label} must reference credentials by environment variable, never inline: ${key}`);
    }
    if (!allowed.has(key)) fail(`${label} has an unsupported field: ${key}`);
  }
}

export function sha256Bytes(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function sha256File(file) {
  return sha256Bytes(readFileSync(file));
}

export function normaliseHttpsUrl(value, label) {
  if (typeof value !== 'string' || !value.trim()) fail(`${label} must be an absolute HTTPS URL`);
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`${label} must be an absolute HTTPS URL`);
  }
  if (url.protocol !== 'https:') fail(`${label} must use https`);
  if (url.username || url.password) fail(`${label} must not embed credentials`);
  if (url.search || url.hash) fail(`${label} must not carry a query or fragment`);
  return url.toString().replace(/\/$/, '');
}

export function validateSshDestination(value) {
  if (!/^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) {
    throw new Error('ssh destination must be a host alias or user@host value');
  }
}

export function validateRemoteDirectory(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value === '/'
    || value.endsWith('/') || value.includes('//')
    || value.split('/').some((part) => part === '.' || part === '..')
    || !/^\/[A-Za-z0-9._/-]+$/.test(value)) {
    throw new Error('remote-dir must be a normalized absolute POSIX path without shell characters');
  }
  return value;
}

/**
 * `stable` announces only finished semantic versions. A prerelease in the
 * stable feed would be offered to every user and could never be replaced,
 * because assets are immutable per version.
 */
export function assertChannelVersion(channel, version) {
  if (!CHANNELS.includes(channel)) fail(`channel must be one of ${CHANNELS.join(', ')}`);
  const parsed = parseVersion(version);
  if (!parsed) fail(`version must be a semantic version, received ${String(version)}`);
  if (channel === 'stable' && parsed.prerelease.length) {
    fail(`the stable channel accepts finished versions only, received ${version}`);
  }
  return parsed;
}

/** Stable assets are filed under the source tag, so the two names cannot drift apart. */
export function releaseTag(version) {
  return `v${version}`;
}

/** The object key of a release file: `<prefix>/<segment>/...`, or without a prefix when the bucket root is used. */
export function ossObjectKey(source, ...segments) {
  return [source.oss.prefix, ...segments].filter(Boolean).join('/');
}

/**
 * The one place a release file's public address is derived, shared by the
 * manifest generator and every publisher. Gitea, GitHub and static directories
 * serve all versions from one directory; the OSS source files each version
 * under its own tag.
 */
export function assetUrl(source, { version, name }) {
  const segments = source.provider === 'oss' ? [releaseTag(version), name] : [name];
  return `${source.assetBaseUrl}/${segments.map(encodeURIComponent).join('/')}`;
}

/** The download page index; it only exists in an OSS bucket. */
export function downloadIndexUrl(source) {
  return source.provider === 'oss' ? `${source.assetBaseUrl}/index.json` : null;
}

/**
 * A manifest source is just an id, a provider and the public directory its
 * package URLs hang off. `validateReleasePlan` accepts richer sources; this is
 * the part the manifest generator needs, validated by the same rules.
 */
export function normaliseAssetSource({ id, provider, assetBaseUrl }, { label = `source ${id}` } = {}) {
  const sourceId = String(id ?? '');
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(sourceId)) {
    throw new Error(`${label} id ${JSON.stringify(sourceId)} must be lowercase letters, digits and dashes`);
  }
  if (!MANIFEST_PROVIDERS.includes(provider)) {
    throw new Error(`${label} uses unsupported provider ${JSON.stringify(provider)}`);
  }
  return { id: sourceId, provider, assetBaseUrl: normaliseHttpsUrl(assetBaseUrl, `${label} asset base URL`) };
}

function normaliseOss(ossInput, label, channel, { rehearsal = false } = {}) {
  rejectUnknownKeys(ossInput, OSS_KEYS, `${label}.oss`);
  // The bucket is public and formal. A controlled test package has no place in it.
  if (channel === 'test') {
    fail(`${label} uses the public oss provider on the test channel; controlled test packages stay on the static test channel`);
  }
  const bucket = String(ossInput.bucket ?? '').trim();
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) fail(`${label}.oss.bucket is not a valid bucket name`);
  const region = String(ossInput.region ?? '').trim();
  if (!/^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/.test(region)) fail(`${label}.oss.region must be a region id such as cn-north-1`);
  const endpoint = ossInput.endpoint == null || ossInput.endpoint === ''
    ? `https://s3.${region}.jdcloud-oss.com`
    : normaliseHttpsUrl(ossInput.endpoint, `${label}.oss.endpoint`);
  const prefix = String(ossInput.prefix ?? '').trim().replace(/^\/+|\/+$/g, '');
  if (prefix && prefix.split('/').some((part) => part === '.' || part === '..' || !/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(part))) {
    fail(`${label}.oss.prefix must be a slash-separated object key prefix`);
  }
  if (prefix === OSS_RESERVED_PREFIX || prefix.startsWith(`${OSS_RESERVED_PREFIX}/`)) {
    fail(`${label}.oss.prefix must not use the reserved ${OSS_RESERVED_PREFIX}/ area`);
  }
  // A release filed under scratch space could be deleted with the publisher's own key.
  if (isScratchName(prefix) && !rehearsal) {
    fail(`${label}.oss.prefix ${prefix}/ is scratch space the publisher credential can delete; a release files its assets next to the index. Set "rehearsal": true for an isolated run`);
  }
  if (rehearsal && !isScratchName(prefix)) {
    fail(`${label}.oss.prefix must begin with an underscore: a rehearsal never writes next to public releases`);
  }
  const envName = (value, fallback, field) => {
    const name = String(value ?? fallback).trim();
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) fail(`${label}.oss.${field} must be an environment variable name`);
    return name;
  };
  return {
    endpoint,
    bucket,
    region,
    prefix,
    accessKeyIdEnv: envName(ossInput.accessKeyIdEnv, 'ZPET_OSS_ACCESS_KEY_ID', 'accessKeyIdEnv'),
    secretAccessKeyEnv: envName(ossInput.secretAccessKeyEnv, 'ZPET_OSS_SECRET_ACCESS_KEY', 'secretAccessKeyEnv'),
  };
}

/** The public address of the bucket's `<prefix>` on the endpoint's own domain. */
function ossPublicBaseUrl(oss) {
  const { host } = new URL(oss.endpoint);
  return `https://${oss.bucket}.${host}${oss.prefix ? `/${oss.prefix}` : ''}`;
}

/** Where a bucket prefix is served from: the bucket's own domain, or a bound custom domain on another host. */
function ossAssetBaseUrl(oss, explicit, label) {
  const derived = ossPublicBaseUrl(oss);
  if (explicit == null || explicit === '') return derived;
  const base = normaliseHttpsUrl(explicit, `${label}.assetBaseUrl`);
  if (base !== derived && new URL(base).host === new URL(derived).host) {
    fail(`${label}.assetBaseUrl must be ${derived} for this oss bucket and prefix; another path is only valid behind a bound custom domain`);
  }
  return base;
}

/**
 * An OSS store on its own, for a tool that moves release bytes without
 * announcing anything. Same rules as a plan's oss source, scratch space
 * included, so nothing can file a public release under a deletable prefix.
 */
export function normaliseOssSource(ossInput, { rehearsal = false, label = 'oss', assetBaseUrl = null } = {}) {
  const oss = normaliseOss(ossInput ?? {}, label, 'stable', { rehearsal });
  return { id: 'oss', provider: 'oss', assetBaseUrl: ossAssetBaseUrl(oss, assetBaseUrl, label), oss };
}

function normaliseSource(source, index, channel, { rehearsal = false } = {}) {
  const label = `sources[${index}]`;
  if (!source || typeof source !== 'object' || Array.isArray(source)) fail(`${label} must be an object`);
  rejectUnknownKeys(source, SOURCE_KEYS, label);
  const id = String(source.id ?? '').trim();
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) fail(`${label} needs an id of lowercase letters, digits and dashes`);
  const enabled = source.enabled !== false;
  const provider = String(source.provider ?? '').trim();
  if (enabled && !SUPPORTED_PROVIDERS.includes(provider)) {
    fail(`${label} uses provider ${JSON.stringify(provider)}; this release only publishes to ${SUPPORTED_PROVIDERS.join(', ')}`);
  }
  const feed = source.feed && typeof source.feed === 'object' ? source.feed : null;
  if (enabled) {
    if (!feed) fail(`${label} is enabled but declares no feed`);
    rejectUnknownKeys(feed, FEED_KEYS, `${label}.feed`);
    if (feed.provider !== undefined && !FEED_PROVIDERS.includes(feed.provider)) {
      fail(`${label}.feed.provider ${JSON.stringify(feed.provider)} is not supported`);
    }
    normaliseHttpsUrl(feed.url, `${label}.feed.url`);
    if (!new URL(feed.url).pathname.endsWith('/latest.json')) {
      fail(`${label}.feed.url must point at a static latest.json manifest`);
    }
    validateSshDestination(String(feed.ssh ?? ''));
    validateRemoteDirectory(String(feed.remoteDir ?? ''));
    if (rehearsal) {
      // A rehearsal replaces no real channel: the feed it may replace is scratch too.
      const directory = String(feed.remoteDir).split('/').filter(Boolean).at(-1);
      const served = new URL(feed.url).pathname.split('/').filter(Boolean).at(-2);
      for (const [field, name] of [['remoteDir', directory], ['url', served]]) {
        if (!isScratchName(String(name))) {
          fail(`${label}.feed.${field} must name an underscore-led scratch directory in a rehearsal; ${name} could be a live channel`);
        }
      }
    }
  }
  const giteaInput = source.gitea && typeof source.gitea === 'object' ? source.gitea : null;
  if (enabled && provider === 'gitea' && !giteaInput) fail(`${label} needs a gitea block`);
  if (giteaInput) {
    rejectUnknownKeys(giteaInput, GITEA_KEYS, `${label}.gitea`);
    normaliseHttpsUrl(giteaInput.server, `${label}.gitea.server`);
    for (const field of ['owner', 'repo', 'tag']) {
      const value = String(giteaInput[field] ?? '').trim();
      if (!/^[A-Za-z0-9._-]+$/.test(value)) fail(`${label}.gitea.${field} must be a plain repository identifier`);
    }
    if (giteaInput.targetCommitish !== undefined
      && !/^[A-Za-z0-9._\/-]+$/.test(String(giteaInput.targetCommitish))) {
      fail(`${label}.gitea.targetCommitish is not a branch, tag or commit`);
    }
    const tokenEnv = String(giteaInput.tokenEnv ?? 'ZPET_GITEA_TOKEN').trim();
    if (!/^[A-Z][A-Z0-9_]*$/.test(tokenEnv)) fail(`${label}.gitea.tokenEnv must be an environment variable name`);
  }
  const ossInput = source.oss && typeof source.oss === 'object' ? source.oss : null;
  if (enabled && provider === 'oss' && !ossInput) fail(`${label} needs an oss block`);
  const oss = ossInput ? normaliseOss(ossInput, label, channel, { rehearsal }) : null;
  // Without an explicit base an OSS source is served from the bucket's own domain.
  const assetBaseUrl = oss
    ? ossAssetBaseUrl(oss, source.assetBaseUrl, label)
    : (source.assetBaseUrl == null || source.assetBaseUrl === ''
      ? null
      : normaliseHttpsUrl(source.assetBaseUrl, `${label}.assetBaseUrl`));
  return {
    id,
    provider,
    enabled,
    assetBaseUrl,
    feed: feed
      ? {
        provider: 'static-ssh',
        url: normaliseHttpsUrl(feed.url, `${label}.feed.url`),
        ssh: String(feed.ssh),
        remoteDir: validateRemoteDirectory(String(feed.remoteDir)),
      }
      : null,
    gitea: giteaInput
      ? {
        server: normaliseHttpsUrl(giteaInput.server, `${label}.gitea.server`),
        owner: String(giteaInput.owner).trim(),
        repo: String(giteaInput.repo).trim(),
        tag: String(giteaInput.tag).trim(),
        targetCommitish: giteaInput.targetCommitish ? String(giteaInput.targetCommitish) : null,
        tokenEnv: String(giteaInput.tokenEnv ?? 'ZPET_GITEA_TOKEN').trim(),
      }
      : null,
    oss,
  };
}

/**
 * Validates a release plan and returns a normalised copy. Unknown fields and
 * inline credentials are rejected on purpose: a silently ignored `--token`
 * field is how a plan ends up in a public repository.
 */
export function validateReleasePlan(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('release plan must be a JSON object');
  rejectUnknownKeys(input, PLAN_KEYS, 'release plan');
  const version = String(input.version ?? '').trim();
  const channel = String(input.channel ?? '').trim();
  assertChannelVersion(channel, version);
  const sourceCommit = String(input.sourceCommit ?? '').trim();
  if (!/^[0-9a-f]{7,40}$/.test(sourceCommit)) fail('release plan needs the source commit the artifacts were built from');
  const identifier = String(input.identifier ?? '').trim();
  if (!/^[A-Za-z0-9.-]+$/.test(identifier)) fail('release plan needs the application identifier');
  const artifactDir = String(input.artifactDir ?? '').trim();
  if (!artifactDir) fail('release plan needs an artifact directory');
  if (input.rehearsal !== undefined && typeof input.rehearsal !== 'boolean') fail('rehearsal must be true or false');
  const rehearsal = input.rehearsal === true;
  if (!Array.isArray(input.sources) || !input.sources.length) fail('release plan needs at least one source');
  const sources = input.sources.map((source, index) => normaliseSource(source, index, channel, { rehearsal }));
  const seen = new Set();
  for (const source of sources) {
    if (seen.has(source.id)) fail(`duplicate source id: ${source.id}`);
    seen.add(source.id);
  }
  const enabled = sources.filter((source) => source.enabled);
  if (!enabled.length) fail('release plan enables no source; an announcement needs at least one');
  if (channel === 'stable' && enabled.length > 1) {
    fail('a stable announcement can only be atomic for one source; publish the mirror separately');
  }
  const currentVersion = input.currentVersion == null ? null : String(input.currentVersion);
  if (currentVersion !== null && !parseVersion(currentVersion)) {
    fail(`currentVersion must be a semantic version, received ${currentVersion}`);
  }
  const task = input.task == null ? null : String(input.task).trim();
  if (task !== null && !/^ZP-\d{4}-\d{4}(?:\.\d+)?$/.test(task)) fail('task must be a task id such as ZP-2026-0190');
  const targetPlatforms = input.targetPlatforms == null
    ? PLATFORMS.map((platform) => platform.key)
    : input.targetPlatforms;
  if (!Array.isArray(targetPlatforms) || !targetPlatforms.length) fail('targetPlatforms must list platform keys');
  for (const key of targetPlatforms) {
    if (!PLATFORMS.some((platform) => platform.key === key)) fail(`unsupported target platform: ${key}`);
  }
  const notes = typeof input.notes === 'string' ? input.notes : '';
  return {
    version,
    channel,
    prerelease: channel === 'test',
    sourceCommit,
    identifier,
    artifactDir,
    notesFile: input.notesFile ? String(input.notesFile) : null,
    notes,
    currentVersion,
    task,
    rehearsal,
    sources,
    enabledSources: enabled,
    targetPlatforms,
  };
}

export function loadReleasePlan(file) {
  const resolved = path.resolve(file);
  if (!existsSync(resolved)) fail(`release plan does not exist: ${resolved}`);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(resolved, 'utf8'));
  } catch (error) {
    fail(`release plan is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { plan: validateReleasePlan(parsed), path: resolved };
}

function readdirFiles(directory) {
  return readdirSync(directory).filter((name) => {
    try {
      return statSync(path.join(directory, name)).isFile();
    } catch {
      return false;
    }
  });
}

function assertNoMsi(files) {
  if (files.some((name) => name.toLowerCase().endsWith('.msi'))) {
    fail('MSI assets are not supported; the Windows channel is NSIS only');
  }
}

function pickOne(files, platform, kind, version) {
  const spec = platform[kind];
  const candidates = files.filter((name) => name.endsWith(spec.suffix) && !name.endsWith('.sig'));
  if (!candidates.length) return null;
  if (candidates.length > 1) {
    fail(`${platform.label} ${kind} is ambiguous: found ${candidates.join(', ')}`);
  }
  const name = candidates[0];
  const namedVersion = VERSION_IN_NAME.exec(name)?.[0];
  if (namedVersion && namedVersion !== version) {
    fail(`${platform.label} ${kind} ${name} carries version ${namedVersion}, the plan announces ${version}`);
  }
  return name;
}

/** Reads one file entry from a tar archive without extracting it to disk. */
export function readTarEntry(buffer, predicate) {
  let offset = 0;
  let pendingName = null;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = header.toString('latin1', 0, 100).replace(/\0.*$/, '');
    const prefix = header.toString('latin1', 345, 500).replace(/\0.*$/, '');
    const rawSize = header.toString('latin1', 124, 136).replace(/\0.*$/, '').trim();
    const size = rawSize ? parseInt(rawSize, 8) : 0;
    const type = String.fromCharCode(header[156] || 0x30);
    const start = offset + 512;
    const payload = () => buffer.subarray(start, start + size);
    if (type === 'L') {
      pendingName = payload().toString('utf8').replace(/\0.*$/, '');
    } else if (type === 'x') {
      const pax = payload().toString('utf8');
      const match = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(pax);
      if (match) pendingName = match[1];
    } else if (type === '0' || type === '\0' || type === '5') {
      const full = pendingName ?? (prefix ? `${prefix}/${name}` : name);
      pendingName = null;
      if (type !== '5' && predicate(full)) return { name: full, read: () => payload() };
    } else {
      pendingName = null;
    }
    if (!Number.isFinite(size) || size < 0) break;
    offset = start + Math.ceil(size / 512) * 512;
  }
  return null;
}

const MACH_O_ARCH = new Map([
  [0x0100000c, 'arm64'],
  [0x01000007, 'x86_64'],
  [0x00000007, 'x86'],
  [0x0000000c, 'arm'],
]);

/**
 * Reads the version, bundle identifier and CPU architecture from the macOS
 * package a client would actually install, instead of trusting the file name.
 */
export function inspectMacAppArchive(archivePath) {
  let tar;
  try {
    tar = gunzipSync(readFileSync(archivePath), { maxOutputLength: 2 ** 32 });
  } catch (error) {
    fail(`${path.basename(archivePath)} is not a readable gzip archive: ${error instanceof Error ? error.message : String(error)}`);
  }
  const plistEntry = readTarEntry(tar, (name) => /(^|\/)Contents\/Info\.plist$/.test(name));
  if (!plistEntry) fail(`${path.basename(archivePath)} has no Contents/Info.plist`);
  const plist = plistEntry.read().toString('utf8');
  const stringValue = (key) => new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1] ?? null;
  const bundleIdentifier = stringValue('CFBundleIdentifier');
  const version = stringValue('CFBundleShortVersionString');
  const executable = stringValue('CFBundleExecutable');
  if (!executable) fail(`${path.basename(archivePath)} does not name its bundle executable`);
  const binaryEntry = readTarEntry(tar, (name) => name.endsWith(`/Contents/MacOS/${executable}`));
  if (!binaryEntry) fail(`${path.basename(archivePath)} has no Contents/MacOS/${executable}`);
  const binary = binaryEntry.read();
  const magic = binary.subarray(0, 4).toString('hex');
  if (magic !== 'cffaedfe' && magic !== 'cefaedfe') {
    fail(`${path.basename(archivePath)} executable is not a thin little-endian Mach-O binary (magic ${magic})`);
  }
  const cpuType = binary.readUInt32LE(4);
  return {
    source: 'mach-o',
    version,
    identifier: bundleIdentifier,
    executable,
    executableSha256: sha256Bytes(binary),
    cpuType: `0x${cpuType.toString(16)}`,
    arch: MACH_O_ARCH.get(cpuType) ?? `unknown-0x${cpuType.toString(16)}`,
  };
}

function plistStringValue(plist, key) {
  return new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1] ?? null;
}

/**
 * Mounts the macOS disk image and compares its application executable with the
 * updater archive. The DMG is what a first-time user double-clicks, so it must
 * contain the same signed build; a naming check alone cannot show that.
 */
export function inspectMacDmgPayload(dmgPath, updaterEntry) {
  if (process.platform !== 'darwin') {
    return {
      level: 'warning',
      code: 'dmg-payload-unverified',
      message: 'macOS disk image payload was not compared because the release host is not macOS',
    };
  }
  const mountPoint = mkdtempSync(path.join(tmpdir(), 'z-pet-dmg-'));
  let attached = false;
  try {
    execFileSync('hdiutil', ['attach', '-nobrowse', '-readonly', '-noverify', '-mountpoint', mountPoint, dmgPath], { stdio: 'ignore' });
    attached = true;
    const app = readdirSync(mountPoint).find((name) => name.endsWith('.app'));
    if (!app) {
      return { level: 'error', code: 'dmg-payload-missing', message: 'the disk image contains no application bundle' };
    }
    const contents = path.join(mountPoint, app, 'Contents');
    const plist = readFileSync(path.join(contents, 'Info.plist'), 'utf8');
    const version = plistStringValue(plist, 'CFBundleShortVersionString');
    const identifier = plistStringValue(plist, 'CFBundleIdentifier');
    const executable = plistStringValue(plist, 'CFBundleExecutable');
    if (version !== updaterEntry.version) {
      return {
        level: 'error',
        code: 'dmg-payload-version-mismatch',
        message: `the disk image application reports ${String(version)}, the signed package reports ${updaterEntry.version}`,
      };
    }
    if (identifier !== updaterEntry.identifier) {
      return {
        level: 'error',
        code: 'dmg-payload-identifier-mismatch',
        message: `the disk image application is ${String(identifier)}, the signed package is ${String(updaterEntry.identifier)}`,
      };
    }
    if (!executable) {
      return { level: 'error', code: 'dmg-payload-missing', message: 'the disk image application names no executable' };
    }
    const executableHash = sha256File(path.join(contents, 'MacOS', executable));
    if (executableHash !== updaterEntry.executableSha256) {
      return {
        level: 'error',
        code: 'dmg-payload-bytes-mismatch',
        message: 'the disk image application executable differs from the signed updater package',
      };
    }
    return { level: 'ok', code: null, message: 'disk image payload matches the signed package', version, identifier };
  } catch (error) {
    return {
      level: 'warning',
      code: 'dmg-payload-unverified',
      message: `unable to inspect the disk image payload: ${error instanceof Error ? error.message : String(error)}`,
    };
  } finally {
    if (attached) {
      try {
        execFileSync('hdiutil', ['detach', mountPoint, '-force'], { stdio: 'ignore' });
      } catch {
        // The mount point is temporary; a failed detach must not mask the verdict.
      }
    }
    rmSync(mountPoint, { recursive: true, force: true });
  }
}

function readUtf16String(buffer, byteOffset) {
  let value = '';
  for (let offset = byteOffset; offset + 1 < buffer.length; offset += 2) {
    const code = buffer.readUInt16LE(offset);
    if (code < 0x20) {
      if (value) break;
      continue;
    }
    if (code > 0x7e) break;
    value += String.fromCharCode(code);
  }
  return value;
}

/**
 * The Tauri NSIS installer carries a VS_VERSIONINFO string table (NSIS copies
 * it into its header, so it is readable without unpacking the payload). The
 * PE stub itself is 32-bit i386 for every target, which is why the architecture
 * has to come from the plan and the receipt rather than the PE machine field.
 */
export function inspectWindowsInstaller(filePath) {
  const buffer = readFileSync(filePath);
  if (buffer.subarray(0, 2).toString('latin1') !== 'MZ') fail(`${path.basename(filePath)} is not a Windows executable`);
  if (buffer.indexOf(Buffer.from('NullsoftInst', 'latin1')) < 0) {
    fail(`${path.basename(filePath)} is not an NSIS installer`);
  }
  const marker = buffer.indexOf(Buffer.from('StringFileInfo', 'utf16le'));
  if (marker < 0) fail(`${path.basename(filePath)} has no version string table`);
  const table = buffer.subarray(marker, Math.min(buffer.length, marker + 8192));
  const stringValue = (key) => {
    const at = table.indexOf(Buffer.from(key, 'utf16le'));
    return at < 0 ? null : readUtf16String(table, at + key.length * 2);
  };
  const version = stringValue('ProductVersion') || stringValue('FileVersion');
  return {
    source: 'nsis-version-table',
    version,
    fileVersion: stringValue('FileVersion'),
    productName: stringValue('ProductName'),
    description: stringValue('FileDescription'),
    identifier: null,
    executable: null,
    arch: null,
  };
}

function emptyPlatformReport(platform) {
  return { key: platform.key, label: platform.label, installer: null, updater: null, identity: null };
}

/**
 * Builds the immutable asset inventory for one version: what a user installs
 * once (DMG / NSIS) plus what the updater downloads (`.app.tar.gz` / NSIS).
 * Every entry carries its canonical file name and SHA-256 so the same bytes
 * can be copied to another source later without rebuilding.
 */
export function collectReleaseAssets({
  plan,
  artifactDir = plan.artifactDir,
  allowPartialPlatforms = false,
  verifyIdentity = true,
  requireInstaller = true,
  inspectMacDmg = null,
}) {
  assertChannelVersion(plan.channel, plan.version);
  const resolved = path.resolve(artifactDir);
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    fail(`artifact directory does not exist: ${resolved}`);
  }
  const files = readdirFiles(resolved);
  assertNoMsi(files);
  const findings = [];
  const platforms = [];
  const checksums = {};
  const assets = [];
  for (const platform of PLATFORMS) {
    if (!plan.targetPlatforms.includes(platform.key)) {
      if (allowPartialPlatforms) continue;
      fail(`${platform.label} is part of the release scope but was excluded by targetPlatforms`);
    }
    const report = emptyPlatformReport(platform);
    const kinds = requireInstaller ? ['installer', 'updater'] : ['updater'];
    for (const kind of kinds) {
      const sourceName = pickOne(files, platform, kind, plan.version);
      if (!sourceName) {
        if (!allowPartialPlatforms) {
          fail(`${platform.label} ${kind === 'installer' ? 'first-install' : 'updater'} package (${platform[kind].suffix}) is missing from ${resolved}`);
        }
        continue;
      }
      const sourcePath = path.join(resolved, sourceName);
      const canonical = platform[kind].canonical(plan.version);
      const signatureName = `${sourceName}.sig`;
      const signaturePath = path.join(resolved, signatureName);
      let signature = null;
      let signatureAsset = null;
      if (kind === 'updater') {
        if (!existsSync(signaturePath)) fail(`missing updater signature ${signatureName}`);
        signature = readFileSync(signaturePath, 'utf8').trim();
        if (!signature) fail(`updater signature ${signatureName} is empty`);
        const parsed = parseSignature(signature);
        if (parsed.finding) fail(`${signatureName} ${parsed.finding.message}`);
        const signedVersion = signedVersionOf(parsed.signature.trustedComment);
        if (signedVersion && signedVersion.replace(/^v/, '') !== plan.version.replace(/^v/, '')) {
          fail(`${signatureName} was issued for ${signedVersion}, the plan announces ${plan.version}`);
        }
        if (!signedVersion) {
          findings.push({
            level: 'warning',
            code: 'signature-missing-version',
            message: `${signatureName} records no signed version; the client cannot bind it to the announced version`,
          });
        }
        checksums[`${canonical}.sig`] = sha256File(signaturePath);
        signatureAsset = {
          kind: 'updater-signature',
          platform: platform.key,
          name: `${canonical}.sig`,
          path: signaturePath,
          sha256: checksums[`${canonical}.sig`],
          size: statSync(signaturePath).size,
        };
      }
      checksums[canonical] = sha256File(sourcePath);
      const entry = {
        kind,
        sourceName,
        name: canonical,
        path: sourcePath,
        sha256: checksums[canonical],
        size: statSync(sourcePath).size,
        signature,
        signaturePath: kind === 'updater' ? signaturePath : null,
        signatureSha256: kind === 'updater' ? checksums[`${canonical}.sig`] : null,
        signatureSize: kind === 'updater' ? signatureAsset.size : null,
      };
      if (!assets.some((asset) => asset.name === canonical)) {
        assets.push({
          kind,
          platform: platform.key,
          name: canonical,
          path: sourcePath,
          sha256: checksums[canonical],
          size: entry.size,
        });
      } else {
        const existing = assets.find((asset) => asset.name === canonical);
        existing.kinds = [...new Set([...(existing.kinds ?? [existing.kind]), kind])];
        existing.kind = kind;
      }
      if (signatureAsset) {
        assets.push(signatureAsset);
        signatureAsset = null;
      }
      report[kind] = entry;
    }
    if (!report.updater) continue;
    if (verifyIdentity) {
      const identity = platform.key === 'darwin-aarch64'
        ? inspectMacAppArchive(report.updater.path)
        : inspectWindowsInstaller(report.updater.path);
      report.identity = identity;
      if (identity.version !== plan.version) {
        fail(`${platform.label} package reports version ${String(identity.version)}, the plan announces ${plan.version}`);
      }
      if (identity.identifier && identity.identifier !== plan.identifier) {
        fail(`${platform.label} package is built for ${identity.identifier}, the plan targets ${plan.identifier}`);
      }
      if (identity.arch && identity.arch !== platform.arch) {
        fail(`${platform.label} package is built for ${identity.arch}, the plan targets ${platform.arch}`);
      }
      if (report.installer && inspectMacDmg && platform.key === 'darwin-aarch64') {
        const dmg = inspectMacDmg(report.installer.path, {
          version: identity.version,
          identifier: identity.identifier,
          executableSha256: identity.executableSha256,
        });
        report.installerIdentity = dmg;
        if (dmg.level === 'error') fail(`macOS disk image does not match the signed package: ${dmg.message}`);
        if (dmg.level === 'warning') findings.push({ level: 'warning', code: dmg.code, message: dmg.message });
      }
    }
    platforms.push(report);
  }
  if (!platforms.length) fail('no platform package was found');
  return {
    version: plan.version,
    channel: plan.channel,
    identifier: plan.identifier,
    platforms,
    assets,
    checksums,
    findings,
    artifactDir: resolved,
  };
}
