import { boundPetSuiteClips } from './pet-suite-clips';
import { resolveSuiteAvatarIdleSource } from './resolve-suite-avatar-src';
import {
  isDefaultPetAiPersona,
  sanitizeOptionalPetAiPersona,
  sanitizePetAiPersona,
} from '../ai/pet-ai-persona';
import { sanitizeOptionalPetKnowledgeSkill } from '../ai/pet-knowledge-skill';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { normalizePetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import { sanitizePetActionTemplateDefinitions } from '../runtime/pet-action-template-registry';
import {
  createDefaultPetActionEditorSuiteActionGroups,
  type PetActionEditorCreatedActionGroupInput,
  type PetActionEditorSuiteActionGroupInput,
  type PetActionGroupSetting,
} from './pet-action-editor-model';
import {
  projectPetSuiteActionGroupsV2,
  projectPetTriggerBindingsFromActionGroupsV2,
  sanitizePetSuiteActionGroupsV2,
} from './pet-action-group-v2';
import { projectPetActionGroupState } from './pet-action-group-updates';
import {
  applyPetActionRoutesToActionGroupsV2TriggerRefs,
  derivePetActionRoutesFromLegacy,
  projectPetTriggerBindingsFromActionRoutes,
  sanitizePetActionRoutesV1,
} from './pet-action-routes';
import { migratePetSuiteActionTemplatePlayback } from './pet-action-template-playback-migration';
import { sanitizePetChatStageProfile } from './pet-chat-stage-profile';
import {
  resolveActionGroupAssetSources,
  resolveActionGroupMaterialPoolSources,
  resolveSuiteAssetRef,
  resolveSuiteAppearanceSources,
} from './pet-suite-asset-resolver';
import { isDefaultPetSuiteAvatar, sanitizePetSuiteAvatar } from './pet-suite-avatar';
import {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  SUPPORTED_PET_VISUAL_SLOTS,
  type PetActionGroupMaterialPool,
  type PetGalleryItem,
  type PetSuite,
  type SuiteAppearanceRefs,
  type SuiteAssetRef,
} from './pet-suite-model';
import { sanitizePetSuiteInteractionProfile } from './pet-suite-interaction-profile';
import { sanitizePetSpeechPoseConfig } from './pet-speech-pose';
import { sanitizePackageMetadata } from './pet-suite-package-metadata';
import { sanitizePetSuiteProvenance } from './pet-suite-policy';
import {
  clampRestDurationMs,
  resolveActionEditorActionGroupSettingsValue,
  sanitizeActionEditorActionGroupSettings,
  sanitizeActionEditorSuiteActionGroups,
  sanitizeActionGroupMaterialPools,
  sanitizeAppearanceSources,
  sanitizeCreatedActionGroups,
  sanitizeGalleryItems,
  sanitizeRemovedActionEditorActionGroupIds,
  sanitizeRestConfig,
  sanitizeSchedulerConfig,
  sanitizeSuiteAssetRefs,
} from './pet-suite-sanitizers';
import {
  createDefaultSystemSuiteActionGroupMaterialPools,
  createDefaultSystemSuiteActionGroups,
  createDefaultSystemSuiteAppearanceRefs,
  createDefaultSystemSuiteGalleryItems,
  createDefaultTemplateSeededSuite,
} from './pet-system-suite-template';
import {
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
  sanitizePetTriggerBindings,
  type PetTriggerBindings,
} from './pet-trigger-bindings';
import { cloneActionGroupMaterialPools, cloneGalleryItems } from './pet-suite-clone';

export interface LegacySuiteInput {
  /** In-memory only when adapting a partial save against an existing suite. */
  retainedClips?: PetSuite['clips'];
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
  installedAssetRegistry?: InstalledAssetRegistry;
}

const RETIRED_BUILT_IN_SUITE_IDS = new Set(['built-in-ganyu-suite']);
const RETIRED_BUILT_IN_SUITE_NAMES = new Set(['Q版甘雨']);
const AI_THINKING_TRIGGER_TOKEN = 'ai.presence.thinking';
const LEGACY_AI_THINKING_ACTION_GROUP_ID = 'expression-confused';
const DEFAULT_AI_THINKING_ACTION_GROUP_ID = 'feedback-thinking';
// Freeze the existing repair boundary. New template content must not
// re-enable thinking for v4 users who explicitly turned it off.
const THINKING_BACKFILL_TEMPLATE_VERSION = 4;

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
    provenance.templateVersion >= THINKING_BACKFILL_TEMPLATE_VERSION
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
    templateVersion: THINKING_BACKFILL_TEMPLATE_VERSION,
  };
}

