import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { OssStore } from './oss-store.mjs';
import {
  OSS_CACHE_CONTROL_LIMIT,
  OssAssetSource,
  assertCacheControl,
  contentDispositionFor,
  contentTypeFor,
  downloadIndexAssets,
  planOssObjects,
} from './oss-release.mjs';
import { OSS_SOURCE, fakeOssBucket, s3Failure } from './release-test-kit.mjs';
import { validateReleasePlan } from './release-plan.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function tempDir() {
  const root = mkdtempSync(path.join(tmpdir(), 'z-pet-oss-'));
  roots.push(root);
  return root;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const NAMES = (version) => [
  `z-pet_${version}_aarch64.dmg`,
  `z-pet_${version}_aarch64.app.tar.gz`,
  `z-pet_${version}_aarch64.app.tar.gz.sig`,
  `z-pet_${version}_x64-setup.exe`,
  `z-pet_${version}_x64-setup.exe.sig`,
];

/** Asset descriptors with distinct bytes per filler, as `expectedAssets` produces for a real inventory. */
function assetSet(version, filler) {
  return NAMES(version).map((name) => {
    const file = path.join(tempDir(), name);
    const bytes = Buffer.from(`${filler}:${name}`);
    writeFileSync(file, bytes);
    return { name, path: file, sha256: sha256(bytes), size: bytes.length };
  });
}

const source = () => validateReleasePlan({
  version: '0.2.2',
  channel: 'stable',
  sourceCommit: 'abc1234',
  identifier: 'com.qzq.zpet',
  artifactDir: tempDir(),
  sources: [OSS_SOURCE],
}).enabledSources[0];

const PLAN = { version: '0.2.2', channel: 'stable', sourceCommit: 'abc1234', task: 'ZP-2026-0190' };
const receipt = () => ({ phases: [] });
const status = (target, name) => target.phases.filter((item) => item.phase === name).map((item) => item.status);
const puts = (bucket) => bucket.calls.sent.filter((call) => call.name === 'PutObjectCommand');
const stored = (bucket) => bucket.calls.sent.filter((call) => call.name === 'PutObjectCommand' && call.outcome === 'ok');

function subject(bucket, extra = {}) {
  return new OssAssetSource({ source: source(), store: new OssStore(bucket.client, 'z-pet-releases'), ...extra });
}

