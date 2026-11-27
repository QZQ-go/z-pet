import { createPetSuiteLocalId } from './pet-suite-local-id';
import type {
  PetActionEditorAssetRef,
  PetActionEditorCreatedActionGroupInput,
  PetActionEditorSuiteActionGroupInput,
  PetActionGroupSetting,
} from '../suite/pet-action-editor-model';
import { createDefaultPetActionEditorSuiteActionGroups } from '../suite/pet-action-editor-model';
import { projectPetActionGroupState } from '../suite/pet-action-group-updates';
import { migratePetSuiteActionTemplatePlayback } from '../suite/pet-action-template-playback-migration';
import {
  clonePetSuiteActionGroupsV2,
  sanitizePetSuiteActionGroupsV2,
  projectPetTriggerBindingsFromActionGroupsV2,
  projectPetActionEditorInputsFromActionGroupsV2,
  projectPetSuiteActionGroupsV2,
} from '../suite/pet-action-group-v2';
import {
  applyPetActionRoutesToActionGroupsV2TriggerRefs,
  clonePetActionRoutesV1,
  derivePetActionRoutesFromLegacy,
  projectPetTriggerBindingsFromActionRoutes,
  sanitizePetActionRoutesV1,
} from '../suite/pet-action-routes';
import {
  clonePetAiPersona,
  isDefaultPetAiPersona,
  sanitizeOptionalPetAiPersona,
  sanitizePetAiPersona,
} from '../ai/pet-ai-persona';
import {
  clonePetKnowledgeSkill,
  sanitizeOptionalPetKnowledgeSkill,
} from '../ai/pet-knowledge-skill';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { normalizePetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import {
  DEFAULT_PET_REST_CONFIG,
  DEFAULT_PET_SCHEDULER_CONFIG,
} from '../runtime/pet-runtime-contract';
import {
  resolveActionGroupAssetSources,
  resolveActionGroupMaterialPoolSources,
  resolveSuiteAssetRef,
  resolveSuiteAppearanceSources,
} from '../suite/pet-suite-asset-resolver';
import {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
  SUPPORTED_PET_VISUAL_SLOTS,
} from './pet-preferences-types';
import {
  clonePetTriggerBindings,
  DEFAULT_PET_TRIGGER_BINDINGS,
  type PetTriggerBindings,
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
  sanitizePetTriggerBindings,
} from './pet-trigger-bindings';
import { sanitizePetSuiteProvenance } from './pet-suite-policy';
import {
  createDefaultSystemSuiteActionGroups,
  createDefaultSystemSuiteActionGroupMaterialPools,
  createDefaultSystemSuiteAppearanceRefs,
  createDefaultSystemSuiteGalleryItems,
  createDefaultTemplateSeededSuite,
} from './pet-system-suite-template';
import {
  resolveActionEditorActionGroupSettingsValue,
  clampRestDurationMs,
  sanitizeActionGroupMaterialPools,
  sanitizeActionEditorActionGroupSettings,
  sanitizeActionEditorSuiteActionGroups,
  sanitizeAppearanceSources,
  sanitizeCreatedActionGroups,
  sanitizeGalleryItems,
  sanitizeRemovedActionEditorActionGroupIds,
  sanitizeRestConfig,
  sanitizeSchedulerConfig,
  sanitizeSuiteAssetRefs,
} from './pet-preferences-sanitizers';
import type {
  PetActionGroupMaterialPool,
  PetGalleryItem,
  PetPortableSuite,
  PetPreferencesInput,
  PetSuite,
  PetSuiteLibrary,
  SuiteAppearanceRefs,
  SuiteAssetRef,
} from './pet-preferences-types';
import {
  clonePetSuiteAvatar,
  isDefaultPetSuiteAvatar,
  sanitizePetSuiteAvatar,
} from './pet-suite-avatar';
import { sanitizePackageMetadata } from '../suite/pet-suite-package-metadata';
import { sanitizePetSuiteInteractionProfile } from '../suite/pet-suite-interaction-profile';
import {
  clonePetChatStageProfile,
  sanitizePetChatStageProfile,
} from './pet-chat-stage-profile';
import {
  clonePetActionTemplateDefinition,
  sanitizePetActionTemplateDefinitions,
  validatePetActionTemplateDefinitions,
  type PetActionTemplateDefinitionV1,
} from '../runtime/pet-action-template-registry';

export interface PetPreferencesCandidate {
  petScale?: unknown;
  schedulerConfig?: unknown;
  restConfig?: unknown;
  appearanceSources?: unknown;
  appearanceRefs?: unknown;
  actionEditorActionGroupSettings?: unknown;
  actionGroups?: unknown;
  actionGroupsV2?: unknown;
  actionTemplatePlaybackVersion?: unknown;
  actionTemplates?: unknown;
  actionRoutes?: unknown;
  createdActionGroups?: unknown;
  actionGroupMaterialPools?: unknown;
  removedActionEditorActionGroupIds?: unknown;
  triggerBindings?: unknown;
  galleryItems?: unknown;
  aiPersona?: unknown;
  avatar?: unknown;
  gallerySystemItemNames?: unknown;
  dividerPercent?: unknown;
  performancePowerMode?: unknown;
  rendererPreference?: unknown;
  themePreference?: unknown;
  replyBubbleDurationSeconds?: unknown;
  suiteLibrary?: unknown;
  suiteRecoverySlots?: unknown;
  suiteRecoveryCorruptSuiteIds?: unknown;
  localAppState?: unknown;
  installedAssetRegistry?: InstalledAssetRegistry;
}

const RETIRED_BUILT_IN_SUITE_IDS = new Set(['built-in-ganyu-suite']);
const RETIRED_BUILT_IN_SUITE_NAMES = new Set(['Q版甘雨']);
const AI_THINKING_TRIGGER_TOKEN = 'ai.presence.thinking';
const LEGACY_AI_THINKING_ACTION_GROUP_ID = 'expression-confused';
const DEFAULT_AI_THINKING_ACTION_GROUP_ID = 'feedback-thinking';

export function cloneSuiteAssetRefs(refs: SuiteAppearanceRefs): SuiteAppearanceRefs {
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<SuiteAppearanceRefs>((clonedRefs, slot) => {
    const ref = refs[slot];

    if (ref) {
      clonedRefs[slot] = { ...ref };
    }

    return clonedRefs;
  }, {});
}

function cloneActionEditorAssetRef(ref: PetActionEditorAssetRef | undefined): PetActionEditorAssetRef | undefined {
  return ref ? { ...ref } : undefined;
}

export function cloneActionEditorActionGroupSettings(
  settings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, PetActionGroupSetting>>>((clonedSettings, slot) => {
    const setting = settings[slot];

    if (setting) {
      clonedSettings[slot] = { ...setting };
    }

    return clonedSettings;
  }, {});
}

export function cloneActionEditorSuiteActionGroups(
  actionGroups: PetActionEditorSuiteActionGroupInput[] | undefined,
): PetActionEditorSuiteActionGroupInput[] {
  return (actionGroups ?? []).map((group) => ({
    ...group,
    ...(group.assetRef ? { assetRef: cloneActionEditorAssetRef(group.assetRef) } : {}),
  }));
}

function resolveSuiteTriggerBindings(
  value: unknown,
  actionGroups: PetActionEditorSuiteActionGroupInput[],
  options: { migrateLegacyThinkingBinding?: boolean } = {},
) {
  const availableActionGroupIds = new Set(actionGroups.map((group) => group.id));
  const sanitizedBindings = sanitizePetTriggerBindings(value);

  return Object.fromEntries(
    Object.entries(sanitizedBindings).map(([token, actionGroupId]) => {
      const resolvedActionGroupId = actionGroupId === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
        ? actionGroupId
        : actionGroupId !== null && availableActionGroupIds.has(actionGroupId)
        ? actionGroupId
        : null;

      if (
        options.migrateLegacyThinkingBinding &&
        token === AI_THINKING_TRIGGER_TOKEN &&
        resolvedActionGroupId === LEGACY_AI_THINKING_ACTION_GROUP_ID &&
        availableActionGroupIds.has(DEFAULT_AI_THINKING_ACTION_GROUP_ID)
      ) {
        return [token, DEFAULT_AI_THINKING_ACTION_GROUP_ID];
      }

      return [token, resolvedActionGroupId];
    }),
  ) as ReturnType<typeof sanitizePetTriggerBindings>;
}

function hasRawActionGroupId(value: unknown, actionGroupId: string): boolean {
  return Array.isArray(value) && value.some((candidate) => {
    if (typeof candidate !== 'object' || candidate === null) {
      return false;
    }

    const id = (candidate as { id?: unknown }).id;
    return typeof id === 'string' && id.trim() === actionGroupId;
  });
}

function shouldMigrateLegacyThinkingBinding(
  triggerBindings: unknown,
  actionGroups: unknown,
): boolean {
  if (typeof triggerBindings !== 'object' || triggerBindings === null) {
    return false;
  }

  const rawThinkingBinding = (triggerBindings as Partial<PetTriggerBindings>)[AI_THINKING_TRIGGER_TOKEN];
  return rawThinkingBinding === LEGACY_AI_THINKING_ACTION_GROUP_ID &&
    !hasRawActionGroupId(actionGroups, DEFAULT_AI_THINKING_ACTION_GROUP_ID);
}

function shouldBackfillDefaultSuiteThinkingBinding(
  suiteId: string,
  provenance: ReturnType<typeof sanitizePetSuiteProvenance>,
  triggerBindings: PetTriggerBindings,
  actionGroups: PetActionEditorSuiteActionGroupInput[],
): boolean {
  if (
    suiteId !== DEFAULT_PET_SUITE_ID ||
    provenance.type !== 'template-seeded' ||
    provenance.templateId !== DEFAULT_SYSTEM_SUITE_TEMPLATE_ID ||
    provenance.templateVersion >= DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION
  ) {
    return false;
  }

  return triggerBindings[AI_THINKING_TRIGGER_TOKEN] === null &&
    actionGroups.some((group) => group.id === DEFAULT_AI_THINKING_ACTION_GROUP_ID);
}

function resolveTemplateSeededProvenanceAfterDefaultBackfill(
  provenance: ReturnType<typeof sanitizePetSuiteProvenance>,
  didBackfillThinkingBinding: boolean,
): ReturnType<typeof sanitizePetSuiteProvenance> {
  if (!didBackfillThinkingBinding || provenance.type !== 'template-seeded') {
    return provenance;
  }

  return {
    ...provenance,
    templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
  };
}

export function cloneGalleryItems(galleryItems: PetGalleryItem[]): PetGalleryItem[] {
  return galleryItems.map((item) => ({
    ...item,
    ...(item.assetRef ? { assetRef: { ...item.assetRef } } : {}),
  }));
}

export function clonePetActionTemplates(
  templates: PetActionTemplateDefinitionV1[] | undefined,
): PetActionTemplateDefinitionV1[] {
  return (templates ?? []).map((template) => clonePetActionTemplateDefinition(template));
}

function clonePetSuiteActionGroup(
  group: PetActionEditorSuiteActionGroupInput,
): PetActionEditorSuiteActionGroupInput {
  return {
    ...group,
    ...(group.assetRef ? { assetRef: cloneActionEditorAssetRef(group.assetRef) } : {}),
  };
}

export function cloneActionGroupMaterialPools(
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
        ...(typeof materialRef.weight === 'number' ? { weight: materialRef.weight } : {}),
        ...(materialRef.tags ? { tags: [...materialRef.tags] } : {}),
      })),
      ...(resolvedMaterialSources
        ? { resolvedMaterialSources: { ...resolvedMaterialSources } }
        : {}),
    };
  });
}

