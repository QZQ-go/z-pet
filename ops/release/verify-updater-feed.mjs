#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const OFFICIAL_PLATFORMS = [
  { key: 'darwin-aarch64', artifactSuffix: '.app.tar.gz', label: 'macOS Apple Silicon' },
  { key: 'windows-x86_64', artifactSuffix: '.exe', label: 'Windows x64 NSIS' },
];

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const SOURCES = ['github', 'gitea'];

function usage() {
  return [
    'Usage: node ops/release/verify-updater-feed.mjs --feed <id>=<dir|https-url> [--feed ...]',
    '       [--channel <stable|test>] [--current-version <semver>] [--json]',
    '       node ops/release/verify-updater-feed.mjs --github-dir <dir> --gitea-dir <dir>   (legacy pair)',
    '',
    'Each feed points at a directory holding the published latest.json or at the public URL of a',
    'published manifest. One source is a complete first-release check; two or more sources also',
    'have to agree on version, signatures and artifact names. The verifier checks the published',
    'feed contract only: digests and minisign signatures of the packages are checked by',
    'publish-release.mjs and by the client download path.',
  ].join('\n');
}

function parseFeedSpec(spec) {
  const at = spec.indexOf('=');
  if (at <= 0 || at === spec.length - 1) throw new Error('--feed expects <id>=<dir|https-url>');
  const id = spec.slice(0, at);
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) throw new Error(`feed id ${id} must be lowercase letters, digits and dashes`);
  return { id, target: spec.slice(at + 1) };
}

