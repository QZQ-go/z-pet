import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import {
  AbortMultipartUploadCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { validateReleasePlan } from './release-plan.mjs';

/**
 * Fixture builders shared by the release-gate tests.
 *
 * They produce real shapes rather than stub strings: a tar+gzip application
 * bundle with a Mach-O header, an NSIS installer carrying a UTF-16 version
 * table, and minisign signatures from an ephemeral Ed25519 key. That way the
 * tests exercise the same inspection and verification code the publish path
 * uses, and a broken inspector fails a test instead of passing a fake.
 */

export const KEY_ID = Buffer.from('0123456789abcdef', 'hex');

function wrap(lines) {
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8').toString('base64');
}

/** Ephemeral minisign-compatible signer; nothing here touches the release key. */
export function ephemeralSigner() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const rawPublic = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const pubkey = wrap([
    'untrusted comment: minisign public key 0123456789ABCDEF',
    Buffer.concat([Buffer.from('Ed', 'latin1'), KEY_ID, rawPublic]).toString('base64'),
  ]);
  const signBytes = (data, { algorithm = 'ED', trustedComment = 'timestamp:1' } = {}) => {
    const payload = algorithm === 'ED' ? createHash('blake2b512').update(data).digest() : data;
    const blob = Buffer.concat([Buffer.from(algorithm, 'latin1'), KEY_ID, sign(null, payload, privateKey)]);
    return wrap([
      'untrusted comment: signature from an ephemeral test key',
      blob.toString('base64'),
      `trusted comment: ${trustedComment}`,
      sign(null, blob, privateKey).toString('base64'),
    ]);
  };
  return { pubkey, signBytes };
}

/** Writes a `tauri.conf.json` that carries the ephemeral updater public key. */
export function writeUpdaterConfig(file, pubkey) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({
    plugins: { updater: { pubkey, endpoints: ['https://updates.example.invalid/z-pet-updates/stable/latest.json'] } },
  }, null, 2)}\n`);
  return file;
}

function octal(value, width) {
  return `${value.toString(8).padStart(width - 1, '0')}\0`;
}

function tarHeader({ name, size, type = '0' }) {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, 100, 'latin1');
  header.write(octal(0o644, 8), 100, 8, 'latin1');
  header.write(octal(0, 8), 108, 8, 'latin1');
  header.write(octal(0, 8), 116, 8, 'latin1');
  header.write(octal(size, 12), 124, 12, 'latin1');
  header.write(octal(0, 12), 136, 12, 'latin1');
  header.write('        ', 148, 8, 'latin1');
  header.write(type, 156, 1, 'latin1');
  header.write('ustar\0', 257, 6, 'latin1');
  header.write('00', 263, 2, 'latin1');
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1');
  return header;
}

export function buildTar(entries) {
  const parts = [];
  for (const [name, data] of entries) {
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
    parts.push(tarHeader({ name, size: payload.length, type: name.endsWith('/') ? '5' : '0' }));
    if (!name.endsWith('/')) {
      parts.push(payload, Buffer.alloc((512 - (payload.length % 512)) % 512, 0));
    }
  }
  parts.push(Buffer.alloc(1024, 0));
  return Buffer.concat(parts);
}

export function machoStub(cpuType = 0x0100000c, filler = 64) {
  const header = Buffer.alloc(filler, 0);
  Buffer.from('cffaedfe', 'hex').copy(header, 0);
  header.writeUInt32LE(cpuType, 4);
  return header;
}

export function infoPlist({ version, identifier, executable = 'z-pet' }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${identifier}</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleExecutable</key><string>${executable}</string>
</dict></plist>`;
}

/** Builds the payload an updater would actually download from a `.app.tar.gz`. */
export function macArchiveBytes({ version, identifier = 'com.qzq.zpet', cpuType = 0x0100000c }) {
  const tar = buildTar([
    ['z-pet.app/', ''],
    ['z-pet.app/Contents/Info.plist', infoPlist({ version, identifier })],
    ['z-pet.app/Contents/MacOS/z-pet', machoStub(cpuType)],
  ]);
  return gzipSync(tar);
}

