import {
  DEFAULT_INSTALLED_ASSET_STORE_INDEX,
  type InstalledAssetTransparentBounds,
  type InstalledAssetMime,
  type InstalledAssetStoreIndex,
  type InstalledUserAssetEntry,
  buildInstalledUserAssetRegistry,
  isSupportedInstalledAssetMime,
  isUserAssetId,
  projectInstalledAssetGeometryMetadata,
  resolveInstalledUserAssetPath,
  sanitizeInstalledAssetStoreIndex,
} from './pet-installed-asset-store';
import type { InstalledAssetRegistry } from './pet-asset-registry';
import {
  PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
  type PetAssetGeometryIdentity,
} from './pet-asset-geometry';
import type { PetVisualGeometry } from './pet-geometry';
import { sha256Hex } from './pet-sha256';
import type { PetSuite } from '../suite/pet-suite-model';

export interface AppDataAssetStoreDriver {
  readIndexJson(): Promise<string | null>;
  writeIndexJson(json: string, expectedRevision?: number): Promise<void>;
  writeAssetFile(path: string, bytes: Uint8Array): Promise<string>;
  readAssetBytes?(asset: InstalledUserAssetEntry): Promise<Uint8Array | null>;
  createAssetStagingDirectory?(): Promise<string>;
  writeStagedAssetFile?(stagingId: string, path: string, bytes: Uint8Array): Promise<void>;
  commitStagedAssetFile?(stagingId: string, path: string): Promise<string>;
  deleteAssetStagingDirectory?(stagingId: string): Promise<void>;
  deleteAssetFile(path: string): Promise<void>;
  assetPathToSrc(path: string): string;
}

interface StagedAppDataAssetStoreDriver extends AppDataAssetStoreDriver {
  createAssetStagingDirectory(): Promise<string>;
  writeStagedAssetFile(stagingId: string, path: string, bytes: Uint8Array): Promise<void>;
  commitStagedAssetFile(stagingId: string, path: string): Promise<string>;
  deleteAssetStagingDirectory(stagingId: string): Promise<void>;
}

export interface InstallUploadedAppDataAssetRequest {
  assetId: string;
  bytes: Uint8Array;
  mime: InstalledAssetMime;
  originalName?: string;
}

export interface InstallImportedAppDataAssetRequest {
  packageId: string;
  packageAssetId: string;
  bytes: Uint8Array;
  mime: InstalledAssetMime;
  originalName?: string;
}

export interface AppDataAssetReferenceCounts {
  byAssetId: Record<string, number>;
}

export interface AppDataAssetDeletionFailure {
  asset: InstalledUserAssetEntry;
  reason: string;
}

export interface AppDataAssetGarbageCollectionResult {
  referenceCounts: AppDataAssetReferenceCounts;
  deletedAssets: InstalledUserAssetEntry[];
  retainedAssets: InstalledUserAssetEntry[];
  failedAssets: AppDataAssetDeletionFailure[];
}

export interface PersistAppDataAssetTransparentBoundsRequest {
  assetIdentity: PetAssetGeometryIdentity;
  imageSha256: string;
  alphaThreshold: number;
  geometry: PetVisualGeometry;
}

const USER_UPLOAD_PREFIX = 'user:upload/';
const SAFE_PATH_FRAGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const MAX_INSTALLABLE_IMAGE_DIMENSION = 4096;

export async function loadAppDataAssetStoreIndex(
  driver: Pick<AppDataAssetStoreDriver, 'readIndexJson'>,
): Promise<InstalledAssetStoreIndex> {
  const json = await driver.readIndexJson();

  if (!json) {
    return DEFAULT_INSTALLED_ASSET_STORE_INDEX;
  }

  try {
    const parsed: unknown = JSON.parse(json);
    if (
      typeof parsed !== 'object'
      || parsed === null
      || (parsed as { version?: unknown }).version !== 1
      || !Array.isArray((parsed as { assets?: unknown }).assets)
    ) {
      throw new Error('asset-index-unsupported-schema');
    }
    return sanitizeInstalledAssetStoreIndex(parsed);
  } catch (error) {
    if (error instanceof Error && error.message === 'asset-index-unsupported-schema') {
      throw error;
    }
    throw new Error('asset-index-corrupt');
  }
}

