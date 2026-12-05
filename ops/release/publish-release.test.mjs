import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runRelease } from './publish-release.mjs';
import { collectReleaseAssets } from './release-plan.mjs';
import { stageChannel } from './publish-update-channel.mjs';
import { OssStore } from './oss-store.mjs';
import {
  OSS_SOURCE,
  artifactSet,
  ephemeralSigner,
  fakeOssBucket,
  fakeOssReader,
  planFor,
  s3Failure,
  writeUpdaterConfig,
} from './release-test-kit.mjs';

const roots = [];
const signer = ephemeralSigner();
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function tempDir() {
  const root = mkdtempSync(path.join(tmpdir(), 'z-pet-publish-'));
  roots.push(root);
  return root;
}

const REPO = 'example-owner/z-pet-release-test';
const SERVER = 'https://gitea.example.invalid/gitea';
/**
 * Gitea 1.27 answers with `/attachments/<uuid>` instead of a
 * `releases/download/<tag>/<name>` directory, so the fake serves the same shape.
 */
const uuidFor = (name) => createHash('sha256').update(name).digest('hex').slice(0, 32)
  .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
const assetUrl = (name) => `https://gitea.example.invalid/gitea/attachments/${uuidFor(name)}`;
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/**
 * A release store that mirrors Gitea's observable behaviour: assets are served
 * by name, drafts are private, and a published announcement is a separate
 * surface the fake feed publisher fills.
 */
function fakeGitea({ inventory, storedContent = new Map(), published = false, notes = '', prerelease = false, corruptAnonymous = null }) {
  const release = {
    id: 7,
    tag_name: 'v0.2.2',
    name: 'com.qzq.zpet 0.2.2',
    body: notes,
    draft: !published,
    prerelease,
    html_url: `${SERVER}/${REPO}/releases/tag/v0.2.2`,
    published_at: published ? '2026-11-01T00:00:00Z' : null,
  };
  const calls = { uploads: [], published: 0, publishedFeed: [], anonymous: [] };
  const content = new Map(storedContent);
  const feed = new Map();
  const assets = () => [...content.keys()].map((name) => ({
    id: name.length,
    name,
    size: content.get(name).length,
    browser_download_url: assetUrl(name),
  }));
  return {
    release,
    calls,
    feed,
    content,
    assets,
    authenticated: true,
    async serverVersion() {
      return '1.27.3';
    },
    async anonymousRepository() {
      return { name: 'z-pet-release-test', private: false };
    },
    async releaseByTag() {
      return this.release;
    },
    async createDraft({ tag, name, body, prerelease: pre }) {
      this.release = { ...this.release, tag_name: tag, name, body, draft: true, prerelease: pre };
      return this.release;
    },
    async listAssets() {
      return assets();
    },
    async storedAssetSha256(asset) {
      return createHash('sha256').update(content.get(asset.name)).digest('hex');
    },
    async uploadAsset(_id, { name, filePath }) {
      calls.uploads.push(name);
      content.set(name, readFileSync(filePath));
      return { name };
    },
    async publishRelease() {
      calls.published += 1;
      this.release = { ...this.release, draft: false, published_at: '2026-11-01T00:00:00Z' };
      return this.release;
    },
    async anonymousDownload(url) {
      calls.anonymous.push(url);
      const path = new URL(url).pathname;
      const name = [...content.keys()].find((key) => new URL(assetUrl(key)).pathname === path)
        ?? decodeURIComponent(path.split('/').at(-1));
      if (corruptAnonymous === name) {
        return { bytes: Buffer.from('tampered'), contentType: 'application/octet-stream' };
      }
      const bytes = content.get(name);
      if (!bytes) throw new Error(`anonymous 404 for ${url}`);
      return { bytes, contentType: 'application/octet-stream' };
    },
    async anonymousJson(url) {
      const bytes = feed.get(url);
      if (!bytes) throw new Error(`anonymous feed 404 for ${url}`);
      return JSON.parse(bytes.toString('utf8'));
    },
  };
}

