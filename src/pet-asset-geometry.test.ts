import { describe, expect, it, vi } from 'vitest';
import { createPetAssetGeometryResolver } from './pet-asset-geometry';
import type { PetVisualGeometry } from './pet-geometry';

describe('pet-asset-geometry', () => {
  it('returns a ready geometry snapshot when the runtime loader resolves geometry', async () => {
    const geometry: PetVisualGeometry = {
      bounds: {
        left: 0.1,
        top: 0.2,
        right: 0.9,
        bottom: 0.8,
      },
      imageSize: {
        width: 100,
        height: 200,
      },
    };
    const loadVisualGeometry = vi.fn(async () => geometry);
    const resolver = createPetAssetGeometryResolver({ loadVisualGeometry });

    await expect(resolver.resolve({
      imageUrl: '/pet.webp',
      alphaThreshold: 96,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
    })).resolves.toEqual({
      status: 'ready',
      imageUrl: '/pet.webp',
      alphaThreshold: 96,
      geometry,
      source: 'computed',
    });

    expect(loadVisualGeometry).toHaveBeenCalledWith('/pet.webp', 96);
  });

  it('returns a full-frame fallback snapshot when the runtime loader cannot resolve geometry', async () => {
    const loadVisualGeometry = vi.fn(async () => null);
    const resolver = createPetAssetGeometryResolver({ loadVisualGeometry });

    await expect(resolver.resolve({
      imageUrl: '/broken.webp',
      alphaThreshold: 96,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
    })).resolves.toEqual({
      status: 'fallback',
      imageUrl: '/broken.webp',
      alphaThreshold: 96,
      geometry: {
        bounds: {
          left: 0,
          top: 0,
          right: 1,
          bottom: 1,
        },
        imageSize: {
          width: 320,
          height: 440,
        },
      },
      source: 'full-frame-fallback',
    });
  });

  it('returns a full-frame fallback snapshot when the runtime loader rejects', async () => {
    const loadVisualGeometry = vi.fn(async () => {
      throw new Error('decode failed');
    });
    const resolver = createPetAssetGeometryResolver({ loadVisualGeometry });

    await expect(resolver.resolve({
      imageUrl: '/decode-error.webp',
      alphaThreshold: 96,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
    })).resolves.toMatchObject({
      status: 'fallback',
      imageUrl: '/decode-error.webp',
      alphaThreshold: 96,
      geometry: {
        bounds: {
          left: 0,
          top: 0,
          right: 1,
          bottom: 1,
        },
        imageSize: {
          width: 320,
          height: 440,
        },
      },
      source: 'full-frame-fallback',
    });
  });
});
