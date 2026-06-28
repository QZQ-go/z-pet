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
import {
  mergePetSuiteActionGroupsV2FromLegacy,
} from '../suite/pet-action-group-v2';
import type {
  PetPreferences,
  PetPreferencesDiagnosticEvent,
  PetPreferencesInput,
  PetPreferencesLoadOptions,
} from './pet-preferences-types';
import type { PetTriggerBindings } from './pet-trigger-bindings';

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
  actionGroupsV2?: unknown;
  actionGroupMaterialPools?: unknown;
  createdActionGroups?: unknown;
  removedActionEditorActionGroupIds?: unknown;
  triggerBindings?: unknown;
  galleryItems?: unknown;
  aiPersona?: unknown;
  gallerySystemItemNames?: unknown;
  dividerPercent?: unknown;
  performancePowerMode?: unknown;
  rendererPreference?: unknown;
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
      actionGroupsV2: parsed.actionGroupsV2,
      createdActionGroups: parsed.createdActionGroups,
      actionGroupMaterialPools: parsed.actionGroupMaterialPools,
      removedActionEditorActionGroupIds: parsed.removedActionEditorActionGroupIds,
      triggerBindings: parsed.triggerBindings,
      galleryItems: parsed.galleryItems,
      aiPersona: parsed.aiPersona,
      gallerySystemItemNames: parsed.gallerySystemItemNames,
      dividerPercent: parsed.dividerPercent,
      performancePowerMode: parsed.performancePowerMode,
      rendererPreference: parsed.rendererPreference,
      suiteLibrary: parsed.suiteLibrary,
      localAppState: parsed.localAppState,
      installedAssetRegistry: options.installedAssetRegistry,
    };
  } catch (error) {
    notifyPreferenceStorageDiagnostic(options, {
      category: 'preferences-storage-read',
      message: 'stored preferences could not be parsed',
      reason: summarizePreferenceStorageError(error),
      payload: {
        rawLength: rawValue.length,
      },
    });
    return null;
  }
}

export function summarizePreferenceStorageError(error: unknown): string {
  if (error instanceof Error) {
    return error.name || 'Error';
  }

  if (typeof error === 'string') {
    return error;
  }

  return 'unknown-error';
}

export function notifyPreferenceStorageDiagnostic(
  options: PetPreferencesLoadOptions | undefined,
  event: PetPreferencesDiagnosticEvent,
): void {
  try {
    options?.onDiagnostic?.(event);
  } catch {
    // Preference diagnostics must not interrupt state recovery.
  }
}

export function createPetPreferencesSaveCandidate(
  preferences: PetPreferencesInput,
  currentPreferences: PetPreferences,
): PetPreferencesCandidate {
  const createdActionGroups = preferences.createdActionGroups ?? currentPreferences.createdActionGroups;
  const actionGroupMaterialPools = preferences.actionGroupMaterialPools ?? currentPreferences.actionGroupMaterialPools;
  const removedActionEditorActionGroupIds = preferences.removedActionEditorActionGroupIds ?? currentPreferences.removedActionEditorActionGroupIds ?? [];
  const triggerBindings = preferences.triggerBindings ?? currentPreferences.triggerBindings;
  const actionEditorActionGroupSettings = preferences.actionEditorActionGroupSettings ?? currentPreferences.actionEditorActionGroupSettings;
  const appearanceRefs = preferences.appearanceRefs ?? currentPreferences.appearanceRefs;
  const activeSuite = currentPreferences.suiteLibrary.suites.find(
    (suite) => suite.id === currentPreferences.suiteLibrary.activeSuiteId,
  );
  const actionGroupsV2 = mergePetSuiteActionGroupsV2FromLegacy({
    existingActionGroupsV2: preferences.actionGroupsV2 ?? currentPreferences.actionGroupsV2,
    materializeLegacyMaterialIds: true,
    preserveExistingTriggers:
      (preferences.actionGroupsV2 ?? currentPreferences.actionGroupsV2) !== undefined &&
      !didTriggerBindingsChange(triggerBindings, currentPreferences.triggerBindings),
    provenance: activeSuite?.provenance,
    appearanceRefs,
    actionEditorActionGroupSettings,
    actionGroups: preferences.actionGroups,
    createdActionGroups,
    actionGroupMaterialPools,
    removedActionEditorActionGroupIds,
    triggerBindings,
  });
  const nextPreferences: PetPreferencesInput = {
    ...preferences,
    performancePowerMode: preferences.performancePowerMode ?? currentPreferences.performancePowerMode,
    rendererPreference: preferences.rendererPreference ?? currentPreferences.rendererPreference,
    ...(preferences.actionGroups ? { actionGroups: preferences.actionGroups } : {}),
    actionGroupsV2,
  };

  return {
    ...nextPreferences,
    createdActionGroups,
    ...(preferences.actionGroupMaterialPools ? { actionGroupMaterialPools } : {}),
    removedActionEditorActionGroupIds,
    triggerBindings,
    suiteLibrary: synchronizeSuiteLibraryInput(nextPreferences, createdActionGroups, removedActionEditorActionGroupIds),
    localAppState: synchronizeLocalAppStateInput(nextPreferences, currentPreferences.localAppState),
  };
}

function didTriggerBindingsChange(
  nextBindings: PetTriggerBindings,
  previousBindings: PetTriggerBindings,
): boolean {
  return Object.entries(nextBindings).some(([token, actionGroupId]) =>
    previousBindings[token as keyof PetTriggerBindings] !== actionGroupId,
  );
}
