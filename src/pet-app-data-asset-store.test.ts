import { describe, expect, it } from 'vitest';
import {
  type AppDataAssetStoreDriver,
  collectAppDataAssetReferenceCounts,
  deleteAppDataAsset,
  garbageCollectAppDataAssetStore,
  installImportedAppDataAsset,
  installUploadedAppDataAsset,
  loadAppDataAssetStoreIndex,
} from './pet-app-data-asset-store';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';

function createDriver(initialIndexJson: string | null = null): AppDataAssetStoreDriver & {
  assetWrites: { path: string; bytes: Uint8Array }[];
  assetDeletes: string[];
  indexWrites: string[];
} {
  const assetWrites: { path: string; bytes: Uint8Array }[] = [];
  const assetDeletes: string[] = [];
  const indexWrites: string[] = [];
  let indexJson = initialIndexJson;

  return {
    assetWrites,
    assetDeletes,
    indexWrites,
    async readIndexJson() {
      return indexJson;
    },
    async writeIndexJson(json) {
      indexJson = json;
      indexWrites.push(json);
    },
    async writeAssetFile(path, bytes) {
      assetWrites.push({ path, bytes });
      return path;
    },
    async deleteAssetFile(path) {
      assetDeletes.push(path);
    },
    assetPathToSrc(path) {
      return `asset://local/${path}`;
    },
  };
}

