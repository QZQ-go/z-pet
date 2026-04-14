import { describe, expect, it } from 'vitest';
import { resolveContainedImageRect, resolvePetVisualBoundsFromImageData } from './pet-geometry';

describe('pet-geometry', () => {
  it('keeps faint translucent fringes out of the visual bounds when using a stricter threshold', () => {
    const width = 5;
    const height = 5;
    const imageData = new Uint8ClampedArray(width * height * 4);

    const setAlpha = (x: number, y: number, alpha: number): void => {
      imageData[((y * width) + x) * 4 + 3] = alpha;
    };

    for (let y = 1; y <= 3; y += 1) {
      for (let x = 1; x <= 3; x += 1) {
        setAlpha(x, y, 255);
      }
    }

    setAlpha(0, 0, 24);
    setAlpha(4, 4, 24);

    expect(resolvePetVisualBoundsFromImageData(imageData, width, height, 8)).toEqual({
      left: 0,
      top: 0,
      right: 1,
      bottom: 1,
    });

    expect(resolvePetVisualBoundsFromImageData(imageData, width, height, 96)).toEqual({
      left: 0.2,
      top: 0.2,
      right: 0.8,
      bottom: 0.8,
    });
  });

  it('centers the contained image rect inside a taller subject frame', () => {
    expect(resolveContainedImageRect({ width: 100, height: 200 }, { width: 100, height: 100 })).toEqual({
      left: 0,
      top: 50,
      width: 100,
      height: 100,
    });
  });
});
