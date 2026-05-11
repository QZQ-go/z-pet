import {
  createDefaultPetAiPersona,
} from '../ai/pet-ai-persona';
import {
  PREFERENCES_KEY,
} from './pet-preferences-types';
import {
  clampDividerPercent,
  clampPetScale,
  sanitizeGalleryItems,
  sanitizeGallerySystemItemNames,
} from './pet-preferences-sanitizers';
import {
  projectPreferencesFromSuiteLibrary,
  sanitizeLocalAppState,
} from './pet-preferences-projection';
import {
  createPetPreferencesSaveCandidate,
  parseStoredPetPreferencesCandidate,
} from './pet-preferences-storage';
import {
  attachLegacyGalleryItemsToSuites,
  cloneGalleryItems,
  createFallbackSuite,
  createNextImportedSuiteId,
  createPortableSuite,
  sanitizePetSuitePackage,
  sanitizeSuiteLibrary,
  type PetPreferencesCandidate,
} from './pet-preferences-suite-library';
import type {
  ImportPetSuitePackageOptions,
  PetPreferences,
  PetPreferencesInput,
  PetPreferencesLoadOptions,
  PetSuite,
  PetSuitePackage,
} from './pet-preferences-types';

export {
  clampDividerPercent,
  clampIdleRestDelayMs,
  clampPetScale,
  clampRestDurationMs,
  resolveActionEditorActionGroupSettingsValue,
  sanitizeActionEditorActionGroupSettings,
  sanitizeActionEditorSuiteActionGroups,
  sanitizeAppearanceSources,
  sanitizeCreatedActionGroups,
  sanitizeGalleryItems,
  sanitizeGallerySystemItemNames,
  sanitizePetWindowPosition,
  sanitizeRemovedActionEditorActionGroupIds,
  sanitizeRestConfig,
  sanitizeSuiteAssetRef,
  sanitizeSuiteAssetRefs,
} from './pet-preferences-sanitizers';
export {
  DEFAULT_DIVIDER_PERCENT,
  DEFAULT_PET_SCALE,
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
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
  PetLocalAppState,
  PetPortableSuite,
  PetPreferences,
  PetPreferencesInput,
  PetPreferencesLoadOptions,
  PetSuite,
  PetSuiteLibrary,
  PetSuitePackage,
  PetWindowPosition,
  SuiteAppearanceRefs,
  SuiteAssetRef,
} from './pet-preferences-types';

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

export function sanitizePetPreferences(preferences: PetPreferencesCandidate): PetPreferences {
  const fallbackSuite = createFallbackSuite(preferences);
  const localAppState = sanitizeLocalAppState(preferences.localAppState, {
    petScale: clampPetScale(preferences.petScale),
    galleryItems: sanitizeGalleryItems(preferences.galleryItems),
    gallerySystemItemNames: sanitizeGallerySystemItemNames(preferences.gallerySystemItemNames),
    dividerPercent: clampDividerPercent(preferences.dividerPercent),
  });
  const legacyGalleryItems = [
    ...sanitizeGalleryItems(preferences.galleryItems),
    ...localAppState.galleryItems,
  ];
  const suiteLibrary = attachLegacyGalleryItemsToSuites(
    sanitizeSuiteLibrary(preferences.suiteLibrary, fallbackSuite, preferences.installedAssetRegistry),
    legacyGalleryItems,
  );

  return projectPreferencesFromSuiteLibrary(suiteLibrary, localAppState);
}

export function savePetPreferences(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  preferences: PetPreferencesInput,
): void {
  const currentPreferences = loadPetPreferences(storage, {
    installedAssetRegistry: preferences.installedAssetRegistry,
  });
  const sanitizedPreferences = sanitizePetPreferences(createPetPreferencesSaveCandidate(preferences, currentPreferences));

  try {
    storage.setItem(PREFERENCES_KEY, JSON.stringify(sanitizedPreferences));
  } catch {
    // Persisting preferences is best-effort; runtime state should still update.
  }
}

export function exportActivePetSuitePackage(preferences: PetPreferences): PetSuitePackage {
  const activeSuite = preferences.suiteLibrary.suites.find((suite) => suite.id === preferences.suiteLibrary.activeSuiteId)
    ?? preferences.suiteLibrary.suites[0]
    ?? createFallbackSuite(preferences);

  return {
    format: 'z-pet-suite',
    version: 1,
    suite: createPortableSuite(activeSuite),
  };
}

export function importPetSuitePackage(
  preferences: PetPreferences,
  suitePackage: unknown,
  options: ImportPetSuitePackageOptions = {},
): PetPreferences | null {
  const portableSuite = sanitizePetSuitePackage(suitePackage, options.installedAssetRegistry);

  if (!portableSuite) {
    return null;
  }

  const importedSuite: PetSuite = {
    id: createNextImportedSuiteId(preferences.suiteLibrary.suites),
    ...portableSuite,
    aiPersona: options.trustImportedPersona
      ? portableSuite.aiPersona
      : createDefaultPetAiPersona(),
    galleryItems: cloneGalleryItems(portableSuite.galleryItems),
  };

  return sanitizePetPreferences({
    ...preferences,
    suiteLibrary: {
      activeSuiteId: preferences.suiteLibrary.activeSuiteId,
      suites: [
        ...preferences.suiteLibrary.suites,
        importedSuite,
      ],
    },
    localAppState: preferences.localAppState,
  });
}

function createDefaultPetPreferences(): PetPreferences {
  return sanitizePetPreferences({});
}
