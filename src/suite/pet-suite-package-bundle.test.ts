import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';
import {
  createPetSuitePackageBundle,
  listPackageAssetRefs,
  validatePackageAssetPayload,
  validatePackagePreviewPayload,
} from './pet-suite-package-bundle';
import type {
  PetSuitePackageManifest,
  PetSuitePackageManifestAsset,
} from './pet-suite-package-manifest';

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

const WEBP_BYTES = createWebpBytes();
const WEBP_SIZE = WEBP_BYTES.byteLength;

function createManifest(): PetSuitePackageManifest {
  return {
    format: 'zpet',
    version: 1,
    metadata: {
      id: 'bundle-pet',
      name: 'Bundle Pet',
      author: '',
      version: '',
      description: '',
    },
    suite: {
      name: 'Bundle Pet',
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      appearanceRefs: {
        idle: { type: 'package', assetId: 'idle' },
        working: { type: 'system', assetId: 'default-pet/working' },
      },
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      actionGroupMaterialPools: [],
      galleryItems: [],
    },
    assets: {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        size: WEBP_SIZE,
      },
    },
  };
}

describe('pet-suite-package-bundle', () => {
  it('creates a bundle when manifest package refs and payloads match', () => {
    const manifest = createManifest();
    const assets = {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp' as const,
        size: WEBP_SIZE,
        bytes: WEBP_BYTES,
      },
    };

    expect(createPetSuitePackageBundle(manifest, assets)).toEqual({
      manifest,
      assets,
    });
  });

  it('allows an optional package preview payload', () => {
    const manifest = createManifest();
    const assets = {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp' as const,
        size: WEBP_SIZE,
        bytes: WEBP_BYTES,
      },
    };
    const preview = {
      path: 'thumbnails/preview.webp' as const,
      mime: 'image/webp' as const,
      size: WEBP_SIZE,
      bytes: WEBP_BYTES,
    };

    expect(createPetSuitePackageBundle(manifest, assets, preview)).toEqual({
      manifest,
      assets,
      preview,
    });
  });

  it('lists only package asset refs from a manifest', () => {
    expect(listPackageAssetRefs(createManifest())).toEqual(['idle']);
  });

  it('lists package asset refs from suite gallery membership', () => {
    const manifest = createManifest();
    manifest.suite.galleryItems = [
      {
        id: 'gallery-alt',
        name: 'Alt candidate',
        originalImageName: 'alt.webp',
        userImageName: '',
        assetRef: { type: 'package', assetId: 'alt' },
      },
    ];
    manifest.assets.alt = {
      path: 'assets/alt.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
    };

    expect(listPackageAssetRefs(manifest)).toEqual(['idle', 'alt']);
  });

  it('lists package asset refs from suite action groups', () => {
    const manifest = createManifest();
    manifest.suite.createdActionGroups = [
      {
        id: 'user-rest-phone-custom',
        stateGroupId: 'free-activity',
        visualSlot: 'rest-phone',
        assetRef: { type: 'package', assetId: 'rest-phone' },
        durationMs: 7000,
        selectedAppliedActionId: null,
      },
    ];
    manifest.assets['rest-phone'] = {
      path: 'assets/rest-phone.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
    };

    expect(listPackageAssetRefs(manifest)).toEqual(['idle', 'rest-phone']);
  });

  it('lists package asset refs from action group material pools', () => {
    const manifest = createManifest();
    manifest.suite.actionGroupMaterialPools = [
      {
        actionGroupId: 'rest-popsicle',
        coverAssetRef: { type: 'package', assetId: 'popsicle-a' },
        materialRefs: [
          {
            assetRef: { type: 'package', assetId: 'popsicle-a' },
            enabled: true,
            label: 'Popsicle A',
          },
          {
            assetRef: { type: 'package', assetId: 'popsicle-b' },
            enabled: false,
          },
          {
            assetRef: { type: 'system', assetId: 'default-pet/rest-popsicle' },
            enabled: true,
          },
        ],
      },
    ];
    manifest.assets['popsicle-a'] = {
      path: 'assets/popsicle-a.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
    };
    manifest.assets['popsicle-b'] = {
      path: 'assets/popsicle-b.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
    };

    expect(listPackageAssetRefs(manifest)).toEqual([
      'idle',
      'popsicle-a',
      'popsicle-b',
    ]);
  });


  it('does not require payloads for system-only manifests', () => {
    const manifest: PetSuitePackageManifest = {
      ...createManifest(),
      suite: {
        ...createManifest().suite,
        appearanceRefs: {
          idle: { type: 'system', assetId: 'default-pet/idle' },
          working: { type: 'system', assetId: 'default-pet/working' },
        },
      },
      assets: {},
    };

    expect(createPetSuitePackageBundle(manifest, {})).toEqual({
      manifest,
      assets: {},
    });
  });

  it('rejects bundles with missing or extra payloads', () => {
    const manifest = createManifest();

    expect(createPetSuitePackageBundle(manifest, {})).toBeNull();
    expect(createPetSuitePackageBundle(manifest, {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        size: WEBP_SIZE,
        bytes: WEBP_BYTES,
      },
      unused: {
        path: 'assets/unused.webp',
        mime: 'image/webp',
        size: WEBP_SIZE,
        bytes: WEBP_BYTES,
      },
    })).toBeNull();
  });

  it('deduplicates repeated package refs for the same asset', () => {
    const manifest = createManifest();
    manifest.suite.appearanceRefs = {
      idle: { type: 'package', assetId: 'idle' },
      'rest-phone': { type: 'package', assetId: 'idle' },
    };

    expect(listPackageAssetRefs(manifest)).toEqual(['idle']);
    expect(createPetSuitePackageBundle(manifest, {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        size: WEBP_SIZE,
        bytes: WEBP_BYTES,
      },
    })).not.toBeNull();
  });

  it('rejects manifest assets that are not referenced by the suite', () => {
    const manifest = createManifest();
    manifest.assets.unused = {
      path: 'assets/unused.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
    };

    expect(createPetSuitePackageBundle(manifest, {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        size: WEBP_SIZE,
        bytes: WEBP_BYTES,
      },
    })).toBeNull();
  });

  it('validates payload metadata against manifest asset metadata', () => {
    const asset: PetSuitePackageManifestAsset = {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
    };

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
      bytes: WEBP_BYTES,
    })).toBe(true);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/wrong.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
      bytes: WEBP_BYTES,
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/png',
      size: WEBP_SIZE,
      bytes: WEBP_BYTES,
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      size: WEBP_SIZE + 1,
      bytes: new Uint8Array([...WEBP_BYTES, 0]),
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
      bytes: new Uint8Array([1, 2, 3]),
    })).toBe(false);
  });

  it('validates optional preview payload metadata', () => {
    expect(validatePackagePreviewPayload({
      path: 'thumbnails/preview.webp',
      mime: 'image/webp',
      size: WEBP_SIZE,
      bytes: WEBP_BYTES,
    })).toBe(true);

    expect(validatePackagePreviewPayload({
      path: 'thumbnails/preview.webp',
      mime: 'image/webp',
      size: WEBP_SIZE + 1,
      bytes: new Uint8Array([1, 2, 3]),
    })).toBe(false);

    expect(validatePackagePreviewPayload({
      path: 'thumbnails/preview.webp',
      mime: 'image/webp',
      size: 0,
      bytes: new Uint8Array(),
    })).toBe(false);

    expect(validatePackagePreviewPayload({
      path: 'thumbnails/preview.webp',
      mime: 'image/webp',
      size: 3,
      bytes: new Uint8Array([1, 2, 3]),
    })).toBe(false);
  });
});