/** Builds an NSIS installer stub whose version table the inspector can read. */
export function nsisInstallerBytes({ version }) {
  const table = [
    'StringFileInfo\0',
    '\u0004\u0006\u0001FileDescription\0\0z-pet\0',
    `\u0026\u0001\u0001FileVersion\0\0${version}\0`,
    `\u003e\r\u0001ProductVersion\0${version}\0\0`,
    '\u002c\u0006\u0001ProductName\0\0z-pet\0',
  ].join('');
  return Buffer.concat([
    Buffer.from('MZ', 'latin1'),
    Buffer.alloc(62, 0),
    Buffer.from('NullsoftInst', 'latin1'),
    Buffer.alloc(64, 0),
    Buffer.from(table, 'utf16le'),
    Buffer.alloc(64, 0),
  ]);
}

/**
 * Writes one artifact directory for a version. Signatures come from `signer`, so
 * the updater-key check in the publish path runs for real.
 */
export function artifactSet({
  signer,
  version = '0.2.2',
  macVersion = version,
  windowsVersion = version,
  cpuType = 0x0100000c,
  dmg = true,
  extra = [],
  signatureComment = 'timestamp:1',
} = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'z-pet-artifacts-'));
  const macName = `z-pet_${version}_aarch64.app.tar.gz`;
  const exeName = `z-pet_${version}_x64-setup.exe`;
  const macBytes = macArchiveBytes({ version: macVersion, cpuType });
  const exeBytes = nsisInstallerBytes({ version: windowsVersion });
  writeFileSync(path.join(root, macName), macBytes);
  writeFileSync(path.join(root, `${macName}.sig`), signer.signBytes(macBytes, { trustedComment: signatureComment }));
  writeFileSync(path.join(root, exeName), exeBytes);
  writeFileSync(path.join(root, `${exeName}.sig`), signer.signBytes(exeBytes, { trustedComment: signatureComment }));
  if (dmg) writeFileSync(path.join(root, `z-pet_${version}_aarch64.dmg`), 'dmg payload');
  for (const [name, data] of extra) writeFileSync(path.join(root, name), data);
  return root;
}

/** A stable first-release plan for the given artifact directory. */
export function planFor(artifactDir, overrides = {}) {
  return validateReleasePlan({
    version: overrides.version ?? '0.2.2',
    channel: overrides.channel ?? 'stable',
    sourceCommit: 'abc1234',
    identifier: 'com.qzq.zpet',
    artifactDir,
    currentVersion: overrides.currentVersion ?? '0.2.1',
    sources: overrides.sources ?? [{
      id: 'gitea',
      provider: 'gitea',
      gitea: {
        server: 'https://gitea.example.invalid/gitea',
        owner: 'example-owner',
        repo: 'z-pet-release-test',
        tag: `v${overrides.version ?? '0.2.2'}`,
      },
      feed: {
        url: 'https://updates.example.invalid/z-pet-updates/stable/latest.json',
        ssh: 'release-host',
        remoteDir: '/srv/example-updates/stable',
      },
    }],
    ...Object.fromEntries(Object.entries(overrides).filter(([key]) => !['version', 'channel', 'currentVersion', 'sources'].includes(key))),
  });
}

/** The OSS source of a stable plan, served from the bucket's own default domain. */
export const OSS_SOURCE = {
  id: 'oss-primary',
  provider: 'oss',
  oss: { bucket: 'z-pet-releases', region: 'cn-north-1' },
  feed: {
    url: 'https://updates.example.invalid/z-pet-updates/stable/latest.json',
    ssh: 'release-host',
    remoteDir: '/srv/example-updates/stable',
  },
};

export const OSS_BASE_URL = 'https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com';

/** An error shaped like the ones the S3 client throws: a name plus the HTTP status in `$metadata`. */
export function s3Failure(status, name) {
  return Object.assign(new Error(name), { name, Code: name, $metadata: { httpStatusCode: status } });
}

const md5Etag = (body) => `"${createHash('md5').update(body).digest('hex')}"`;

/**
 * An S3-compatible bucket that mirrors the behaviour the probe measured on the
 * real store: a conditional put is decided atomically (no `await` between the
 * precondition check and the write), a lost race answers 412 and leaves the
 * object alone, and a simple put's ETag is the MD5 of its body.
 *
 * `faults` lets a test fail a command on the way in, keyed by command name:
 * `{ PutObject: (input) => error | null }`.
 */
