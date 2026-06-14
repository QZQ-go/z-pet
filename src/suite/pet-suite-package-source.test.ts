import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import { DEFAULT_PET_TRIGGER_BINDINGS } from '../state/pet-preferences';
import { createPetSuitePackageBundleFromEntries } from './pet-suite-package-source';
import type { PetSuitePackageManifest } from './pet-suite-package-manifest';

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

function createManifest(): PetSuitePackageManifest {
  const idleBytes = createWebpBytes();

  return {
    format: 'zpet',
    version: 1,
    metadata: {
      id: 'source-pet',
      name: 'Source Pet',
      author: '',
      version: '',
      description: '',
    },
    suite: {
      name: 'Source Pet',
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
  };
}

function createEntries(overrides: Record<string, Uint8Array> = {}) {
  const manifest = createManifest();
  return {
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'assets/idle.webp': createWebpBytes(),
    ...overrides,
  };
}

describe('pet-suite-package-source', () => {
  it('creates a package bundle from normalized source entries', () => {
    const bundle = createPetSuitePackageBundleFromEntries(createEntries());

    expect(bundle).toEqual({
      manifest: {
        ...createManifest(),
        suite: {
          ...createManifest().suite,
          actionGroups: [IDLE_ACTION_GROUP],
          actionGroupMaterialPools: [],
          removedActionEditorActionGroupIds: [],
          triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
        },
      },
      assets: {
        idle: {
          path: 'assets/idle.webp',
          mime: 'image/webp',
          size: createWebpBytes().byteLength,
          bytes: createWebpBytes(),
        },
      },
    });
  });

  it('allows an optional package preview payload', () => {
    const previewBytes = createWebpBytes();
    const bundle = createPetSuitePackageBundleFromEntries(createEntries({
      'thumbnails/preview.webp': previewBytes,
    }));

    expect(bundle?.preview).toEqual({
      path: 'thumbnails/preview.webp',
      mime: 'image/webp',
      size: previewBytes.byteLength,
      bytes: previewBytes,
    });
  });

  it('normalizes a single top-level wrapper directory before creating a bundle', () => {
    const manifest = createManifest();
    const bundle = createPetSuitePackageBundleFromEntries({
      'my-pet/manifest.json': strToU8(JSON.stringify(manifest)),
      'my-pet/assets/idle.webp': createWebpBytes(),
    });

    expect(bundle?.manifest.metadata.name).toBe('Source Pet');
    expect(bundle?.assets.idle.path).toBe('assets/idle.webp');
  });

  it('normalizes wrapper directory preview payloads', () => {
    const previewBytes = createWebpBytes();
    const bundle = createPetSuitePackageBundleFromEntries({
      'my-pet/manifest.json': strToU8(JSON.stringify(createManifest())),
      'my-pet/assets/idle.webp': createWebpBytes(),
      'my-pet/thumbnails/preview.webp': previewBytes,
    });

    expect(bundle?.preview).toEqual({
      path: 'thumbnails/preview.webp',
      mime: 'image/webp',
      size: previewBytes.byteLength,
      bytes: previewBytes,
    });
  });

  it('rejects wrapper archives with multiple top-level directories or outside entries', () => {
    expect(createPetSuitePackageBundleFromEntries({
      'my-pet/manifest.json': strToU8(JSON.stringify(createManifest())),
      'my-pet/assets/idle.webp': createWebpBytes(),
      'other/assets/idle.webp': createWebpBytes(),
    })).toBeNull();

    expect(createPetSuitePackageBundleFromEntries({
      'my-pet/manifest.json': strToU8(JSON.stringify(createManifest())),
      'my-pet/assets/idle.webp': createWebpBytes(),
      'README.md': strToU8('outside'),
    })).toBeNull();
  });

  it('rejects mixed root and wrapper packages', () => {
    expect(createPetSuitePackageBundleFromEntries(createEntries({
      'my-pet/manifest.json': strToU8(JSON.stringify(createManifest())),
      'my-pet/assets/idle.webp': createWebpBytes(),
    }))).toBeNull();
  });

  it('rejects entries without a manifest', () => {
    expect(createPetSuitePackageBundleFromEntries({
      'assets/idle.webp': createWebpBytes(),
    })).toBeNull();
  });

  it('rejects extra entries outside the package whitelist', () => {
    expect(createPetSuitePackageBundleFromEntries(createEntries({
      'README.md': strToU8('extra'),
    }))).toBeNull();
  });

  it('rejects unsafe entry paths', () => {
    expect(createPetSuitePackageBundleFromEntries(createEntries({
      '../idle.webp': createWebpBytes(),
    }))).toBeNull();
    expect(createPetSuitePackageBundleFromEntries(createEntries({
      'assets\\idle.webp': createWebpBytes(),
    }))).toBeNull();
  });

  it('rejects asset payloads missing from source entries', () => {
    const manifest = createManifest();
    expect(createPetSuitePackageBundleFromEntries({
      'manifest.json': strToU8(JSON.stringify(manifest)),
    })).toBeNull();
  });

  it('rejects source assets not declared by the manifest', () => {
    expect(createPetSuitePackageBundleFromEntries(createEntries({
      'assets/unused.webp': createWebpBytes(),
    }))).toBeNull();
  });

  it('rejects asset size mismatches and invalid image headers', () => {
    const sizeMismatchManifest = createManifest();
    sizeMismatchManifest.assets.idle.size += 1;

    expect(createPetSuitePackageBundleFromEntries({
      'manifest.json': strToU8(JSON.stringify(sizeMismatchManifest)),
      'assets/idle.webp': createWebpBytes(),
    })).toBeNull();

    expect(createPetSuitePackageBundleFromEntries({
      'manifest.json': strToU8(JSON.stringify(createManifest())),
      'assets/idle.webp': new Uint8Array([1, 2, 3]),
    })).toBeNull();
  });

  it('rejects package refs missing from manifest assets', () => {
    const manifest = createManifest();
    manifest.suite.appearanceRefs.idle = { type: 'package', assetId: 'missing' };

    expect(createPetSuitePackageBundleFromEntries({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'assets/idle.webp': createWebpBytes(),
    })).toBeNull();
  });
});
