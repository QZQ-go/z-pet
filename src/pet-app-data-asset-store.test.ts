import { describe, expect, it } from 'vitest';
import {
  type AppDataAssetStoreDriver,
  installImportedAppDataAsset,
  installUploadedAppDataAsset,
  loadAppDataAssetStoreIndex,
} from './pet-app-data-asset-store';

function createDriver(initialIndexJson: string | null = null): AppDataAssetStoreDriver & {
  assetWrites: { path: string; bytes: Uint8Array }[];
  indexWrites: string[];
} {
  const assetWrites: { path: string; bytes: Uint8Array }[] = [];
  const indexWrites: string[] = [];
  let indexJson = initialIndexJson;

  return {
    assetWrites,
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
});
