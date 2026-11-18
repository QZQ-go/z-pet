import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  type AppDataAssetStoreDriver,
  loadAppDataAssetStoreIndex,
} from './pet-app-data-asset-store';
import {
  PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
  PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
} from './pet-asset-geometry';
import { createAppDataAssetGeometryResolver } from './pet-app-data-asset-geometry';
import { buildInstalledUserAssetRegistry, type InstalledUserAssetEntry } from './pet-installed-asset-store';

const assetId = 'user:upload/idle';
const src = 'asset://local/uploads/idle.webp';
const geometry = {
  imageSize: { width: 320, height: 240 },
  bounds: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 },
};
const options = {
  imageUrl: src,
  alphaThreshold: PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
  stageBaseSize: { width: 320, height: 440 },
};

function createLegacyAssetStore() {
  const asset: InstalledUserAssetEntry = {
    assetId, src, mime: 'image/webp', size: 4, source: 'upload',
  };
  let indexJson = JSON.stringify({ version: 1, revision: 1, assets: [asset] });
  let bytes = Uint8Array.of(1, 2, 3, 4);
  const driver = {
    async readIndexJson() {
      return indexJson;
    },
    writeIndexJson: vi.fn(async (json: string, expectedRevision?: number) => {
      const revision = JSON.parse(indexJson).revision;
      if (revision !== expectedRevision) throw new Error('revision conflict');
      indexJson = JSON.stringify({ ...JSON.parse(json), revision: revision + 1 });
    }),
    readAssetBytes: vi.fn(async () => bytes),
  } satisfies Pick<AppDataAssetStoreDriver, 'readIndexJson' | 'writeIndexJson' | 'readAssetBytes'>;
  return {
    asset,
    driver,
    replace(next: Uint8Array) {
      bytes = next;
      indexJson = JSON.stringify({
        version: 1, revision: JSON.parse(indexJson).revision + 1, assets: [asset],
      });
    },
    async resolveOptions() {
      const index = await loadAppDataAssetStoreIndex(driver);
      return { ...options, metadata: buildInstalledUserAssetRegistry(index)[assetId].geometryMetadata };
    },
  };
}

describe('installed asset geometry', () => {
  it('backfills the hash and bounds from the bytes of a legacy entry and reopens the index', async () => {
    const { asset, driver, resolveOptions } = createLegacyAssetStore();
    const loadGeometry = vi.fn(async () => geometry);
    const resolver = createAppDataAssetGeometryResolver(driver, loadGeometry);

    await expect(resolver.resolve(await resolveOptions())).resolves.toMatchObject({
      status: 'ready', source: 'computed', geometry,
    });

    const bytes = Uint8Array.of(1, 2, 3, 4);
    const imageSha256 = createHash('sha256').update(bytes).digest('hex');
    expect(loadGeometry).toHaveBeenCalledWith(bytes, 'image/webp', options.alphaThreshold);
    expect((await loadAppDataAssetStoreIndex(driver)).assets).toEqual([{
      ...asset,
      sha256: imageSha256,
      imageSize: geometry.imageSize,
      transparentBounds: {
        imageSha256,
        alphaThreshold: options.alphaThreshold,
        algorithmVersion: PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
        bounds: geometry.bounds,
      },
    }]);

    const reopened = createAppDataAssetGeometryResolver(driver, loadGeometry);
    await expect(reopened.resolve(await resolveOptions())).resolves.toMatchObject({
      status: 'ready', source: 'metadata-cache', geometry,
    });
    expect(loadGeometry).toHaveBeenCalledTimes(1);
    expect(driver.writeIndexJson).toHaveBeenCalledTimes(1);
  });

  it('keeps a late measurement out of the legacy entry after replacement at the same URL', async () => {
    const { asset, driver, replace, resolveOptions } = createLegacyAssetStore();
    let finishMeasurement!: (value: typeof geometry) => void;
    const pendingGeometry = new Promise<typeof geometry>((resolve) => { finishMeasurement = resolve; });
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const loadGeometry = vi.fn(async () => {
      markStarted();
      return pendingGeometry;
    });
    const resolver = createAppDataAssetGeometryResolver(driver, loadGeometry);

    const staleResult = resolver.resolve(await resolveOptions());
    await started;
    replace(Uint8Array.of(5, 6, 7, 8));
    finishMeasurement(geometry);

    await expect(staleResult).resolves.toMatchObject({ source: 'full-frame-fallback' });
    expect(driver.writeIndexJson).not.toHaveBeenCalled();
    expect((await loadAppDataAssetStoreIndex(driver)).assets).toEqual([asset]);
  });

  it('keeps the full-frame fallback and retries after a failed decode', async () => {
    const { driver, resolveOptions } = createLegacyAssetStore();
    const loadGeometry = vi.fn<typeof import('./pet-geometry').loadPetVisualGeometryFromBytes>()
      .mockRejectedValueOnce(new Error('decode failed'))
      .mockResolvedValueOnce(geometry);
    const resolver = createAppDataAssetGeometryResolver(driver, loadGeometry);
    const request = await resolveOptions();

    await expect(resolver.resolve(request)).resolves.toMatchObject({ source: 'full-frame-fallback' });
    expect(driver.writeIndexJson).not.toHaveBeenCalled();
    await expect(resolver.resolve(request)).resolves.toMatchObject({ source: 'computed', geometry });
  });

  it('shares the in-flight bytes read and backfill for two consumers of the same identity', async () => {
    const { driver, resolveOptions } = createLegacyAssetStore();
    const loadGeometry = vi.fn(async () => geometry);
    const resolver = createAppDataAssetGeometryResolver(driver, loadGeometry);
    const request = await resolveOptions();

    const results = await Promise.all([resolver.resolve(request), resolver.resolve(request)]);

    expect(results.map((result) => result.geometry)).toEqual([geometry, geometry]);
    expect(driver.readAssetBytes).toHaveBeenCalledTimes(1);
    expect(loadGeometry).toHaveBeenCalledTimes(1);
    expect(driver.writeIndexJson).toHaveBeenCalledTimes(1);
  });
});
