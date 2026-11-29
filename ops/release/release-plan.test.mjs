import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertChannelVersion,
  collectReleaseAssets,
  inspectMacAppArchive,
  inspectWindowsInstaller,
  loadReleasePlan,
  readTarEntry,
  validateReleasePlan,
} from './release-plan.mjs';
import {
  artifactSet,
  buildTar,
  ephemeralSigner,
  planFor,
} from './release-test-kit.mjs';

const roots = [];
const signer = ephemeralSigner();
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function tempDir() {
  const root = mkdtempSync(path.join(tmpdir(), 'z-pet-plan-'));
  roots.push(root);
  return root;
}

function artifacts(options = {}) {
  const root = artifactSet({ signer, ...options });
  roots.push(root);
  return root;
}

describe('release plan validation', () => {
  it('keeps the committed example plan valid', () => {
    const file = new URL('./plans/gitea-first-release.example.json', import.meta.url);
    const { plan } = loadReleasePlan(fileURLToPath(file));
    expect(plan.channel).toBe('stable');
    expect(plan.enabledSources.map((source) => source.id)).toEqual(['gitea-primary']);
    expect(plan.enabledSources[0].assetBaseUrl).toBeNull();
  });

  it('normalises a first-release plan with one Gitea source', () => {
    const plan = planFor(tempDir());
    expect(plan.enabledSources).toHaveLength(1);
    expect(plan.enabledSources[0].gitea.tokenEnv).toBe('ZPET_GITEA_TOKEN');
    expect(plan.enabledSources[0].feed.url).toBe('https://updates.example.invalid/z-pet-updates/stable/latest.json');
    expect(plan.prerelease).toBe(false);
  });

  it('rejects inline credentials, unknown fields and non-manifest feeds', () => {
    const dir = tempDir();
    const source = planFor(dir).sources[0];
    expect(() => validateReleasePlan({
      version: '0.2.2',
      channel: 'stable',
      sourceCommit: 'abc1234',
      identifier: 'com.qzq.zpet',
      artifactDir: dir,
      sources: [{ ...source, token: 'secret' }],
    })).toThrow(/never inline/);
    expect(() => validateReleasePlan({
      version: '0.2.2',
      channel: 'stable',
      sourceCommit: 'abc1234',
      identifier: 'com.qzq.zpet',
      artifactDir: dir,
      unknownField: true,
      sources: [source],
    })).toThrow(/unsupported field/);
    expect(() => validateReleasePlan({
      version: '0.2.2',
      channel: 'stable',
      sourceCommit: 'abc1234',
      identifier: 'com.qzq.zpet',
      artifactDir: dir,
      sources: [{
        ...source,
        feed: { url: 'https://updates.example.invalid/z-pet-updates/stable/', ssh: 'release-host', remoteDir: '/var/www/x' },
      }],
    })).toThrow(/latest\.json/);
    expect(() => validateReleasePlan({
      version: '0.2.2',
      channel: 'stable',
      sourceCommit: 'abc1234',
      identifier: 'com.qzq.zpet',
      artifactDir: dir,
      sources: [{
        ...source,
        feed: { url: 'https://updates.example.invalid/z-pet-updates/stable/latest.json', ssh: 'release-host; rm -rf /', remoteDir: '/var/www/x' },
      }],
    })).toThrow(/ssh destination/);
  });

  it('rejects duplicate ids, empty source sets and multi-source stable announcements', () => {
    const dir = tempDir();
    const source = planFor(dir).sources[0];
    const build = (sources) => validateReleasePlan({
      version: '0.2.2',
      channel: 'stable',
      sourceCommit: 'abc1234',
      identifier: 'com.qzq.zpet',
      artifactDir: dir,
      sources,
    });
    expect(() => build([])).toThrow(/at least one source/);
    expect(() => build([{ ...source, enabled: false }])).toThrow(/enables no source/);
    expect(() => build([source, { ...source }])).toThrow(/duplicate source id/);
    expect(() => build([source, { ...source, id: 'mirror' }])).toThrow(/only be atomic for one source/);
    expect(() => build([{ ...source, provider: 'github' }])).toThrow(/this release only publishes to gitea/);
  });

  it('keeps the stable channel free of prereleases', () => {
    expect(() => assertChannelVersion('stable', '0.2.2-test.1')).toThrow(/finished versions only/);
    expect(() => assertChannelVersion('test', '0.2.2-test.1')).not.toThrow();
    expect(() => assertChannelVersion('stable', 'not-a-version')).toThrow(/semantic version/);
  });
});