export function fakeOssBucket({ objects = new Map(), uploads = [], multipart = [], faults = {} } = {}) {
  const calls = { sent: [], aborted: [] };
  const fail = (command, input) => {
    const fault = faults[command];
    return typeof fault === 'function' ? fault(input) : null;
  };
  const client = {
    async send(command) {
      const name = command.constructor.name;
      const { input } = command;
      const record = { name, input, outcome: 'failed' };
      calls.sent.push(record);
      const fault = fail(name, input);
      if (fault) throw fault;
      if (command instanceof HeadObjectCommand) {
        const object = objects.get(input.Key);
        if (!object) throw s3Failure(404, 'NotFound');
        record.outcome = 'ok';
        return {
          ETag: object.etag,
          ContentLength: object.body.length,
          ContentType: object.contentType,
          CacheControl: object.cacheControl,
          ContentDisposition: object.contentDisposition,
        };
      }
      if (command instanceof GetObjectCommand) {
        const object = objects.get(input.Key);
        if (!object) throw s3Failure(404, 'NotFound');
        record.outcome = 'ok';
        return { ETag: object.etag, ContentType: object.contentType, Body: { transformToByteArray: async () => object.body } };
      }
      if (command instanceof PutObjectCommand) {
        const current = objects.get(input.Key);
        if (input.IfNoneMatch === '*' && current) throw s3Failure(412, 'PreconditionFailed');
        if (input.IfMatch && (!current || current.etag !== input.IfMatch)) throw s3Failure(412, 'PreconditionFailed');
        const body = Buffer.from(input.Body);
        const object = {
          body,
          etag: md5Etag(body),
          contentType: input.ContentType,
          cacheControl: input.CacheControl,
          contentDisposition: input.ContentDisposition,
          metadata: input.Metadata ?? {},
        };
        objects.set(input.Key, object);
        record.outcome = 'ok';
        return { ETag: object.etag };
      }
      if (command instanceof ListMultipartUploadsCommand) {
        record.outcome = 'ok';
        return { Uploads: multipart.filter((item) => item.Key.startsWith(input.Prefix ?? '')).map((item) => ({ ...item })) };
      }
      if (command instanceof AbortMultipartUploadCommand) {
        const at = multipart.findIndex((item) => item.UploadId === input.UploadId);
        if (at >= 0) multipart.splice(at, 1);
        calls.aborted.push(input.Key);
        record.outcome = 'ok';
        return {};
      }
      throw new Error(`the fake bucket does not implement ${name}`);
    },
  };
  return { client, objects, uploads, multipart, calls };
}

