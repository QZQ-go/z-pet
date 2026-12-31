import { describe, expect, it } from 'vitest';
import { createEditablePetPreferences } from './editable-pet-test-fixture';
import {
  applyInlineImageRefReplacements,
  createInlineImageAssetKey,
  isInlineImageDataUrl,
  planInlineImageMigration,
} from './pet-preferences-inline-images';
import type { PetPreferences, PetSuite } from './pet-preferences-types';

const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const WEBP_DATA_URL =
  'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';
const SVG_DATA_URL = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=';
const ASSET_URL = 'asset://local/pet-images/user-abc/image-1.webp';

function cloneSuiteWithMutation(
  preferences: PetPreferences,
  mutateSuite: (suite: PetSuite) => PetSuite,
  suiteId?: string,
): PetPreferences {
  const targetSuiteId = suiteId ?? preferences.suiteLibrary.activeSuiteId;

  return {
    ...preferences,
    suiteLibrary: {
      ...preferences.suiteLibrary,
      suites: preferences.suiteLibrary.suites.map((suite) =>
        suite.id === targetSuiteId ? mutateSuite(suite) : suite,
      ),
    },
  };
}

describe('planInlineImageMigration', () => {
  it('collects inline images across suite gallery, appearance, action groups and persona', () => {
    const preferences = cloneSuiteWithMutation(
      createEditablePetPreferences(),
      (suite) => ({
        ...suite,
        galleryItems: [
          ...suite.galleryItems,
          {
            id: 'gallery-inline',
            name: 'inline.png',
            originalImageName: 'inline.png',
            userImageName: 'inline.png',
            src: PNG_DATA_URL,
            suiteId: suite.id,
          },
        ],
        appearanceSources: { ...suite.appearanceSources, idle: PNG_DATA_URL },
        createdActionGroups: [
          ...suite.createdActionGroups,
          {
            id: 'created-group-1',
            stateGroupId: 'idle',
            visualSlot: 'idle',
            imageSrc: WEBP_DATA_URL,
            durationMs: 3000,
            selectedAppliedActionId: null,
          },
        ],
        aiPersona: {
          ...suite.aiPersona!,
          identity: { ...suite.aiPersona!.identity, avatarSrc: PNG_DATA_URL },
        },
      }),
    );

    const plan = planInlineImageMigration(preferences);

    const locationKeys = plan.items.map(
      (item) => `${item.location.kind}:${item.location.scope}`,
    );

    expect(locationKeys).toContain('gallery-item:suite');
    expect(locationKeys).toContain('appearance-source:suite');
    expect(locationKeys).toContain('created-action-group:suite');
    expect(locationKeys).toContain('persona-avatar:suite');
    expect(plan.violations).toEqual([]);

    // 同内容图片只计一次安装。
    expect(plan.totals.count).toBe(2);
  });

  it('collects top-level legacy projection fields', () => {
    const preferences = {
      ...createEditablePetPreferences(),
      galleryItems: [
        {
          id: 'top-gallery',
          name: 'top.png',
          originalImageName: 'top.png',
          userImageName: 'top.png',
          src: PNG_DATA_URL,
        },
      ],
    };

    const plan = planInlineImageMigration(preferences);

    expect(
      plan.items.some(
        (item) =>
          item.location.kind === 'gallery-item' &&
          item.location.scope === 'top-level' &&
          item.location.itemId === 'top-gallery',
      ),
    ).toBe(true);
  });

  it('reports violations for unsupported MIME, single, total and count limits', () => {
    const smallDataUrl = `data:image/png;base64,${'A'.repeat(40)}`;
    const bigDataUrl = `data:image/png;base64,${'A'.repeat(100)}`;

    const createGallery = (urls: string[]) =>
      cloneSuiteWithMutation(createEditablePetPreferences(), (suite) => ({
        ...suite,
        appearanceSources: { ...suite.appearanceSources, idle: SVG_DATA_URL },
        galleryItems: [
          ...suite.galleryItems,
          ...urls.map((src, index) => ({
            id: `gallery-${index}`,
            name: `${index}.png`,
            originalImageName: `${index}.png`,
            userImageName: `${index}.png`,
            src,
            suiteId: suite.id,
          })),
        ],
      }));

    // unsupported-mime + single-limit。
    const singleAndMimePlan = planInlineImageMigration(
      createGallery([SVG_DATA_URL, bigDataUrl]),
      { singleMaxBytes: 50 },
    );
    const singleAndMimeReasons = singleAndMimePlan.violations.map((violation) => violation.reason);
    expect(singleAndMimeReasons).toContain('unsupported-mime');
    expect(singleAndMimeReasons).toContain('single-limit');
    expect(singleAndMimePlan.items).toEqual([]);

    // total-limit：第二项超出总量。
    const firstLength = smallDataUrl.length;
    const totalPlan = planInlineImageMigration(createGallery([smallDataUrl, smallDataUrl]), {
      totalMaxBytes: firstLength + 5,
    });
    expect(totalPlan.violations.map((violation) => violation.reason)).toContain('total-limit');
    expect(totalPlan.items.length).toBe(1);

    // count-limit：超出单次迁移条目数。
    const countPlan = planInlineImageMigration(
      createGallery([smallDataUrl, smallDataUrl, smallDataUrl]),
      { maxItems: 2 },
    );
    expect(countPlan.violations.map((violation) => violation.reason)).toContain('count-limit');
    expect(countPlan.items.length).toBe(2);
  });

  it('keeps identical content in one install via stable asset keys', () => {
    expect(createInlineImageAssetKey(PNG_DATA_URL)).toBe(createInlineImageAssetKey(PNG_DATA_URL));
    expect(createInlineImageAssetKey(PNG_DATA_URL)).not.toBe(createInlineImageAssetKey(WEBP_DATA_URL));
  });

  it('detects data URL candidates by prefix', () => {
    expect(isInlineImageDataUrl(PNG_DATA_URL)).toBe(true);
    expect(isInlineImageDataUrl('data:text/plain;base64,eHg=')).toBe(true);
    expect(isInlineImageDataUrl(ASSET_URL)).toBe(false);
  });
});