function normalizeSuiteGalleryItems(galleryItems: unknown, suiteId: string): PetGalleryItem[] {
  return sanitizeGalleryItems(galleryItems).map((item) => ({
    ...item,
    suiteId,
  }));
}

function isDefaultTemplateSeededSuite(
  provenance: ReturnType<typeof sanitizePetSuiteProvenance>,
): boolean {
  return provenance.type === 'template-seeded' &&
    provenance.templateId === DEFAULT_SYSTEM_SUITE_TEMPLATE_ID;
}

function backfillDefaultSystemAppearanceRefs(
  appearanceRefs: SuiteAppearanceRefs,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
): SuiteAppearanceRefs {
  const defaultRefs = createDefaultSystemSuiteAppearanceRefs();
  return Object.entries(defaultRefs).reduce<SuiteAppearanceRefs>((nextRefs, [slot, ref]) => {
    const visualSlot = slot as PetVisualSlot;

    if (!nextRefs[visualSlot] && !appearanceSources[visualSlot]) {
      nextRefs[visualSlot] = { ...ref };
    }

    return nextRefs;
  }, { ...appearanceRefs });
}

function backfillDefaultSystemActionGroupRefs(
  actionGroups: PetActionEditorSuiteActionGroupInput[],
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
  createdActionGroups: PetActionEditorCreatedActionGroupInput[],
  removedActionEditorActionGroupIds: string[],
): PetActionEditorSuiteActionGroupInput[] {
  const defaultActionGroupsById = new Map(
    createDefaultSystemSuiteActionGroups({
      actionGroupSettings,
      createdActionGroups,
      removedActionEditorActionGroupIds,
    }).map((group) => [group.id, group]),
  );

  return actionGroups.map((group) => {
    if (group.assetRef) {
      return clonePetSuiteActionGroup(group);
    }

    const defaultGroup = defaultActionGroupsById.get(group.id);
    return defaultGroup?.assetRef
      ? { ...group, assetRef: cloneActionEditorAssetRef(defaultGroup.assetRef) }
      : clonePetSuiteActionGroup(group);
  });
}

