import type { InstalledAssetRegistry } from './pet-asset-registry';
import type { PetAssetGeometryIdentity, PetAssetGeometryMetadata } from './pet-asset-geometry';

export type InstalledAssetStoreVersion = 1;
export type InstalledAssetMime = 'image/png' | 'image/webp';
export type InstalledAssetSource = 'upload' | 'imported';

export interface InstalledAssetImageSize {
  width: number;
  height: number;
}

export interface InstalledAssetTransparentBounds {
  imageSha256: string;
  alphaThreshold: number;
  algorithmVersion: number;
  bounds: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  };
  visiblePixelRatio?: number;
}

export interface InstalledUserAssetEntry {
  assetId: string;
  src: string;
  /** Immutable per-install file; absent on legacy version-1 entries. */
  installedPath?: string;
  hitTestSrc?: string;
  originalName?: string;
  mime: InstalledAssetMime;
  size: number;
  imageSize?: InstalledAssetImageSize;
  transparentBounds?: InstalledAssetTransparentBounds;
  sha256?: string;
  source: InstalledAssetSource;
  packageId?: string;
}

export interface InstalledAssetStoreIndex {
  version: InstalledAssetStoreVersion;
  assets: InstalledUserAssetEntry[];
  /** Native app-data indexes expose a monotonic CAS revision. */
  revision?: number;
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
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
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
  revision?: unknown;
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
    ...(typeof candidate.revision === 'number' && Number.isSafeInteger(candidate.revision) && candidate.revision >= 0
      ? { revision: candidate.revision }
      : {}),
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
  const sha256 = typeof candidate.sha256 === 'string' ? candidate.sha256.trim().toLowerCase() : '';

  if (!isUserAssetId(assetId) || src.length === 0 || !isSafeInstalledAssetSrc(src)) {
    return undefined;
  }

  if (!isSupportedInstalledAssetMime(candidate.mime)) {
    return undefined;
  }

