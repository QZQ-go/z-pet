import type {
  PetImageSize,
  PetVisualBounds,
  PetVisualGeometry,
} from './pet-geometry';

export type PetAssetGeometryStatus = 'ready' | 'fallback' | 'pending' | 'failed';

export type PetAssetGeometrySource =
  | 'computed'
  | 'cached'
  | 'metadata-cache'
  | 'metadata-fallback'
  | 'full-frame-fallback'
  | 'default-fallback';

export const PET_ASSET_GEOMETRY_ALGORITHM_VERSION = 1;
export const PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD = 96;

export interface PetAssetTransparentBoundsMetadata {
  imageSha256: string;
  alphaThreshold: number;
  algorithmVersion: number;
  bounds: PetVisualBounds;
}

export interface PetAssetGeometryMetadata {
  imageSize?: PetImageSize;
  transparentBounds?: PetAssetTransparentBoundsMetadata;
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
}

export type LoadPetVisualGeometry = (
  imageUrl: string,
  alphaThreshold: number,
) => Promise<PetVisualGeometry | null>;

function createPetAssetGeometryCacheKey({
  imageUrl,
  alphaThreshold,
}: Pick<ResolvePetAssetGeometryOptions, 'imageUrl' | 'alphaThreshold'>): string {
  return JSON.stringify({
    algorithmVersion: PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
    alphaThreshold,
    imageUrl,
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
    || !isValidPetVisualBounds(transparentBounds.bounds)
  ) {
    return null;
  }

  return {
    imageSize,
    bounds: {
      ...transparentBounds.bounds,
    },
  };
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
  onComputedGeometry,
}: {
  loadVisualGeometry: LoadPetVisualGeometry;
  onComputedGeometry?: (event: ComputedPetAssetGeometryEvent) => void;
}): PetAssetGeometryResolver {
  const readyGeometryCache = new Map<string, PetVisualGeometry>();

  return {
    async resolve(options) {
      const cacheKey = createPetAssetGeometryCacheKey(options);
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

      const geometry = await loadVisualGeometry(options.imageUrl, options.alphaThreshold).catch(() => null);

      if (!geometry) {
        const metadataImageSize = resolveMetadataImageSize(options.metadata);
        if (metadataImageSize) {
          return createMetadataFallbackPetAssetGeometrySnapshot(options, metadataImageSize);
        }

        return createFullFramePetAssetGeometrySnapshot(options);
      }

      readyGeometryCache.set(cacheKey, geometry);
      onComputedGeometry?.({
        imageUrl: options.imageUrl,
        alphaThreshold: options.alphaThreshold,
        geometry,
      });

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
