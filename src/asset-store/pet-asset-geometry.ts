import {
  PET_VISUAL_GEOMETRY_ALGORITHM_VERSION,
  type PetImageSize,
  type PetVisualBounds,
  type PetVisualGeometry,
} from './pet-geometry';

export type PetAssetGeometryStatus = 'ready' | 'fallback' | 'pending' | 'failed';

export type PetAssetGeometrySource =
  | 'computed'
  | 'cached'
  | 'metadata-cache'
  | 'metadata-fallback'
  | 'full-frame-fallback'
  | 'default-fallback';

export const PET_ASSET_GEOMETRY_ALGORITHM_VERSION = PET_VISUAL_GEOMETRY_ALGORITHM_VERSION;
export const PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD = 96;

export interface PetAssetTransparentBoundsMetadata {
  imageSha256: string;
  alphaThreshold: number;
  algorithmVersion: number;
  bounds: PetVisualBounds;
  visiblePixelRatio?: number;
}

export interface PetAssetGeometryMetadata {
  assetIdentity?: PetAssetGeometryIdentity;
  imageSize?: PetImageSize;
  transparentBounds?: PetAssetTransparentBoundsMetadata;
}

export interface PetAssetGeometryIdentity {
  assetId: string;
  indexedSrc: string;
  installedPath?: string;
  sha256?: string;
  /** Legacy entries can reuse a URL, so distinguish index revisions. */
  revision?: number;
}

export interface PetAssetGeometrySnapshot {
  status: PetAssetGeometryStatus;
  imageUrl: string;
  alphaThreshold: number;
  geometry: PetVisualGeometry;
  source: PetAssetGeometrySource;
}

export interface ResolvePetAssetGeometryOptions {
  imageUrl: string;
  alphaThreshold: number;
  stageBaseSize: PetImageSize;
  metadata?: PetAssetGeometryMetadata;
}

export interface PetAssetGeometryResolver {
  resolve(options: ResolvePetAssetGeometryOptions): Promise<PetAssetGeometrySnapshot>;
}

export interface ComputedPetAssetGeometryEvent {
  imageUrl: string;
  alphaThreshold: number;
  geometry: PetVisualGeometry;
  assetIdentity?: PetAssetGeometryIdentity;
}

export type LoadPetVisualGeometry = (
  imageUrl: string,
  alphaThreshold: number,
  contentKey?: string,
) => Promise<PetVisualGeometry | null>;

function createPetAssetGeometryCacheKey({
  imageUrl,
  alphaThreshold,
  metadata,
}: ResolvePetAssetGeometryOptions): string {
  return JSON.stringify({
    algorithmVersion: PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
    alphaThreshold,
    imageUrl,
    assetIdentity: metadata?.assetIdentity,
  });
}

function isValidSha256(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value);
}

export function createFullFramePetAssetGeometrySnapshot({
  imageUrl,
  alphaThreshold,
  stageBaseSize,
}: ResolvePetAssetGeometryOptions): PetAssetGeometrySnapshot {
  return {
    status: 'fallback',
    imageUrl,
    alphaThreshold,
    geometry: {
      bounds: {
        left: 0,
        top: 0,
        right: 1,
        bottom: 1,
      },
      imageSize: stageBaseSize,
    },
    source: 'full-frame-fallback',
  };
}

function resolveMetadataImageSize(metadata: PetAssetGeometryMetadata | undefined): PetImageSize | null {
  const imageSize = metadata?.imageSize;

  if (
    !imageSize
    || !Number.isFinite(imageSize.width)
    || !Number.isFinite(imageSize.height)
    || imageSize.width <= 0
    || imageSize.height <= 0
  ) {
    return null;
  }

  return {
    width: imageSize.width,
    height: imageSize.height,
  };
}

function resolveMetadataTransparentBoundsGeometry(
  metadata: PetAssetGeometryMetadata | undefined,
  alphaThreshold: number,
): PetVisualGeometry | null {
  const imageSize = resolveMetadataImageSize(metadata);
  const transparentBounds = metadata?.transparentBounds;

  if (
    !imageSize
    || !transparentBounds
    || transparentBounds.alphaThreshold !== alphaThreshold
    || transparentBounds.algorithmVersion !== PET_ASSET_GEOMETRY_ALGORITHM_VERSION
    || !isValidSha256(transparentBounds.imageSha256)
    || (metadata?.assetIdentity !== undefined
      && metadata.assetIdentity.sha256 !== transparentBounds.imageSha256)
    || !isValidPetVisualBounds(transparentBounds.bounds)
  ) {
    return null;
  }

  return {
    imageSize,
    bounds: {
      ...transparentBounds.bounds,
    },
    ...(isValidVisiblePixelRatio(transparentBounds.visiblePixelRatio)
      ? { visiblePixelRatio: transparentBounds.visiblePixelRatio }
      : {}),
  };
}