/** Real staging, stubbed transport: the feed stays in memory. */
function feedPublisherRecorder(client) {
  const calls = [];
  const recorder = {
    calls,
    announced: false,
    stageChannel,
    upload(stagingDir, ssh, remoteDir, staged, version, run, options) {
      calls.push({ ssh, remoteDir, version, previousVersion: options?.previousVersion ?? null, staged });
      if (recorder.announced) return { alreadyAnnounced: true };
      client.feed.set('https://updates.example.invalid/z-pet-updates/stable/latest.json', readFileSync(path.join(stagingDir, 'latest.json')));
      return undefined;
    },
  };
  return recorder;
}

function setUp({ published = false, prerelease = false, notes = '', storedContent = new Map(), corruptAnonymous = null, version = '0.2.2', channel = 'stable' } = {}) {
  const artifactDir = artifactSet({ signer, version });
  roots.push(artifactDir);
  const plan = planFor(artifactDir, { version, channel, currentVersion: '0.2.1' });
  const inventory = collectReleaseAssets({ plan, verifyIdentity: true });
  const client = fakeGitea({ inventory, storedContent, published, notes, prerelease, corruptAnonymous });
  const config = writeUpdaterConfig(path.join(tempDir(), 'tauri.conf.json'), signer.pubkey);
  const receiptFile = path.join(tempDir(), 'receipt.json');
  const publisher = feedPublisherRecorder(client);
  return { plan, inventory, client, config, receiptFile, publisher };
}

function options(flags = [], extra = {}) {
  return { flags: new Set(flags), receipt: extra.receipt, 'updater-config': extra.config };
}

async function run(setup, { flags = [], ...rest } = {}) {
  return runRelease({
    plan: setup.plan,
    planPath: path.resolve('docs/tasks/ready/ZP-2026-0161-gitea-first-release-distribution.md'),
    options: options(flags, { receipt: setup.receiptFile, config: setup.config }),
    clientFactory: () => setup.client,
    feedPublisher: setup.publisher,
    // Tests must not stage into the working tree.
    stagingRoot: path.join(tempDir(), 'staging'),
    log: () => {},
    ...rest,
  });
}

function storedFor(setup, mutate = (bytes) => bytes) {
  const map = new Map();
  for (const asset of setup.inventory.assets) {
    map.set(asset.name, mutate(readFileSync(asset.path), asset));
  }
  return map;
}

