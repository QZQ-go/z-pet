import { describe, expect, it } from 'vitest';
import { mergeDownloadIndex, parseDownloadIndex, publishDownloadIndex } from './download-index.mjs';
import { OssStore } from './oss-store.mjs';
import { fakeOssBucket, s3Failure } from './release-test-kit.mjs';

const BASE = 'https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com';

const entry = (version, fill = 'a') => ({
  version,
  pubDate: '2026-11-23T09:48:43.779Z',
  notes: `## z-pet ${version}`,
  sourceCommit: 'c'.repeat(40),
  assets: [{
    platform: 'darwin-aarch64',
    kind: 'installer',
    name: `z-pet_${version}_aarch64.dmg`,
    url: `${BASE}/v${version}/z-pet_${version}_aarch64.dmg`,
    size: 114142268,
    sha256: fill.repeat(64),
  }],
});

const serialise = (index) => Buffer.from(`${JSON.stringify(index, null, 2)}\n`);
const document = (...entries) => serialise({ schema: 1, generatedAt: '2026-12-04T00:00:00.000Z', releases: entries });
const versions = (bytes) => parseDownloadIndex(bytes.toString('utf8')).releases.map((release) => release.version);

function subject(bucket) {
  const store = new OssStore(bucket.client, 'z-pet-releases');
  return { load: () => store.get('index.json'), write: (input) => store.put('index.json', input) };
}

describe('download index merge', () => {
  it('creates the index with the first release and lists later ones newest first', () => {
    const first = mergeDownloadIndex(null, entry('0.2.4'), { generatedAt: 'x' });
    expect(first.status).toBe('created');
    const older = mergeDownloadIndex(first.index, entry('0.2.2'), { generatedAt: 'x' });
    expect(older.status).toBe('added');
    expect(older.index.releases.map((release) => release.version)).toEqual(['0.2.4', '0.2.2']);
    const between = mergeDownloadIndex(older.index, entry('0.2.3'), { generatedAt: 'x' });
    expect(between.index.releases.map((release) => release.version)).toEqual(['0.2.4', '0.2.3', '0.2.2']);
  });

  it('leaves a listed version exactly as it is when the assets match', () => {
    const first = mergeDownloadIndex(null, entry('0.2.4'), { generatedAt: 'first' });
    const again = mergeDownloadIndex(first.index, { ...entry('0.2.4'), notes: 'reworded', pubDate: '2027-01-01T00:00:00.000Z' }, { generatedAt: 'second' });
    expect(again.status).toBe('unchanged');
    expect(again.index).toBe(first.index);
    expect(again.index.releases[0].notes).toBe('## z-pet 0.2.4');
  });

  it('refuses to list the same version again with different bytes or links', () => {
    const first = mergeDownloadIndex(null, entry('0.2.4'), { generatedAt: 'x' });
    expect(() => mergeDownloadIndex(first.index, entry('0.2.4', 'b'), { generatedAt: 'x' })).toThrow(/already lists 0\.2\.4 with different assets/);
    expect(() => mergeDownloadIndex(first.index, { ...entry('0.2.4'), assets: [{ ...entry('0.2.4').assets[0], url: 'https://elsewhere.example.invalid/v0.2.4/z-pet_0.2.4_aarch64.dmg' }] }, { generatedAt: 'x' }))
      .toThrow(/already lists 0\.2\.4 with different assets/);
  });

  it('refuses a stored document it did not write', () => {
    expect(() => parseDownloadIndex('not json')).toThrow(/not JSON/);
    expect(() => parseDownloadIndex(JSON.stringify({ schema: 2, releases: [] }))).toThrow(/not a schema 1 document/);
    expect(() => parseDownloadIndex(document(entry('0.2.4-test.1')))).toThrow(/not a finished semantic version/);
    expect(() => parseDownloadIndex(document({ ...entry('0.2.4'), assets: [] }))).toThrow(/lists no assets/);
    expect(() => parseDownloadIndex(document({ ...entry('0.2.4'), assets: [{ ...entry('0.2.4').assets[0], url: 'http://plain.example.invalid/a.dmg' }] })))
      .toThrow(/malformed asset/);
  });
});

