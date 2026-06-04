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

const SHA256 = 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd';

function createManifest(): PetSuitePackageManifest {
  return {
    format: 'z-pet-suite',
    version: 1,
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
      galleryItems: [],
    },
    assets: {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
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
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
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
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
    };
    const preview = {
      path: 'thumbnails/preview.webp' as const,
      mime: 'image/webp' as const,
      size: 3,
      bytes: new Uint8Array([5, 6, 7]),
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
        src: 'asset://local/alt.webp',
        assetRef: { type: 'package', assetId: 'alt' },
      },
    ];
    manifest.assets.alt = {
      path: 'assets/alt.webp',
      mime: 'image/webp',
      sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      size: 4,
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
      sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      size: 4,
    };

    expect(listPackageAssetRefs(manifest)).toEqual(['idle', 'rest-phone']);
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
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
      unused: {
        path: 'assets/unused.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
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
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
    })).not.toBeNull();
  });

  it('rejects manifest assets that are not referenced by the suite', () => {
    const manifest = createManifest();
    manifest.assets.unused = {
      path: 'assets/unused.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
    };

    expect(createPetSuitePackageBundle(manifest, {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
    })).toBeNull();
  });

  it('validates payload metadata against manifest asset metadata', () => {
    const asset: PetSuitePackageManifestAsset = {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
    };

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
      bytes: new Uint8Array([1, 2, 3, 4]),
    })).toBe(true);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/wrong.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
      bytes: new Uint8Array([1, 2, 3, 4]),
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/png',
      sha256: SHA256,
      size: 4,
      bytes: new Uint8Array([1, 2, 3, 4]),
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      size: 4,
      bytes: new Uint8Array([1, 2, 3, 4]),
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 5,
      bytes: new Uint8Array([1, 2, 3, 4, 5]),
    })).toBe(false);

    expect(validatePackageAssetPayload(asset, {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      sha256: SHA256,
      size: 4,
      bytes: new Uint8Array([1, 2, 3]),
    })).toBe(false);
  });

  it('validates optional preview payload metadata', () => {
    expect(validatePackagePreviewPayload({
      path: 'thumbnails/preview.webp',
      mime: 'image/webp',
      size: 3,
      bytes: new Uint8Array([1, 2, 3]),
    })).toBe(true);

    expect(validatePackagePreviewPayload({
      path: 'thumbnails/preview.webp',
      mime: 'image/webp',
      size: 4,
      bytes: new Uint8Array([1, 2, 3]),
    })).toBe(false);

    expect(validatePackagePreviewPayload({
      path: 'thumbnails/preview.webp',
      mime: 'image/webp',
      size: 0,
      bytes: new Uint8Array(),
    })).toBe(false);
  });
});