describe('release publish orchestration', () => {
  it('is a dry run unless --apply is given', async () => {
    const setup = setUp();
    const receipt = await run(setup);
    expect(receipt.apply).toBe(false);
    expect(setup.client.calls.uploads).toEqual([]);
    expect(setup.client.calls.published).toBe(0);
    expect(setup.publisher.calls).toEqual([]);
    expect(receipt.sources[0].assetUrls).toBeUndefined();
    expect(receipt.uncovered.join(' ')).toContain('package URLs exist only once the release does');
    expect(receipt.complete).toBe(false);
    expect(JSON.parse(readFileSync(setup.receiptFile, 'utf8')).version).toBe('0.2.2');
  });

  it('publishes the release, then the announcement, then verifies both anonymously', async () => {
    const setup = setUp();
    const receipt = await run(setup, { flags: ['apply'] });
    expect(setup.client.calls.uploads).toEqual(setup.inventory.assets.map((asset) => asset.name));
    expect(setup.client.calls.published).toBe(1);
    expect(receipt.complete).toBe(true);
    expect(Object.keys(receipt.sources[0].assetUrls)).toEqual(setup.inventory.assets.map((asset) => asset.name));
    expect(receipt.sources[0].feed.previousVersion).toBe('0.2.1');
    expect(setup.publisher.calls[0].previousVersion).toBe('0.2.1');
    expect(setup.publisher.calls[0].remoteDir).toBe('/srv/example-updates/stable');
    expect(receipt.sources[0].anonymousFeed.packages).toHaveLength(2);
    const phases = receipt.phases.map((item) => `${item.phase}:${item.status}`);
    expect(phases).toContain('gitea-published:published');
    expect(phases).toContain('anonymous-assets:verified');
    expect(phases).toContain('anonymous-feed:verified');
    const order = receipt.phases.map((item) => item.phase);
    expect(order.indexOf('anonymous-assets')).toBeLessThan(order.indexOf('feed-published'));
    expect(order.indexOf('feed-published')).toBeLessThan(order.indexOf('anonymous-feed'));
  });

  it('resumes a published release that was never announced', async () => {
    const setup = setUp({ published: true });
    for (const [name, bytes] of storedFor(setup)) setup.client.content.set(name, bytes);
    const receipt = await run(setup, { flags: ['apply'] });
    expect(setup.client.calls.published).toBe(0);
    expect(setup.client.calls.uploads).toEqual([]);
    expect(receipt.phases.map((item) => `${item.phase}:${item.status}`)).toContain('gitea-published:reused');
    expect(receipt.complete).toBe(true);
  });

  it('is idempotent when the same plan runs again after announcing', async () => {
    const setup = setUp();
    await run(setup, { flags: ['apply'] });
    setup.publisher.announced = true;
    const receipt = await run(setup, { flags: ['apply'] });
    const phases = receipt.phases.map((item) => `${item.phase}:${item.status}`);
    expect(phases).toContain('gitea-published:reused');
    expect(phases).toContain('feed-published:already-announced');
    expect(phases).toContain('anonymous-feed:verified');
    expect(setup.client.calls.uploads).toEqual(setup.inventory.assets.map((asset) => asset.name));
    expect(receipt.complete).toBe(true);
  });

  it('stops when a stored asset has different content', async () => {
    const setup = setUp({ published: true });
    for (const [name, bytes] of storedFor(setup)) setup.client.content.set(name, bytes);
    const original = setup.client.content.get('z-pet_0.2.2_aarch64.app.tar.gz');
    setup.client.content.set('z-pet_0.2.2_aarch64.app.tar.gz', Buffer.alloc(original.length, 0x58));
    await expect(run(setup, { flags: ['apply'] })).rejects.toThrow(/already exists with different content/);
    expect(setup.publisher.calls).toEqual([]);
  });

  it('refuses a release whose prerelease flag contradicts the channel', async () => {
    const setup = setUp({ published: true, prerelease: true });
    await expect(run(setup, { flags: ['apply'] })).rejects.toThrow(/does not match the stable channel/);
  });

  it('refuses to announce when an anonymous package does not match', async () => {
    const setup = setUp({ corruptAnonymous: 'z-pet_0.2.2_aarch64.app.tar.gz' });
    await expect(run(setup, { flags: ['apply'] })).rejects.toThrow(/does not match the staged bytes/);
    expect(setup.publisher.calls).toEqual([]);
  });

  it('leaves the announcement untouched with --skip-feed', async () => {
    const setup = setUp();
    const receipt = await run(setup, { flags: ['apply', 'skip-feed'] });
    expect(setup.client.calls.published).toBe(1);
    expect(setup.publisher.calls).toEqual([]);
    expect(receipt.complete).toBe(false);
    expect(receipt.uncovered.join(' ')).toContain('not announced yet');
  });

  it('requires a version baseline and rejects a partial stable release', async () => {
    const noBaseline = setUp();
    await expect(runRelease({
      plan: { ...noBaseline.plan, currentVersion: null },
      options: options([], { receipt: noBaseline.receiptFile, config: noBaseline.config }),
      clientFactory: () => noBaseline.client,
      feedPublisher: noBaseline.publisher,
      log: () => {},
    })).rejects.toThrow(/needs currentVersion/);

    const partial = setUp();
    await expect(run(partial, { flags: ['apply', 'allow-partial-platforms'] }))
      .rejects.toThrow(/only valid for the controlled test channel/);
  });

  it('never writes credentials into the receipt', async () => {
    const setup = setUp();
    process.env.ZPET_GITEA_TOKEN = 'super-secret-token-value-1234567890';
    try {
      await run(setup, { flags: ['apply'] });
    } finally {
      delete process.env.ZPET_GITEA_TOKEN;
    }
    const written = readFileSync(setup.receiptFile, 'utf8');
    expect(written).not.toContain('super-secret-token-value');
  });

  it('records the shipped updater endpoints and key identity', async () => {
    const setup = setUp();
    writeFileSync(setup.config, JSON.stringify({
      plugins: { updater: { pubkey: signer.pubkey, endpoints: ['https://updates.example.invalid/z-pet-updates/stable/latest.json'] } },
    }));
    const receipt = await run(setup);
    expect(receipt.updaterKey.endpoints).toEqual(['https://updates.example.invalid/z-pet-updates/stable/latest.json']);
    expect(receipt.updaterKey.keyId).toBe('0123456789abcdef');
    expect(receipt.local.platforms[0].identity.arch).toBe('arm64');
    expect(receipt.local.platforms[1].identity.version).toBe('0.2.2');
  });
});

