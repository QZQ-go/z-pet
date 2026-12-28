// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig, replacePetAssetSource } from '../asset-store/pet-appearance';
import { resolveContainedImageRect } from '../asset-store/pet-geometry';
import { type AlphaRaster, createAlphaHitTester, isAlphaHit, mapViewportPointToImagePixel } from './pet-hit-test';
import { createPetImageManager } from '../asset-store/pet-image-manager';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import type { PetMode } from './pet-state';

vi.mock('../diagnostics/local-diagnostic-producer', () => ({ recordRendererDiagnostic: vi.fn() }));

const imageLoadCalls: string[] = [];
let originalCreateElement: typeof document.createElement;
let canvasContext: {
  drawImage: ReturnType<typeof vi.fn>;
  getImageData: ReturnType<typeof vi.fn>;
};
let getCanvasContext: ReturnType<typeof vi.fn>;

const snapshot = { assetKey: 'idle', src: '/idle.webp', hitTestSrc: '/idle-mask.webp' };
const hoverSnapshot = { assetKey: 'hover', src: '/hover.webp', hitTestSrc: '/hover-mask.webp' };
const hitArgs = {
  mode: 'idle' as const,
  cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
  point: { x: 1, y: 1 },
};

function createDisplayedImage(card = document.createElement('div'), src = snapshot.src) {
  card.className = 'pet-card';
  const image = document.createElement('img');
  image.src = src;
  image.style.width = '10px';
  image.style.height = '10px';
  Object.defineProperties(image, {
    complete: { configurable: true, value: true },
    naturalWidth: { configurable: true, value: 2 },
    naturalHeight: { configurable: true, value: 2 },
  });
  vi.spyOn(image, 'getBoundingClientRect').mockReturnValue({ ...hitArgs.cardRect, x: 0, y: 0, toJSON: () => ({}) });
  card.append(image);
  document.body.append(card);
  return { card, image };
}

function createHoverArgs() {
  const { card, image } = createDisplayedImage();
  const hoverLayer = { image: createDisplayedImage(card, hoverSnapshot.src).image, snapshot: { ...hoverSnapshot } };
  image.style.opacity = '0.5';
  hoverLayer.image.style.opacity = '0.5';
  return { ...hitArgs, image, snapshot, hoverLayer };
}

function createDisplayedClip() {
  const { card, image } = createDisplayedImage();
  image.hidden = true;
  const canvas = originalCreateElement('canvas');
  canvas.width = 5;
  canvas.height = 2;
  canvas.style.cssText = 'width:10px;height:10px;object-fit:contain;transform:matrix(2,0,0,2,20,10)';
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 10, 20, 20));
  card.append(canvas);
  return { card, image, canvas };
}

class MockImage {
  naturalWidth = 2;
  naturalHeight = 2;

  set src(value: string) {
    imageLoadCalls.push(value);
  }

  async decode(): Promise<void> {}
}

function createTestAppearance() {
  return createDefaultPetAppearanceConfig({
    idle: '/idle.webp',
    working: '/working.webp',
    'free-activity': '/free-activity.webp',
    'feedback-head-pat': '/feedback-head-pat.webp',
    'feedback-shy': '/feedback-shy.webp',
    'feedback-phone-call': '/feedback-phone-call.webp',
  });
}

function createSnapshotResolver() {
  const imageManager = createPetImageManager({
    appearance: createTestAppearance(),
  });

  return (slot: PetMode) => imageManager.resolveSnapshot(slot);
}

