export interface PetVisualBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PetImageSize {
  width: number;
  height: number;
}

export interface PetVisualGeometry {
  bounds: PetVisualBounds;
  imageSize: PetImageSize;
  /** Fraction of pixels inside the visible bounds that meet the alpha threshold. */
  visiblePixelRatio?: number;
}

const DEFAULT_ALPHA_THRESHOLD = 8;
export const PET_VISUAL_GEOMETRY_ALGORITHM_VERSION = 2;

export const DEFAULT_PET_VISUAL_BOUNDS: PetVisualBounds = {
  left: 316 / 1529,
  top: 127 / 2048,
  right: 1203 / 1529,
  bottom: 1981 / 2048,
};

export const DEFAULT_PET_IMAGE_SIZE: PetImageSize = {
  width: 1529,
  height: 2048,
};

export const DEFAULT_PET_VISUAL_GEOMETRY: PetVisualGeometry = {
  bounds: DEFAULT_PET_VISUAL_BOUNDS,
  imageSize: DEFAULT_PET_IMAGE_SIZE,
};

const geometryCache = new Map<string, Promise<PetVisualGeometry | null>>();

function createPetVisualGeometryCacheKey(imageUrl: string, alphaThreshold: number, contentKey?: string): string {
  return JSON.stringify({
    algorithmVersion: PET_VISUAL_GEOMETRY_ALGORITHM_VERSION,
    alphaThreshold,
    imageUrl,
    contentKey,
  });
}

export function clampPetVisualBounds(bounds: PetVisualBounds): PetVisualBounds {
  const left = Math.min(1, Math.max(0, bounds.left));
  const top = Math.min(1, Math.max(0, bounds.top));
  const right = Math.min(1, Math.max(left, bounds.right));
  const bottom = Math.min(1, Math.max(top, bounds.bottom));

  return { left, top, right, bottom };
}

export async function loadPetVisualBounds(
  imageUrl: string,
  alphaThreshold: number = DEFAULT_ALPHA_THRESHOLD,
): Promise<PetVisualBounds | null> {
  const geometry = await loadPetVisualGeometry(imageUrl, alphaThreshold);
  return geometry?.bounds ?? null;
}

export async function loadPetVisualGeometry(
  imageUrl: string,
  alphaThreshold: number,
  contentKey?: string,
): Promise<PetVisualGeometry | null> {
  const cacheKey = createPetVisualGeometryCacheKey(imageUrl, alphaThreshold, contentKey);
  const cachedGeometry = geometryCache.get(cacheKey);

  if (cachedGeometry) {
    return cachedGeometry;
  }

  const geometryPromise = computePetVisualGeometry(imageUrl, alphaThreshold).catch(() => null);
  geometryCache.set(cacheKey, geometryPromise);
  if (!await geometryPromise) {
    geometryCache.delete(cacheKey);
  }
  return geometryPromise;
}

export async function loadPetVisualGeometryFromBytes(
  bytes: Uint8Array,
  mime: string,
  alphaThreshold: number,
): Promise<PetVisualGeometry | null> {
  if (typeof window === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  const imageUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    return await computePetVisualGeometry(imageUrl, alphaThreshold);
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export function resolveContainedImageRect(
  containerSize: PetImageSize,
  imageSize: PetImageSize,
): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  if (
    containerSize.width <= 0
    || containerSize.height <= 0
    || imageSize.width <= 0
    || imageSize.height <= 0
  ) {
    return {
      left: 0,
      top: 0,
      width: 0,
      height: 0,
    };
  }

  const scale = Math.min(containerSize.width / imageSize.width, containerSize.height / imageSize.height);
  const width = imageSize.width * scale;
  const height = imageSize.height * scale;

  return {
    left: (containerSize.width - width) / 2,
    top: (containerSize.height - height) / 2,
    width,
    height,
  };
}

export function resolvePetVisualBoundsFromImageData(
  imageData: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold: number,
): PetVisualBounds | null {
  return resolvePetImageMetrics(imageData, width, height, alphaThreshold)?.bounds ?? null;
}

export function resolvePetVisiblePixelRatioFromImageData(
  imageData: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold: number,
): number | null {
  return resolvePetImageMetrics(imageData, width, height, alphaThreshold)?.visiblePixelRatio ?? null;
}

function resolvePetImageMetrics(
  imageData: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold: number,
): { bounds: PetVisualBounds; visiblePixelRatio: number } | null {
  if (width <= 0 || height <= 0 || imageData.length < width * height * 4) {
    return null;
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let visiblePixelCount = 0;

  for (let index = 3; index < imageData.length; index += 4) {
    if (imageData[index] < alphaThreshold) {
      continue;
    }

    visiblePixelCount += 1;
    const pixelIndex = (index - 3) / 4;
    const x = pixelIndex % width;
    const y = Math.floor(pixelIndex / width);

    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }

  if (maxX < 0 || maxY < 0) {
    return null;
  }

  return {
    bounds: clampPetVisualBounds({
      left: minX / width,
      top: minY / height,
      right: (maxX + 1) / width,
      bottom: (maxY + 1) / height,
    }),
    visiblePixelRatio: visiblePixelCount / ((maxX - minX + 1) * (maxY - minY + 1)),
  };
}

export async function computePetVisualGeometry(
  imageUrl: string,
  alphaThreshold: number,
): Promise<PetVisualGeometry | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  const image = await loadPetImageForCanvas(imageUrl);
  const width = image.naturalWidth;
  const height = image.naturalHeight;

  if (width <= 0 || height <= 0) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d');

  if (!context) {
    return null;
  }

  context.drawImage(image, 0, 0);
  const imageData = context.getImageData(0, 0, width, height);

  const metrics = resolvePetImageMetrics(imageData.data, width, height, alphaThreshold);
  if (!metrics) {
    return null;
  }

  return {
    ...metrics,
    imageSize: {
      width,
      height,
    },
  };
}

export async function loadPetImageForCanvas(imageUrl: string): Promise<HTMLImageElement> {
  const image = new Image();
  // 导入套组素材经 asset protocol（asset://localhost）提供时必须以 anonymous
  // 加载，否则 canvas 被跨域污染，getImageData 计算透明边界时抛 SecurityError
  // 并静默回退默认 bounds。
  image.crossOrigin = 'anonymous';
  image.src = imageUrl;

  if (typeof image.decode === 'function') {
    await image.decode();
    return image;
  }

  await new Promise<void>((resolve, reject) => {
    image.addEventListener('load', () => resolve(), { once: true });
    image.addEventListener('error', () => reject(new Error(`Failed to load image: ${imageUrl}`)), { once: true });
  });

  return image;
}
