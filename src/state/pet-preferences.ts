import type {
  PetActionEditorAssetRef,
  PetActionEditorCreatedActionGroupInput,
  PetActionEditorSuiteActionGroupInput,
  PetActionGroupSetting,
} from '../pet-action-editor-model';
import { createDefaultPetActionEditorSuiteActionGroups } from '../pet-action-editor-model';
import {
  clonePetAiPersona,
  createDefaultPetAiPersona,
  sanitizePetAiPersona,
} from '../ai/pet-ai-persona';
import type { PetVisualSlot } from '../pet-appearance';
import type { InstalledAssetRegistry } from '../pet-asset-registry';
import {
  DEFAULT_PET_REST_CONFIG,
} from '../runtime/pet-runtime-contract';
import {
  resolveActionGroupAssetSources,
  resolveSuiteAppearanceSources,
} from '../pet-suite-asset-resolver';
import {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  PREFERENCES_KEY,
  SUPPORTED_PET_VISUAL_SLOTS,
} from './pet-preferences-types';
import {
  clampDividerPercent,
  clampPetScale,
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
  sanitizeSuiteAssetRefs,
} from './pet-preferences-sanitizers';
import type {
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
  SuiteAppearanceRefs,
  SuiteAssetRef,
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

interface PetPreferencesCandidate {
  petScale?: unknown;
  restConfig?: unknown;
  appearanceSources?: unknown;
  appearanceRefs?: unknown;
  actionEditorActionGroupSettings?: unknown;
  actionGroups?: unknown;
  createdActionGroups?: unknown;
  removedActionEditorActionGroupIds?: unknown;
  galleryItems?: unknown;
  aiPersona?: unknown;
  gallerySystemItemNames?: unknown;
  dividerPercent?: unknown;
  suiteLibrary?: unknown;
  localAppState?: unknown;
  installedAssetRegistry?: InstalledAssetRegistry;
}

const RETIRED_BUILT_IN_SUITE_IDS = new Set(['built-in-ganyu-suite']);
const RETIRED_BUILT_IN_SUITE_NAMES = new Set(['Q版甘雨']);

function cloneSuiteAssetRefs(refs: SuiteAppearanceRefs): SuiteAppearanceRefs {
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<SuiteAppearanceRefs>((clonedRefs, slot) => {
    const ref = refs[slot];

    if (ref) {
      clonedRefs[slot] = { ...ref };
    }

    return clonedRefs;
  }, {});
}

function cloneActionEditorAssetRef(ref: PetActionEditorAssetRef | undefined): PetActionEditorAssetRef | undefined {
  return ref ? { ...ref } : undefined;
}

function cloneActionEditorActionGroupSettings(
  settings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, PetActionGroupSetting>>>((clonedSettings, slot) => {
    const setting = settings[slot];

    if (setting) {
      clonedSettings[slot] = { ...setting };
    }

    return clonedSettings;
  }, {});
}

function cloneActionEditorSuiteActionGroups(
  actionGroups: PetActionEditorSuiteActionGroupInput[] | undefined,
): PetActionEditorSuiteActionGroupInput[] {
  return (actionGroups ?? []).map((group) => ({
    ...group,
    ...(group.assetRef ? { assetRef: cloneActionEditorAssetRef(group.assetRef) } : {}),
  }));
}

function cloneGalleryItems(galleryItems: PetGalleryItem[]): PetGalleryItem[] {
  return galleryItems.map((item) => ({ ...item }));
}

function normalizeSuiteGalleryItems(galleryItems: unknown, suiteId: string): PetGalleryItem[] {
  return sanitizeGalleryItems(galleryItems).map((item) => ({
    ...item,
    suiteId,
  }));
}

function createFallbackSuite(preferences: PetPreferencesCandidate): PetSuite {
  const appearanceSources = sanitizeAppearanceSources(preferences.appearanceSources);
  const appearanceRefs = sanitizeSuiteAssetRefs(preferences.appearanceRefs);
  const actionEditorActionGroupSettings = sanitizeActionEditorActionGroupSettings(resolveActionEditorActionGroupSettingsValue(preferences));
  const createdActionGroups = resolveActionGroupAssetSources(
    sanitizeCreatedActionGroups(preferences.createdActionGroups),
    preferences.installedAssetRegistry,
  );
  const removedActionEditorActionGroupIds = sanitizeRemovedActionEditorActionGroupIds(preferences.removedActionEditorActionGroupIds);
  const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
    actionGroupSettings: actionEditorActionGroupSettings,
    createdActionGroups,
    removedActionEditorActionGroupIds,
  });

  return {
    id: DEFAULT_PET_SUITE_ID,
    name: DEFAULT_PET_SUITE_NAME,
    restConfig: sanitizeRestConfig(preferences.restConfig),
    appearanceSources: resolveSuiteAppearanceSources({
      appearanceRefs,
      appearanceSources,
      installedAssetRegistry: preferences.installedAssetRegistry,
    }),
    appearanceRefs,
    actionEditorActionGroupSettings,
    actionGroups: resolveActionGroupAssetSources(
      sanitizeActionEditorSuiteActionGroups(preferences.actionGroups, fallbackActionGroups),
      preferences.installedAssetRegistry,
    ),
    createdActionGroups,
    removedActionEditorActionGroupIds,
    galleryItems: [],
    aiPersona: sanitizePetAiPersona(preferences.aiPersona),
  };
}

