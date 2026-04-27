import {
  DEFAULT_INSTALLED_ASSET_STORE_INDEX,
  type InstalledAssetMime,
  type InstalledAssetStoreIndex,
  type InstalledUserAssetEntry,
  isSupportedInstalledAssetMime,
  isUserAssetId,
  sanitizeInstalledAssetStoreIndex,
} from './pet-installed-asset-store';

export interface AppDataAssetStoreDriver {
  readIndexJson(): Promise<string | null>;
  writeIndexJson(json: string): Promise<void>;
  writeAssetFile(path: string, bytes: Uint8Array): Promise<string>;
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
