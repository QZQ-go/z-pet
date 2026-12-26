import { createPetSuiteLocalId } from './pet-suite-local-id';
import {
  createDefaultPetActionEditorSuiteActionGroups,
  isRemovableBuiltInActionEditorActionGroupId,
  type PetActionGroupSetting,
  type PetActionEditorSuiteActionGroupInput,
} from '../suite/pet-action-editor-model';
import { clonePetSuiteActionGroupsV2 } from '../suite/pet-action-group-v2';
import { clonePetActionRoutesV1 } from '../suite/pet-action-routes';
import { updatePetActionGroupState } from '../suite/pet-action-group-updates';
import {
  clonePetAiPersona,
  createPortablePetAiPersona,
  type PetAiPersona,
} from '../ai/pet-ai-persona';
import { clonePetSuiteAvatar } from './pet-suite-avatar';
import { clonePetChatStageProfile } from './pet-chat-stage-profile';
import { clonePetActionTemplates } from '../suite/pet-suite-clone';
import { stripSuiteOwnedOptionalProjections } from './pet-suite-owned-projections';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import {
  DEFAULT_PET_SUITE_NAME,
} from './pet-preferences-types';
import {
  DEFAULT_SYSTEM_SUITE_TEMPLATE,
  getSystemSuiteTemplate,
} from './pet-system-suite-template';
import {
  projectPetSuitePolicy,
} from './pet-suite-policy';
import type {
  PetGalleryItem,
  PetLocalAppState,
  PetPreferences,
  PetSuite,
  PetActionGroupMaterialPool,
  SuiteAssetRef,
} from './pet-preferences-types';
import {
  clonePetTriggerBindings,
  DEFAULT_PET_TRIGGER_BINDINGS,
  PET_TRIGGER_TOKENS,
  type PetTriggerBindings,
} from './pet-trigger-bindings';

export interface PetCreatedActionGroupAssetSelection {
  assetRef?: SuiteAssetRef;
  imageSrc: string;
  galleryItem?: PetGalleryItem;
}

export function createBlankSuite(preferences: PetPreferences, name: string): PetSuite {
  return {
    id: createNextSuiteId(preferences),
    name: normalizeSuiteName(name),
    provenance: { type: 'user' },
    schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG },
    restConfig: { ...DEFAULT_PET_REST_CONFIG },
    appearanceSources: {},
    appearanceRefs: {},
    actionEditorActionGroupSettings: {},
    actionTemplatePlaybackVersion: 2,
    actionGroups: createDefaultPetActionEditorSuiteActionGroups({ actionGroupSettings: {} }),
    createdActionGroups: [],
    actionGroupMaterialPools: [],
    removedActionEditorActionGroupIds: [],
    triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS },
    galleryItems: [],
  };
}

/**
 * suite 归属：plan 侧必须传入发起时捕获的套组 ID（ZP-2026-0151 R1）；
 * 缺省仍按当前 active 套组，供未绑定目标的调用方使用。
 */
function findTargetSuite(
  preferences: PetPreferences,
  suiteId: string | undefined,
): PetSuite | undefined {
  return preferences.suiteLibrary.suites.find(
    (suite) => suite.id === (suiteId ?? preferences.suiteLibrary.activeSuiteId),
  );
}

export function deleteCreatedActionGroupFromPreferences(
  preferences: PetPreferences,
  actionGroupId: string,
  suiteId?: string,
): PetPreferences {
  const activeSuite = findTargetSuite(preferences, suiteId);

  if (!activeSuite) {
    return preferences;
  }

  const nextCreatedActionGroups = activeSuite.createdActionGroups.filter(
    (actionGroup) => actionGroup.id !== actionGroupId,
  );

  if (nextCreatedActionGroups.length === activeSuite.createdActionGroups.length) {
    return preferences;
  }

  return updateSuiteById(preferences, activeSuite.id, {
    createdActionGroups: nextCreatedActionGroups,
    actionGroups: (activeSuite.actionGroups ?? []).filter(
      (actionGroup) => actionGroup.id !== actionGroupId,
    ),
    triggerBindings: removeActionGroupTriggerBindings(
      activeSuite.triggerBindings,
      actionGroupId,
    ),
  });
}

