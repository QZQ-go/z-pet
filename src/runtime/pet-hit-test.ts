import { resolveContainedImageRect } from '../asset-store/pet-geometry';
import type { PetResolvedAppearanceSnapshot } from '../asset-store/pet-image-manager';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { getHitTestTargetMode, type PetState } from './pet-state';
import { resolvePetHitTestGeometry } from './pet-hit-test-geometry';
import type { PetVisualSlot } from '../asset-store/pet-visual-slots';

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
  /** The visual actually displayed by the renderer; null means no hittable visual. */
  snapshot?: PetHitTestSnapshot | null;
  image?: HTMLImageElement | null;
  /** A second still blended over the base image with complementary opacities. */
  hoverLayer?: { image: HTMLImageElement; snapshot: PetHitTestSnapshot };
  /** Visible clip frame. One bit per source pixel (alpha >= 128), row-major, MSB first. */
  clipFrame?: { canvas: HTMLCanvasElement; mask: Uint8Array } | null;
  transitioning?: boolean;
}

export interface PetHitTester {
  /** Warm the same mask cache used by both cursor probes and click guards. */
  prepare?(snapshot: PetHitTestSnapshot): Promise<boolean>;
  isInteractiveAt(args: PetHitTestArgs): Promise<boolean>;
  /**
   * Returns the settled answer without starting an image decode. An unsettled
   * raster is deliberately treated as a miss so a stale native interactive
   * state cannot turn a transparent click into a feedback action.
   */
  isInteractiveAtSettled?(args: PetHitTestArgs): boolean;
  /** Drop transient failures so a protocol/visibility recovery can retry now. */
  invalidate?(reason?: string): void;
}

interface CreateAlphaHitTesterOptions {
  resolveSnapshot: (slot: PetVisualSlot) => PetHitTestSnapshot;
  alphaThreshold?: number;
  /** Raw sources stay in memory; persistent diagnostics contain only fingerprints. */
  onDiagnostic?: (diagnostic: PetHitTestRasterDiagnostic) => void;
}

export type PetHitTestSnapshot = Pick<PetResolvedAppearanceSnapshot, 'assetKey' | 'src' | 'hitTestSrc'>;

export interface PetHitTestRasterDiagnostic {
  snapshot: PetHitTestSnapshot;
  phase: PetHitTestRasterFailureKind | 'ready';
  attempt: number;
  retry: boolean;
  error?: unknown;
}

