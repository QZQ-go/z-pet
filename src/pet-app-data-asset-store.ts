import {
  DEFAULT_INSTALLED_ASSET_STORE_INDEX,
  type InstalledAssetMime,
  type InstalledAssetStoreIndex,
  type InstalledUserAssetEntry,
  isSupportedInstalledAssetMime,
  isUserAssetId,
  resolveInstalledUserAssetPath,
  sanitizeInstalledAssetStoreIndex,
} from './pet-installed-asset-store';
import type { PetSuiteLibrary } from './pet-preferences';

export interface AppDataAssetStoreDriver {
  readIndexJson(): Promise<string | null>;
  writeIndexJson(json: string): Promise<void>;
  writeAssetFile(path: string, bytes: Uint8Array): Promise<string>;
  deleteAssetFile(path: string): Promise<void>;
  assetPathToSrc(path: string): string;
}

export interface InstallUploadedAppDataAssetRequest {
  assetId: string;
  bytes: Uint8Array;
  mime: InstalledAssetMime;
  originalName?: string;
  sha256?: string;
}

export interface InstallImportedAppDataAssetRequest {
  packageId: string;
  packageAssetId: string;
  bytes: Uint8Array;
  mime: InstalledAssetMime;
  originalName?: string;
  sha256?: string;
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

const USER_UPLOAD_PREFIX = 'user:upload/';
const SAFE_PATH_FRAGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

export async function loadAppDataAssetStoreIndex(
  driver: Pick<AppDataAssetStoreDriver, 'readIndexJson'>,
): Promise<InstalledAssetStoreIndex> {
  const json = await driver.readIndexJson();

  if (!json) {
    return DEFAULT_INSTALLED_ASSET_STORE_INDEX;
  }

  try {
    return sanitizeInstalledAssetStoreIndex(JSON.parse(json));
  } catch {
    return DEFAULT_INSTALLED_ASSET_STORE_INDEX;
  }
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

  const path = `uploads/${assetName}.${extensionForInstalledAssetMime(request.mime)}`;
  return writeAssetAndIndex(driver, path, request.bytes, {
    assetId: request.assetId,
    mime: request.mime,
    source: 'upload',
    originalName: request.originalName,
    sha256: request.sha256,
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

  const path = `imported/${request.packageId}/${request.packageAssetId}.${extensionForInstalledAssetMime(request.mime)}`;
  return writeAssetAndIndex(driver, path, request.bytes, {
    assetId,
    mime: request.mime,
    source: 'imported',
    packageId: request.packageId,
    originalName: request.originalName,
    sha256: request.sha256,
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

  await driver.deleteAssetFile(path);
  await driver.writeIndexJson(JSON.stringify({
    version: 1,
    assets: currentIndex.assets.filter((entry) => entry.assetId !== assetId),
  } satisfies InstalledAssetStoreIndex, null, 2));

  return asset;
}

export function collectAppDataAssetReferenceCounts(
  suiteLibrary: PetSuiteLibrary,
  installedIndex: InstalledAssetStoreIndex = DEFAULT_INSTALLED_ASSET_STORE_INDEX,
): AppDataAssetReferenceCounts {
  const sanitizedIndex = sanitizeInstalledAssetStoreIndex(installedIndex);
  const byAssetId = sanitizedIndex.assets.reduce<Record<string, number>>((counts, asset) => {
    counts[asset.assetId] = 0;
    return counts;
  }, {});
  const assetIdBySrc = createAssetIdBySrcMap(sanitizedIndex);

  for (const suite of suiteLibrary.suites) {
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
      incrementSrcReference(byAssetId, assetIdBySrc, group.imageSrc);
    }

    for (const group of suite.actionGroups ?? []) {
      incrementSrcReference(byAssetId, assetIdBySrc, group.imageSrc);
    }

    for (const item of suite.galleryItems) {
      if (item.assetId && isUserAssetId(item.assetId)) {
        incrementAssetReference(byAssetId, item.assetId);
      } else {
        incrementSrcReference(byAssetId, assetIdBySrc, item.src);
      }
    }
  }

  return { byAssetId };
}

export async function garbageCollectAppDataAssetStore(
  driver: AppDataAssetStoreDriver,
  suiteLibrary: PetSuiteLibrary,
): Promise<AppDataAssetGarbageCollectionResult> {
  const currentIndex = await loadAppDataAssetStoreIndex(driver);
  const referenceCounts = collectAppDataAssetReferenceCounts(suiteLibrary, currentIndex);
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
      await driver.deleteAssetFile(path);
      deletedAssets.push(asset);
    } catch (error) {
      failedAssets.push({
        asset,
        reason: error instanceof Error ? error.message : 'Asset deletion failed',
      });
    }
  }

  const deletedAssetIds = new Set(deletedAssets.map((asset) => asset.assetId));
  const retainedAssets = currentIndex.assets.filter((asset) => !deletedAssetIds.has(asset.assetId));

  if (deletedAssets.length > 0) {
    await driver.writeIndexJson(JSON.stringify({
      version: 1,
      assets: retainedAssets,
    } satisfies InstalledAssetStoreIndex, null, 2));
  }

  return {
    referenceCounts,
    deletedAssets,
    retainedAssets,
    failedAssets,
  };
}

function createInstalledAssetEntry({
  assetId,
  installedPath,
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

  return {
    assetId,
    src: driver.assetPathToSrc(installedPath),
    ...(normalizedOriginalName.length > 0 ? { originalName: normalizedOriginalName } : {}),
    mime,
    size: bytes.byteLength,
    ...(SHA256_PATTERN.test(normalizedSha256) ? { sha256: normalizedSha256 } : {}),
    source,
    ...(packageId ? { packageId } : {}),
  };
}

async function writeAssetAndIndex(
  driver: AppDataAssetStoreDriver,
  path: string,
  bytes: Uint8Array,
  entryInput: Omit<Parameters<typeof createInstalledAssetEntry>[0], 'installedPath' | 'bytes' | 'driver'>,
): Promise<InstalledUserAssetEntry> {
  const currentIndex = await loadAppDataAssetStoreIndex(driver);
  const installedPath = await driver.writeAssetFile(path, bytes);
  const entry = createInstalledAssetEntry({
    ...entryInput,
    installedPath,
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

  await driver.writeIndexJson(JSON.stringify(nextIndex, null, 2));

  return entry;
}

function isInstallableAssetPayload(bytes: Uint8Array, mime: InstalledAssetMime): boolean {
  return bytes.byteLength > 0 && isSupportedInstalledAssetMime(mime);
}

function extensionForInstalledAssetMime(mime: InstalledAssetMime): 'png' | 'webp' {
  return mime === 'image/png' ? 'png' : 'webp';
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
