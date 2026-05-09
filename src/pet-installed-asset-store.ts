import type { InstalledAssetRegistry } from './pet-asset-registry';

export type InstalledAssetStoreVersion = 1;
export type InstalledAssetMime = 'image/png' | 'image/webp';
export type InstalledAssetSource = 'upload' | 'imported';

export interface InstalledAssetImageSize {
  width: number;
  height: number;
}

export interface InstalledUserAssetEntry {
  assetId: string;
  src: string;
  hitTestSrc?: string;
  originalName?: string;
  mime: InstalledAssetMime;
  size: number;
  imageSize?: InstalledAssetImageSize;
  sha256?: string;
  source: InstalledAssetSource;
  packageId?: string;
}

export interface InstalledAssetStoreIndex {
  version: InstalledAssetStoreVersion;
  assets: InstalledUserAssetEntry[];
}

export interface InstalledUserAssetRegistryOptions {
  resolveAssetSrc?: (asset: InstalledUserAssetEntry) => string | null | undefined;
}

export const DEFAULT_INSTALLED_ASSET_STORE_INDEX: InstalledAssetStoreIndex = {
  version: 1,
  assets: [],
};

const USER_UPLOAD_ASSET_ID_PATTERN = /^user:upload\/[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const USER_IMPORTED_ASSET_ID_PATTERN = /^user:imported\/[A-Za-z0-9][A-Za-z0-9._~-]*\/[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const MAX_INSTALLED_ASSET_IMAGE_DIMENSION = 4096;

export function isSupportedInstalledAssetMime(value: unknown): value is InstalledAssetMime {
  return value === 'image/png' || value === 'image/webp';
}

export function isUserAssetId(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  const normalizedValue = value.trim();

  if (normalizedValue.length === 0 || normalizedValue.length > 256) {
    return false;
  }

  if (normalizedValue.includes('://') || normalizedValue.includes('..')) {
    return false;
  }

  if (Array.from(normalizedValue).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 32 || codePoint === 127;
  })) {
    return false;
  }

  return USER_UPLOAD_ASSET_ID_PATTERN.test(normalizedValue) || USER_IMPORTED_ASSET_ID_PATTERN.test(normalizedValue);
}

interface InstalledAssetStoreIndexCandidate {
  version?: unknown;
  assets?: unknown;
}

type InstalledUserAssetEntryCandidate = Partial<Record<keyof InstalledUserAssetEntry, unknown>>;

export function sanitizeInstalledAssetStoreIndex(value: unknown): InstalledAssetStoreIndex {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_INSTALLED_ASSET_STORE_INDEX;
  }

  const candidate = value as InstalledAssetStoreIndexCandidate;

  if (candidate.version !== 1 || !Array.isArray(candidate.assets)) {
    return DEFAULT_INSTALLED_ASSET_STORE_INDEX;
  }

  return {
    version: 1,
    assets: candidate.assets.flatMap((asset) => {
      const sanitizedAsset = sanitizeInstalledUserAssetEntry(asset);
      return sanitizedAsset ? [sanitizedAsset] : [];
    }),
  };
}