export interface InstalledAssetRegistryRefreshDriver {
  readIndexJson(): Promise<string | null>;
  resolveAssetFilePath(path: string): Promise<string>;
  assetPathToSrc(path: string): string;
}

const latestRegistryRefreshRevision = new WeakMap<InstalledAssetRegistry, number>();

/**
 * Narrow an app data asset store driver to the registry refresh shape.
 * Only the Tauri driver can resolve absolute file paths; plain in-memory
 * drivers (tests, browser sandbox) return undefined and refresh is skipped.
 */
export function resolveInstalledAssetRegistryRefreshDriver(
  driver: AppDataAssetStoreDriver | null | undefined,
): InstalledAssetRegistryRefreshDriver | undefined {
  const candidate = driver as
    | (AppDataAssetStoreDriver & { resolveAssetFilePath?: unknown })
    | null
    | undefined;
  if (!candidate || typeof candidate.resolveAssetFilePath !== 'function') {
    return undefined;
  }

  return candidate as InstalledAssetRegistryRefreshDriver;
}

/**
 * Refresh missing or replaced disk assets in the window's registry after
 * suite imports, avatar crops, or another window's installation.
 *
 * The registry object is mutated in place so every closure already holding
 * the reference resolves the new asset refs without a re-mount. A new install
 * version replaces the same ID's cached source. Index read failures and
 * individual stale entries are skipped; the caller re-renders afterwards.
 */
export async function refreshInstalledAssetRegistry(
  registry: InstalledAssetRegistry,
  driver: InstalledAssetRegistryRefreshDriver,
): Promise<number> {
  let index: InstalledAssetStoreIndex;
  try {
    index = await loadAppDataAssetStoreIndex(driver);
  } catch {
    return 0;
  }
  const revision = index.revision;
  if (revision !== undefined) {
    if ((latestRegistryRefreshRevision.get(registry) ?? 0) > revision) {
      return 0;
    }
    latestRegistryRefreshRevision.set(registry, revision);
  }
  const changedAssets = index.assets.filter((asset) =>
    JSON.stringify(registry[asset.assetId]?.geometryMetadata)
    !== JSON.stringify(projectInstalledAssetGeometryMetadata(asset, index.revision)));
  if (changedAssets.length === 0) {
    return 0;
  }

  const runtimeSrcByAssetId = new Map<string, string>();
  await Promise.all(
    changedAssets.map(async (asset) => {
      const path = resolveInstalledUserAssetPath(asset);
      if (!path) {
        return;
      }

      try {
        const absolutePath = await driver.resolveAssetFilePath(path);
        runtimeSrcByAssetId.set(asset.assetId, driver.assetPathToSrc(absolutePath));
      } catch {
        // Stale index entry: leave unresolved so consumers keep the empty state.
      }
    }),
  );

  const mergedEntries = buildInstalledUserAssetRegistry(
    { ...index, assets: changedAssets },
    { resolveAssetSrc: (asset) => runtimeSrcByAssetId.get(asset.assetId) },
  );
  if (revision !== undefined && latestRegistryRefreshRevision.get(registry) !== revision) {
    return 0;
  }
  Object.assign(registry, mergedEntries);
  return changedAssets.length;
}

export async function installUploadedAppDataAsset(
  driver: AppDataAssetStoreDriver,
  request: InstallUploadedAppDataAssetRequest,
): Promise<InstalledUserAssetEntry | null> {
  if (!isUserAssetId(request.assetId) || !request.assetId.startsWith(USER_UPLOAD_PREFIX)) {
    return null;
  }

  const assetName = request.assetId.slice(USER_UPLOAD_PREFIX.length);
  if (!isSafePathFragment(assetName) || !isInstallableAssetPayload(request.bytes, request.mime)) {
    return null;
  }

  const path = createImmutableAssetPath(`uploads/${assetName}`, request.mime);
  return writeAssetAndIndex(driver, path, request.bytes, {
    assetId: request.assetId,
    mime: request.mime,
    source: 'upload',
    originalName: request.originalName,
  });
}

