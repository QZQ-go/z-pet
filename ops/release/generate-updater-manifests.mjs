#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  PLATFORMS,
  assertChannelVersion,
  collectReleaseAssets,
  normaliseHttpsUrl,
} from './release-plan.mjs';
import { parseVersion } from './verify-updater-feed.mjs';

/**
 * Builds one `latest.json` per explicitly enabled source from the same signed
 * updater packages.
 *
 * A first release only has a Gitea source, so a source that is not enabled here
 * needs no repository, URL, credential or network access. The legacy
 * `--github-base-url` / `--gitea-base-url` pair still works while the docs move
 * to `--source`; both forms go through the same validation.
 */

const SUPPORTED_PROVIDERS = ['gitea', 'github', 'static'];

function usage() {
  return [
    'Usage: node ops/release/generate-updater-manifests.mjs --version <semver> --artifact-dir <dir>',
    '       --source <id>:<provider>:<asset-base-url> [--source ...] --output-dir <dir>',
    '',
    'Options:',
    '  --channel <stable|test>      defaults to test for a prerelease and stable otherwise',
    '  --allow-partial-platforms    test channel only; stable always needs both platforms',
    '  --notes <text>               release notes copied into every manifest',
    '  --notes-file <file>          release notes read from a file',
    '  --github-base-url <url>      legacy: same as --source github:github:<url>',
    '  --gitea-base-url <url>       legacy: same as --source gitea:gitea:<url>',
    '',
    'Each source becomes <output-dir>/<id>/latest.json. URLs are built from the source',
    'asset base URL, so the same signed bytes can be served from several sources.',
  ].join('\n');
}

function parseSourceSpec(spec) {
  const parts = spec.split(':');
  if (parts.length < 4) throw new Error('--source expects <id>:<provider>:<https-url>');
  const [id, provider] = parts;
  const baseUrl = parts.slice(2).join(':');
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) {
    throw new Error(`source id ${JSON.stringify(id)} must be lowercase letters, digits and dashes`);
  }
  if (!SUPPORTED_PROVIDERS.includes(provider)) {
    throw new Error(`source ${id} uses unsupported provider ${JSON.stringify(provider)}`);
  }
  return { id, provider, assetBaseUrl: normaliseHttpsUrl(baseUrl, `source ${id} asset base URL`) };
}

function parseArgs(argv) {
  const values = { sources: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      console.log(usage());
      process.exit(0);
    }
    if (argument === '--allow-partial-platforms') {
      values['allow-partial-platforms'] = true;
      continue;
    }
    if (!argument.startsWith('--')) throw new Error(`unexpected argument: ${argument}`);
    const key = argument.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for --${key}`);
    if (key === 'source') {
      values.sources.push(parseSourceSpec(value));
    } else {
      values[key] = value;
    }
    index += 1;
  }
  for (const key of ['version', 'artifact-dir', 'output-dir']) {
    if (!values[key]) throw new Error(`missing required option --${key}`);
  }
  if (!values.sources.length && values['github-base-url']) {
    values.sources.push(parseSourceSpec(`github:github:${values['github-base-url']}`));
  }
  if (!values.sources.length && values['gitea-base-url']) {
    values.sources.push(parseSourceSpec(`gitea:gitea:${values['gitea-base-url']}`));
  }
  if (!values.sources.length) throw new Error('missing required option --source');
  const ids = new Set();
  for (const source of values.sources) {
    if (ids.has(source.id)) throw new Error(`duplicate source id: ${source.id}`);
    ids.add(source.id);
  }
  const parsedVersion = parseVersion(values.version);
  if (!parsedVersion) throw new Error(`version must be a semver value, received ${values.version}`);
  const channel = values.channel ?? (parsedVersion.prerelease.length ? 'test' : 'stable');
  assertChannelVersion(channel, values.version);
  if (channel === 'stable' && values['allow-partial-platforms']) {
    throw new Error('--allow-partial-platforms is only valid for the controlled test channel');
  }
  values.channel = channel;
  return values;
}

/**
 * Builds the manifests without writing them, so the gate can be tested and
 * inspected before a single byte moves.
 */
export function buildManifests({
  version,
  artifactDir,
  sources,
  channel = null,
  allowPartialPlatforms = false,
  notes = '',
}) {
  const parsedVersion = parseVersion(version);
  if (!parsedVersion) throw new Error(`version must be a semver value, received ${version}`);
  const resolvedChannel = channel ?? (parsedVersion.prerelease.length ? 'test' : 'stable');
  assertChannelVersion(resolvedChannel, version);
  if (resolvedChannel === 'stable' && allowPartialPlatforms) {
    throw new Error('a stable announcement needs both platforms');
  }
  if (!Array.isArray(sources) || !sources.length) throw new Error('at least one source is required');
  const seen = new Set();
  const normalised = sources.map((source) => {
    if (!SUPPORTED_PROVIDERS.includes(source.provider)) {
      throw new Error(`source ${source.id} uses unsupported provider ${JSON.stringify(source.provider)}`);
    }
    if (seen.has(source.id)) throw new Error(`duplicate source id: ${source.id}`);
    seen.add(source.id);
    return {
      id: source.id,
      provider: source.provider,
      assetBaseUrl: normaliseHttpsUrl(source.assetBaseUrl, `source ${source.id} asset base URL`),
    };
  });
  const inventory = collectReleaseAssets({
    plan: {
      version,
      channel: resolvedChannel,
      artifactDir,
      identifier: 'unused-by-manifest-generation',
      targetPlatforms: PLATFORMS.map((platform) => platform.key),
    },
    artifactDir,
    allowPartialPlatforms,
    verifyIdentity: false,
    requireInstaller: false,
  });
  const publishedAt = new Date().toISOString();
  const checksums = { ...inventory.checksums };
  const manifests = {};
  for (const source of normalised) {
    const platforms = {};
    for (const platform of inventory.platforms) {
      platforms[platform.key] = {
        signature: platform.updater.signature,
        url: `${source.assetBaseUrl}/${encodeURIComponent(platform.updater.name)}`,
      };
    }
    manifests[source.id] = {
      version,
      notes,
      pub_date: publishedAt,
      platforms,
    };
  }
  return { manifests, checksums, sources: normalised, inventory };
}

export function writeManifests(result, outputDir) {
  const resolved = path.resolve(outputDir);
  mkdirSync(resolved, { recursive: true });
  for (const [source, manifest] of Object.entries(result.manifests)) {
    const directory = path.join(resolved, source);
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  }
  writeFileSync(path.join(resolved, 'artifacts.sha256.json'), `${JSON.stringify(result.checksums, null, 2)}\n`);
  const sums = Object.entries(result.checksums).map(([name, hash]) => `${hash}  ${name}`).join('\n');
  writeFileSync(path.join(resolved, 'SHA256SUMS'), `${sums}\n`);
  return resolved;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (!existsSync(options['artifact-dir'])) {
      throw new Error(`artifact directory does not exist: ${path.resolve(options['artifact-dir'])}`);
    }
    const notes = options['notes-file']
      ? readFileSync(path.resolve(options['notes-file']), 'utf8').trim()
      : options.notes ?? '';
    const result = buildManifests({
      version: options.version,
      artifactDir: options['artifact-dir'],
      sources: options.sources,
      channel: options.channel,
      allowPartialPlatforms: Boolean(options['allow-partial-platforms']),
      notes,
    });
    const directory = writeManifests(result, options['output-dir']);
    console.log(`Generated ${Object.keys(result.manifests).join(', ')} latest.json for ${options.version} in ${directory}`);
  } catch (error) {
    console.error(`release gate must block: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  }
}