describe('oss object planning', () => {
  it('files every asset under v<version> and derives its public address from the same rule', () => {
    const objects = planOssObjects(source(), { version: '0.2.2', assets: assetSet('0.2.2', 'a') });
    expect(objects.map((object) => object.key)).toEqual(NAMES('0.2.2').map((name) => `v0.2.2/${name}`));
    expect(objects[0].url).toBe(`https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com/v0.2.2/z-pet_0.2.2_aarch64.dmg`);
    expect(objects.every((object) => object.cacheControl === 'max-age=31536000, immutable')).toBe(true);
  });

  it('keeps the cache directive inside the limit the store enforces', () => {
    expect(Buffer.byteLength('max-age=31536000, immutable')).toBeLessThanOrEqual(OSS_CACHE_CONTROL_LIMIT);
    expect(() => assertCacheControl('public, max-age=31536000, immutable')).toThrow(/does not fit/);
  });

  it('serves packages as attachments with a real content type and leaves JSON inline', () => {
    expect(contentTypeFor('index.json')).toBe('application/json');
    expect(contentTypeFor('z-pet_0.2.2_x64-setup.exe.sig')).toBe('text/plain');
    expect(contentTypeFor('z-pet_0.2.2_x64-setup.exe')).toBe('application/vnd.microsoft.portable-executable');
    expect(contentTypeFor('z-pet_0.2.2_aarch64.dmg')).toBe('application/x-apple-diskimage');
    expect(contentTypeFor('z-pet_0.2.2_aarch64.app.tar.gz')).toBe('application/gzip');
    expect(contentDispositionFor('index.json')).toBeUndefined();
    expect(contentDispositionFor('z-pet_0.2.2_aarch64.app.tar.gz'))
      .toBe('attachment; filename="z-pet_0.2.2_aarch64.app.tar.gz"');
  });

  it('refuses a name that could not be used as an object key or a file name header', () => {
    const assets = [{ name: '../escape', path: 'x', sha256: 'a'.repeat(64), size: 1 }];
    expect(() => planOssObjects(source(), { version: '0.2.2', assets })).toThrow(/not a safe object name/);
  });

  it('lists the shared Windows package once, as the installer', () => {
    const installer = { name: 'z-pet_0.2.2_x64-setup.exe', size: 10, sha256: 'a'.repeat(64) };
    const inventory = {
      platforms: [
        { key: 'darwin-aarch64', installer: { name: 'z-pet_0.2.2_aarch64.dmg', size: 20, sha256: 'b'.repeat(64) }, updater: { name: 'z-pet_0.2.2_aarch64.app.tar.gz', size: 30, sha256: 'c'.repeat(64) } },
        { key: 'windows-x86_64', installer, updater: installer },
      ],
    };
    const assets = downloadIndexAssets({ inventory, source: source(), version: '0.2.2' });
    expect(assets.map((asset) => `${asset.platform}:${asset.kind}:${asset.name}`)).toEqual([
      'darwin-aarch64:installer:z-pet_0.2.2_aarch64.dmg',
      'darwin-aarch64:updater:z-pet_0.2.2_aarch64.app.tar.gz',
      'windows-x86_64:installer:z-pet_0.2.2_x64-setup.exe',
    ]);
    expect(assets[2].url).toBe('https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com/v0.2.2/z-pet_0.2.2_x64-setup.exe');
  });
});

