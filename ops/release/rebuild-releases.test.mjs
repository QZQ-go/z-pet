import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runMigration, validateMigration } from './migrate-release-assets.mjs';
import { OssAssetSource } from './oss-release.mjs';
import { OssStore } from './oss-store.mjs';
import { GiteaError } from './gitea-release.mjs';
import { rebuildReleases } from './rebuild-releases.mjs';
import {
  GITEA_FEED_URL,
  GITEA_ORIGIN,
  OSS_BASE_URL,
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
const TARGET = { server: GITEA_ORIGIN.server, owner: 'example-owner', repo: 'z-pet-releases-verify' };
const phaseList = (record) => record.phases.map((item) => `${item.phase}:${item.status}`);
const options = (flags = [], extra = {}) => ({ flags: new Set(flags), ...extra });

/** An archive of two migrated releases, produced by the migration itself so the formats cannot drift apart. */
async function builtArchive() {
  const releases = [originRelease('0.2.2', { signer, id: 7 }), originRelease('0.2.3', { signer, id: 8 })];
  releases.forEach((release) => roots.push(release.artifactDir));
  const bucket = fakeOssBucket();
  const work = tempDir('z-pet-rebuild-');
  const config = writeUpdaterConfig(path.join(work, 'tauri.conf.json'), signer.pubkey);
  const archive = path.join(work, 'archive');
  const manifest = validateMigration({
    task: 'ZP-2026-0190',
    origin: GITEA_ORIGIN,
    identifier: 'com.qzq.zpet',
    feedUrl: GITEA_FEED_URL,
    archiveDir: archive,
    oss: { bucket: 'z-pet-releases', region: 'cn-north-1' },
    releases: [
      { version: '0.2.3', tag: 'v0.2.3', sourceCommit: 'abc1234' },
      { version: '0.2.2', tag: 'v0.2.2', sourceCommit: 'abc1234' },
    ],
  });
  const receipt = await runMigration({
    manifest,
    options: { flags: new Set(['apply']), 'updater-config': config, receipt: path.join(work, 'migration.json') },
    reader: fakeNetwork({ releases, feed: liveFeedFor(releases, '0.2.3'), bucket }),
    store: new OssStore(bucket.client, 'z-pet-releases'),
    assetSourceFactory: (source, store, reader) => new OssAssetSource({
      source,
      store,
      reader,
      resolveSourceTag: () => null,
      resolveSourceCommit: () => null,
    }),
    inspectMacDmg: () => ({ level: 'warning', code: 'dmg-payload-unverified', message: 'the fixture is no disk image' }),
    log: () => {},
  });
  expect(receipt.status).toBe('complete');
  return { releases, archive, work };
}

/** A Gitea repository with releases and attachments, shaped like `GiteaReleaseSource`. */
function fakeRepository({ token = null } = {}) {
  const releases = new Map();
  const calls = [];
  let next = 100;
  const auth = () => {
    if (!token) throw new GiteaError('gitea-auth', 'POST /releases was rejected with HTTP 401');
  };
  const listAssets = (id) => [...releases.get(id).attachments]
    .map(([name, bytes]) => ({ id: name.length, name, size: bytes.length, uuid: `${id}-${name}`, browser_download_url: `${TARGET.server}/attachments/${id}/${name}` }));
  const releaseOf = (url) => [...releases.values()].find((release) => listAssets(release.id).some((asset) => asset.browser_download_url === url));
  return {
    releases,
    calls,
    token,
    tokenEnv: 'ZPET_GITEA_TOKEN',
    get authenticated() {
      return Boolean(token);
    },
    async releaseByTag(tag) {
      calls.push(['releaseByTag', tag]);
      return [...releases.values()].find((release) => release.tag_name === tag) ?? null;
    },
    async createDraft({ tag, targetCommitish, name, body, prerelease }) {
      auth();
      calls.push(['createDraft', tag, targetCommitish]);
      const release = { id: next++, tag_name: tag, name, body, draft: true, prerelease, target_commitish: targetCommitish, attachments: new Map() };
      releases.set(release.id, release);
      return release;
    },
    async listAssets(id) {
      calls.push(['listAssets', id]);
      return listAssets(id);
    },
    async uploadAsset(id, { name, filePath }) {
      auth();
      calls.push(['uploadAsset', name]);
      releases.get(id).attachments.set(name, readFileSync(filePath));
      return { name };
    },
    async publishRelease(id) {
      auth();
      calls.push(['publishRelease', id]);
      releases.get(id).draft = false;
      return releases.get(id);
    },
    async storedAssetSha256(asset) {
      const release = releaseOf(asset.browser_download_url);
      return sha256(release.attachments.get(asset.name));
    },
    /** What a reader without credentials gets: nothing from a draft. */
    reader: {
      async download(url) {
        const release = releaseOf(url);
        if (!release || release.draft) throw new Error(`anonymous 404 for ${url}`);
        const name = listAssets(release.id).find((asset) => asset.browser_download_url === url).name;
        return { bytes: release.attachments.get(name), contentType: 'application/octet-stream' };
      },
    },
  };
}

const rebuild = (setup, repository, { flags = [], target = TARGET, archive = setup.archive } = {}) => rebuildReleases({
  archiveDir: archive,
  target,
  options: options(flags, { receipt: path.join(setup.work, 'rebuild.json') }),
  client: repository,
  reader: repository.reader,
  log: () => {},
});

describe('release rebuild from an archive', () => {
  it('only reads without --apply: every release and file is reported as planned', async () => {
    const setup = await builtArchive();
    const repository = fakeRepository();
    const receipt = await rebuild(setup, repository);
    expect(receipt.status).toBe('planned');
    expect(receipt.releases.map((item) => [item.tag, ...phaseList(item)])).toEqual([
      ['v0.2.2', 'release:planned'],
      ['v0.2.3', 'release:planned'],
    ]);
    expect(receipt.releases[0].assets.every((asset) => asset.status === 'planned')).toBe(true);
    expect(repository.releases.size).toBe(0);
    expect(repository.calls.map((call) => call[0])).toEqual(['releaseByTag', 'releaseByTag']);
  });

  it('rebuilds oldest first, verifies every file and publishes what it rebuilt', async () => {
    const setup = await builtArchive();
    const repository = fakeRepository({ token: 'test-token' });
    const receipt = await rebuild(setup, repository, { flags: ['apply', 'publish'] });
    expect(receipt.status).toBe('complete');
    expect(receipt.releases.map((item) => [item.tag, ...phaseList(item)])).toEqual([
      ['v0.2.2', 'release:created', 'assets:verified', 'anonymous-assets:verified'],
      ['v0.2.3', 'release:created', 'assets:verified', 'anonymous-assets:verified'],
    ]);
    expect(repository.calls.filter((call) => call[0] === 'createDraft').map((call) => call[1])).toEqual(['v0.2.2', 'v0.2.3']);
    expect(repository.calls.find((call) => call[0] === 'createDraft')[2]).toBe('main');
    expect(repository.calls.filter((call) => call[0] === 'uploadAsset')).toHaveLength(10);
    for (const item of receipt.releases) {
      expect(item.assets.map((asset) => asset.status)).toEqual(new Array(5).fill('uploaded'));
      expect(item.assets.every((asset) => /^[0-9a-f]{64}$/.test(asset.sha256))).toBe(true);
    }
    const rebuilt = [...repository.releases.values()];
    expect(rebuilt.map((release) => [release.tag_name, release.name, release.body, release.draft])).toEqual([
      ['v0.2.2', 'com.qzq.zpet 0.2.2', '## z-pet 0.2.2\n\n- notes from the release page', false],
      ['v0.2.3', 'com.qzq.zpet 0.2.3', '## z-pet 0.2.3\n\n- notes from the release page', false],
    ]);
    for (const [index, release] of rebuilt.entries()) {
      const origin = setup.releases[index];
      expect([...release.attachments.keys()].sort()).toEqual(origin.assets.map((asset) => asset.name).sort());
      for (const [name, bytes] of release.attachments) expect(bytes.equals(origin.bytes[name])).toBe(true);
    }
  });

  it('re-runs without touching a release that already holds the archived bytes', async () => {
    const setup = await builtArchive();
    const repository = fakeRepository({ token: 'test-token' });
    await rebuild(setup, repository, { flags: ['apply'] });
    const callsBefore = repository.calls.length;
    const receipt = await rebuild(setup, repository, { flags: ['apply'] });
    expect(receipt.status).toBe('complete');
    expect(receipt.releases.map((item) => phaseList(item))).toEqual([
      ['release:existing', 'assets:verified'],
      ['release:existing', 'assets:verified'],
    ]);
    expect(receipt.releases.every((item) => item.assets.every((asset) => asset.status === 'reused'))).toBe(true);
    expect(repository.calls.slice(callsBefore).map((call) => call[0])).not.toContain('uploadAsset');
    expect(repository.calls.slice(callsBefore).map((call) => call[0])).not.toContain('createDraft');
  });

  it('stops before any upload when a stored file is not the archived file', async () => {
    const setup = await builtArchive();
    const repository = fakeRepository({ token: 'test-token' });
    await rebuild(setup, repository, { flags: ['apply'] });
    const release = [...repository.releases.values()].find((item) => item.tag_name === 'v0.2.3');
    release.attachments.set('z-pet_0.2.3_x64-setup.exe', Buffer.from('another build'));
    release.attachments.delete('z-pet_0.2.3_aarch64.dmg');
    const callsBefore = repository.calls.length;
    await expect(rebuild(setup, repository, { flags: ['apply'] })).rejects.toThrow(/z-pet_0\.2\.3_x64-setup\.exe on v0\.2\.3 in .* holds other bytes than the archive/);
    expect(repository.calls.slice(callsBefore).map((call) => call[0])).not.toContain('uploadAsset');
    const receipt = JSON.parse(readFileSync(path.join(setup.work, 'rebuild.json'), 'utf8'));
    expect(receipt.status).toBe('blocked');
    expect(receipt.blocked.release).toBe('v0.2.3');
  });

  it('refuses the repository the archive was taken from unless told to', async () => {
    const setup = await builtArchive();
    const repository = fakeRepository({ token: 'test-token' });
    await expect(rebuild(setup, repository, { target: GITEA_ORIGIN })).rejects.toThrow(/is the repository this archive was taken from/);
    const receipt = await rebuild(setup, repository, { target: GITEA_ORIGIN, flags: ['target-is-origin'] });
    expect(receipt.status).toBe('planned');
  });

  it('refuses to write without a token and to rebuild from an archive that is not intact', async () => {
    const setup = await builtArchive();
    await expect(rebuild(setup, fakeRepository(), { flags: ['apply'] })).rejects.toThrow(/--apply needs a Gitea token in ZPET_GITEA_TOKEN/);
    rmSync(path.join(setup.archive, 'v0.2.2/z-pet_0.2.2_aarch64.dmg'));
    await expect(rebuild(setup, fakeRepository({ token: 'test-token' }), { flags: ['apply'] }))
      .rejects.toThrow(/is not intact: v0\.2\.2\/z-pet_0\.2\.2_aarch64\.dmg is missing/);
  });

  it('does not count an unfinished migration as an archive', async () => {
    const work = tempDir('z-pet-rebuild-');
    const archive = path.join(work, 'archive');
    const releases = [originRelease('0.2.3', { signer, id: 8 })];
    releases.forEach((release) => roots.push(release.artifactDir));
    const bucket = fakeOssBucket();
    const config = writeUpdaterConfig(path.join(work, 'tauri.conf.json'), signer.pubkey);
    const manifest = validateMigration({
      task: 'ZP-2026-0190', origin: GITEA_ORIGIN, identifier: 'com.qzq.zpet', feedUrl: GITEA_FEED_URL, archiveDir: archive,
      oss: { bucket: 'z-pet-releases', region: 'cn-north-1' },
      releases: [{ version: '0.2.3', tag: 'v0.2.3', sourceCommit: 'abc1234' }],
    });
    // A dry run archives and verifies, but stores nothing: that is not a backup yet.
    await runMigration({
      manifest,
      options: { flags: new Set(), 'updater-config': config, receipt: path.join(work, 'migration.json') },
      reader: fakeNetwork({ releases, feed: liveFeedFor(releases, '0.2.3'), bucket }),
      store: null,
      assetSourceFactory: (source, store, reader) => new OssAssetSource({ source, store, reader, resolveSourceTag: () => null, resolveSourceCommit: () => null }),
      inspectMacDmg: () => ({ level: 'warning', code: 'dmg-payload-unverified', message: 'the fixture is no disk image' }),
      log: () => {},
    });
    await expect(rebuild({ archive, work }, fakeRepository({ token: 'test-token' }))).rejects.toThrow(/is not intact: it records no completed migration/);
  });

  it('serves the rebuilt release from the repository addresses, never from the store it was migrated to', async () => {
    const setup = await builtArchive();
    const repository = fakeRepository({ token: 'test-token' });
    const receipt = await rebuild(setup, repository, { flags: ['apply', 'publish'] });
    const urls = [];
    for (const release of repository.releases.values()) {
      urls.push(...(await repository.listAssets(release.id)).map((asset) => asset.browser_download_url));
    }
    expect(urls).toHaveLength(10);
    expect(urls.every((url) => url.startsWith(`${TARGET.server}/attachments/`))).toBe(true);
    expect(JSON.stringify(receipt)).not.toContain(OSS_BASE_URL);
  });
});
