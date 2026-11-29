import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  assertUpgradeDirection,
  buildRemotePublishScript,
  redactChannelUrl,
  normaliseFeedBaseUrl,
  selectArtifacts,
  stageChannel,
  upload,
  validateRemoteDirectory,
  validateSshDestination,
} from './publish-update-channel.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function tempDir() {
  const root = mkdtempSync(path.join(tmpdir(), 'z-pet-channel-'));
  roots.push(root);
  return root;
}

function buildSignature(comment) {
  return Buffer.from([
    'untrusted comment: signature from z-pet test key',
    'RWSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
    `trusted comment: ${comment}`,
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
    '',
  ].join('\n'), 'utf8').toString('base64');
}

const VERSION = '0.2.2-test.1';

function artifactDir({ macos = true, windows = true, macosSignature = buildSignature('timestamp:1') } = {}) {
  const root = tempDir();
  if (macos) {
    writeFileSync(path.join(root, 'z-pet.app.tar.gz'), 'mac artifact');
    writeFileSync(path.join(root, 'z-pet.app.tar.gz.sig'), macosSignature);
  }
  if (windows) {
    writeFileSync(path.join(root, 'z-pet_0.2.2-test.1_x64-setup.exe'), 'windows artifact');
    writeFileSync(path.join(root, 'z-pet_0.2.2-test.1_x64-setup.exe.sig'), buildSignature('timestamp:1'));
  }
  return root;
}

describe('selectArtifacts', () => {
  it('picks one artifact per platform and keeps the source paths', () => {
    const selected = selectArtifacts(artifactDir());
    expect(selected.map((item) => item.key)).toEqual(['darwin-aarch64', 'windows-x86_64']);
    expect(selected[0].artifact).toBe('z-pet.app.tar.gz');
  });

  it('allows a single platform only when the caller opts in', () => {
    const root = artifactDir({ windows: false });
    expect(() => selectArtifacts(root)).toThrow(/Windows x64 NSIS artifact is missing/);
    const selected = selectArtifacts(root, { allowPartialPlatforms: true });
    expect(selected.map((item) => item.key)).toEqual(['darwin-aarch64']);
  });

  it('refuses an ambiguous directory holding two builds of the same platform', () => {
    const root = artifactDir();
    writeFileSync(path.join(root, 'z-pet_0.2.3_aarch64.app.tar.gz'), 'other build');
    expect(() => selectArtifacts(root)).toThrow(/macOS Apple Silicon is ambiguous/);
  });

  it('refuses MSI assets, an empty signature and a missing signature', () => {
    const withMsi = artifactDir();
    writeFileSync(path.join(withMsi, 'z-pet_0.2.2-test.1_x64-setup.msi'), 'msi');
    expect(() => selectArtifacts(withMsi)).toThrow(/NSIS only/);

    const emptySignature = artifactDir();
    writeFileSync(path.join(emptySignature, 'z-pet.app.tar.gz.sig'), '  \n');
    expect(() => selectArtifacts(emptySignature)).toThrow(/is empty/);

    const missingSignature = artifactDir();
    rmSync(path.join(missingSignature, 'z-pet_0.2.2-test.1_x64-setup.exe.sig'));
    expect(() => selectArtifacts(missingSignature)).toThrow(/missing updater signature/);
  });
});

describe('normaliseFeedBaseUrl', () => {
  it('accepts an https channel directory and strips the trailing slash', () => {
    expect(normaliseFeedBaseUrl('https://updates.example.invalid/z-pet-updates/stable/')).toBe('https://updates.example.invalid/z-pet-updates/stable');
  });

  it('rejects plain http and query-carrying feed bases', () => {
    expect(() => normaliseFeedBaseUrl('http://updates.example.invalid/z-pet-updates/stable')).toThrow(/must use https/);
    expect(() => normaliseFeedBaseUrl('https://updates.example.invalid/z-pet-updates/stable?token=1')).toThrow(/query or fragment/);
  });
});

