import {
  sanitizePetPreferences,
} from './pet-preferences-migration';
import { createPortablePetAiPersona } from '../ai/pet-ai-persona';
import {
  cloneGalleryItems,
  createFallbackSuite,
  createNextImportedSuiteId,
  createPortableSuite,
  sanitizePetSuitePackage,
} from './pet-preferences-suite-library';
import {
  projectPetSuiteActionGroupsV2,
} from '../suite/pet-action-group-v2';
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
    version: 2,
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

  const { aiPersona, knowledgeSkill, ...portableSuiteWithoutPersona } = portableSuite;
  const importedSuiteId = createNextImportedSuiteId(preferences.suiteLibrary.suites);
  const importedSuite: PetSuite = {
    id: importedSuiteId,
    ...portableSuiteWithoutPersona,
    provenance: { type: 'imported' },
    // Canonical V2 groups and routes survive the import unchanged; the
    // legacy-field projection is only a fallback for suites that never
    // carried canonical storage (never overwrites with a lossy re-projection).
    actionGroupsV2: portableSuite.actionGroupsV2 ??
      projectPetSuiteActionGroupsV2({
        provenance: { type: 'imported' },
        appearanceRefs: portableSuite.appearanceRefs,
        actionEditorActionGroupSettings: portableSuite.actionEditorActionGroupSettings,
        actionGroups: portableSuite.actionGroups,
        createdActionGroups: portableSuite.createdActionGroups,
        actionGroupMaterialPools: portableSuite.actionGroupMaterialPools,
        removedActionEditorActionGroupIds: portableSuite.removedActionEditorActionGroupIds,
        triggerBindings: portableSuite.triggerBindings,
      }),
    ...(options.trustImportedPersona && aiPersona
      ? { aiPersona: createPortablePetAiPersona(aiPersona) }
      : {}),
    ...(options.trustImportedKnowledgeSkill && knowledgeSkill
      ? { knowledgeSkill }
      : {}),
    galleryItems: cloneGalleryItems(portableSuite.galleryItems),
  };

  return sanitizePetPreferences({
    ...preferences,
    installedAssetRegistry: options.installedAssetRegistry,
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
