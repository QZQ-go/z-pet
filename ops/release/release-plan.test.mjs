import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertChannelVersion,
  assetUrl,
  collectReleaseAssets,
  downloadIndexUrl,
  inspectMacAppArchive,
  inspectWindowsInstaller,
  loadReleasePlan,
  normaliseAssetSource,
  ossObjectKey,
  readTarEntry,
  validateReleasePlan,
} from './release-plan.mjs';
import {
  OSS_BASE_URL,
  OSS_SOURCE,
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

describe('release plan with an oss source', () => {
  const ossPlan = (oss = {}, extra = {}, source = {}) => validateReleasePlan({
    version: '0.2.5',
    channel: 'stable',
    sourceCommit: 'abc1234',
    identifier: 'com.qzq.zpet',
    artifactDir: tempDir(),
    sources: [{ ...OSS_SOURCE, ...source, oss: { ...OSS_SOURCE.oss, ...oss } }],
    ...extra,
  });

  it('keeps the committed oss example plan valid', () => {
    const file = new URL('./plans/oss-release.example.json', import.meta.url);
    const { plan } = loadReleasePlan(fileURLToPath(file));
    expect(plan.task).toBe('ZP-2026-0190');
    expect(plan.enabledSources[0].provider).toBe('oss');
    expect(plan.enabledSources[0].oss.bucket).toBe('example-releases');
  });

  it('derives the public base from the bucket and names the credential variables', () => {
    const source = ossPlan().enabledSources[0];
    expect(source.assetBaseUrl).toBe(OSS_BASE_URL);
    expect(source.oss).toEqual({
      endpoint: 'https://s3.cn-north-1.jdcloud-oss.com',
      bucket: 'z-pet-releases',
      region: 'cn-north-1',
      prefix: '',
      accessKeyIdEnv: 'ZPET_OSS_ACCESS_KEY_ID',
      secretAccessKeyEnv: 'ZPET_OSS_SECRET_ACCESS_KEY',
    });
    expect(source.gitea).toBeNull();
  });

  it('carries a prefix into both the object keys and the public base', () => {
    const source = ossPlan({ prefix: '/stable/' }).enabledSources[0];
    expect(source.oss.prefix).toBe('stable');
    expect(source.assetBaseUrl).toBe(`${OSS_BASE_URL}/stable`);
    expect(ossObjectKey(source, 'v0.2.5', 'index.json')).toBe('stable/v0.2.5/index.json');
    expect(ossObjectKey(ossPlan().enabledSources[0], 'v0.2.5', 'a.dmg')).toBe('v0.2.5/a.dmg');
  });

  it('accepts another host only as a bound custom domain, never another path on the bucket', () => {
    expect(ossPlan({}, {}, { assetBaseUrl: 'https://download.example.invalid' }).enabledSources[0].assetBaseUrl)
      .toBe('https://download.example.invalid');
    expect(() => ossPlan({}, {}, { assetBaseUrl: `${OSS_BASE_URL}/elsewhere` })).toThrow(/must be https:\/\/z-pet-releases\.s3\.cn-north-1\.jdcloud-oss\.com for this oss bucket and prefix/);
    expect(() => ossPlan({}, {}, { assetBaseUrl: 'http://download.example.invalid' })).toThrow(/must use https/);
  });

  it('rejects the probe area, malformed names and inline credentials', () => {
    expect(() => ossPlan({ prefix: '_probe' })).toThrow(/reserved _probe\/ area/);
    expect(() => ossPlan({ prefix: 'a/../b' })).toThrow(/slash-separated object key prefix/);
    expect(() => ossPlan({ bucket: 'Bad_Name' })).toThrow(/valid bucket name/);
    expect(() => ossPlan({ region: 'cn north' })).toThrow(/region id/);
    expect(() => ossPlan({ accessKeyIdEnv: 'lowercase' })).toThrow(/environment variable name/);
    expect(() => ossPlan({ secretAccessKey: 'inline' })).toThrow(/never inline/);
    expect(() => ossPlan({ token: 'inline' })).toThrow(/never inline/);
  });

  it('keeps controlled test packages off the public bucket', () => {
    expect(() => ossPlan({}, { version: '0.2.5-test.1', channel: 'test' })).toThrow(/public oss provider on the test channel/);
  });

  it('keeps public releases out of scratch space and rehearsals inside it', () => {
    const scratchFeed = {
      url: 'https://updates.example.invalid/z-pet-updates/_verify/latest.json',
      ssh: 'release-host',
      remoteDir: '/srv/example-updates/_verify',
    };
    // Scratch prefixes are the only objects the publisher credential can delete.
    expect(() => ossPlan({ prefix: '_verify' })).toThrow(/scratch space the publisher credential can delete/);
    expect(() => ossPlan({ prefix: '_verify' }, { rehearsal: true })).toThrow(/feed\.remoteDir must name an underscore-led scratch directory/);
    const rehearsal = ossPlan({ prefix: '_verify' }, { rehearsal: true }, { feed: scratchFeed });
    expect(rehearsal.rehearsal).toBe(true);
    expect(rehearsal.enabledSources[0].assetBaseUrl).toBe(`${OSS_BASE_URL}/_verify`);
    expect(ossPlan().rehearsal).toBe(false);
    expect(() => ossPlan({}, { rehearsal: true }, { feed: scratchFeed })).toThrow(/prefix must begin with an underscore/);
    expect(() => ossPlan({}, { rehearsal: 'yes' }, { feed: scratchFeed })).toThrow(/rehearsal must be true or false/);
    // The probe's own area stays off limits to rehearsals too.
    expect(() => ossPlan({ prefix: '_probe/run' }, { rehearsal: true }, { feed: scratchFeed })).toThrow(/reserved _probe\/ area/);
  });

  it('needs the oss block only when the source is enabled', () => {
    const withoutBlock = {
      version: '0.2.5',
      channel: 'stable',
      sourceCommit: 'abc1234',
      identifier: 'com.qzq.zpet',
      artifactDir: tempDir(),
    };
    expect(() => validateReleasePlan({ ...withoutBlock, sources: [{ id: 'oss-primary', provider: 'oss', feed: OSS_SOURCE.feed }] }))
      .toThrow(/needs an oss block/);
    const disabled = validateReleasePlan({
      ...withoutBlock,
      sources: [
        { ...planFor(tempDir()).sources[0], id: 'gitea-primary' },
        { id: 'oss-mirror', provider: 'oss', enabled: false },
      ],
    });
    expect(disabled.enabledSources.map((source) => source.id)).toEqual(['gitea-primary']);
    expect(disabled.sources[1].oss).toBeNull();
  });

  it('attributes the run to a task id and refuses anything else', () => {
    expect(ossPlan({}, { task: 'ZP-2026-0190' }).task).toBe('ZP-2026-0190');
    expect(ossPlan().task).toBeNull();
    expect(() => ossPlan({}, { task: '0190' })).toThrow(/task id/);
  });

  it('is the one rule that turns a source into a public address', () => {
    const source = ossPlan().enabledSources[0];
    expect(assetUrl(source, { version: '0.2.5', name: 'z-pet_0.2.5_aarch64.app.tar.gz' }))
      .toBe(`${OSS_BASE_URL}/v0.2.5/z-pet_0.2.5_aarch64.app.tar.gz`);
    expect(downloadIndexUrl(source)).toBe(`${OSS_BASE_URL}/index.json`);
    const gitea = normaliseAssetSource({ id: 'gitea', provider: 'gitea', assetBaseUrl: 'https://gitea.example.invalid/download/v0.2.2' });
    expect(assetUrl(gitea, { version: '0.2.2', name: 'a.dmg' })).toBe('https://gitea.example.invalid/download/v0.2.2/a.dmg');
    expect(downloadIndexUrl(gitea)).toBeNull();
  });

  it('validates a manifest source by the same provider and URL rules', () => {
    expect(normaliseAssetSource({ id: 'oss', provider: 'oss', assetBaseUrl: `${OSS_BASE_URL}/` }))
      .toEqual({ id: 'oss', provider: 'oss', assetBaseUrl: OSS_BASE_URL });
    expect(() => normaliseAssetSource({ id: 'x', provider: 's3', assetBaseUrl: OSS_BASE_URL })).toThrow(/unsupported provider "s3"/);
    expect(() => normaliseAssetSource({ id: 'OSS', provider: 'oss', assetBaseUrl: OSS_BASE_URL })).toThrow(/lowercase letters/);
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