export function setCreatedActionGroupAssetInPreferences(
  preferences: PetPreferences,
  actionGroupId: string,
  selection: PetCreatedActionGroupAssetSelection,
  suiteId?: string,
): PetPreferences {
  const activeSuite = findTargetSuite(preferences, suiteId);

  if (!activeSuite) {
    return preferences;
  }

  const hasCreatedActionGroup = activeSuite.createdActionGroups.some(
    (actionGroup) => actionGroup.id === actionGroupId,
  );

  if (!hasCreatedActionGroup) {
    return preferences;
  }

  const nextCreatedActionGroups = activeSuite.createdActionGroups.map((actionGroup) =>
    actionGroup.id === actionGroupId
      ? applyCreatedActionGroupAssetSelection(actionGroup, selection)
      : actionGroup,
  );
  const nextActionGroups = (activeSuite.actionGroups ?? []).map((actionGroup) =>
    actionGroup.id === actionGroupId
      ? applyCreatedActionGroupAssetSelection(actionGroup, selection)
      : actionGroup,
  );
  const nextGalleryItems = selection.galleryItem
    ? appendMissingGalleryItem(activeSuite.galleryItems, selection.galleryItem)
    : activeSuite.galleryItems;

  return updateSuiteGalleryItemsById(
    updateSuiteById(preferences, activeSuite.id, {
      createdActionGroups: nextCreatedActionGroups,
      actionGroups: nextActionGroups,
    }),
    activeSuite.id,
    nextGalleryItems,
  );
}

export function deleteActionEditorActionGroupFromPreferences(
  preferences: PetPreferences,
  actionGroupId: string,
  suiteId?: string,
): PetPreferences {
  const afterCreatedDelete = deleteCreatedActionGroupFromPreferences(
    preferences,
    actionGroupId,
    suiteId,
  );

  if (afterCreatedDelete !== preferences) {
    return afterCreatedDelete;
  }

  if (!isRemovableBuiltInActionEditorActionGroupId(actionGroupId)) {
    return preferences;
  }

  const activeSuite = findTargetSuite(preferences, suiteId);

  if (!activeSuite) {
    return preferences;
  }

  if ((activeSuite.removedActionEditorActionGroupIds ?? []).includes(actionGroupId)) {
    return preferences;
  }

  return updateSuiteById(preferences, activeSuite.id, {
    removedActionEditorActionGroupIds: [
      ...(activeSuite.removedActionEditorActionGroupIds ?? []),
      actionGroupId,
    ],
    actionGroups: (activeSuite.actionGroups ?? []).filter(
      (actionGroup) => actionGroup.id !== actionGroupId,
    ),
    triggerBindings: removeActionGroupTriggerBindings(
      activeSuite.triggerBindings,
      actionGroupId,
    ),
  });
}

export function createNextSuiteId(preferences: PetPreferences): string {
  return createPetSuiteLocalId(preferences.suiteLibrary.suites.map((suite) => suite.id));
}

export function normalizeSuiteName(name: string): string {
  const normalizedName = name.trim();
  return normalizedName.length > 0 ? normalizedName : DEFAULT_PET_SUITE_NAME;
}

export function createUniqueSuiteName(preferences: PetPreferences, name: string): string {
  const baseName = normalizeSuiteName(name);
  const existingNames = new Set(
    preferences.suiteLibrary.suites.map((suite) => normalizeSuiteName(suite.name)),
  );

  if (!existingNames.has(baseName)) {
    return baseName;
  }

  for (let index = 1; ; index += 1) {
    const candidateName = `${baseName}(${index})`;

    if (!existingNames.has(candidateName)) {
      return candidateName;
    }
  }
}

export function getActiveSuite(preferences: PetPreferences): PetSuite {
  return preferences.suiteLibrary.suites.find((suite) => suite.id === preferences.suiteLibrary.activeSuiteId)
    ?? preferences.suiteLibrary.suites[0];
}