const DEFAULT_ALPHA_THRESHOLD = 128;
const CLIP_MASK_ALPHA_THRESHOLD = 128;
const IMAGE_LOAD_TIMEOUT_MS = 5_000;
const RETRY_INITIAL_DELAY_MS = 1_000;
const RETRY_MAX_DELAY_MS = 30_000;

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
  onDiagnostic,
}: CreateAlphaHitTesterOptions): PetHitTester {
  type RasterCacheEntry = {
    snapshot: PetHitTestSnapshot;
    status: 'pending' | 'ready' | 'failed';
    promise: Promise<AlphaRaster | null>;
    raster?: AlphaRaster;
    attempts: number;
    retryAt?: number;
    reportedFailure?: PetHitTestRasterFailureKind;
  };

  const rasterCache = new Map<string, RasterCacheEntry>();

  function getRasterCacheKey(snapshot: PetHitTestSnapshot): string {
    return JSON.stringify([snapshot.assetKey, snapshot.src, snapshot.hitTestSrc]);
  }

  function resolveHitSnapshot(args: PetHitTestArgs): PetHitTestSnapshot | null {
    const snapshot = args.snapshot === undefined
      ? resolveSnapshot(getHitTestTargetMode(args.mode) as PetVisualSlot)
      : args.snapshot;
    return snapshot ? { ...snapshot } : null;
  }

  // Legacy callers can change their resolver while decoding. The caller's
  // request generation guards explicit renderer snapshots without re-resolving.
  function isCurrentSnapshot(args: PetHitTestArgs, snapshot: PetHitTestSnapshot): boolean {
    return args.snapshot !== undefined
      || getRasterCacheKey(resolveSnapshot(getHitTestTargetMode(args.mode) as PetVisualSlot)) === getRasterCacheKey(snapshot);
  }

  function diagnose(diagnostic: PetHitTestRasterDiagnostic): void {
    const recovered = diagnostic.phase === 'ready';
    recordRendererDiagnostic({
      surface: 'main',
      category: recovered ? 'pet-hit-test-raster-recovered' : 'pet-hit-test-raster-failed',
      severity: recovered ? 'info' : 'warn',
      message: recovered
        ? 'pet hit-test raster recovered'
        : 'pet hit-test raster unavailable; keeping the window click-through',
      // Never forward errors: browser messages/stacks can contain private URLs.
      payload: createRasterDiagnosticPayload(diagnostic),
    });
    try {
      onDiagnostic?.(diagnostic);
    } catch {
      // An optional observer must not alter hit-test behavior or retry state.
    }
  }

  function getRasterEntry(snapshot: PetHitTestSnapshot): RasterCacheEntry {
    const cacheKey = getRasterCacheKey(snapshot);
    const existingEntry = rasterCache.get(cacheKey);

    if (existingEntry && (existingEntry.status !== 'failed' || (existingEntry.retryAt ?? 0) > Date.now())) {
      return existingEntry;
    }

    const hadFailure = existingEntry?.status === 'failed';
    const entry: RasterCacheEntry = {
      snapshot: { ...snapshot },
      status: 'pending',
      promise: Promise.resolve(null),
      attempts: (existingEntry?.attempts ?? 0) + 1,
      reportedFailure: existingEntry?.reportedFailure,
    };
    entry.promise = loadAlphaRaster(snapshot.hitTestSrc)
      .then((raster) => {
        entry.status = 'ready';
        entry.raster = raster;
        if (hadFailure) {
          diagnose({
            snapshot: { ...entry.snapshot },
            phase: 'ready',
            attempt: entry.attempts,
            retry: true,
          });
        }
        return raster;
      })
      .catch((error: unknown) => {
        const failureKind = resolveRasterFailureKind(error);
        entry.status = 'failed';
        entry.retryAt = failureKind === 'unsupported'
          ? Number.POSITIVE_INFINITY
          : Date.now() + Math.min(RETRY_INITIAL_DELAY_MS * (2 ** (entry.attempts - 1)), RETRY_MAX_DELAY_MS);
        // Polling may retry transient failures, but a continuing failure produces
        // one diagnostic until its kind changes or the raster recovers.
        if (entry.reportedFailure !== failureKind) {
          entry.reportedFailure = failureKind;
          diagnose({
            snapshot: { ...entry.snapshot },
            phase: failureKind,
            attempt: entry.attempts,
            retry: failureKind !== 'unsupported',
            error,
          });
        }
        return null;
      });
    rasterCache.set(cacheKey, entry);
    return entry;
  }

  function resolveClipHit(args: PetHitTestArgs): boolean {
    if (args.transitioning || !args.clipFrame) return false;
    const { canvas, mask } = args.clipFrame;
    if (!canvas?.isConnected) return false;
    const { width, height } = canvas;
    if (!width || !height || mask?.length !== Math.ceil(width * height / 8)) return false;
    const card = canvas.closest<HTMLElement>('.pet-card');
    if (!card) return false;
    const geometry = resolvePetHitTestGeometry({ card, image: canvas, point: args.point, alphaThreshold });
    // A set bit only guarantees the minimum encoded alpha, even on a faded face.
    if (!geometry || CLIP_MASK_ALPHA_THRESHOLD * geometry.opacity < alphaThreshold) return false;
    const pixel = mapViewportPointToImagePixel(geometry.point, geometry.cardRect, canvas);
    if (!pixel) return false;
    const index = pixel.y * width + pixel.x;
    return (mask[Math.floor(index / 8)] & (0x80 >> (index % 8))) !== 0;
  }

  function resolveSettledHit(args: PetHitTestArgs): boolean {
    if (args.clipFrame) return resolveClipHit(args);
    const snapshot = resolveHitSnapshot(args);
    if (!snapshot) {
      return false;
    }
    if (args.hoverLayer) return resolveHoverHit(args, snapshot, args.hoverLayer);
    const entry = rasterCache.get(getRasterCacheKey(snapshot));
    if (!entry || entry.status !== 'ready' || !entry.raster) {
      return false;
    }

    return resolveRasterHit(args, snapshot, entry.raster);
  }

  function resolveHitGeometry(args: PetHitTestArgs, snapshot: PetHitTestSnapshot, image = args.image) {
    if (args.transitioning) return null;
    if (image !== undefined) {
      if (!image || !image.complete
        || !Number.isFinite(image.naturalWidth) || !Number.isFinite(image.naturalHeight)
        || image.naturalWidth <= 0 || image.naturalHeight <= 0
        || image.getAttribute('src') !== snapshot.src
        || (image.currentSrc && image.currentSrc !== image.src)) return null;
      const card = image.closest<HTMLElement>('.pet-card');
      if (!card) return null;
      return resolvePetHitTestGeometry({
        card, image, point: args.point, alphaThreshold: args.hoverLayer ? 0 : alphaThreshold,
      });
    }
    return { point: args.point, cardRect: args.cardRect, opacity: 1 };
  }

  function resolveHoverHit(
    args: PetHitTestArgs,
    base: PetHitTestSnapshot,
    hover: NonNullable<PetHitTestArgs['hoverLayer']>,
    pending?: Promise<AlphaRaster | null>[],
  ): boolean {
    function layerAlpha(snapshot: PetHitTestSnapshot, image: HTMLImageElement | null | undefined): number {
      const geometry = resolveHitGeometry(args, snapshot, image);
      if (!geometry) return 0;
      const entry = pending ? getRasterEntry(snapshot) : rasterCache.get(getRasterCacheKey(snapshot));
      if (!entry?.raster) {
        if (entry?.status === 'pending') pending?.push(entry.promise);
        return 0;
      }
      const raster = entry.raster;
      const pixel = mapViewportPointToImagePixel(geometry.point, geometry.cardRect, raster);
      return pixel ? raster.alpha[pixel.y * raster.width + pixel.x] * geometry.opacity : 0;
    }

    // The isolated plus-lighter pair can be opaque even when neither layer
    // reaches the hit threshold by itself. Unready layers contribute nothing.
    const alpha = layerAlpha(base, args.image) + layerAlpha(hover.snapshot, hover.image);
    return alpha > 0 && alpha >= alphaThreshold;
  }

  function resolveRasterHit(args: PetHitTestArgs, snapshot: PetHitTestSnapshot, raster: AlphaRaster): boolean {
    const geometry = resolveHitGeometry(args, snapshot);
    if (!geometry) return false;
    return isAlphaHit(raster, mapViewportPointToImagePixel(geometry.point, geometry.cardRect, raster), alphaThreshold / geometry.opacity);
  }

  return {
    async prepare(snapshot): Promise<boolean> {
      return (await getRasterEntry(snapshot).promise) !== null;
    },
    async isInteractiveAt(args: PetHitTestArgs): Promise<boolean> {
      if (args.clipFrame) return resolveClipHit(args);
      const snapshot = resolveHitSnapshot(args);
      if (!snapshot) return false;
      if (args.hoverLayer) {
        const hover = { image: args.hoverLayer.image, snapshot: { ...args.hoverLayer.snapshot } };
        const pending: Promise<AlphaRaster | null>[] = [];
        const hit = resolveHoverHit(args, snapshot, hover, pending);
        if (hit || !pending.length) return hit;
        await Promise.all(pending);
        return isCurrentSnapshot(args, snapshot) && resolveHoverHit(args, snapshot, hover);
      }
      if (!resolveHitGeometry(args, snapshot)) {
        return false;
      }
      const entry = getRasterEntry(snapshot);
      const raster = await entry.promise;

      if (!isCurrentSnapshot(args, snapshot) || entry.status !== 'ready' || !raster) {
        return false;
      }

      // Sample live DOM geometry after decode; CSS motion may have advanced
      // while awaiting the raster, even if the source itself is unchanged.
      return resolveRasterHit(args, snapshot, raster);
    },
    isInteractiveAtSettled: resolveSettledHit,
    invalidate() {
      for (const entry of rasterCache.values()) {
        if (entry.status !== 'failed') {
          continue;
        }
        entry.retryAt = 0;
      }
    },
  };
}