describe('release asset inventory', () => {
  it('reads version, identifier and architecture from the macOS package itself', () => {
    const dir = artifacts();
    const identity = inspectMacAppArchive(path.join(dir, 'z-pet_0.2.2_aarch64.app.tar.gz'));
    expect(identity.version).toBe('0.2.2');
    expect(identity.identifier).toBe('com.qzq.zpet');
    expect(identity.arch).toBe('arm64');
  });

  it('reads the product version from the NSIS installer version table', () => {
    const dir = artifacts();
    const identity = inspectWindowsInstaller(path.join(dir, 'z-pet_0.2.2_x64-setup.exe'));
    expect(identity.version).toBe('0.2.2');
    expect(identity.productName).toBe('z-pet');
  });

  it('inventories both the first-install and the updater package', () => {
    const inventory = collectReleaseAssets({ plan: planFor(artifacts()) });
    expect(inventory.platforms.map((platform) => platform.key)).toEqual(['darwin-aarch64', 'windows-x86_64']);
    expect(inventory.platforms[0].installer.name).toBe('z-pet_0.2.2_aarch64.dmg');
    expect(inventory.platforms[0].updater.name).toBe('z-pet_0.2.2_aarch64.app.tar.gz');
    expect(inventory.platforms[1].installer.name).toBe(inventory.platforms[1].updater.name);
    expect(Object.keys(inventory.checksums)).toContain('z-pet_0.2.2_x64-setup.exe.sig');
    expect(inventory.assets.map((asset) => asset.name)).toEqual([
      'z-pet_0.2.2_aarch64.dmg',
      'z-pet_0.2.2_aarch64.app.tar.gz',
      'z-pet_0.2.2_aarch64.app.tar.gz.sig',
      'z-pet_0.2.2_x64-setup.exe',
      'z-pet_0.2.2_x64-setup.exe.sig',
    ]);
  });

  it('passes the updater identity into the macOS disk image check', () => {
    let payload;
    collectReleaseAssets({
      plan: planFor(artifacts()),
      inspectMacDmg: (_path, identity) => {
        payload = identity;
        return { level: 'ok', message: 'matched' };
      },
    });
    expect(payload).toMatchObject({
      version: '0.2.2',
      identifier: 'com.qzq.zpet',
    });
    expect(payload.executableSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('blocks packages whose embedded identity disagrees with the plan', () => {
    expect(() => collectReleaseAssets({ plan: planFor(artifacts({ macVersion: '0.2.1' })) }))
      .toThrow(/macOS Apple Silicon package reports version 0\.2\.1/);
    expect(() => collectReleaseAssets({ plan: planFor(artifacts({ windowsVersion: '0.2.1' })) }))
      .toThrow(/Windows x64 NSIS package reports version 0\.2\.1/);
    expect(() => collectReleaseAssets({ plan: planFor(artifacts({ cpuType: 0x01000007 })) }))
      .toThrow(/built for x86_64, the plan targets arm64/);
  });

  it('blocks a missing first-install package on stable but allows a partial test channel', () => {
    const dir = artifacts({ version: '0.2.2-test.1', dmg: false });
    expect(() => collectReleaseAssets({ plan: planFor(dir) }))
      .toThrow(/first-install package \(\.dmg\) is missing/);
    const testPlan = planFor(dir, { version: '0.2.2-test.1', channel: 'test', currentVersion: '0.2.1' });
    const partial = collectReleaseAssets({ plan: testPlan, allowPartialPlatforms: true });
    expect(partial.platforms.map((platform) => platform.key)).toEqual(['darwin-aarch64', 'windows-x86_64']);
    expect(partial.platforms[0].installer).toBeNull();
  });

  it('blocks MSI, mixed versions and malformed signatures', () => {
    expect(() => collectReleaseAssets({
      plan: planFor(artifacts({ extra: [['z-pet_0.2.2_x64-setup.msi', 'msi']] })),
    })).toThrow(/MSI assets are not supported/);

    expect(() => collectReleaseAssets({
      plan: planFor(artifacts({ extra: [['z-pet_0.2.1_x64-setup.exe', 'older build']] })),
    })).toThrow(/carries version 0\.2\.1|ambiguous/);

    const dir = artifacts();
    writeFileSync(path.join(dir, 'z-pet_0.2.2_aarch64.app.tar.gz.sig'), 'not a signature');
    expect(() => collectReleaseAssets({ plan: planFor(dir) })).toThrow(/not valid base64/);
  });

  it('blocks a signature issued for another version', () => {
    const dir = artifacts({ signatureComment: 'timestamp:1\tversion:0.2.1' });
    expect(() => collectReleaseAssets({ plan: planFor(dir) })).toThrow(/issued for 0\.2\.1/);
  });

  it('records a warning when the signer recorded no version', () => {
    const inventory = collectReleaseAssets({ plan: planFor(artifacts()) });
    expect(inventory.findings.map((item) => item.code)).toContain('signature-missing-version');
  });
});

describe('tar reading', () => {
  it('finds a nested entry and skips directory records', () => {
    const tar = buildTar([
      ['z-pet.app/', ''],
      ['z-pet.app/Contents/Info.plist', 'plist body'],
    ]);
    const entry = readTarEntry(tar, (name) => name.endsWith('Info.plist'));
    expect(entry.name).toBe('z-pet.app/Contents/Info.plist');
    expect(entry.read().toString('utf8')).toBe('plist body');
    expect(readTarEntry(tar, (name) => name.endsWith('.missing'))).toBeNull();
  });
});