function parseArgs(argv) {
  const values = { feed: [], json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      console.log(usage());
      process.exit(0);
    }
    if (argument === '--json') {
      values.json = true;
      continue;
    }
    if (!argument.startsWith('--')) throw new Error(`unexpected argument: ${argument}`);
    const key = argument.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for --${key}`);
    if (key === 'feed') {
      values.feed.push(parseFeedSpec(value));
    } else {
      values[key] = value;
    }
    index += 1;
  }
  if (values['github-dir']) {
    values.feed.push({ id: 'github', target: values['github-dir'] });
    values['github-dir'] = undefined;
  }
  if (values['gitea-dir']) {
    values.feed.push({ id: 'gitea', target: values['gitea-dir'] });
    values['gitea-dir'] = undefined;
  }
  if (!values.feed.length) throw new Error('missing required option --feed <id>=<dir|https-url>');
  const ids = new Set();
  for (const feed of values.feed) {
    if (ids.has(feed.id)) throw new Error(`duplicate feed id: ${feed.id}`);
    ids.add(feed.id);
  }
  if (values.channel !== undefined && !['stable', 'test'].includes(values.channel)) {
    throw new Error('channel must be stable or test');
  }
  return values;
}

export function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = SEMVER.exec(value.trim());
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

export function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) throw new Error(`compareVersions requires semantic versions, received ${left} and ${right}`);
  for (let index = 0; index < 3; index += 1) {
    if (a.core[index] !== b.core[index]) return a.core[index] < b.core[index] ? -1 : 1;
  }
  if (!a.prerelease.length && !b.prerelease.length) return 0;
  if (!a.prerelease.length) return 1;
  if (!b.prerelease.length) return -1;
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = a.prerelease[index];
    const rightPart = b.prerelease[index];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) {
      if (Number(leftPart) !== Number(rightPart)) return Number(leftPart) < Number(rightPart) ? -1 : 1;
    } else if (leftNumeric) {
      return -1;
    } else if (rightNumeric) {
      return 1;
    } else if (leftPart !== rightPart) {
      return leftPart < rightPart ? -1 : 1;
    }
  }
  return 0;
}

/** Mirrors the client decision: only a strictly newer release is offered. */
export function evaluateVersion(currentVersion, announcedVersion) {
  if (!parseVersion(currentVersion)) return 'invalid-current-version';
  if (!parseVersion(announcedVersion)) return 'invalid-announced-version';
  return compareVersions(announcedVersion, currentVersion) > 0 ? 'update-available' : 'up-to-date';
}

function finding(level, code, message, source = 'pair') {
  return { level, code, source, message };
}

function decodeSignatureText(value) {
  if (typeof value !== 'string') return null;
  const compact = value.replace(/\s+/g, '');
  if (!compact) return null;
  const buffer = Buffer.from(compact, 'base64');
  if (!buffer.length) return null;
  if (buffer.toString('base64').replace(/=+$/, '') !== compact.replace(/=+$/, '')) return null;
  return buffer.toString('utf8');
}

export function inspectSignature(signature, expectedVersion) {
  const findings = [];
  const text = decodeSignatureText(signature);
  if (!text) {
    findings.push(finding('error', 'feed-signature-missing', 'signature is empty or not valid base64'));
    return findings;
  }
  const lines = text.split('\n').map((line) => line.trimEnd());
  if (!lines[0]?.startsWith('untrusted comment: ')) {
    findings.push(finding('error', 'feed-signature-malformed', 'signature is missing its minisign untrusted comment'));
  }
  const trusted = lines.find((line) => line.startsWith('trusted comment: '));
  if (!trusted) {
    findings.push(finding('error', 'feed-signature-malformed', 'signature is missing its minisign trusted comment'));
    return findings;
  }
  const signedVersion = trusted
    .slice('trusted comment: '.length)
    .split('\t')
    .find((field) => field.startsWith('version:'))
    ?.slice('version:'.length);
  if (!signedVersion) {
    findings.push(finding(
      'warning',
      'feed-signature-missing-version',
      'signature records no signed version, so the client cannot bind the artifact to the announced version',
    ));
  } else if (signedVersion.trim().replace(/^v/, '') !== expectedVersion.trim().replace(/^v/, '')) {
    findings.push(finding(
      'error',
      'feed-signature-version-mismatch',
      `signature was issued for ${signedVersion}, manifest announces ${expectedVersion}`,
    ));
  }
  return findings;
}

function artifactName(url) {
  try {
    const parsed = new URL(url);
    return path.basename(decodeURIComponent(parsed.pathname));
  } catch {
    return '';
  }
}

/**
 * Whether the URL basename identifies the package at all.
 *
 * Gitea serves release attachments from `/attachments/<uuid>`, so a valid feed
 * can carry a URL whose last segment is an opaque id rather than a file name.
 * The name-based checks below then have nothing to compare and are reported as a
 * warning; the package's bytes are still bound by the digest and signature
 * checks in the publish path and in the client.
 */
function hasArtifactFileName(name) {
  return /\.[A-Za-z0-9]{2,8}$/.test(name) && !/^[0-9a-f-]{20,}$/i.test(name);
}

function inspectSource(source, manifest, { channel = null } = {}) {
  const findings = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    findings.push(finding('error', 'feed-invalid-manifest', 'latest.json must be a JSON object', source));
    return findings;
  }
  const version = manifest.version;
  if (!parseVersion(version)) {
    findings.push(finding('error', 'feed-invalid-version', `version ${JSON.stringify(version)} is not semantic`, source));
  }
  if (channel === 'stable' && parseVersion(version) && parseVersion(version).prerelease.length) {
    findings.push(finding(
      'error',
      'feed-channel-prerelease',
      `the stable channel cannot announce the prerelease ${version}`,
      source,
    ));
  }
  const platforms = manifest.platforms;
  if (!platforms || typeof platforms !== 'object' || Array.isArray(platforms)) {
    findings.push(finding('error', 'feed-invalid-manifest', 'latest.json must carry a platforms object', source));
    return findings;
  }
  const expected = new Set(OFFICIAL_PLATFORMS.map((platform) => platform.key));
  for (const platform of OFFICIAL_PLATFORMS) {
    const entry = platforms[platform.key];
    if (!entry || typeof entry !== 'object') {
      findings.push(finding('error', 'feed-platform-missing', `${platform.label} (${platform.key}) is not published`, source));
      continue;
    }
    if (typeof entry.signature !== 'string' || !entry.signature.trim()) {
      findings.push(finding('error', 'feed-signature-missing', `${platform.key} has no signature`, source));
    } else if (parseVersion(version)) {
      findings.push(...inspectSignature(entry.signature, version).map((item) => ({ ...item, source })));
    }
    let url;
    try {
      url = new URL(String(entry.url));
    } catch {
      findings.push(finding('error', 'feed-url-invalid', `${platform.key} url is not an absolute URL`, source));
      continue;
    }
    if (url.protocol !== 'https:') {
      findings.push(finding('error', 'feed-url-insecure', `${platform.key} url must use https`, source));
    }
    const name = artifactName(entry.url);
    if (!hasArtifactFileName(name)) {
      findings.push(finding(
        'warning',
        'feed-artifact-name-unaligned',
        `${platform.key} url ${name || '<empty>'} carries no artifact file name; the package is bound by digest and signature instead`,
        source,
      ));
    } else if (name.toLowerCase().endsWith('.msi')) {
      findings.push(finding('error', 'feed-artifact-unsupported', `${platform.key} publishes an MSI asset; Windows ships NSIS only`, source));
    } else if (!name.endsWith(platform.artifactSuffix)) {
      findings.push(finding(
        'error',
        'feed-artifact-unsupported',
        `${platform.key} artifact ${name || '<empty>'} must end with ${platform.artifactSuffix}`,
        source,
      ));
    }
    if (hasArtifactFileName(name) && parseVersion(version) && !name.includes(version)) {
      findings.push(finding(
        'error',
        'feed-artifact-version-mismatch',
        `${platform.key} artifact ${name || '<empty>'} does not contain version ${version}`,
        source,
      ));
    }
  }
  for (const key of Object.keys(platforms)) {
    if (!expected.has(key)) {
      findings.push(finding(
        'error',
        'feed-platform-unsupported',
        `platform ${key} is outside the official macOS / Windows release scope`,
        source,
      ));
    }
  }
  return findings;
}

export function verifyFeedPair({ github, gitea, currentVersion = null }) {
  return verifySources({
    sources: [
      { id: 'github', manifest: github },
      { id: 'gitea', manifest: gitea },
    ],
    currentVersion,
  });
}

/**
 * Verifies one or more published manifests. A first release only needs the Gitea
 * announcement; a later release may add GitHub as a mirror, and then every enabled
 * source has to describe the same version, signature and artifact name.
 *
 * `channel` adds the rules a source cannot express on its own: the stable channel
 * never announces a prerelease.
 */
export function verifySources({ sources, currentVersion = null, channel = null }) {
  const list = sources.filter(Boolean);
  const findings = list.flatMap((source) => inspectSource(source.id, source.manifest, { channel }));
  const [primary, ...mirrors] = list;
  for (const mirror of mirrors) {
    if (parseVersion(primary?.manifest?.version) && parseVersion(mirror.manifest?.version)
      && primary.manifest.version !== mirror.manifest.version) {
      findings.push(finding(
        'error',
        'feed-mirror-version-mismatch',
        `${primary.id} publishes ${primary.manifest.version} while ${mirror.id} publishes ${mirror.manifest.version}`,
      ));
    }
    const primaryPlatforms = primary?.manifest?.platforms && typeof primary.manifest.platforms === 'object'
      ? primary.manifest.platforms
      : {};
    const mirrorPlatforms = mirror.manifest?.platforms && typeof mirror.manifest.platforms === 'object'
      ? mirror.manifest.platforms
      : {};
    for (const platform of OFFICIAL_PLATFORMS) {
      const left = primaryPlatforms[platform.key];
      const right = mirrorPlatforms[platform.key];
      if (!left || !right) continue;
      if (left.signature !== right.signature) {
        findings.push(finding(
          'error',
          'feed-mirror-signature-mismatch',
          `${platform.key} signatures differ between ${primary.id} and ${mirror.id}`,
        ));
      }
      const leftName = artifactName(left.url);
      const rightName = artifactName(right.url);
      if (hasArtifactFileName(leftName) && hasArtifactFileName(rightName) && leftName !== rightName) {
        findings.push(finding(
          'error',
          'feed-mirror-artifact-mismatch',
          `${platform.key} artifacts differ between ${primary.id} (${leftName}) and ${mirror.id} (${rightName})`,
        ));
      } else if (!hasArtifactFileName(leftName) || !hasArtifactFileName(rightName)) {
        findings.push(finding(
          'warning',
          'feed-artifact-name-unaligned',
          `${platform.key} artifact names cannot be compared across ${primary.id} and ${mirror.id}; the shared signature still binds them`,
        ));
      }
    }
  }
  let decision = null;
  if (currentVersion !== null) {
    const announced = list.find((source) => parseVersion(source.manifest?.version))?.manifest.version ?? null;
    const evaluated = evaluateVersion(currentVersion, announced);
    decision = evaluated;
    if (evaluated.startsWith('invalid')) {
      findings.push(finding('error', 'feed-version-matrix-invalid', `cannot decide ${currentVersion} -> ${String(announced)}: ${evaluated}`));
    }
  }
  return {
    ok: findings.every((item) => item.level !== 'error'),
    decision,
    findings,
  };
}

export function readManifest(dir) {
  const target = path.join(path.resolve(dir), 'latest.json');
  if (!existsSync(target)) {
    return { manifest: null, finding: finding('error', 'feed-missing-manifest', `no latest.json in ${path.dirname(target)}`) };
  }
  try {
    return { manifest: JSON.parse(readFileSync(target, 'utf8')), finding: null };
  } catch (error) {
    return {
      manifest: null,
      finding: finding('error', 'feed-invalid-json', `${target} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`),
    };
  }
}

/**
 * Reads a manifest from a local directory or from the public feed URL. The URL
 * form is what the release gate uses after publishing: it has to work without a
 * token, a cookie or the publisher's session.
 */
export async function readManifestSource(target, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof target === 'string' && /^https:/i.test(target)) {
    let response;
    try {
      response = await fetchImpl(target, {
        headers: { Accept: 'application/json' },
        redirect: 'follow',
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      return {
        manifest: null,
        finding: finding('error', 'feed-unreachable', `GET ${target} failed: ${error instanceof Error ? error.message : String(error)}`),
      };
    }
    if (!response.ok) {
      return { manifest: null, finding: finding('error', 'feed-unreachable', `GET ${target} returned HTTP ${response.status}`) };
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (/text\/html/i.test(contentType)) {
      return { manifest: null, finding: finding('error', 'feed-invalid-json', `GET ${target} served an HTML page`) };
    }
    try {
      return { manifest: await response.json(), finding: null };
    } catch (error) {
      return {
        manifest: null,
        finding: finding('error', 'feed-invalid-json', `${target} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`),
      };
    }
  }
  return readManifest(target);
}

function report(result) {
  for (const item of result.findings) {
    console.log(`${item.level === 'error' ? 'blocking' : 'warning'} ${item.code} [${item.source}] ${item.message}`);
  }
  if (result.decision) console.log(`decision ${result.decision}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const feeds = [];
    for (const feed of options.feed) {
      const resolved = await readManifestSource(feed.target);
      feeds.push({ id: feed.id, manifest: resolved.manifest, finding: resolved.finding });
    }
    const result = verifySources({
      sources: feeds.map((feed) => ({ id: feed.id, manifest: feed.manifest })),
      currentVersion: options['current-version'] ?? null,
      channel: options.channel ?? null,
    });
    for (const feed of feeds) {
      if (feed.finding) result.findings.unshift({ ...feed.finding, source: feed.id });
    }
    result.ok = result.findings.every((item) => item.level !== 'error');
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      report(result);
    }
    if (!result.ok) {
      console.error('release gate must block: published update feed is inconsistent');
      process.exitCode = 1;
    } else {
      const versions = feeds.map((feed) => `${feed.id}=${feed.manifest.version}`).join(' ');
      console.log(`feed verified (${versions}${result.decision ? `, ${result.decision}` : ''})`);
    }
  } catch (error) {
    console.error(`release gate must block: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  }
}