describe('OssAssetSource.ensureAssets', () => {
  it('writes each missing asset as a conditional create with the headers a client must see', async () => {
    const bucket = fakeOssBucket();
    const target = receipt();
    const { assetUrls } = await subject(bucket).ensureAssets({ plan: PLAN, assets: assetSet('0.2.2', 'a'), apply: true, receipt: target });
    expect(puts(bucket)).toHaveLength(5);
    const put = puts(bucket)[0].input;
    expect(put.Key).toBe('v0.2.2/z-pet_0.2.2_aarch64.dmg');
    expect(put.IfNoneMatch).toBe('*');
    expect(put.ContentType).toBe('application/x-apple-diskimage');
    expect(put.ContentDisposition).toBe('attachment; filename="z-pet_0.2.2_aarch64.dmg"');
    expect(put.CacheControl).toBe('max-age=31536000, immutable');
    expect(put.Metadata).toMatchObject({ 'zpet-source-commit': 'abc1234', 'zpet-task': 'ZP-2026-0190' });
    expect([...assetUrls.values()][0]).toBe('https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com/v0.2.2/z-pet_0.2.2_aarch64.dmg');
    expect(status(target, 'oss-assets')).toEqual(['uploaded']);
  });

  it('reuses an object that already holds the same bytes and sends no put for it', async () => {
    const assets = assetSet('0.2.2', 'a');
    const bucket = fakeOssBucket();
    await subject(bucket).ensureAssets({ plan: PLAN, assets, apply: true, receipt: receipt() });
    const before = puts(bucket).length;
    const target = receipt();
    await subject(bucket).ensureAssets({ plan: PLAN, assets, apply: true, receipt: target });
    expect(puts(bucket)).toHaveLength(before);
    expect(status(target, 'oss-assets')).toEqual(['reused']);
    expect(target.phases.at(-1).detail.reused).toEqual(assets.map((asset) => asset.name));
  });

  it('refuses a stored object with different content and leaves it untouched', async () => {
    const assets = assetSet('0.2.2', 'a');
    const bucket = fakeOssBucket();
    await subject(bucket).ensureAssets({ plan: PLAN, assets, apply: true, receipt: receipt() });
    const stored = bucket.objects.get('v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz').body;
    bucket.objects.get('v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz').body = Buffer.alloc(stored.length, 0x58);
    const before = puts(bucket).length;
    await expect(subject(bucket).ensureAssets({ plan: PLAN, assets, apply: true, receipt: receipt() }))
      .rejects.toThrow(/already exists with different content/);
    expect(puts(bucket)).toHaveLength(before);
  });

  it('stops on a size mismatch before downloading the object', async () => {
    const assets = assetSet('0.2.2', 'a');
    const bucket = fakeOssBucket();
    await subject(bucket).ensureAssets({ plan: PLAN, assets, apply: true, receipt: receipt() });
    const object = bucket.objects.get('v0.2.2/z-pet_0.2.2_aarch64.dmg');
    object.body = Buffer.concat([object.body, Buffer.from('extra')]);
    await expect(subject(bucket).ensureAssets({ plan: PLAN, assets, apply: true, receipt: receipt() }))
      .rejects.toThrow(/already exists with 32 bytes, expected 26|already exists with \d+ bytes, expected \d+/);
    expect(bucket.calls.sent.filter((call) => call.name === 'GetObjectCommand')).toHaveLength(0);
  });

  it('lets only one of two concurrent plans store different bytes under the same name', async () => {
    const bucket = fakeOssBucket();
    // Fillers of equal length: the size check alone must not be what tells them apart.
    const left = assetSet('0.2.2', 'left');
    const right = assetSet('0.2.2', 'rght');
    const outcomes = await Promise.allSettled([
      subject(bucket).ensureAssets({ plan: PLAN, assets: left, apply: true, receipt: receipt() }),
      subject(bucket).ensureAssets({ plan: PLAN, assets: right, apply: true, receipt: receipt() }),
    ]);
    expect(outcomes.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find((item) => item.status === 'rejected').reason.message).toMatch(/stored concurrently with different content/);
    expect(stored(bucket)).toHaveLength(5);
    const fillers = new Set([...bucket.objects.values()].map((object) => object.body.toString('utf8').split(':')[0]));
    expect([...fillers]).toEqual([expect.stringMatching(/^(left|rght)$/)]);
    for (const object of bucket.objects.values()) {
      const winner = [...left, ...right].find((asset) => asset.sha256 === sha256(object.body));
      expect(winner).toBeDefined();
    }
  });

  it('treats two concurrent plans with identical bytes as one upload and one reuse', async () => {
    const bucket = fakeOssBucket();
    const assets = assetSet('0.2.2', 'same');
    await Promise.all([
      subject(bucket).ensureAssets({ plan: PLAN, assets, apply: true, receipt: receipt() }),
      subject(bucket).ensureAssets({ plan: PLAN, assets, apply: true, receipt: receipt() }),
    ]);
    expect(bucket.objects.size).toBe(assets.length);
    expect(stored(bucket)).toHaveLength(assets.length);
  });

  it('fails when a refused create is followed by nothing to reuse', async () => {
    const assets = assetSet('0.2.2', 'a');
    let refused = 0;
    const bucket = fakeOssBucket({
      faults: { PutObjectCommand: () => (refused += 1) && s3Failure(412, 'PreconditionFailed') },
    });
    await expect(subject(bucket).ensureAssets({ plan: PLAN, assets, apply: true, receipt: receipt() }))
      .rejects.toThrow(/refused a conditional create but is not there now/);
  });

  it('abandons nothing on a dry run', async () => {
    const bucket = fakeOssBucket();
    const target = receipt();
    const { assetUrls } = await subject(bucket).ensureAssets({ plan: PLAN, assets: assetSet('0.2.2', 'a'), apply: false, receipt: target });
    expect(bucket.calls.sent).toEqual([]);
    expect(status(target, 'oss-assets')).toEqual(['planned']);
    expect(assetUrls.size).toBe(5);
  });

  it('aborts a leftover multipart upload under the release root and leaves the probe area alone', async () => {
    const bucket = fakeOssBucket();
    bucket.multipart.push({ Key: 'v0.2.1/z-pet_0.2.1_aarch64.app.tar.gz', UploadId: 'u-debris' });
    bucket.multipart.push({ Key: '_probe/2026-12-04/large.bin', UploadId: 'u-probe' });
    const target = receipt();
    await subject(bucket).ensureAssets({ plan: PLAN, assets: assetSet('0.2.2', 'a'), apply: true, receipt: target });
    expect(bucket.calls.aborted).toEqual(['v0.2.1/z-pet_0.2.1_aarch64.app.tar.gz']);
    expect(target.phases.at(-1).detail.abandonedUploadsAborted).toEqual(['v0.2.1/z-pet_0.2.1_aarch64.app.tar.gz']);
    expect(bucket.multipart.map((item) => item.UploadId)).toEqual(['u-probe']);
  });
});

