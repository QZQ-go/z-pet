#!/usr/bin/env node

import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { evaluateVersion, inspectSignature, parseVersion } from './verify-updater-feed.mjs';
import {
  sha256File,
  validateRemoteDirectory,
  validateSshDestination,
} from './release-plan.mjs';

export { validateRemoteDirectory, validateSshDestination };

/**
 * Publish one signed updater artifact set to a controlled feed channel.
 *
 * z-pet never uses Gitea's `releases/latest/download/<asset>` route: Gitea 1.27.3 does
 * not implement it and the source repository is private. Both the stable and the test
 * channel are therefore plain HTTPS directories on qzq.zone (`/z-pet-updates/<channel>/`),
 * which this script fills. It never touches GitHub and never decides a release: the
 * maintainer still chooses the version and runs it.
 */
const PLATFORMS = [
  {
    key: 'darwin-aarch64',
    label: 'macOS Apple Silicon',
    matches: (name) => name.endsWith('.app.tar.gz'),
    canonical: (version) => `z-pet_${version}_aarch64.app.tar.gz`,
  },
  {
    key: 'windows-x86_64',
    label: 'Windows x64 NSIS',
    matches: (name) => name.endsWith('.exe'),
    canonical: (version) => `z-pet_${version}_x64-setup.exe`,
  },
];

const CHANNELS = ['stable', 'test'];

function usage() {
  return [
    'Usage: node ops/release/publish-update-channel.mjs --channel <stable|test> --version <semver>',
    '       --artifact-dir <dir> --feed-base-url <https-url> [--current-version <semver>]',
    '       [--notes-file <file>] [--staging-dir <dir>] [--allow-partial-platforms]',
    '       [--asset-base-url <https-url>] [--ssh <host> --remote-dir <dir> --apply]',
    '       [--verify-url <url>]',
    '',
    'Dry run by default: the script stages, names and hashes the artifacts and prints the',
    'result, but only uploads when --apply is given together with --ssh and --remote-dir.',
    'The test channel is served from an unguessable path segment; pass its URL explicitly,',
    'never commit it. Official channels require both platforms; --allow-partial-platforms',
    'exists for single-platform acceptance runs.',
  ].join('\n');
}