function backfillDefaultSystemActionGroupMaterialPools(
  actionGroupMaterialPools: PetActionGroupMaterialPool[],
  actionGroups: PetActionEditorSuiteActionGroupInput[],
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
): PetActionGroupMaterialPool[] {
  const activeActionGroupsById = new Map(actionGroups.map((group) => [group.id, group]));
  const existingPoolsByActionGroupId = new Map(
    actionGroupMaterialPools.map((pool) => [pool.actionGroupId, pool]),
  );

  return createDefaultSystemSuiteActionGroupMaterialPools().reduce<PetActionGroupMaterialPool[]>(
    (nextPools, defaultPool) => {
      const existingPool = existingPoolsByActionGroupId.get(defaultPool.actionGroupId);
      const actionGroup = activeActionGroupsById.get(defaultPool.actionGroupId);
      const rawSource = actionGroup && appearanceSources[actionGroup.visualSlot];
      const canonicalSource = resolveSuiteAssetRef(defaultPool.coverAssetRef ?? undefined)?.src;
      if (existingPool || !actionGroup || (rawSource && rawSource !== canonicalSource)) {
        return nextPools;
      }

      const defaultCoverAssetRef = defaultPool.coverAssetRef;
      if (
        !defaultCoverAssetRef ||
        !actionGroup.assetRef ||
        actionGroup.assetRef.type !== defaultCoverAssetRef.type ||
        actionGroup.assetRef.assetId !== defaultCoverAssetRef.assetId
      ) {
        return nextPools;
      }

      return [...nextPools, defaultPool];
    },
    cloneActionGroupMaterialPools(actionGroupMaterialPools),
  );
}

function createOptionalAiPersonaPatch(
  value: unknown,
  options: { dropDefaultPersona?: boolean } = {},
): Pick<PetSuite, 'aiPersona'> | Record<string, never> {
  const aiPersona = sanitizeOptionalPetAiPersona(value);
  if (aiPersona && options.dropDefaultPersona && isDefaultPetAiPersona(aiPersona)) {
    return {};
  }

  return aiPersona ? { aiPersona } : {};
}

function resolveLegacyRestDurationFallbackMs(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const restConfig = value as { restDurationMs?: unknown };
  return typeof restConfig.restDurationMs === 'number' && Number.isFinite(restConfig.restDurationMs)
    ? clampRestDurationMs(restConfig.restDurationMs)
    : undefined;
}

function applyLegacyRestDurationFallbackToActionGroupSettings(
  settings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
  fallbackDurationMs: number | undefined,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  if (fallbackDurationMs === undefined) {
    return settings;
  }

  return SUPPORTED_PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, PetActionGroupSetting>>>((nextSettings, slot) => {
    const existingSetting = nextSettings[slot];

    if (
      slot.startsWith('rest-') &&
      (!existingSetting || typeof existingSetting.durationMs !== 'number')
    ) {
      nextSettings[slot] = {
        durationMs: fallbackDurationMs,
        selectedAppliedActionId: existingSetting?.selectedAppliedActionId ?? null,
      };
    }

    return nextSettings;
  }, { ...settings });
}

