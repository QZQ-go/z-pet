import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  compareVersions,
  evaluateVersion,
  readManifest,
  readManifestSource,
  verifyFeedPair,
  verifySources,
} from './verify-updater-feed.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

const SIGNATURE = readFileSync(
  new URL('../../src-tauri/tests/fixtures/updater/package.sig.b64', import.meta.url),
  'utf8',
).trim();
const FIXTURE_ROOT = new URL('./fixtures/updater/valid/', import.meta.url);

function buildSignature(comment) {
  return Buffer.from([
    'untrusted comment: signature from z-pet test key',
    'RWSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
    `trusted comment: ${comment}`,
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
    '',
  ].join('\n'), 'utf8').toString('base64');
}

function platformsFor(baseUrl, version = '0.2.0') {
  return {
    'darwin-aarch64': {
      signature: SIGNATURE,
      url: `${baseUrl}/z-pet_${version}_aarch64.app.tar.gz`,
    },
    'windows-x86_64': {
      signature: SIGNATURE,
      url: `${baseUrl}/z-pet_${version}_x64-setup.exe`,
    },
  };
}

function manifest({ version = '0.2.0', baseUrl, platforms } = {}) {
  const base = baseUrl ?? `https://github.com/example-owner/z-pet/releases/download/v${version}`;
  return {
    version,
    notes: 'fixture',
    pub_date: '2026-10-26T00:00:00.000Z',
    platforms: platforms ?? platformsFor(base, version),
  };
}

function codes(result) {
  return result.findings.map((item) => item.code);
}

function blocking(result) {
  return result.findings.filter((item) => item.level === 'error').map((item) => item.code);
}