describe('pet-hit-test', () => {
  beforeEach(() => {
    imageLoadCalls.length = 0;
    vi.mocked(recordRendererDiagnostic).mockClear();
    originalCreateElement = document.createElement.bind(document);
    vi.stubGlobal('Image', MockImage);
    canvasContext = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({ data: new Uint8ClampedArray([
        0, 0, 0, 255,
        0, 0, 0, 255,
        0, 0, 0, 255,
        0, 0, 0, 255,
      ]) })),
    };
    getCanvasContext = vi.fn(() => canvasContext);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName !== 'canvas') {
        return originalCreateElement(tagName);
      }

      return {
        width: 0,
        height: 0,
        getContext: getCanvasContext,
      } as unknown as HTMLCanvasElement;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('centers the contained image rect inside a taller subject frame', () => {
    const containedRect = resolveContainedImageRect({
      width: 100,
      height: 200,
    }, {
      width: 100,
      height: 100,
    });

    expect(containedRect).toEqual({
      left: 0,
      top: 50,
      width: 100,
      height: 100,
    });
  });

  it('returns null when the point is inside the card but outside the centered rendered image bounds', () => {
    const pixel = mapViewportPointToImagePixel({ x: 20, y: 20 }, {
      left: 0,
      top: 0,
      width: 100,
      height: 200,
      right: 100,
      bottom: 200,
    }, {
      width: 100,
      height: 100,
    });

    expect(pixel).toBeNull();
  });

  it('maps a viewport point to the correct source pixel in a centered contained image', () => {
    const pixel = mapViewportPointToImagePixel({ x: 50, y: 150 }, {
      left: 0,
      top: 0,
      width: 100,
      height: 200,
      right: 100,
      bottom: 200,
    }, {
      width: 100,
      height: 100,
    });

    expect(pixel).toEqual({ x: 50, y: 99 });
  });

  it('treats only pixels above the alpha threshold as interactive', () => {
    const raster: AlphaRaster = {
      width: 2,
      height: 2,
      alpha: new Uint8ClampedArray([
        0, 96,
        160, 255,
      ]),
    };

    expect(isAlphaHit(raster, { x: 1, y: 0 }, 128)).toBe(false);
    expect(isAlphaHit(raster, { x: 0, y: 1 }, 128)).toBe(true);
  });

  it('loads only the requested free-activity target raster', async () => {
    const tester = createAlphaHitTester({
      resolveSnapshot: createSnapshotResolver(),
    });

    expect(imageLoadCalls).toEqual([]);

    await tester.isInteractiveAt({
      mode: 'free-activity',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/free-activity.webp']);
  });

  it('loads only the requested free-activity target raster', async () => {
    const tester = createAlphaHitTester({
      resolveSnapshot: createSnapshotResolver(),
    });

    expect(imageLoadCalls).toEqual([]);

    await tester.isInteractiveAt({
      mode: 'free-activity',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/free-activity.webp']);
  });

  it('loads only the requested idle target raster', async () => {
    const tester = createAlphaHitTester({
      resolveSnapshot: createSnapshotResolver(),
    });

    expect(imageLoadCalls).toEqual([]);

    await tester.isInteractiveAt({
      mode: 'idle',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/idle.webp']);
  });

  it('loads only the requested working target raster', async () => {
    const tester = createAlphaHitTester({
      resolveSnapshot: createSnapshotResolver(),
    });

    expect(imageLoadCalls).toEqual([]);

    await tester.isInteractiveAt({
      mode: 'working',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/working.webp']);
  });

  it('uses the dedicated hit test source when one is configured', async () => {
    const imageManager = createPetImageManager({
      appearance: replacePetAssetSource(createTestAppearance(), 'working', {
        src: '/working.webp',
        hitTestSrc: '/working-mask.webp',
      }),
    });
    const tester = createAlphaHitTester({
      resolveSnapshot: (slot) => imageManager.resolveSnapshot(slot),
    });

    await tester.isInteractiveAt({
      mode: 'working',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/working-mask.webp']);
  });

  it('uses the shared resolved snapshot hitTestSrc rather than resolving assets ad hoc', async () => {
    const resolveSnapshot = vi.fn().mockReturnValue({
      slot: 'idle',
      assetKey: 'idle',
      src: '/idle.webp',
      hitTestSrc: '/idle-hit.webp',
    });

    const tester = createAlphaHitTester({ resolveSnapshot });

    await tester.isInteractiveAt({
      mode: 'idle',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(resolveSnapshot).toHaveBeenCalledWith('idle');
    expect(imageLoadCalls).toEqual(['/idle-hit.webp']);
  });

  it('does not reuse a shared mask when the displayed source changes', async () => {
    const resolveSnapshot = vi.fn((slot: PetMode) => ({
      slot,
      assetKey: 'shared-mask',
      src: `/${slot}.webp`,
      hitTestSrc: '/shared-mask.webp',
    }));
    const tester = createAlphaHitTester({ resolveSnapshot });

    await tester.isInteractiveAt({
      mode: 'idle',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });
    await tester.isInteractiveAt({
      mode: 'working',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/shared-mask.webp', '/shared-mask.webp']);
  });

  it('reloads the raster when the same asset key resolves to a different hit test source', async () => {
    const resolveSnapshot = vi.fn()
      .mockReturnValue({
        slot: 'idle',
        assetKey: 'shared-mask',
        src: '/idle.webp',
        hitTestSrc: '/shared-mask-a.webp',
      });
    const tester = createAlphaHitTester({ resolveSnapshot });

    await tester.isInteractiveAt({
      mode: 'idle',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });
    resolveSnapshot.mockReturnValue({
      slot: 'idle',
      assetKey: 'shared-mask',
      src: '/idle.webp',
      hitTestSrc: '/shared-mask-b.webp',
    });
    await tester.isInteractiveAt({
      mode: 'idle',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/shared-mask-a.webp', '/shared-mask-b.webp']);
  });

  it('keeps non-canvas createElement calls usable in the test environment', () => {
    const button = document.createElement('button');

    expect(button.tagName).toBe('BUTTON');
  });

  it('keeps the whole card click-through when the raster cannot be loaded', async () => {
    class RejectingImage extends MockImage {
      async decode(): Promise<void> {
        throw new Error('decode failed');
      }
    }

    vi.stubGlobal('Image', RejectingImage);

    const tester = createAlphaHitTester({
      resolveSnapshot: vi.fn().mockReturnValue({
        slot: 'idle',
        assetKey: 'idle',
        src: '/idle.webp',
        hitTestSrc: '/broken-hit.webp',
      }),
    });

    await expect(tester.isInteractiveAt({
      mode: 'idle',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 5, y: 5 },
    })).resolves.toBe(false);

    await expect(tester.isInteractiveAt({
      mode: 'idle',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 15, y: 15 },
    })).resolves.toBe(false);
  });

  it('uses the renderer snapshot without consulting the legacy mode resolver', async () => {
    const resolveSnapshot = vi.fn(() => ({ ...snapshot, hitTestSrc: '/legacy.webp' }));
    const tester = createAlphaHitTester({ resolveSnapshot });
    await expect(tester.isInteractiveAt({ ...hitArgs, snapshot })).resolves.toBe(true);
    expect(tester.isInteractiveAtSettled?.({ ...hitArgs, snapshot })).toBe(true);
    expect(resolveSnapshot).not.toHaveBeenCalled();
    expect(imageLoadCalls).toEqual([snapshot.hitTestSrc]);
  });

  it('thresholds the summed alpha of the crossfade and samples each displayed mask independently', async () => {
    const args = createHoverArgs();
    const resolveSnapshot = vi.fn(() => snapshot);
    const tester = createAlphaHitTester({ resolveSnapshot });
    const masks = [[255, 255, 0, 0], [1, 0, 255, 0]];
    for (const mask of masks) {
      canvasContext.getImageData.mockReturnValueOnce({
        data: new Uint8ClampedArray(mask.flatMap((alpha) => [0, 0, 0, alpha])),
      });
    }
    expect(tester.isInteractiveAtSettled?.(args)).toBe(false);
    expect(imageLoadCalls).toEqual([]);
    // 255 * .5 + 1 * .5 is a hit. A single opaque layer at .5 falls just short.
    await expect(tester.isInteractiveAt(args)).resolves.toBe(true);
    expect(tester.isInteractiveAtSettled?.(args)).toBe(true);
    const baseOnly = { ...args, point: { x: 8, y: 1 } };
    const hoverOnly = { ...args, point: { x: 1, y: 8 } };
    expect(tester.isInteractiveAtSettled?.(baseOnly)).toBe(false);
    expect(tester.isInteractiveAtSettled?.(hoverOnly)).toBe(false);
    args.image.style.opacity = '0.25';
    args.hoverLayer.image.style.opacity = '0.75';
    await expect(tester.isInteractiveAt(hoverOnly)).resolves.toBe(true);
    expect(tester.isInteractiveAtSettled?.(baseOnly)).toBe(false);
    expect(tester.isInteractiveAtSettled?.({ ...args, point: { x: 8, y: 8 } })).toBe(false);
    expect(resolveSnapshot).not.toHaveBeenCalled();
    expect(imageLoadCalls).toEqual([snapshot.hitTestSrc, hoverSnapshot.hitTestSrc]);
  });

  it('uses live hover geometry when idle has faded out and respects ancestor opacity and flipping', async () => {
    const args = createHoverArgs();
    args.image.style.opacity = '0';
    args.hoverLayer.image.style.opacity = '1';
    vi.mocked(args.hoverLayer.image.getBoundingClientRect).mockReturnValue(new DOMRect(20, 10, 10, 10));
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    await expect(tester.prepare?.(hoverSnapshot)).resolves.toBe(true);
    const moved = { ...args, point: { x: 21, y: 11 } };
    expect(tester.isInteractiveAtSettled?.(args)).toBe(false);
    expect(tester.isInteractiveAtSettled?.(moved)).toBe(true);
    expect(tester.isInteractiveAtSettled?.({ ...moved, transitioning: true })).toBe(false);
    args.image.parentElement!.style.opacity = '0.4';
    await expect(tester.isInteractiveAt(moved)).resolves.toBe(false);
    expect(imageLoadCalls).toEqual([hoverSnapshot.hitTestSrc]);
  });

  it('shares a pending hover preload without blocking hits on the visible base or accepting replaced art', async () => {
    const args = createHoverArgs();
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    await tester.prepare?.(snapshot);
    let finish!: () => void;
    vi.stubGlobal('Image', class extends MockImage {
      decode() { return new Promise<void>((resolve) => { finish = resolve; }); }
    });
    const preparing = tester.prepare?.(hoverSnapshot);
    args.image.style.opacity = '0.8';
    args.hoverLayer.image.style.opacity = '0.2';
    expect(tester.isInteractiveAtSettled?.(args)).toBe(true);
    await expect(tester.isInteractiveAt(args)).resolves.toBe(true);
    args.image.style.opacity = '0.2';
    args.hoverLayer.image.style.opacity = '0.8';
    expect(tester.isInteractiveAtSettled?.(args)).toBe(false);
    const probing = tester.isInteractiveAt(args);
    args.hoverLayer.image.src = '/replacement.webp';
    args.hoverLayer.snapshot.src = '/replacement.webp';
    finish();
    await expect(preparing).resolves.toBe(true);
    await expect(probing).resolves.toBe(false);
    expect(imageLoadCalls).toEqual([snapshot.hitTestSrc, hoverSnapshot.hitTestSrc]);
  });

  it('reports failed preparation and reuses hit-test failure backoff and invalidation', async () => {
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    vi.stubGlobal('Image', class extends MockImage {
      async decode() { throw new Error('unavailable'); }
    });
    await expect(tester.prepare?.(hoverSnapshot)).resolves.toBe(false);
    vi.stubGlobal('Image', MockImage);
    await expect(tester.prepare?.(hoverSnapshot)).resolves.toBe(false);
    tester.invalidate?.();
    await expect(tester.prepare?.(hoverSnapshot)).resolves.toBe(true);
    expect(imageLoadCalls).toEqual([hoverSnapshot.hitTestSrc, hoverSnapshot.hitTestSrc]);
  });

  it('treats an explicitly absent visual as a miss without a fallback source', async () => {
    const resolveSnapshot = vi.fn(() => snapshot);
    const tester = createAlphaHitTester({ resolveSnapshot });
    await expect(tester.isInteractiveAt({ ...hitArgs, snapshot: null })).resolves.toBe(false);
    expect(tester.isInteractiveAtSettled?.({ ...hitArgs, snapshot: null })).toBe(false);
    expect(resolveSnapshot).not.toHaveBeenCalled();
    expect(imageLoadCalls).toEqual([]);
  });

  it('reuses the same complete snapshot across modes and explicit invalidation', async () => {
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    await tester.isInteractiveAt(hitArgs);
    tester.invalidate?.('window-visible');
    await tester.isInteractiveAt({ ...hitArgs, mode: 'working' });
    expect(imageLoadCalls).toEqual([snapshot.hitTestSrc]);
    expect(tester.isInteractiveAtSettled?.(hitArgs)).toBe(true);
  });

  it('settled queries remain conservative and do not start or duplicate pending decodes', async () => {
    let finishDecode!: () => void;
    vi.stubGlobal('Image', class extends MockImage {
      decode() { return new Promise<void>((resolve) => { finishDecode = resolve; }); }
    });
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    expect(tester.isInteractiveAtSettled?.(hitArgs)).toBe(false);
    expect(imageLoadCalls).toEqual([]);
    const first = tester.isInteractiveAt(hitArgs);
    const second = tester.isInteractiveAt(hitArgs);
    expect(tester.isInteractiveAtSettled?.(hitArgs)).toBe(false);
    expect(imageLoadCalls).toEqual([snapshot.hitTestSrc]);
    finishDecode();
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    expect(tester.isInteractiveAtSettled?.(hitArgs)).toBe(true);
  });

  it('rejects a legacy resolver result that became stale during decoding', async () => {
    let finishDecode!: () => void;
    vi.stubGlobal('Image', class extends MockImage {
      decode() { return new Promise<void>((resolve) => { finishDecode = resolve; }); }
    });
    let current = snapshot;
    const tester = createAlphaHitTester({ resolveSnapshot: () => current });
    const pending = tester.isInteractiveAt(hitArgs);
    current = { ...snapshot, hitTestSrc: '/new-mask.webp' };
    finishDecode();
    await expect(pending).resolves.toBe(false);
    expect(tester.isInteractiveAtSettled?.(hitArgs)).toBe(false);
  });

  it('synchronously rejects transparent pixels after a successful raster load', async () => {
    canvasContext.getImageData.mockReturnValue({ data: new Uint8ClampedArray([
      0, 0, 0, 0, 0, 0, 0, 255,
      0, 0, 0, 128, 0, 0, 0, 127,
    ]) });
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(false);
    expect(tester.isInteractiveAtSettled?.(hitArgs)).toBe(false);
    expect(tester.isInteractiveAtSettled?.({ ...hitArgs, point: { x: 8, y: 1 } })).toBe(true);
    expect(tester.isInteractiveAtSettled?.({ ...hitArgs, point: { x: 1, y: 8 } })).toBe(true);
    expect(tester.isInteractiveAtSettled?.({ ...hitArgs, point: { x: 8, y: 8 } })).toBe(false);
  });

  it('uses exponential backoff with a bounded delay without repeating identical diagnostics', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Image', class extends MockImage {
      async decode() { throw new Error('unavailable'); }
    });
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    await tester.isInteractiveAt(hitArgs);
    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      const previousLoads = imageLoadCalls.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      await tester.isInteractiveAt(hitArgs);
      expect(imageLoadCalls).toHaveLength(previousLoads);
      await vi.advanceTimersByTimeAsync(1);
      await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(false);
      expect(imageLoadCalls).toHaveLength(previousLoads + 1);
    }
    expect(recordRendererDiagnostic).toHaveBeenCalledTimes(1);
  });

  it('recovers after explicit invalidation without waiting for the retry deadline', async () => {
    let fail = true;
    vi.stubGlobal('Image', class extends MockImage {
      async decode() { if (fail) throw new Error('protocol unavailable'); }
    });
    const onDiagnostic = vi.fn();
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot, onDiagnostic });
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(false);
    fail = false;
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(false);
    tester.invalidate?.('protocol-ready');
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(true);
    expect(imageLoadCalls).toHaveLength(2);
    expect(onDiagnostic.mock.calls.map(([event]) => event.phase)).toEqual(['decode', 'ready']);
    expect(recordRendererDiagnostic).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'pet-hit-test-raster-recovered' }));
  });

  it('retries a stable unsupported environment only after explicit invalidation', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Image', undefined);
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(false);
    vi.stubGlobal('Image', MockImage);
    await vi.advanceTimersByTimeAsync(600_000);
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(false);
    expect(imageLoadCalls).toEqual([]);
    tester.invalidate?.();
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(true);
  });

  it('times out a stalled decode and ignores its late success while a fresh retry recovers', async () => {
    vi.useFakeTimers();
    let finishOldDecode!: () => void;
    vi.stubGlobal('Image', class extends MockImage {
      decode() { return new Promise<void>((resolve) => { finishOldDecode = resolve; }); }
    });
    const onDiagnostic = vi.fn();
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot, onDiagnostic });
    const pending = tester.isInteractiveAt(hitArgs);
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(pending).resolves.toBe(false);
    expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ phase: 'timeout' }));
    finishOldDecode();
    await Promise.resolve();
    expect(tester.isInteractiveAtSettled?.(hitArgs)).toBe(false);
    vi.stubGlobal('Image', MockImage);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(true);
  });

  it.each(['image-not-ready', 'canvas-context', 'draw-image', 'get-image-data', 'security-error'] as const)(
    'classifies %s failures and permits recovery', async (phase) => {
      if (phase === 'image-not-ready') {
        vi.stubGlobal('Image', class extends MockImage { naturalWidth = 0; });
      } else if (phase === 'canvas-context') {
        getCanvasContext.mockReturnValue(null);
      } else if (phase === 'draw-image') {
        canvasContext.drawImage.mockImplementation(() => { throw new Error('draw failed'); });
      } else {
        canvasContext.getImageData.mockImplementation(() => {
          throw phase === 'security-error' ? new DOMException('tainted canvas', 'SecurityError') : new Error('read failed');
        });
      }
      const onDiagnostic = vi.fn();
      const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot, onDiagnostic });
      await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(false);
      expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ phase, snapshot, retry: true }));
      vi.stubGlobal('Image', MockImage);
      getCanvasContext.mockReturnValue(canvasContext);
      canvasContext.drawImage.mockReset();
      canvasContext.getImageData.mockReturnValue({ data: new Uint8ClampedArray(16).fill(255) });
      tester.invalidate?.();
      await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(true);
    },
  );

  it('keeps raw source URLs and errors out of persistent diagnostic input', async () => {
    const privateSnapshot = {
      assetKey: '/Users/private/secret-suite',
      src: 'asset://localhost/Users/private/secret.webp?token=private-token',
      hitTestSrc: 'data:image/png;base64,private-pixels',
    };
    vi.stubGlobal('Image', class extends MockImage {
      async decode() { throw new Error(privateSnapshot.src); }
    });
    const onDiagnostic = vi.fn();
    const tester = createAlphaHitTester({ resolveSnapshot: () => privateSnapshot, onDiagnostic });
    await tester.isInteractiveAt(hitArgs);
    const diagnostic = vi.mocked(recordRendererDiagnostic).mock.calls[0][0];
    const serialized = JSON.stringify(diagnostic);
    expect(serialized).not.toContain('private');
    expect(serialized).not.toContain('Users');
    expect(diagnostic.error).toBeUndefined();
    expect(diagnostic.payload).toMatchObject({ phase: 'decode', srcKind: 'asset', hitTestSrcKind: 'data' });
    expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ snapshot: privateSnapshot, error: expect.any(Error) }));
  });

  it('ignores exceptions from optional in-memory diagnostic observers', async () => {
    vi.stubGlobal('Image', class extends MockImage { async decode() { throw new Error('fail'); } });
    const tester = createAlphaHitTester({
      resolveSnapshot: () => snapshot,
      onDiagnostic: () => { throw new Error('observer failed'); },
    });
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(false);
  });

  it('sets anonymous CORS before assigning the image source', async () => {
    const ordering: string[] = [];
    vi.stubGlobal('Image', class extends MockImage {
      set crossOrigin(value: string) { ordering.push(`cors:${value}`); }
      set src(value: string) { ordering.push(`src:${value}`); }
    });
    await createAlphaHitTester({ resolveSnapshot: () => snapshot }).isInteractiveAt(hitArgs);
    expect(ordering).toEqual(['cors:anonymous', `src:${snapshot.hitTestSrc}`]);
  });

  it.each(['synchronous-load', 'already-complete'] as const)('handles %s images without decode()', async (mode) => {
    const removeEventListener = vi.fn();
    vi.stubGlobal('Image', class extends EventTarget {
      naturalWidth = 2;
      naturalHeight = 2;
      complete = mode === 'already-complete';
      set src(_value: string) {
        if (mode === 'synchronous-load') this.dispatchEvent(new Event('load'));
      }
      removeEventListener(...args: Parameters<EventTarget['removeEventListener']>) {
        removeEventListener(...args);
        super.removeEventListener(...args);
      }
    });
    await expect(createAlphaHitTester({ resolveSnapshot: () => snapshot }).isInteractiveAt(hitArgs)).resolves.toBe(true);
    expect(removeEventListener).toHaveBeenCalledTimes(2);
  });

  it('fails safely for already-complete broken images without decode()', async () => {
    vi.stubGlobal('Image', class extends EventTarget {
      complete = true;
      naturalWidth = 0;
      naturalHeight = 0;
    });
    const onDiagnostic = vi.fn();
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot, onDiagnostic });
    await expect(tester.isInteractiveAt(hitArgs)).resolves.toBe(false);
    expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ phase: 'image-not-ready' }));
  });

  it('samples the transformed visible canvas directly using continuous MSB-first clip masks', async () => {
    const { image, canvas } = createDisplayedClip();
    const resolveSnapshot = vi.fn(() => snapshot);
    const tester = createAlphaHitTester({ resolveSnapshot });
    const clipFrame = { canvas, mask: new Uint8Array([0x81, 0x40]) };
    const args = { ...hitArgs, image, clipFrame };
    // The 5 x 2 source occupies x=20..40, y=16..24 after contain and the card transform.
    for (const [x, y, hit] of [
      [22, 14, false], // letterbox
      [22, 18, true],  // bit 0
      [26, 18, false],
      [30, 22, true],  // bit 7 in the second row
      [34, 22, false], // bit 8
      [38, 22, true],  // bit 9
    ] as const) {
      const sample = { ...args, point: { x, y } };
      expect(tester.isInteractiveAtSettled?.(sample)).toBe(hit);
      await expect(tester.isInteractiveAt(sample)).resolves.toBe(hit);
    }
    const next = { ...args, point: { x: 34, y: 22 }, clipFrame: { canvas, mask: new Uint8Array([0, 0x80]) } };
    expect(tester.isInteractiveAtSettled?.(next)).toBe(true);
    await expect(tester.isInteractiveAt(next)).resolves.toBe(true);
    expect(resolveSnapshot).not.toHaveBeenCalled();
    expect(imageLoadCalls).toEqual([]);
    expect(getCanvasContext).not.toHaveBeenCalled();
  });

  it('keeps uncertain clip hits transparent even with an opaque cached still', async () => {
    const { card, image, canvas } = createDisplayedClip();
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    const still = { ...hitArgs, snapshot, clipFrame: null };
    await expect(tester.isInteractiveAt(still)).resolves.toBe(true);
    const args = { ...still, image, point: { x: 22, y: 18 }, clipFrame: { canvas, mask: new Uint8Array([0xff, 0xff]) } };
    expect(tester.isInteractiveAtSettled?.(args)).toBe(true);
    expect(tester.isInteractiveAtSettled?.({ ...args, transitioning: true })).toBe(false);
    await expect(tester.isInteractiveAt({ ...args, clipFrame: { canvas, mask: new Uint8Array([0xff]) } })).resolves.toBe(false);
    card.style.opacity = '0.9';
    await expect(tester.isInteractiveAt(args)).resolves.toBe(false);
    card.style.opacity = '1';
    card.dataset.petFaceVisibility = 'hidden';
    expect(tester.isInteractiveAtSettled?.(args)).toBe(false);
    delete card.dataset.petFaceVisibility;
    card.remove();
    await expect(tester.isInteractiveAt(args)).resolves.toBe(false);
  });

  it('checks the displayed image readiness and source even when the raster is cached', async () => {
    const { image } = createDisplayedImage();
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    const args = { ...hitArgs, snapshot, image };
    await expect(tester.isInteractiveAt(args)).resolves.toBe(true);
    expect(tester.isInteractiveAtSettled?.(args)).toBe(true);
    Object.defineProperty(image, 'complete', { configurable: true, value: false });
    expect(tester.isInteractiveAtSettled?.(args)).toBe(false);
    Object.defineProperty(image, 'complete', { configurable: true, value: true });
    image.src = '/new-image.webp';
    await expect(tester.isInteractiveAt(args)).resolves.toBe(false);
    image.src = snapshot.src;
    Object.defineProperty(image, 'currentSrc', { configurable: true, value: 'https://elsewhere.test/old.webp' });
    expect(tester.isInteractiveAtSettled?.(args)).toBe(false);
    await expect(tester.isInteractiveAt({ ...args, image: null })).resolves.toBe(false);
  });

  it('returns immediately for an unready visual instead of waiting on a raster decode', async () => {
    const { image } = createDisplayedImage();
    Object.defineProperty(image, 'complete', { configurable: true, value: false });
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    await expect(tester.isInteractiveAt({ ...hitArgs, snapshot, image })).resolves.toBe(false);
    expect(imageLoadCalls).toEqual([]);
  });

  it('does not accept a source replacement while its old raster is decoding', async () => {
    const { image } = createDisplayedImage();
    let finishDecode!: () => void;
    vi.stubGlobal('Image', class extends MockImage {
      decode() { return new Promise<void>((resolve) => { finishDecode = resolve; }); }
    });
    const displayedSnapshot = { ...snapshot };
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    const pending = tester.isInteractiveAt({ ...hitArgs, snapshot: displayedSnapshot, image });
    image.src = '/new-image.webp';
    displayedSnapshot.src = '/new-image.webp';
    finishDecode();
    await expect(pending).resolves.toBe(false);
  });

  it('rejects flipping visuals and accounts for live DOM opacity', async () => {
    const { card, image } = createDisplayedImage();
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    const args = { ...hitArgs, snapshot, image };
    await expect(tester.isInteractiveAt(args)).resolves.toBe(true);
    expect(tester.isInteractiveAtSettled?.({ ...args, transitioning: true })).toBe(false);
    card.classList.add('pet-card--flipping');
    expect(tester.isInteractiveAtSettled?.(args)).toBe(false);
    card.classList.remove('pet-card--flipping');
    image.style.opacity = '0.4';
    await expect(tester.isInteractiveAt(args)).resolves.toBe(false);
  });

  it('resamples image source and DOM geometry after asynchronous decoding', async () => {
    const { image } = createDisplayedImage();
    let finishDecode!: () => void;
    vi.stubGlobal('Image', class extends MockImage {
      decode() { return new Promise<void>((resolve) => { finishDecode = resolve; }); }
    });
    const tester = createAlphaHitTester({ resolveSnapshot: () => snapshot });
    const args = { ...hitArgs, snapshot, image };
    const pending = tester.isInteractiveAt(args);
    vi.mocked(image.getBoundingClientRect).mockReturnValue({
      ...hitArgs.cardRect, left: 20, right: 30, x: 20, y: 0, toJSON: () => ({}),
    });
    finishDecode();
    await expect(pending).resolves.toBe(false);
    expect(tester.isInteractiveAtSettled?.({ ...args, point: { x: 21, y: 1 } })).toBe(true);
    image.src = '/changed.webp';
    expect(tester.isInteractiveAtSettled?.({ ...args, point: { x: 21, y: 1 } })).toBe(false);
  });
});