const FEED_URL = 'https://updates.example.invalid/z-pet-updates/stable/latest.json';
const OSS_URL = 'https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com';
const INDEX_KEY = 'index.json';

/** A real inventory bound to a fake OSS bucket; the feed is an in-memory stand-in for the static host. */
function setUpOss({ bucket = fakeOssBucket(), corrupt = new Map(), tamperIndex = null, task = 'ZP-2026-0190' } = {}) {
  const artifactDir = artifactSet({ signer, version: '0.2.2' });
  roots.push(artifactDir);
  const plan = planFor(artifactDir, { version: '0.2.2', currentVersion: '0.2.1', sources: [OSS_SOURCE], task });
  const inventory = collectReleaseAssets({ plan, verifyIdentity: true });
  const config = writeUpdaterConfig(path.join(tempDir(), 'tauri.conf.json'), signer.pubkey);
  const receiptFile = path.join(tempDir(), 'receipt.json');
  const reader = fakeOssReader(bucket.objects, { corrupt, tamperIndex });
  // The feed lives on the static host, not in the bucket: serve it from the publisher's store.
  const bucketDownload = reader.download.bind(reader);
  reader.download = async (url) => {
    if (new URL(url).host !== 'updates.example.invalid') return bucketDownload(url);
    const bytes = feed.get(url);
    if (!bytes) throw new Error(`anonymous 404 for ${url}`);
    reader.calls.push(`GET ${url}`);
    return { bytes, contentType: 'application/json' };
  };
  const feed = new Map();
  const publisher = {
    calls: [],
    failNext: false,
    stageChannel,
    upload(stagingDir, ssh, remoteDir, staged, version, run, options) {
      this.calls.push({ remoteDir, version, previousVersion: options?.previousVersion ?? null });
      if (this.failNext) {
        this.failNext = false;
        throw new Error('secure file transfer failed (transport error)');
      }
      feed.set(FEED_URL, readFileSync(path.join(stagingDir, 'latest.json')));
      return undefined;
    },
  };
  return { plan, inventory, bucket, reader, feed, config, receiptFile, publisher };
}

function runOss(setup, { flags = [], ...rest } = {}) {
  return runRelease({
    plan: setup.plan,
    options: options(flags, { receipt: setup.receiptFile, config: setup.config }),
    storeFactory: () => new OssStore(setup.bucket.client, 'z-pet-releases'),
    readerFactory: () => setup.reader,
    feedPublisher: setup.publisher,
    stagingRoot: path.join(tempDir(), 'staging'),
    log: () => {},
    ...rest,
  });
}