function clonePetSuiteActionGroup(
  group: PetActionEditorSuiteActionGroupInput,
): PetActionEditorSuiteActionGroupInput {
  return {
    ...group,
    ...(group.assetRef ? { assetRef: { ...group.assetRef } } : {}),
  };
}

export function normalizeSuiteGalleryItems(galleryItems: unknown, suiteId: string): PetGalleryItem[] {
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
      ? { ...group, assetRef: { ...defaultGroup.assetRef } }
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

export function createOptionalAiPersonaPatch(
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

export function createFallbackSuite(input: LegacySuiteInput): PetSuite {
  if (
    input.schedulerConfig === undefined &&
    input.restConfig === undefined &&
    input.appearanceSources === undefined &&
    input.appearanceRefs === undefined &&
    input.actionEditorActionGroupSettings === undefined &&
    input.actionGroups === undefined &&
    input.actionGroupsV2 === undefined &&
    input.actionTemplates === undefined &&
    input.actionRoutes === undefined &&
    input.createdActionGroups === undefined &&
    input.actionGroupMaterialPools === undefined &&
    input.removedActionEditorActionGroupIds === undefined &&
    input.galleryItems === undefined &&
    input.aiPersona === undefined &&
    input.avatar === undefined
  ) {
    return createDefaultTemplateSeededSuite();
  }

  const appearanceSources = sanitizeAppearanceSources(input.appearanceSources);
  const appearanceRefs = sanitizeSuiteAssetRefs(input.appearanceRefs);
  const legacyRestDurationFallbackMs = resolveLegacyRestDurationFallbackMs(input.restConfig);
  const actionEditorActionGroupSettings = sanitizeActionEditorActionGroupSettings(resolveActionEditorActionGroupSettingsValue(input));
  const actionGroupDurationSettings = applyLegacyRestDurationFallbackToActionGroupSettings(
    actionEditorActionGroupSettings,
    input.actionGroups === undefined ? legacyRestDurationFallbackMs : undefined,
  );
  const createdActionGroups = resolveActionGroupAssetSources(
    sanitizeCreatedActionGroups(input.createdActionGroups, legacyRestDurationFallbackMs),
    input.installedAssetRegistry,
  );
  const removedActionEditorActionGroupIds = sanitizeRemovedActionEditorActionGroupIds(input.removedActionEditorActionGroupIds);
  const actionGroupMaterialPools = resolveActionGroupMaterialPoolSources(
    sanitizeActionGroupMaterialPools(input.actionGroupMaterialPools),
    input.installedAssetRegistry,
  );
  const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
    actionGroupSettings: actionGroupDurationSettings,
    createdActionGroups,
    removedActionEditorActionGroupIds,
  });
  const actionGroups = resolveActionGroupAssetSources(
    sanitizeActionEditorSuiteActionGroups(input.actionGroups, fallbackActionGroups, legacyRestDurationFallbackMs),
    input.installedAssetRegistry,
  );
  const actionGroupsV2 = sanitizePetSuiteActionGroupsV2(input.actionGroupsV2, { clips: input.retainedClips });
  const actionRoutes = sanitizePetActionRoutesV1(input.actionRoutes);
  const routedActionGroupsV2 = actionGroupsV2 && actionRoutes
    ? applyPetActionRoutesToActionGroupsV2TriggerRefs(actionGroupsV2, actionRoutes)
    : actionGroupsV2;
  const actionTemplates = sanitizePetActionTemplateDefinitions(
    Array.isArray(input.actionTemplates) ? input.actionTemplates : [],
  );

  const clips = boundPetSuiteClips(input.retainedClips, routedActionGroupsV2);
  return migratePetSuiteActionTemplatePlayback(projectPetActionGroupState({
    id: DEFAULT_PET_SUITE_ID,
    ...(clips ? { clips } : {}),
    name: DEFAULT_PET_SUITE_NAME,
    provenance: sanitizePetSuiteProvenance(undefined, DEFAULT_PET_SUITE_ID),
    schedulerConfig: sanitizeSchedulerConfig(input.schedulerConfig, input.restConfig),
    restConfig: sanitizeRestConfig(input.restConfig),
    appearanceSources: resolveSuiteAppearanceSources({
      appearanceRefs,
      appearanceSources,
      installedAssetRegistry: input.installedAssetRegistry,
    }),
    appearanceRefs,
    actionEditorActionGroupSettings,
    ...(input.actionTemplatePlaybackVersion === 2 ? { actionTemplatePlaybackVersion: 2 as const } : {}),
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
          resolveSuiteTriggerBindings(input.triggerBindings, actionGroups, {
            migrateLegacyThinkingBinding: shouldMigrateLegacyThinkingBinding(input.triggerBindings, input.actionGroups),
          }),
        )
      : resolveSuiteTriggerBindings(input.triggerBindings, actionGroups, {
          migrateLegacyThinkingBinding: shouldMigrateLegacyThinkingBinding(input.triggerBindings, input.actionGroups),
        }),
    galleryItems: [],
    ...(sanitizePetSuiteAvatar(input.avatar) ? { avatar: sanitizePetSuiteAvatar(input.avatar) } : {}),
    aiPersona: sanitizePetAiPersona(input.aiPersona),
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

export function sanitizeSuite(
  value: unknown,
  fallback: PetSuite,
  installedAssetRegistry?: InstalledAssetRegistry,
  options: { backfillDefaultSystemAssets?: boolean } = {},
): PetSuite | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const rawCandidate = value as Partial<PetSuite>;
  const canonical = sanitizePetSuiteActionGroupsV2(rawCandidate.actionGroupsV2, { clips: rawCandidate.clips });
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
  // A copy and a new import can deliberately own template identity fields.
  // Their absence is authoritative too, even during same-ID replacement.
  const ownsIdentity = candidate.ownsIdentity === true;
  const cleanLegacyIdentity = !ownsIdentity && provenance.type !== 'template-seeded';
  const fallbackAiPersona = !ownsIdentity && candidate.aiPersona === undefined && fallback.id === id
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
  const fallbackAvatar = !ownsIdentity && candidate.avatar === undefined && fallback.id === id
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
  const clips = boundPetSuiteClips(candidate.clips, routedActionGroupsV2);
  if (clips && !nextAppearanceRefs.idle) {
    // Use the suite's resolved idle material for the desktop and the v4
    // package when adding a clip to a V2-only still suite.
    const idle = resolveSuiteAvatarIdleSource({
      appearanceRefs: nextAppearanceRefs, appearanceSources, actionGroupsV2: routedActionGroupsV2,
    }, installedAssetRegistry);
    if (idle?.assetRef) nextAppearanceRefs.idle = idle.assetRef;
  }
  const shouldDropLegacyDefaultAvatar = cleanLegacyIdentity && isDefaultPetSuiteAvatar(nextAvatar);
  const speechPose = sanitizePetSpeechPoseConfig(candidate.speechPose);

  const canonicalSuite = migratePetSuiteActionTemplatePlayback(projectPetActionGroupState({
    id,
    ...(clips ? { clips } : {}),
    ...(ownsIdentity ? { ownsIdentity: true as const } : {}),
    name: typeof candidate.name === 'string' && candidate.name.trim().length > 0
      ? candidate.name.trim()
      : fallback.name,
    ...(importedAt ? { importedAt } : {}),
    ...(nextProvenance.type === 'imported' && typeof candidate.importedPackageSha256 === 'string' &&
      /^[a-f0-9]{64}$/u.test(candidate.importedPackageSha256)
      ? { importedPackageSha256: candidate.importedPackageSha256 } : {}),
    ...(sanitizePackageMetadata(candidate.packageMetadata)
      ? { packageMetadata: sanitizePackageMetadata(candidate.packageMetadata)! }
      : {}),
    ...(sanitizePetSuiteInteractionProfile(candidate.interactionProfile)
      ? { interactionProfile: sanitizePetSuiteInteractionProfile(candidate.interactionProfile)! }
      : {}),
    // Local speech pose data is repaired, not refused: an invalid config
    // becomes "never configured" while a valid one keeps its candidate order.
    ...(speechPose ? { speechPose } : {}),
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
      dropDefaultPersona: cleanLegacyIdentity,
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