export function canDeleteSuite(preferences: PetPreferences, suiteId: string): boolean {
  const suite = preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);
  return projectPetSuitePolicy(suite, preferences.suiteLibrary).canDelete;
}

export function cloneSuite(suite: PetSuite, overrides: Pick<PetSuite, 'id' | 'name'>): PetSuite {
  return {
    id: overrides.id,
    name: overrides.name,
    ...(suite.packageMetadata ? { packageMetadata: { ...suite.packageMetadata } } : {}),
    ...(suite.interactionProfile ? { interactionProfile: { ...suite.interactionProfile,
      ...(suite.interactionProfile.freeActivity ? { freeActivity: [...suite.interactionProfile.freeActivity] } : {}),
      ...(suite.interactionProfile.forbiddenStates ? { forbiddenStates: [...suite.interactionProfile.forbiddenStates] } : {}),
    } } : {}),
    // A copy keeps the speaking pose candidates as an independent list.
    ...(suite.speechPose ? { speechPose: { ...suite.speechPose, actionGroupIds: [...suite.speechPose.actionGroupIds] } } : {}),
    provenance: { type: 'user' },
    schedulerConfig: { ...(suite.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG) },
    ...(suite.idleMotionStyle ? { idleMotionStyle: suite.idleMotionStyle } : {}),
    restConfig: { ...(suite.restConfig ?? DEFAULT_PET_REST_CONFIG) },
    appearanceSources: { ...suite.appearanceSources },
    appearanceRefs: { ...suite.appearanceRefs },
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(suite.actionEditorActionGroupSettings),
    actionTemplatePlaybackVersion: suite.actionTemplatePlaybackVersion,
    actionGroups: cloneActionEditorSuiteActionGroups(suite.actionGroups),
    ...(suite.actionGroupsV2 ? { actionGroupsV2: clonePetSuiteActionGroupsV2(suite.actionGroupsV2) } : {}),
    ...(suite.actionRoutes ? { actionRoutes: clonePetActionRoutesV1(suite.actionRoutes) } : {}),
    ...(suite.actionTemplates ? { actionTemplates: clonePetActionTemplates(suite.actionTemplates) } : {}),
    createdActionGroups: suite.createdActionGroups.map((group) => ({ ...group })),
    actionGroupMaterialPools: cloneActionGroupMaterialPools(suite.actionGroupMaterialPools ?? []),
    removedActionEditorActionGroupIds: [...(suite.removedActionEditorActionGroupIds ?? [])],
    triggerBindings: clonePetTriggerBindings(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
    galleryItems: cloneGalleryItems(suite.galleryItems),
    ...(suite.avatar ? { avatar: clonePetSuiteAvatar(suite.avatar) } : {}),
    // A copy receives public character content, never the source's private legacy memory.
    ...(suite.aiPersona ? { aiPersona: createPortablePetAiPersona(suite.aiPersona) } : {}),
    ...(suite.chatStage ? { chatStage: clonePetChatStageProfile(suite.chatStage) } : {}),
  };
}

/** Persona edits cannot create, replace, or resurrect the retired private field. */
export function retainCanonicalLegacyMemory(persona: PetAiPersona, canonical?: PetAiPersona): PetAiPersona {
  const { memorySummary: _ignored, ...publicPersona } = persona;
  return { ...publicPersona, ...(canonical?.memorySummary !== undefined ? { memorySummary: canonical.memorySummary } : {}) };
}

export function addDefaultSuiteFromTemplateToPreferences(
  preferences: PetPreferences,
): PetPreferences {
  const suite = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite({
    id: createNextSuiteId(preferences),
    name: createUniqueSuiteName(preferences, DEFAULT_PET_SUITE_NAME),
  });
  const suiteLibrary = {
    activeSuiteId: preferences.suiteLibrary.activeSuiteId,
    suites: [
      ...preferences.suiteLibrary.suites,
      suite,
    ],
  };

  return {
    ...preferences,
    suiteLibrary,
  };
}

export function resetSuiteFromTemplateInPreferences(
  preferences: PetPreferences,
  suiteId: string,
): PetPreferences {
  const suite = preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);
  const policy = projectPetSuitePolicy(suite, preferences.suiteLibrary);

  if (!suite || !policy.canResetFromTemplate || !policy.resetTemplateId) {
    return preferences;
  }

  const template = getSystemSuiteTemplate(policy.resetTemplateId);
  if (!template) {
    return preferences;
  }

  const resetSuite = template.createWorkingSuite({ id: suite.id });
  // The synchronous/browser projection cannot migrate host files. Preserve the
  // old input until the native reset preflight has safely migrated and retired it.
  if (suite.aiPersona?.memorySummary !== undefined) {
    resetSuite.aiPersona = retainCanonicalLegacyMemory(resetSuite.aiPersona ?? suite.aiPersona, suite.aiPersona);
  }
  const suiteLibrary = {
    ...preferences.suiteLibrary,
    suites: preferences.suiteLibrary.suites.map((candidate) =>
      candidate.id === suite.id ? resetSuite : candidate,
    ),
  };

  return {
    ...preferences,
    ...resetSuite,
    suiteLibrary,
  };
}

