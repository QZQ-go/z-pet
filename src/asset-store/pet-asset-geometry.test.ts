import { describe, expect, it, vi } from 'vitest';
import {
  PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
  createPetAssetGeometryResolver,
} from './pet-asset-geometry';
import type { LoadPetVisualGeometry } from './pet-asset-geometry';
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

  it('notifies when runtime computation produces ready geometry', async () => {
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
    const onComputedGeometry = vi.fn();
    const resolver = createPetAssetGeometryResolver({
      loadVisualGeometry,
      onComputedGeometry,
    });

    await resolver.resolve({
      imageUrl: '/computed.webp',
      alphaThreshold: 96,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
    });

    expect(onComputedGeometry).toHaveBeenCalledWith({
      imageUrl: '/computed.webp',
      alphaThreshold: 96,
      geometry,
    });
  });

  it('returns cached geometry snapshots for repeated successful resolves', async () => {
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
    const options = {
      imageUrl: '/cached.webp',
      alphaThreshold: 96,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
    };

    await expect(resolver.resolve(options)).resolves.toMatchObject({
      status: 'ready',
      source: 'computed',
      geometry,
    });
    await expect(resolver.resolve(options)).resolves.toMatchObject({
      status: 'ready',
      source: 'cached',
      geometry,
    });

    expect(loadVisualGeometry).toHaveBeenCalledTimes(1);
    expect(loadVisualGeometry).toHaveBeenCalledWith('/cached.webp', 96);
  });

  it('keeps geometry cache entries isolated by alpha threshold', async () => {
    const lowThresholdGeometry: PetVisualGeometry = {
      bounds: {
        left: 0,
        top: 0,
        right: 1,
        bottom: 1,
      },
      imageSize: {
        width: 100,
        height: 200,
      },
    };
    const highThresholdGeometry: PetVisualGeometry = {
      bounds: {
        left: 0.25,
        top: 0.1,
        right: 0.75,
        bottom: 0.9,
      },
      imageSize: {
        width: 100,
        height: 200,
      },
    };
    const loadVisualGeometry = vi.fn(async (_imageUrl: string, alphaThreshold: number) =>
      alphaThreshold === 8 ? lowThresholdGeometry : highThresholdGeometry,
    );
    const resolver = createPetAssetGeometryResolver({ loadVisualGeometry });

    await expect(resolver.resolve({
      imageUrl: '/threshold.webp',
      alphaThreshold: 8,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
    })).resolves.toMatchObject({
      source: 'computed',
      geometry: lowThresholdGeometry,
    });
    await expect(resolver.resolve({
      imageUrl: '/threshold.webp',
      alphaThreshold: 96,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
    })).resolves.toMatchObject({
      source: 'computed',
      geometry: highThresholdGeometry,
    });
    await expect(resolver.resolve({
      imageUrl: '/threshold.webp',
      alphaThreshold: 8,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
    })).resolves.toMatchObject({
      source: 'cached',
      geometry: lowThresholdGeometry,
    });

    expect(loadVisualGeometry).toHaveBeenCalledTimes(2);
  });

  it('uses matching transparent bounds metadata without invoking the runtime loader', async () => {
    const loadVisualGeometry = vi.fn<LoadPetVisualGeometry>();
    const onComputedGeometry = vi.fn();
    const resolver = createPetAssetGeometryResolver({
      loadVisualGeometry,
      onComputedGeometry,
    });

    await expect(resolver.resolve({
      imageUrl: '/persisted.webp',
      alphaThreshold: 96,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
      metadata: {
        imageSize: {
          width: 640,
          height: 320,
        },
        transparentBounds: {
          imageSha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          alphaThreshold: 96,
          algorithmVersion: PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
          bounds: {
            left: 0.1,
            top: 0.2,
            right: 0.9,
            bottom: 0.8,
          },
        },
      },
    })).resolves.toEqual({
      status: 'ready',
      imageUrl: '/persisted.webp',
      alphaThreshold: 96,
      geometry: {
        imageSize: {
          width: 640,
          height: 320,
        },
        bounds: {
          left: 0.1,
          top: 0.2,
          right: 0.9,
          bottom: 0.8,
        },
      },
      source: 'metadata-cache',
    });

    expect(loadVisualGeometry).not.toHaveBeenCalled();
    expect(onComputedGeometry).not.toHaveBeenCalled();
  });

  it('ignores transparent bounds metadata when the alpha threshold does not match', async () => {
    const loadVisualGeometry = vi.fn(async () => null);
    const resolver = createPetAssetGeometryResolver({ loadVisualGeometry });

    await expect(resolver.resolve({
      imageUrl: '/threshold-mismatch.webp',
      alphaThreshold: 8,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
      metadata: {
        imageSize: {
          width: 640,
          height: 320,
        },
        transparentBounds: {
          imageSha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          alphaThreshold: 96,
          algorithmVersion: PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
          bounds: {
            left: 0.1,
            top: 0.2,
            right: 0.9,
            bottom: 0.8,
          },
        },
      },
    })).resolves.toMatchObject({
      status: 'fallback',
      source: 'metadata-fallback',
      geometry: {
        imageSize: {
          width: 640,
          height: 320,
        },
        bounds: {
          left: 0,
          top: 0,
          right: 1,
          bottom: 1,
        },
      },
    });

    expect(loadVisualGeometry).toHaveBeenCalledWith('/threshold-mismatch.webp', 8);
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

  it('uses a new cache identity for replacement bytes served at the same URL', async () => {
    const oldGeometry = {
      imageSize: { width: 160, height: 240 },
      bounds: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 },
    };
    const newGeometry = {
      imageSize: { width: 320, height: 240 },
      bounds: { left: 0.2, top: 0.3, right: 0.8, bottom: 0.7 },
    };
    let finishOldMeasurement!: (value: PetVisualGeometry) => void;
    const oldMeasurement = new Promise<PetVisualGeometry>((resolve) => { finishOldMeasurement = resolve; });
    const loadVisualGeometry = vi.fn<LoadPetVisualGeometry>()
      .mockReturnValueOnce(oldMeasurement)
      .mockResolvedValueOnce(newGeometry);
    const onComputedGeometry = vi.fn();
    const resolver = createPetAssetGeometryResolver({ loadVisualGeometry, onComputedGeometry });
    const imageUrl = '/same-url-replacement.webp';
    const options = { imageUrl, alphaThreshold: 96, stageBaseSize: { width: 320, height: 440 } };
    const oldIdentity = { assetId: 'user:upload/idle', indexedSrc: imageUrl, revision: 1 };
    const newIdentity = { ...oldIdentity, revision: 2 };

    const staleResult = resolver.resolve({ ...options, metadata: { assetIdentity: oldIdentity } });
    const replacementRequest = { ...options, metadata: { assetIdentity: newIdentity } };
    await expect(resolver.resolve(replacementRequest)).resolves.toMatchObject({ geometry: newGeometry });
    finishOldMeasurement(oldGeometry);
    await expect(staleResult).resolves.toMatchObject({ status: 'fallback' });
    await expect(resolver.resolve(replacementRequest)).resolves.toMatchObject({ source: 'cached', geometry: newGeometry });
    expect(loadVisualGeometry.mock.calls[0]?.[2]).not.toBe(loadVisualGeometry.mock.calls[1]?.[2]);
    expect(onComputedGeometry).toHaveBeenCalledExactlyOnceWith({
      imageUrl, alphaThreshold: 96, geometry: newGeometry, assetIdentity: newIdentity,
    });
  });

  it('ignores bounds metadata from a different asset hash', async () => {
    const resolver = createPetAssetGeometryResolver({ loadVisualGeometry: vi.fn(async () => null) });
    const imageUrl = '/wrong-hash.webp';
    await expect(resolver.resolve({
      imageUrl,
      alphaThreshold: 96,
      stageBaseSize: { width: 320, height: 440 },
      metadata: {
        assetIdentity: { assetId: 'user:upload/idle', indexedSrc: imageUrl, sha256: 'a'.repeat(64) },
        imageSize: { width: 640, height: 320 },
        transparentBounds: {
          imageSha256: 'b'.repeat(64),
          alphaThreshold: 96,
          algorithmVersion: PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
          bounds: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 },
        },
      },
    })).resolves.toMatchObject({ status: 'fallback', source: 'metadata-fallback' });
  });

  it('uses asset image size metadata for fallback geometry when runtime decoding fails', async () => {
    const loadVisualGeometry = vi.fn(async () => null);
    const resolver = createPetAssetGeometryResolver({ loadVisualGeometry });

    await expect(resolver.resolve({
      imageUrl: '/metadata-only.webp',
      alphaThreshold: 96,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
      metadata: {
        imageSize: {
          width: 640,
          height: 320,
        },
      },
    })).resolves.toEqual({
      status: 'fallback',
      imageUrl: '/metadata-only.webp',
      alphaThreshold: 96,
      geometry: {
        bounds: {
          left: 0,
          top: 0,
          right: 1,
          bottom: 1,
        },
        imageSize: {
          width: 640,
          height: 320,
        },
      },
      source: 'metadata-fallback',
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

  it('does not cache fallback snapshots over later successful geometry', async () => {
    const geometry: PetVisualGeometry = {
      bounds: {
        left: 0.2,
        top: 0.3,
        right: 0.8,
        bottom: 0.7,
      },
      imageSize: {
        width: 400,
        height: 300,
      },
    };
    const loadVisualGeometry = vi
      .fn<LoadPetVisualGeometry>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(geometry);
    const resolver = createPetAssetGeometryResolver({ loadVisualGeometry });
    const options = {
      imageUrl: '/recovers.webp',
      alphaThreshold: 96,
      stageBaseSize: {
        width: 320,
        height: 440,
      },
    };

    await expect(resolver.resolve(options)).resolves.toMatchObject({
      status: 'fallback',
      source: 'full-frame-fallback',
    });
    await expect(resolver.resolve(options)).resolves.toMatchObject({
      status: 'ready',
      source: 'computed',
      geometry,
    });

    expect(loadVisualGeometry).toHaveBeenCalledTimes(2);
  });
});
