import { describe, expect, it } from 'vitest';
import { createEditablePetPreferences } from './editable-pet-test-fixture';
import type { PetGalleryItem, PetPreferences, PetSuite, SuiteAssetRef } from './pet-preferences-types';
import {
  createSuiteGalleryContaminationRepairIdentity,
  findSuspectedSuiteGalleryContamination,
  planSuiteGalleryContaminationRepair,
  type SuiteGalleryContaminationEvidence,
} from './pet-suite-gallery-contamination-repair';

const OWNER_SUITE_ID = 'suite-firefly';

function createFixture(nonce: string): {
  avatar: SuiteAssetRef;
  source: SuiteAssetRef;
  members: [PetGalleryItem, PetGalleryItem];
} {
  const avatar: SuiteAssetRef = { type: 'user', assetId: `user:upload/avatar-${nonce}` };
  const source: SuiteAssetRef = { type: 'user', assetId: `user:upload/avatar-source-${nonce}` };

  return {
    avatar,
    source,
    members: [
      {
        id: avatar.assetId,
        assetRef: { ...avatar },
        assetId: avatar.assetId,
        name: 'Avatar',
        originalImageName: 'avatar.png',
        userImageName: '',
        src: `/assets/${nonce}.webp`,
      },
      {
        id: source.assetId,
        assetRef: { ...source },
        assetId: source.assetId,
        name: 'Avatar source',
        originalImageName: 'avatar-source.png',
        userImageName: '',
        src: `/assets/${nonce}-source.webp`,
      },
    ],
  };
}

function createBasePreferences(): PetPreferences {
  const base = createEditablePetPreferences();
  const [builtin, template] = base.suiteLibrary.suites;

  return {
    ...base,
    suiteLibrary: {
      activeSuiteId: template.id,
      suites: [
        builtin,
        { ...template, galleryItems: [...template.galleryItems] },
        {
          ...template,
          id: OWNER_SUITE_ID,
          name: 'Q版流萤',
          provenance: { type: 'user' },
          avatar: undefined,
          galleryItems: [],
        },
      ],
    },
  };
}

function withSuiteOverrides(
  preferences: PetPreferences,
  overrides: {
    defaultGallery: PetGalleryItem[];
    ownerAvatar?: PetSuite['avatar'];
    ownerGallery: PetGalleryItem[];
  },
): PetPreferences {
  const suites = preferences.suiteLibrary.suites.map((suite) => {
    if (suite.id === preferences.suiteLibrary.activeSuiteId) {
      return { ...suite, galleryItems: overrides.defaultGallery };
    }
    if (suite.id !== OWNER_SUITE_ID) return suite;
    return {
      ...suite,
      ...(overrides.ownerAvatar ? { avatar: overrides.ownerAvatar } : {}),
      galleryItems: overrides.ownerGallery,
    };
  });

  return {
    ...preferences,
    suiteLibrary: { ...preferences.suiteLibrary, suites },
    galleryItems: overrides.defaultGallery.map((item) => ({ ...item })),
    localAppState: {
      ...preferences.localAppState,
      galleryItems: overrides.defaultGallery.map((item) => ({ ...item })),
    },
  };
}

function createEvidence(
  item: PetGalleryItem,
  ref: SuiteAssetRef,
  overrides: Partial<SuiteGalleryContaminationEvidence> = {},
): SuiteGalleryContaminationEvidence {
  return {
    evidenceId: `evidence-${item.id}`,
    contaminatedSuiteId: 'user-suite',
    ownerSuiteId: OWNER_SUITE_ID,
    itemId: item.id,
    assetRef: ref,
    ...overrides,
  };
}

function suiteById(preferences: PetPreferences, suiteId: string): PetSuite {
  return preferences.suiteLibrary.suites.find((suite) => suite.id === suiteId)!;
}