export function createFallbackSuite(preferences: PetPreferencesCandidate): PetSuite {
  if (
    preferences.schedulerConfig === undefined &&
    preferences.restConfig === undefined &&
    preferences.appearanceSources === undefined &&
    preferences.appearanceRefs === undefined &&
    preferences.actionEditorActionGroupSettings === undefined &&
    preferences.actionGroups === undefined &&
    preferences.actionGroupsV2 === undefined &&
    preferences.actionTemplates === undefined &&
    preferences.actionRoutes === undefined &&
    preferences.createdActionGroups === undefined &&
    preferences.actionGroupMaterialPools === undefined &&
    preferences.removedActionEditorActionGroupIds === undefined &&
    preferences.galleryItems === undefined &&
    preferences.aiPersona === undefined &&
    preferences.avatar === undefined
  ) {
    return createDefaultTemplateSeededSuite();
  }

  const appearanceSources = sanitizeAppearanceSources(preferences.appearanceSources);
  const appearanceRefs = sanitizeSuiteAssetRefs(preferences.appearanceRefs);
  const legacyRestDurationFallbackMs = resolveLegacyRestDurationFallbackMs(preferences.restConfig);
  const actionEditorActionGroupSettings = sanitizeActionEditorActionGroupSettings(resolveActionEditorActionGroupSettingsValue(preferences));
  const actionGroupDurationSettings = applyLegacyRestDurationFallbackToActionGroupSettings(
    actionEditorActionGroupSettings,
    preferences.actionGroups === undefined ? legacyRestDurationFallbackMs : undefined,
  );
  const createdActionGroups = resolveActionGroupAssetSources(
    sanitizeCreatedActionGroups(preferences.createdActionGroups, legacyRestDurationFallbackMs),
    preferences.installedAssetRegistry,
  );
  const removedActionEditorActionGroupIds = sanitizeRemovedActionEditorActionGroupIds(preferences.removedActionEditorActionGroupIds);
  const actionGroupMaterialPools = resolveActionGroupMaterialPoolSources(
    sanitizeActionGroupMaterialPools(preferences.actionGroupMaterialPools),
    preferences.installedAssetRegistry,
  );
  const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
    actionGroupSettings: actionGroupDurationSettings,
    createdActionGroups,
    removedActionEditorActionGroupIds,
  });
  const actionGroups = resolveActionGroupAssetSources(
    sanitizeActionEditorSuiteActionGroups(preferences.actionGroups, fallbackActionGroups, legacyRestDurationFallbackMs),
    preferences.installedAssetRegistry,
  );
  const actionGroupsV2 = sanitizePetSuiteActionGroupsV2(preferences.actionGroupsV2);
  const actionRoutes = sanitizePetActionRoutesV1(preferences.actionRoutes);
  const routedActionGroupsV2 = actionGroupsV2 && actionRoutes
    ? applyPetActionRoutesToActionGroupsV2TriggerRefs(actionGroupsV2, actionRoutes)
    : actionGroupsV2;
  const actionTemplates = sanitizePetActionTemplateDefinitions(
    Array.isArray(preferences.actionTemplates) ? preferences.actionTemplates : [],
  );

  return migratePetSuiteActionTemplatePlayback(projectPetActionGroupState({
    id: DEFAULT_PET_SUITE_ID,
    name: DEFAULT_PET_SUITE_NAME,
    provenance: sanitizePetSuiteProvenance(undefined, DEFAULT_PET_SUITE_ID),
    schedulerConfig: sanitizeSchedulerConfig(preferences.schedulerConfig, preferences.restConfig),
    restConfig: sanitizeRestConfig(preferences.restConfig),
    appearanceSources: resolveSuiteAppearanceSources({
      appearanceRefs,
      appearanceSources,
      installedAssetRegistry: preferences.installedAssetRegistry,
    }),
    appearanceRefs,
    actionEditorActionGroupSettings,
    ...(preferences.actionTemplatePlaybackVersion === 2 ? { actionTemplatePlaybackVersion: 2 as const } : {}),
    actionGroups,
    ...(routedActionGroupsV2 ? { actionGroupsV2: routedActionGroupsV2 } : {}),
    ...(actionRoutes ? { actionRoutes } : {}),
    ...(actionTemplates.length > 0 ? { actionTemplates } : {}),
    createdActionGroups,
    actionGroupMaterialPools,
    removedActionEditorActionGroupIds,
    triggerBindings: actionRoutes
      ? projectPetTriggerBindingsFromActionRoutes(
          actionRoutes,
          resolveSuiteTriggerBindings(preferences.triggerBindings, actionGroups, {
            migrateLegacyThinkingBinding: shouldMigrateLegacyThinkingBinding(preferences.triggerBindings, preferences.actionGroups),
          }),
        )
      : resolveSuiteTriggerBindings(preferences.triggerBindings, actionGroups, {
          migrateLegacyThinkingBinding: shouldMigrateLegacyThinkingBinding(preferences.triggerBindings, preferences.actionGroups),
        }),
    galleryItems: [],
    ...(sanitizePetSuiteAvatar(preferences.avatar) ? { avatar: sanitizePetSuiteAvatar(preferences.avatar) } : {}),
    aiPersona: sanitizePetAiPersona(preferences.aiPersona),
  }));
}

function hasRetiredBuiltInAssetReference(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.includes('pet-gallery-ganyu');
  }

  if (Array.isArray(value)) {
    return value.some((entry) => hasRetiredBuiltInAssetReference(entry));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.values(value).some((entry) => hasRetiredBuiltInAssetReference(entry));
  }

  return false;
}

function hasUserSuiteAssetReference(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  return Object.values(value).some((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      return false;
    }

    const candidate = entry as Partial<SuiteAssetRef>;
    return candidate.type === 'user' && typeof candidate.assetId === 'string';
  });
}

function isRetiredBuiltInSuiteCandidate(candidate: Partial<PetSuite>, id: string): boolean {
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';

  return RETIRED_BUILT_IN_SUITE_IDS.has(id)
    || (RETIRED_BUILT_IN_SUITE_NAMES.has(name) && !hasUserSuiteAssetReference(candidate.appearanceRefs))
    || hasRetiredBuiltInAssetReference(candidate.appearanceSources);
}