/**
 * 切换 active suite：顶层投影字段（schedulerConfig、appearance、动作组等）
 * 改由目标套组派生，避免旧顶层默认值经 synchronizeSuiteLibraryInput 反向
 * 覆盖目标套组的配置（丢失目标套组的 idle 延迟等设置）。
 *
 * 可选的 suite-owned 投影字段（见 pet-suite-owned-projections 的清单与
 * 编译期护栏）必须同样由目标套组完全重派生：目标套组没有该字段时要从
 * 顶层移除旧值，否则旧 active suite 的头像 / 人设会在下一次持久化时经
 * synchronizeSuiteLibraryInput 写进新激活的套组。
 */
export function setActiveSuiteInPreferences(
  preferences: PetPreferences,
  suiteId: string,
): PetPreferences {
  if (preferences.suiteLibrary.activeSuiteId === suiteId) {
    return preferences;
  }

  const targetSuite = preferences.suiteLibrary.suites.find((suite) => suite.id === suiteId);

  if (!targetSuite) {
    return preferences;
  }

  return {
    ...stripSuiteOwnedOptionalProjections(preferences),
    ...targetSuite,
    suiteLibrary: {
      ...preferences.suiteLibrary,
      activeSuiteId: suiteId,
    },
  };
}

function applySuitePatch(
  preferences: PetPreferences,
  suite: PetSuite,
  suitePatch: Partial<Omit<PetSuite, 'id' | 'name'>>,
): PetPreferences {
  const actionState = updatePetActionGroupState(suite, suitePatch);
  const mergedPatch = { ...suitePatch, ...actionState };
  // 顶层字段只是 active 套组的投影：修改非 active 套组不能把它写进当前激活项。
  const isActive = preferences.suiteLibrary.activeSuiteId === suite.id;
  const suiteLibrary = {
    ...preferences.suiteLibrary,
    suites: preferences.suiteLibrary.suites.map((candidate) =>
      candidate.id === suite.id
        ? {
            ...candidate,
            ...mergedPatch,
          }
        : candidate,
    ),
  };

  return {
    ...preferences,
    ...(isActive ? mergedPatch : {}),
    suiteLibrary,
  };
}

/**
 * 按 ID 编辑指定套组（ZP-2026-0151 R1）。
 *
 * mutation plan 在发起时固定目标套组；CAS 冲突重算后仍必须修改同一目标，
 * 不能退回提交时的 active 套组。目标不存在时返回原引用，由调用方显式报冲突。
 */
export function updateSuiteById(
  preferences: PetPreferences,
  suiteId: string,
  suitePatch: Partial<Omit<PetSuite, 'id' | 'name'>>,
): PetPreferences {
  const suite = preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);
  return suite ? applySuitePatch(preferences, suite, suitePatch) : preferences;
}

export function updateActiveSuite(
  preferences: PetPreferences,
  suitePatch: Partial<Omit<PetSuite, 'id' | 'name'>>,
): PetPreferences {
  return applySuitePatch(preferences, getActiveSuite(preferences), suitePatch);
}

