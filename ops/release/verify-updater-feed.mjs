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
    'Usage: node ops/release/verify-updater-feed.mjs --github-dir <dir> --gitea-dir <dir> [--current-version <semver>] [--json]',
    '',
    'Each directory must contain the published latest.json for that source. The same signed',
    'artifacts are expected on both sources, so signatures and artifact names must match.',
    'The verifier checks the published feed contract (platforms, assets, mirror identity and',
    'version decision). It does not verify the minisign signature cryptographically; that stays',
    'in the Rust download path and in the release-time artifact checks.',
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
    if (argument === '--json') {
      values.json = 'true';
      continue;
    }
    if (!argument.startsWith('--')) throw new Error(`unexpected argument: ${argument}`);
    const key = argument.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for --${key}`);
    values[key] = value;
    index += 1;
  }
  for (const key of ['github-dir', 'gitea-dir']) {
    if (!values[key]) throw new Error(`missing required option --${key}`);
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

function inspectSource(source, manifest) {
  const findings = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    findings.push(finding('error', 'feed-invalid-manifest', 'latest.json must be a JSON object', source));
    return findings;
  }
  const version = manifest.version;
  if (!parseVersion(version)) {
    findings.push(finding('error', 'feed-invalid-version', `version ${JSON.stringify(version)} is not semantic`, source));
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
    if (name.toLowerCase().endsWith('.msi')) {
      findings.push(finding('error', 'feed-artifact-unsupported', `${platform.key} publishes an MSI asset; Windows ships NSIS only`, source));
    } else if (!name.endsWith(platform.artifactSuffix)) {
      findings.push(finding(
        'error',
        'feed-artifact-unsupported',
        `${platform.key} artifact ${name || '<empty>'} must end with ${platform.artifactSuffix}`,
        source,
      ));
    }
    if (parseVersion(version) && !name.includes(version)) {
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
  const findings = [...inspectSource('github', github), ...inspectSource('gitea', gitea)];
  if (parseVersion(github?.version) && parseVersion(gitea?.version) && github.version !== gitea.version) {
    findings.push(finding(
      'error',
      'feed-mirror-version-mismatch',
      `github publishes ${github.version} while gitea publishes ${gitea.version}`,
    ));
  }
  const githubPlatforms = github?.platforms && typeof github.platforms === 'object' ? github.platforms : {};
  const giteaPlatforms = gitea?.platforms && typeof gitea.platforms === 'object' ? gitea.platforms : {};
  for (const platform of OFFICIAL_PLATFORMS) {
    const left = githubPlatforms[platform.key];
    const right = giteaPlatforms[platform.key];
    if (!left || !right) continue;
    if (left.signature !== right.signature) {
      findings.push(finding(
        'error',
        'feed-mirror-signature-mismatch',
        `${platform.key} signatures differ between github and gitea`,
      ));
    }
    if (artifactName(left.url) !== artifactName(right.url)) {
      findings.push(finding(
        'error',
        'feed-mirror-artifact-mismatch',
        `${platform.key} artifacts differ between github (${artifactName(left.url) || '<empty>'}) and gitea (${artifactName(right.url) || '<empty>'})`,
      ));
    }
  }
  let decision = null;
  if (currentVersion !== null) {
    const evaluated = evaluateVersion(currentVersion, github?.version ?? gitea?.version);
    decision = evaluated;
    if (evaluated.startsWith('invalid')) {
      findings.push(finding('error', 'feed-version-matrix-invalid', `cannot decide ${currentVersion} -> ${github?.version}: ${evaluated}`));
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

function report(result) {
  for (const item of result.findings) {
    console.log(`${item.level === 'error' ? 'blocking' : 'warning'} ${item.code} [${item.source}] ${item.message}`);
  }
  if (result.decision) console.log(`decision ${result.decision}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const github = readManifest(options['github-dir']);
    const gitea = readManifest(options['gitea-dir']);
    const result = verifyFeedPair({
      github: github.manifest,
      gitea: gitea.manifest,
      currentVersion: options['current-version'] ?? null,
    });
    if (github.finding) result.findings.unshift(github.finding);
    if (gitea.finding) result.findings.unshift(gitea.finding);
    result.ok = result.findings.every((item) => item.level !== 'error');
    if (options.json === 'true') {
      console.log(JSON.stringify(result, null, 2));
    } else {
      report(result);
    }
    if (!result.ok) {
      console.error('release gate must block: published update feed is inconsistent');
      process.exitCode = 1;
    } else {
      console.log(`feed pair verified (${github.manifest.version}${result.decision ? `, ${result.decision}` : ''})`);
    }
  } catch (error) {
    console.error(`release gate must block: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  }
}