function parseArgs(argv) {
  const values = {};
  const flags = new Set(['allow-partial-platforms', 'apply', 'help', 'h']);
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('--')) throw new Error(`unexpected argument: ${argument}`);
    const key = argument.slice(2);
    if (flags.has(key)) {
      if (key === 'help' || key === 'h') {
        console.log(usage());
        process.exit(0);
      }
      values[key] = true;
      continue;
    }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for --${key}`);
    values[key] = value;
    index += 1;
  }
  for (const key of ['channel', 'version', 'artifact-dir', 'feed-base-url']) {
    if (!values[key]) throw new Error(`missing required option --${key}`);
  }
  if (!CHANNELS.includes(values.channel)) throw new Error(`channel must be one of ${CHANNELS.join(', ')}`);
  if (values.channel === 'stable' && values.version.includes('-')) {
    throw new Error('the stable channel accepts finished versions only');
  }
  if (values.channel === 'stable' && values['allow-partial-platforms']) {
    throw new Error('--allow-partial-platforms is only valid for the controlled test channel');
  }
  if (values['asset-base-url']) normaliseFeedBaseUrl(values['asset-base-url']);
  if (values.apply && (!values.ssh || !values['remote-dir'])) {
    throw new Error('--apply requires both --ssh and --remote-dir');
  }
  if (values.apply) {
    validateSshDestination(values.ssh);
    validateRemoteDirectory(values['remote-dir']);
  }
  return values;
}

export function normaliseFeedBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('feed-base-url must be an absolute URL');
  }
  if (url.protocol !== 'https:') throw new Error('feed-base-url must use https');
  if (url.username || url.password) throw new Error('feed-base-url must not contain credentials');
  if (url.search || url.hash) throw new Error('feed-base-url must not carry a query or fragment');
  return url.toString().replace(/\/$/, '');
}

function assertVersion(version) {
  if (!parseVersion(version)) throw new Error(`version must be a semver value, received ${version}`);
}

export function redactChannelUrl(value) {
  return String(value).replace(/(\/test\/)[^/?#]+/i, '$1[redacted]');
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

/**
 * Selects exactly one updater artifact per platform. A directory holding two versions of
 * the same platform is ambiguous on purpose: picking one silently is how a feed ends up
 * announcing a version whose bytes came from another build.
 */
export function selectArtifacts(artifactDir, { allowPartialPlatforms = false } = {}) {
  const resolved = path.resolve(artifactDir);
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new Error(`artifact directory does not exist: ${resolved}`);
  }
  const files = readdirSync(resolved);
  if (files.some((name) => name.toLowerCase().endsWith('.msi'))) {
    throw new Error('MSI assets are not supported; the Windows channel is NSIS only');
  }
  const selected = [];
  for (const platform of PLATFORMS) {
    const candidates = files.filter((name) => !name.endsWith('.sig') && platform.matches(name));
    if (candidates.length > 1) {
      throw new Error(`${platform.label} is ambiguous: found ${candidates.join(', ')}`);
    }
    if (!candidates.length) {
      if (allowPartialPlatforms) continue;
      throw new Error(`${platform.label} artifact is missing from ${resolved}`);
    }
    const artifact = candidates[0];
    const signature = `${artifact}.sig`;
    if (!existsSync(path.join(resolved, signature))) {
      throw new Error(`missing updater signature ${signature}`);
    }
    if (!readFileSync(path.join(resolved, signature), 'utf8').trim()) {
      throw new Error(`updater signature ${signature} is empty`);
    }
    selected.push({ ...platform, artifact, signature, sourceDir: resolved });
  }
  if (!selected.length) throw new Error(`no updater artifact found in ${resolved}`);
  return selected;
}

function sha256(file) {
  return sha256File(file);
}

/**
 * Stages the artifacts under their versioned names and builds the channel manifest.
 * `pub_date` is supplied by the caller so a re-run of the same inputs is reproducible in tests.
 *
 * `assetBaseUrl` exists because the first-release channel points its package URLs
 * at immutable version assets on another host (a public Gitea release) while the
 * manifest itself stays in the static channel directory. It defaults to the feed
 * directory, which is what the controlled test channel has always used.
 */
export function stageChannel({
  version,
  artifacts,
  feedBaseUrl,
  assetBaseUrl = null,
  stagingDir,
  notes = '',
  publishedAt = new Date().toISOString(),
}) {
  assertVersion(version);
  const baseUrl = normaliseFeedBaseUrl(feedBaseUrl);
  const resolvedAssetBase = assetBaseUrl ? normaliseFeedBaseUrl(assetBaseUrl) : baseUrl;
  const resolvedStaging = path.resolve(stagingDir);
  mkdirSync(resolvedStaging, { recursive: true });
  const platforms = {};
  const checksums = {};
  const planned = [];
  for (const item of artifacts) {
    if (item.url) {
      let assetUrl;
      try {
        assetUrl = new URL(item.url);
      } catch {
        throw new Error(`${item.label} asset URL must be absolute`);
      }
      if (assetUrl.protocol !== 'https:') throw new Error(`${item.label} asset URL must use https`);
      if (assetUrl.search || assetUrl.hash) throw new Error(`${item.label} asset URL must not carry a query or fragment`);
      if (assetUrl.username || assetUrl.password) throw new Error(`${item.label} asset URL must not embed credentials`);
    }
    const stagedName = item.canonical(version);
    const stagedPath = path.join(resolvedStaging, stagedName);
    const stagedSignaturePath = `${stagedPath}.sig`;
    copyFileSync(path.join(item.sourceDir, item.artifact), stagedPath);
    copyFileSync(path.join(item.sourceDir, item.signature), stagedSignaturePath);
    const signature = readFileSync(stagedSignaturePath, 'utf8').trim();
    const findings = inspectSignature(signature, version).filter((finding) => finding.level === 'error');
    if (findings.length) {
      throw new Error(`${item.label} signature is not publishable: ${findings.map((item) => item.message).join('; ')}`);
    }
    checksums[stagedName] = sha256File(stagedPath);
    checksums[`${stagedName}.sig`] = sha256File(stagedSignaturePath);
    platforms[item.key] = {
      signature,
      // An explicit URL wins: the first release serves packages from immutable
      // Gitea attachments, whose addresses the API returns per asset.
      url: item.url ?? `${resolvedAssetBase}/${encodeURIComponent(stagedName)}`,
    };
    planned.push({
      platform: item.key,
      label: item.label,
      artifact: stagedName,
      signature: `${stagedName}.sig`,
      sha256: checksums[stagedName],
      url: platforms[item.key].url,
    });
  }
  const manifest = { version, notes, pub_date: publishedAt, platforms };
  writeFileSync(path.join(resolvedStaging, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(path.join(resolvedStaging, 'artifacts.sha256.json'), `${JSON.stringify(checksums, null, 2)}\n`);
  const sums = Object.entries(checksums).map(([name, hash]) => `${hash}  ${name}`).join('\n');
  writeFileSync(path.join(resolvedStaging, 'SHA256SUMS'), `${sums}\n`);
  return { manifest, checksums, planned, stagingDir: resolvedStaging };
}

/**
 * Refuses to publish a channel that would not move an installed client. A feed whose
 * announced version is not strictly newer than the baseline is not a test, it is a
 * download that silently does nothing.
 */
export function assertUpgradeDirection(currentVersion, announcedVersion) {
  if (!currentVersion) return 'unknown-baseline';
  const decision = evaluateVersion(currentVersion, announcedVersion);
  if (decision !== 'update-available') {
    throw new Error(`announced version ${announcedVersion} is not newer than ${currentVersion} (${decision})`);
  }
  return decision;
}

export function buildRemotePublishScript({ remoteDir, remoteStage, token, version, assets, manifestHash, previousVersion = null }) {
  validateRemoteDirectory(remoteDir);
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('publish token must be 32 lowercase hex characters');
  if (remoteStage !== `${remoteDir}/.z-pet-publish-${token}`) throw new Error('remote staging directory does not match this transaction');
  if (!/^[a-f0-9]{64}$/.test(manifestHash)) throw new Error('manifest hash must be a SHA-256 digest');
  assertVersion(version);
  if (previousVersion !== null) assertVersion(previousVersion);
  if (!assets.length) throw new Error('at least one asset is required');
  for (const asset of assets) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(asset.name)) throw new Error('asset name is not safe for remote publication');
    if (!/^[a-f0-9]{64}$/.test(asset.hash)) throw new Error(`asset hash is invalid for ${asset.name}`);
  }
  const preflight = assets.map(({ name, hash }) => `