export async function installImportedAppDataAsset(
  driver: AppDataAssetStoreDriver,
  request: InstallImportedAppDataAssetRequest,
): Promise<InstalledUserAssetEntry | null> {
  if (
    !isSafePathFragment(request.packageId) ||
    !isSafePathFragment(request.packageAssetId) ||
    !isInstallableAssetPayload(request.bytes, request.mime)
  ) {
    return null;
  }

  const assetId = `user:imported/${request.packageId}/${request.packageAssetId}`;
  if (!isUserAssetId(assetId)) {
    return null;
  }

  const path = createImmutableAssetPath(`imported/${request.packageId}/${request.packageAssetId}`, request.mime);
  return writeAssetAndIndex(driver, path, request.bytes, {
    assetId,
    mime: request.mime,
    source: 'imported',
    packageId: request.packageId,
    originalName: request.originalName,
  });
}

export async function deleteAppDataAsset(
  driver: AppDataAssetStoreDriver,
  assetId: string,
): Promise<InstalledUserAssetEntry | null> {
  if (!isUserAssetId(assetId)) {
    return null;
  }

  const currentIndex = await loadAppDataAssetStoreIndex(driver);
  const asset = currentIndex.assets.find((entry) => entry.assetId === assetId);
  if (!asset) {
    return null;
  }

  const path = resolveInstalledUserAssetPath(asset);
  if (!path) {
    return null;
  }

  await driver.writeIndexJson(JSON.stringify({
    version: 1,
    assets: currentIndex.assets.filter((entry) => entry.assetId !== assetId),
  } satisfies InstalledAssetStoreIndex, null, 2), currentIndex.revision ?? 0);
  try {
    await driver.deleteAssetFile(path);
  } catch (error) {
    await restoreIndexedAsset(driver, asset);
    throw error;
  }

  return asset;
}

