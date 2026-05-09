import { describe, expect, it, vi } from 'vitest';
import type { AppDataAssetStoreDriver } from './pet-app-data-asset-store';
import {
  PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
  PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
} from './pet-asset-geometry';
import { precomputeAppDataAssetTransparentBounds } from './pet-app-data-asset-geometry';

function createDriver(initialIndexJson: string | null): AppDataAssetStoreDriver & {
  indexWrites: string[];
} {
  const indexWrites: string[] = [];
  let indexJson = initialIndexJson;

  return {
    indexWrites,
    async readIndexJson() {
      return indexJson;
    },
    async writeIndexJson(json) {
      indexJson = json;
      indexWrites.push(json);
    },
    async writeAssetFile(path) {
      return path;
    },
    async deleteAssetFile() {},
    assetPathToSrc(path) {
      return `asset://local/${path}`;
    },
  };
}

describe('pet-app-data-asset-geometry', () => {
  it('precomputes transparent bounds for an installed asset and persists them', async () => {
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
    const loadVisualGeometry = vi.fn(async () => ({
      imageSize: { width: 320, height: 240 },
      bounds: {
        left: 0.1,
        top: 0.2,
        right: 0.9,
        bottom: 0.8,
      },
    }));

    await expect(precomputeAppDataAssetTransparentBounds(driver, {
      assetId: 'user:upload/idle',
      src: 'asset://local/uploads/idle.webp',
      loadVisualGeometry,
    })).resolves.toBe(true);

    expect(loadVisualGeometry).toHaveBeenCalledWith(
      'asset://local/uploads/idle.webp',
      PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
    );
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
            alphaThreshold: PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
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

  it('keeps install flows non-blocking when geometry cannot be decoded', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/uploads/idle.webp',
          mime: 'image/webp',
          size: 4,
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          source: 'upload',
        },
      ],
    }));

    await expect(precomputeAppDataAssetTransparentBounds(driver, {
      assetId: 'user:upload/idle',
      src: 'asset://local/uploads/idle.webp',
      loadVisualGeometry: async () => null,
    })).resolves.toBe(false);

    expect(driver.indexWrites).toEqual([]);
  });
});
