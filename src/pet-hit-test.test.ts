import { describe, expect, it } from 'vitest';
import { isAlphaHit, mapViewportPointToImagePixel, type AlphaRaster } from './pet-hit-test';

describe('pet-hit-test', () => {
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
});
