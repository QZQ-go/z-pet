import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  parsePetSuitePackageArchive,
  readPetSuitePackageArchiveManifestJson,
  serializePetSuitePackageArchive,
} from './pet-suite-package-archive';
import type { PetSuitePackageBundle } from './pet-suite-package-bundle';
import { ZPET_PACKAGE_LIMITS } from './pet-suite-package-format';
import { createPetSuitePackageManifestFixture } from './pet-suite-package-manifest-fixture';

function createWebpBytes(width = 1, height = 1): Uint8Array {
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46,
    0x16, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x58,
    0x0a, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
    (width - 1) & 0xff,
    ((width - 1) >> 8) & 0xff,
    ((width - 1) >> 16) & 0xff,
    (height - 1) & 0xff,
    ((height - 1) >> 8) & 0xff,
    ((height - 1) >> 16) & 0xff,
  ]);
}

function createBundle(): PetSuitePackageBundle {
  const idleBytes = createWebpBytes();

  return {
    manifest: createPetSuitePackageManifestFixture({
      metadata: { id: 'archive-pet', name: 'Archive Pet' },
      suiteName: 'Archive Pet',
    }),
    assets: {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        size: idleBytes.byteLength,
        bytes: idleBytes,
      },
    },
  };
}

function createArchiveWithOversizedCentralDirectoryEntry(
  manifest: PetSuitePackageBundle['manifest'],
  assetBytes: Uint8Array,
  oversizedOriginalSize: number,
): Uint8Array {
  const archive = zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'assets/idle.webp': assetBytes,
  }, { level: 0 });
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const decoder = new TextDecoder();

  for (let offset = 0; offset <= archive.byteLength - 46; offset += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) {
      continue;
    }

    const fileNameLength = view.getUint16(offset + 28, true);
    const fileNameStart = offset + 46;
    const fileNameEnd = fileNameStart + fileNameLength;
    if (fileNameEnd > archive.byteLength) {
      continue;
    }

    if (decoder.decode(archive.subarray(fileNameStart, fileNameEnd)) === 'assets/idle.webp') {
      view.setUint32(offset + 24, oversizedOriginalSize, true);
      return archive;
    }
  }

  throw new Error('Expected assets/idle.webp central directory entry');
}

function createZip64ArchiveWithoutRequiredExtraField(): Uint8Array {
  const zip = zipSync({ 'manifest.json': strToU8('{}') }, { level: 0 });
  const endOffset = zip.byteLength - 22;
  const originalView = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const centralOffset = originalView.getUint32(endOffset + 16, true);
  const archive = new Uint8Array(zip.byteLength + 76);
  archive.set(zip.subarray(0, endOffset));
  archive.set(zip.subarray(endOffset), endOffset + 76);
  const view = new DataView(archive.buffer);

  // ZIP64 sizes require extra field 0x0001; omitting it hung fflate <= 0.8.2.
  view.setUint32(centralOffset + 20, 0xffffffff, true);
  view.setUint32(endOffset, 0x06064b50, true);
  view.setUint32(endOffset + 4, 44, true);
  view.setUint32(endOffset + 24, 1, true);
  view.setUint32(endOffset + 32, 1, true);
  view.setUint32(endOffset + 40, endOffset - centralOffset, true);
  view.setUint32(endOffset + 48, centralOffset, true);
  view.setUint32(endOffset + 56, 0x07064b50, true);
  view.setUint32(endOffset + 64, endOffset, true);
  view.setUint32(endOffset + 72, 1, true);
  view.setUint16(endOffset + 76 + 8, 0xffff, true);
  view.setUint16(endOffset + 76 + 10, 0xffff, true);
  view.setUint32(endOffset + 76 + 16, 0xffffffff, true);
  return archive;
}

