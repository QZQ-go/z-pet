import { describe, expect, it } from 'vitest';
import { BUILT_IN_ASSET_REGISTRY } from '../asset-store/pet-asset-registry';
import { resolveSuiteAvatarSrc } from './resolve-suite-avatar-src';

describe('resolveSuiteAvatarSrc', () => {
  it('resolves a built-in suite avatar ref', () => {
    expect(resolveSuiteAvatarSrc({
      avatar: { schemaVersion: 1, assetRef: { type: 'system', assetId: 'default-pet/avatar' } },
    })).toBe(BUILT_IN_ASSET_REGISTRY['default-pet/avatar']?.src);
  });

  it('resolves installed user refs and leaves missing refs empty', () => {
    expect(resolveSuiteAvatarSrc({
      avatar: { schemaVersion: 1, assetRef: { type: 'user', assetId: 'user:avatar/1' } },
    }, {
      'user:avatar/1': {
        type: 'user',
        assetId: 'user:avatar/1',
        src: 'asset://avatar-1',
        hitTestSrc: 'asset://avatar-1',
      },
    })).toBe('asset://avatar-1');
    expect(resolveSuiteAvatarSrc({
      avatar: { schemaVersion: 1, assetRef: { type: 'user', assetId: 'user:avatar/missing' } },
    })).toBe('');
  });
});

