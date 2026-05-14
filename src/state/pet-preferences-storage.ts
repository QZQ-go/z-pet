import {
  resolveActionEditorActionGroupSettingsValue,
} from './pet-preferences-sanitizers';
import {
  synchronizeLocalAppStateInput,
} from './pet-preferences-projection';
import {
  synchronizeSuiteLibraryInput,
  type PetPreferencesCandidate,
} from './pet-preferences-suite-library';
import type {
  PetPreferences,
  PetPreferencesInput,
  PetPreferencesLoadOptions,
} from './pet-preferences-types';

interface StoredPetPreferencesValue {
  petScale?: unknown;
  schedulerConfig?: unknown;
  restConfig?: unknown;
  idleRestDelayMs?: unknown;
  restDurationMs?: unknown;
  appearanceSources?: unknown;
  appearanceRefs?: unknown;
  actionEditorActionGroupSettings?: unknown;
  actionGroups?: unknown;
  createdActionGroups?: unknown;
  removedActionEditorActionGroupIds?: unknown;
  triggerBindings?: unknown;
  galleryItems?: unknown;
  aiPersona?: unknown;
  gallerySystemItemNames?: unknown;
  dividerPercent?: unknown;
  suiteLibrary?: unknown;
  localAppState?: unknown;
}

export function parseStoredPetPreferencesCandidate(
  rawValue: string,
  options: PetPreferencesLoadOptions = {},
): PetPreferencesCandidate | null {
  try {
    const parsed = JSON.parse(rawValue) as StoredPetPreferencesValue;

    return {
      petScale: parsed.petScale,
      schedulerConfig: parsed.schedulerConfig,
      restConfig: parsed.restConfig ?? {
        idleRestDelayMs: parsed.idleRestDelayMs,
        restDurationMs: parsed.restDurationMs,
      },
      appearanceSources: parsed.appearanceSources,
      appearanceRefs: parsed.appearanceRefs,
      actionEditorActionGroupSettings: resolveActionEditorActionGroupSettingsValue(parsed),
      actionGroups: parsed.actionGroups,
      createdActionGroups: parsed.createdActionGroups,
      removedActionEditorActionGroupIds: parsed.removedActionEditorActionGroupIds,
      triggerBindings: parsed.triggerBindings,
      galleryItems: parsed.galleryItems,
      aiPersona: parsed.aiPersona,
      gallerySystemItemNames: parsed.gallerySystemItemNames,
      dividerPercent: parsed.dividerPercent,
      suiteLibrary: parsed.suiteLibrary,
      localAppState: parsed.localAppState,
      installedAssetRegistry: options.installedAssetRegistry,
    };
  } catch {
    return null;
  }
}

export function createPetPreferencesSaveCandidate(
  preferences: PetPreferencesInput,
  currentPreferences: PetPreferences,
): PetPreferencesCandidate {
  const createdActionGroups = preferences.createdActionGroups ?? currentPreferences.createdActionGroups;
  const removedActionEditorActionGroupIds = preferences.removedActionEditorActionGroupIds ?? currentPreferences.removedActionEditorActionGroupIds ?? [];
  const triggerBindings = preferences.triggerBindings ?? currentPreferences.triggerBindings;

  return {
    ...preferences,
    createdActionGroups,
    removedActionEditorActionGroupIds,
    triggerBindings,
    suiteLibrary: synchronizeSuiteLibraryInput(preferences, createdActionGroups, removedActionEditorActionGroupIds),
    localAppState: synchronizeLocalAppStateInput(preferences, currentPreferences.localAppState),
  };
}