describe('updater feed verification', () => {
  it('accepts the committed static fixture pair and decides the version matrix', () => {
    const github = JSON.parse(readFileSync(new URL('github/latest.json', FIXTURE_ROOT), 'utf8'));
    const gitea = JSON.parse(readFileSync(new URL('gitea/latest.json', FIXTURE_ROOT), 'utf8'));
    const result = verifyFeedPair({ github, gitea, currentVersion: '0.1.0' });
    expect(result.ok).toBe(true);
    expect(result.decision).toBe('update-available');
    expect(result.findings.filter((item) => item.level === 'error')).toEqual([]);

    const upToDate = verifyFeedPair({ github, gitea, currentVersion: '0.2.0' });
    expect(upToDate.ok).toBe(true);
    expect(upToDate.decision).toBe('up-to-date');

    const ahead = verifyFeedPair({ github, gitea, currentVersion: '0.3.0' });
    expect(ahead.ok).toBe(true);
    expect(ahead.decision).toBe('up-to-date');
  });

  it('blocks invalid JSON with the documented code', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'zpet-feed-'));
    roots.push(root);
    writeFileSync(path.join(root, 'latest.json'), '{ "version": "0.2.0", ');
    const broken = readManifest(root);
    expect(broken.manifest).toBeNull();
    expect(broken.finding.level).toBe('error');
    expect(broken.finding.code).toBe('feed-invalid-json');
  });

  it('blocks a missing manifest file', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'zpet-feed-'));
    roots.push(root);
    const missing = readManifest(root);
    expect(missing.finding.code).toBe('feed-missing-manifest');
  });

  it('blocks a platform that is not published', () => {
    const github = manifest();
    delete github.platforms['windows-x86_64'];
    const result = verifyFeedPair({ github, gitea: manifest({ baseUrl: 'https://gitea.example.invalid/gitea/example-owner/z-pet/releases/download/v0.2.0' }) });
    expect(result.ok).toBe(false);
    expect(blocking(result)).toContain('feed-platform-missing');
  });

  it('blocks platforms outside the official macOS and Windows scope', () => {
    const platforms = platformsFor('https://github.com/example-owner/z-pet/releases/download/v0.2.0');
    platforms['linux-x86_64'] = { ...platforms['darwin-aarch64'] };
    const result = verifyFeedPair({ github: manifest({ platforms }), gitea: manifest() });
    expect(blocking(result)).toContain('feed-platform-unsupported');
  });

  it('blocks missing, malformed and version-mismatched signatures', () => {
    const baseUrl = 'https://github.com/example-owner/z-pet/releases/download/v0.2.0';
    const missing = platformsFor(baseUrl);
    missing['windows-x86_64'].signature = '   ';
    expect(blocking(verifyFeedPair({ github: manifest({ platforms: missing }), gitea: manifest() })))
      .toContain('feed-signature-missing');

    const malformed = platformsFor(baseUrl);
    malformed['darwin-aarch64'].signature = 'not-base64!!';
    expect(blocking(verifyFeedPair({ github: manifest({ platforms: malformed }), gitea: manifest() })))
      .toContain('feed-signature-missing');

    const wrongVersion = platformsFor(baseUrl);
    wrongVersion['darwin-aarch64'].signature = buildSignature('timestamp:1\tfile:x\tversion:9.9.9');
    expect(blocking(verifyFeedPair({ github: manifest({ platforms: wrongVersion }), gitea: manifest() })))
      .toContain('feed-signature-version-mismatch');
  });

  it('warns but does not block when a signature records no signed version', () => {
    const unsigned = buildSignature('timestamp:1\tfile:x');
    const github = manifest();
    github.platforms['darwin-aarch64'].signature = unsigned;
    const gitea = manifest({ baseUrl: 'https://gitea.example.invalid/gitea/example-owner/z-pet/releases/download/v0.2.0' });
    gitea.platforms['darwin-aarch64'].signature = unsigned;
    const result = verifyFeedPair({ github, gitea });
    expect(result.ok).toBe(true);
    expect(codes(result)).toContain('feed-signature-missing-version');
  });

  it('blocks insecure endpoints, MSI assets and mismatched artifact suffixes', () => {
    const insecure = platformsFor('http://github.com/example-owner/z-pet/releases/download/v0.2.0');
    expect(blocking(verifyFeedPair({ github: manifest({ platforms: insecure }), gitea: manifest() })))
      .toContain('feed-url-insecure');

    const msi = platformsFor('https://github.com/example-owner/z-pet/releases/download/v0.2.0');
    msi['windows-x86_64'].url = 'https://github.com/example-owner/z-pet/releases/download/v0.2.0/z-pet_0.2.0_x64_en-US.msi';
    expect(blocking(verifyFeedPair({ github: manifest({ platforms: msi }), gitea: manifest() })))
      .toContain('feed-artifact-unsupported');

    const zip = platformsFor('https://github.com/example-owner/z-pet/releases/download/v0.2.0');
    zip['darwin-aarch64'].url = 'https://github.com/example-owner/z-pet/releases/download/v0.2.0/z-pet_0.2.0_aarch64.zip';
    expect(blocking(verifyFeedPair({ github: manifest({ platforms: zip }), gitea: manifest() })))
      .toContain('feed-artifact-unsupported');
  });

  it('blocks artifacts that do not carry the announced version', () => {
    const platforms = platformsFor('https://github.com/example-owner/z-pet/releases/download/v0.2.0');
    platforms['windows-x86_64'].url = 'https://github.com/example-owner/z-pet/releases/download/v0.2.0/z-pet_0.1.9_x64-setup.exe';
    expect(blocking(verifyFeedPair({ github: manifest({ platforms }), gitea: manifest() })))
      .toContain('feed-artifact-version-mismatch');
  });

  it('blocks mirror drift in version, signature and artifact name', () => {
    const giteaBase = 'https://gitea.example.invalid/gitea/example-owner/z-pet/releases/download/v0.2.0';
    const versionDrift = verifyFeedPair({
      github: manifest(),
      gitea: manifest({ version: '0.2.1', baseUrl: 'https://gitea.example.invalid/gitea/example-owner/z-pet/releases/download/v0.2.1' }),
    });
    expect(blocking(versionDrift)).toContain('feed-mirror-version-mismatch');

    const signatureDrift = verifyFeedPair({
      github: manifest(),
      gitea: manifest({
        baseUrl: giteaBase,
        platforms: (() => {
          const platforms = platformsFor(giteaBase);
          platforms['windows-x86_64'].signature = buildSignature('timestamp:1\tfile:x\tversion:0.2.0');
          return platforms;
        })(),
      }),
    });
    expect(blocking(signatureDrift)).toContain('feed-mirror-signature-mismatch');

    const artifactDrift = verifyFeedPair({
      github: manifest(),
      gitea: manifest({
        baseUrl: giteaBase,
        platforms: (() => {
          const platforms = platformsFor(giteaBase);
          platforms['darwin-aarch64'].url = `${giteaBase}/z-pet_0.2.0_aarch64.dmg`;
          return platforms;
        })(),
      }),
    });
    expect(blocking(artifactDrift)).toContain('feed-mirror-artifact-mismatch');
  });

  it('treats the version decision as informational rather than a feed defect', () => {
    const result = verifyFeedPair({ github: manifest(), gitea: manifest({ baseUrl: 'https://gitea.example.invalid/gitea/example-owner/z-pet/releases/download/v0.2.0' }) });
    expect(result.ok).toBe(true);
    expect(result.decision).toBeNull();
    const invalid = verifyFeedPair({ github: manifest(), gitea: manifest(), currentVersion: 'not-a-version' });
    expect(invalid.ok).toBe(false);
    expect(blocking(invalid)).toContain('feed-version-matrix-invalid');
  });

  it('orders semantic versions including prereleases', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1);
    expect(compareVersions('0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('0.2.0-beta.2', '0.2.0-beta.10')).toBe(-1);
    expect(compareVersions('0.2.0-beta.10', '0.2.0')).toBe(-1);
    expect(compareVersions('0.2.0-beta', '0.2.0-beta.1')).toBe(-1);
    expect(compareVersions('0.2.0+build.5', '0.2.0')).toBe(0);
    expect(evaluateVersion('0.2.0-beta.1', '0.2.0')).toBe('update-available');
    expect(evaluateVersion('0.2.0', '0.2.0-beta.1')).toBe('up-to-date');
    expect(evaluateVersion('0.2.0', 'not-a-version')).toBe('invalid-announced-version');
  });
});

