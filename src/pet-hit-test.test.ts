// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig, replacePetAssetSource } from './pet-appearance';
import { resolveContainedImageRect } from './pet-geometry';
import { type AlphaRaster, createAlphaHitTester, isAlphaHit, mapViewportPointToImagePixel } from './pet-hit-test';

const imageLoadCalls: string[] = [];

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
  });
}

describe('pet-hit-test', () => {
  beforeEach(() => {
    imageLoadCalls.length = 0;
    vi.stubGlobal('Image', MockImage);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName !== 'canvas') {
        return document.createElement(tagName);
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
      appearance: createTestAppearance(),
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
      appearance: createTestAppearance(),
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
      appearance: createTestAppearance(),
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
      appearance: createTestAppearance(),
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
    const tester = createAlphaHitTester({
      appearance: replacePetAssetSource(createTestAppearance(), 'working', {
        src: '/working.webp',
        hitTestSrc: '/working-mask.webp',
      }),
    });

    await tester.isInteractiveAt({
      mode: 'working',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toEqual(['/working-mask.webp']);
  });
});
