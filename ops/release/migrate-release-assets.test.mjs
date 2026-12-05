import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { feedCoverage, runMigration, validateMigration, verifyArchive } from './migrate-release-assets.mjs';
import { OssAssetSource } from './oss-release.mjs';
import { OssStore } from './oss-store.mjs';
import {
  GITEA_FEED_URL,
  GITEA_ORIGIN,
  GITEA_PUBLISHED_AT,
  OSS_BASE_URL,
  artifactSet,
  ephemeralSigner,
  fakeNetwork,
  fakeOssBucket,
  liveFeedFor,
  originRelease,
  writeUpdaterConfig,
} from './release-test-kit.mjs';

const roots = [];
const signer = ephemeralSigner();
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function tempDir(prefix) {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const ORIGIN = GITEA_ORIGIN;
const DOWNLOAD = `${ORIGIN.server}/${ORIGIN.owner}/${ORIGIN.repo}/releases/download`;
const FEED = GITEA_FEED_URL;
const PUBLISHED_AT = GITEA_PUBLISHED_AT;
const phaseList = (record) => record.phases.map((item) => `${item.phase}:${item.status}`);
const makeNetwork = fakeNetwork;
const liveFeed = liveFeedFor;

function setUp({ signingKey = signer } = {}) {
  const releases = [originRelease('0.2.2', { signer: signingKey, id: 7 }), originRelease('0.2.3', { signer: signingKey, id: 8 })];
  releases.forEach((release) => roots.push(release.artifactDir));
  const bucket = fakeOssBucket();
  const feed = liveFeed(releases, '0.2.3');
  const work = tempDir('z-pet-migrate-');
  const config = writeUpdaterConfig(path.join(work, 'tauri.conf.json'), signer.pubkey);
  const archive = path.join(work, 'archive');
  const receiptFile = path.join(work, 'receipt.json');
  const raw = {
    task: 'ZP-2026-0190',
    origin: ORIGIN,
    identifier: 'com.qzq.zpet',
    feedUrl: FEED,
    archiveDir: archive,
    oss: { bucket: 'z-pet-releases', region: 'cn-north-1' },
    releases: [
      { version: '0.2.3', tag: 'v0.2.3', sourceCommit: 'abc1234' },
      { version: '0.2.2', tag: 'v0.2.2', sourceCommit: 'abc1234', sourceCommitBasis: 'inferred' },
    ],
  };
  const manifest = validateMigration(raw);
  const network = (extra = {}) => makeNetwork({ releases, feed, bucket, ...extra });
  const run = ({ flags = [], network: net = network(), ...rest } = {}) => runMigration({
    manifest,
    options: { flags: new Set(flags), 'updater-config': config, receipt: receiptFile },
    reader: net,
    store: new OssStore(bucket.client, 'z-pet-releases'),
    // The fixture's tags are not in this checkout, and its disk image is not a disk image.
    assetSourceFactory: (source, store, reader) => new OssAssetSource({
      source,
      store,
      reader,
      resolveSourceTag: () => null,
      resolveSourceCommit: () => null,
    }),
    inspectMacDmg: () => ({ level: 'warning', code: 'dmg-payload-unverified', message: 'the fixture is no disk image' }),
    log: () => {},
    ...rest,
  });
  const written = () => JSON.parse(readFileSync(receiptFile, 'utf8'));
  return { releases, bucket, feed, work, archive, raw, manifest, receiptFile, network, run, written };
}

describe('migration manifest', () => {
  it('normalises the origin, the releases and the store', () => {
    const setup = setUp();
    expect(setup.manifest.source.assetBaseUrl).toBe(OSS_BASE_URL);
    expect(setup.manifest.releases[0].sourceCommitBasis).toBe('recorded');
    expect(setup.manifest.releases[1]).toEqual({ version: '0.2.2', tag: 'v0.2.2', sourceCommit: 'abc1234', sourceCommitBasis: 'inferred' });
    expect(setup.manifest.rehearsal).toBe(false);
  });

  it('refuses anything but published gitea releases, a mismatched tag, an unversioned feed and inline credentials', () => {
    const setup = setUp();
    const broken = (patch) => {
      const raw = structuredClone(setup.raw);
      patch(raw);
      return () => validateMigration(raw);
    };
    expect(broken((raw) => { raw.origin.provider = 'github'; })).toThrow(/origin\.provider must be gitea/);
    expect(broken((raw) => { raw.releases[0].tag = '0.2.3'; })).toThrow(/a 0\.2\.3 release is tagged v0\.2\.3/);
    expect(broken((raw) => { raw.releases[1] = { ...raw.releases[0] }; })).toThrow(/lists 0\.2\.3 twice/);
    expect(broken((raw) => { raw.feedUrl = 'https://updates.example.invalid/z-pet-updates/stable'; })).toThrow(/latest\.json/);
    expect(broken((raw) => { raw.releases[0].sourceCommit = 'HEAD'; })).toThrow(/source commit/);
    expect(broken((raw) => { raw.releases[0].sourceCommitBasis = 'guessed'; })).toThrow(/recorded or inferred/);
    expect(broken((raw) => { raw.token = 'inline'; })).toThrow(/never carry credentials inline/);
    expect(broken((raw) => { raw.oss.prefix = '_verify'; })).toThrow(/scratch space the publisher credential can delete/);
  });

  it('keeps a rehearsal inside scratch space', () => {
    const raw = structuredClone(setUp().raw);
    const scratch = { bucket: 'z-pet-releases', region: 'cn-north-1', prefix: '_verify' };
    expect(validateMigration({ ...raw, rehearsal: true, oss: scratch }).source.assetBaseUrl).toBe(`${OSS_BASE_URL}/_verify`);
    expect(() => validateMigration({ ...raw, rehearsal: true })).toThrow(/prefix must begin with an underscore/);
  });
});

describe('feed coverage', () => {
  it('requires every package the live feed hands out to be among the migrated releases', () => {
    const setup = setUp();
    const feed = JSON.parse(setup.feed.bytes.toString('utf8'));
    expect(feedCoverage(setup.manifest, feed)).toEqual([
      { platform: 'darwin-aarch64', name: 'z-pet_0.2.3_aarch64.app.tar.gz', tag: 'v0.2.3' },
      { platform: 'windows-x86_64', name: 'z-pet_0.2.3_x64-setup.exe', tag: 'v0.2.3' },
    ]);
    const older = validateMigration({ ...setup.raw, releases: [setup.raw.releases[1]] });
    expect(() => feedCoverage(older, feed)).toThrow(/retiring the origin would break this update/);
  });
});

describe('asset migration', () => {
  it('fills the archive and sends nothing to the bucket on a dry run', async () => {
    const setup = setUp();
    const receipt = await setup.run();
    expect(setup.bucket.calls.sent).toEqual([]);
    expect(receipt.status).toBe('planned');
    expect(receipt.complete).toBe(false);
    expect(phaseList(receipt)).toEqual(['feed-coverage:verified']);
    expect(receipt.feed).toMatchObject({ version: '0.2.3', sha256: sha256(setup.feed.bytes) });
    expect(receipt.releases.map((item) => [item.tag, ...phaseList(item)])).toEqual([
      ['v0.2.3', 'origin-release:verified', 'local-assets:verified', 'oss-release:verified', 'oss-assets:planned', 'download-index:planned'],
      ['v0.2.2', 'origin-release:verified', 'local-assets:verified', 'oss-release:verified', 'oss-assets:planned', 'download-index:planned'],
    ]);
    for (const release of setup.releases) {
      for (const asset of release.assets) {
        expect(readFileSync(path.join(setup.archive, release.tag_name, asset.name)).equals(release.bytes[asset.name])).toBe(true);
      }
    }
    expect(receipt.releases.every((item) => item.assets.every((asset) => asset.from === 'origin'))).toBe(true);
    const document = JSON.parse(readFileSync(path.join(setup.archive, 'manifest.json'), 'utf8'));
    expect(document.releases.map((item) => [item.tag, item.sourceCommitBasis, item.publishedAt])).toEqual([
      ['v0.2.3', 'recorded', PUBLISHED_AT],
      ['v0.2.2', 'inferred', PUBLISHED_AT],
    ]);
    expect(document.releases[0].assets.map((asset) => [asset.key, asset.url])).toEqual([
      [`v0.2.3/z-pet_0.2.3_aarch64.dmg`, `${OSS_BASE_URL}/v0.2.3/z-pet_0.2.3_aarch64.dmg`],
      [`v0.2.3/z-pet_0.2.3_aarch64.app.tar.gz`, `${OSS_BASE_URL}/v0.2.3/z-pet_0.2.3_aarch64.app.tar.gz`],
      [`v0.2.3/z-pet_0.2.3_aarch64.app.tar.gz.sig`, `${OSS_BASE_URL}/v0.2.3/z-pet_0.2.3_aarch64.app.tar.gz.sig`],
      [`v0.2.3/z-pet_0.2.3_x64-setup.exe`, `${OSS_BASE_URL}/v0.2.3/z-pet_0.2.3_x64-setup.exe`],
      [`v0.2.3/z-pet_0.2.3_x64-setup.exe.sig`, `${OSS_BASE_URL}/v0.2.3/z-pet_0.2.3_x64-setup.exe.sig`],
    ]);
    expect(readFileSync(path.join(setup.archive, 'feed-before/latest.json')).equals(setup.feed.bytes)).toBe(true);
    // A dry run archives and inspects, but the archive counts as complete only once the bucket holds the files.
    expect(verifyArchive(setup.archive)).toMatchObject({ ok: false, problems: [], releases: 2 });
  });

  it('stores every file under its version, lists the releases in the index and reads it all back', async () => {
    const setup = setUp();
    const receipt = await setup.run({ flags: ['apply'] });
    expect(receipt.status).toBe('complete');
    expect(receipt.complete).toBe(true);
    expect(receipt.rehearsal).toBe(false);
    expect([...setup.bucket.objects.keys()].sort()).toEqual([
      'index.json',
      ...setup.releases.flatMap((release) => release.assets.map((asset) => `${release.tag_name}/${asset.name}`)),
    ].sort());
    const put = setup.bucket.calls.sent.find((call) => call.name === 'PutObjectCommand' && call.input.Key === 'v0.2.3/z-pet_0.2.3_aarch64.dmg');
    expect(put.input).toMatchObject({
      IfNoneMatch: '*',
      ContentType: 'application/x-apple-diskimage',
      ContentDisposition: 'attachment; filename="z-pet_0.2.3_aarch64.dmg"',
      CacheControl: 'max-age=31536000, immutable',
      Metadata: { 'zpet-source-commit': 'abc1234', 'zpet-task': 'ZP-2026-0190' },
    });
    const index = JSON.parse(setup.bucket.objects.get('index.json').body.toString('utf8'));
    expect(index.releases.map((item) => item.version)).toEqual(['0.2.3', '0.2.2']);
    expect(index.releases[0]).toMatchObject({
      pubDate: '2026-11-22T02:17:39.000Z',
      notes: '## z-pet 0.2.3\n\n- notes from the release page',
      sourceCommit: 'abc1234',
    });
    expect(index.releases[0].assets.map((asset) => `${asset.platform}:${asset.kind}:${asset.name}`)).toEqual([
      'darwin-aarch64:installer:z-pet_0.2.3_aarch64.dmg',
      'darwin-aarch64:updater:z-pet_0.2.3_aarch64.app.tar.gz',
      'windows-x86_64:installer:z-pet_0.2.3_x64-setup.exe',
    ]);
    expect(phaseList(receipt.releases[0])).toEqual([
      'origin-release:verified',
      'local-assets:verified',
      'oss-release:verified',
      'oss-assets:uploaded',
      'anonymous-assets:verified',
      'download-index:created',
    ]);
    expect(phaseList(receipt.releases[1]).at(-1)).toBe('download-index:added');
    // Ten release files, two release records, one feed.
    const verified = verifyArchive(setup.archive);
    expect(verified).toMatchObject({ ok: true, problems: [] });
    expect(verified.files).toHaveLength(13);
    expect(setup.written().status).toBe('complete');
  });

  it('re-runs from the archive: the origin is read but not downloaded again, and the bucket reuses its objects', async () => {
    const setup = setUp();
    await setup.run({ flags: ['apply'] });
    const putsBefore = setup.bucket.calls.sent.filter((call) => call.name === 'PutObjectCommand').length;
    const net = setup.network();
    const receipt = await setup.run({ flags: ['apply'], network: net });
    expect(net.calls.filter((call) => call.includes('/releases/download/'))).toEqual([]);
    expect(receipt.releases.every((item) => item.assets.every((asset) => asset.from === 'archive'))).toBe(true);
    expect(phaseList(receipt.releases[0])).toEqual([
      'origin-release:verified',
      'local-assets:verified',
      'oss-release:verified',
      'oss-assets:reused',
      'anonymous-assets:verified',
      'download-index:unchanged',
    ]);
    expect(setup.bucket.calls.sent.filter((call) => call.name === 'PutObjectCommand')).toHaveLength(putsBefore);
    expect(receipt.complete).toBe(true);
  });

  it('refuses origin bytes that fail the release inspection before anything reaches the bucket', async () => {
    const setup = setUp();
    const original = setup.releases[1].bytes['z-pet_0.2.3_aarch64.app.tar.gz'];
    // Same length: the size check alone must not be what lets it through.
    const tamper = new Map([['z-pet_0.2.3_aarch64.app.tar.gz', Buffer.concat([original.subarray(0, -1), Buffer.from([original.at(-1) ^ 0xff])])]]);
    await expect(setup.run({ flags: ['apply'], network: setup.network({ tamper }) })).rejects.toThrow();
    expect(setup.bucket.calls.sent).toEqual([]);
    const receipt = setup.written();
    expect(receipt.status).toBe('blocked');
    expect(receipt.blocked.release).toBe('v0.2.3');
    expect(phaseList(receipt.releases[0]).at(-1)).toBe('local-assets:refused');
    // Bytes that failed the inspection are not left in the archive.
    expect(readdirSync(path.join(setup.archive, 'v0.2.3'))).toEqual([]);
    const document = JSON.parse(readFileSync(path.join(setup.archive, 'manifest.json'), 'utf8'));
    expect(document.releases).toEqual([]);
  });

  it('stops when the origin serves other bytes than its release lists', async () => {
    const setup = setUp();
    const net = setup.network({ tamper: new Map([['z-pet_0.2.3_x64-setup.exe', Buffer.from('truncated')]]) });
    await expect(setup.run({ flags: ['apply'], network: net })).rejects.toThrow(/z-pet_0\.2\.3_x64-setup\.exe came from the origin with 9 bytes, while the release lists \d+/);
    expect(setup.bucket.calls.sent).toEqual([]);
  });

  it('stops when the origin lists a file a release never has', async () => {
    const setup = setUp();
    const net = setup.network({
      extraAttachments: [{
        id: 99,
        releaseId: 8,
        name: 'SHA256SUMS',
        size: 10,
        uuid: 'extra',
        browser_download_url: `${DOWNLOAD}/v0.2.3/SHA256SUMS`,
      }],
    });
    await expect(setup.run({ flags: ['apply'], network: net })).rejects.toThrow(/v0\.2\.3 on the origin lists \[SHA256SUMS\], which a 0\.2\.3 release never has/);
    // Refused before a single byte was fetched from the origin.
    expect(net.calls.filter((call) => call.includes('/releases/download/'))).toEqual([]);
    expect(setup.bucket.calls.sent).toEqual([]);
  });

  it('refuses a package another key signed', async () => {
    const setup = setUp({ signingKey: ephemeralSigner() });
    await expect(setup.run({ flags: ['apply'] })).rejects.toThrow(/does not verify against the updater key/);
    expect(setup.bucket.calls.sent).toEqual([]);
  });

  it('refuses a stored object with other bytes and leaves the index alone', async () => {
    const setup = setUp();
    setup.bucket.objects.set('v0.2.3/z-pet_0.2.3_aarch64.dmg', {
      body: Buffer.from('not the release'),
      etag: '"planted"',
      contentType: 'application/x-apple-diskimage',
      cacheControl: null,
      contentDisposition: null,
      metadata: {},
    });
    await expect(setup.run({ flags: ['apply'] })).rejects.toThrow(/already exists with 15 bytes, expected \d+/);
    expect([...setup.bucket.objects.keys()]).toEqual(['v0.2.3/z-pet_0.2.3_aarch64.dmg']);
    const receipt = setup.written();
    expect(receipt.status).toBe('blocked');
    expect(receipt.blocked).toMatchObject({ release: 'v0.2.3', code: 'oss-asset-conflict' });
    expect(phaseList(receipt.releases[0]).at(-1)).toBe('oss-assets:refused');
    // The files passed the inspection before the conflict, so they stay archived.
    expect(readdirSync(path.join(setup.archive, 'v0.2.3'))).toHaveLength(5);
  });

  it('refuses --apply without the access key pair before touching the bucket', async () => {
    const setup = setUp();
    await expect(setup.run({ flags: ['apply'], store: null })).rejects.toThrow(/needs the access key pair in ZPET_OSS_ACCESS_KEY_ID and ZPET_OSS_SECRET_ACCESS_KEY/);
    expect(setup.bucket.calls.sent).toEqual([]);
  });

  it('stops before any download when the live feed hands out a package none of the releases provides', async () => {
    const setup = setUp();
    const feed = { bytes: Buffer.from(JSON.stringify({
      version: '0.2.4',
      platforms: { 'darwin-aarch64': { url: `${DOWNLOAD}/v0.2.4/z-pet_0.2.4_aarch64.app.tar.gz` } },
    })) };
    const net = setup.network({ feed });
    await expect(setup.run({ network: net })).rejects.toThrow(/retiring the origin would break this update/);
    expect(net.calls).toEqual([`GET ${FEED}`]);
    const receipt = setup.written();
    expect(receipt.status).toBe('blocked');
    expect(phaseList(receipt)).toEqual(['feed-coverage:refused']);
    expect(receipt.releases).toEqual([]);
  });

  it('leaves the download index alone with --skip-index and calls the run partial', async () => {
    const setup = setUp();
    const receipt = await setup.run({ flags: ['apply', 'skip-index'] });
    expect(receipt.status).toBe('partial');
    expect(receipt.complete).toBe(false);
    expect(setup.bucket.objects.has('index.json')).toBe(false);
    expect(receipt.uncovered.join(' ')).toContain('--skip-index');
  });

  it('keeps an archive intact when a later run cannot read the origin any more', async () => {
    const setup = setUp();
    await setup.run({ flags: ['apply'] });
    const net = setup.network();
    net.json = async (url) => {
      throw new Error(`anonymous 404 for ${url}`);
    };
    await expect(setup.run({ network: net })).rejects.toThrow(/anonymous 404/);
    const document = JSON.parse(readFileSync(path.join(setup.archive, 'manifest.json'), 'utf8'));
    expect(document.releases.map((item) => item.tag)).toEqual(['v0.2.3', 'v0.2.2']);
    expect(document.complete).toBe(true);
    expect(verifyArchive(setup.archive).ok).toBe(true);
  });
});

describe('archive verification', () => {
  it('reports a changed file and a missing file instead of a bare failure', async () => {
    const setup = setUp();
    await setup.run({ flags: ['apply'] });
    rmSync(path.join(setup.archive, 'v0.2.2/z-pet_0.2.2_aarch64.dmg'));
    writeFileSync(path.join(setup.archive, 'v0.2.3/z-pet_0.2.3_x64-setup.exe.sig'), 'edited');
    const result = verifyArchive(setup.archive);
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual([
      expect.stringMatching(/^v0\.2\.3\/z-pet_0\.2\.3_x64-setup\.exe\.sig hashes to [0-9a-f]{64}, the manifest says [0-9a-f]{64}$/),
      'v0.2.2/z-pet_0.2.2_aarch64.dmg is missing',
    ]);
  });

  it('refuses a directory without a readable archive manifest', () => {
    expect(() => verifyArchive(tempDir('z-pet-empty-'))).toThrow(/no readable schema 1 archive manifest/);
  });
});

describe('rehearsal and the archive', () => {
  const rehearsalOf = (setup) => validateMigration({
    ...structuredClone(setup.raw),
    rehearsal: true,
    oss: { bucket: 'z-pet-releases', region: 'cn-north-1', prefix: '_verify' },
  });

  it('never counts a rehearsal as a completed migration', async () => {
    const setup = setUp();
    const receipt = await setup.run({ flags: ['apply'], manifest: rehearsalOf(setup) });
    expect(receipt.status).toBe('complete');
    expect(receipt.rehearsal).toBe(true);
    expect([...setup.bucket.objects.keys()].every((key) => key.startsWith('_verify/'))).toBe(true);
    const document = JSON.parse(readFileSync(path.join(setup.archive, 'manifest.json'), 'utf8'));
    expect(document).toMatchObject({ complete: false, rehearsal: true });
    expect(verifyArchive(setup.archive)).toMatchObject({ ok: false, problems: [] });
  });

  it('leaves the manifest of a real migration alone when a rehearsal borrows the same archive', async () => {
    const setup = setUp();
    await setup.run({ flags: ['apply'] });
    const before = readFileSync(path.join(setup.archive, 'manifest.json'), 'utf8');
    const receipt = await setup.run({ flags: ['apply'], manifest: rehearsalOf(setup) });
    expect(receipt.status).toBe('complete');
    expect([...setup.bucket.objects.keys()].some((key) => key.startsWith('_verify/v0.2.2/'))).toBe(true);
    expect(readFileSync(path.join(setup.archive, 'manifest.json'), 'utf8')).toBe(before);
    expect(verifyArchive(setup.archive).ok).toBe(true);
  });
});