export async function persistAppDataAssetTransparentBounds(
  driver: Pick<AppDataAssetStoreDriver, 'readIndexJson' | 'writeIndexJson' | 'readAssetBytes'>,
  request: PersistAppDataAssetTransparentBoundsRequest,
): Promise<boolean> {
  try {
    const { assetIdentity, imageSha256, geometry, alphaThreshold } = request;
    const transparentBounds = createInstalledAssetTransparentBounds({
      imageSha256,
      alphaThreshold,
      bounds: geometry.bounds,
      visiblePixelRatio: geometry.visiblePixelRatio,
    });

    const { width, height } = geometry.imageSize;
    if (!transparentBounds
      || !Number.isInteger(width) || width <= 0 || width > MAX_INSTALLABLE_IMAGE_DIMENSION
      || !Number.isInteger(height) || height <= 0 || height > MAX_INSTALLABLE_IMAGE_DIMENSION) {
      return false;
    }

    // Visible previews can backfill multiple assets against the same index revision.
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const currentIndex = await loadAppDataAssetStoreIndex(driver);
      const asset = findCurrentInstalledAsset(currentIndex, assetIdentity);
      if (!asset || !SHA256_PATTERN.test(imageSha256) || (asset.sha256 && asset.sha256 !== imageSha256)) {
        return false;
      }
      if (!asset.installedPath && currentIndex.revision !== assetIdentity.revision) {
        const bytes = await driver.readAssetBytes?.(asset);
        if (!bytes || await sha256Hex(bytes) !== imageSha256) {
          return false;
        }
      }

      const nextIndex: InstalledAssetStoreIndex = {
        version: 1,
        assets: currentIndex.assets.map((entry) =>
          entry === asset
            ? { ...entry, sha256: imageSha256, imageSize: geometry.imageSize, transparentBounds }
            : entry,
        ),
      };

      try {
        await driver.writeIndexJson(JSON.stringify(nextIndex, null, 2), currentIndex.revision ?? 0);
        return true;
      } catch (error) {
        // Only revision conflicts can be fixed by merging into a newer index.
        if (!String(error).includes('revision conflict')) return false;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function findCurrentInstalledAsset(
  index: InstalledAssetStoreIndex,
  expected: PetAssetGeometryIdentity,
): InstalledUserAssetEntry | undefined {
  const asset = index.assets.find((entry) => entry.assetId === expected.assetId);
  return asset?.src === expected.indexedSrc
    && asset.installedPath === expected.installedPath
    && (expected.sha256 === undefined || asset.sha256 === expected.sha256)
    ? asset
    : undefined;
}

function createInstalledAssetTransparentBounds({
  imageSha256,
  alphaThreshold,
  bounds,
  visiblePixelRatio,
}: {
  imageSha256: string;
  alphaThreshold: number;
  bounds: PetVisualGeometry['bounds'];
  visiblePixelRatio?: number;
}): InstalledAssetTransparentBounds | null {
  if (
    !Number.isFinite(alphaThreshold)
    || alphaThreshold < 0
    || alphaThreshold > 255
    || !Number.isFinite(bounds.left)
    || !Number.isFinite(bounds.top)
    || !Number.isFinite(bounds.right)
    || !Number.isFinite(bounds.bottom)
    || bounds.left < 0
    || bounds.top < 0
    || bounds.right > 1
    || bounds.bottom > 1
    || bounds.right <= bounds.left
    || bounds.bottom <= bounds.top
    || (visiblePixelRatio !== undefined
      && (!Number.isFinite(visiblePixelRatio) || visiblePixelRatio < 0 || visiblePixelRatio > 1))
  ) {
    return null;
  }

  return {
    imageSha256,
    alphaThreshold: Math.round(alphaThreshold),
    algorithmVersion: PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
    bounds: {
      left: bounds.left,
      top: bounds.top,
      right: bounds.right,
      bottom: bounds.bottom,
    },
    ...(visiblePixelRatio !== undefined ? { visiblePixelRatio } : {}),
  };
}

export function collectAppDataAssetReferenceCounts(
  suiteLibrary: { suites: readonly PetSuite[] },
  installedIndex: InstalledAssetStoreIndex = DEFAULT_INSTALLED_ASSET_STORE_INDEX,
  recoverySuites: readonly PetSuite[] = [],
): AppDataAssetReferenceCounts {
  const sanitizedIndex = sanitizeInstalledAssetStoreIndex(installedIndex);
  const byAssetId = sanitizedIndex.assets.reduce<Record<string, number>>((counts, asset) => {
    counts[asset.assetId] = 0;
    return counts;
  }, {});
  const assetIdBySrc = createAssetIdBySrcMap(sanitizedIndex);

  for (const suite of [...suiteLibrary.suites, ...recoverySuites]) {
    for (const clip of Object.values(suite.clips ?? {})) {
      for (const ref of clip.pages) {
        if (ref.type === 'user') incrementAssetReference(byAssetId, ref.assetId);
      }
    }
    for (const ref of [suite.avatar?.assetRef, suite.avatar?.source?.assetRef]) {
      if (ref?.type === 'user') {
        incrementAssetReference(byAssetId, ref.assetId);
      }
    }

    for (const ref of Object.values(suite.appearanceRefs)) {
      if (ref?.type === 'user') {
        incrementAssetReference(byAssetId, ref.assetId);
      }
    }

    for (const [slot, src] of Object.entries(suite.appearanceSources)) {
      if (suite.appearanceRefs[slot as keyof typeof suite.appearanceRefs]) {
        continue;
      }

      incrementSrcReference(byAssetId, assetIdBySrc, src);
    }

    for (const group of suite.createdActionGroups) {
      if (group.assetRef?.type === 'user') {
        incrementAssetReference(byAssetId, group.assetRef.assetId);
      }
      incrementSrcReference(byAssetId, assetIdBySrc, group.imageSrc);
    }

    for (const group of suite.actionGroups ?? []) {
      if (group.assetRef?.type === 'user') {
        incrementAssetReference(byAssetId, group.assetRef.assetId);
      }
      incrementSrcReference(byAssetId, assetIdBySrc, group.imageSrc);
    }

    for (const group of suite.actionGroupsV2?.groups ?? []) {
      for (const material of group.visual.materialPool.materials) {
        if (material.assetRef.type === 'user') {
          incrementAssetReference(byAssetId, material.assetRef.assetId);
        }
      }
    }

    for (const pool of suite.actionGroupMaterialPools ?? []) {
      if (pool.coverAssetRef?.type === 'user') {
        incrementAssetReference(byAssetId, pool.coverAssetRef.assetId);
      }
      for (const material of pool.materialRefs) {
        if (material.assetRef.type === 'user') {
          incrementAssetReference(byAssetId, material.assetRef.assetId);
        }
      }
    }

    for (const item of suite.galleryItems) {
      const itemRef = item.assetRef;
      const itemAssetId = itemRef?.type === 'user'
        ? itemRef.assetId
        : itemRef?.type === 'system'
          ? undefined
          : item.assetId?.startsWith('system:')
            ? undefined
            : item.assetId;
      if (itemAssetId && isUserAssetId(itemAssetId)) {
        incrementAssetReference(byAssetId, itemAssetId);
      } else {
        incrementSrcReference(byAssetId, assetIdBySrc, item.src);
      }
    }
  }

  return { byAssetId };
}

export async function garbageCollectAppDataAssetStore(
  driver: AppDataAssetStoreDriver,
  suiteLibrary: { suites: readonly PetSuite[] },
  recoverySuites: readonly PetSuite[] = [],
): Promise<AppDataAssetGarbageCollectionResult> {
  const currentIndex = await loadAppDataAssetStoreIndex(driver);
  const referenceCounts = collectAppDataAssetReferenceCounts(suiteLibrary, currentIndex, recoverySuites);
  const deletedAssets: InstalledUserAssetEntry[] = [];
  const failedAssets: AppDataAssetDeletionFailure[] = [];

  for (const asset of currentIndex.assets) {
    if ((referenceCounts.byAssetId[asset.assetId] ?? 0) > 0) {
      continue;
    }

    const path = resolveInstalledUserAssetPath(asset);
    if (!path) {
      failedAssets.push({ asset, reason: 'Asset path could not be resolved' });
      continue;
    }

    try {
      const deleted = await deleteAppDataAsset(driver, asset.assetId);
      if (deleted) {
        deletedAssets.push(deleted);
      }
    } catch (error) {
      failedAssets.push({
        asset,
        reason: error instanceof Error ? error.message : 'Asset deletion failed',
      });
    }
  }

  const deletedAssetIds = new Set(deletedAssets.map((asset) => asset.assetId));
  const retainedAssets = currentIndex.assets.filter((asset) => !deletedAssetIds.has(asset.assetId));

  return {
    referenceCounts,
    deletedAssets,
    retainedAssets,
    failedAssets,
  };
}

async function restoreIndexedAsset(
  driver: Pick<AppDataAssetStoreDriver, 'readIndexJson' | 'writeIndexJson'>,
  asset: InstalledUserAssetEntry,
): Promise<void> {
  const latest = await loadAppDataAssetStoreIndex(driver);
  if (latest.assets.some((entry) => entry.assetId === asset.assetId)) {
    return;
  }
  await driver.writeIndexJson(JSON.stringify({
    version: 1,
    assets: [...latest.assets, asset],
  } satisfies InstalledAssetStoreIndex, null, 2), latest.revision ?? 0);
}

function createInstalledAssetEntry({
  assetId,
  installedPath,
  relativePath,
  mime,
  bytes,
  source,
  packageId,
  originalName,
  sha256,
  driver,
}: {
  assetId: string;
  installedPath: string;
  relativePath: string;
  mime: InstalledAssetMime;
  bytes: Uint8Array;
  source: InstalledUserAssetEntry['source'];
  packageId?: string;
  originalName?: string;
  sha256?: string;
  driver: Pick<AppDataAssetStoreDriver, 'assetPathToSrc'>;
}): InstalledUserAssetEntry {
  const normalizedOriginalName = typeof originalName === 'string' ? originalName.trim() : '';
  const normalizedSha256 = typeof sha256 === 'string' ? sha256.trim().toLowerCase() : '';
  const imageSize = readInstallableImageDimensions(bytes, mime);

  return {
    assetId,
    src: driver.assetPathToSrc(installedPath),
    installedPath: relativePath,
    ...(normalizedOriginalName.length > 0 ? { originalName: normalizedOriginalName } : {}),
    mime,
    size: bytes.byteLength,
    ...(imageSize ? { imageSize } : {}),
    ...(SHA256_PATTERN.test(normalizedSha256) ? { sha256: normalizedSha256 } : {}),
    source,
    ...(packageId ? { packageId } : {}),
  };
}

async function writeAssetAndIndex(
  driver: AppDataAssetStoreDriver,
  path: string,
  bytes: Uint8Array,
  entryInput: Omit<Parameters<typeof createInstalledAssetEntry>[0], 'installedPath' | 'relativePath' | 'bytes' | 'driver' | 'sha256'>,
): Promise<InstalledUserAssetEntry> {
  const sha256 = await sha256Hex(bytes);
  const currentIndex = await loadAppDataAssetStoreIndex(driver);
  let didWriteAsset = false;
  let stagingDriver: StagedAppDataAssetStoreDriver | null = null;
  let stagingId: string | null = null;

  try {
    let installedPath: string;
    if (supportsStagedAssetWrites(driver)) {
      stagingDriver = driver;
      stagingId = await driver.createAssetStagingDirectory();
      installedPath = await writeStagedAsset(driver, stagingId, path, bytes);
    } else {
      installedPath = await driver.writeAssetFile(path, bytes);
    }
    didWriteAsset = true;
    const entry = createInstalledAssetEntry({
      ...entryInput,
      installedPath,
      relativePath: path,
      sha256: sha256 ?? undefined,
      bytes,
      driver,
    });
    const nextIndex: InstalledAssetStoreIndex = {
      version: 1,
      assets: [
        ...currentIndex.assets.filter((asset) => asset.assetId !== entry.assetId),
        entry,
      ],
    };

    await driver.writeIndexJson(JSON.stringify(nextIndex, null, 2), currentIndex.revision ?? 0);

    const previous = currentIndex.assets.find((asset) => asset.assetId === entry.assetId);
    const previousPath = previous && resolveInstalledUserAssetPath(previous);
    if (previousPath && previousPath !== path) {
      try {
        await driver.deleteAssetFile(previousPath);
      } catch {
        // The replacement is committed; an obsolete file may be cleaned later.
      }
    }

    return entry;
  } catch (error) {
    if (didWriteAsset) {
      try {
        const latest = await loadAppDataAssetStoreIndex(driver);
        // Preserve a file if the index commit succeeded despite a later IO
        // error. A different version of the same identity is independent.
        if (!latest.assets.some((asset) => resolveInstalledUserAssetPath(asset) === path)) {
          await driver.deleteAssetFile(path);
        }
      } catch {
        // Best effort rollback; preserve the original install failure.
      }
    }

    throw error;
  } finally {
    if (stagingDriver && stagingId) {
      try {
        await stagingDriver.deleteAssetStagingDirectory(stagingId);
      } catch {
        // Best effort staging cleanup; preserve the primary install result.
      }
    }
  }
}

async function writeStagedAsset(
  driver: StagedAppDataAssetStoreDriver,
  stagingId: string,
  path: string,
  bytes: Uint8Array,
): Promise<string> {
  await driver.writeStagedAssetFile(stagingId, path, bytes);
  return driver.commitStagedAssetFile(stagingId, path);
}

function supportsStagedAssetWrites(driver: AppDataAssetStoreDriver): driver is StagedAppDataAssetStoreDriver {
  return typeof driver.createAssetStagingDirectory === 'function'
    && typeof driver.writeStagedAssetFile === 'function'
    && typeof driver.commitStagedAssetFile === 'function'
    && typeof driver.deleteAssetStagingDirectory === 'function';
}

function isInstallableAssetPayload(bytes: Uint8Array, mime: InstalledAssetMime): boolean {
  if (bytes.byteLength === 0 || !isSupportedInstalledAssetMime(mime)) {
    return false;
  }

  const dimensions = readInstallableImageDimensions(bytes, mime);
  return dimensions !== null
    && dimensions.width > 0
    && dimensions.height > 0
    && dimensions.width <= MAX_INSTALLABLE_IMAGE_DIMENSION
    && dimensions.height <= MAX_INSTALLABLE_IMAGE_DIMENSION;
}

function extensionForInstalledAssetMime(mime: InstalledAssetMime): 'png' | 'webp' {
  return mime === 'image/png' ? 'png' : 'webp';
}

function createImmutableAssetPath(prefix: string, mime: InstalledAssetMime): string {
  const transactionId = globalThis.crypto.randomUUID().replace(/-/g, '');
  return `${prefix}.${transactionId}.${extensionForInstalledAssetMime(mime)}`;
}

function readInstallableImageDimensions(
  bytes: Uint8Array,
  mime: InstalledAssetMime,
): { width: number; height: number } | null {
  return mime === 'image/png'
    ? readPngDimensions(bytes)
    : readWebpDimensions(bytes);
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.byteLength < 24
    || bytes[0] !== 0x89
    || bytes[1] !== 0x50
    || bytes[2] !== 0x4e
    || bytes[3] !== 0x47
    || bytes[4] !== 0x0d
    || bytes[5] !== 0x0a
    || bytes[6] !== 0x1a
    || bytes[7] !== 0x0a
    || readUint32BE(bytes, 8) !== 13
    || bytes[12] !== 0x49
    || bytes[13] !== 0x48
    || bytes[14] !== 0x44
    || bytes[15] !== 0x52
  ) {
    return null;
  }

  return {
    width: readUint32BE(bytes, 16),
    height: readUint32BE(bytes, 20),
  };
}

function readWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.byteLength < 16
    || bytes[0] !== 0x52
    || bytes[1] !== 0x49
    || bytes[2] !== 0x46
    || bytes[3] !== 0x46
    || bytes[8] !== 0x57
    || bytes[9] !== 0x45
    || bytes[10] !== 0x42
    || bytes[11] !== 0x50
  ) {
    return null;
  }

  const chunkType = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (chunkType === 'VP8X') {
    if (bytes.byteLength < 30) {
      return null;
    }

    return {
      width: readUint24LE(bytes, 24) + 1,
      height: readUint24LE(bytes, 27) + 1,
    };
  }

  if (
    chunkType === 'VP8 '
    && bytes.byteLength >= 30
    && bytes[23] === 0x9d
    && bytes[24] === 0x01
    && bytes[25] === 0x2a
  ) {
    return {
      width: readUint16LE(bytes, 26) & 0x3fff,
      height: readUint16LE(bytes, 28) & 0x3fff,
    };
  }

  if (chunkType === 'VP8L' && bytes.byteLength >= 25 && bytes[20] === 0x2f) {
    return {
      width: (((bytes[22] & 0x3f) << 8) | bytes[21]) + 1,
      height: (((bytes[24] & 0x0f) << 10) | (bytes[23] << 2) | ((bytes[22] & 0xc0) >> 6)) + 1,
    };
  }

  return null;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] * 0x1000000
    + ((bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3])
  ) >>> 0;
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function isSafePathFragment(value: string): boolean {
  return value.length > 0 && value.length <= 128 && SAFE_PATH_FRAGMENT_PATTERN.test(value);
}

function createAssetIdBySrcMap(index: InstalledAssetStoreIndex): Map<string, string> {
  const assetIdBySrc = new Map<string, string>();

  for (const asset of index.assets) {
    assetIdBySrc.set(asset.src, asset.assetId);
    if (asset.hitTestSrc) {
      assetIdBySrc.set(asset.hitTestSrc, asset.assetId);
    }
  }

  return assetIdBySrc;
}

function incrementAssetReference(counts: Record<string, number>, assetId: string): void {
  if (!isUserAssetId(assetId)) {
    return;
  }

  counts[assetId] = (counts[assetId] ?? 0) + 1;
}

function incrementSrcReference(
  counts: Record<string, number>,
  assetIdBySrc: Map<string, string>,
  src: string | undefined,
): void {
  if (!src) {
    return;
  }

  const assetId = assetIdBySrc.get(src);
  if (assetId) {
    incrementAssetReference(counts, assetId);
  }
}