name=${shellQuote(name)}
expected=${shellQuote(hash)}
target="$live/$name"
if [ -L "$target" ]; then
  echo "immutable asset collision: $name is a symlink" >&2
  exit 1
fi
if [ -e "$target" ]; then
  if [ ! -f "$target" ]; then
    echo "immutable asset collision: $name is not a regular file" >&2
    exit 1
  fi
  existing=$(sha256sum -- "$target" | cut -d ' ' -f 1)
  if [ "$existing" != "$expected" ]; then
    echo "immutable asset collision: $name has different content" >&2
    exit 1
  fi
fi`).join('\n');
  const publishAssets = assets.map(({ name, hash }) => `
name=${shellQuote(name)}
expected=${shellQuote(hash)}
target="$live/$name"
chmod 0644 -- "$stage/$name"
if [ ! -e "$target" ]; then
  if ! ln -- "$stage/$name" "$target" 2>/dev/null; then
    if [ ! -f "$target" ] || [ -L "$target" ] || [ "$(sha256sum -- "$target" | cut -d ' ' -f 1)" != "$expected" ]; then
      echo "could not publish immutable asset: $name" >&2
      exit 1
    fi
  fi
fi`).join('\n');
  const versionGuard = previousVersion === null
    ? ''
    : `
current_version=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$live/latest.json" | head -n 1)
if [ -z "$current_version" ]; then
  echo "cannot read the announced version of the live manifest" >&2
  exit 1