type PetHitTestRasterFailureKind = 'unsupported' | 'image-not-ready' | 'decode' | 'timeout' | 'canvas-context' | 'draw-image' | 'get-image-data' | 'security-error' | 'unknown';

class PetHitTestRasterError extends Error {
  constructor(
    readonly kind: PetHitTestRasterFailureKind,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'PetHitTestRasterError';
  }
}

function resolveRasterFailureKind(error: unknown): PetHitTestRasterFailureKind {
  if (error instanceof PetHitTestRasterError) {
    return error.kind;
  }
  return 'unknown';
}

function sourceFingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function sourceKind(value: string): string {
  const scheme = value.match(/^([a-z][a-z\d+.-]*):/i)?.[1].toLowerCase();
  return scheme && ['asset', 'http', 'https', 'data', 'blob', 'file'].includes(scheme) ? scheme : 'path';
}

function createRasterDiagnosticPayload({
  snapshot,
  phase,
  attempt,
  retry,
}: PetHitTestRasterDiagnostic): Record<string, string | number | boolean> {
  return {
    assetKeyRef: sourceFingerprint(snapshot.assetKey),
    srcRef: sourceFingerprint(snapshot.src),
    hitTestSrcRef: sourceFingerprint(snapshot.hitTestSrc),
    srcKind: sourceKind(snapshot.src),
    hitTestSrcKind: sourceKind(snapshot.hitTestSrc),
    phase,
    attempt,
    retry,
  };
}

