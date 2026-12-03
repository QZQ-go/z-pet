import { describe, expect, it } from 'vitest';
import {
  collectSuiteAssetRefs,
  normalizeSuiteGalleryCatalog,
} from './pet-suite-asset-catalog';
import type { PetSuite } from './pet-preferences-types';

function createSuite(overrides: Partial<PetSuite> = {}): PetSuite {
  return {
    id: 'suite-1',
    name: 'Suite',
    appearanceSources: {},
    appearanceRefs: {},
    actionEditorActionGroupSettings: {},
    createdActionGroups: [],
    galleryItems: [],
    ...overrides,
  };
}

function galleryItem(id: string, assetId: string, src = '') {
  return {
    id,
    assetId,
    name: id,
    originalImageName: `${id}.webp`,
    userImageName: '',
    src,
    suiteId: 'suite-1',
  };
}

describe('suite gallery asset catalog', () => {
  it('collects appearance sources even when the stable ref is missing', () => {
    const usages = collectSuiteAssetRefs(createSuite({
      appearanceSources: { idle: 'asset://legacy/idle.webp' },
    }));

    expect(usages).toContainEqual(expect.objectContaining({
      location: 'appearance-source:idle',
      src: 'asset://legacy/idle.webp',
    }));
  });

  it('adds a single membership for refs used only by V2 materials, avatar, and legacy cover', () => {
    const suite = createSuite({
      actionGroupsV2: {
        version: 2,
        groups: [{
          id: 'group-1',
          source: 'user',
          lifecycle: { state: 'active' },
          display: { name: 'Group' },
          behavior: {
            stateGroupId: 'user-feedback',
            trigger: { triggerRef: null },
            motion: { selectedAppliedActionId: null },
            duration: { type: 'fixed', durationMs: 1000 },
            returnTarget: { type: 'idle' },
          },
          visual: {
            slotRef: 'feedback-thinking',
            materialPool: {
              materials: [{
                id: 'material-1',
                assetRef: { type: 'user', assetId: 'user:upload/thinking' },
                enabled: true,
              }],
            },
          },
        }],
      },
      actionGroupMaterialPools: [{
        actionGroupId: 'legacy-group',
        coverAssetRef: { type: 'user', assetId: 'user:upload/cover' },
        materialRefs: [],
      }],
      avatar: {
        schemaVersion: 1,
        assetRef: { type: 'user', assetId: 'user:upload/avatar' },
        source: {
          assetRef: { type: 'user', assetId: 'user:upload/avatar-source' },
          crop: { x: 0, y: 0, width: 1, height: 1 },
        },
      },
    });

    const result = normalizeSuiteGalleryCatalog(suite, {
      installedAssetRegistry: {
        'user:upload/thinking': { type: 'user', assetId: 'user:upload/thinking', src: 'asset://thinking', hitTestSrc: 'asset://thinking' },
        'user:upload/cover': { type: 'user', assetId: 'user:upload/cover', src: 'asset://cover', hitTestSrc: 'asset://cover' },
        'user:upload/avatar': { type: 'user', assetId: 'user:upload/avatar', src: 'asset://avatar', hitTestSrc: 'asset://avatar' },
        'user:upload/avatar-source': { type: 'user', assetId: 'user:upload/avatar-source', src: 'asset://avatar-source', hitTestSrc: 'asset://avatar-source' },
      },
    });

    expect(result.galleryItems.map((item) => item.assetRef?.assetId)).toEqual([
      'user:upload/avatar',
      'user:upload/avatar-source',
      'user:upload/thinking',
      'user:upload/cover',
    ]);
    expect(result.diagnostics).toEqual([]);
  });

  it('retains a ref-only membership and reports missing bytes', () => {
    const result = normalizeSuiteGalleryCatalog(createSuite({
      appearanceRefs: { idle: { type: 'user', assetId: 'user:upload/missing' } },
    }));

    expect(result.galleryItems).toHaveLength(1);
    expect(result.galleryItems[0]).toMatchObject({
      assetRef: { type: 'user', assetId: 'user:upload/missing' },
      assetId: 'user:upload/missing',
      src: '',
    });
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'missing-membership',
      'missing-bytes',
    ]);
  });

  it('hydrates an existing gallery membership from the current installed asset source', () => {
    const assetId = 'user:upload/legacy-gallery-item';
    const result = normalizeSuiteGalleryCatalog(createSuite({
      galleryItems: [{
        ...galleryItem('legacy-gallery-item', assetId, 'asset://old-profile/image.webp'),
        assetRef: { type: 'user', assetId },
      }],
    }), {
      installedAssetRegistry: {
        [assetId]: {
          type: 'user',
          assetId,
          src: 'asset://localhost/%2FUsers%2Fdemo%2F.zpet%2Fdata%2Fassets%2Fuploads%2Fimage.webp',
          hitTestSrc: 'asset://localhost/%2FUsers%2Fdemo%2F.zpet%2Fdata%2Fassets%2Fuploads%2Fimage.webp',
        },
      },
    });

    expect(result.galleryItems[0].src).toBe(
      'asset://localhost/%2FUsers%2Fdemo%2F.zpet%2Fdata%2Fassets%2Fuploads%2Fimage.webp',
    );
    expect(result.changed).toBe(true);
  });

  it('keeps the first duplicate membership and is idempotent', () => {
    const suite = createSuite({
      galleryItems: [
        galleryItem('first', 'user:upload/duplicate', 'asset://duplicate'),
        galleryItem('second', 'user:upload/duplicate', 'asset://duplicate-2'),
      ],
    });
    const first = normalizeSuiteGalleryCatalog(suite);
    const second = normalizeSuiteGalleryCatalog({ ...suite, galleryItems: first.galleryItems });

    expect(first.galleryItems).toHaveLength(1);
    expect(first.diagnostics.map((diagnostic) => diagnostic.code)).toContain('duplicate-membership');
    expect(second.galleryItems).toEqual(first.galleryItems);
    expect(second.changed).toBe(false);
  });
});