describe('remote publication safety', () => {
  it('validates destinations and redacts a test channel secret', () => {
    expect(validateSshDestination('release-host')).toBeUndefined();
    expect(validateSshDestination('publisher@release-host')).toBeUndefined();
    expect(() => validateSshDestination('release-host; touch /tmp/pwned')).toThrow(/ssh destination/);
    expect(validateRemoteDirectory('/srv/example-updates/test/abc')).toBe('/srv/example-updates/test/abc');
    expect(() => validateRemoteDirectory('/srv/example-updates/../secrets')).toThrow(/normalized/);
    expect(() => validateRemoteDirectory('/var/www/feed;touch')).toThrow(/normalized/);
    expect(redactChannelUrl('https://updates.example.invalid/z-pet-updates/test/0123456789abcdef/latest.json'))
      .toBe('https://updates.example.invalid/z-pet-updates/test/[redacted]/latest.json');
  });

  it('verifies assets before atomically replacing latest.json', () => {
    const script = buildRemotePublishScript({
      remoteDir: '/srv/example-updates/test/abc',
      remoteStage: '/srv/example-updates/test/abc/.z-pet-publish-0123456789abcdef0123456789abcdef',
      token: '0123456789abcdef0123456789abcdef',
      version: VERSION,
      assets: [{ name: 'z-pet_target.exe', hash: 'a'.repeat(64) }],
      manifestHash: 'b'.repeat(64),
    });
    expect(script.indexOf('sha256sum --check SHA256SUMS')).toBeLessThan(script.indexOf('mv -f'));
    expect(script.indexOf('immutable asset collision')).toBeLessThan(script.indexOf('mv -f'));
    expect(script).toContain('mv -f -- "$manifest_temp" "$live/latest.json"');
    expect(script).toContain('flock -x 9');
    expect(() => buildRemotePublishScript({
      remoteDir: '/var/www/feed',
      remoteStage: '/var/www/feed/.z-pet-publish-0123456789abcdef0123456789abcdef',
      token: '0123456789abcdef0123456789abcdef',
      version: VERSION,
      assets: [{ name: 'bad/name', hash: 'a'.repeat(64) }],
      manifestHash: 'b'.repeat(64),
    })).toThrow(/asset name/);
  });

  it('guards the announced version inside the remote lock when a baseline is given', () => {
    const script = buildRemotePublishScript({
      remoteDir: '/srv/example-updates/stable',
      remoteStage: '/srv/example-updates/stable/.z-pet-publish-0123456789abcdef0123456789abcdef',
      token: '0123456789abcdef0123456789abcdef',
      version: '0.2.2',
      assets: [{ name: 'z-pet_0.2.2_x64-setup.exe', hash: 'a'.repeat(64) }],
      manifestHash: 'b'.repeat(64),
      previousVersion: '0.2.1',
    });
    expect(script).toContain('flock -x 9');
    expect(script.indexOf('flock -x 9')).toBeLessThan(script.indexOf('current_version='));
    expect(script).toContain("'0.2.1'");
    expect(script).toContain('the live manifest announces');
    expect(script.indexOf('current_version=')).toBeLessThan(script.indexOf('immutable asset collision'));
    // A re-run of the same plan finds its own version announced and stops there.
    expect(script).toContain('already-announced $current_version');
    expect(() => buildRemotePublishScript({
      remoteDir: '/var/www/feed',
      remoteStage: '/var/www/feed/.z-pet-publish-0123456789abcdef0123456789abcdef',
      token: '0123456789abcdef0123456789abcdef',
      version: '0.2.2',
      assets: [{ name: 'asset.exe', hash: 'a'.repeat(64) }],
      manifestHash: 'b'.repeat(64),
      previousVersion: 'not-a-version',
    })).toThrow(/semver/);
    expect(buildRemotePublishScript({
      remoteDir: '/var/www/feed',
      remoteStage: '/var/www/feed/.z-pet-publish-0123456789abcdef0123456789abcdef',
      token: '0123456789abcdef0123456789abcdef',
      version: '0.2.2',
      assets: [{ name: 'asset.exe', hash: 'a'.repeat(64) }],
      manifestHash: 'b'.repeat(64),
    })).not.toContain('current_version=');
  });

  it('uses scp and sends the commit script only after creating a private remote stage', () => {
    const source = artifactDir();
    const stage = path.join(tempDir(), 'stage');
    const result = stageChannel({
      version: VERSION,
      artifacts: selectArtifacts(source),
      feedBaseUrl: 'https://updates.example.invalid/z-pet-updates/test/secret',
      stagingDir: stage,
      publishedAt: '2026-10-30T00:00:00.000Z',
    });
    const calls = [];
    const run = (command, args, options) => {
      calls.push({ command, args, options });
      return '';
    };
    upload(stage, 'release-host', '/srv/example-updates/test/abc', result, VERSION, run);
    expect(calls.map((call) => call.command)).toEqual(['ssh', 'scp', 'ssh']);
    expect(calls[0].options.input).toContain('mkdir -m 700');
    expect(calls[1].args.at(-1)).toMatch(/release-host:\/srv\/example-updates\/test\/abc\/.z-pet-publish-[a-f0-9]{32}\//);
    expect(calls[2].options.input).toContain('sha256sum --check SHA256SUMS');
    expect(calls[2].options.input).toContain('mv -f -- "$manifest_temp" "$live/latest.json"');
  });

  it('treats the remote "already announced" marker as a successful re-run', () => {
    const source = artifactDir();
    const stage = path.join(tempDir(), 'stage');
    const result = stageChannel({
      version: VERSION,
      artifacts: selectArtifacts(source),
      feedBaseUrl: 'https://updates.example.invalid/z-pet-updates/test/secret',
      stagingDir: stage,
    });
    const markers = ['', `already-announced ${VERSION}\n`];
    const uploadWith = (marker) => upload(
      stage,
      'release-host',
      '/srv/example-updates/test/abc',
      result,
      VERSION,
      (command) => (command === 'ssh' ? marker : ''),
      { previousVersion: '0.2.1' },
    );
    expect(uploadWith(markers[0])).toBeUndefined();
    expect(uploadWith(markers[1])).toEqual({ alreadyAnnounced: true });
  });
});

describe('assertUpgradeDirection', () => {
  it('accepts a prerelease of the next patch as an upgrade from the released baseline', () => {
    expect(assertUpgradeDirection('0.2.1', VERSION)).toBe('update-available');
  });

  it('rejects a prerelease of the current patch, which semver ranks below the release', () => {
    expect(() => assertUpgradeDirection('0.2.1', '0.2.1-test.1')).toThrow(/not newer/);
  });

  it('reports an unknown baseline instead of inventing a direction', () => {
    expect(assertUpgradeDirection(null, VERSION)).toBe('unknown-baseline');
  });
});

describe('stageChannel', () => {
  it('stages versioned names, a channel manifest and checksums', () => {
    const stagingDir = path.join(tempDir(), 'stage');
    const result = stageChannel({
      version: VERSION,
      artifacts: selectArtifacts(artifactDir()),
      feedBaseUrl: 'https://updates.example.invalid/z-pet-updates/test/secret',
      stagingDir,
      notes: 'controlled channel',
      publishedAt: '2026-10-30T00:00:00.000Z',
    });

    expect(result.manifest.version).toBe(VERSION);
    expect(result.manifest.pub_date).toBe('2026-10-30T00:00:00.000Z');
    expect(result.manifest.platforms['darwin-aarch64'].url)
      .toBe(`https://updates.example.invalid/z-pet-updates/test/secret/z-pet_${VERSION}_aarch64.app.tar.gz`);
    expect(result.manifest.platforms['windows-x86_64'].url)
      .toBe(`https://updates.example.invalid/z-pet-updates/test/secret/z-pet_${VERSION}_x64-setup.exe`);
    expect(readFileSync(path.join(stagingDir, `z-pet_${VERSION}_aarch64.app.tar.gz`), 'utf8')).toBe('mac artifact');
    expect(readFileSync(path.join(stagingDir, 'SHA256SUMS'), 'utf8')).toContain(`z-pet_${VERSION}_aarch64.app.tar.gz`);
    expect(readFileSync(path.join(stagingDir, 'latest.json'), 'utf8')).toContain(VERSION);
  });

  it('refuses a signature issued for another version', () => {
    const stagingDir = path.join(tempDir(), 'stage');
    expect(() => stageChannel({
      version: VERSION,
      artifacts: selectArtifacts(artifactDir({ macosSignature: buildSignature('version:0.2.0') })),
      feedBaseUrl: 'https://updates.example.invalid/z-pet-updates/test/secret',
      stagingDir,
    })).toThrow(/signature is not publishable/);
  });

  it('accepts a signature without a signed version, which current CLI builds still produce', () => {
    const stagingDir = path.join(tempDir(), 'stage');
    const result = stageChannel({
      version: VERSION,
      artifacts: selectArtifacts(artifactDir()),
      feedBaseUrl: 'https://updates.example.invalid/z-pet-updates/test/secret',
      stagingDir,
    });
    expect(Object.keys(result.manifest.platforms)).toEqual(['darwin-aarch64', 'windows-x86_64']);
  });

  it('points package URLs at an external immutable asset host when one is given', () => {
    const stagingDir = path.join(tempDir(), 'stage');
    const result = stageChannel({
      version: '0.2.2',
      artifacts: selectArtifacts(artifactDir()),
      feedBaseUrl: 'https://updates.example.invalid/z-pet-updates/stable',
      assetBaseUrl: 'https://gitea.example.invalid/gitea/example-owner/z-pet-release-test/releases/download/v0.2.2',
      stagingDir,
    });
    expect(result.manifest.platforms['darwin-aarch64'].url)
      .toBe(`https://gitea.example.invalid/gitea/example-owner/z-pet-release-test/releases/download/v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz`);
    expect(result.planned[0].url).toContain('/releases/download/v0.2.2/');
    expect(readFileSync(path.join(stagingDir, 'latest.json'), 'utf8')).toContain('releases/download/v0.2.2');
  });

  it('refuses a non-HTTPS asset host', () => {
    expect(() => stageChannel({
      version: VERSION,
      artifacts: selectArtifacts(artifactDir()),
      feedBaseUrl: 'https://updates.example.invalid/z-pet-updates/test/secret',
      assetBaseUrl: 'http://updates.example.invalid/z-pet-updates/test/secret',
      stagingDir: path.join(tempDir(), 'stage'),
    })).toThrow(/must use https/);
  });
});