async function loadAlphaRaster(imageUrl: string): Promise<AlphaRaster> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new PetHitTestRasterError('unsupported', 'alpha hit-test requires a browser document');
  }

  const image = await loadImage(imageUrl);
  if (!Number.isFinite(image.naturalWidth) || !Number.isFinite(image.naturalHeight) || image.naturalWidth <= 0 || image.naturalHeight <= 0) {
    throw new PetHitTestRasterError('image-not-ready', 'Image has no decoded dimensions');
  }
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;

  let context: CanvasRenderingContext2D | null;
  try {
    context = canvas.getContext('2d');
  } catch (error) {
    throw new PetHitTestRasterError('canvas-context', 'Canvas 2D context failed', error);
  }
  if (!context) {
    throw new PetHitTestRasterError('canvas-context', 'Canvas 2D context unavailable');
  }

  try {
    context.drawImage(image, 0, 0);
  } catch (error) {
    throw new PetHitTestRasterError('draw-image', 'Canvas drawImage failed', error);
  }

  let imageData: ImageData;
  try {
    imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  } catch (error) {
    // DOMException can come from a different realm and need not extend Error.
    const securityError = typeof error === 'object' && error !== null && 'name' in error && error.name === 'SecurityError';
    throw new PetHitTestRasterError(securityError ? 'security-error' : 'get-image-data', 'Canvas getImageData failed', error);
  }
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
  // SecurityError，命中测试只能安全穿透，直到后续重试成功。
  image.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const supportsDecode = typeof image.decode === 'function';
    const settle = (error?: PetHitTestRasterError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (!supportsDecode) {
        image.removeEventListener('load', onLoad);
        image.removeEventListener('error', onError);
      }
      if (error) reject(error);
      else resolve();
    };
    const onLoad = () => settle();
    const onError = () => settle(new PetHitTestRasterError('decode', 'Image load failed'));
    const timeout = setTimeout(() => settle(new PetHitTestRasterError('timeout', 'Image load timed out')), IMAGE_LOAD_TIMEOUT_MS);

    // Cached resources can dispatch load immediately when src is assigned.
    if (!supportsDecode) {
      image.addEventListener('load', onLoad, { once: true });
      image.addEventListener('error', onError, { once: true });
    }
    try {
      image.src = imageUrl;
      if (supportsDecode) {
        Promise.resolve(image.decode()).then(onLoad, (error: unknown) => {
          settle(new PetHitTestRasterError('decode', 'Image decode failed', error));
        });
      } else if (image.complete) {
        if (image.naturalWidth > 0 && image.naturalHeight > 0) onLoad();
        else settle(new PetHitTestRasterError('image-not-ready', 'Complete image has no decoded dimensions'));
      }
    } catch (error) {
      settle(new PetHitTestRasterError('decode', 'Image loading failed', error));
    }
  });

  return image;
}
