import { describe, expect, it } from 'vitest';
import {
  type AppDataAssetStoreDriver,
  collectAppDataAssetReferenceCounts,
  deleteAppDataAsset,
  garbageCollectAppDataAssetStore,
  installImportedAppDataAsset,
  installUploadedAppDataAsset,
  loadAppDataAssetStoreIndex,
  persistAppDataAssetTransparentBounds,
  refreshInstalledAssetRegistry,
  resolveInstalledAssetRegistryRefreshDriver,
} from './pet-app-data-asset-store';
import { PET_ASSET_GEOMETRY_ALGORITHM_VERSION } from './pet-asset-geometry';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';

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

type TestAppDataAssetStoreDriver = ReturnType<typeof createDriver>;
type StagedTestAppDataAssetStoreDriver = TestAppDataAssetStoreDriver & {
  stagingCalls: string[];
  createAssetStagingDirectory(): Promise<string>;
  writeStagedAssetFile(stagingId: string, path: string, bytes: Uint8Array): Promise<void>;
  commitStagedAssetFile(stagingId: string, path: string): Promise<string>;
  deleteAssetStagingDirectory(stagingId: string): Promise<void>;
};

function createPngBytes(width = 1, height = 1): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  writeUint32(bytes, 16, width);
  writeUint32(bytes, 20, height);
  return bytes;
}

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

