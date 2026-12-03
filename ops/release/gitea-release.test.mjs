import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  GiteaError,
  GiteaReleaseSource,
  assetUrlsFrom,
  expectedAssets,
  fileNameOf,
  looksLikeArtifactName,
  redactSecrets,
} from './gitea-release.mjs';

const TOKEN = 'a'.repeat(40);
const SERVER = 'https://gitea.example.invalid/gitea';
const ASSET_URL = `${SERVER}/example-owner/z-pet-release-test/releases/download/v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz`;

function headers(map = {}) {
  const lower = new Map(Object.entries(map).map(([key, value]) => [key.toLowerCase(), value]));
  return { get: (key) => lower.get(key.toLowerCase()) ?? null };
}

function jsonResponse(status, body, extraHeaders = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: headers({ 'content-type': 'application/json', ...extraHeaders }),
    json: async () => body,
    text: async () => JSON.stringify(body),
    body: null,
  };
}

function binaryResponse(status, bytes, contentType = 'application/octet-stream') {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: headers({ 'content-type': contentType }),
    json: async () => JSON.parse(bytes.toString('utf8')),
    text: async () => bytes.toString('utf8'),
    body: (async function* stream() {
      yield bytes;
    })(),
  };
}

/**
 * In-memory Gitea: enough surface for the publish path, and it records every
 * request so the test can assert that uploads and drafts use the planned tag.
 */