export function updateSuiteGalleryItemsById(
  preferences: PetPreferences,
  suiteId: string,
  galleryItems: PetGalleryItem[],
): PetPreferences {
  const nextPreferences = updateSuiteById(preferences, suiteId, {
    galleryItems: galleryItems.map((item) => ({ ...item, suiteId })),
  });

  if (nextPreferences === preferences || preferences.suiteLibrary.activeSuiteId !== suiteId) {
    return nextPreferences;
  }

  const projectedGalleryItems = nextPreferences.suiteLibrary.suites
    .find((suite) => suite.id === suiteId)!
    .galleryItems.map((item) => ({ ...item, suiteId }));

  return {
    ...nextPreferences,
    galleryItems: projectedGalleryItems,
    localAppState: {
      ...nextPreferences.localAppState,
      galleryItems: projectedGalleryItems,
    },
  };
}

export function updateActiveSuiteGalleryItems(
  preferences: PetPreferences,
  galleryItems: PetGalleryItem[],
): PetPreferences {
  return updateSuiteGalleryItemsById(
    preferences,
    preferences.suiteLibrary.activeSuiteId,
    galleryItems,
  );
}

export function clonePreferences(preferences: PetPreferences): PetPreferences {
  return {
    ...preferences,
    schedulerConfig: { ...(preferences.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG) },
    appearanceSources: { ...preferences.appearanceSources },
    appearanceRefs: { ...preferences.appearanceRefs },
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(preferences.actionEditorActionGroupSettings),
    ...(preferences.actionGroupsV2 ? { actionGroupsV2: clonePetSuiteActionGroupsV2(preferences.actionGroupsV2) } : {}),
    ...(preferences.actionRoutes ? { actionRoutes: clonePetActionRoutesV1(preferences.actionRoutes) } : {}),
    ...(preferences.actionTemplates ? { actionTemplates: clonePetActionTemplates(preferences.actionTemplates) } : {}),
    createdActionGroups: preferences.createdActionGroups.map((group) => ({ ...group })),
    actionGroupMaterialPools: cloneActionGroupMaterialPools(preferences.actionGroupMaterialPools ?? []),
    removedActionEditorActionGroupIds: [...(preferences.removedActionEditorActionGroupIds ?? [])],
    triggerBindings: clonePetTriggerBindings(preferences.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
    galleryItems: cloneGalleryItems(preferences.galleryItems),
    ...(getActiveSuite(preferences).avatar ? { avatar: clonePetSuiteAvatar(getActiveSuite(preferences).avatar!) } : {}),
    performancePowerMode: preferences.performancePowerMode,
    rendererPreference: preferences.rendererPreference,
    themePreference: preferences.themePreference,
    ...(preferences.aiPersona ? { aiPersona: clonePetAiPersona(preferences.aiPersona) } : {}),
    gallerySystemItemNames: { ...preferences.gallerySystemItemNames },
    suiteLibrary: {
      activeSuiteId: preferences.suiteLibrary.activeSuiteId,
      suites: preferences.suiteLibrary.suites.map((suite) => ({
        ...suite,
        schedulerConfig: { ...(suite.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG) },
        appearanceSources: { ...suite.appearanceSources },
        appearanceRefs: { ...suite.appearanceRefs },
        actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(suite.actionEditorActionGroupSettings),
        actionGroups: cloneActionEditorSuiteActionGroups(suite.actionGroups),
        ...(suite.actionGroupsV2 ? { actionGroupsV2: clonePetSuiteActionGroupsV2(suite.actionGroupsV2) } : {}),
        ...(suite.actionRoutes ? { actionRoutes: clonePetActionRoutesV1(suite.actionRoutes) } : {}),
        ...(suite.actionTemplates ? { actionTemplates: clonePetActionTemplates(suite.actionTemplates) } : {}),
        createdActionGroups: suite.createdActionGroups.map((group) => ({ ...group })),
        actionGroupMaterialPools: cloneActionGroupMaterialPools(suite.actionGroupMaterialPools ?? []),
        removedActionEditorActionGroupIds: [...(suite.removedActionEditorActionGroupIds ?? [])],
        triggerBindings: clonePetTriggerBindings(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
        galleryItems: cloneGalleryItems(suite.galleryItems),
        ...(suite.avatar ? { avatar: clonePetSuiteAvatar(suite.avatar) } : {}),
        ...(suite.aiPersona ? { aiPersona: clonePetAiPersona(suite.aiPersona) } : {}),
      })),
    },
    localAppState: cloneLocalAppState(preferences.localAppState),
  };
}

function removeActionGroupTriggerBindings(
  triggerBindings: PetTriggerBindings | undefined,
  actionGroupId: string,
): PetTriggerBindings {
  const nextTriggerBindings = clonePetTriggerBindings(triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS);

  for (const token of PET_TRIGGER_TOKENS) {
    if (nextTriggerBindings[token] === actionGroupId) {
      nextTriggerBindings[token] = null;
    }
  }

  return nextTriggerBindings;
}

function applyCreatedActionGroupAssetSelection<
  T extends { assetRef?: SuiteAssetRef; imageSrc?: string },
>(
  actionGroup: T,
  selection: PetCreatedActionGroupAssetSelection,
): T {
  const { assetRef: _previousAssetRef, ...actionGroupWithoutAssetRef } = actionGroup;

  return {
    ...actionGroupWithoutAssetRef,
    ...(selection.assetRef ? { assetRef: selection.assetRef } : {}),
    imageSrc: selection.imageSrc,
  } as T;
}

function appendMissingGalleryItem(
  galleryItems: PetGalleryItem[],
  galleryItem: PetGalleryItem,
): PetGalleryItem[] {
  if (
    galleryItems.some((item) =>
      item.id === galleryItem.id ||
      (item.assetId !== undefined && item.assetId === galleryItem.assetId),
    )
  ) {
    return galleryItems;
  }

  return [...galleryItems, galleryItem];
}

function cloneActionEditorActionGroupSettings(
  settings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  return Object.fromEntries(
    Object.entries(settings).map(([slot, setting]) => [slot, { ...setting }]),
  ) as Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
}

function cloneActionEditorSuiteActionGroups(
  actionGroups: PetActionEditorSuiteActionGroupInput[] | undefined,
): PetActionEditorSuiteActionGroupInput[] {
  return (actionGroups ?? []).map((group) => ({
    ...group,
    ...(group.assetRef ? { assetRef: { ...group.assetRef } } : {}),
  }));
}

function cloneActionGroupMaterialPools(
  pools: PetActionGroupMaterialPool[],
): PetActionGroupMaterialPool[] {
  return pools.map((pool) => {
    // Sanitize resolves user asset refs to srcs via the installed asset
    // registry; projections must carry that map along or imported suites
    // end up with unresolvable (src-less) materials in the editor/runtime.
    const { resolvedMaterialSources } = pool as PetActionGroupMaterialPool & {
      resolvedMaterialSources?: Partial<Record<string, string>>;
    };

    return {
      actionGroupId: pool.actionGroupId,
      coverAssetRef: pool.coverAssetRef ? { ...pool.coverAssetRef } : null,
      materialRefs: pool.materialRefs.map((materialRef) => ({
        assetRef: { ...materialRef.assetRef },
        enabled: materialRef.enabled,
        ...(materialRef.label ? { label: materialRef.label } : {}),
      })),
      ...(resolvedMaterialSources
        ? { resolvedMaterialSources: { ...resolvedMaterialSources } }
        : {}),
    };
  });
}

function cloneGalleryItems(galleryItems: PetGalleryItem[]): PetGalleryItem[] {
  return galleryItems.map((item) => ({ ...item }));
}

function cloneLocalAppState(localAppState: PetLocalAppState): PetLocalAppState {
  return {
    ...localAppState,
    galleryItems: cloneGalleryItems(localAppState.galleryItems),
    gallerySystemItemNames: { ...localAppState.gallerySystemItemNames },
    ...(localAppState.petWindowPosition
      ? { petWindowPosition: { ...localAppState.petWindowPosition } }
      : {}),
  };
}
