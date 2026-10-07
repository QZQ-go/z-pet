import { describe, expect, it } from 'vitest';
import { resolveIdentitySource, resolveIdentitySources } from './pet-asset-identity';

const installedAssetRegistry = {
  'user:upload/idle': {
    type: 'user' as const,
    assetId: 'user:upload/idle',
    src: 'asset://local/idle.webp',
    hitTestSrc: 'asset://local/idle.webp',
  },
};

describe('pet asset identity precedence', () => {
  it('uses a resolved canonical ref before raw source and resolved cache', () => {
    expect(resolveIdentitySource({
      ref: { type: 'user', assetId: 'user:upload/idle' },
      rawSource: 'asset://stale/idle.webp',
      resolvedCache: 'asset://cache/idle.webp',
      installedAssetRegistry,
    })).toBe('asset://local/idle.webp');
  });

  it('falls back from raw source to cache only when the ref cannot resolve', () => {
    expect(resolveIdentitySource({
      ref: { type: 'user', assetId: 'user:missing' },
      rawSource: 'asset://raw/idle.webp',
      resolvedCache: 'asset://cache/idle.webp',
      installedAssetRegistry,
    })).toBe('asset://raw/idle.webp');
    expect(resolveIdentitySource({
      ref: { type: 'user', assetId: 'user:missing' },
      resolvedCache: 'asset://cache/idle.webp',
      installedAssetRegistry,
    })).toBe('asset://cache/idle.webp');
  });

  it('resolves appearance refs without letting stale projections win', () => {
    expect(resolveIdentitySources({
      refs: { idle: { type: 'user', assetId: 'user:upload/idle' } },
      rawSources: { idle: 'asset://stale/idle.webp', working: 'asset://raw/working.webp' },
      resolvedCache: { idle: 'asset://cache/idle.webp' },
      installedAssetRegistry,
    })).toEqual({ idle: 'asset://local/idle.webp', working: 'asset://raw/working.webp' });
  });
});
