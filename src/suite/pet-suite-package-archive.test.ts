import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import { DEFAULT_PET_TRIGGER_BINDINGS } from '../state/pet-preferences';
import {
  parsePetSuitePackageArchive,
  serializePetSuitePackageArchive,
} from './pet-suite-package-archive';
import type { PetSuitePackageBundle } from './pet-suite-package-bundle';

const IDLE_ACTION_GROUP = {
  id: 'idle',
  stateGroupId: 'idle',
  visualSlot: 'idle',
  durationMs: 5000,
  selectedAppliedActionId: null,
};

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
    manifest: {
      format: 'zpet',
      version: 1,
      metadata: {
        id: 'archive-pet',
        name: 'Archive Pet',
        author: '',
        version: '',
        description: '',
      },
      suite: {
        name: 'Archive Pet',
        schedulerConfig: DEFAULT_PET_SCHEDULER_CONFIG,
        appearanceSources: {},
        appearanceRefs: {
          idle: { type: 'package', assetId: 'idle' },
          working: { type: 'system', assetId: 'default-pet/working' },
        },
        actionEditorActionGroupSettings: {},
        createdActionGroups: [],
        galleryItems: [],
      },
      assets: {
        idle: {
          path: 'assets/idle.webp',
          mime: 'image/webp',
          size: idleBytes.byteLength,
        },
      },
    },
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

describe('pet-suite-package-archive', () => {
  it('serializes and parses a zpet archive bundle', async () => {
    const bundle = createBundle();

    const archiveBytes = await serializePetSuitePackageArchive(bundle);
    const parsedBundle = await parsePetSuitePackageArchive(archiveBytes);

    expect(parsedBundle).toEqual({
      ...bundle,
      manifest: {
        ...bundle.manifest,
        suite: {
          ...bundle.manifest.suite,
          actionGroups: [IDLE_ACTION_GROUP],
          actionGroupMaterialPools: [],
          removedActionEditorActionGroupIds: [],
          triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
        },
      },
    });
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

  it('rejects archives whose central directory declares oversized inflated entries', async () => {
    const bundle = createBundle();
    const oversizedBytes = new Uint8Array(81 * 1024 * 1024);
    oversizedBytes.set(bundle.assets.idle.bytes);
    const oversizedManifest = {
      ...bundle.manifest,
      assets: {
        idle: {
          ...bundle.manifest.assets.idle,
          size: oversizedBytes.byteLength,
        },
      },
    };
    const archiveBytes = zipSync({
      'manifest.json': strToU8(JSON.stringify(oversizedManifest)),
      'assets/idle.webp': oversizedBytes,
    }, { level: 9 });

    expect(archiveBytes.byteLength).toBeLessThan(1024 * 1024);
    await expect(parsePetSuitePackageArchive(archiveBytes)).resolves.toBeNull();
  });
});
