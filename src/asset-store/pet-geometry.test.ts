// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadPetVisualGeometry,
  resolveContainedImageRect,
  resolvePetVisualBoundsFromImageData,
  resolvePetVisiblePixelRatioFromImageData,
} from './pet-geometry';

const originalCreateElement = document.createElement.bind(document);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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
    expect(resolvePetVisiblePixelRatioFromImageData(imageData, width, height, 8)).toBeCloseTo(11 / 25);
    expect(resolvePetVisiblePixelRatioFromImageData(imageData, width, height, 96)).toBeCloseTo(1);
  });

  it('measures visible pixel coverage within the silhouette bounds despite transparent padding', () => {
    const createPaddedShape = (width: number, height: number, left: number, top: number) => {
      const imageData = new Uint8ClampedArray(width * height * 4);
      for (let y = top; y < top + 3; y += 1) {
        for (let x = left; x < left + 2; x += 1) {
          imageData[((y * width) + x) * 4 + 3] = 255;
        }
      }
      return resolvePetVisiblePixelRatioFromImageData(imageData, width, height, 96);
    };

    expect(createPaddedShape(5, 7, 1, 2)).toBe(1);
    expect(createPaddedShape(11, 6, 6, 1)).toBe(1);
  });

  it('centers the contained image rect inside a taller subject frame', () => {
    expect(resolveContainedImageRect({ width: 100, height: 200 }, { width: 100, height: 100 })).toEqual({
      left: 0,
      top: 50,
      width: 100,
      height: 100,
    });
  });

  it('keeps cached visual geometry separate for different alpha thresholds on the same image URL', async () => {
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

    let installedWidth = width;
    let failDecode = false;
    class FakeImage {
      src = '';
      naturalWidth = installedWidth;
      naturalHeight = height;

      async decode(): Promise<void> {
        if (failDecode) throw new Error('decode failed');
      }
    }

    vi.stubGlobal('Image', FakeImage);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName);

      if (tagName.toLowerCase() !== 'canvas') {
        return element;
      }

      const context = {
        drawImage() {},
        getImageData() {
          return {
            data: imageData,
            width,
            height,
            colorSpace: 'srgb',
          } as ImageData;
        },
      } satisfies Pick<CanvasRenderingContext2D, 'drawImage' | 'getImageData'>;

      vi.spyOn(element as HTMLCanvasElement, 'getContext').mockReturnValue(
        context as unknown as CanvasRenderingContext2D,
      );

      return element;
    });

    await expect(loadPetVisualGeometry('/same-threshold-cache-image.webp', 8)).resolves.toMatchObject({
      bounds: {
        left: 0,
        top: 0,
        right: 1,
        bottom: 1,
      },
    });

    await expect(loadPetVisualGeometry('/same-threshold-cache-image.webp', 96)).resolves.toMatchObject({
      bounds: {
        left: 0.2,
        top: 0.2,
        right: 0.8,
        bottom: 0.8,
      },
    });

    const url = '/same-url-two-revisions.webp';
    await expect(loadPetVisualGeometry(url, 96, 'first')).resolves.toMatchObject({
      imageSize: { width: 5, height: 5 },
    });
    installedWidth = 4;
    failDecode = true;
    await expect(loadPetVisualGeometry(url, 96, 'second')).resolves.toBeNull();
    failDecode = false;
    await expect(loadPetVisualGeometry(url, 96, 'second')).resolves.toMatchObject({
      imageSize: { width: 4, height: 5 },
    });
  });
});
