import {
  clonePetAiPersona,
} from '../ai/pet-ai-persona';
import { clonePetSuiteAvatar } from './pet-suite-avatar';
import {
  clampDividerPercent,
  clampFreeActivityIntervalSeconds,
  clampPetScale,
  createDefaultGlobalShortcuts,
  sanitizeGalleryItems,
  sanitizeGallerySystemItemNames,
  sanitizePetWindowPosition,
} from './pet-preferences-sanitizers';
import {
  clonePetSuiteActionGroupsV2,
} from '../suite/pet-action-group-v2';
import {
  clonePetActionRoutesV1,
} from '../suite/pet-action-routes';
import {
  cloneActionEditorActionGroupSettings,
  cloneActionEditorSuiteActionGroups,
  cloneActionGroupMaterialPools,
  cloneGalleryItems,
  clonePetActionTemplates,
  cloneSuiteAssetRefs,
} from '../suite/pet-suite-clone';
import {
  clonePetTriggerBindings,
  DEFAULT_PET_TRIGGER_BINDINGS,
} from './pet-trigger-bindings';
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG, type PetSchedulerConfig } from '../runtime/pet-runtime-contract';
import {
  DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS,
  DEFAULT_PET_RENDERER_PREFERENCE,
  DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS,
  DEFAULT_PET_THEME_PREFERENCE,
  DEFAULT_PERFORMANCE_POWER_MODE,
} from './pet-preferences-types';
import type {
  PetLocalAppState,
  PetPreferences,
  PetPreferencesInput,
  PetSuite,
  PetSuiteLibrary,
} from './pet-preferences-types';
/** Runtime scheduler view with the profile-wide interval and suite-owned jitter. */
export function resolvePetRuntimeSchedulerConfig(
  preferences: Pick<PetPreferences, 'schedulerConfig' | 'freeActivityIntervalSeconds'>,
): PetSchedulerConfig {
  return {
    ...(preferences.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG),
    freeActivityDelayMs: clampFreeActivityIntervalSeconds(preferences.freeActivityIntervalSeconds) * 1_000,
  };
}

export function sanitizeLocalAppState(value: unknown, fallback: PetLocalAppState): PetLocalAppState {
  if (typeof value !== 'object' || value === null) {
    return fallback;
  }

  const candidate = value as Partial<PetLocalAppState>;
  const petWindowPosition = sanitizePetWindowPosition(candidate.petWindowPosition ?? fallback.petWindowPosition);

  return {
    petScale: clampPetScale(candidate.petScale),
    galleryItems: sanitizeGalleryItems(candidate.galleryItems),
    gallerySystemItemNames: sanitizeGallerySystemItemNames(candidate.gallerySystemItemNames),
    dividerPercent: clampDividerPercent(candidate.dividerPercent),
    ...(petWindowPosition ? { petWindowPosition } : {}),
  };
}

export function projectActiveSuiteFields(activeSuite: PetSuite) {
  const activeSchedulerConfig = activeSuite.schedulerConfig ?? {
    freeActivityDelayMs: activeSuite.restConfig?.idleRestDelayMs ?? DEFAULT_PET_REST_CONFIG.idleRestDelayMs,
    freeActivityDelayJitterMs: activeSuite.restConfig?.idleRestDelayJitterMs ?? DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
  };
  return {
    schedulerConfig: { ...activeSchedulerConfig },
    restConfig: {
      ...(activeSuite.restConfig ?? DEFAULT_PET_REST_CONFIG),
      idleRestDelayMs: activeSchedulerConfig.freeActivityDelayMs,
      idleRestDelayJitterMs: activeSchedulerConfig.freeActivityDelayJitterMs,
    },
    appearanceSources: { ...activeSuite.appearanceSources },
    appearanceRefs: cloneSuiteAssetRefs(activeSuite.appearanceRefs),
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(activeSuite.actionEditorActionGroupSettings),
    actionGroups: cloneActionEditorSuiteActionGroups(activeSuite.actionGroups),
    actionTemplatePlaybackVersion: activeSuite.actionTemplatePlaybackVersion,
    ...(activeSuite.actionGroupsV2 ? { actionGroupsV2: clonePetSuiteActionGroupsV2(activeSuite.actionGroupsV2) } : {}),
    ...(activeSuite.actionTemplates ? { actionTemplates: clonePetActionTemplates(activeSuite.actionTemplates) } : {}),
    ...(activeSuite.actionRoutes ? { actionRoutes: clonePetActionRoutesV1(activeSuite.actionRoutes) } : {}),
    createdActionGroups: activeSuite.createdActionGroups.map((group) => ({ ...group })),
    actionGroupMaterialPools: cloneActionGroupMaterialPools(activeSuite.actionGroupMaterialPools ?? []),
    removedActionEditorActionGroupIds: [...(activeSuite.removedActionEditorActionGroupIds ?? [])],
    triggerBindings: clonePetTriggerBindings(activeSuite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
    galleryItems: cloneGalleryItems(activeSuite.galleryItems),
    ...(activeSuite.avatar ? { avatar: clonePetSuiteAvatar(activeSuite.avatar) } : {}),
    ...(activeSuite.aiPersona ? { aiPersona: clonePetAiPersona(activeSuite.aiPersona) } : {}),
  };
}

export function projectPreferencesFromSuiteLibrary(
  suiteLibrary: PetSuiteLibrary,
  localAppState: PetLocalAppState,
): Omit<PetPreferences, 'touchBounceStrengthPercent' | 'touchBounceDurationMs'> {
  const activeSuite = suiteLibrary.suites.find((suite) => suite.id === suiteLibrary.activeSuiteId)
    ?? suiteLibrary.suites[0];
  const activeSuiteGalleryItems = cloneGalleryItems(activeSuite.galleryItems);
  const projectedLocalAppState = {
    ...localAppState,
    galleryItems: cloneGalleryItems(activeSuiteGalleryItems),
  };

  return {
    petScale: projectedLocalAppState.petScale,
    ...projectActiveSuiteFields(activeSuite),
    gallerySystemItemNames: { ...projectedLocalAppState.gallerySystemItemNames },
    dividerPercent: projectedLocalAppState.dividerPercent,
    performancePowerMode: DEFAULT_PERFORMANCE_POWER_MODE,
    rendererPreference: DEFAULT_PET_RENDERER_PREFERENCE,
    themePreference: DEFAULT_PET_THEME_PREFERENCE,
    replyBubbleDurationSeconds: DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS,
    freeActivityIntervalSeconds: DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS,
    globalShortcuts: createDefaultGlobalShortcuts(),
    suiteLibrary,
    suiteRecoverySlots: {},
    suiteRecoveryCorruptSuiteIds: [],
    localAppState: projectedLocalAppState,
  };
}

export function synchronizeLocalAppStateInput(
  preferences: PetPreferencesInput,
  fallbackLocalAppState?: PetLocalAppState,
): PetLocalAppState | undefined {
  const localAppState = preferences.localAppState ?? fallbackLocalAppState;

  if (!localAppState) {
    return undefined;
  }

  return {
    ...localAppState,
    petScale: preferences.petScale,
    galleryItems: localAppState.galleryItems,
    gallerySystemItemNames: preferences.gallerySystemItemNames ?? {},
    dividerPercent: preferences.dividerPercent,
  };
}