  if (candidate.installedPath !== undefined && (
    typeof candidate.installedPath !== 'string'
    || !isVersionedInstalledAssetPath(candidate.installedPath, assetId, candidate.mime)
  )) {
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
    ...(typeof candidate.installedPath === 'string' ? { installedPath: candidate.installedPath } : {}),
    ...(hitTestSrc.length > 0 && isSafeInstalledAssetSrc(hitTestSrc) ? { hitTestSrc } : {}),
    ...(originalName.length > 0 ? { originalName } : {}),
    mime: candidate.mime,
    size: Math.round(candidate.size),
    ...(sanitizeInstalledAssetImageSize(candidate.imageSize) ?? {}),
    ...(sanitizeInstalledAssetTransparentBounds(candidate.transparentBounds, sha256) ?? {}),
    ...(sha256.length > 0 ? { sha256 } : {}),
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

function sanitizeInstalledAssetTransparentBounds(
  value: unknown,
  assetSha256: string,
): { transparentBounds: InstalledAssetTransparentBounds } | undefined {
  if (!SHA256_PATTERN.test(assetSha256) || typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as Partial<InstalledAssetTransparentBounds>;
  const imageSha256 = typeof candidate.imageSha256 === 'string'
    ? candidate.imageSha256.trim().toLowerCase()
    : '';

  if (imageSha256 !== assetSha256) {
    return undefined;
  }

  if (
    typeof candidate.alphaThreshold !== 'number'
    || typeof candidate.algorithmVersion !== 'number'
    || !Number.isFinite(candidate.alphaThreshold)
    || !Number.isFinite(candidate.algorithmVersion)
  ) {
    return undefined;
  }

  const alphaThreshold = Math.round(candidate.alphaThreshold);
  const algorithmVersion = Math.round(candidate.algorithmVersion);

  if (
    alphaThreshold < 0
    || alphaThreshold > 255
    || algorithmVersion <= 0
    || algorithmVersion > 1000
  ) {
    return undefined;
  }

  const bounds = sanitizeInstalledAssetTransparentBoundsRect(candidate.bounds);
  if (!bounds) {
    return undefined;
  }

  return {
    transparentBounds: {
      imageSha256,
      alphaThreshold,
      algorithmVersion,
      bounds,
      ...(typeof candidate.visiblePixelRatio === 'number'
        && Number.isFinite(candidate.visiblePixelRatio)
        && candidate.visiblePixelRatio >= 0
        && candidate.visiblePixelRatio <= 1
        ? { visiblePixelRatio: candidate.visiblePixelRatio }
        : {}),
    },
  };
}

function sanitizeInstalledAssetTransparentBoundsRect(
  value: unknown,
): InstalledAssetTransparentBounds['bounds'] | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const bounds = value as Partial<InstalledAssetTransparentBounds['bounds']>;
  if (
    typeof bounds.left !== 'number'
    || typeof bounds.top !== 'number'
    || typeof bounds.right !== 'number'
    || typeof bounds.bottom !== 'number'
    || !Number.isFinite(bounds.left)
    || !Number.isFinite(bounds.top)
    || !Number.isFinite(bounds.right)
    || !Number.isFinite(bounds.bottom)
  ) {
    return undefined;
  }

  if (
    bounds.left < 0
    || bounds.top < 0
    || bounds.right > 1
    || bounds.bottom > 1
    || bounds.right <= bounds.left
    || bounds.bottom <= bounds.top
  ) {
    return undefined;
  }

  return {
    left: bounds.left,
    top: bounds.top,
    right: bounds.right,
    bottom: bounds.bottom,
  };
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
  const sanitizedIndex = sanitizeInstalledAssetStoreIndex(index);
  return sanitizedIndex.assets.reduce<InstalledAssetRegistry>((registry, asset) => {
    const runtimeSrc = options.resolveAssetSrc?.(asset) ?? asset.src;
    const geometryMetadata = projectInstalledAssetGeometryMetadata(asset, sanitizedIndex.revision);
    registry[asset.assetId] = {
      type: 'user',
      assetId: asset.assetId,
      src: runtimeSrc,
      hitTestSrc: asset.hitTestSrc ? (options.resolveAssetSrc?.(asset) ?? asset.hitTestSrc) : runtimeSrc,
      geometryMetadata,
    };

    return registry;
  }, {});
}

export function createInstalledAssetGeometryIdentity(
  asset: InstalledUserAssetEntry,
  revision?: number,
): PetAssetGeometryIdentity {
  return {
    assetId: asset.assetId,
    indexedSrc: asset.src,
    installedPath: asset.installedPath,
    sha256: asset.sha256,
    revision: asset.installedPath ? undefined : revision,
  };
}

export function projectInstalledAssetGeometryMetadata(
  asset: InstalledUserAssetEntry,
  revision?: number,
): PetAssetGeometryMetadata {
  return {
    assetIdentity: createInstalledAssetGeometryIdentity(asset, revision),
    ...(asset.imageSize ? { imageSize: { ...asset.imageSize } } : {}),
    ...(asset.transparentBounds ? {
      transparentBounds: {
        ...asset.transparentBounds,
        bounds: { ...asset.transparentBounds.bounds },
      },
    } : {}),
  };
}

export function resolveInstalledUserAssetPath(asset: InstalledUserAssetEntry): string | null {
  if (asset.installedPath !== undefined) {
    return isVersionedInstalledAssetPath(asset.installedPath, asset.assetId, asset.mime)
      ? asset.installedPath
      : null;
  }
  return resolveLegacyInstalledUserAssetPath(asset.assetId, asset.mime);
}

function isVersionedInstalledAssetPath(path: string, assetId: string, mime: InstalledAssetMime): boolean {
  const legacyPath = resolveLegacyInstalledUserAssetPath(assetId, mime);
  if (!legacyPath) return false;
  const extension = extensionForInstalledAssetMime(mime);
  const prefix = legacyPath.slice(0, -(extension.length + 1));
  return path.startsWith(`${prefix}.`)
    && new RegExp(`^[a-f0-9]{32}\\.${extension}$`).test(path.slice(prefix.length + 1));
}

function resolveLegacyInstalledUserAssetPath(assetId: string, mime: InstalledAssetMime): string | null {
  const extension = extensionForInstalledAssetMime(mime);

  if (assetId.startsWith('user:upload/')) {
    const assetName = assetId.slice('user:upload/'.length);
    return isSafePathFragment(assetName) ? `uploads/${assetName}.${extension}` : null;
  }

  if (assetId.startsWith('user:imported/')) {
    const importedPath = assetId.slice('user:imported/'.length);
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
