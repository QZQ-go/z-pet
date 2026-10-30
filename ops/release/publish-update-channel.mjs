#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { evaluateVersion, inspectSignature, parseVersion } from './verify-updater-feed.mjs';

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
    '       [--ssh <host> --remote-dir <dir> --apply] [--verify-url <url>]',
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
  if (values.apply && (!values.ssh || !values['remote-dir'])) {
    throw new Error('--apply requires both --ssh and --remote-dir');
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
  if (url.search || url.hash) throw new Error('feed-base-url must not carry a query or fragment');
  return url.toString().replace(/\/$/, '');
}

function assertVersion(version) {
  if (!parseVersion(version)) throw new Error(`version must be a semver value, received ${version}`);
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
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/**
 * Stages the artifacts under their versioned names and builds the channel manifest.
 * `pub_date` is supplied by the caller so a re-run of the same inputs is reproducible in tests.
 */
export function stageChannel({
  version,
  artifacts,
  feedBaseUrl,
  stagingDir,
  notes = '',
  publishedAt = new Date().toISOString(),
}) {
  assertVersion(version);
  const baseUrl = normaliseFeedBaseUrl(feedBaseUrl);
  const resolvedStaging = path.resolve(stagingDir);
  mkdirSync(resolvedStaging, { recursive: true });
  const platforms = {};
  const checksums = {};
  const planned = [];
  for (const item of artifacts) {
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
    checksums[stagedName] = sha256(stagedPath);
    checksums[`${stagedName}.sig`] = sha256(stagedSignaturePath);
    platforms[item.key] = {
      signature,
      url: `${baseUrl}/${encodeURIComponent(stagedName)}`,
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

function upload(stagingDir, ssh, remoteDir) {
  execFileSync('ssh', [ssh, 'mkdir', '-p', remoteDir], { stdio: 'inherit' });
  // macOS ships openrsync, which has no --chmod; fix readability in a separate step so the
  // same code path works against both the local rsync and a GNU rsync on Linux hosts.
  execFileSync('rsync', ['-a', `${stagingDir}/`, `${ssh}:${remoteDir}/`], { stdio: 'inherit' });
  execFileSync('ssh', [ssh, `chmod -R a+rX ${remoteDir}`], { stdio: 'inherit' });
}

function verifyRemote({ ssh, remoteDir, version }) {
  execFileSync('ssh', [ssh, `cd ${remoteDir} && sha256sum -c SHA256SUMS`], { stdio: 'inherit' });
  const remoteManifest = JSON.parse(execFileSync('ssh', [ssh, `cat ${remoteDir}/latest.json`], { encoding: 'utf8' }));
  if (remoteManifest.version !== version) {
    throw new Error(`remote manifest announces ${remoteManifest.version}, expected ${version}`);
  }
  console.log(`remote ${remoteDir} verified for ${version}`);
}

function httpGetJson(url) {
  if (!url.startsWith('https:')) return Promise.reject(new Error('verify-url must use https'));
  return import('node:https').then((module) => new Promise((resolve, reject) => {
    module
      .get(url, (response) => {
        if (response.statusCode !== 200) {
          reject(new Error(`GET ${url} returned ${response.statusCode}`));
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
            reject(new Error(`GET ${url} did not return JSON: ${error instanceof Error ? error.message : String(error)}`));
          }
        });
      })
      .on('error', reject);
  }));
}

function report(result, options) {
  const { manifest, planned, stagingDir } = result;
  console.log(`channel ${options.channel} version ${manifest.version}`);
  for (const item of planned) {
    console.log(`  ${item.platform.padEnd(16)} ${item.artifact}  sha256 ${item.sha256}`);
  }
  console.log(`  latest.json -> ${stagingDir}/latest.json`);
  console.log(`  feed base   ${options['feed-base-url']}`);
  if (options['current-version']) {
    console.log(`  decision    ${options['current-version']} -> ${manifest.version}: update-available`);
  }
  if (!options.apply) {
    console.log('');
    console.log('dry run: nothing uploaded. Re-run with --apply --ssh <host> --remote-dir <dir> to publish.');
    if (options.ssh && options['remote-dir']) {
      console.log(`planned upload: rsync -a ${stagingDir}/ ${options.ssh}:${options['remote-dir']}/`);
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
    stagingDir,
    notes,
  });
  report(result, options);
  if (options.apply) {
    upload(result.stagingDir, options.ssh, options['remote-dir']);
    verifyRemote({
      ssh: options.ssh,
      remoteDir: options['remote-dir'],
      version: options.version,
    });
  }
  if (options['verify-url']) {
    const published = await httpGetJson(options['verify-url']);
    if (published.version !== options.version) {
      throw new Error(`${options['verify-url']} announces ${published.version}, expected ${options.version}`);
    }
    console.log(`verified ${options['verify-url']} -> ${published.version}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`channel publish blocked: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  });
}