function sanitizeSuite(
  value: unknown,
  fallback: PetSuite,
  installedAssetRegistry?: InstalledAssetRegistry,
  options: { backfillDefaultSystemAssets?: boolean } = {},
): PetSuite | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const rawCandidate = value as Partial<PetSuite>;
  const canonical = sanitizePetSuiteActionGroupsV2(rawCandidate.actionGroupsV2);
  const candidate: Partial<PetSuite> = canonical
    ? projectPetActionGroupState({
        ...rawCandidate,
        appearanceRefs: sanitizeSuiteAssetRefs(rawCandidate.appearanceRefs),
        actionEditorActionGroupSettings: sanitizeActionEditorActionGroupSettings(rawCandidate.actionEditorActionGroupSettings),
        actionGroups: sanitizeActionEditorSuiteActionGroups(rawCandidate.actionGroups, []),
        createdActionGroups: sanitizeCreatedActionGroups(rawCandidate.createdActionGroups),
        actionGroupMaterialPools: sanitizeActionGroupMaterialPools(rawCandidate.actionGroupMaterialPools),
        actionGroupsV2: canonical,
      })
    : rawCandidate;
  const id = typeof candidate.id === 'string' && candidate.id.trim().length > 0
    ? candidate.id.trim()
    : '';

  if (id.length === 0) {
    return undefined;
  }

  if (isRetiredBuiltInSuiteCandidate(candidate, id)) {
    return undefined;
  }

  const appearanceSources = sanitizeAppearanceSources(candidate.appearanceSources);
  const appearanceRefs = sanitizeSuiteAssetRefs(candidate.appearanceRefs);
  // 归属即所在套组：清洗后统一补 suiteId，缺标签的历史成员不会留在规范快照里
  // （ZP-2026-0144）。归属补标只规范已有成员，不证明其历史写入正确。
  const galleryItems = normalizeSuiteGalleryItems(candidate.galleryItems, id);
  const localAssetRegistry: InstalledAssetRegistry = {};
  for (const item of galleryItems) {
    const itemRef = item.assetRef ?? (item.assetId?.startsWith('user:')
      ? { type: 'user' as const, assetId: item.assetId }
      : undefined);
    if (itemRef?.type === 'user' && item.src.trim().length > 0) {
      localAssetRegistry[itemRef.assetId] = {
        type: 'user', assetId: itemRef.assetId, src: item.src, hitTestSrc: item.src,
      };
    }
  }
  for (const [slot, ref] of Object.entries(appearanceRefs)) {
    const src = appearanceSources[slot as PetVisualSlot];
    if (ref?.type === 'user' && src && !localAssetRegistry[ref.assetId]) {
      localAssetRegistry[ref.assetId] = {
        type: 'user', assetId: ref.assetId, src, hitTestSrc: src,
      };
    }
  }
  installedAssetRegistry = { ...localAssetRegistry, ...installedAssetRegistry };
  const legacyRestDurationFallbackMs = resolveLegacyRestDurationFallbackMs(candidate.restConfig);
  const actionEditorActionGroupSettings = sanitizeActionEditorActionGroupSettings(resolveActionEditorActionGroupSettingsValue(candidate));
  const actionGroupDurationSettings = applyLegacyRestDurationFallbackToActionGroupSettings(
    actionEditorActionGroupSettings,
    candidate.actionGroups === undefined ? legacyRestDurationFallbackMs : undefined,
  );
  const createdActionGroups = resolveActionGroupAssetSources(
    sanitizeCreatedActionGroups(candidate.createdActionGroups, legacyRestDurationFallbackMs),
    installedAssetRegistry,
  );
  const removedActionEditorActionGroupIds = sanitizeRemovedActionEditorActionGroupIds(candidate.removedActionEditorActionGroupIds);
  const actionGroupMaterialPools = resolveActionGroupMaterialPoolSources(
    sanitizeActionGroupMaterialPools(candidate.actionGroupMaterialPools),
    installedAssetRegistry,
  );
  const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
    actionGroupSettings: actionGroupDurationSettings,
    createdActionGroups,
    removedActionEditorActionGroupIds,
  });
  const actionGroups = resolveActionGroupAssetSources(
    sanitizeActionEditorSuiteActionGroups(candidate.actionGroups, fallbackActionGroups, legacyRestDurationFallbackMs),
    installedAssetRegistry,
  );
  const actionGroupsV2 = sanitizePetSuiteActionGroupsV2(candidate.actionGroupsV2);
  const actionTemplates = sanitizePetActionTemplateDefinitions(
    Array.isArray(candidate.actionTemplates) ? candidate.actionTemplates : [],
  );
  const provenance = sanitizePetSuiteProvenance(candidate.provenance, id);
  const importedAt = sanitizeSuiteImportedAt(candidate.importedAt);
  const shouldBackfillDefaultSystemAssets = options.backfillDefaultSystemAssets !== false &&
    isDefaultTemplateSeededSuite(provenance);
  const nextAppearanceRefs = shouldBackfillDefaultSystemAssets
    ? backfillDefaultSystemAppearanceRefs(appearanceRefs, appearanceSources)
    : appearanceRefs;
  const nextActionGroups = shouldBackfillDefaultSystemAssets
    ? backfillDefaultSystemActionGroupRefs(
        actionGroups,
        actionEditorActionGroupSettings,
        createdActionGroups,
        removedActionEditorActionGroupIds,
      )
    : actionGroups;
  const nextActionGroupMaterialPools = shouldBackfillDefaultSystemAssets
    ? backfillDefaultSystemActionGroupMaterialPools(actionGroupMaterialPools, nextActionGroups, appearanceSources)
    : actionGroupMaterialPools;
  const triggerBindings = resolveSuiteTriggerBindings(candidate.triggerBindings, actionGroups, {
    migrateLegacyThinkingBinding: shouldMigrateLegacyThinkingBinding(candidate.triggerBindings, candidate.actionGroups),
  });
  const shouldBackfillThinkingBinding = shouldBackfillDefaultSuiteThinkingBinding(
    id,
    provenance,
    triggerBindings,
    nextActionGroups,
  );
  const nextTriggerBindings = shouldBackfillThinkingBinding
    ? {
        ...triggerBindings,
        [AI_THINKING_TRIGGER_TOKEN]: DEFAULT_AI_THINKING_ACTION_GROUP_ID,
      }
    : triggerBindings;
  const fallbackAiPersona = candidate.aiPersona === undefined && fallback.id === id
    ? fallback.aiPersona
    : undefined;
  const fallbackKnowledgeSkill = candidate.knowledgeSkill === undefined && fallback.id === id
    ? fallback.knowledgeSkill
    : undefined;
  const nextKnowledgeSkill = sanitizeOptionalPetKnowledgeSkill(candidate.knowledgeSkill ?? fallbackKnowledgeSkill);
  const fallbackChatStage = candidate.chatStage === undefined && fallback.id === id
    ? fallback.chatStage
    : undefined;
  const nextChatStage = sanitizePetChatStageProfile(candidate.chatStage ?? fallbackChatStage);
  const idleMotionStyle = normalizePetIdleMotionStyle(candidate.idleMotionStyle);
  const fallbackAvatar = candidate.avatar === undefined && fallback.id === id
    ? fallback.avatar
    : undefined;
  const nextProvenance = resolveTemplateSeededProvenanceAfterDefaultBackfill(
    provenance,
    shouldBackfillThinkingBinding,
  );
  const nextActionGroupsV2 = actionGroupsV2
    ? actionGroupsV2
    : shouldBackfillDefaultSystemAssets
      ? projectPetSuiteActionGroupsV2({
          provenance: nextProvenance,
          appearanceRefs: nextAppearanceRefs,
          actionEditorActionGroupSettings,
          actionGroups: nextActionGroups,
          createdActionGroups,
          actionGroupMaterialPools: nextActionGroupMaterialPools,
          removedActionEditorActionGroupIds,
          triggerBindings: nextTriggerBindings,
        })
      : undefined;
  // Routes are canonical once stored; suites that only carry V2 groups plus
  // legacy bindings get their routes derived on first sanitize (stable and
  // idempotent, so repeated loads do not rewrite history).
  const hasExplicitActionRoutes = sanitizePetActionRoutesV1((candidate as Partial<PetSuite>).actionRoutes) !== undefined;
  const routeSourceBindings = nextActionGroupsV2 && !hasExplicitActionRoutes
    ? Object.entries(projectPetTriggerBindingsFromActionGroupsV2(nextActionGroupsV2, nextTriggerBindings) ?? nextTriggerBindings)
        .reduce<PetTriggerBindings>((bindings, [token, actionGroupId]) => {
          if (actionGroupId) {
            bindings[token as keyof PetTriggerBindings] = actionGroupId;
          }
          return bindings;
        }, { ...nextTriggerBindings })
    : nextTriggerBindings;
  const actionRoutes = sanitizePetActionRoutesV1((candidate as Partial<PetSuite>).actionRoutes)
    ?? (nextActionGroupsV2
      ? derivePetActionRoutesFromLegacy({
          actionGroupsV2: nextActionGroupsV2,
          triggerBindings: routeSourceBindings,
        })
      : undefined);
  const routedActionGroupsV2 = nextActionGroupsV2 && actionRoutes && hasExplicitActionRoutes
    ? applyPetActionRoutesToActionGroupsV2TriggerRefs(nextActionGroupsV2, actionRoutes)
    : nextActionGroupsV2;
  const routedTriggerBindings = actionRoutes && hasExplicitActionRoutes
    ? projectPetTriggerBindingsFromActionRoutes(actionRoutes, nextTriggerBindings)
    : nextTriggerBindings;
  const nextAvatar = sanitizePetSuiteAvatar(candidate.avatar ?? fallbackAvatar);
  const shouldDropLegacyDefaultAvatar = provenance.type !== 'template-seeded' &&
    isDefaultPetSuiteAvatar(nextAvatar);

  const canonicalSuite = migratePetSuiteActionTemplatePlayback(projectPetActionGroupState({
    id,
    name: typeof candidate.name === 'string' && candidate.name.trim().length > 0
      ? candidate.name.trim()
      : fallback.name,
    ...(importedAt ? { importedAt } : {}),
    ...(sanitizePackageMetadata(candidate.packageMetadata)
      ? { packageMetadata: sanitizePackageMetadata(candidate.packageMetadata)! }
      : {}),
    ...(sanitizePetSuiteInteractionProfile(candidate.interactionProfile)
      ? { interactionProfile: sanitizePetSuiteInteractionProfile(candidate.interactionProfile)! }
      : {}),
    provenance: nextProvenance,
    schedulerConfig: sanitizeSchedulerConfig(candidate.schedulerConfig, candidate.restConfig),
    restConfig: sanitizeRestConfig(candidate.restConfig),
    appearanceSources: resolveSuiteAppearanceSources({
      appearanceRefs: nextAppearanceRefs,
      appearanceSources,
      installedAssetRegistry,
    }),
    appearanceRefs: nextAppearanceRefs,
    actionEditorActionGroupSettings,
    ...(candidate.actionTemplatePlaybackVersion === 2 ? { actionTemplatePlaybackVersion: 2 as const } : {}),
    actionGroups: nextActionGroups,
    ...(routedActionGroupsV2 ? { actionGroupsV2: routedActionGroupsV2 } : {}),
    ...(actionTemplates.length > 0 ? { actionTemplates } : {}),
    ...(actionRoutes ? { actionRoutes } : {}),
    createdActionGroups,
    actionGroupMaterialPools: nextActionGroupMaterialPools,
    removedActionEditorActionGroupIds,
    triggerBindings: routedTriggerBindings,
    galleryItems: galleryItems.length > 0
      ? galleryItems
      : shouldBackfillDefaultSystemAssets
        ? createDefaultSystemSuiteGalleryItems(id)
        : cloneGalleryItems(fallback.galleryItems),
    ...(nextAvatar && !shouldDropLegacyDefaultAvatar
      ? { avatar: nextAvatar }
      : {}),
    ...createOptionalAiPersonaPatch(candidate.aiPersona ?? fallbackAiPersona, {
      dropDefaultPersona: provenance.type !== 'template-seeded',
    }),
    ...(nextChatStage ? { chatStage: nextChatStage } : {}),
    ...(idleMotionStyle === 'vertical' ? { idleMotionStyle } : {}),
    ...(nextKnowledgeSkill ? { knowledgeSkill: nextKnowledgeSkill } : {}),
  }));
  return canonicalSuite;
}