describe('OssAssetSource.ensureVersion', () => {
  const TREE_A = 'a'.repeat(40);
  const TREE_B = 'b'.repeat(40);
  const at = (commit, tree) => () => ({ commit, tree });

  it('accepts a source tag that points at the planned commit', () => {
    const target = receipt();
    const result = subject(fakeOssBucket(), { resolveSourceTag: at('abc1234000000000000000000000000000000000', TREE_A), resolveSourceCommit: at('abc1234000000000000000000000000000000000', TREE_A) })
      .ensureVersion({ plan: PLAN, receipt: target });
    expect(result.findings).toEqual([]);
    expect(status(target, 'oss-release')).toEqual(['verified']);
  });

  it('accepts a tag on the merge that landed the commit when both carry the same tree', () => {
    const target = receipt();
    const result = subject(fakeOssBucket(), { resolveSourceTag: at('f'.repeat(40), TREE_A), resolveSourceCommit: at('abc1234000000000000000000000000000000000', TREE_A) })
      .ensureVersion({ plan: PLAN, receipt: target });
    expect(result.findings).toEqual([]);
    expect(target.phases[0].detail.sourceTag).toBe('f'.repeat(40));
  });

  it('refuses a tag whose source differs from the planned commit', () => {
    const target = subject(fakeOssBucket(), { resolveSourceTag: at('f'.repeat(40), TREE_B), resolveSourceCommit: at('abc1234000000000000000000000000000000000', TREE_A) });
    expect(() => target.ensureVersion({ plan: PLAN, receipt: receipt() })).toThrow(/v0\.2\.2 points at/);
    // And one whose commit cannot be compared at all: the commit id is all there is.
    const unknown = subject(fakeOssBucket(), { resolveSourceTag: at('f'.repeat(40), TREE_A), resolveSourceCommit: () => null });
    expect(() => unknown.ensureVersion({ plan: PLAN, receipt: receipt() })).toThrow(/v0\.2\.2 points at/);
  });

  it('reports a tag it cannot resolve instead of claiming the commit was checked', () => {
    const target = receipt();
    const result = subject(fakeOssBucket(), { resolveSourceTag: () => null }).ensureVersion({ plan: PLAN, receipt: target });
    expect(result.findings.map((item) => item.code)).toEqual(['source-tag-unverified']);
    expect(target.phases[0].detail.sourceTag).toBeNull();
  });
});

describe('OssAssetSource credentials', () => {
  it('is anonymous without a store, which is enough for a dry run and not for --apply', async () => {
    const bare = new OssAssetSource({ source: source(), store: null });
    expect(bare.authenticated).toBe(false);
    expect(() => bare.requireCredentials()).toThrow(/ZPET_OSS_ACCESS_KEY_ID and ZPET_OSS_SECRET_ACCESS_KEY/);
    const target = receipt();
    await bare.ensureAssets({ plan: PLAN, assets: assetSet('0.2.2', 'a'), apply: false, receipt: target });
    expect(status(target, 'oss-assets')).toEqual(['planned']);
  });
});