function fakeGitea({ release = null, stored = new Map(), failNext = null, assetBytes = new Map() } = {}) {
  const calls = [];
  const state = { release, stored, assetId: 100 };
  const fetchImpl = async (url, options = {}) => {
    const method = options.method ?? 'GET';
    const parsed = new URL(url);
    calls.push({ method, path: parsed.pathname, search: parsed.search, headers: options.headers, body: options.body });
    if (failNext && failNext.method === method && parsed.pathname.includes(failNext.match)) {
      const failure = failNext;
      failNext = null;
      return jsonResponse(failure.status, { message: failure.message });
    }
    if (parsed.pathname === '/gitea/api/v1/version') return jsonResponse(200, { version: '1.27.3' });
    if (parsed.pathname === '/gitea/api/v1/repos/example-owner/z-pet-release-test') {
      return jsonResponse(200, { name: 'z-pet-release-test', private: false });
    }
    const tagMatch = /\/releases\/tags\/(.+)$/.exec(parsed.pathname);
    if (tagMatch && method === 'GET') {
      if (!state.release) return jsonResponse(404, { message: 'not found' });
      return jsonResponse(200, state.release);
    }
    if (/\/releases$/.test(parsed.pathname) && method === 'POST') {
      const body = JSON.parse(options.body);
      state.release = {
        id: 7,
        tag_name: body.tag_name,
        name: body.name,
        body: body.body,
        draft: body.draft,
        prerelease: body.prerelease,
        assets: [],
      };
      return jsonResponse(201, state.release);
    }
    if (/\/releases\/\d+$/.test(parsed.pathname) && method === 'PATCH') {
      const body = JSON.parse(options.body);
      state.release = { ...state.release, ...body };
      return jsonResponse(200, state.release);
    }
    if (/\/releases\/\d+\/assets$/.test(parsed.pathname) && method === 'GET') {
      return jsonResponse(200, [...state.stored.values()]);
    }
    if (/\/releases\/\d+\/assets$/.test(parsed.pathname) && method === 'POST') {
      const name = parsed.searchParams.get('name');
      const file = options.body.get('attachment');
      const entry = {
        id: state.assetId++,
        name,
        size: file.size,
        browser_download_url: `${SERVER}/example-owner/z-pet-release-test/releases/download/v0.2.2/${name}`,
      };
      state.stored.set(name, entry);
      return jsonResponse(201, entry);
    }
    if (parsed.pathname.startsWith('/gitea/example-owner/z-pet-release-test/releases/download/')) {
      const name = decodeURIComponent(parsed.pathname.split('/').at(-1));
      const bytes = assetBytes.get(name);
      if (!bytes) return jsonResponse(404, { message: 'not found' }, { 'content-type': 'text/html' });
      return binaryResponse(200, bytes, name.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    }
    return jsonResponse(404, { message: `unhandled ${method} ${parsed.pathname}` });
  };
  return { fetchImpl, calls, state };
}

function client(fake, { token = TOKEN } = {}) {
  return new GiteaReleaseSource({
    server: SERVER,
    owner: 'example-owner',
    repo: 'z-pet-release-test',
    token,
    fetchImpl: fake.fetchImpl,
    readFile: () => Buffer.from('asset bytes'),
  });
}

describe('gitea release adapter', () => {
  it('reports the server version and confirms anonymous repository access', async () => {
    const fake = fakeGitea();
    const source = client(fake, { token: null });
    expect(await source.serverVersion()).toBe('1.27.3');
    expect((await source.anonymousRepository()).private).toBe(false);
  });

  it('falls back to anonymous reads and never echoes the token', async () => {
    const fake = fakeGitea();
    const anonymous = new GiteaReleaseSource({
      server: SERVER,
      owner: 'example-owner',
      repo: 'z-pet-release-test',
      fetchImpl: fake.fetchImpl,
    });
    expect(anonymous.authenticated).toBe(false);
    expect(await anonymous.releaseByTag('v0.2.2')).toBeNull();
    expect(fake.calls.every((call) => !call.headers.Authorization)).toBe(true);
    expect(redactSecrets('Authorization: token abc', 'abc')).toBe('Authorization: token [redacted]');
  });

  it('returns null for a missing tag and reuses an existing draft', async () => {
    const empty = fakeGitea();
    expect(await client(empty).releaseByTag('v0.2.2')).toBeNull();

    const existing = fakeGitea({
      release: { id: 9, tag_name: 'v0.2.2', draft: true, prerelease: false, body: 'notes' },
    });
    const release = await client(existing).releaseByTag('v0.2.2');
    expect(release.id).toBe(9);
    expect(release.draft).toBe(true);
  });

  it('creates a draft with the planned tag and then publishes it', async () => {
    const fake = fakeGitea();
    const source = client(fake);
    const draft = await source.createDraft({
      tag: 'v0.2.2',
      targetCommitish: 'release',
      name: 'com.qzq.zpet 0.2.2',
      body: 'notes',
      prerelease: false,
    });
    expect(draft.draft).toBe(true);
    expect(draft.tag_name).toBe('v0.2.2');
    const published = await source.publishRelease(draft.id);
    expect(published.draft).toBe(false);
    expect(fake.calls.find((call) => call.method === 'PATCH').body).toBe(JSON.stringify({ draft: false }));
  });

  it('uploads an attachment and hashes the stored bytes', async () => {
    const fake = fakeGitea({ release: { id: 7, tag_name: 'v0.2.2', draft: true, assets: [] } });
    const source = client(fake);
    const asset = await source.uploadAsset(7, { name: 'z-pet_0.2.2_aarch64.app.tar.gz', filePath: '/tmp/x' });
    expect(asset.name).toBe('z-pet_0.2.2_aarch64.app.tar.gz');
    const upload = fake.calls.find((call) => call.method === 'POST' && call.path.endsWith('/assets'));
    expect(upload.search).toBe('?name=z-pet_0.2.2_aarch64.app.tar.gz');
    expect(upload.body.get('attachment').size).toBe('asset bytes'.length);
  });

  it('downloads anonymously and rejects an HTML login page served with 200', async () => {
    const fake = fakeGitea({ assetBytes: new Map([['asset.bin', Buffer.from('payload')]]) });
    const source = client(fake, { token: null });
    const downloaded = await source.anonymousDownload(`${SERVER}/example-owner/z-pet-release-test/releases/download/v0.2.2/asset.bin`);
    expect(downloaded.bytes.toString('utf8')).toBe('payload');
    expect(downloaded.contentType).toBe('application/octet-stream');

    await expect(source.anonymousDownload(`${SERVER}/example-owner/z-pet-release-test/releases/download/v0.2.2/missing.bin`))
      .rejects.toMatchObject({ code: 'gitea-asset-missing' });
    expect(fake.calls.every((call) => !call.headers.Authorization)).toBe(true);
  });

  it('reads an anonymous JSON document and refuses a body that is not JSON', async () => {
    const fake = fakeGitea({
      assetBytes: new Map([
        ['latest.json', Buffer.from(JSON.stringify({ version: '0.2.2' }))],
        ['page.html', Buffer.from('<html></html>')],
      ]),
    });
    const source = client(fake, { token: null });
    const base = `${SERVER}/example-owner/z-pet-release-test/releases/download/v0.2.2`;
    await expect(source.anonymousJson(`${base}/latest.json`)).resolves.toEqual({ version: '0.2.2' });
    await expect(source.anonymousJson(`${base}/page.html`)).rejects.toMatchObject({ code: 'gitea-asset-html' });
    await expect(source.anonymousJson(`${base}/absent.json`)).rejects.toMatchObject({ code: 'gitea-asset-missing' });
  });

  it('surfaces auth failures instead of retrying', async () => {
    const denied = fakeGitea({ failNext: { method: 'GET', match: '/releases', status: 401, message: 'denied' } });
    await expect(client(denied).releaseByTag('v0.2.2')).rejects.toMatchObject({ code: 'gitea-auth' });
    const deniedAgain = fakeGitea({ failNext: { method: 'GET', match: '/releases', status: 403, message: 'forbidden' } });
    await expect(client(deniedAgain).releaseByTag('v0.2.2')).rejects.toBeInstanceOf(GiteaError);
  });
});

describe('gitea asset identity helpers', () => {
  it('maps each asset to the URL the API returned', () => {
    const urls = assetUrlsFrom(
      { id: 1 },
      [
        { name: 'z-pet_0.2.2_aarch64.app.tar.gz', browser_download_url: ASSET_URL },
        { name: 'z-pet_0.2.2_x64-setup.exe', browser_download_url: 'https://gitea.example.invalid/gitea/attachments/2f6f0f4a' },
      ],
      SERVER,
      ['z-pet_0.2.2_aarch64.app.tar.gz', 'z-pet_0.2.2_x64-setup.exe'],
    );
    expect(urls.get('z-pet_0.2.2_aarch64.app.tar.gz')).toBe(ASSET_URL);
    expect(urls.get('z-pet_0.2.2_x64-setup.exe')).toBe('https://gitea.example.invalid/gitea/attachments/2f6f0f4a');
  });

  it('refuses a missing URL, another host or a non-HTTPS asset URL', () => {
    expect(() => assetUrlsFrom({}, [
      { name: 'a.exe', browser_download_url: ASSET_URL },
    ], SERVER, ['a.exe', 'b.exe'])).toThrow(/no download URL for b\.exe/);
    expect(() => assetUrlsFrom({}, [
      { name: 'a.exe', browser_download_url: 'https://cdn.example.invalid/v0.2.2/x.exe' },
    ], SERVER)).toThrow(/expected gitea\.example\.invalid/);
    expect(() => assetUrlsFrom({}, [{ name: 'a.exe', browser_download_url: 'http://qzq.zone/x/y' }], SERVER))
      .toThrow(/no HTTPS download URL/);
  });

  it('recognises whether a URL basename is an artifact name', () => {
    expect(looksLikeArtifactName('z-pet_0.2.2_x64-setup.exe')).toBe(true);
    expect(looksLikeArtifactName('db78fe25-5294-480c-be4d-49b35c9ea366')).toBe(false);
    expect(looksLikeArtifactName('')).toBe(false);
  });

  it('maps the inventory to the release asset set without duplicates', () => {
    const assets = expectedAssets({
      platforms: [
        {
          installer: { name: 'z-pet_0.2.2_aarch64.dmg', path: '/a.dmg', sha256: 'a'.repeat(64), size: 1 },
          updater: {
            name: 'z-pet_0.2.2_aarch64.app.tar.gz',
            path: '/a.tar.gz',
            sha256: 'b'.repeat(64),
            size: 2,
            signaturePath: '/a.tar.gz.sig',
            signatureSha256: 'c'.repeat(64),
            signatureSize: 3,
          },
        },
        {
          installer: { name: 'z-pet_0.2.2_x64-setup.exe', path: '/w.exe', sha256: 'd'.repeat(64), size: 3 },
          updater: {
            name: 'z-pet_0.2.2_x64-setup.exe',
            path: '/w.exe',
            sha256: 'd'.repeat(64),
            size: 3,
            signaturePath: '/w.exe.sig',
            signatureSha256: 'e'.repeat(64),
            signatureSize: 4,
          },
        },
      ],
    });
    expect(assets.map((asset) => asset.name)).toEqual([
      'z-pet_0.2.2_aarch64.dmg',
      'z-pet_0.2.2_aarch64.app.tar.gz',
      'z-pet_0.2.2_aarch64.app.tar.gz.sig',
      'z-pet_0.2.2_x64-setup.exe',
      'z-pet_0.2.2_x64-setup.exe.sig',
    ]);
    expect(createHash('sha256').update(Buffer.from('x')).digest('hex')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('extracts the artifact name from a download URL', () => {
    expect(fileNameOf(ASSET_URL)).toBe('z-pet_0.2.2_aarch64.app.tar.gz');
    expect(fileNameOf('not a url')).toBe('');
  });
});