function sanitizeInstalledUserAssetEntry(value: unknown): InstalledUserAssetEntry | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as InstalledUserAssetEntryCandidate;
  const assetId = typeof candidate.assetId === 'string' ? candidate.assetId.trim() : '';
  const src = typeof candidate.src === 'string' ? candidate.src.trim() : '';
  const hitTestSrc = typeof candidate.hitTestSrc === 'string' ? candidate.hitTestSrc.trim() : '';
  const originalName = typeof candidate.originalName === 'string' ? candidate.originalName.trim() : '';
  const packageId = typeof candidate.packageId === 'string' ? candidate.packageId.trim() : '';

  if (!isUserAssetId(assetId) || src.length === 0 || !isSafeInstalledAssetSrc(src)) {
    return undefined;
  }

  if (!isSupportedInstalledAssetMime(candidate.mime)) {
    return undefined;
  }

  if (candidate.source !== 'upload' && candidate.source !== 'imported') {
    return undefined;
  }

  if (typeof candidate.size !== 'number' || !Number.isFinite(candidate.size) || candidate.size <= 0) {
    return undefined;
  }

  return {
    assetId,
    src,
    ...(hitTestSrc.length > 0 && isSafeInstalledAssetSrc(hitTestSrc) ? { hitTestSrc } : {}),
    ...(originalName.length > 0 ? { originalName } : {}),
    mime: candidate.mime,
    size: Math.round(candidate.size),
    ...(sanitizeInstalledAssetImageSize(candidate.imageSize) ?? {}),
    ...(typeof candidate.sha256 === 'string' && candidate.sha256.trim().length > 0 ? { sha256: candidate.sha256.trim() } : {}),
    source: candidate.source,
    ...(packageId.length > 0 ? { packageId } : {}),
  };
}

function sanitizeInstalledAssetImageSize(value: unknown): { imageSize: InstalledAssetImageSize } | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as Partial<InstalledAssetImageSize>;
  if (
    typeof candidate.width !== 'number'
    || typeof candidate.height !== 'number'
    || !Number.isFinite(candidate.width)
    || !Number.isFinite(candidate.height)
  ) {
    return undefined;
  }

  const width = Math.round(candidate.width);
  const height = Math.round(candidate.height);
  if (
    width <= 0
    || height <= 0
    || width > MAX_INSTALLED_ASSET_IMAGE_DIMENSION
    || height > MAX_INSTALLED_ASSET_IMAGE_DIMENSION
  ) {
    return undefined;
  }

  return { imageSize: { width, height } };
}

function isSafeInstalledAssetSrc(src: string): boolean {
  if (src.length === 0 || src.length > 2048) {
    return false;
  }

  if (src.includes('\0')) {
    return false;
  }

  return !src.startsWith('file://');
}

export function buildInstalledUserAssetRegistry(
  index: InstalledAssetStoreIndex,
  options: InstalledUserAssetRegistryOptions = {},
): InstalledAssetRegistry {
  return sanitizeInstalledAssetStoreIndex(index).assets.reduce<InstalledAssetRegistry>((registry, asset) => {
    const runtimeSrc = options.resolveAssetSrc?.(asset) ?? asset.src;
    registry[asset.assetId] = {
      type: 'user',
      assetId: asset.assetId,
      src: runtimeSrc,
      hitTestSrc: asset.hitTestSrc ? (options.resolveAssetSrc?.(asset) ?? asset.hitTestSrc) : runtimeSrc,
    };

    return registry;
  }, {});
}

export function resolveInstalledUserAssetPath(asset: InstalledUserAssetEntry): string | null {
  const extension = extensionForInstalledAssetMime(asset.mime);

  if (asset.assetId.startsWith('user:upload/')) {
    const assetName = asset.assetId.slice('user:upload/'.length);
    return isSafePathFragment(assetName) ? `uploads/${assetName}.${extension}` : null;
  }

  if (asset.assetId.startsWith('user:imported/')) {
    const importedPath = asset.assetId.slice('user:imported/'.length);
    const [packageId, packageAssetId, extraPart] = importedPath.split('/');
    if (
      extraPart !== undefined
      || !packageId
      || !packageAssetId
      || !isSafePathFragment(packageId)
      || !isSafePathFragment(packageAssetId)
    ) {
      return null;
    }

    return `imported/${packageId}/${packageAssetId}.${extension}`;
  }

  return null;
}

function extensionForInstalledAssetMime(mime: InstalledAssetMime): 'png' | 'webp' {
  return mime === 'image/png' ? 'png' : 'webp';
}

function isSafePathFragment(value: string): boolean {
  return value.length > 0 && value.length <= 128 && /^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(value);
}