function isValidVisiblePixelRatio(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isValidPetVisualBounds(bounds: PetVisualBounds): boolean {
  return (
    Number.isFinite(bounds.left)
    && Number.isFinite(bounds.top)
    && Number.isFinite(bounds.right)
    && Number.isFinite(bounds.bottom)
    && bounds.left >= 0
    && bounds.top >= 0
    && bounds.right <= 1
    && bounds.bottom <= 1
    && bounds.right > bounds.left
    && bounds.bottom > bounds.top
  );
}

function createMetadataFallbackPetAssetGeometrySnapshot(
  options: ResolvePetAssetGeometryOptions,
  imageSize: PetImageSize,
): PetAssetGeometrySnapshot {
  return {
    ...createFullFramePetAssetGeometrySnapshot({
      ...options,
      stageBaseSize: imageSize,
    }),
    source: 'metadata-fallback',
  };
}

export function createPendingPetAssetGeometrySnapshot({
  imageUrl,
  alphaThreshold,
  stageBaseSize,
}: ResolvePetAssetGeometryOptions): PetAssetGeometrySnapshot {
  return {
    ...createFullFramePetAssetGeometrySnapshot({
      imageUrl,
      alphaThreshold,
      stageBaseSize,
    }),
    status: 'pending',
  };
}

export function createPetAssetGeometryResolver({
  loadVisualGeometry,
  loadInstalledVisualGeometry,
  onComputedGeometry,
}: {
  loadVisualGeometry: LoadPetVisualGeometry;
  loadInstalledVisualGeometry?: (
    identity: PetAssetGeometryIdentity,
    alphaThreshold: number,
  ) => Promise<PetVisualGeometry | null>;
  onComputedGeometry?: (event: ComputedPetAssetGeometryEvent) => void;
}): PetAssetGeometryResolver {
  const readyGeometryCache = new Map<string, PetVisualGeometry>();
  const pendingGeometryByKey = new Map<string, Promise<PetVisualGeometry | null>>();
  const latestKeyByRequest = new Map<string, string>();

  return {
    async resolve(options) {
      const cacheKey = createPetAssetGeometryCacheKey(options);
      const assetIdentity = options.metadata?.assetIdentity;
      const requestKey = JSON.stringify([options.imageUrl, options.alphaThreshold]);
      const previousKey = latestKeyByRequest.get(requestKey);
      if (previousKey && previousKey !== cacheKey) {
        readyGeometryCache.delete(previousKey);
      }
      latestKeyByRequest.set(requestKey, cacheKey);
      const cachedGeometry = readyGeometryCache.get(cacheKey);

      if (cachedGeometry) {
        return {
          status: 'ready',
          imageUrl: options.imageUrl,
          alphaThreshold: options.alphaThreshold,
          geometry: cachedGeometry,
          source: 'cached',
        };
      }

      const metadataGeometry = resolveMetadataTransparentBoundsGeometry(options.metadata, options.alphaThreshold);
      if (metadataGeometry) {
        readyGeometryCache.set(cacheKey, metadataGeometry);

        return {
          status: 'ready',
          imageUrl: options.imageUrl,
          alphaThreshold: options.alphaThreshold,
          geometry: metadataGeometry,
          source: 'metadata-cache',
        };
      }

      let pendingGeometry = pendingGeometryByKey.get(cacheKey);
      if (!pendingGeometry) {
        pendingGeometry = Promise.resolve().then(() => assetIdentity
          ? loadInstalledVisualGeometry?.(assetIdentity, options.alphaThreshold)
            ?? loadVisualGeometry(options.imageUrl, options.alphaThreshold, cacheKey)
          : loadVisualGeometry(options.imageUrl, options.alphaThreshold))
          .catch(() => null)
          .finally(() => pendingGeometryByKey.delete(cacheKey));
        pendingGeometryByKey.set(cacheKey, pendingGeometry);
      }
      const geometry = await pendingGeometry;

      if (latestKeyByRequest.get(requestKey) !== cacheKey) {
        return createFullFramePetAssetGeometrySnapshot(options);
      }

      if (!geometry) {
        const metadataImageSize = resolveMetadataImageSize(options.metadata);
        if (metadataImageSize) {
          return createMetadataFallbackPetAssetGeometrySnapshot(options, metadataImageSize);
        }

        return createFullFramePetAssetGeometrySnapshot(options);
      }

      if (!readyGeometryCache.has(cacheKey)) {
        readyGeometryCache.set(cacheKey, geometry);
        onComputedGeometry?.({
          imageUrl: options.imageUrl,
          alphaThreshold: options.alphaThreshold,
          geometry,
          ...(assetIdentity ? { assetIdentity } : {}),
        });
      }

      return {
        status: 'ready',
        imageUrl: options.imageUrl,
        alphaThreshold: options.alphaThreshold,
        geometry,
        source: 'computed',
      };
    },
  };
}