describe('pet-suite-package-archive', () => {
  it('rejects stored entries that understate their inflated size', async () => {
    const bundle = createBundle();
    const archive = createArchiveWithOversizedCentralDirectoryEntry(bundle.manifest, bundle.assets.idle.bytes, 1);
    expect(await parsePetSuitePackageArchive(archive)).toBeNull();
  });
  it('serializes and parses a zpet archive bundle', async () => {
    const bundle = createBundle();

    const archiveBytes = await serializePetSuitePackageArchive(bundle);
    const parsedBundle = await parsePetSuitePackageArchive(archiveBytes);

    expect(parsedBundle).toEqual(bundle);
  });

  it('serializes and parses an optional package preview thumbnail', async () => {
    const previewBytes = createWebpBytes();
    const bundle: PetSuitePackageBundle = {
      ...createBundle(),
      preview: {
        path: 'thumbnails/preview.webp',
        mime: 'image/webp',
        size: previewBytes.byteLength,
        bytes: previewBytes,
      },
    };

    const archiveBytes = await serializePetSuitePackageArchive(bundle);
    const parsedBundle = await parsePetSuitePackageArchive(archiveBytes);

    expect(parsedBundle?.preview).toEqual(bundle.preview);
  });

  it('keeps packages without preview thumbnails compatible', async () => {
    const bundle = createBundle();
    const archiveBytes = zipSync({
      'manifest.json': strToU8(JSON.stringify(bundle.manifest)),
      'assets/idle.webp': bundle.assets.idle.bytes,
    });

    const parsedBundle = await parsePetSuitePackageArchive(archiveBytes);

    expect(parsedBundle?.assets).toEqual(bundle.assets);
    expect(parsedBundle?.preview).toBeUndefined();
  });

  it('parses archives wrapped in a single top-level directory', async () => {
    const bundle = createBundle();
    const archiveBytes = zipSync({
      'my-pet/manifest.json': strToU8(JSON.stringify(bundle.manifest)),
      'my-pet/assets/idle.webp': bundle.assets.idle.bytes,
    });

    const parsedBundle = await parsePetSuitePackageArchive(archiveBytes);

    expect(parsedBundle?.manifest.metadata.name).toBe('Archive Pet');
    expect(parsedBundle?.assets).toEqual(bundle.assets);
  });

  it('ignores explicit directory entries that belong to package paths', async () => {
    const bundle = createBundle();

    await expect(parsePetSuitePackageArchive(zipSync({
      'assets/': new Uint8Array(),
      'manifest.json': strToU8(JSON.stringify(bundle.manifest)),
      'assets/idle.webp': bundle.assets.idle.bytes,
    }))).resolves.toEqual(expect.objectContaining({
      assets: bundle.assets,
    }));

    await expect(parsePetSuitePackageArchive(zipSync({
      'my-pet/': new Uint8Array(),
      'my-pet/assets/': new Uint8Array(),
      'my-pet/manifest.json': strToU8(JSON.stringify(bundle.manifest)),
      'my-pet/assets/idle.webp': bundle.assets.idle.bytes,
    }))).resolves.toEqual(expect.objectContaining({
      assets: bundle.assets,
    }));
  });

  it('rejects directory entries that do not contain package files', async () => {
    const bundle = createBundle();

    await expect(parsePetSuitePackageArchive(zipSync({
      'manifest.json': strToU8(JSON.stringify(bundle.manifest)),
      'assets/idle.webp': bundle.assets.idle.bytes,
      'notes/': new Uint8Array(),
    }))).resolves.toBeNull();
  });

  it('rejects wrapper archives with outside entries or multiple top-level directories', async () => {
    const bundle = createBundle();

    await expect(parsePetSuitePackageArchive(zipSync({
      'my-pet/manifest.json': strToU8(JSON.stringify(bundle.manifest)),
      'my-pet/assets/idle.webp': bundle.assets.idle.bytes,
      'README.md': strToU8('outside'),
    }))).resolves.toBeNull();

    await expect(parsePetSuitePackageArchive(zipSync({
      'my-pet/manifest.json': strToU8(JSON.stringify(bundle.manifest)),
      'my-pet/assets/idle.webp': bundle.assets.idle.bytes,
      'other/assets/idle.webp': bundle.assets.idle.bytes,
    }))).resolves.toBeNull();
  });

  it('returns null for archives that are not valid zpet bundles', async () => {
    await expect(parsePetSuitePackageArchive(new Uint8Array([1, 2, 3]))).resolves.toBeNull();
  });

  it('rejects malformed ZIP64 metadata without hanging the parser', () => {
    const archive = createZip64ArchiveWithoutRequiredExtraField();
    // A child process keeps a dependency regression from blocking the Vitest worker.
    const output = execFileSync(process.execPath, ['--input-type=module', '--eval', `
      import { createServer } from 'vite';
      const server = await createServer({
        configFile: false,
        logLevel: 'silent',
        // The child only loads an SSR module. Keep the active dev server's client cache intact.
        optimizeDeps: { noDiscovery: true },
        server: { middlewareMode: true, watch: null },
      });
      try {
        const { parsePetSuitePackageArchive } = await server.ssrLoadModule(
          '/src/suite/pet-suite-package-archive.ts',
        );
        const result = await parsePetSuitePackageArchive(Buffer.from(process.argv[1], 'base64'));
        process.stdout.write(JSON.stringify(result));
      } finally {
        await server.close();
      }
    `, Buffer.from(archive).toString('base64')], {
      cwd: fileURLToPath(new URL('../..', import.meta.url)),
      encoding: 'utf8',
      timeout: 10_000,
      killSignal: 'SIGKILL',
    });

    expect(archive.byteLength).toBe(202);
    expect(JSON.parse(output)).toBeNull();
  }, 15_000);

  it('rejects archives with asset entries not declared by the manifest', async () => {
    const bundle = createBundle();
    const archiveBytes = zipSync({
      'manifest.json': strToU8(JSON.stringify(bundle.manifest)),
      'assets/idle.webp': bundle.assets.idle.bytes,
      'assets/unused.webp': new Uint8Array([9, 9, 9]),
    });

    await expect(parsePetSuitePackageArchive(archiveBytes)).resolves.toBeNull();
  });

  it('rejects archives with extra non-package entries', async () => {
    const bundle = createBundle();
    const archiveBytes = zipSync({
      'manifest.json': strToU8(JSON.stringify(bundle.manifest)),
      'assets/idle.webp': bundle.assets.idle.bytes,
      'notes/readme.txt': strToU8('extra'),
    });

    await expect(parsePetSuitePackageArchive(archiveBytes)).resolves.toBeNull();
  });

  it('enforces the 8 MiB per-asset limit on compressed entries', async () => {
    const bundle = createBundle();
    const size = 8 * 1024 * 1024;
    const bytes = new Uint8Array(size + 1);
    bytes.set(bundle.assets.idle.bytes);
    const archive = (assetSize: number) => {
      bundle.manifest.assets.idle.size = assetSize;
      return zipSync({
        'manifest.json': strToU8(JSON.stringify(bundle.manifest)),
        'assets/idle.webp': bytes.subarray(0, assetSize),
      });
    };
    expect((await parsePetSuitePackageArchive(archive(size)))?.assets.idle.size).toBe(size);
    await expect(parsePetSuitePackageArchive(archive(size + 1))).resolves.toBeNull();
  });

  it('enforces the 2 MiB manifest limit before inflation', async () => {
    const bundle = createBundle();
    const manifestJson = JSON.stringify(bundle.manifest);
    const archive = (size: number) => zipSync({
      'manifest.json': strToU8(manifestJson.padEnd(size)),
      'assets/idle.webp': bundle.assets.idle.bytes,
    });
    const limit = 2 * 1024 * 1024;
    const exact = archive(limit);
    await expect(parsePetSuitePackageArchive(exact)).resolves.toEqual(bundle);
    expect((await readPetSuitePackageArchiveManifestJson(exact))?.length).toBe(limit);
    const oversized = archive(limit + 1);
    await expect(parsePetSuitePackageArchive(oversized)).resolves.toBeNull();
    await expect(readPetSuitePackageArchiveManifestJson(oversized)).resolves.toBeNull();
  });

  it('enforces the 520 MiB archive limit before reading entries', async () => {
    const bundle = createBundle();
    const archive = await serializePetSuitePackageArchive(bundle);
    const limit = 520 * 1024 * 1024;
    expect(ZPET_PACKAGE_LIMITS.archiveMaxBytes).toBe(limit);
    // The parser checks byteLength while fflate reads the actual ZIP bytes.
    Object.defineProperty(archive, 'byteLength', { value: limit, configurable: true });
    await expect(parsePetSuitePackageArchive(archive)).resolves.toEqual(bundle);
    Object.defineProperty(archive, 'byteLength', { value: limit + 1 });
    await expect(parsePetSuitePackageArchive(archive)).resolves.toBeNull();
    await expect(readPetSuitePackageArchiveManifestJson(archive)).resolves.toBeNull();
  });
});
