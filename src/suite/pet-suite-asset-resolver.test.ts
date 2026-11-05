import { describe, expect, it } from 'vitest';
import type { PetActionEditorCreatedActionGroupInput } from './pet-action-editor-model';
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import {
  resolveActionGroupAssetSources,
  resolveSuiteAssetRef,
} from './pet-suite-asset-resolver';

describe('pet-suite-asset-resolver', () => {
  it('resolves system and user suite asset refs through the shared registry path', () => {
    expect(resolveSuiteAssetRef({ type: 'system', assetId: 'default-pet/idle' })?.src).toBe(
      DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
    );
    expect(resolveSuiteAssetRef(
      { type: 'user', assetId: 'user:upload/rest-phone' },
      {
        'user:upload/rest-phone': {
          type: 'user',
          assetId: 'user:upload/rest-phone',
          src: 'asset://local/uploads/rest-phone.webp',
          hitTestSrc: 'asset://local/uploads/rest-phone.webp',
        },
      },
    )?.src).toBe('asset://local/uploads/rest-phone.webp');
  });

  it('projects action group asset refs to runtime image sources while preserving legacy fallback srcs', () => {
    const groups: PetActionEditorCreatedActionGroupInput[] = [
      {
        id: 'user-rest-phone-custom',
        stateGroupId: 'free-activity',
        visualSlot: 'free-activity',
        assetRef: { type: 'user', assetId: 'user:upload/rest-phone' },
        imageSrc: 'asset://stale/rest-phone.webp',
        durationMs: 7000,
        selectedAppliedActionId: null,
      },
      {
        id: 'user-rest-tiptoe-legacy',
        stateGroupId: 'free-activity',
        visualSlot: 'free-activity',
        imageSrc: 'asset://legacy/rest-tiptoe.webp',
        durationMs: 7000,
        selectedAppliedActionId: null,
      },
    ];

    expect(resolveActionGroupAssetSources(groups, {
      'user:upload/rest-phone': {
        type: 'user',
        assetId: 'user:upload/rest-phone',
        src: 'asset://local/uploads/rest-phone.webp',
        hitTestSrc: 'asset://local/uploads/rest-phone.webp',
      },
    })).toEqual([
      {
        ...groups[0],
        imageSrc: 'asset://local/uploads/rest-phone.webp',
      },
      groups[1],
    ]);
  });
});