function sanitizeSuiteImportedAt(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= 40 && Number.isFinite(Date.parse(normalized))
    ? normalized
    : undefined;
}

/**
 * 顶层 `galleryItems` / `localAppState.galleryItems` 是旧数据通道（pre-suite-library
 * 时代的投影）。只有候选**没有 suiteLibrary**时它们才代表唯一的成员事实源；已有
 * 套组库时无主条目不能再被判给默认套组，否则任意写路径漏打的成员都会泄漏过去
 * （ZP-2026-0144）。
 */
export function attachLegacyGalleryItemsToSuites(
  suiteLibrary: PetSuiteLibrary,
  legacyGalleryItems: PetGalleryItem[],
  options: { allowUnlabeledItemsForDefaultSuite?: boolean } = {},
): PetSuiteLibrary {
  const allowUnlabeledItemsForDefaultSuite = options.allowUnlabeledItemsForDefaultSuite === true;

  return {
    ...suiteLibrary,
    suites: suiteLibrary.suites.map((suite) => {
      const suiteGalleryItems = suite.galleryItems;
      const existingIds = new Set(suiteGalleryItems.map((item) => item.id));
      const migratedItems = legacyGalleryItems.reduce<PetGalleryItem[]>((items, item) => {
        if (existingIds.has(item.id)) {
          return items;
        }

        if (
          item.suiteId === suite.id
          || (allowUnlabeledItemsForDefaultSuite && !item.suiteId && suite.id === DEFAULT_PET_SUITE_ID)
        ) {
          // 迁移进套组的成员同样按「归属即所在套组」打标，规范形态不允许无主成员。
          items.push({ ...item, suiteId: suite.id });
          existingIds.add(item.id);
        }

        return items;
      }, []);

      return {
        ...suite,
        galleryItems: [
          ...cloneGalleryItems(suiteGalleryItems),
          ...migratedItems,
        ],
      };
    }),
  };
}

