// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig, replacePetAssetSource } from './pet-appearance';
import { resolveContainedImageRect } from './pet-geometry';
import { type AlphaRaster, createAlphaHitTester, isAlphaHit, mapViewportPointToImagePixel } from './pet-hit-test';
import { createPetImageManager } from './pet-image-manager';

const imageLoadCalls: string[] = [];
let originalCreateElement: typeof document.createElement;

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
    'rest-phone': '/rest-phone.webp',
    'rest-tiptoe': '/rest-tiptoe.webp',
    'rest-popsicle': '/rest-popsicle.webp',
    'feedback-head-pat': '/feedback-head-pat.webp',
    'feedback-shy': '/feedback-shy.webp',
  });
}

function createSnapshotResolver() {
  const imageManager = createPetImageManager({
    appearance: createTestAppearance(),
  });

  return (slot: 'idle' | 'working' | 'rest-phone' | 'rest-tiptoe' | 'rest-popsicle' | 'feedback-head-pat' | 'feedback-shy') => imageManager.resolveSnapshot(slot);
}

describe('pet-hit-test', () => {
  beforeEach(() => {
    imageLoadCalls.length = 0;
    originalCreateElement = document.createElement.bind(document);
    vi.stubGlobal('Image', MockImage);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName !== 'canvas') {
        return originalCreateElement(tagName);
      }

      return {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: vi.fn(),
          getImageData: () => ({
            data: new Uint8ClampedArray([
              0, 0, 0, 255,
              0, 0, 0, 255,
              0, 0, 0, 255,
              0, 0, 0, 255,
            ]),
          }),
        }),
      } as unknown as HTMLCanvasElement;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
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

  it('loads only the requested rest-phone target raster', async () => {
    const tester = createAlphaHitTester({
      resolveSnapshot: createSnapshotResolver(),
    });

    expect(imageLoadCalls).toEqual([]);

    await tester.isInteractiveAt({
      mode: 'rest-phone',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/rest-phone.webp']);
  });

  it('loads only the requested rest-tiptoe target raster', async () => {
    const tester = createAlphaHitTester({
      resolveSnapshot: createSnapshotResolver(),
    });

    expect(imageLoadCalls).toEqual([]);

    await tester.isInteractiveAt({
      mode: 'rest-tiptoe',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/rest-tiptoe.webp']);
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

  it('reuses cached rasters for repeated resolved asset keys', async () => {
    const resolveSnapshot = vi.fn((slot: 'idle' | 'working' | 'rest-phone' | 'rest-tiptoe' | 'rest-popsicle' | 'feedback-head-pat' | 'feedback-shy') => ({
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

    expect(imageLoadCalls).toEqual(['/shared-mask.webp']);
  });

  it('reloads the raster when the same asset key resolves to a different hit test source', async () => {
    const resolveSnapshot = vi.fn()
      .mockReturnValueOnce({
        slot: 'idle',
        assetKey: 'shared-mask',
        src: '/idle.webp',
        hitTestSrc: '/shared-mask-a.webp',
      })
      .mockReturnValueOnce({
        slot: 'idle',
        assetKey: 'shared-mask',
        src: '/idle.webp',
        hitTestSrc: '/shared-mask-b.webp',
      });
    const tester = createAlphaHitTester({ resolveSnapshot });

    await tester.isInteractiveAt({
      mode: 'idle',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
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

  it('falls back to card bounds when the resolved raster cannot be loaded', async () => {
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
    })).resolves.toBe(true);

    await expect(tester.isInteractiveAt({
      mode: 'idle',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 15, y: 15 },
    })).resolves.toBe(false);
  });
});