function hasRetiredBuiltInAssetReference(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.includes('pet-gallery-ganyu');
  }

  if (Array.isArray(value)) {
    return value.some((entry) => hasRetiredBuiltInAssetReference(entry));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.values(value).some((entry) => hasRetiredBuiltInAssetReference(entry));
  }

  return false;
}

function hasUserSuiteAssetReference(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  return Object.values(value).some((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      return false;
    }

    const candidate = entry as Partial<SuiteAssetRef>;
    return candidate.type === 'user' && typeof candidate.assetId === 'string';
  });
}

function isRetiredBuiltInSuiteCandidate(candidate: Partial<PetSuite>, id: string): boolean {
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';

  return RETIRED_BUILT_IN_SUITE_IDS.has(id)
    || (RETIRED_BUILT_IN_SUITE_NAMES.has(name) && !hasUserSuiteAssetReference(candidate.appearanceRefs))
    || hasRetiredBuiltInAssetReference(candidate.appearanceSources);
}

function sanitizeSuite(
  value: unknown,
  fallback: PetSuite,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetSuite | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as Partial<PetSuite>;
  const id = typeof candidate.id === 'string' && candidate.id.trim().length > 0
    ? candidate.id.trim()
    : '';

  if (id.length === 0) {
    return undefined;
  }

  if (isRetiredBuiltInSuiteCandidate(candidate, id)) {
    return undefined;
  }

  const appearanceSources = sanitizeAppearanceSources(candidate.appearanceSources);
  const appearanceRefs = sanitizeSuiteAssetRefs(candidate.appearanceRefs);
  const galleryItems = sanitizeGalleryItems(candidate.galleryItems);
  const actionEditorActionGroupSettings = sanitizeActionEditorActionGroupSettings(resolveActionEditorActionGroupSettingsValue(candidate));
  const createdActionGroups = resolveActionGroupAssetSources(
    sanitizeCreatedActionGroups(candidate.createdActionGroups),
    installedAssetRegistry,
  );
  const removedActionEditorActionGroupIds = sanitizeRemovedActionEditorActionGroupIds(candidate.removedActionEditorActionGroupIds);
  const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
    actionGroupSettings: actionEditorActionGroupSettings,
    createdActionGroups,
    removedActionEditorActionGroupIds,
  });

  return {
    id,
    name: typeof candidate.name === 'string' && candidate.name.trim().length > 0
      ? candidate.name.trim()
      : fallback.name,
    restConfig: sanitizeRestConfig(candidate.restConfig),
    appearanceSources: resolveSuiteAppearanceSources({
      appearanceRefs,
      appearanceSources,
      installedAssetRegistry,
    }),
    appearanceRefs,
    actionEditorActionGroupSettings,
    actionGroups: resolveActionGroupAssetSources(
      sanitizeActionEditorSuiteActionGroups(candidate.actionGroups, fallbackActionGroups),
      installedAssetRegistry,
    ),
    createdActionGroups,
    removedActionEditorActionGroupIds,
    galleryItems: galleryItems.length > 0
      ? galleryItems
      : cloneGalleryItems(fallback.galleryItems),
    aiPersona: sanitizePetAiPersona(candidate.aiPersona ?? fallback.aiPersona),
  };
}