describe('pet-app-data-asset-store', () => {
  it('loads a sanitized installed asset store index from app data', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 3,
          source: 'upload',
        },
        {
          assetId: 'default-pet/idle',
          src: 'asset://local/system.webp',
          mime: 'image/webp',
          size: 3,
          source: 'upload',
        },
      ],
    }));

    await expect(loadAppDataAssetStoreIndex(driver)).resolves.toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 3,
          source: 'upload',
        },
      ],
    });
  });

  it('installs an uploaded asset into app data and persists the resolver index', async () => {
    const driver = createDriver();
    const bytes = new Uint8Array([1, 2, 3, 4]);

    await expect(installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/idle',
      bytes,
      mime: 'image/webp',
      originalName: ' Idle Pet.webp ',
      sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
    })).resolves.toEqual({
      assetId: 'user:upload/idle',
      src: 'asset://local/uploads/idle.webp',
      originalName: 'Idle Pet.webp',
      mime: 'image/webp',
      size: 4,
      sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
      source: 'upload',
    });

    expect(driver.assetWrites).toEqual([
      { path: 'uploads/idle.webp', bytes },
    ]);
    expect(JSON.parse(driver.indexWrites[driver.indexWrites.length - 1] ?? '')).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          originalName: 'Idle Pet.webp',
          mime: 'image/webp',
          size: 4,
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          source: 'upload',
        },
      ],
    });
  });

  it('installs an imported package asset without changing existing entries', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
      ],
    }));
    const bytes = new Uint8Array([5, 6, 7]);

    await expect(installImportedAppDataAsset(driver, {
      packageId: 'pkg-1',
      packageAssetId: 'rest-phone',
      bytes,
      mime: 'image/png',
      sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    })).resolves.toEqual({
      assetId: 'user:imported/pkg-1/rest-phone',
      src: 'asset://local/imported/pkg-1/rest-phone.png',
      mime: 'image/png',
      size: 3,
      sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      source: 'imported',
      packageId: 'pkg-1',
    });

    expect(driver.assetWrites).toEqual([
      { path: 'imported/pkg-1/rest-phone.png', bytes },
    ]);
    expect(JSON.parse(driver.indexWrites[driver.indexWrites.length - 1] ?? '')).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/rest-phone',
          src: 'asset://local/imported/pkg-1/rest-phone.png',
          mime: 'image/png',
          size: 3,
          sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    });
  });

  it('rejects unsafe app data asset install requests before writing files', async () => {
    const driver = createDriver();

    await expect(installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/../idle',
      bytes: new Uint8Array([1]),
      mime: 'image/webp',
    })).resolves.toBeNull();

    await expect(installImportedAppDataAsset(driver, {
      packageId: '../pkg',
      packageAssetId: 'idle',
      bytes: new Uint8Array([1]),
      mime: 'image/webp',
    })).resolves.toBeNull();

    expect(driver.assetWrites).toEqual([]);
    expect(driver.indexWrites).toEqual([]);
  });

  it('deletes an installed asset file and removes it from the resolver index', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/rest-phone',
          src: 'asset://local/imported/pkg-1/rest-phone.png',
          mime: 'image/png',
          size: 3,
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    }));

    await expect(deleteAppDataAsset(driver, 'user:upload/idle')).resolves.toEqual({
      assetId: 'user:upload/idle',
      src: 'asset://local/uploads/idle.webp',
      mime: 'image/webp',
      size: 4,
      source: 'upload',
    });

    expect(driver.assetDeletes).toEqual(['uploads/idle.webp']);
    expect(JSON.parse(driver.indexWrites[driver.indexWrites.length - 1] ?? '')).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:imported/pkg-1/rest-phone',
          src: 'asset://local/imported/pkg-1/rest-phone.png',
          mime: 'image/png',
          size: 3,
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    });
  });

  it('counts asset references across suite refs, gallery membership, and legacy src fields', () => {
    const referenceCounts = collectAppDataAssetReferenceCounts({
      activeSuiteId: 'suite-1',
      suites: [
        {
          id: 'suite-1',
          name: 'Reference Pet',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {
            idle: 'asset://local/uploads/idle.webp',
            working: 'asset://local/uploads/legacy-working.webp',
          },
          appearanceRefs: {
            idle: { type: 'user', assetId: 'user:upload/idle' },
          },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [
            {
              id: 'custom-expression',
              stateGroupId: 'expression',
              visualSlot: 'expression',
              imageSrc: 'asset://local/imported/pkg-1/expression.webp',
              durationMs: 5000,
              selectedAppliedActionId: null,
            },
          ],
          galleryItems: [
            {
              id: 'candidate',
              assetId: 'user:imported/pkg-1/candidate',
              name: 'Candidate',
              originalImageName: 'candidate.webp',
              userImageName: '',
              src: 'asset://local/imported/pkg-1/candidate.webp',
              suiteId: 'suite-1',
            },
          ],
        },
      ],
    }, {
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
        {
          assetId: 'user:upload/legacy-working',
          src: 'asset://local/uploads/legacy-working.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/expression',
          src: 'asset://local/imported/pkg-1/expression.webp',
          mime: 'image/webp',
          size: 4,
          source: 'imported',
          packageId: 'pkg-1',
        },
        {
          assetId: 'user:imported/pkg-1/candidate',
          src: 'asset://local/imported/pkg-1/candidate.webp',
          mime: 'image/webp',
          size: 4,
          source: 'imported',
          packageId: 'pkg-1',
        },
        {
          assetId: 'user:upload/orphan',
          src: 'asset://local/uploads/orphan.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
      ],
    });

    expect(referenceCounts.byAssetId).toEqual({
      'user:upload/idle': 1,
      'user:upload/legacy-working': 1,
      'user:imported/pkg-1/expression': 1,
      'user:imported/pkg-1/candidate': 1,
      'user:upload/orphan': 0,
    });
  });

  it('garbage collects unreferenced app data assets while retaining referenced files', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
        {
          assetId: 'user:upload/orphan',
          src: 'asset://local/uploads/orphan.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
      ],
    }));

    const result = await garbageCollectAppDataAssetStore(driver, {
      activeSuiteId: 'suite-1',
      suites: [
        {
          id: 'suite-1',
          name: 'Reference Pet',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: {
            idle: { type: 'user', assetId: 'user:upload/idle' },
          },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
          galleryItems: [],
        },
      ],
    });

    expect(result.deletedAssets.map((asset) => asset.assetId)).toEqual(['user:upload/orphan']);
    expect(result.retainedAssets.map((asset) => asset.assetId)).toEqual(['user:upload/idle']);
    expect(result.failedAssets).toEqual([]);
    expect(driver.assetDeletes).toEqual(['uploads/orphan.webp']);
    expect(JSON.parse(driver.indexWrites[driver.indexWrites.length - 1] ?? '')).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
      ],
    });
  });

  it('keeps an orphan in the index when its file deletion fails', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/orphan',
          src: 'asset://local/uploads/orphan.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
      ],
    }));
    driver.deleteAssetFile = async () => {
      throw new Error('permission denied');
    };

    const result = await garbageCollectAppDataAssetStore(driver, {
      activeSuiteId: 'suite-1',
      suites: [
        {
          id: 'suite-1',
          name: 'Empty Pet',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: {},
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
          galleryItems: [],
        },
      ],
    });

    expect(result.deletedAssets).toEqual([]);
    expect(result.retainedAssets.map((asset) => asset.assetId)).toEqual(['user:upload/orphan']);
    expect(result.failedAssets).toEqual([
      {
        asset: {
          assetId: 'user:upload/orphan',
          src: 'asset://local/uploads/orphan.webp',
          mime: 'image/webp',
          size: 4,
          source: 'upload',
        },
        reason: 'permission denied',
      },
    ]);
    expect(driver.indexWrites).toEqual([]);
  });
});
