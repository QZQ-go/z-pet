import {
  createDefaultPetAiPersona,
} from '../ai/pet-ai-persona';
import {
  sanitizePetPreferences,
} from './pet-preferences-migration';
import {
  cloneGalleryItems,
  createFallbackSuite,
  createNextImportedSuiteId,
  createPortableSuite,
  sanitizePetSuitePackage,
} from './pet-preferences-suite-library';
import type {
  ImportPetSuitePackageOptions,
  PetPreferences,
  PetSuite,
  PetSuitePackage,
} from './pet-preferences-types';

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
    provenance: { type: 'imported' },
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