function attachLegacyGalleryItemsToSuites(
  suiteLibrary: PetSuiteLibrary,
  legacyGalleryItems: PetGalleryItem[],
): PetSuiteLibrary {
  return {
    ...suiteLibrary,
    suites: suiteLibrary.suites.map((suite) => {
      const suiteGalleryItems = suite.galleryItems;
      const existingIds = new Set(suiteGalleryItems.map((item) => item.id));
      const migratedItems = legacyGalleryItems.reduce<PetGalleryItem[]>((items, item) => {
        if (existingIds.has(item.id)) {
          return items;
        }

        if (item.suiteId === suite.id || (!item.suiteId && suite.id === DEFAULT_PET_SUITE_ID)) {
          items.push({ ...item });
          existingIds.add(item.id);
        }

        return items;
      }, []);

      return {
        ...suite,
        galleryItems: [
          ...cloneGalleryItems(suiteGalleryItems),
          ...migratedItems,
        ],
      };
    }),
  };
}

function sanitizeSuiteLibrary(
  value: unknown,
  fallbackSuite: PetSuite,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetSuiteLibrary {
  if (typeof value !== 'object' || value === null) {
    return {
      activeSuiteId: fallbackSuite.id,
      suites: [fallbackSuite],
    };
  }

  const candidate = value as { activeSuiteId?: unknown; suites?: unknown };
  const seenSuiteIds = new Set<string>();
  const suites = Array.isArray(candidate.suites)
    ? candidate.suites.reduce<PetSuite[]>((sanitizedSuites, suiteCandidate) => {
        const suite = sanitizeSuite(suiteCandidate, fallbackSuite, installedAssetRegistry);

        if (suite && !seenSuiteIds.has(suite.id)) {
          sanitizedSuites.push(suite);
          seenSuiteIds.add(suite.id);
        }

        return sanitizedSuites;
      }, [])
    : [];
  const effectiveSuites = suites.length > 0 ? suites : [fallbackSuite];
  const requestedActiveSuiteId = typeof candidate.activeSuiteId === 'string'
    ? candidate.activeSuiteId.trim()
    : '';
  const activeSuiteId = effectiveSuites.some((suite) => suite.id === requestedActiveSuiteId)
    ? requestedActiveSuiteId
    : effectiveSuites[0].id;

  return {
    activeSuiteId,
    suites: effectiveSuites,
  };
}

function sanitizeLocalAppState(value: unknown, fallback: PetLocalAppState): PetLocalAppState {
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

export function loadPetPreferences(
  storage: Pick<Storage, 'getItem'>,
  options: PetPreferencesLoadOptions = {},
): PetPreferences {
  const rawValue = storage.getItem(PREFERENCES_KEY);

  if (!rawValue) {
    return createDefaultPetPreferences();
  }

  try {
    const parsed = JSON.parse(rawValue) as {
      petScale?: unknown;
      restConfig?: unknown;
      idleRestDelayMs?: unknown;
      restDurationMs?: unknown;
      appearanceSources?: unknown;
      appearanceRefs?: unknown;
      actionEditorActionGroupSettings?: unknown;
      actionGroups?: unknown;
      createdActionGroups?: unknown;
      removedActionEditorActionGroupIds?: unknown;
      galleryItems?: unknown;
      aiPersona?: unknown;
      gallerySystemItemNames?: unknown;
      dividerPercent?: unknown;
      suiteLibrary?: unknown;
      localAppState?: unknown;
    };

    return sanitizePetPreferences({
      petScale: parsed.petScale,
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
      galleryItems: parsed.galleryItems,
      aiPersona: parsed.aiPersona,
      gallerySystemItemNames: parsed.gallerySystemItemNames,
      dividerPercent: parsed.dividerPercent,
      suiteLibrary: parsed.suiteLibrary,
      localAppState: parsed.localAppState,
      installedAssetRegistry: options.installedAssetRegistry,
    });
  } catch {
    return createDefaultPetPreferences();
  }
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
  const activeSuite = suiteLibrary.suites.find((suite) => suite.id === suiteLibrary.activeSuiteId) ?? suiteLibrary.suites[0];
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
    galleryItems: cloneGalleryItems(activeSuiteGalleryItems),
    aiPersona: clonePetAiPersona(activeSuite.aiPersona ?? createDefaultPetAiPersona()),
    gallerySystemItemNames: { ...projectedLocalAppState.gallerySystemItemNames },
    dividerPercent: projectedLocalAppState.dividerPercent,
    suiteLibrary,
    localAppState: projectedLocalAppState,
  };
}

export function savePetPreferences(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  preferences: PetPreferencesInput,
): void {
  const currentPreferences = loadPetPreferences(storage, {
    installedAssetRegistry: preferences.installedAssetRegistry,
  });
  const createdActionGroups = preferences.createdActionGroups ?? currentPreferences.createdActionGroups;
  const removedActionEditorActionGroupIds = preferences.removedActionEditorActionGroupIds ?? currentPreferences.removedActionEditorActionGroupIds ?? [];
  const sanitizedPreferences = sanitizePetPreferences({
    ...preferences,
    createdActionGroups,
    removedActionEditorActionGroupIds,
    suiteLibrary: synchronizeSuiteLibraryInput(preferences, createdActionGroups, removedActionEditorActionGroupIds),
    localAppState: synchronizeLocalAppStateInput(preferences, currentPreferences.localAppState),
  });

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

function createPortableSuite(suite: PetSuite): PetPortableSuite {
  return {
    name: suite.name,
    restConfig: { ...suite.restConfig },
    appearanceSources: { ...suite.appearanceSources },
    appearanceRefs: cloneSuiteAssetRefs(suite.appearanceRefs),
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(suite.actionEditorActionGroupSettings),
    actionGroups: cloneActionEditorSuiteActionGroups(suite.actionGroups),
    createdActionGroups: suite.createdActionGroups.map((group) => ({
      ...group,
      ...(group.assetRef ? { assetRef: cloneActionEditorAssetRef(group.assetRef) } : {}),
    })),
    removedActionEditorActionGroupIds: [...(suite.removedActionEditorActionGroupIds ?? [])],
    galleryItems: cloneGalleryItems(suite.galleryItems),
    aiPersona: clonePetAiPersona(suite.aiPersona ?? createDefaultPetAiPersona()),
  };
}

function sanitizePetSuitePackage(
  value: unknown,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetPortableSuite | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as { format?: unknown; version?: unknown; suite?: unknown };

  if (candidate.format !== 'z-pet-suite' || candidate.version !== 1) {
    return null;
  }

  const fallbackSuite: PetSuite = {
    id: DEFAULT_PET_SUITE_ID,
    name: DEFAULT_PET_SUITE_NAME,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    appearanceRefs: {},
    actionEditorActionGroupSettings: {},
    actionGroups: createDefaultPetActionEditorSuiteActionGroups({ actionGroupSettings: {} }),
    createdActionGroups: [],
    removedActionEditorActionGroupIds: [],
    galleryItems: [],
    aiPersona: createDefaultPetAiPersona(),
  };
  const sanitizedSuite = sanitizeSuite(
    typeof candidate.suite === 'object' && candidate.suite !== null
      ? { id: DEFAULT_PET_SUITE_ID, ...candidate.suite }
      : candidate.suite,
    fallbackSuite,
    installedAssetRegistry,
  );

  return sanitizedSuite ? createPortableSuite(sanitizedSuite) : null;
}

function createNextImportedSuiteId(suites: PetSuite[]): string {
  const existingIds = new Set(suites.map((suite) => suite.id));

  for (let index = 1; ; index += 1) {
    const suiteId = `suite-${index}`;

    if (!existingIds.has(suiteId)) {
      return suiteId;
    }
  }
}

function synchronizeSuiteLibraryInput(
  preferences: PetPreferencesInput,
  createdActionGroups: PetActionEditorCreatedActionGroupInput[],
  removedActionEditorActionGroupIds: string[],
): PetSuiteLibrary | undefined {
  if (!preferences.suiteLibrary) {
    return undefined;
  }

  return {
    ...preferences.suiteLibrary,
    suites: preferences.suiteLibrary.suites.map((suite) =>
      suite.id === preferences.suiteLibrary?.activeSuiteId
        ? (() => {
            const actionEditorActionGroupSettings = preferences.actionEditorActionGroupSettings ?? {};
            const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
              actionGroupSettings: actionEditorActionGroupSettings,
              createdActionGroups,
              removedActionEditorActionGroupIds,
            });

            return {
            ...suite,
            restConfig: preferences.restConfig,
            appearanceSources: preferences.appearanceSources,
            appearanceRefs: preferences.appearanceRefs ?? suite.appearanceRefs,
            actionEditorActionGroupSettings,
            actionGroups: sanitizeActionEditorSuiteActionGroups(preferences.actionGroups, fallbackActionGroups),
            createdActionGroups,
            removedActionEditorActionGroupIds,
            galleryItems: normalizeSuiteGalleryItems(suite.galleryItems, suite.id),
            aiPersona: sanitizePetAiPersona(preferences.aiPersona ?? suite.aiPersona),
          };
        })()
        : suite,
    ),
  };
}

function synchronizeLocalAppStateInput(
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

function createDefaultPetPreferences(): PetPreferences {
  return sanitizePetPreferences({});
}
