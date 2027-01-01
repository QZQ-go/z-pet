import { describe, expect, it } from 'vitest';
import { BUILT_IN_ASSET_REGISTRY } from '../asset-store/pet-asset-registry';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import { sanitizePetPreferences } from './pet-preferences-migration';
import { resolveActiveSuiteCompanionIdentity } from './pet-suite-companion-identity';
import { createBuiltinPetSuite } from './pet-system-suite-template';
import { resolveSuiteAvatarIdleSource, resolveSuiteAvatarSrc } from './resolve-suite-avatar-src';

describe('resolveSuiteAvatarSrc', () => {
  it('resolves a built-in suite avatar ref', () => {
    expect(resolveSuiteAvatarSrc({
      avatar: { schemaVersion: 1, assetRef: { type: 'system', assetId: 'default-pet/avatar' } },
    })).toBe(BUILT_IN_ASSET_REGISTRY['default-pet/avatar']?.src);
  });

  it('keeps an explicit default avatar on a local user suite after normalization', () => {
    const userSuite = {
      ...createBuiltinPetSuite(),
      id: 'legacy-user-copy',
      provenance: { type: 'user' as const },
    };
    const preferences = sanitizePetPreferences({
      suiteLibrary: { activeSuiteId: userSuite.id, suites: [userSuite] },
    });
    const activeSuite = preferences.suiteLibrary.suites.find((suite) => suite.id === userSuite.id)!;

    expect(resolveSuiteAvatarSrc(activeSuite)).toBe(BUILT_IN_ASSET_REGISTRY['default-pet/avatar']?.src);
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

  it('includes the active imported avatar in the companion identity without an AI persona', () => {
    const preferences = createDefaultPetPreferences();
    const imported = {
      ...preferences.suiteLibrary.suites[0],
      id: 'imported-suite',
      name: 'Imported pet',
      provenance: { type: 'imported' } as const,
      aiPersona: undefined,
      avatar: { schemaVersion: 1, assetRef: { type: 'user', assetId: 'avatar' } } as const,
    };
    preferences.suiteLibrary.suites.push(imported);
    preferences.suiteLibrary.activeSuiteId = imported.id;
    const registry = { avatar: { ...imported.avatar.assetRef, src: 'asset://avatar', hitTestSrc: 'asset://avatar' } };
    const identity = resolveActiveSuiteCompanionIdentity(preferences, registry);
    expect(identity.avatarSrc).toBe('asset://avatar');
    expect(identity.aiPersona).toBeUndefined();
  });
});

describe('resolveSuiteAvatarIdleSource', () => {
  it('uses an explicit idle slot before V2 materials and never supplies an unowned default', () => {
    const suite = createBuiltinPetSuite();
    const source = '/my-idle.webp';
    expect(resolveSuiteAvatarIdleSource({ ...suite, appearanceRefs: {}, appearanceSources: { idle: source } })?.src).toBe(source);
    const builtIn = BUILT_IN_ASSET_REGISTRY['default-pet/idle'];
    expect(resolveSuiteAvatarIdleSource({ appearanceRefs: {}, appearanceSources: { idle: builtIn.src } })).toEqual({
      src: builtIn.src, assetRef: { type: 'system', assetId: builtIn.assetId },
    });
    expect(resolveSuiteAvatarIdleSource({ appearanceRefs: {}, appearanceSources: {} })).toBeUndefined();
  });

  it('uses the active idle group cover and skips disabled or unavailable materials', () => {
    const suite = createBuiltinPetSuite();
    const idleGroup = suite.actionGroupsV2!.groups.find((group) => group.behavior.stateGroupId === 'idle')!;
    const first = { type: 'user', assetId: 'first' } as const;
    const cover = { type: 'user', assetId: 'cover' } as const;
    const registry = {
      first: { ...first, src: '/first.png', hitTestSrc: '/first.png' },
      cover: { ...cover, src: '/cover.png', hitTestSrc: '/cover.png' },
    };
    const pool = { coverMaterialId: 'cover', materials: [
      { id: 'first', assetRef: first, enabled: true },
      { id: 'cover', assetRef: cover, enabled: true },
    ] };
    const group = { ...idleGroup, id: 'custom-idle', visual: { ...idleGroup.visual, materialPool: pool } };
    const candidate = { appearanceRefs: {}, appearanceSources: {}, actionGroupsV2: {
      version: 2 as const, groups: [group],
    } };
    expect(resolveSuiteAvatarIdleSource(candidate, registry)).toEqual({ src: '/cover.png', assetRef: cover });
    expect(resolveSuiteAvatarIdleSource(candidate, { first: registry.first })).toEqual({ src: '/first.png', assetRef: first });
    pool.materials[1].enabled = false;
    expect(resolveSuiteAvatarIdleSource(candidate, registry)).toEqual({ src: '/first.png', assetRef: first });
    group.lifecycle = { state: 'removed' };
    expect(resolveSuiteAvatarIdleSource(candidate, registry)).toBeUndefined();
  });
});

