import { changesBuiltinPet } from './pet-preferences-builtin';
import { stripSuiteOwnedOptionalProjections } from './pet-suite-owned-projections';
import {
  PREFERENCES_KEY,
} from './pet-preferences-types';
export type {
  PetTriggerBindings,
  PetTriggerSemantic,
  PetTriggerSourceKey,
  PetTriggerToken,
} from './pet-trigger-bindings';
export {
  DEFAULT_PET_TRIGGER_BINDINGS,
  PET_TRIGGER_SEMANTICS,
  PET_TRIGGER_SEMANTICS_BY_TOKEN,
  PET_TRIGGER_TOKENS,
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
  sanitizePetTriggerBindings,
} from './pet-trigger-bindings';
import {
  createDefaultPetPreferences,
} from './pet-preferences-defaults';
import {
  sanitizePetPreferences,
} from './pet-preferences-migration';
import {
  createPetPreferencesSaveCandidate,
  createStoredPetPreferencesValue,
  notifyPreferenceStorageDiagnostic,
  parseStoredPetPreferencesCandidate,
  summarizePreferenceStorageError,
} from './pet-preferences-storage';
import type {
  PetPreferences,
  PetPreferencesInput,
  PetPreferencesLoadOptions,
} from './pet-preferences-types';

export {
  clampDividerPercent,
  clampFreeActivityIntervalSeconds,
  createDefaultGlobalShortcuts,
  sanitizeGlobalShortcuts,
  clampIdleRestDelayMs,
  clampPetScale,
  clampRestDurationMs,
  resolveActionEditorActionGroupSettingsValue,
  sanitizeActionEditorActionGroupSettings,
  sanitizeActionGroupMaterialPools,
  sanitizeActionEditorSuiteActionGroups,
  sanitizeAppearanceSources,
  sanitizeCreatedActionGroups,
  sanitizeGalleryItems,
  sanitizeGallerySystemItemNames,
  sanitizePetWindowPosition,
  sanitizePerformancePowerMode,
  sanitizeRendererPreference,
  sanitizeThemePreference,
  sanitizeRemovedActionEditorActionGroupIds,
  sanitizeRestConfig,
  sanitizeSchedulerConfig,
  sanitizeSuiteAssetRef,
  sanitizeSuiteAssetRefs,
} from './pet-preferences-sanitizers';
export {
  sanitizePetPreferences,
} from './pet-preferences-migration';
export { arePetRecommendationsDismissed } from './pet-preferences-suite-library';
export { resolvePetRuntimeSchedulerConfig } from './pet-preferences-projection';
export {
  arePetSuiteAvatarsEqual,
  clonePetSuiteAvatar,
  isPetSuiteAvatarCropSquare,
  sanitizePetSuiteAvatar,
  sanitizePetSuiteAvatarCrop,
} from './pet-suite-avatar';
export {
  arePetChatStageProfilesEqual,
  clonePetChatStageProfile,
  DEFAULT_PET_CHAT_STAGE_PROFILE,
  isDefaultPetChatStageProfile,
  sanitizePetChatStageProfile,
} from './pet-chat-stage-profile';
export type { PetChatStageProfile } from './pet-chat-stage-profile';
export {
  exportActivePetSuitePackage,
  exportPetSuitePackageById,
  importPetSuitePackage,
} from './pet-preferences-suite-package';
export {
  isBuiltinPetSuite,
  isBuiltinPetSuiteId,
  projectPetSuitePolicy,
} from './pet-suite-policy';
export {
  DEFAULT_DIVIDER_PERCENT,
  DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS,
  WINDOWS_DEFAULT_GLOBAL_SHORTCUTS,
  MAX_FREE_ACTIVITY_INTERVAL_SECONDS,
  MIN_FREE_ACTIVITY_INTERVAL_SECONDS,
  DEFAULT_GLOBAL_SHORTCUTS,
  DEFAULT_PERFORMANCE_POWER_MODE,
  DEFAULT_PET_RENDERER_PREFERENCE,
  DEFAULT_PET_SCALE,
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  DEFAULT_PET_THEME_PREFERENCE,
  MAX_DIVIDER_PERCENT,
  MAX_IDLE_REST_DELAY_MS,
  MAX_PET_SCALE,
  MAX_REST_DURATION_MS,
  MIN_DIVIDER_PERCENT,
  MIN_IDLE_REST_DELAY_MS,
  MIN_PET_SCALE,
  MIN_REST_DURATION_MS,
  PREFERENCES_KEY,
} from './pet-preferences-types';
export type {
  ImportPetSuitePackageOptions,
  PetGalleryItem,
  PetGlobalShortcuts,
  PetActionGroupMaterialPool,
  PetActionGroupMaterialRef,
  PetLocalAppState,
  PetPortableSuite,
  PetPreferences,
  PetPreferencesDiagnosticEvent,
  PetPreferencesInput,
  PetRendererPreference,
  PetThemePreference,
  PetPreferencesLoadOptions,
  PetSuite,
  PetSuiteAvatar,
  PetSuiteAvatarCrop,
  PetSuiteLibrary,
  PetSuitePackage,
  PetSuitePolicy,
  PetSuiteProvenance,
  PetWindowPosition,
  SuiteAppearanceRefs,
  SuiteAssetRef,
} from './pet-preferences-types';

export class PetPreferencesPersistenceError extends Error {
  constructor(readonly cause: unknown) {
    super('Preferences could not be persisted');
    this.name = 'PetPreferencesPersistenceError';
  }
}

export function loadPetPreferences(
  storage: Pick<Storage, 'getItem'>,
  options: PetPreferencesLoadOptions = {},
): PetPreferences {
  const rawValue = storage.getItem(PREFERENCES_KEY);

  if (!rawValue) {
    return createDefaultPetPreferences();
  }

  const parsedCandidate = parseStoredPetPreferencesCandidate(rawValue, options);

  if (!parsedCandidate) {
    return createDefaultPetPreferences();
  }

  return sanitizePetPreferences(parsedCandidate);
}

export function savePetPreferences(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  preferences: PetPreferencesInput,
  options: PetPreferencesLoadOptions = {},
): void {
  const currentPreferences = loadPetPreferences(storage, {
    installedAssetRegistry: preferences.installedAssetRegistry,
    onDiagnostic: options.onDiagnostic,
  });
  const baseline = preferences.suiteLibrary
    ? stripSuiteOwnedOptionalProjections(currentPreferences)
    : currentPreferences;
  if (changesBuiltinPet(currentPreferences, { ...baseline, ...preferences })) return;
  const sanitizedPreferences = sanitizePetPreferences(createPetPreferencesSaveCandidate(preferences, currentPreferences));

  try {
    const storedPreferences = createStoredPetPreferencesValue(sanitizedPreferences);
    storage.setItem(PREFERENCES_KEY, JSON.stringify(storedPreferences));
  } catch (error) {
    notifyPreferenceStorageDiagnostic(options, {
      category: 'preferences-storage-write',
      message: 'preferences could not be persisted',
      reason: summarizePreferenceStorageError(error),
      payload: {
        suiteCount: sanitizedPreferences.suiteLibrary.suites.length,
        galleryItemCount: sanitizedPreferences.galleryItems.length,
      },
    });
    throw new PetPreferencesPersistenceError(error);
  }
}
