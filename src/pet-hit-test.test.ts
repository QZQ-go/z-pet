// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('returns null when the point is inside the card but outside the rendered image bounds', () => {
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

  it('maps a viewport point to the correct source pixel in a bottom-aligned contained image', () => {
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

    expect(pixel).toEqual({ x: 50, y: 50 });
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

  it('requests the rest-phone raster when the pet is resting with the phone pose', async () => {
    const tester = createAlphaHitTester({
      idleAssetUrl: '/idle.png',
      workingAssetUrl: '/working.png',
      restPhoneAssetUrl: '/rest-phone.webp',
      restTiptoeAssetUrl: '/rest-tiptoe.webp',
    });

    await tester.isInteractiveAt({
      mode: 'rest-phone',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toContain('/rest-phone.webp');
  });

  it('requests the rest-tiptoe raster when the pet is resting with the tiptoe pose', async () => {
    const tester = createAlphaHitTester({
      idleAssetUrl: '/idle.png',
      workingAssetUrl: '/working.png',
      restPhoneAssetUrl: '/rest-phone.webp',
      restTiptoeAssetUrl: '/rest-tiptoe.webp',
    });

    await tester.isInteractiveAt({
      mode: 'rest-tiptoe',
      cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      point: { x: 1, y: 1 },
    });

    expect(imageLoadCalls).toContain('/rest-tiptoe.webp');
  });
});
