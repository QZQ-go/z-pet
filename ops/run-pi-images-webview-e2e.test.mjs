import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import { buildEnvironment, createAcceptancePng, createPiImageHashChecks, createPiImagesWebviewOverlay, findAuthoringOutput, resolveWindowsImageProfile } from './run-pi-images-webview-e2e.mjs';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

describe('Pi image WebView runner fixtures', () => {
  it('keeps app data and credentials scoped to the isolated run even with shell overrides', () => {
    const home = join(tmpdir(), 'e2e-home');
    vi.stubEnv('ZPET_PROFILE_HOME', 'daily-profile');
    vi.stubEnv('ZPET_CREDENTIALS_FILE', 'daily-credentials');
    try {
      const env = buildEnvironment(home, 'http://localhost', 'test', 'result.json');
      expect(env.HOME).toBe(home);
      expect(env.ZPET_PROFILE_HOME).toBeUndefined();
      expect(env.ZPET_CREDENTIALS_FILE).toBe(join(home, '.zpet', 'credentials.json'));
    } finally { vi.unstubAllEnvs(); }
  });

  it('uses each pet’s successful native run directory in a shared workspace', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'pi-image-runner-')));
    try {
      const receipt = (scenario, runDirectory) => ({ scenario, ok: true, exitCode: 0, runDirectory });
      const first = receipt('default-pet', 'authoring/fixture-abc');
      const second = receipt('new-pet', 'authoring/fixture-abc-1');
      for (const { runDirectory } of [first, second]) {
        mkdirSync(join(root, runDirectory), { recursive: true });
        writeFileSync(join(root, runDirectory, 'package.zpet'), 'fixture');
      }
      const observations = [first, first, second];
      expect(findAuthoringOutput(root, observations, 'default-pet')).toBe(join(root, first.runDirectory, 'package.zpet'));
      expect(findAuthoringOutput(root, observations, 'new-pet')).toBe(join(root, second.runDirectory, 'package.zpet'));
      expect(findAuthoringOutput(root, [{ ...first, exitCode: 1 }, second], 'default-pet')).toBeUndefined();
      expect(findAuthoringOutput(root, [first, { ...second, scenario: 'default-pet' }], 'default-pet')).toBeUndefined();
      expect(findAuthoringOutput(root, [receipt('default-pet', 'authoring/../fixture-abc')], 'default-pet')).toBeUndefined();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('restricts Windows profile roots to direct children of absolute Known Folders', () => {
    const identifier = 'com.qzq.zpet.pi-responses-images-test';
    const folders = { data: 'C:\\Users\\test\\AppData\\Roaming', localData: 'C:\\Users\\test\\AppData\\Local' };
    expect(resolveWindowsImageProfile(identifier, folders)).toEqual({
      data: `${folders.data}\\${identifier}`,
      localData: `${folders.localData}\\${identifier}`,
    });
    for (const invalid of ['com.qzq.zpet', `${identifier}\\..`, '..', '']) {
      expect(() => resolveWindowsImageProfile(invalid, folders)).toThrow('invalid-isolated-identifier');
    }
    expect(() => resolveWindowsImageProfile(identifier, { ...folders, data: 'relative' })).toThrow('invalid-known-folder');
  });

  it('uses only app properties supported by the locked Tauri CLI schema', () => {
    const overlay = createPiImagesWebviewOverlay(
      join(repoRoot, 'src-tauri', 'capabilities'),
      'com.qzq.zpet.pi-responses-images-test',
    );
    const schema = JSON.parse(readFileSync(join(repoRoot, 'node_modules', '@tauri-apps', 'cli', 'config.schema.json'), 'utf8'));
    expect(Object.keys(overlay.app).every((key) => Object.hasOwn(schema.definitions.AppConfig.properties, key))).toBe(true);
    expect(overlay.identifier).toBe('com.qzq.zpet.pi-responses-images-test');
  });

  it('creates a valid 64 x 48 RGB PNG with the known acceptance pattern', () => {
    const png = createAcceptancePng();
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    let offset = 8;
    let compressed;
    while (offset < png.length) {
      const size = png.readUInt32BE(offset);
      const type = png.toString('ascii', offset + 4, offset + 8);
      const data = png.subarray(offset + 8, offset + 8 + size);
      const checksum = png.readUInt32BE(offset + 8 + size);
      expect(checksum).toBe(crc32(png.subarray(offset + 4, offset + 8 + size)));
      if (type === 'IHDR') {
        expect(data.readUInt32BE(0)).toBe(64);
        expect(data.readUInt32BE(4)).toBe(48);
        expect(data[8]).toBe(8);
        expect(data[9]).toBe(2);
      }
      if (type === 'IDAT') compressed = data;
      offset += size + 12;
    }
    expect(offset).toBe(png.length);
    const pixels = inflateSync(compressed);
    expect(pixels).toHaveLength(48 * (1 + 64 * 3));
    expect(pixels[(13 * 193) + 1 + (13 * 3)]).toBe(220);
    expect(createHash('sha256').update(png).digest('hex')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('requires each transmitted image hash to match its seeded source', () => {
    const sourceHash = 'a'.repeat(64);
    const attachmentHash = 'b'.repeat(64);
    const observations = ['direct', 'delegate', 'external', 'attachment', 'cancel'].map((scenario) => ({
      scenario, imageCount: 1, imageSha256: scenario === 'attachment' ? attachmentHash : sourceHash,
    }));
    expect(createPiImageHashChecks(observations, sourceHash, attachmentHash).every((entry) => entry.ok)).toBe(true);
    observations[1].imageSha256 = 'c'.repeat(64);
    expect(createPiImageHashChecks(observations, sourceHash, attachmentHash).some((entry) => !entry.ok)).toBe(true);
  });
});
