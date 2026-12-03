import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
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