function writeUint32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >> 24) & 0xff;
  bytes[offset + 1] = (value >> 16) & 0xff;
  bytes[offset + 2] = (value >> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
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
    const bytes = createWebpBytes(320, 240);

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
      size: bytes.byteLength,
      imageSize: { width: 320, height: 240 },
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
          size: bytes.byteLength,
          imageSize: { width: 320, height: 240 },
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
    const bytes = createPngBytes(192, 256);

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
      size: bytes.byteLength,
      imageSize: { width: 192, height: 256 },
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
          size: bytes.byteLength,
          imageSize: { width: 192, height: 256 },
          sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    });
  });

  it('persists computed transparent bounds for an installed asset with a sha256', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 4,
          imageSize: { width: 320, height: 240 },
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          source: 'upload',
        },
      ],
    }));

    await expect(persistAppDataAssetTransparentBounds(driver, {
      assetId: 'user:upload/idle',
      alphaThreshold: 96,
      bounds: {
        left: 0.1,
        top: 0.2,
        right: 0.9,
        bottom: 0.8,
      },
    })).resolves.toBe(true);

    expect(JSON.parse(driver.indexWrites[driver.indexWrites.length - 1] ?? '')).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 4,
          imageSize: { width: 320, height: 240 },
          transparentBounds: {
            imageSha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
            alphaThreshold: 96,
            algorithmVersion: PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
            bounds: {
              left: 0.1,
              top: 0.2,
              right: 0.9,
              bottom: 0.8,
            },
          },
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          source: 'upload',
        },
      ],
    });
  });

  it('skips transparent bounds persistence when the installed asset has no sha256', async () => {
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

    await expect(persistAppDataAssetTransparentBounds(driver, {
      assetId: 'user:upload/idle',
      alphaThreshold: 96,
      bounds: {
        left: 0.1,
        top: 0.2,
        right: 0.9,
        bottom: 0.8,
      },
    })).resolves.toBe(false);

    expect(driver.indexWrites).toEqual([]);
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

  it('rejects install requests when the payload header does not match the declared image mime', async () => {
    const driver = createDriver();

    await expect(installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/idle',
      bytes: createPngBytes(),
      mime: 'image/webp',
    })).resolves.toBeNull();

    await expect(installImportedAppDataAsset(driver, {
      packageId: 'pkg-1',
      packageAssetId: 'idle',
      bytes: createWebpBytes(),
      mime: 'image/png',
    })).resolves.toBeNull();

    expect(driver.assetWrites).toEqual([]);
    expect(driver.indexWrites).toEqual([]);
  });

  it('rejects install requests with invalid image dimensions before writing files', async () => {
    const driver = createDriver();

    await expect(installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/idle',
      bytes: createPngBytes(0, 1),
      mime: 'image/png',
    })).resolves.toBeNull();

    await expect(installImportedAppDataAsset(driver, {
      packageId: 'pkg-1',
      packageAssetId: 'huge',
      bytes: createWebpBytes(4097, 1),
      mime: 'image/webp',
    })).resolves.toBeNull();

    expect(driver.assetWrites).toEqual([]);
    expect(driver.indexWrites).toEqual([]);
  });

  it('rolls back the asset file when index persistence fails during install', async () => {
    const driver = createDriver();
    driver.writeIndexJson = async () => {
      throw new Error('index write failed');
    };

    await expect(installImportedAppDataAsset(driver, {
      packageId: 'pkg-1',
      packageAssetId: 'idle',
      bytes: createWebpBytes(),
      mime: 'image/webp',
    })).rejects.toThrow('index write failed');

    expect(driver.assetWrites.map((write) => write.path)).toEqual(['imported/pkg-1/idle.webp']);
    expect(driver.assetDeletes).toEqual(['imported/pkg-1/idle.webp']);
  });

  it('installs through staging when the driver supports staged writes', async () => {
    const driver = createDriver() as unknown as StagedTestAppDataAssetStoreDriver;
    driver.stagingCalls = [];
    driver.writeAssetFile = async () => {
      throw new Error('direct write should not be used');
    };
    driver.createAssetStagingDirectory = async () => {
      driver.stagingCalls.push('create');
      return 'stage-1';
    };
    driver.writeStagedAssetFile = async (stagingId, path, bytes) => {
      driver.stagingCalls.push(`write:${stagingId}:${path}:${bytes.byteLength}`);
    };
    driver.commitStagedAssetFile = async (stagingId, path) => {
      driver.stagingCalls.push(`commit:${stagingId}:${path}`);
      return `/app-data/pet-images/${path}`;
    };
    driver.deleteAssetStagingDirectory = async (stagingId) => {
      driver.stagingCalls.push(`cleanup:${stagingId}`);
    };

    const bytes = createWebpBytes();

    await expect(installImportedAppDataAsset(driver, {
      packageId: 'pkg-1',
      packageAssetId: 'idle',
      bytes,
      mime: 'image/webp',
    })).resolves.toEqual({
      assetId: 'user:imported/pkg-1/idle',
      src: 'asset://local//app-data/pet-images/imported/pkg-1/idle.webp',
      mime: 'image/webp',
      size: bytes.byteLength,
      imageSize: { width: 1, height: 1 },
      source: 'imported',
      packageId: 'pkg-1',
    });

    expect(driver.assetWrites).toEqual([]);
    expect(driver.stagingCalls).toEqual([
      'create',
      `write:stage-1:imported/pkg-1/idle.webp:${bytes.byteLength}`,
      'commit:stage-1:imported/pkg-1/idle.webp',
      'cleanup:stage-1',
    ]);
  });

  it('cleans staging and rolls back the committed file when staged index persistence fails', async () => {
    const driver = createDriver() as unknown as StagedTestAppDataAssetStoreDriver;
    driver.stagingCalls = [];
    driver.writeIndexJson = async () => {
      throw new Error('index write failed');
    };
    driver.createAssetStagingDirectory = async () => 'stage-1';
    driver.writeStagedAssetFile = async () => {};
    driver.commitStagedAssetFile = async (_stagingId, path) => {
      driver.stagingCalls.push(`commit:${path}`);
      return path;
    };
    driver.deleteAssetStagingDirectory = async (stagingId) => {
      driver.stagingCalls.push(`cleanup:${stagingId}`);
    };

    await expect(installImportedAppDataAsset(driver, {
      packageId: 'pkg-1',
      packageAssetId: 'idle',
      bytes: createWebpBytes(),
      mime: 'image/webp',
    })).rejects.toThrow('index write failed');

    expect(driver.assetDeletes).toEqual(['imported/pkg-1/idle.webp']);
    expect(driver.stagingCalls).toEqual([
      'commit:imported/pkg-1/idle.webp',
      'cleanup:stage-1',
    ]);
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

describe('refreshInstalledAssetRegistry', () => {
  function createRefreshDriver(initialIndexJson: string | null = null) {
    const driver = createDriver(initialIndexJson);
    const resolvedPaths: string[] = [];
    return {
      driver,
      resolvedPaths,
      extend(): AppDataAssetStoreDriver & {
        resolveAssetFilePath(path: string): Promise<string>;
      } {
        return {
          ...driver,
          async resolveAssetFilePath(path) {
            resolvedPaths.push(path);
            return `/abs/${path}`;
          },
          assetPathToSrc: (path) => `asset://resolved${path}`,
        };
      },
    };
  }

  it('merges assets that are missing from the registry snapshot in place', async () => {
    const { extend } = createRefreshDriver(JSON.stringify({
      version: 1,
      assets: [
        {
          assetId: 'user:imported/pkg-1/idle',
          src: 'asset://local/imported/pkg-1/idle.webp',
          mime: 'image/webp',
          size: 4,
          source: 'imported',
          packageId: 'pkg-1',
        },
        {
          assetId: 'user:upload/avatar-1',
          src: 'asset://local/uploads/avatar-1.png',
          mime: 'image/png',
          size: 4,
          source: 'upload',
        },
      ],
    }));
    const driver = extend();
    const registry: Record<string, {
      type: 'user';
      assetId: string;
      src: string;
      hitTestSrc: string;
    }> = {
      'user:upload/avatar-1': {
        type: 'user',
        assetId: 'user:upload/avatar-1',
        src: 'asset://cached/avatar-1.png',
        hitTestSrc: 'asset://cached/avatar-1.png',
      },
    };

    const mergedCount = await refreshInstalledAssetRegistry(registry, driver);

    expect(mergedCount).toBe(1);
    expect(registry['user:upload/avatar-1']?.src).toBe('asset://cached/avatar-1.png');
    expect(registry['user:imported/pkg-1/idle']).toEqual({
      type: 'user',
      assetId: 'user:imported/pkg-1/idle',
      src: 'asset://resolved/abs/imported/pkg-1/idle.webp',
      hitTestSrc: 'asset://resolved/abs/imported/pkg-1/idle.webp',
    });
  });

  it('is a no-op when the registry already covers the index', async () => {
    const { extend, resolvedPaths } = createRefreshDriver(JSON.stringify({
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
    const registry = {
      'user:upload/idle': {
        type: 'user' as const,
        assetId: 'user:upload/idle',
        src: 'asset://local/uploads/idle.webp',
        hitTestSrc: 'asset://local/uploads/idle.webp',
      },
    };

    await expect(refreshInstalledAssetRegistry(registry, extend())).resolves.toBe(0);
    expect(resolvedPaths).toEqual([]);
    expect(Object.keys(registry)).toEqual(['user:upload/idle']);
  });

  it('falls back to the index src when path resolution fails for an entry', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      assets: [
        {
          assetId: 'user:imported/pkg-1/avatar',
          src: 'asset://local/imported/pkg-1/avatar.png',
          mime: 'image/png',
          size: 4,
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    }));
    const registry: Record<string, {
      type: 'user';
      assetId: string;
      src: string;
      hitTestSrc: string;
    }> = {};

    const mergedCount = await refreshInstalledAssetRegistry(registry, {
      readIndexJson: driver.readIndexJson,
      async resolveAssetFilePath() {
        throw new Error('file missing');
      },
      assetPathToSrc: driver.assetPathToSrc,
    });

    expect(mergedCount).toBe(1);
    expect(registry['user:imported/pkg-1/avatar']?.src).toBe('asset://local/imported/pkg-1/avatar.png');
  });

  it('returns 0 when the index cannot be read', async () => {
    const registry: Record<string, {
      type: 'user';
      assetId: string;
      src: string;
      hitTestSrc: string;
    }> = {};

    await expect(refreshInstalledAssetRegistry(registry, {
      async readIndexJson() {
        throw new Error('storage unavailable');
      },
      async resolveAssetFilePath(path) {
        return path;
      },
      assetPathToSrc: (path) => `asset://local/${path}`,
    })).resolves.toBe(0);
    expect(Object.keys(registry)).toEqual([]);
  });

  it('only narrows drivers that can resolve absolute file paths', () => {
    expect(resolveInstalledAssetRegistryRefreshDriver(createDriver())).toBeUndefined();
    expect(resolveInstalledAssetRegistryRefreshDriver(null)).toBeUndefined();
    expect(resolveInstalledAssetRegistryRefreshDriver(createRefreshDriver().extend())).toBeDefined();
  });
});