export function sanitizeSuiteLibrary(
  value: unknown,
  fallbackSuite: PetSuite,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetSuiteLibrary {
  if (typeof value !== 'object' || value === null) {
    return {
      activeSuiteId: fallbackSuite.id,
      suites: [fallbackSuite],
    };
  }

  const candidate = value as { activeSuiteId?: unknown; suites?: unknown };
  const seenSuiteIds = new Set<string>();
  const suites = Array.isArray(candidate.suites)
    ? candidate.suites.reduce<PetSuite[]>((sanitizedSuites, suiteCandidate) => {
        const suite = sanitizeSuite(suiteCandidate, fallbackSuite, installedAssetRegistry);

        if (suite && !seenSuiteIds.has(suite.id)) {
          sanitizedSuites.push(suite);
          seenSuiteIds.add(suite.id);
        }

        return sanitizedSuites;
      }, [])
    : [];
  const effectiveSuites = suites.length > 0 ? suites : [fallbackSuite];
  const requestedActiveSuiteId = typeof candidate.activeSuiteId === 'string'
    ? candidate.activeSuiteId.trim()
    : '';
  const activeSuiteId = effectiveSuites.some((suite) => suite.id === requestedActiveSuiteId)
    ? requestedActiveSuiteId
    : effectiveSuites[0].id;

  return {
    activeSuiteId,
    suites: effectiveSuites,
  };
}

// resolvedMaterialSources is derived from the local installed asset registry
// and must not leak into portable suites (export/import roundtrips re-resolve
// on the receiving side).
function stripPortableActionGroupMaterialPools(
  pools: PetActionGroupMaterialPool[],
): PetActionGroupMaterialPool[] {
  return pools.map((pool) => {
    const { resolvedMaterialSources: _resolved, ...portable } =
      pool as PetActionGroupMaterialPool & {
        resolvedMaterialSources?: Partial<Record<string, string>>;
      };
    return portable;
  });
}

export function createPortableSuite(suite: PetSuite): PetPortableSuite {
  suite = migratePetSuiteActionTemplatePlayback(suite);
  const actionGroupsV2Projection = projectPetActionEditorInputsFromActionGroupsV2(suite.actionGroupsV2);
  // Routes are the canonical trigger contract: derive them from the V2
  // groups plus legacy bindings when a suite never stored routes, then
  // project the legacy binding map back out of the routes so multi-entry
  // relations survive the portable roundtrip.
  const actionRoutes = suite.actionRoutes ??
    (suite.actionGroupsV2
      ? derivePetActionRoutesFromLegacy({
          actionGroupsV2: suite.actionGroupsV2,
          triggerBindings: suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS,
        })
      : undefined);
  const triggerBindings = actionRoutes
    ? projectPetTriggerBindingsFromActionRoutes(actionRoutes, suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS)
    : clonePetTriggerBindings(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS);

  return {
    name: suite.name,
    ...(suite.interactionProfile ? { interactionProfile: sanitizePetSuiteInteractionProfile(suite.interactionProfile) } : {}),
    provenance: suite.provenance ? { ...suite.provenance } : undefined,
    schedulerConfig: { ...(suite.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG) },
    ...(suite.idleMotionStyle === 'vertical' ? { idleMotionStyle: suite.idleMotionStyle } : {}),
    appearanceSources: { ...suite.appearanceSources },
    appearanceRefs: cloneSuiteAssetRefs(suite.appearanceRefs),
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(suite.actionEditorActionGroupSettings),
    actionTemplatePlaybackVersion: suite.actionTemplatePlaybackVersion,
    actionGroups: cloneActionEditorSuiteActionGroups(actionGroupsV2Projection?.actionGroups ?? suite.actionGroups),
    ...(suite.actionGroupsV2 ? { actionGroupsV2: clonePetSuiteActionGroupsV2(suite.actionGroupsV2) } : {}),
    ...(suite.actionTemplates ? { actionTemplates: clonePetActionTemplates(suite.actionTemplates) } : {}),
    ...(actionRoutes ? { actionRoutes: clonePetActionRoutesV1(actionRoutes) } : {}),
    createdActionGroups: (actionGroupsV2Projection?.createdActionGroups ?? suite.createdActionGroups).map((group) => ({
      ...group,
      ...(group.assetRef ? { assetRef: cloneActionEditorAssetRef(group.assetRef) } : {}),
    })),
    actionGroupMaterialPools: stripPortableActionGroupMaterialPools(
      cloneActionGroupMaterialPools(
        actionGroupsV2Projection?.actionGroupMaterialPools ??
          suite.actionGroupMaterialPools ??
          [],
      ),
    ),
    removedActionEditorActionGroupIds: [...(actionGroupsV2Projection?.removedActionEditorActionGroupIds ?? suite.removedActionEditorActionGroupIds ?? [])],
    triggerBindings: clonePetTriggerBindings(triggerBindings ?? suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
    galleryItems: cloneGalleryItems(suite.galleryItems),
    ...(suite.avatar ? { avatar: clonePetSuiteAvatar(suite.avatar) } : {}),
    ...(suite.aiPersona ? { aiPersona: clonePetAiPersona(suite.aiPersona) } : {}),
    ...(suite.chatStage ? { chatStage: clonePetChatStageProfile(suite.chatStage) } : {}),
    ...(suite.knowledgeSkill ? { knowledgeSkill: clonePetKnowledgeSkill(suite.knowledgeSkill) } : {}),
  };
}

export function sanitizePetSuitePackage(
  value: unknown,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetPortableSuite | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as { format?: unknown; version?: unknown; suite?: unknown };

  if (candidate.format !== 'zpet' || candidate.version !== 3) {
    return null;
  }

  const fallbackSuite: PetSuite = {
    id: DEFAULT_PET_SUITE_ID,
    name: DEFAULT_PET_SUITE_NAME,
    provenance: sanitizePetSuiteProvenance(undefined, DEFAULT_PET_SUITE_ID),
    schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG },
    restConfig: { ...DEFAULT_PET_REST_CONFIG },
    appearanceSources: {},
    appearanceRefs: {},
    actionEditorActionGroupSettings: {},
    actionGroups: createDefaultPetActionEditorSuiteActionGroups({ actionGroupSettings: {} }),
    createdActionGroups: [],
    actionGroupMaterialPools: [],
    removedActionEditorActionGroupIds: [],
    triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS },
    galleryItems: [],
  };
  const rawSuite = typeof candidate.suite === 'object' && candidate.suite !== null
    ? { id: DEFAULT_PET_SUITE_ID, ...candidate.suite }
    : candidate.suite;
  if (typeof rawSuite !== 'object' || rawSuite === null) {
    return null;
  }
  const rawActionTemplates = (rawSuite as { actionTemplates?: unknown }).actionTemplates;
  if (rawActionTemplates !== undefined) {
    if (!Array.isArray(rawActionTemplates)
      || validatePetActionTemplateDefinitions(rawActionTemplates).issues.length > 0) {
      return null;
    }
  }
  const sanitizedSuite = sanitizeSuite(
    rawSuite,
    fallbackSuite,
    installedAssetRegistry,
    { backfillDefaultSystemAssets: false },
  );

  return sanitizedSuite ? createPortableSuite(sanitizedSuite) : null;
}

