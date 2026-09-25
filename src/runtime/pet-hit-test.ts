import { resolveContainedImageRect } from '../asset-store/pet-geometry';
import type { PetResolvedAppearanceSnapshot } from '../asset-store/pet-image-manager';
import { getHitTestTargetMode, type PetState } from './pet-state';

export interface ViewportPoint {
  x: number;
  y: number;
}

export interface ViewportRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ImagePixel {
  x: number;
  y: number;
}

export interface AlphaRaster {
  width: number;
  height: number;
  alpha: Uint8ClampedArray;
}

export interface PetHitTestArgs {
  mode: PetState['mode'];
  cardRect: ViewportRect;
  point: ViewportPoint;
}

export interface PetHitTester {
  isInteractiveAt(args: PetHitTestArgs): Promise<boolean>;
}

interface CreateAlphaHitTesterOptions {
  resolveSnapshot: (slot: PetState['mode']) => Pick<PetResolvedAppearanceSnapshot, 'assetKey' | 'hitTestSrc'>;
  alphaThreshold?: number;
}

const DEFAULT_ALPHA_THRESHOLD = 128;

export function mapViewportPointToImagePixel(
  point: ViewportPoint,
  cardRect: ViewportRect,
  imageSize: Pick<AlphaRaster, 'width' | 'height'>,
): ImagePixel | null {
  if (imageSize.width <= 0 || imageSize.height <= 0 || cardRect.width <= 0 || cardRect.height <= 0) {
    return null;
  }

  const renderedRect = resolveContainedImageRect(cardRect, imageSize);

  if (renderedRect.width <= 0 || renderedRect.height <= 0) {
    return null;
  }

  const renderedLeft = cardRect.left + renderedRect.left;
  const renderedTop = cardRect.top + renderedRect.top;
  const scale = renderedRect.width / imageSize.width;

  if (
    point.x < renderedLeft
    || point.x > renderedLeft + renderedRect.width
    || point.y < renderedTop
    || point.y > renderedTop + renderedRect.height
  ) {
    return null;
  }

  const sourceX = Math.min(imageSize.width - 1, Math.max(0, Math.floor((point.x - renderedLeft) / scale)));
  const sourceY = Math.min(imageSize.height - 1, Math.max(0, Math.floor((point.y - renderedTop) / scale)));

  return { x: sourceX, y: sourceY };
}

export function isAlphaHit(raster: AlphaRaster, pixel: ImagePixel | null, alphaThreshold: number): boolean {
  if (!pixel) {
    return false;
  }

  const alphaIndex = (pixel.y * raster.width) + pixel.x;
  return raster.alpha[alphaIndex] >= alphaThreshold;
}

export function createAlphaHitTester({
  resolveSnapshot,
  alphaThreshold = DEFAULT_ALPHA_THRESHOLD,
}: CreateAlphaHitTesterOptions): PetHitTester {
  const rasterPromises = new Map<string, Promise<AlphaRaster | null>>();

  function getRasterCacheKey(snapshot: Pick<PetResolvedAppearanceSnapshot, 'assetKey' | 'hitTestSrc'>): string {
    return `${snapshot.assetKey}::${snapshot.hitTestSrc}`;
  }

  function getRasterPromise(mode: PetState['mode']): Promise<AlphaRaster | null> {
    const snapshot = resolveSnapshot(getHitTestTargetMode(mode));
    const cacheKey = getRasterCacheKey(snapshot);
    const existingRasterPromise = rasterPromises.get(cacheKey);

    if (existingRasterPromise) {
      return existingRasterPromise;
    }

    const nextRasterPromise = loadAlphaRaster(snapshot.hitTestSrc).catch(() => null);
    rasterPromises.set(cacheKey, nextRasterPromise);
    return nextRasterPromise;
  }

  return {
    async isInteractiveAt({ mode, cardRect, point }: PetHitTestArgs): Promise<boolean> {
      const raster = await getRasterPromise(getHitTestTargetMode(mode));

      if (!raster) {
        return point.x >= cardRect.left
          && point.x <= cardRect.right
          && point.y >= cardRect.top
          && point.y <= cardRect.bottom;
      }

      return isAlphaHit(raster, mapViewportPointToImagePixel(point, cardRect, raster), alphaThreshold);
    },
  };
}

async function loadAlphaRaster(imageUrl: string): Promise<AlphaRaster | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  const image = await loadImage(imageUrl);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;

  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }

  context.drawImage(image, 0, 0);
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const alpha = new Uint8ClampedArray(canvas.width * canvas.height);

  for (let sourceIndex = 3, alphaIndex = 0; sourceIndex < imageData.data.length; sourceIndex += 4, alphaIndex += 1) {
    alpha[alphaIndex] = imageData.data[sourceIndex];
  }

  return {
    width: canvas.width,
    height: canvas.height,
    alpha,
  };
}

async function loadImage(imageUrl: string): Promise<HTMLImageElement> {
  const image = new Image();
  // 导入套组素材经 asset protocol（asset://localhost）提供时必须以 anonymous
  // 加载，否则 canvas 被跨域污染，getImageData 提取 alpha 栅格时抛
  // SecurityError，命中测试会静默退化为整卡矩形命中（透明区点击穿透失效）。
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