const phaseList = (receipt) => receipt.phases.map((item) => `${item.phase}:${item.status}`);
const putsOn = (bucket, key) => bucket.calls.sent.filter((call) => call.name === 'PutObjectCommand' && call.input.Key === key);

describe('release publish orchestration with an oss source', () => {
  it('stores, reads back, publishes the index, replaces the feed, then reads the feed back, in that order', async () => {
    const setup = setUpOss();
    const receipt = await runOss(setup, { flags: ['apply'] });
    expect(receipt.complete).toBe(true);
    expect(receipt.task).toBe('ZP-2026-0190');
    expect(receipt.sources[0].provider).toBe('oss');
    const order = receipt.phases.map((item) => item.phase);
    expect(order).toEqual([
      'local-inventory', 'oss-release', 'oss-assets', 'anonymous-assets', 'download-index', 'feed-published', 'anonymous-feed',
    ]);
    const index = JSON.parse(setup.bucket.objects.get(INDEX_KEY).body.toString('utf8'));
    expect(index.releases.map((release) => release.version)).toEqual(['0.2.2']);
    expect(index.releases[0].assets.map((asset) => `${asset.platform}:${asset.kind}`)).toEqual([
      'darwin-aarch64:installer', 'darwin-aarch64:updater', 'windows-x86_64:installer',
    ]);
    expect(index.releases[0].sourceCommit).toBe('abc1234');
    const manifest = JSON.parse(setup.feed.get(FEED_URL).toString('utf8'));
    expect(manifest.platforms['darwin-aarch64'].url).toBe(`${OSS_URL}/v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz`);
    expect(manifest.pub_date).toBe(index.releases[0].pubDate);
    // The index is only read back after every asset was, and the feed only after the index.
    const firstGet = (suffix) => setup.reader.calls.findIndex((call) => call.startsWith('GET') && call.endsWith(suffix));
    expect(firstGet('/v0.2.2/z-pet_0.2.2_x64-setup.exe.sig')).toBeLessThan(firstGet('/index.json'));
    expect(firstGet('/index.json')).toBeLessThan(firstGet('/stable/latest.json'));
  });

  it('refuses --apply without the access key pair before touching the bucket or the feed', async () => {
    const setup = setUpOss();
    await expect(runOss(setup, { flags: ['apply'], storeFactory: () => null }))
      .rejects.toThrow(/needs the access key pair in ZPET_OSS_ACCESS_KEY_ID and ZPET_OSS_SECRET_ACCESS_KEY/);
    expect(setup.bucket.calls.sent).toEqual([]);
    expect(setup.publisher.calls).toEqual([]);
  });

  it('does not announce when an anonymous readback differs from the staged bytes, and says so in a receipt', async () => {
    const setup = setUpOss({ corrupt: new Map([['v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz', Buffer.from('tampered')]]) });
    await expect(runOss(setup, { flags: ['apply'] })).rejects.toThrow(/does not match the staged bytes/);
    expect(setup.publisher.calls).toEqual([]);
    expect(setup.bucket.objects.has(INDEX_KEY)).toBe(false);
    const receipt = JSON.parse(readFileSync(setup.receiptFile, 'utf8'));
    expect(receipt.complete).toBe(false);
    expect(receipt.blocked).toMatchObject({ source: 'oss-primary', code: null, reason: expect.stringContaining('does not match the staged bytes') });
    expect(receipt.phases.map((item) => `${item.phase}:${item.status}`)).toEqual(['local-inventory:verified', 'oss-release:verified', 'oss-assets:uploaded']);
  });

  it('names the conflict in a receipt when a stored object holds other bytes', async () => {
    const setup = setUpOss();
    await runOss(setup, { flags: ['apply'] });
    const stored = setup.bucket.objects.get('v0.2.2/z-pet_0.2.2_aarch64.dmg');
    stored.body = Buffer.alloc(stored.body.length, 0x58);
    await expect(runOss(setup, { flags: ['apply'] })).rejects.toThrow(/already exists with different content/);
    const receipt = JSON.parse(readFileSync(setup.receiptFile, 'utf8'));
    expect(receipt.blocked).toMatchObject({ source: 'oss-primary', code: 'oss-asset-conflict', error: 'OssError' });
    expect(receipt.complete).toBe(false);
  });

  it('does not announce when the download index cannot be published', async () => {
    const setup = setUpOss({
      bucket: fakeOssBucket({ faults: { PutObjectCommand: (input) => (input.Key === INDEX_KEY ? s3Failure(500, 'InternalError') : null) } }),
    });
    await expect(runOss(setup, { flags: ['apply'] })).rejects.toThrow(/InternalError/);
    expect(setup.publisher.calls).toEqual([]);
    expect([...setup.bucket.objects.keys()].filter((key) => key !== INDEX_KEY)).toHaveLength(5);
    expect(setup.bucket.objects.has(INDEX_KEY)).toBe(false);
  });

  it('keeps the verified index and resumes from the feed step after a transport failure', async () => {
    const setup = setUpOss();
    setup.publisher.failNext = true;
    await expect(runOss(setup, { flags: ['apply'] })).rejects.toThrow(/secure file transfer failed/);
    expect(setup.bucket.objects.has(INDEX_KEY)).toBe(true);
    const putsBefore = putsOn(setup.bucket, 'v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz').length;
    const receipt = await runOss(setup, { flags: ['apply'] });
    const phases = phaseList(receipt);
    expect(phases).toContain('oss-assets:reused');
    expect(phases).toContain('download-index:unchanged');
    expect(phases).toContain('feed-published:published');
    expect(phases).toContain('anonymous-feed:verified');
    expect(putsOn(setup.bucket, 'v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz')).toHaveLength(putsBefore);
    expect(receipt.complete).toBe(true);
  });

  it('plans an oss release without a single request in a dry run', async () => {
    const setup = setUpOss();
    const receipt = await runOss(setup);
    expect(setup.bucket.calls.sent).toEqual([]);
    expect(setup.publisher.calls).toEqual([]);
    expect(phaseList(receipt)).toEqual(expect.arrayContaining(['oss-release:verified', 'oss-assets:planned', 'download-index:planned', 'feed-published:planned']));
    const staged = JSON.parse(readFileSync(path.resolve(receipt.sources[0].feed.manifest), 'utf8'));
    expect(staged.platforms['windows-x86_64'].url).toBe(`${OSS_URL}/v0.2.2/z-pet_0.2.2_x64-setup.exe`);
    expect(receipt.complete).toBe(false);
  });

  it('answers --check-anonymous with anonymous requests only', async () => {
    const setup = setUpOss();
    const receipt = await runOss(setup, { flags: ['check-anonymous'] });
    expect(setup.bucket.calls.sent).toEqual([]);
    expect(setup.publisher.calls).toEqual([]);
    // Five asset probes and the index probe are HEADs; planning the index merge reads it anonymously.
    expect(setup.reader.calls.filter((call) => !call.startsWith('HEAD'))).toEqual([`GET ${OSS_URL}/index.json`]);
    expect(setup.reader.calls).toHaveLength(7);
    expect(receipt.sources[0]).toMatchObject({ existingAssets: [], downloadIndexStatus: 'absent', public: true });
    expect(setup.bucket.objects.size).toBe(0);
  });

  it('fails the readback when the published index does not serve the release it just stored', async () => {
    const setup = setUpOss({ tamperIndex: (document) => ({ ...document, releases: [] }) });
    await expect(runOss(setup, { flags: ['apply'] })).rejects.toThrow(/does not serve the 0\.2\.2 entry/);
    expect(setup.publisher.calls).toEqual([]);
  });
});
