import {
  sanitizePetPreferences,
  sanitizeSuitePackageReplacementPreferences,
} from './pet-preferences-migration';
import { createPortablePetAiPersona } from '../ai/pet-ai-persona';
import { sanitizePackageMetadata } from '../suite/pet-suite-package-metadata';
import { createNextImportedSuiteId } from './pet-preferences-suite-library';
import { cloneGalleryItems } from '../suite/pet-suite-clone';
import { isBuiltinPetSuiteId } from '../suite/pet-suite-policy';
import { createBuiltinPetSuite } from '../suite/pet-system-suite-template';
import { createSuitePackageForExport, sanitizePetSuitePackage } from '../suite/pet-suite-portable';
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
    ?? createBuiltinPetSuite();
  return createSuitePackageForExport(activeSuite);
}

export function exportPetSuitePackageById(
  preferences: PetPreferences,
  suiteId: string,
): PetSuitePackage | null {
  const suite = preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);
  return suite ? createSuitePackageForExport(suite) : null;
}

/** Check the locally planned identity before staging any package assets. */
export function validatePetSuiteImportTarget(
  preferences: PetPreferences,
  { suiteId, replaceSuiteId }: ImportPetSuitePackageOptions,
): 'suite-protected' | 'suite-not-found' | 'invalid-arguments' | undefined {
  if (isBuiltinPetSuiteId(suiteId) || isBuiltinPetSuiteId(replaceSuiteId)) return 'suite-protected';
  const target = replaceSuiteId ?? suiteId;
  if (target === undefined) return;
  if (!target || target !== target.trim() || (suiteId !== undefined && suiteId !== target)) {
    return 'invalid-arguments';
  }
  const exists = preferences.suiteLibrary.suites.some((suite) => suite.id === target);
  if (replaceSuiteId) return exists ? undefined : 'suite-not-found';
  return exists ? 'invalid-arguments' : undefined;
}

export function importPetSuitePackage(
  preferences: PetPreferences,
  suitePackage: unknown,
  options: ImportPetSuitePackageOptions = {},
): PetPreferences | null {
  if (validatePetSuiteImportTarget(preferences, options)) return null;
  const portableSuite = sanitizePetSuitePackage(suitePackage, options.installedAssetRegistry);

  if (!portableSuite) {
    return null;
  }

  const { aiPersona, knowledgeSkill, ...portableSuiteWithoutPersona } = portableSuite;
  const importedSuiteId = options.replaceSuiteId ?? options.suiteId ?? createNextImportedSuiteId(preferences.suiteLibrary.suites);
  const importedSuite: PetSuite = {
    ...portableSuiteWithoutPersona,
    id: importedSuiteId,
    importedAt: new Date().toISOString(),
    ...(sanitizePackageMetadata((suitePackage as { metadata?: unknown }).metadata)
      ? { packageMetadata: sanitizePackageMetadata((suitePackage as { metadata?: unknown }).metadata)! }
      : {}),
    provenance: { type: 'imported' },
    ownsIdentity: true,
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

  const nextPreferences = {
    ...preferences,
    suiteLibrary: {
      activeSuiteId: preferences.suiteLibrary.activeSuiteId,
      suites: options.replaceSuiteId
        ? preferences.suiteLibrary.suites.map((suite) => suite.id === importedSuiteId ? importedSuite : suite)
        : [...preferences.suiteLibrary.suites, importedSuite],
    },
  };
  return options.replaceSuiteId
    ? sanitizeSuitePackageReplacementPreferences(nextPreferences, options.installedAssetRegistry)
    : sanitizePetPreferences({ ...nextPreferences, installedAssetRegistry: options.installedAssetRegistry });
}
