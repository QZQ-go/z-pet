import { describe, expect, it } from 'vitest';
import {
  BUNDLED_SYSTEM_GALLERY_ITEMS,
  DEFAULT_BUNDLED_PET_ASSET_SOURCES,
} from './pet-bundled-assets';
import {
  BUILT_IN_ASSET_REGISTRY,
  DEFAULT_SYSTEM_AVATAR_ASSET_ID,
  resolveSuiteAppearanceSources,
} from './pet-asset-registry';

describe('pet-asset-registry', () => {
  it('registers the default suite avatar as a stable system asset', () => {
    expect(BUILT_IN_ASSET_REGISTRY[DEFAULT_SYSTEM_AVATAR_ASSET_ID]).toMatchObject({
      type: 'system',
      assetId: DEFAULT_SYSTEM_AVATAR_ASSET_ID,
    });
    expect(BUILT_IN_ASSET_REGISTRY[DEFAULT_SYSTEM_AVATAR_ASSET_ID]?.src).toBeTruthy();
  });
  it('registers default system pet assets by stable asset id', () => {
    expect(BUILT_IN_ASSET_REGISTRY['default-pet/idle']).toEqual({
      type: 'system',
      assetId: 'default-pet/idle',
      src: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
      hitTestSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
    });
    expect(BUILT_IN_ASSET_REGISTRY['default-pet/feedback-phone-call']?.src).toBe(
      DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-phone-call'],
    );
  });

  it('registers bundled system gallery additions by stable asset id', () => {
    const phoneAlt = BUNDLED_SYSTEM_GALLERY_ITEMS.find(
      (item) => item.id === 'bundled-xiaoz-rest-phone-2',
    );

    expect(phoneAlt).toBeDefined();
    expect(BUILT_IN_ASSET_REGISTRY['bundled/xiaoz-rest-phone-2']).toEqual({
      type: 'system',
      assetId: 'bundled/xiaoz-rest-phone-2',
      src: phoneAlt?.src,
      hitTestSrc: phoneAlt?.src,
    });
  });

  it('resolves system refs while preserving unresolved user sources', () => {
    expect(resolveSuiteAppearanceSources({
      appearanceSources: {
        idle: '/stale-idle.webp',
        working: '/user-working.webp',
      },
      appearanceRefs: {
        idle: { type: 'system', assetId: 'default-pet/idle' },
        working: { type: 'user', assetId: 'user:upload/working' },
        'free-activity': { type: 'system', assetId: 'missing/rest-phone' },
      },
    })).toEqual({
      idle: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
      working: '/user-working.webp',
    });
  });

  it('resolves user refs through an installed asset registry when available', () => {
    expect(resolveSuiteAppearanceSources({
      appearanceSources: {
        idle: '/stale-idle.webp',
        working: '/stale-working.webp',
      },
      appearanceRefs: {
        idle: { type: 'system', assetId: 'default-pet/idle' },
        working: { type: 'user', assetId: 'user:upload/working' },
      },
      installedAssetRegistry: {
        'user:upload/working': {
          type: 'user',
          assetId: 'user:upload/working',
          src: 'asset://local/user-working.webp',
          hitTestSrc: 'asset://local/user-working-mask.webp',
        },
      },
    })).toEqual({
      idle: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
      working: 'asset://local/user-working.webp',
    });
  });

  it('keeps existing runtime sources when a user registry entry is missing', () => {
    expect(resolveSuiteAppearanceSources({
      appearanceSources: {
        working: '/existing-user-working.webp',
      },
      appearanceRefs: {
        working: { type: 'user', assetId: 'user:upload/missing' },
      },
      installedAssetRegistry: {},
    })).toEqual({
      working: '/existing-user-working.webp',
    });
  });
});