export function createNextImportedSuiteId(suites: PetSuite[]): string {
  return createPetSuiteLocalId(suites.map((suite) => suite.id));
}

export function synchronizeSuiteLibraryInput(
  preferences: PetPreferencesInput,
  createdActionGroups: PetActionEditorCreatedActionGroupInput[],
  removedActionEditorActionGroupIds: string[],
): PetSuiteLibrary | undefined {
  if (!preferences.suiteLibrary) {
    return undefined;
  }

  return {
    ...preferences.suiteLibrary,
    suites: preferences.suiteLibrary.suites.map((suite) =>
      suite.id === preferences.suiteLibrary?.activeSuiteId
        ? (() => {
            const actionEditorActionGroupSettings = preferences.actionEditorActionGroupSettings ?? {};
            const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
              actionGroupSettings: actionEditorActionGroupSettings,
              createdActionGroups,
              removedActionEditorActionGroupIds,
            });

            const aiPersonaPatch = createOptionalAiPersonaPatch(preferences.aiPersona ?? suite.aiPersona);
            const avatarPatch = preferences.avatar === undefined
              ? {}
              : (sanitizePetSuiteAvatar(preferences.avatar)
                ? { avatar: sanitizePetSuiteAvatar(preferences.avatar) }
                : { avatar: undefined });

            return {
              ...suite,
              schedulerConfig: preferences.schedulerConfig ?? suite.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG,
              appearanceSources: preferences.appearanceSources,
              appearanceRefs: preferences.appearanceRefs ?? suite.appearanceRefs,
              actionEditorActionGroupSettings,
              actionTemplatePlaybackVersion: preferences.actionTemplatePlaybackVersion ?? suite.actionTemplatePlaybackVersion,
              actionGroups: sanitizeActionEditorSuiteActionGroups(preferences.actionGroups, fallbackActionGroups),
              ...(preferences.actionGroupsV2
                ? { actionGroupsV2: sanitizePetSuiteActionGroupsV2(preferences.actionGroupsV2) }
                : suite.actionGroupsV2
                  ? { actionGroupsV2: clonePetSuiteActionGroupsV2(suite.actionGroupsV2) }
                  : {}),
              ...(preferences.actionTemplates
                ? { actionTemplates: sanitizePetActionTemplateDefinitions(preferences.actionTemplates) }
                : suite.actionTemplates
                  ? { actionTemplates: clonePetActionTemplates(suite.actionTemplates) }
                  : {}),
              ...(preferences.actionRoutes
                ? { actionRoutes: sanitizePetActionRoutesV1(preferences.actionRoutes) ?? suite.actionRoutes }
                : {}),
              createdActionGroups,
              actionGroupMaterialPools: sanitizeActionGroupMaterialPools(preferences.actionGroupMaterialPools ?? suite.actionGroupMaterialPools ?? []),
              removedActionEditorActionGroupIds,
              triggerBindings: sanitizePetTriggerBindings(preferences.triggerBindings, suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
              galleryItems: normalizeSuiteGalleryItems(suite.galleryItems, suite.id),
              ...avatarPatch,
              ...aiPersonaPatch,
            };
          })()
        : suite,
    ),
  };
}