describe('planSuiteGalleryContaminationRepair', () => {
  it('skips evidence targeting the immutable bundled gallery', () => {
    const preferences = createBasePreferences();
    const { members: [item], avatar } = createFixture('protected');
    preferences.suiteLibrary.suites[0].galleryItems.push(item);
    suiteById(preferences, OWNER_SUITE_ID).galleryItems.push(item);
    const entry = createEvidence(item, avatar, { contaminatedSuiteId: 'default-suite' });
    expect(planSuiteGalleryContaminationRepair(preferences, [entry]).changed).toBe(false);
  });

  it('removes the evidenced membership from the contaminated suite and keeps the owner membership', () => {
    const fixtures = createFixture('history-0001');
    const [avatar, source] = fixtures.members;
    const preferences = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [avatar, source],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...fixtures.avatar } },
      ownerGallery: [avatar, source],
    });

    const plan = planSuiteGalleryContaminationRepair(preferences, [
      createEvidence(avatar, fixtures.avatar),
      createEvidence(source, fixtures.source),
    ]);

    expect(plan.changed).toBe(true);
    expect(plan.changes.map((change) => change.itemId)).toEqual([avatar.id, source.id]);
    expect(plan.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'contaminated-membership-removal-planned',
      'contaminated-membership-removal-planned',
    ]);

    const defaultSuite = suiteById(plan.nextPreferences, 'user-suite');
    expect(defaultSuite.galleryItems.some((item) => item.id === avatar.id)).toBe(false);
    expect(defaultSuite.galleryItems.some((item) => item.id === source.id)).toBe(false);

    // 真实归属套组的成员与当前头像保持不动。
    const ownerSuite = suiteById(plan.nextPreferences, OWNER_SUITE_ID);
    expect(ownerSuite.galleryItems).toEqual([avatar, source]);
    expect(ownerSuite.avatar?.assetRef).toEqual(fixtures.avatar);

    // active suite 的顶层 / localAppState 投影按修复后的套组重建。
    expect(plan.nextPreferences.galleryItems).toEqual(defaultSuite.galleryItems);
    expect(plan.nextPreferences.localAppState.galleryItems).toEqual(defaultSuite.galleryItems);
    // 其他配置不受影响。
    expect(plan.nextPreferences.petScale).toBe(preferences.petScale);
    expect(plan.nextPreferences.themePreference).toBe(preferences.themePreference);
  });

  it('cleans a historical avatar that was already replaced by a newer one', () => {
    const first = createFixture('first-0002');
    const second = createFixture('second-0003');
    const [firstAvatar] = first.members;
    const [secondAvatar] = second.members;
    const preferences = withSuiteOverrides(createBasePreferences(), {
      // 第一次头像的成员被旧写入路径漏在默认套组里；流萤当前头像是第二次的。
      defaultGallery: [firstAvatar],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...second.avatar } },
      ownerGallery: [firstAvatar, secondAvatar],
    });

    const plan = planSuiteGalleryContaminationRepair(preferences, [
      createEvidence(firstAvatar, first.avatar),
    ]);

    expect(plan.changed).toBe(true);
    expect(suiteById(plan.nextPreferences, 'user-suite').galleryItems).toHaveLength(0);
    expect(suiteById(plan.nextPreferences, OWNER_SUITE_ID).galleryItems).toEqual([firstAvatar, secondAvatar]);
  });

  it('cleans residue after the owner avatar was cleared and after its crop source was replaced', () => {
    const cleared = createFixture('cleared-0004');
    const [clearedAvatar] = cleared.members;
    const clearedPreferences = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [clearedAvatar],
      ownerGallery: [clearedAvatar],
    });

    const clearedPlan = planSuiteGalleryContaminationRepair(clearedPreferences, [
      createEvidence(clearedAvatar, cleared.avatar),
    ]);
    expect(clearedPlan.changed).toBe(true);
    expect(suiteById(clearedPlan.nextPreferences, 'user-suite').galleryItems).toHaveLength(0);
    expect(suiteById(clearedPlan.nextPreferences, OWNER_SUITE_ID).galleryItems).toEqual([clearedAvatar]);

    // 裁切源已更换：旧 source 成员仍在图库，但不能因当前 avatar.source 变化而漏清。
    const replaced = createFixture('replaced-0005');
    const [replacedAvatar, replacedOldSource] = replaced.members;
    const preferences = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [replacedOldSource],
      ownerAvatar: {
        schemaVersion: 1,
        assetRef: { ...replaced.avatar },
        source: {
          assetRef: { type: 'user', assetId: 'user:upload/avatar-source-newer-0006' },
          crop: { x: 0, y: 0, width: 1, height: 1 },
        },
      },
      ownerGallery: [replacedAvatar, replacedOldSource],
    });

    const replacedPlan = planSuiteGalleryContaminationRepair(preferences, [
      createEvidence(replacedOldSource, replaced.source),
    ]);
    expect(replacedPlan.changed).toBe(true);
    expect(suiteById(replacedPlan.nextPreferences, 'user-suite').galleryItems).toHaveLength(0);
    expect(suiteById(replacedPlan.nextPreferences, OWNER_SUITE_ID).galleryItems).toEqual([
      replacedAvatar,
      replacedOldSource,
    ]);
  });

  it('never derives a deletion plan from heuristics alone', () => {
    const fixtures = createFixture('suspected-0007');
    const [avatar] = fixtures.members;
    const preferences = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [avatar],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...fixtures.avatar } },
      ownerGallery: [avatar],
    });

    const suspected = findSuspectedSuiteGalleryContamination(preferences);
    expect(suspected).toEqual([
      expect.objectContaining({
        code: 'contaminated-membership-suspected',
        assetId: fixtures.avatar.assetId,
        suiteId: 'user-suite',
        ownerSuiteId: OWNER_SUITE_ID,
        memberId: avatar.id,
      }),
    ]);

    const plan = planSuiteGalleryContaminationRepair(preferences, []);
    expect(plan.changed).toBe(false);
    expect(plan.nextPreferences).toBe(preferences);
    expect(plan.diagnostics).toEqual([]);
  });

  it('keeps copied candidate members that satisfy the avatar naming and id shape', () => {
    const fixtures = createFixture('copied-0008');
    const [avatar, source] = fixtures.members;
    // 复制套组后清除副本头像：副本合法保留候选素材，形状与污染一致。
    const preferences = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [avatar, source],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...fixtures.avatar } },
      ownerGallery: [avatar, source],
    });
    expect(findSuspectedSuiteGalleryContamination(preferences)).not.toHaveLength(0);

    const plan = planSuiteGalleryContaminationRepair(preferences, []);
    expect(plan.changed).toBe(false);
    expect(suiteById(plan.nextPreferences, 'user-suite').galleryItems).toEqual([avatar, source]);
  });

  it('keeps members when the claimed owner suite is gone or no longer holds the asset', () => {
    const fixtures = createFixture('missing-owner-0009');
    const [avatar] = fixtures.members;
    const preferences = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [avatar],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...fixtures.avatar } },
      ownerGallery: [avatar],
    });

    const missingOwner = planSuiteGalleryContaminationRepair(preferences, [
      createEvidence(avatar, fixtures.avatar, { ownerSuiteId: 'deleted-suite' }),
    ]);
    expect(missingOwner.changed).toBe(false);
    expect(missingOwner.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'contaminated-membership-precondition-stale',
    ]);

    const ownerWithoutAsset = withSuiteOverrides(preferences, {
      defaultGallery: [avatar],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...fixtures.avatar } },
      ownerGallery: [],
    });
    const emptyOwner = planSuiteGalleryContaminationRepair(ownerWithoutAsset, [
      createEvidence(avatar, fixtures.avatar),
    ]);
    expect(emptyOwner.changed).toBe(false);
    expect(emptyOwner.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'contaminated-membership-precondition-stale',
    ]);
  });

  it('keeps members that the destination suite still uses for appearance, action groups or source-only refs', () => {
    const appearanceFixture = createFixture('appearance-ref-0010');
    const [appearanceAvatar] = appearanceFixture.members;
    const withAppearance = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [appearanceAvatar],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...appearanceFixture.avatar } },
      ownerGallery: [appearanceAvatar],
    });
    withAppearance.suiteLibrary = {
      ...withAppearance.suiteLibrary,
      suites: withAppearance.suiteLibrary.suites.map((suite) =>
        suite.id === withAppearance.suiteLibrary.activeSuiteId
          ? {
              ...suite,
              appearanceRefs: { ...suite.appearanceRefs, idle: { ...appearanceFixture.avatar } },
            }
          : suite,
      ),
    };

    const appearancePlan = planSuiteGalleryContaminationRepair(withAppearance, [
      createEvidence(appearanceAvatar, appearanceFixture.avatar),
    ]);
    expect(appearancePlan.changed).toBe(false);
    expect(appearancePlan.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'contaminated-membership-precondition-stale',
    ]);

    // 只有旧 src（没有稳定 ref）的引用无法排除归属，同样保守保留。
    const sourceOnlyFixture = createFixture('src-only-0011');
    const [sourceOnlyAvatar] = sourceOnlyFixture.members;
    const withSourceOnlyLegacy = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [sourceOnlyAvatar],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...sourceOnlyFixture.avatar } },
      ownerGallery: [sourceOnlyAvatar],
    });
    withSourceOnlyLegacy.suiteLibrary = {
      ...withSourceOnlyLegacy.suiteLibrary,
      suites: withSourceOnlyLegacy.suiteLibrary.suites.map((suite) =>
        suite.id === withSourceOnlyLegacy.suiteLibrary.activeSuiteId
          ? {
              ...suite,
              // 旧通道只留下 src，没有任何稳定 ref：归属无法排除。
              appearanceRefs: Object.fromEntries(
                Object.entries(suite.appearanceRefs).filter(([slot]) => slot !== 'idle'),
              ) as typeof suite.appearanceRefs,
              appearanceSources: { ...suite.appearanceSources, idle: sourceOnlyAvatar.src },
            }
          : suite,
      ),
    };

    const sourceOnlyPlan = planSuiteGalleryContaminationRepair(withSourceOnlyLegacy, [
      createEvidence(sourceOnlyAvatar, sourceOnlyFixture.avatar),
    ]);
    expect(sourceOnlyPlan.changed).toBe(false);
    expect(sourceOnlyPlan.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'contaminated-membership-precondition-stale',
    ]);
  });

  it('treats an already removed member as an idempotent no-op', () => {
    const fixtures = createFixture('absent-0012');
    const [avatar] = fixtures.members;
    const preferences = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...fixtures.avatar } },
      ownerGallery: [avatar],
    });

    const plan = planSuiteGalleryContaminationRepair(preferences, [
      createEvidence(avatar, fixtures.avatar),
    ]);

    expect(plan.changed).toBe(false);
    expect(plan.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'contaminated-membership-already-absent',
    ]);
  });

  it('keeps the same asset visible in the active owner suite projection', () => {
    const fixtures = createFixture('owner-active-0013');
    const [avatar] = fixtures.members;
    const preferences = withSuiteOverrides(createBasePreferences(), {
      defaultGallery: [avatar],
      ownerAvatar: { schemaVersion: 1, assetRef: { ...fixtures.avatar } },
      ownerGallery: [avatar],
    });
    const ownerActive: PetPreferences = {
      ...preferences,
      suiteLibrary: { ...preferences.suiteLibrary, activeSuiteId: OWNER_SUITE_ID },
    };

    const plan = planSuiteGalleryContaminationRepair(ownerActive, [
      createEvidence(avatar, fixtures.avatar),
    ]);

    expect(plan.changed).toBe(true);
    // 不能按 assetId 全局过滤：真实归属套组激活时成员仍在其投影里。
    expect(plan.nextPreferences.galleryItems).toEqual([avatar]);
    expect(plan.nextPreferences.localAppState.galleryItems).toEqual([avatar]);
    expect(suiteById(plan.nextPreferences, 'user-suite').galleryItems).toHaveLength(0);
  });

  it('derives a stable repair identity from the evidence set', () => {
    const fixtures = createFixture('identity-0014');
    const [avatar] = fixtures.members;
    const evidence = createEvidence(avatar, fixtures.avatar);
    const reordered = [
      createEvidence(fixtures.members[1], fixtures.source, { evidenceId: 'evidence-b' }),
      { ...evidence, evidenceId: 'evidence-a' },
    ];

    const first = createSuiteGalleryContaminationRepairIdentity(reordered);
    const second = createSuiteGalleryContaminationRepairIdentity([...reordered].reverse());

    expect(first.operationId).toBe(second.operationId);
    expect(first.operationId.startsWith('suite-gallery-repair:')).toBe(true);
    expect(first.operationId.length).toBeLessThanOrEqual(128);
    expect(JSON.stringify(first.fingerprintSource)).toBe(JSON.stringify(second.fingerprintSource));
  });
});
