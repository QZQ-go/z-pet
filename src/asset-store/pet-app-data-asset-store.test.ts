import { createHash } from 'node:crypto';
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
import { buildInstalledUserAssetRegistry, createInstalledAssetGeometryIdentity, resolveInstalledUserAssetPath, type InstalledUserAssetEntry } from './pet-installed-asset-store';

function createDriver(initialIndexJson: string | null = null): AppDataAssetStoreDriver & {
  assetWrites: { path: string; bytes: Uint8Array }[];
  assetDeletes: string[];
  indexWrites: string[];
  expectedRevisions: (number | undefined)[];
} {
  const assetWrites: { path: string; bytes: Uint8Array }[] = [];
  const assetDeletes: string[] = [];
  const indexWrites: string[] = [];
  const expectedRevisions: (number | undefined)[] = [];
  let indexJson = initialIndexJson;

  return {
    assetWrites,
    assetDeletes,
    indexWrites,
    expectedRevisions,
    async readIndexJson() {
      return indexJson;
    },
    async writeIndexJson(json, expectedRevision) {
      indexJson = json;
      indexWrites.push(json);
      expectedRevisions.push(expectedRevision);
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

function createCasMemoryStore(initialAssets: InstalledUserAssetEntry[] = []) {
  let json = JSON.stringify({ version: 1, revision: 0, assets: initialAssets });
  const files = new Map<string, Uint8Array>();
  const driver: AppDataAssetStoreDriver = {
    async readIndexJson() { return json; },
    async writeIndexJson(nextJson, expectedRevision) {
      const revision = (JSON.parse(json) as { revision: number }).revision;
      if (revision !== expectedRevision) throw new Error('revision conflict');
      json = JSON.stringify({ ...JSON.parse(nextJson), revision: revision + 1 });
    },
    async writeAssetFile(path, bytes) { files.set(path, bytes.slice()); return path; },
    async deleteAssetFile(path) { files.delete(path); },
    assetPathToSrc(path) { return `asset://local/${path}`; },
  };
  return { driver, files };
}

describe('pet-app-data-asset-store', () => {
  it('rejects corrupt and unsupported indexes before any mutation', async () => {
    const corrupt = createDriver('{not-json');
    await expect(installUploadedAppDataAsset(corrupt, {
      assetId: 'user:upload/idle',
      bytes: createWebpBytes(),
      mime: 'image/webp',
    })).rejects.toThrow('asset-index-corrupt');
    expect(corrupt.assetWrites).toEqual([]);

    const unsupported = createDriver(JSON.stringify({ version: 99, assets: [] }));
    await expect(deleteAppDataAsset(unsupported, 'user:upload/idle')).rejects.toThrow('asset-index-unsupported-schema');
    expect(unsupported.assetDeletes).toEqual([]);
  });

  it('passes the loaded index revision to every write', async () => {
    const driver = createDriver(JSON.stringify({ version: 1, revision: 7, assets: [] }));
    await installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/idle',
      bytes: createWebpBytes(),
      mime: 'image/webp',
    });
    expect(driver.expectedRevisions).toEqual([7]);
  });

  it('keeps the indexed file when a delete loses its revision race', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      revision: 3,
      assets: [{ assetId: 'user:upload/idle', src: 'asset://local/uploads/idle.webp', mime: 'image/webp', size: 4, source: 'upload' }],
    }));
    driver.writeIndexJson = async () => { throw new Error('revision conflict'); };
    await expect(deleteAppDataAsset(driver, 'user:upload/idle')).rejects.toThrow('revision conflict');
    expect(driver.assetDeletes).toEqual([]);
  });

  it('keeps another window indexed file when an install loses its revision race', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      revision: 3,
      assets: [{ assetId: 'user:upload/idle', src: 'asset://local/uploads/idle.webp', mime: 'image/webp', size: 4, source: 'upload' }],
    }));
    driver.writeIndexJson = async () => { throw new Error('revision conflict'); };
    await expect(installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/idle', bytes: createWebpBytes(), mime: 'image/webp',
    })).rejects.toThrow('revision conflict');
    expect(driver.assetDeletes).toEqual(driver.assetWrites.map((write) => write.path));
    expect(driver.assetDeletes).not.toContain('uploads/idle.webp');
  });

  it('keeps the CAS winner bytes when two windows install different content with the same identity', async () => {
    const { driver, files } = createCasMemoryStore();
    const read = driver.readIndexJson;
    let reads = 0;
    let release: () => void = () => {};
    const bothRead = new Promise<void>((resolve) => { release = resolve; });
    driver.readIndexJson = async () => {
      const snapshot = await read();
      reads += 1;
      if (reads <= 2) {
        if (reads === 2) release();
        await bothRead;
      }
      return snapshot;
    };
    const payloads = [createWebpBytes(32, 32), createWebpBytes(64, 64)];
    const results = await Promise.allSettled(payloads.map((bytes) => installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/idle', bytes, mime: 'image/webp',
    })));
    const winner = results.findIndex((result) => result.status === 'fulfilled');
    expect(winner).toBeGreaterThanOrEqual(0);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const index = await loadAppDataAssetStoreIndex(driver);
    expect(index.assets).toHaveLength(1);
    const winnerPath = resolveInstalledUserAssetPath(index.assets[0]!);
    expect(files.size).toBe(1);
    expect(files.get(winnerPath!)).toEqual(payloads[winner]);
    expect(index.assets[0]?.imageSize?.width).toBe(winner === 0 ? 32 : 64);
  });

  it.each([false, true])('preserves a reinstalled version while old deletion is paused (failure=%s)', async (failDelete) => {
    const oldAsset: InstalledUserAssetEntry = {
      assetId: 'user:upload/idle', src: 'asset://local/uploads/idle.webp',
      mime: 'image/webp', size: 30, source: 'upload',
    };
    const { driver, files } = createCasMemoryStore([oldAsset]);
    files.set('uploads/idle.webp', createWebpBytes(32, 32));
    const deleteFile = driver.deleteAssetFile;
    let entered: () => void = () => {};
    let release: () => void = () => {};
    const deletionEntered = new Promise<void>((resolve) => { entered = resolve; });
    const resumeDeletion = new Promise<void>((resolve) => { release = resolve; });
    driver.deleteAssetFile = async (path) => {
      if (path === 'uploads/idle.webp') {
        entered();
        await resumeDeletion;
        if (failDelete) throw new Error('file deletion failed');
      }
      await deleteFile(path);
    };
    const deletion = deleteAppDataAsset(driver, oldAsset.assetId);
    await deletionEntered;
    const newBytes = createWebpBytes(64, 64);
    const newAsset = await installUploadedAppDataAsset(driver, {
      assetId: oldAsset.assetId, bytes: newBytes, mime: 'image/webp',
    });
    release();
    if (failDelete) await expect(deletion).rejects.toThrow('file deletion failed');
    else await expect(deletion).resolves.toEqual(oldAsset);
    const index = await loadAppDataAssetStoreIndex(driver);
    expect(index.assets).toEqual([newAsset]);
    expect(files.get(newAsset!.installedPath!)).toEqual(newBytes);
    expect(newAsset!.installedPath).not.toBe('uploads/idle.webp');
  });

  it('preserves a committed file when the index writer reports an error after the commit', async () => {
    const { driver, files } = createCasMemoryStore();
    const writeIndex = driver.writeIndexJson;
    driver.writeIndexJson = async (json, revision) => {
      await writeIndex(json, revision);
      throw new Error('directory sync failed');
    };
    const bytes = createWebpBytes();
    await expect(installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/idle', bytes, mime: 'image/webp',
    })).rejects.toThrow('directory sync failed');
    const index = await loadAppDataAssetStoreIndex(driver);
    expect(files.get(index.assets[0]!.installedPath!)).toEqual(bytes);
  });

  it('resolves concurrent window installs with one CAS winner and keeps its file', async () => {
    let json: string | null = null;
    let reads = 0;
    let releaseReads: () => void = () => {};
    const bothRead = new Promise<void>((resolve) => { releaseReads = resolve; });
    const files = new Set<string>();
    function windowDriver(): AppDataAssetStoreDriver {
      return {
        async readIndexJson() {
          const snapshot = json;
          reads += 1;
          if (reads <= 2) {
            if (reads === 2) releaseReads();
            await bothRead;
          }
          return snapshot;
        },
        async writeIndexJson(nextJson, expectedRevision) {
          const revision = json ? (JSON.parse(json) as { revision: number }).revision : 0;
          if (revision !== expectedRevision) throw new Error('revision conflict');
          json = JSON.stringify({ ...JSON.parse(nextJson), revision: revision + 1 });
        },
        async writeAssetFile(path) { files.add(path); return path; },
        async deleteAssetFile(path) { files.delete(path); },
        assetPathToSrc(path) { return `asset://local/${path}`; },
      };
    }
    const results = await Promise.allSettled(['first', 'second'].map((id) =>
      installUploadedAppDataAsset(windowDriver(), {
        assetId: `user:upload/${id}`, bytes: createWebpBytes(), mime: 'image/webp',
      })));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const index = await loadAppDataAssetStoreIndex({ async readIndexJson() { return json; } });
    expect(index.revision).toBe(1);
    expect(index.assets).toHaveLength(1);
    expect(files).toEqual(new Set([index.assets[0]?.installedPath]));
  });

  it('keeps orphan files when garbage collection loses its index revision', async () => {
    const driver = createDriver(JSON.stringify({
      version: 1,
      assets: [{ assetId: 'user:upload/orphan', src: 'asset://local/uploads/orphan.webp', mime: 'image/webp', size: 4, source: 'upload' }],
    }));
    driver.writeIndexJson = async () => { throw new Error('revision conflict'); };
    const result = await garbageCollectAppDataAssetStore(driver, { activeSuiteId: '', suites: [] });
    expect(result.deletedAssets).toEqual([]);
    expect(result.failedAssets[0]?.reason).toBe('revision conflict');
    expect(driver.assetDeletes).toEqual([]);
  });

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

    const imageSha256 = createHash('sha256').update(bytes).digest('hex');
    const installed = await installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/idle',
      bytes,
      mime: 'image/webp',
      originalName: ' Idle Pet.webp ',
    });
    const path = driver.assetWrites[0]!.path;
    expect(path).toMatch(/^uploads\/idle\.[a-f0-9]{32}\.webp$/);
    expect(installed).toEqual({
      assetId: 'user:upload/idle',
      src: `asset://local/${path}`,
      installedPath: path,
      originalName: 'Idle Pet.webp',
      mime: 'image/webp',
      size: bytes.byteLength,
      imageSize: { width: 320, height: 240 },
      sha256: imageSha256,
      source: 'upload',
    });

    expect(driver.assetWrites).toEqual([
      { path, bytes },
    ]);
    expect(JSON.parse(driver.indexWrites[driver.indexWrites.length - 1] ?? '')).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: `asset://local/${path}`,
          installedPath: path,
          originalName: 'Idle Pet.webp',
          mime: 'image/webp',
          size: bytes.byteLength,
          imageSize: { width: 320, height: 240 },
          sha256: imageSha256,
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

    const imageSha256 = createHash('sha256').update(bytes).digest('hex');
    const installed = await installImportedAppDataAsset(driver, {
      packageId: 'pkg-1',
      packageAssetId: 'rest-phone',
      bytes,
      mime: 'image/png',
    });
    const path = driver.assetWrites[0]!.path;
    expect(path).toMatch(/^imported\/pkg-1\/rest-phone\.[a-f0-9]{32}\.png$/);
    expect(installed).toEqual({
      assetId: 'user:imported/pkg-1/rest-phone',
      src: `asset://local/${path}`,
      installedPath: path,
      mime: 'image/png',
      size: bytes.byteLength,
      imageSize: { width: 192, height: 256 },
      sha256: imageSha256,
      source: 'imported',
      packageId: 'pkg-1',
    });

    expect(driver.assetWrites).toEqual([
      { path, bytes },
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
          src: `asset://local/${path}`,
          installedPath: path,
          mime: 'image/png',
          size: bytes.byteLength,
          imageSize: { width: 192, height: 256 },
          sha256: imageSha256,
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

    const [asset] = (await loadAppDataAssetStoreIndex(driver)).assets;
    await expect(persistAppDataAssetTransparentBounds(driver, {
      assetIdentity: createInstalledAssetGeometryIdentity(asset),
      imageSha256: asset.sha256!,
      alphaThreshold: 96,
      geometry: {
        imageSize: { width: 320, height: 240 },
        bounds: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 },
        visiblePixelRatio: 0.42,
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
            visiblePixelRatio: 0.42,
          },
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          source: 'upload',
        },
      ],
    });
  });

  it('persists concurrent geometry backfills for different legacy assets', async () => {
    const assets = ['idle', 'working'].map((name): InstalledUserAssetEntry => ({
      assetId: `user:upload/${name}`, src: `asset://local/uploads/${name}.webp`,
      mime: 'image/webp', size: 30, source: 'upload',
    }));
    const { driver } = createCasMemoryStore(assets);
    const bytes = createWebpBytes(320, 240);
    driver.readAssetBytes = async () => bytes;
    const imageSha256 = createHash('sha256').update(bytes).digest('hex');
    const geometry = {
      imageSize: { width: 320, height: 240 },
      bounds: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 },
    };
    const results = await Promise.all(assets.map((asset) =>
      persistAppDataAssetTransparentBounds(driver, {
        assetIdentity: createInstalledAssetGeometryIdentity(asset, 0),
        imageSha256, geometry, alphaThreshold: 96,
      })));

    expect(results).toEqual([true, true]);
    const index = await loadAppDataAssetStoreIndex(driver);
    expect(index.revision).toBe(2);
    for (const asset of index.assets) {
      expect(asset).toMatchObject({
        sha256: imageSha256, imageSize: geometry.imageSize,
        transparentBounds: { imageSha256, bounds: geometry.bounds },
      });
    }
  });

  it('rejects a late measurement after the same asset ID is replaced', async () => {
    const { driver } = createCasMemoryStore();
    const install = (width: number) => installUploadedAppDataAsset(driver, {
      assetId: 'user:upload/idle',
      bytes: createWebpBytes(width, 240),
      mime: 'image/webp',
    });
    const old = (await install(320))!;
    const replacement = (await install(640))!;

    await expect(persistAppDataAssetTransparentBounds(driver, {
      assetIdentity: createInstalledAssetGeometryIdentity(old),
      imageSha256: old.sha256!,
      alphaThreshold: 96,
      geometry: {
        imageSize: { width: 320, height: 240 },
        bounds: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 },
      },
    })).resolves.toBe(false);
    const index = await loadAppDataAssetStoreIndex(driver);
    expect(index.assets).toEqual([replacement]);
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

    expect(driver.assetWrites.map((write) => write.path)).toEqual([
      expect.stringMatching(/^imported\/pkg-1\/idle\.[a-f0-9]{32}\.webp$/),
    ]);
    expect(driver.assetDeletes).toEqual(driver.assetWrites.map((write) => write.path));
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

    const installed = await installImportedAppDataAsset(driver, {
      packageId: 'pkg-1',
      packageAssetId: 'idle',
      bytes,
      mime: 'image/webp',
    });
    const path = installed!.installedPath!;
    expect(path).toMatch(/^imported\/pkg-1\/idle\.[a-f0-9]{32}\.webp$/);
    expect(installed).toEqual({
      assetId: 'user:imported/pkg-1/idle',
      src: `asset://local//app-data/pet-images/${path}`,
      installedPath: path,
      mime: 'image/webp',
      size: bytes.byteLength,
      imageSize: { width: 1, height: 1 },
      sha256: createHash('sha256').update(bytes).digest('hex'),
      source: 'imported',
      packageId: 'pkg-1',
    });

    expect(driver.assetWrites).toEqual([]);
    expect(driver.stagingCalls).toEqual([
      'create',
      `write:stage-1:${path}:${bytes.byteLength}`,
      `commit:stage-1:${path}`,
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

    const path = driver.assetDeletes[0]!;
    expect(path).toMatch(/^imported\/pkg-1\/idle\.[a-f0-9]{32}\.webp$/);
    expect(driver.assetDeletes).toHaveLength(1);
    expect(driver.stagingCalls).toEqual([
      `commit:${path}`,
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
    }, [{
      id: 'suite-1',
      name: 'Recovery Pet',
      appearanceSources: {},
      appearanceRefs: { idle: { type: 'user', assetId: 'user:imported/pkg-recovery/idle' } },
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
    }]);

    expect(referenceCounts.byAssetId).toEqual({
      'user:upload/idle': 1,
      'user:upload/legacy-working': 1,
      'user:imported/pkg-1/expression': 1,
      'user:imported/pkg-1/candidate': 1,
      'user:imported/pkg-recovery/idle': 1,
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
    expect(JSON.parse(driver.indexWrites[driver.indexWrites.length - 1] ?? '')).toMatchObject({
      version: 1,
      assets: [{ assetId: 'user:upload/orphan' }],
    });
  });
});

describe('refreshInstalledAssetRegistry', () => {
  it('keeps the newer legacy asset identity when same-URL refreshes complete out of order', async () => {
    const asset = {
      assetId: 'user:upload/idle',
      src: 'asset://local/uploads/idle.webp',
      mime: 'image/webp' as const,
      size: 30,
      source: 'upload' as const,
    };
    const registry = buildInstalledUserAssetRegistry({ version: 1, revision: 1, assets: [asset] });
    let revision = 2;
    let finishOldRefresh!: (path: string) => void;
    const oldPath = new Promise<string>((resolve) => { finishOldRefresh = resolve; });
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const refreshDriver = {
      async readIndexJson() {
        return JSON.stringify({ version: 1, revision, assets: [asset] });
      },
      async resolveAssetFilePath(path: string) {
        if (revision === 2) {
          markStarted();
          return oldPath;
        }
        return path;
      },
      assetPathToSrc: (path: string) => `asset://local/${path}`,
    };

    const staleRefresh = refreshInstalledAssetRegistry(registry, refreshDriver);
    await started;
    revision = 3;
    await expect(refreshInstalledAssetRegistry(registry, refreshDriver)).resolves.toBe(1);
    finishOldRefresh('uploads/idle.webp');
    await expect(staleRefresh).resolves.toBe(0);
    expect(registry[asset.assetId].src).toBe(asset.src);
    expect(registry[asset.assetId].geometryMetadata?.assetIdentity?.revision).toBe(3);
  });

  it('refreshes an existing identity after another window installs a new file version', async () => {
    const path = `uploads/idle.${'a'.repeat(32)}.webp`;
    const registry = {
      'user:upload/idle': {
        type: 'user' as const, assetId: 'user:upload/idle',
        src: 'asset://local/uploads/idle.webp', hitTestSrc: 'asset://local/uploads/idle.webp',
      },
    };
    const resolvedPaths: string[] = [];
    const refreshed = await refreshInstalledAssetRegistry(registry, {
      async readIndexJson() {
        return JSON.stringify({ version: 1, assets: [{
          assetId: 'user:upload/idle', installedPath: path, src: `asset://local/${path}`,
          mime: 'image/webp', size: 30, source: 'upload',
        }] });
      },
      async resolveAssetFilePath(relativePath) { resolvedPaths.push(relativePath); return `/abs/${relativePath}`; },
      assetPathToSrc(absolutePath) { return `asset://resolved${absolutePath}`; },
    });
    expect(refreshed).toBe(1);
    expect(resolvedPaths).toEqual([path]);
    expect(registry['user:upload/idle'].src).toBe(`asset://resolved/abs/${path}`);
    expect(registry['user:upload/idle'].hitTestSrc).toBe(`asset://resolved/abs/${path}`);
  });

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
    const index = await loadAppDataAssetStoreIndex(driver);
    const registry = buildInstalledUserAssetRegistry({
      ...index,
      assets: index.assets.filter(({ assetId }) => assetId === 'user:upload/avatar-1'),
    }, { resolveAssetSrc: () => 'asset://cached/avatar-1.png' });

    const mergedCount = await refreshInstalledAssetRegistry(registry, driver);

    expect(mergedCount).toBe(1);
    expect(registry['user:upload/avatar-1']?.src).toBe('asset://cached/avatar-1.png');
    expect(registry['user:imported/pkg-1/idle']).toMatchObject({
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
    const driver = extend();
    const registry = buildInstalledUserAssetRegistry(await loadAppDataAssetStoreIndex(driver));

    await expect(refreshInstalledAssetRegistry(registry, driver)).resolves.toBe(0);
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
