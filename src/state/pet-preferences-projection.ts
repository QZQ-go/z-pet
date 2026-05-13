import {
  clonePetAiPersona,
  createDefaultPetAiPersona,
} from '../ai/pet-ai-persona';
import {
  clampDividerPercent,
  clampPetScale,
  sanitizeGalleryItems,
  sanitizeGallerySystemItemNames,
  sanitizePetWindowPosition,
} from './pet-preferences-sanitizers';
import {
  cloneActionEditorActionGroupSettings,
  cloneActionEditorSuiteActionGroups,
  cloneGalleryItems,
  cloneSuiteAssetRefs,
} from './pet-preferences-suite-library';
import {
  clonePetTriggerBindings,
  DEFAULT_PET_TRIGGER_BINDINGS,
} from './pet-trigger-bindings';
import type {
  PetLocalAppState,
  PetPreferences,
  PetPreferencesInput,
  PetSuiteLibrary,
} from './pet-preferences-types';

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

export function projectPreferencesFromSuiteLibrary(
  suiteLibrary: PetSuiteLibrary,
  localAppState: PetLocalAppState,
): PetPreferences {
  const activeSuite = suiteLibrary.suites.find((suite) => suite.id === suiteLibrary.activeSuiteId)
    ?? suiteLibrary.suites[0];
  const activeSuiteGalleryItems = cloneGalleryItems(activeSuite.galleryItems);
  const projectedLocalAppState = {
    ...localAppState,
    galleryItems: cloneGalleryItems(activeSuiteGalleryItems),
  };

  return {
    petScale: projectedLocalAppState.petScale,
    restConfig: { ...activeSuite.restConfig },
    appearanceSources: { ...activeSuite.appearanceSources },
    appearanceRefs: cloneSuiteAssetRefs(activeSuite.appearanceRefs),
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(activeSuite.actionEditorActionGroupSettings),
    actionGroups: cloneActionEditorSuiteActionGroups(activeSuite.actionGroups),
    createdActionGroups: activeSuite.createdActionGroups.map((group) => ({ ...group })),
    removedActionEditorActionGroupIds: [...(activeSuite.removedActionEditorActionGroupIds ?? [])],
    triggerBindings: clonePetTriggerBindings(activeSuite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
    galleryItems: cloneGalleryItems(activeSuiteGalleryItems),
    aiPersona: clonePetAiPersona(activeSuite.aiPersona ?? createDefaultPetAiPersona()),
    gallerySystemItemNames: { ...projectedLocalAppState.gallerySystemItemNames },
    dividerPercent: projectedLocalAppState.dividerPercent,
    suiteLibrary,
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