describe('publishDownloadIndex', () => {
  const now = () => new Date('2026-12-04T10:00:00.000Z');

  it('creates the index with a conditional create and short caching', async () => {
    const bucket = fakeOssBucket();
    const receipt = { phases: [] };
    const result = await publishDownloadIndex({ ...subject(bucket), entry: entry('0.2.4'), apply: true, receipt, now });
    expect(result.status).toBe('created');
    const put = bucket.calls.sent.find((call) => call.name === 'PutObjectCommand');
    expect(put.input.IfNoneMatch).toBe('*');
    expect(put.input.ContentType).toBe('application/json');
    expect(put.input.CacheControl).toBe('no-cache');
    expect(put.input.ContentDisposition).toBeUndefined();
    expect(versions(bucket.objects.get('index.json').body)).toEqual(['0.2.4']);
    expect(receipt.phases.map((item) => `${item.phase}:${item.status}`)).toEqual(['download-index:created']);
  });

  it('carries the ETag it read and records it as the baseline', async () => {
    const bucket = fakeOssBucket({ objects: new Map([['index.json', { body: document(entry('0.2.3')), etag: '"baseline-1"' }]]) });
    const receipt = { phases: [] };
    const result = await publishDownloadIndex({ ...subject(bucket), entry: entry('0.2.4'), apply: true, receipt, now });
    expect(result.status).toBe('added');
    expect(result.baseline).toEqual({ present: true, etag: '"baseline-1"' });
    expect(bucket.calls.sent.find((call) => call.name === 'PutObjectCommand').input.IfMatch).toBe('"baseline-1"');
    expect(versions(bucket.objects.get('index.json').body)).toEqual(['0.2.4', '0.2.3']);
  });

  it('does not write when the version is already listed with the same assets', async () => {
    const stored = document(entry('0.2.4'));
    const bucket = fakeOssBucket({ objects: new Map([['index.json', { body: stored, etag: '"e"' }]]) });
    const receipt = { phases: [] };
    const result = await publishDownloadIndex({ ...subject(bucket), entry: entry('0.2.4'), apply: true, receipt, now });
    expect(result.status).toBe('unchanged');
    expect(bucket.calls.sent.some((call) => call.name === 'PutObjectCommand')).toBe(false);
    expect(bucket.objects.get('index.json').body.equals(stored)).toBe(true);
  });

  it('merges again on the fresh baseline when another publisher moved the index', async () => {
    const bucket = fakeOssBucket();
    let puts = 0;
    bucket.client.send = ((send) => async (command) => {
      if (command.constructor.name === 'PutObjectCommand' && (puts += 1) === 1) {
        // Another publisher creates the index between our read and our write.
        bucket.objects.set('index.json', { body: document(entry('0.2.1')), etag: '"theirs"' });
        throw s3Failure(412, 'PreconditionFailed');
      }
      return send(command);
    })(bucket.client.send);
    const receipt = { phases: [] };
    const result = await publishDownloadIndex({ ...subject(bucket), entry: entry('0.2.4'), apply: true, receipt, now });
    expect(result.status).toBe('added');
    expect(result.attempts).toBe(2);
    expect(result.baseline.etag).toBe('"theirs"');
    expect(versions(bucket.objects.get('index.json').body)).toEqual(['0.2.4', '0.2.1']);
    expect(receipt.phases.map((item) => item.status)).toEqual(['added']);
  });

  it('refuses the version when the publisher that won the race listed it with other bytes', async () => {
    const bucket = fakeOssBucket();
    bucket.client.send = ((send) => async (command) => {
      if (command.constructor.name === 'PutObjectCommand') {
        bucket.objects.set('index.json', { body: document(entry('0.2.4', 'b')), etag: '"theirs"' });
        throw s3Failure(412, 'PreconditionFailed');
      }
      return send(command);
    })(bucket.client.send);
    await expect(publishDownloadIndex({ ...subject(bucket), entry: entry('0.2.4'), apply: true, receipt: { phases: [] }, now }))
      .rejects.toThrow(/already lists 0\.2\.4 with different assets/);
    expect(versions(bucket.objects.get('index.json').body)).toEqual(['0.2.4']);
  });

  it('gives up after repeated contention without ever overwriting the index', async () => {
    const stored = document(entry('0.2.3'));
    const bucket = fakeOssBucket({ objects: new Map([['index.json', { body: stored, etag: '"e"' }]]), faults: { PutObjectCommand: () => s3Failure(412, 'PreconditionFailed') } });
    const receipt = { phases: [] };
    await expect(publishDownloadIndex({ ...subject(bucket), entry: entry('0.2.4'), apply: true, receipt, maxAttempts: 3, now }))
      .rejects.toThrow(/changed under this plan 3 times; nothing was overwritten/);
    expect(bucket.objects.get('index.json').body.equals(stored)).toBe(true);
    expect(receipt.phases.map((item) => `${item.phase}:${item.status}`)).toEqual(['download-index:contended']);
    expect(receipt.phases[0].detail.attempts).toBe(3);
  });

  it('refuses to replace a stored index that has no ETag to compare against', async () => {
    const puts = [];
    await expect(publishDownloadIndex({
      load: async () => ({ etag: undefined, bytes: document(entry('0.2.3')) }),
      write: async (input) => puts.push(input),
      entry: entry('0.2.4'),
      apply: true,
      now,
    })).rejects.toThrow(/has no ETag/);
    expect(puts).toEqual([]);
  });

  it('cannot write when no destination was given', async () => {
    await expect(publishDownloadIndex({ load: async () => null, entry: entry('0.2.4'), apply: true, now }))
      .rejects.toMatchObject({ code: 'download-index-readonly' });
  });

  it('reads the baseline but writes nothing in a dry run', async () => {
    const stored = document(entry('0.2.3'));
    const bucket = fakeOssBucket({ objects: new Map([['index.json', { body: stored, etag: '"e"' }]]) });
    const receipt = { phases: [] };
    const result = await publishDownloadIndex({ ...subject(bucket), entry: entry('0.2.4'), apply: false, receipt, now });
    expect(result.status).toBe('planned');
    expect(result.wouldBe).toBe('added');
    expect(bucket.calls.sent.map((call) => call.name)).toEqual(['GetObjectCommand']);
    expect(receipt.phases.map((item) => item.detail.baseline)).toEqual([{ present: true, etag: '"e"' }]);
  });
});