fi
if [ "$current_version" = ${shellQuote(version)} ]; then
  echo "already-announced $current_version"
  exit 0
fi
if [ "$current_version" != ${shellQuote(previousVersion)} ]; then
  echo "the live manifest announces $current_version, this plan was prepared against ${previousVersion}" >&2
  exit 1
fi`;
  return `set -eu
umask 077
stage=${shellQuote(remoteStage)}
live=${shellQuote(remoteDir)}
manifest_temp="$live/.latest.json.${token}"
cleanup() {
  rm -rf -- "$stage"
  rm -f -- "$manifest_temp"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

(cd "$stage" && sha256sum --check SHA256SUMS)
manifest_actual=$(sha256sum -- "$stage/latest.json" | cut -d ' ' -f 1)
if [ "$manifest_actual" != ${shellQuote(manifestHash)} ]; then
  echo "uploaded manifest checksum mismatch" >&2
  exit 1
fi
if [ -L "$live" ] || [ -d "$live/latest.json" ]; then
  echo "unsafe live feed directory or manifest destination" >&2
  exit 1
fi
exec 9>"$live/.publish.lock"
flock -x 9
if [ -f "$live/latest.json" ]; then
${versionGuard || ':'}
fi

${preflight}

chmod a+rx -- "$live"
${publishAssets}

chmod 0644 -- "$stage/latest.json"
mv -- "$stage/latest.json" "$manifest_temp"
mv -f -- "$manifest_temp" "$live/latest.json"
printf 'published %s\\n' ${shellQuote(version)}
`;
}

function runRemote(ssh, script, run = execFileSync) {
  try {
    return run('ssh', [ssh, 'sh -s'], { input: script, encoding: 'utf8' });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? `exit ${error.status}` : 'transport error';
    throw new Error(`remote update-channel publication failed (${status})`);
  }
}

/**
 * Replaces the live manifest with one that differs only in its package URLs.
 * A rewrite keeps the announced version, so the version guard of a release
 * cannot protect it: instead the script takes the same lock as a release and,
 * under that lock, insists that the live manifest is still the exact bytes the
 * operator prepared against. A newer announcement, or an earlier rewrite, is
 * left alone and reported.
 */
export function buildRemoteRewriteScript({ remoteDir, remoteStage, token, version, expectedOldManifestHash, manifestHash }) {
  validateRemoteDirectory(remoteDir);
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('publish token must be 32 lowercase hex characters');
  if (remoteStage !== `${remoteDir}/.z-pet-publish-${token}`) throw new Error('remote staging directory does not match this transaction');
  for (const [label, value] of [['manifest hash', manifestHash], ['expected old manifest hash', expectedOldManifestHash]]) {
    if (!/^[a-f0-9]{64}$/.test(value)) throw new Error(`${label} must be a SHA-256 digest`);
  }
  if (expectedOldManifestHash === manifestHash) throw new Error('the rewritten manifest must differ from the live one');
  assertVersion(version);
  return `set -eu
umask 077
stage=${shellQuote(remoteStage)}
live=${shellQuote(remoteDir)}
manifest_temp="$live/.latest.json.${token}"
cleanup() {
  rm -rf -- "$stage"
  rm -f -- "$manifest_temp"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

manifest_actual=$(sha256sum -- "$stage/latest.json" | cut -d ' ' -f 1)
if [ "$manifest_actual" != ${shellQuote(manifestHash)} ]; then
  echo "uploaded manifest checksum mismatch" >&2
  exit 1
fi
if [ -L "$live" ] || [ -d "$live/latest.json" ]; then
  echo "unsafe live feed directory or manifest destination" >&2
  exit 1
fi
exec 9>"$live/.publish.lock"
flock -x 9
if [ ! -f "$live/latest.json" ]; then
  echo "there is no live manifest to rewrite" >&2
  exit 1
fi
current_hash=$(sha256sum -- "$live/latest.json" | cut -d ' ' -f 1)
if [ "$current_hash" = ${shellQuote(manifestHash)} ]; then
  echo "already-rewritten ${version}"
  exit 0
fi
if [ "$current_hash" != ${shellQuote(expectedOldManifestHash)} ]; then
  echo "the live manifest is not the one this rewrite was prepared against (sha256 $current_hash)" >&2
  exit 1
fi
current_version=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$live/latest.json" | head -n 1)
if [ "$current_version" != ${shellQuote(version)} ]; then
  echo "the live manifest announces $current_version; this rewrite keeps ${version}" >&2
  exit 1
fi
chmod 0644 -- "$stage/latest.json"
mv -- "$stage/latest.json" "$manifest_temp"
mv -f -- "$manifest_temp" "$live/latest.json"
printf 'rewritten %s\\n' ${shellQuote(version)}
`;
}

export class RewriteRefused extends Error {
  constructor(reason) {
    super(`the live feed was left untouched: ${reason}`);
    this.name = 'RewriteRefused';
    this.reason = reason;
  }
}

/**
 * The remote half of a rewrite: stage the new manifest, then let the script
 * decide under the lock. A refusal carries the remote reason so the receipt
 * can say what was found instead of a bare exit status.
 */
export function rewriteManifest({ manifestFile, ssh, remoteDir, version, expectedOldManifestHash, run = execFileSync }) {
  validateSshDestination(ssh);
  validateRemoteDirectory(remoteDir);
  const token = randomBytes(16).toString('hex');
  const remoteStage = `${remoteDir}/.z-pet-publish-${token}`;
  // Built before the first call: a transaction that cannot be right never reaches the host.
  const script = buildRemoteRewriteScript({
    remoteDir,
    remoteStage,
    token,
    version,
    expectedOldManifestHash,
    manifestHash: sha256File(manifestFile),
  });
  const remote = (text) => run('ssh', [ssh, 'sh -s'], { input: text, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  remote(`set -eu\n[ -d ${shellQuote(remoteDir)} ] && [ ! -L ${shellQuote(remoteDir)} ] || {
  echo "the live feed directory ${remoteDir} does not exist" >&2
  exit 1
}\nmkdir -m 700 -- ${shellQuote(remoteStage)}\n`);
  try {
    run('scp', [manifestFile, `${ssh}:${remoteStage}/`], { stdio: 'ignore' });
    const output = remote(script);
    if (typeof output === 'string' && output.includes(`already-rewritten ${version}`)) {
      return { replaced: false, alreadyRewritten: true };
    }
    return { replaced: true, alreadyRewritten: false };
  } catch (error) {
    try {
      remote(`rm -rf -- ${shellQuote(remoteStage)}\n`);
    } catch {
      // An unreachable host can leave only the private staging directory.
    }
    const reason = String(error?.stderr ?? '').trim().split('\n').filter(Boolean).at(-1);
    if (reason) throw new RewriteRefused(reason);
    const status = Number.isInteger(error?.status) ? `exit ${error.status}` : 'transport error';
    throw new Error(`secure manifest transfer failed (${status})`);
  }
}

export function upload(stagingDir, ssh, remoteDir, result, version, run = execFileSync, { previousVersion = null } = {}) {
  validateSshDestination(ssh);
  validateRemoteDirectory(remoteDir);
  const token = randomBytes(16).toString('hex');
  const remoteStage = `${remoteDir}/.z-pet-publish-${token}`;
  runRemote(ssh, `set -eu\nmkdir -p -- ${shellQuote(remoteDir)}\n[ ! -L ${shellQuote(remoteDir)} ]\nmkdir -m 700 -- ${shellQuote(remoteStage)}\n`, run);
  const assetNames = result.planned.flatMap((item) => [item.artifact, item.signature]);
  const uploadNames = [...assetNames, 'SHA256SUMS', 'latest.json'];
  try {
    run('scp', [...uploadNames.map((name) => path.join(stagingDir, name)), `${ssh}:${remoteStage}/`], { stdio: 'ignore' });
    const assets = assetNames.map((name) => ({ name, hash: result.checksums[name] }));
    const manifestHash = sha256File(path.join(stagingDir, 'latest.json'));
    const output = runRemote(
      ssh,
      buildRemotePublishScript({ remoteDir, remoteStage, token, version, assets, manifestHash, previousVersion }),
      run,
    );
    // Re-running a plan that already published this version is a success, not a
    // conflict: the remote script reports it and leaves the live manifest alone.
    if (typeof output === 'string' && output.includes(`already-announced ${version}`)) {
      console.log(`remote feed already announces ${version}; nothing replaced`);
      return { alreadyAnnounced: true };
    }
  } catch (error) {
    try {
      runRemote(ssh, `rm -rf -- ${shellQuote(remoteStage)}\n`, run);
    } catch {
      // An unreachable host can leave only the private staging directory.
    }
    if (error instanceof Error && error.message.startsWith('remote update-channel')) throw error;
    const status = Number.isInteger(error?.status) ? `exit ${error.status}` : 'transport error';
    throw new Error(`secure file transfer failed (${status})`);
  }
  console.log(`remote feed verified and manifest published for ${version}`);
}

function httpGetJson(url) {
  if (!url.startsWith('https:')) return Promise.reject(new Error('verify-url must use https'));
  return import('node:https').then((module) => new Promise((resolve, reject) => {
    module
      .get(url, (response) => {
        if (response.statusCode !== 200) {
          reject(new Error(`GET ${redactChannelUrl(url)} returned ${response.statusCode}`));
          response.resume();
          return;
        }
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (error) {
            reject(new Error(`GET ${redactChannelUrl(url)} did not return JSON`));
          }
        });
      })
      .on('error', reject);
  }));
}

export function report(result, options) {
  const { manifest, planned, stagingDir } = result;
  console.log(`channel ${options.channel} version ${manifest.version}`);
  for (const item of planned) {
    console.log(`  ${item.platform.padEnd(16)} ${item.artifact}  sha256 ${item.sha256}`);
  }
  console.log(`  latest.json -> ${stagingDir}/latest.json`);
  console.log(`  feed base   ${redactChannelUrl(options['feed-base-url'])}`);
  if (options['current-version']) {
    console.log(`  decision    ${options['current-version']} -> ${manifest.version}: update-available`);
  }
  if (!options.apply) {
    console.log('');
    console.log('dry run: nothing uploaded. Re-run with --apply --ssh <host> --remote-dir <dir> to publish.');
    if (options.ssh && options['remote-dir']) {
      console.log(`planned upload: scp with SSH to ${options.ssh} (remote directory configured)`);
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertVersion(options.version);
  normaliseFeedBaseUrl(options['feed-base-url']);
  const notes = options['notes-file'] ? readFileSync(path.resolve(options['notes-file']), 'utf8').trim() : '';
  const artifacts = selectArtifacts(options['artifact-dir'], {
    allowPartialPlatforms: Boolean(options['allow-partial-platforms']),
  });
  if (options['current-version']) assertUpgradeDirection(options['current-version'], options.version);
  const stagingDir = options['staging-dir']
    ? path.resolve(options['staging-dir'])
    : path.join(os.tmpdir(), `z-pet-feed-${options.channel}-${Date.now()}`);
  const result = stageChannel({
    version: options.version,
    artifacts,
    feedBaseUrl: options['feed-base-url'],
    assetBaseUrl: options['asset-base-url'] ?? null,
    stagingDir,
    notes,
  });
  report(result, options);
  if (options.apply) {
    upload(result.stagingDir, options.ssh, options['remote-dir'], result, options.version, undefined, {
      previousVersion: options['current-version'] ?? null,
    });
  }
  if (options['verify-url']) {
    const published = await httpGetJson(options['verify-url']);
    if (published.version !== options.version) {
      throw new Error(`${redactChannelUrl(options['verify-url'])} announces ${published.version}, expected ${options.version}`);
    }
    console.log(`verified ${redactChannelUrl(options['verify-url'])} -> ${published.version}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`channel publish blocked: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  });
}