describe('applyInlineImageRefReplacements', () => {
  it('rewrites gallery src + assetId, appearance sources and action group refs', () => {
    const preferences = cloneSuiteWithMutation(
      createEditablePetPreferences(),
      (suite) => ({
        ...suite,
        galleryItems: [
          ...suite.galleryItems,
          {
            id: 'gallery-inline',
            name: 'inline.png',
            originalImageName: 'inline.png',
            userImageName: 'inline.png',
            src: PNG_DATA_URL,
            suiteId: suite.id,
          },
        ],
        appearanceSources: { ...suite.appearanceSources, idle: PNG_DATA_URL },
        createdActionGroups: [
          ...suite.createdActionGroups,
          {
            id: 'created-group-1',
            stateGroupId: 'idle',
            visualSlot: 'idle',
            imageSrc: PNG_DATA_URL,
            durationMs: 3000,
            selectedAppliedActionId: null,
          },
        ],
      }),
    );

    const replacement = {
      assetKey: createInlineImageAssetKey(PNG_DATA_URL),
      assetId: 'user-installed-1',
      src: ASSET_URL,
    };
    const rewritten = applyInlineImageRefReplacements(preferences, [replacement]);

    const suite = rewritten.suiteLibrary.suites.find(
      (candidate) => candidate.id === rewritten.suiteLibrary.activeSuiteId,
    )!;

    const galleryItem = suite.galleryItems.find((item) => item.id === 'gallery-inline')!;
    expect(galleryItem.src).toBe(ASSET_URL);
    expect(galleryItem.assetId).toBe('user-installed-1');

    expect(suite.appearanceSources.idle).toBe(ASSET_URL);

    const createdGroup = suite.createdActionGroups.find((group) => group.id === 'created-group-1')!;
    expect(createdGroup.imageSrc).toBeUndefined();
    expect(createdGroup.assetRef).toEqual({ type: 'user', assetId: 'user-installed-1' });

    // 入参不被修改。
    const originalSuite = preferences.suiteLibrary.suites.find(
      (candidate) => candidate.id === preferences.suiteLibrary.activeSuiteId,
    )!;
    expect(
      originalSuite.galleryItems.find((item) => item.id === 'gallery-inline')!.src,
    ).toBe(PNG_DATA_URL);
  });

  it('keeps legacy data URLs untouched when no replacement is provided', () => {
    const preferences = cloneSuiteWithMutation(createEditablePetPreferences(), (suite) => ({
      ...suite,
      appearanceSources: { ...suite.appearanceSources, idle: PNG_DATA_URL },
    }));

    const rewritten = applyInlineImageRefReplacements(preferences, []);

    const suite = rewritten.suiteLibrary.suites.find(
      (candidate) => candidate.id === rewritten.suiteLibrary.activeSuiteId,
    )!;
    expect(suite.appearanceSources.idle).toBe(PNG_DATA_URL);
  });
});
