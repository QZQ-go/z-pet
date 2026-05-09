import type {
  PetImageSize,
  PetVisualGeometry,
} from './pet-geometry';

export type PetAssetGeometryStatus = 'ready' | 'fallback' | 'pending' | 'failed';

export type PetAssetGeometrySource =
  | 'computed'
  | 'cached'
  | 'full-frame-fallback'
  | 'default-fallback';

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
}

export interface PetAssetGeometryResolver {
  resolve(options: ResolvePetAssetGeometryOptions): Promise<PetAssetGeometrySnapshot>;
}

export type LoadPetVisualGeometry = (
  imageUrl: string,
  alphaThreshold: number,
) => Promise<PetVisualGeometry | null>;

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
}: {
  loadVisualGeometry: LoadPetVisualGeometry;
}): PetAssetGeometryResolver {
  return {
    async resolve(options) {
      const geometry = await loadVisualGeometry(options.imageUrl, options.alphaThreshold).catch(() => null);

      if (!geometry) {
        return createFullFramePetAssetGeometrySnapshot(options);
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
