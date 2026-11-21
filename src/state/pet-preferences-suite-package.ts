import {
  sanitizePetPreferences,
} from './pet-preferences-migration';
import { createPortablePetAiPersona } from '../ai/pet-ai-persona';
import { sanitizePackageMetadata } from '../suite/pet-suite-package-metadata';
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
  return createSuitePackageForExport(activeSuite);
}

export function exportPetSuitePackageById(
  preferences: PetPreferences,
  suiteId: string,
): PetSuitePackage | null {
  const suite = preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);
  return suite ? createSuitePackageForExport(suite) : null;
}

function createSuitePackageForExport(suite: PetSuite): PetSuitePackage {
  const packageName = suite.name.trim() || 'Z-Pet Suite';

  return {
    format: 'zpet',
    version: 3,
    metadata: sanitizePackageMetadata(suite.packageMetadata) ?? {
      id: createPackageMetadataId(packageName),
      name: packageName,
      author: '',
      version: '',
      description: '',
    },
    suite: createPortableSuite(suite),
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
  const replacementIndex = options.replaceSuiteId
    ? preferences.suiteLibrary.suites.findIndex((suite) => suite.id === options.replaceSuiteId)
    : -1;
  if (options.replaceSuiteId && replacementIndex < 0) return null;
  const importedSuiteId = options.replaceSuiteId ?? options.suiteId ?? createNextImportedSuiteId(preferences.suiteLibrary.suites);
  const importedSuite: PetSuite = {
    id: importedSuiteId,
    ...portableSuiteWithoutPersona,
    importedAt: new Date().toISOString(),
    ...(sanitizePackageMetadata((suitePackage as { metadata?: unknown }).metadata)
      ? { packageMetadata: sanitizePackageMetadata((suitePackage as { metadata?: unknown }).metadata)! }
      : {}),
    name: options.replaceSuiteId
      ? portableSuiteWithoutPersona.name
      : resolveImportedSuiteName(portableSuiteWithoutPersona.name, preferences.suiteLibrary.suites),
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
      suites: replacementIndex >= 0
        ? preferences.suiteLibrary.suites.map((suite, index) => index === replacementIndex ? importedSuite : suite)
        : [...preferences.suiteLibrary.suites, importedSuite],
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

const IMPORTED_SUITE_DUPLICATE_SUFFIX_PATTERN = /^(.+)\uff08(\d+)\uff09$/u;

/**
 * Windows 风格的同名套组去重：导入名与库中现有套组冲突时，以剥离
 * 尾部（n）后缀的名称为基底，取第一个空闲的（n）编号，保证连续
 * 重复导入的标题可区分（鲸鱼娘 → 鲸鱼娘（1）→ 鲸鱼娘（2））。
 */
function resolveImportedSuiteName(
  preferredName: string,
  existingSuites: PetSuite[],
): string {
  const existingNames = new Set(
    existingSuites.map((suite) => suite.name.trim()),
  );

  if (!existingNames.has(preferredName)) {
    return preferredName;
  }

  const baseName =
    IMPORTED_SUITE_DUPLICATE_SUFFIX_PATTERN.exec(preferredName)?.[1] ??
    preferredName;

  let duplicateIndex = 1;
  while (existingNames.has(`${baseName}\uff08${duplicateIndex}\uff09`)) {
    duplicateIndex += 1;
  }

  return `${baseName}\uff08${duplicateIndex}\uff09`;
}