/** Reads a fake bucket the way a client without credentials would: by public address. */
export function fakeOssReader(objects, { corrupt = new Map(), tamperIndex = null } = {}) {
  const objectAt = (url) => objects.get(decodeURIComponent(new URL(url).pathname.replace(/^\//, '')));
  const headers = (object) => new Map([['content-length', String(object.body.length)], ['etag', object.etag], ['content-type', object.contentType]]);
  return {
    calls: [],
    async head(url) {
      this.calls.push(`HEAD ${url}`);
      const object = objectAt(url);
      return object ? { status: 200, headers: headers(object) } : { status: 404, headers: new Map() };
    },
    async download(url) {
      this.calls.push(`GET ${url}`);
      const key = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
      const object = objects.get(key);
      if (!object) throw new Error(`anonymous 404 for ${url}`);
      return { bytes: corrupt.get(key) ?? object.body, contentType: object.contentType, headers: headers(object) };
    },
    async json(url) {
      const { bytes, contentType } = await this.download(url);
      const document = JSON.parse(bytes.toString('utf8'));
      return tamperIndex ? tamperIndex(document) : document;
    },
  };
}

/** A public Gitea release repository as a reader without a token sees it. */
export const GITEA_ORIGIN = {
  provider: 'gitea',
  server: 'https://gitea.example.invalid/gitea',
  owner: 'example-owner',
  repo: 'z-pet-releases',
};
export const GITEA_API = `${GITEA_ORIGIN.server}/api/v1/repos/${GITEA_ORIGIN.owner}/${GITEA_ORIGIN.repo}`;
export const GITEA_FEED_URL = 'https://updates.example.invalid/z-pet-updates/stable/latest.json';
export const GITEA_PUBLISHED_AT = '2026-11-22T10:17:39+08:00';

/** One published release: the API object, its attachment list, and the bytes behind them. */
export function originRelease(version, { signer, id, publishedAt = GITEA_PUBLISHED_AT }) {
  const artifactDir = artifactSet({ signer, version });
  const names = [
    `z-pet_${version}_aarch64.dmg`,
    `z-pet_${version}_aarch64.app.tar.gz`,
    `z-pet_${version}_aarch64.app.tar.gz.sig`,
    `z-pet_${version}_x64-setup.exe`,
    `z-pet_${version}_x64-setup.exe.sig`,
  ];
  const download = (name) => `${GITEA_ORIGIN.server}/${GITEA_ORIGIN.owner}/${GITEA_ORIGIN.repo}/releases/download/v${version}/${name}`;
  return {
    artifactDir,
    id,
    tag_name: `v${version}`,
    name: `com.qzq.zpet ${version}`,
    body: `## z-pet ${version}\n\n- notes from the release page`,
    draft: false,
    prerelease: false,
    published_at: publishedAt,
    created_at: publishedAt,
    target_commitish: 'main',
    html_url: `${GITEA_ORIGIN.server}/${GITEA_ORIGIN.owner}/${GITEA_ORIGIN.repo}/releases/tag/v${version}`,
    assets: names.map((name, index) => ({
      id: id * 10 + index,
      name,
      size: readFileSync(path.join(artifactDir, name)).length,
      uuid: `${id}-${index}`,
      browser_download_url: download(name),
    })),
    bytes: Object.fromEntries(names.map((name) => [name, readFileSync(path.join(artifactDir, name))])),
  };
}

/** The static feed as the origin's newest release would have announced it. */
export function liveFeedFor(releases, version) {
  const release = releases.find((item) => item.tag_name === `v${version}`);
  const address = (name) => release.assets.find((asset) => asset.name === name).browser_download_url;
  const signature = (name) => release.bytes[`${name}.sig`].toString('utf8').trim();
  const platforms = {
    'darwin-aarch64': { signature: signature(`z-pet_${version}_aarch64.app.tar.gz`), url: address(`z-pet_${version}_aarch64.app.tar.gz`) },
    'windows-x86_64': { signature: signature(`z-pet_${version}_x64-setup.exe`), url: address(`z-pet_${version}_x64-setup.exe`) },
  };
  return { bytes: Buffer.from(`${JSON.stringify({ version, notes: release.body, pub_date: '2026-11-22T03:25:27.284Z', platforms }, null, 2)}\n`) };
}

/**
 * Serves a Gitea origin's API and attachments, the live feed and a fake
 * bucket's public addresses the way a client without credentials sees them.
 */
export function fakeNetwork({ releases, feed, bucket, tamper = new Map(), extraAttachments = [] }) {
  const oss = fakeOssReader(bucket.objects);
  const calls = [];
  const attachments = [...releases.flatMap((release) => release.assets), ...extraAttachments];
  const assetAt = (url) => attachments.find((asset) => asset.browser_download_url === url);
  return {
    calls,
    async download(url) {
      calls.push(`GET ${url}`);
      if (url === GITEA_FEED_URL) return { bytes: feed.bytes, contentType: 'application/json', headers: new Map() };
      const asset = assetAt(url);
      if (asset) {
        const owner = releases.find((release) => release.bytes?.[asset.name]);
        return { bytes: tamper.get(asset.name) ?? owner?.bytes[asset.name] ?? asset.bytes, contentType: 'application/octet-stream', headers: new Map() };
      }
      if (url.startsWith(`${OSS_BASE_URL}/`)) return oss.download(url);
      throw new Error(`anonymous 404 for ${url}`);
    },
    async json(url) {
      calls.push(`GET ${url}`);
      const byTag = releases.find((release) => url === `${GITEA_API}/releases/tags/${release.tag_name}`);
      if (byTag) {
        const { bytes, artifactDir, ...publicFields } = byTag;
        return publicFields;
      }
      const byId = releases.find((release) => url === `${GITEA_API}/releases/${release.id}/assets`);
      if (byId) return [...byId.assets, ...extraAttachments.filter((asset) => asset.releaseId === byId.id)];
      if (url.startsWith(`${OSS_BASE_URL}/`)) return oss.json(url);
      throw new Error(`anonymous 404 for ${url}`);
    },
    head: (url) => oss.head(url),
  };
}
