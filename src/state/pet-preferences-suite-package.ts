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
  const packageName = activeSuite.name.trim() || 'Z-Pet Suite';

  return {
    format: 'zpet',
    version: 1,
    metadata: {
      id: createPackageMetadataId(packageName),
      name: packageName,
      author: '',
      version: '',
      description: '',
    },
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

function createPackageMetadataId(name: string): string {
  const normalizedName = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._~-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 80);

  return normalizedName || 'zpet-suite';
}