describe('single-source first-release verification', () => {
  it('accepts one Gitea source with its own asset host', () => {
    const result = verifySources({
      sources: [{
        id: 'gitea',
        manifest: manifest({ baseUrl: 'https://gitea.example.invalid/gitea/example-owner/z-pet-release-test/releases/download/v0.2.0' }),
      }],
      currentVersion: '0.1.9',
      channel: 'stable',
    });
    expect(result.ok).toBe(true);
    expect(result.decision).toBe('update-available');
    expect(result.findings.filter((item) => item.level === 'error')).toEqual([]);
  });

  it('blocks a prerelease announced on the stable channel', () => {
    const prerelease = manifest({
      version: '0.2.0-test.1',
      baseUrl: 'https://gitea.example.invalid/gitea/example-owner/z-pet-release-test/releases/download/v0.2.0-test.1',
    });
    const stable = verifySources({ sources: [{ id: 'gitea', manifest: prerelease }], channel: 'stable' });
    expect(stable.ok).toBe(false);
    expect(blocking(stable)).toContain('feed-channel-prerelease');
    const test = verifySources({ sources: [{ id: 'gitea', manifest: prerelease }], channel: 'test' });
    expect(blocking(test)).not.toContain('feed-channel-prerelease');
  });

  it('keeps comparing mirrors once a second source is enabled', () => {
    const gitea = manifest({ baseUrl: 'https://gitea.example.invalid/gitea/example-owner/z-pet-release-test/releases/download/v0.2.0' });
    const github = manifest({ version: '0.2.1', baseUrl: 'https://github.com/example-owner/z-pet/releases/download/v0.2.1' });
    const result = verifySources({
      sources: [{ id: 'gitea', manifest: gitea }, { id: 'github', manifest: github }],
    });
    expect(blocking(result)).toContain('feed-mirror-version-mismatch');
  });

  it('reads a published manifest over HTTPS without credentials', async () => {
    const payload = JSON.stringify(manifest());
    const calls = [];
    const fetchImpl = async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => JSON.parse(payload),
      };
    };
    const result = await readManifestSource('https://updates.example.invalid/z-pet-updates/stable/latest.json', { fetchImpl });
    expect(result.manifest.version).toBe('0.2.0');
    expect(calls[0].options.headers.Authorization).toBeUndefined();

    const html = await readManifestSource('https://updates.example.invalid/z-pet-updates/stable/latest.json', {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'text/html; charset=utf-8' },
        json: async () => ({}),
      }),
    });
    expect(html.finding.code).toBe('feed-invalid-json');
  });
});
