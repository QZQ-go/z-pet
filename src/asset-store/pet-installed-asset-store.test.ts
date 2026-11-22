import { describe, expect, it } from 'vitest';
import { resolveSuiteAppearanceSources } from './pet-asset-registry';
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from './pet-bundled-assets';
import {
  buildInstalledUserAssetRegistry,
  DEFAULT_INSTALLED_ASSET_STORE_INDEX,
  isSupportedInstalledAssetMime,
  isUserAssetId,
  resolveInstalledUserAssetPath,
  sanitizeInstalledAssetStoreIndex,
} from './pet-installed-asset-store';

describe('pet-installed-asset-store', () => {
  it('resolves immutable install paths and retains the legacy path adapter', () => {
    const asset = {
      assetId: 'user:upload/idle', src: 'asset://local/uploads/idle.webp',
      mime: 'image/webp' as const, size: 30, source: 'upload' as const,
    };
    expect(resolveInstalledUserAssetPath(asset)).toBe('uploads/idle.webp');
    const installedPath = `uploads/idle.${'a'.repeat(32)}.webp`;
    const sanitized = sanitizeInstalledAssetStoreIndex({ version: 1, assets: [{ ...asset, installedPath }] });
    expect(sanitized.assets[0]?.installedPath).toBe(installedPath);
    expect(resolveInstalledUserAssetPath(sanitized.assets[0]!)).toBe(installedPath);
    for (const invalidPath of [
      `uploads/other.${'a'.repeat(32)}.webp`,
      `uploads/../idle.${'a'.repeat(32)}.webp`,
      `uploads/idle.${'a'.repeat(32)}.png`,
      `/uploads/idle.${'a'.repeat(32)}.webp`,
    ]) {
      expect(resolveInstalledUserAssetPath({ ...asset, installedPath: invalidPath })).toBeNull();
      expect(sanitizeInstalledAssetStoreIndex({ version: 1, assets: [{ ...asset, installedPath: invalidPath }] }).assets).toEqual([]);
    }
  });

  it('starts with an empty versioned installed asset index', () => {
    expect(DEFAULT_INSTALLED_ASSET_STORE_INDEX).toEqual({
      version: 1,
      assets: [],
    });
  });

  it('recognizes supported installed asset mime types', () => {
    expect(isSupportedInstalledAssetMime('image/png')).toBe(true);
    expect(isSupportedInstalledAssetMime('image/webp')).toBe(true);
    expect(isSupportedInstalledAssetMime('image/jpeg')).toBe(false);
    expect(isSupportedInstalledAssetMime('image/svg+xml')).toBe(false);
  });

  it('recognizes only stable user asset ids', () => {
    expect(isUserAssetId('user:upload/idle')).toBe(true);
    expect(isUserAssetId('user:imported/pkg-1/idle')).toBe(true);
    expect(isUserAssetId('default-pet/idle')).toBe(false);
    expect(isUserAssetId('user:upload/../idle')).toBe(false);
    expect(isUserAssetId('user:upload/')).toBe(false);
    expect(isUserAssetId('user:upload/file://private')).toBe(false);
  });

  it('sanitizes a valid installed asset index', () => {
    expect(sanitizeInstalledAssetStoreIndex({
      version: 1,
      assets: [
        {
          assetId: ' user:upload/idle ',
          src: 'asset://local/idle.webp',
          hitTestSrc: 'asset://local/idle-mask.webp',
          originalName: ' Idle Pet ',
          mime: 'image/webp',
          size: 12345.7,
          imageSize: { width: 512, height: 384 },
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          transparentBounds: {
            imageSha256: 'ABCDEFABCDEFABCDEFABCDEFABCDEFABCDEFABCDEFABCDEFABCDEFABCDEFABCD',
            alphaThreshold: 96,
            algorithmVersion: 1,
            bounds: {
              left: 0.1,
              top: 0.2,
              right: 0.9,
              bottom: 0.8,
            },
            visiblePixelRatio: 0.42,
          },
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/rest-phone',
          src: 'asset://local/rest-phone.png',
          mime: 'image/png',
          size: 2048,
          imageSize: { width: 256.4, height: 128.6 },
          source: 'imported',
          packageId: ' pkg-1 ',
        },
      ],
    })).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/idle.webp',
          hitTestSrc: 'asset://local/idle-mask.webp',
          originalName: 'Idle Pet',
          mime: 'image/webp',
          size: 12346,
          imageSize: { width: 512, height: 384 },
          transparentBounds: {
            imageSha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
            alphaThreshold: 96,
            algorithmVersion: 1,
            bounds: {
              left: 0.1,
              top: 0.2,
              right: 0.9,
              bottom: 0.8,
            },
            visiblePixelRatio: 0.42,
          },
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/rest-phone',
          src: 'asset://local/rest-phone.png',
          mime: 'image/png',
          size: 2048,
          imageSize: { width: 256, height: 129 },
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    });
  });

  it('drops invalid installed asset entries during sanitization', () => {
    expect(sanitizeInstalledAssetStoreIndex({
      version: 1,
      assets: [
        {
          assetId: 'default-pet/idle',
          src: 'asset://local/system.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
        {
          assetId: 'user:upload/missing-src',
          src: '',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
        {
          assetId: 'user:upload/jpeg',
          src: 'asset://local/jpeg.jpg',
          mime: 'image/jpeg',
          size: 100,
          source: 'upload',
        },
        {
          assetId: 'user:upload/zero-size',
          src: 'asset://local/zero.webp',
          mime: 'image/webp',
          size: 0,
          source: 'upload',
        },
        {
          assetId: 'user:upload/bad-source',
          src: 'asset://local/source.webp',
          mime: 'image/webp',
          size: 100,
          source: 'system',
        },
        {
          assetId: 'user:upload/valid',
          src: 'asset://local/valid.webp',
          mime: 'image/webp',
          size: 100,
          imageSize: { width: 0, height: 256 },
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          transparentBounds: {
            imageSha256: '0000000000000000000000000000000000000000000000000000000000000000',
            alphaThreshold: 96,
            algorithmVersion: 1,
            bounds: {
              left: 0,
              top: 0,
              right: 1,
              bottom: 1,
            },
          },
          source: 'upload',
        },
      ],
    })).toEqual({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/valid',
          src: 'asset://local/valid.webp',
          mime: 'image/webp',
          size: 100,
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          source: 'upload',
        },
      ],
    });
  });

  it('falls back to an empty index for unsupported index versions', () => {
    expect(sanitizeInstalledAssetStoreIndex({
      version: 2,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/idle.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
      ],
    })).toEqual(DEFAULT_INSTALLED_ASSET_STORE_INDEX);
  });

  it('builds an installed user asset registry from sanitized index entries', () => {
    expect(buildInstalledUserAssetRegistry({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/idle',
          src: 'asset://local/idle.webp',
          hitTestSrc: 'asset://local/idle-mask.webp',
          mime: 'image/webp',
          size: 100,
          imageSize: { width: 512, height: 256 },
          sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          transparentBounds: {
            imageSha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
            alphaThreshold: 96,
            algorithmVersion: 1,
            bounds: {
              left: 0.1,
              top: 0.2,
              right: 0.9,
              bottom: 0.8,
            },
          },
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/working',
          src: 'asset://local/working.png',
          mime: 'image/png',
          size: 200,
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    })).toMatchObject({
      'user:upload/idle': {
        type: 'user',
        assetId: 'user:upload/idle',
        src: 'asset://local/idle.webp',
        hitTestSrc: 'asset://local/idle-mask.webp',
        geometryMetadata: {
          assetIdentity: {
            assetId: 'user:upload/idle',
            indexedSrc: 'asset://local/idle.webp',
            sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
          },
          imageSize: { width: 512, height: 256 },
          transparentBounds: {
            imageSha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
            alphaThreshold: 96,
            algorithmVersion: 1,
            bounds: {
              left: 0.1,
              top: 0.2,
              right: 0.9,
              bottom: 0.8,
            },
          },
        },
      },
      'user:imported/pkg-1/working': {
        type: 'user',
        assetId: 'user:imported/pkg-1/working',
        src: 'asset://local/working.png',
        hitTestSrc: 'asset://local/working.png',
      },
    });
  });

  it('rebuilds runtime src values from installed asset paths when a source resolver is provided', () => {
    expect(buildInstalledUserAssetRegistry({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/ganyu-idle',
          src: 'asset:///stale/manual-url.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
        {
          assetId: 'user:imported/pkg-1/working',
          src: 'asset:///stale/imported-url.png',
          mime: 'image/png',
          size: 200,
          source: 'imported',
          packageId: 'pkg-1',
        },
      ],
    }, {
      resolveAssetSrc: (asset) => `runtime://${asset.assetId}`,
    })).toMatchObject({
      'user:upload/ganyu-idle': {
        type: 'user',
        assetId: 'user:upload/ganyu-idle',
        src: 'runtime://user:upload/ganyu-idle',
        hitTestSrc: 'runtime://user:upload/ganyu-idle',
      },
      'user:imported/pkg-1/working': {
        type: 'user',
        assetId: 'user:imported/pkg-1/working',
        src: 'runtime://user:imported/pkg-1/working',
        hitTestSrc: 'runtime://user:imported/pkg-1/working',
      },
    });
  });

  it('feeds installed user asset registry into suite appearance resolution', () => {
    const installedAssetRegistry = buildInstalledUserAssetRegistry({
      version: 1,
      assets: [
        {
          assetId: 'user:upload/working',
          src: 'asset://local/working.webp',
          mime: 'image/webp',
          size: 100,
          source: 'upload',
        },
      ],
    });

    expect(resolveSuiteAppearanceSources({
      appearanceSources: {
        idle: '/stale-idle.webp',
        working: '/stale-working.webp',
        'free-activity': '/existing-rest-phone.webp',
      },
      appearanceRefs: {
        idle: { type: 'system', assetId: 'default-pet/idle' },
        working: { type: 'user', assetId: 'user:upload/working' },
        'free-activity': { type: 'user', assetId: 'user:upload/missing' },
      },
      installedAssetRegistry,
    })).toEqual({
      idle: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
      working: 'asset://local/working.webp',
      'free-activity': '/existing-rest-phone.webp',
    });
  });
});
