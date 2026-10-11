#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SUPPORTED_PLATFORMS = [
  { key: 'darwin-aarch64', label: 'macOS Apple Silicon', extensions: ['.app.tar.gz'] },
  { key: 'windows-x86_64', label: 'Windows x64 NSIS', extensions: ['.exe'] },
];

function usage() {
  return [
    'Usage: node ops/release/generate-updater-manifests.mjs --version <semver> --artifact-dir <dir>',
    '       --github-base-url <url> --gitea-base-url <url> --output-dir <dir>',
    '',
    'The artifact directory must contain one updater artifact and matching .sig per supported platform.',
    'URLs are built from each source base URL, so the same signed bytes can be uploaded to both sources.',
  ].join('\n');
}

function parseArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      console.log(usage());
      process.exit(0);
    }
    if (!argument.startsWith('--')) throw new Error(`unexpected argument: ${argument}`);
    const key = argument.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for --${key}`);
    values[key] = value;
    index += 1;
  }
  const required = ['version', 'artifact-dir', 'github-base-url', 'gitea-base-url', 'output-dir'];
  for (const key of required) {
    if (!values[key]) throw new Error(`missing required option --${key}`);
  }
  return values;
}

function assertVersion(version) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`version must be a semver value, received ${version}`);
  }
}

function normaliseBaseUrl(value, name) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute URL`);
  }
  if (url.protocol !== 'https:') throw new Error(`${name} must use https`);
  return url.toString().replace(/\/$/, '');
}

function isUpdaterArtifact(name, platform) {
  return platform.extensions.some((extension) => name.endsWith(extension))
    && !name.endsWith('.sig')
    && !name.endsWith('.msi')
    && !name.includes('MSI');
}

function findArtifact(artifactDir, platform, version) {
  const files = readdirSync(artifactDir);
  if (files.some((name) => name.endsWith('.msi') || name.toUpperCase().includes('MSI'))) {
    throw new Error('MSI assets are not supported; Windows release channel is NSIS only');
  }
  const candidates = files
    .filter((name) => isUpdaterArtifact(name, platform))
    .filter((name) => !name.endsWith('.msi'));
  if (candidates.length !== 1) {
    throw new Error(`${platform.label} requires exactly one updater artifact (${platform.extensions.join(' or ')}), found: ${candidates.join(', ') || 'none'}`);
  }
  const artifact = candidates[0];
  if (!artifact.includes(version)) {
    throw new Error(`${platform.label} artifact ${artifact} does not contain requested version ${version}`);
  }
  const signature = `${artifact}.sig`;
  if (!existsSync(path.join(artifactDir, signature))) {
    throw new Error(`missing updater signature ${signature}`);
  }
  if (!readFileSync(path.join(artifactDir, signature), 'utf8').trim()) {
    throw new Error(`updater signature ${signature} is empty`);
  }
  return { artifact, signature };
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function encodedArtifactUrl(baseUrl, artifact) {
  return `${baseUrl}/${artifact.split('/').map(encodeURIComponent).join('/')}`;
}

export function buildManifests({ version, artifactDir, githubBaseUrl, giteaBaseUrl, outputDir, notes = '' }) {
  assertVersion(version);
  const resolvedArtifactDir = path.resolve(artifactDir);
  if (!existsSync(resolvedArtifactDir) || !statSync(resolvedArtifactDir).isDirectory()) {
    throw new Error(`artifact directory does not exist: ${resolvedArtifactDir}`);
  }
  const sources = [
    ['github', normaliseBaseUrl(githubBaseUrl, 'github-base-url')],
    ['gitea', normaliseBaseUrl(giteaBaseUrl, 'gitea-base-url')],
  ];
  const artifacts = Object.fromEntries(SUPPORTED_PLATFORMS.map((platform) => [platform.key, findArtifact(resolvedArtifactDir, platform, version)]));
  const publishedAt = new Date().toISOString();
  const checksums = {};
  for (const platform of SUPPORTED_PLATFORMS) {
    const item = artifacts[platform.key];
    checksums[item.artifact] = sha256(path.join(resolvedArtifactDir, item.artifact));
    checksums[item.signature] = sha256(path.join(resolvedArtifactDir, item.signature));
  }
  const manifests = {};
  for (const [source, baseUrl] of sources) {
    const platforms = {};
    for (const platform of SUPPORTED_PLATFORMS) {
      const item = artifacts[platform.key];
      platforms[platform.key] = {
        signature: readFileSync(path.join(resolvedArtifactDir, item.signature), 'utf8').trim(),
        url: encodedArtifactUrl(baseUrl, item.artifact),
      };
    }
    manifests[source] = {
      version,
      notes,
      pub_date: publishedAt,
      platforms,
    };
  }
  return { manifests, checksums, artifacts };
}

function writeManifests(result, outputDir) {
  mkdirSync(outputDir, { recursive: true });
  for (const [source, manifest] of Object.entries(result.manifests)) {
    const directory = path.join(outputDir, source);
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  }
  writeFileSync(path.join(outputDir, 'artifacts.sha256.json'), `${JSON.stringify(result.checksums, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const result = buildManifests({
      version: options.version,
      artifactDir: options['artifact-dir'],
      githubBaseUrl: options['github-base-url'],
      giteaBaseUrl: options['gitea-base-url'],
      outputDir: options['output-dir'],
      notes: options.notes ?? '',
    });
    writeManifests(result, path.resolve(options['output-dir']));
    console.log(`Generated GitHub and Gitea latest.json for ${options.version}`);
  } catch (error) {
    console.error(`release gate must block: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  }
}
