import {
  createDefaultPetActionEditorSuiteActionGroups,
  isRemovableBuiltInActionEditorActionGroupId,
  type PetActionGroupSetting,
  type PetActionEditorSuiteActionGroupInput,
} from './pet-action-editor-model';
import { clonePetAiPersona, createDefaultPetAiPersona, type PetAiPersona } from './pet-ai-persona';
import type { PetVisualSlot } from './pet-appearance';
import type { InstalledAssetRegistry } from './pet-asset-registry';
import {
  collectGalleryAssetUsage,
  resolveGalleryItemUsage,
} from './pet-gallery-usage';
import {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  loadPetPreferences,
  type PetGalleryItem,
  type PetPreferences,
  type PetSuite,
  type PetWindowPosition,
  type SuiteAssetRef,
  sanitizePetPreferences,
  savePetPreferences,
} from './pet-preferences';
import {
  DEFAULT_PET_REST_CONFIG,
  type PetRuntimeRestConfig,
} from './pet-runtime-contract';

export interface PetPreferencesService {
  getSnapshot(): PetPreferences;
  subscribe(listener: (snapshot: PetPreferences) => void): () => void;
  reloadFromStorage(): PetPreferences;
  replacePreferences(preferences: PetPreferences): PetPreferences;
  setActiveSuiteId(suiteId: string): PetPreferences;
  createSuite(name: string): PetPreferences;
  duplicateActiveSuite(name: string): PetPreferences;
  renameActiveSuite(name: string): PetPreferences;
  deleteSuite(suiteId: string): PetPreferences;
  setPetWindowPosition(position: PetWindowPosition): PetPreferences;
  setPetScale(petScale: number): PetPreferences;
  setRestConfig(restConfig: PetRuntimeRestConfig): PetPreferences;
  setAppearanceSource(slot: PetVisualSlot, source: string): PetPreferences;
  resetAppearanceSource(slot: PetVisualSlot): PetPreferences;
  setDividerPercent(dividerPercent: number): PetPreferences;
  setActionEditorActionGroupSetting(slot: PetVisualSlot, setting: PetActionGroupSetting): PetPreferences;
  resetActionEditorActionGroupSetting(slot: PetVisualSlot): PetPreferences;
  setCreatedActionGroupAsset(actionGroupId: string, selection: PetCreatedActionGroupAssetSelection): PetPreferences;
  deleteActionEditorActionGroup(actionGroupId: string): PetPreferences;
  deleteCreatedActionGroup(actionGroupId: string): PetPreferences;
  setGalleryItems(galleryItems: PetGalleryItem[]): PetPreferences;
  setGalleryItemUserImageName(itemId: string, userImageName: string): PetPreferences;
  deleteGalleryItem(itemId: string): PetPreferences;
  setGallerySystemItemName(itemId: string, name: string): PetPreferences;
  setActiveSuitePersona(aiPersona: PetAiPersona): PetPreferences;
  resetSurfaceEditablePreferences(): PetPreferences;
}

export interface PetCreatedActionGroupAssetSelection {
  assetRef?: SuiteAssetRef;
  imageSrc: string;
  galleryItem?: PetGalleryItem;
}

export function createPetPreferencesService({
  installedAssetRegistry,
  storage,
}: {
  installedAssetRegistry?: InstalledAssetRegistry;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
}): PetPreferencesService {
  const loadOptions = { installedAssetRegistry };
  let snapshot = loadPetPreferences(storage, loadOptions);
  const listeners = new Set<(snapshot: PetPreferences) => void>();

  function emit(): void {
    const currentSnapshot = clonePreferences(snapshot);
    listeners.forEach((listener) => {
      listener(currentSnapshot);
    });
  }

  function commit(updateSnapshot: (currentSnapshot: PetPreferences) => PetPreferences): PetPreferences {
    const currentSnapshot = loadPetPreferences(storage, loadOptions);
    snapshot = sanitizePetPreferences({
      ...updateSnapshot(currentSnapshot),
      installedAssetRegistry,
    });
    savePetPreferences(storage, {
      ...snapshot,
      installedAssetRegistry,
    });
    emit();
    return clonePreferences(snapshot);
  }

  function replace(nextSnapshot: PetPreferences): PetPreferences {
    snapshot = nextSnapshot;
    emit();
    return clonePreferences(snapshot);
  }

  return {
    getSnapshot(): PetPreferences {
      return clonePreferences(snapshot);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reloadFromStorage(): PetPreferences {
      return replace(loadPetPreferences(storage, loadOptions));
    },
    replacePreferences(preferences) {
      return commit(() => preferences);
    },
    setActiveSuiteId(suiteId) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        suiteLibrary: {
          ...currentSnapshot.suiteLibrary,
          activeSuiteId: suiteId,
        },
      }));
    },
    createSuite(name) {
      return commit((currentSnapshot) => {
        const suite = createBlankSuite(currentSnapshot, name);

        return {
          ...currentSnapshot,
          suiteLibrary: {
            activeSuiteId: suite.id,
            suites: [
              ...currentSnapshot.suiteLibrary.suites,
              suite,
            ],
          },
        };
      });
    },
    duplicateActiveSuite(name) {
      return commit((currentSnapshot) => {
        const activeSuite = getActiveSuite(currentSnapshot);
        const suite = cloneSuite(activeSuite, {
          id: createNextSuiteId(currentSnapshot),
          name: normalizeSuiteName(name),
        });

        return {
          ...currentSnapshot,
          suiteLibrary: {
            activeSuiteId: suite.id,
            suites: [
              ...currentSnapshot.suiteLibrary.suites,
              suite,
            ],
          },
        };
      });
    },
    renameActiveSuite(name) {
      return commit((currentSnapshot) => {
        const activeSuiteId = currentSnapshot.suiteLibrary.activeSuiteId;

        return {
          ...currentSnapshot,
          suiteLibrary: {
            ...currentSnapshot.suiteLibrary,
            suites: currentSnapshot.suiteLibrary.suites.map((suite) =>
              suite.id === activeSuiteId
                ? {
                    ...suite,
                    name: normalizeSuiteName(name),
                  }
                : suite,
            ),
          },
        };
      });
    },
    deleteSuite(suiteId) {
      return commit((currentSnapshot) => {
        if (!canDeleteSuite(currentSnapshot, suiteId)) {
          return currentSnapshot;
        }

        const suites = currentSnapshot.suiteLibrary.suites.filter((suite) => suite.id !== suiteId);

        if (suites.length === currentSnapshot.suiteLibrary.suites.length || suites.length === 0) {
          return currentSnapshot;
        }

        const activeSuiteId = currentSnapshot.suiteLibrary.activeSuiteId === suiteId
          ? suites[0].id
          : currentSnapshot.suiteLibrary.activeSuiteId;

        return {
          ...currentSnapshot,
          suiteLibrary: {
            activeSuiteId,
            suites,
          },
        };
      });
    },
    setPetWindowPosition(position) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        localAppState: {
          ...currentSnapshot.localAppState,
          petWindowPosition: { ...position },
        },
      }));
    },
    setPetScale(petScale) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        petScale,
        localAppState: {
          ...currentSnapshot.localAppState,
          petScale,
        },
      }));
    },
    setRestConfig(restConfig) {
      return commit((currentSnapshot) => updateActiveSuite(currentSnapshot, {
        restConfig: { ...restConfig },
      }));
    },
    setAppearanceSource(slot, source) {
      return commit((currentSnapshot) => {
        const { [slot]: _removed, ...appearanceRefs } = currentSnapshot.appearanceRefs;

        return updateActiveSuite(currentSnapshot, {
          appearanceSources: {
            ...currentSnapshot.appearanceSources,
            [slot]: source,
          },
          appearanceRefs,
        });
      });
    },
    resetAppearanceSource(slot) {
      return commit((currentSnapshot) => {
        const { [slot]: _removed, ...appearanceSources } = currentSnapshot.appearanceSources;
        return updateActiveSuite(currentSnapshot, { appearanceSources });
      });
    },
    setDividerPercent(dividerPercent) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        dividerPercent,
        localAppState: {
          ...currentSnapshot.localAppState,
          dividerPercent,
        },
      }));
    },
    setActionEditorActionGroupSetting(slot, setting) {
      return commit((currentSnapshot) => {
        const activeSuite = getActiveSuite(currentSnapshot);

        return updateActiveSuite(currentSnapshot, {
          actionEditorActionGroupSettings: {
            ...currentSnapshot.actionEditorActionGroupSettings,
            [slot]: setting,
          },
          actionGroups: (activeSuite.actionGroups ?? []).map((actionGroup) =>
            actionGroup.visualSlot === slot && actionGroup.source !== 'user'
              ? {
                  ...actionGroup,
                  durationMs: setting.durationMs,
                  selectedAppliedActionId: setting.selectedAppliedActionId,
                }
              : actionGroup,
          ),
        });
      });
    },
    resetActionEditorActionGroupSetting(slot) {
      return commit((currentSnapshot) => {
        const { [slot]: _removed, ...actionEditorActionGroupSettings } = currentSnapshot.actionEditorActionGroupSettings;
        const defaultActionGroups = createDefaultPetActionEditorSuiteActionGroups({
          actionGroupSettings: {},
        });
        const defaultActionGroup = defaultActionGroups.find(
          (actionGroup) => actionGroup.visualSlot === slot && actionGroup.source !== 'user',
        );

        return updateActiveSuite(currentSnapshot, {
          actionEditorActionGroupSettings,
          actionGroups: defaultActionGroup
            ? (getActiveSuite(currentSnapshot).actionGroups ?? []).map((actionGroup) =>
                actionGroup.visualSlot === slot && actionGroup.source !== 'user'
                  ? { ...defaultActionGroup }
                  : actionGroup,
              )
            : (getActiveSuite(currentSnapshot).actionGroups ?? []),
        });
      });
    },
    setCreatedActionGroupAsset(actionGroupId, selection) {
      return commit((currentSnapshot) => setCreatedActionGroupAssetInPreferences(
        currentSnapshot,
        actionGroupId,
        selection,
      ));
    },
    deleteActionEditorActionGroup(actionGroupId) {
      return commit((currentSnapshot) => deleteActionEditorActionGroupFromPreferences(currentSnapshot, actionGroupId));
    },
    deleteCreatedActionGroup(actionGroupId) {
      return commit((currentSnapshot) => deleteCreatedActionGroupFromPreferences(currentSnapshot, actionGroupId));
    },
    setGalleryItems(galleryItems) {
      return commit((currentSnapshot) => updateActiveSuiteGalleryItems(currentSnapshot, galleryItems));
    },
    setGalleryItemUserImageName(itemId, userImageName) {
      return commit((currentSnapshot) => {
        const activeSuite = getActiveSuite(currentSnapshot);

        return updateActiveSuiteGalleryItems(
          currentSnapshot,
          activeSuite.galleryItems.map((item) =>
            item.id === itemId
              ? {
                  ...item,
                  userImageName,
                }
              : item,
          ),
        );
      });
    },
    deleteGalleryItem(itemId) {
      return commit((currentSnapshot) => {
        const activeSuite = getActiveSuite(currentSnapshot);
        const item = activeSuite.galleryItems.find((galleryItem) => galleryItem.id === itemId);

        if (!item) {
          return currentSnapshot;
        }

        const usage = collectGalleryAssetUsage(currentSnapshot.suiteLibrary);

        if (resolveGalleryItemUsage(item, usage).locked) {
          return currentSnapshot;
        }

        return updateActiveSuiteGalleryItems(
          currentSnapshot,
          activeSuite.galleryItems.filter((galleryItem) => galleryItem.id !== itemId),
        );
      });
    },
    setGallerySystemItemName(itemId, name) {
      return commit((currentSnapshot) => {
        const nextGallerySystemItemNames = { ...currentSnapshot.gallerySystemItemNames };
        const normalizedName = name.trim();

        if (normalizedName.length === 0) {
          delete nextGallerySystemItemNames[itemId];
        } else {
          nextGallerySystemItemNames[itemId] = normalizedName;
        }

        return {
          ...currentSnapshot,
          gallerySystemItemNames: nextGallerySystemItemNames,
          localAppState: {
            ...currentSnapshot.localAppState,
            gallerySystemItemNames: nextGallerySystemItemNames,
          },
        };
      });
    },
    setActiveSuitePersona(aiPersona) {
      return commit((currentSnapshot) => updateActiveSuite(currentSnapshot, { aiPersona }));
    },
    resetSurfaceEditablePreferences() {
      return commit((currentSnapshot) => updateActiveSuite(currentSnapshot, {
        restConfig: { ...DEFAULT_PET_REST_CONFIG },
        appearanceSources: {},
        appearanceRefs: {},
      }));
    },
  };
}

function createBlankSuite(preferences: PetPreferences, name: string): PetSuite {
  return {
    id: createNextSuiteId(preferences),
    name: normalizeSuiteName(name),
    restConfig: { ...DEFAULT_PET_REST_CONFIG },
    appearanceSources: {},
    appearanceRefs: {},
    actionEditorActionGroupSettings: {},
    actionGroups: createDefaultPetActionEditorSuiteActionGroups({ actionGroupSettings: {} }),
    createdActionGroups: [],
    removedActionEditorActionGroupIds: [],
    galleryItems: [],
    aiPersona: preferences.aiPersona,
  };
}

function deleteCreatedActionGroupFromPreferences(
  preferences: PetPreferences,
  actionGroupId: string,
): PetPreferences {
  const activeSuite = getActiveSuite(preferences);
  const nextCreatedActionGroups = activeSuite.createdActionGroups.filter(
    (actionGroup) => actionGroup.id !== actionGroupId,
  );

  if (nextCreatedActionGroups.length === activeSuite.createdActionGroups.length) {
    return preferences;
  }

  return updateActiveSuite(preferences, {
    createdActionGroups: nextCreatedActionGroups,
    actionGroups: (activeSuite.actionGroups ?? []).filter(
      (actionGroup) => actionGroup.id !== actionGroupId,
    ),
  });
}

function setCreatedActionGroupAssetInPreferences(
  preferences: PetPreferences,
  actionGroupId: string,
  selection: PetCreatedActionGroupAssetSelection,
): PetPreferences {
  const activeSuite = getActiveSuite(preferences);
  const hasCreatedActionGroup = activeSuite.createdActionGroups.some(
    (actionGroup) => actionGroup.id === actionGroupId,
  );

  if (!hasCreatedActionGroup) {
    return preferences;
  }

  const nextCreatedActionGroups = activeSuite.createdActionGroups.map((actionGroup) =>
    actionGroup.id === actionGroupId
      ? applyCreatedActionGroupAssetSelection(actionGroup, selection)
      : actionGroup,
  );
  const nextActionGroups = (activeSuite.actionGroups ?? []).map((actionGroup) =>
    actionGroup.id === actionGroupId
      ? applyCreatedActionGroupAssetSelection(actionGroup, selection)
      : actionGroup,
  );
  const nextGalleryItems = selection.galleryItem
    ? appendMissingGalleryItem(activeSuite.galleryItems, selection.galleryItem)
    : activeSuite.galleryItems;

  return updateActiveSuiteGalleryItems(
    updateActiveSuite(preferences, {
      createdActionGroups: nextCreatedActionGroups,
      actionGroups: nextActionGroups,
    }),
    nextGalleryItems,
  );
}

function applyCreatedActionGroupAssetSelection<
  T extends { assetRef?: SuiteAssetRef; imageSrc?: string },
>(
  actionGroup: T,
  selection: PetCreatedActionGroupAssetSelection,
): T {
  const { assetRef: _previousAssetRef, ...actionGroupWithoutAssetRef } = actionGroup;

  return {
    ...actionGroupWithoutAssetRef,
    ...(selection.assetRef ? { assetRef: selection.assetRef } : {}),
    imageSrc: selection.imageSrc,
  } as T;
}

function appendMissingGalleryItem(
  galleryItems: PetGalleryItem[],
  galleryItem: PetGalleryItem,
): PetGalleryItem[] {
  if (
    galleryItems.some((item) =>
      item.id === galleryItem.id ||
      (item.assetId !== undefined && item.assetId === galleryItem.assetId),
    )
  ) {
    return galleryItems;
  }

  return [...galleryItems, galleryItem];
}

function deleteActionEditorActionGroupFromPreferences(
  preferences: PetPreferences,
  actionGroupId: string,
): PetPreferences {
  const afterCreatedDelete = deleteCreatedActionGroupFromPreferences(preferences, actionGroupId);

  if (afterCreatedDelete !== preferences) {
    return afterCreatedDelete;
  }

  if (!isRemovableBuiltInActionEditorActionGroupId(actionGroupId)) {
    return preferences;
  }

  const activeSuite = getActiveSuite(preferences);

  if ((activeSuite.removedActionEditorActionGroupIds ?? []).includes(actionGroupId)) {
    return preferences;
  }

  return updateActiveSuite(preferences, {
    removedActionEditorActionGroupIds: [
      ...(activeSuite.removedActionEditorActionGroupIds ?? []),
      actionGroupId,
    ],
    actionGroups: (activeSuite.actionGroups ?? []).filter(
      (actionGroup) => actionGroup.id !== actionGroupId,
    ),
  });
}

function createNextSuiteId(preferences: PetPreferences): string {
  const existingSuiteIds = new Set(preferences.suiteLibrary.suites.map((suite) => suite.id));
  let index = 1;

  while (existingSuiteIds.has(`suite-${index}`)) {
    index += 1;
  }

  return `suite-${index}`;
}

function normalizeSuiteName(name: string): string {
  const normalizedName = name.trim();
  return normalizedName.length > 0 ? normalizedName : DEFAULT_PET_SUITE_NAME;
}

function getActiveSuite(preferences: PetPreferences): PetSuite {
  return preferences.suiteLibrary.suites.find((suite) => suite.id === preferences.suiteLibrary.activeSuiteId)
    ?? preferences.suiteLibrary.suites[0];
}

function canDeleteSuite(preferences: PetPreferences, suiteId: string): boolean {
  return suiteId !== DEFAULT_PET_SUITE_ID && preferences.suiteLibrary.suites.length > 1;
}

function cloneSuite(suite: PetSuite, overrides: Pick<PetSuite, 'id' | 'name'>): PetSuite {
  return {
    id: overrides.id,
    name: overrides.name,
    restConfig: { ...suite.restConfig },
    appearanceSources: { ...suite.appearanceSources },
    appearanceRefs: { ...suite.appearanceRefs },
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(suite.actionEditorActionGroupSettings),
    actionGroups: cloneActionEditorSuiteActionGroups(suite.actionGroups),
    createdActionGroups: suite.createdActionGroups.map((group) => ({ ...group })),
    removedActionEditorActionGroupIds: [...(suite.removedActionEditorActionGroupIds ?? [])],
    galleryItems: suite.galleryItems.map((item) => ({ ...item })),
    aiPersona: clonePetAiPersona(suite.aiPersona ?? createDefaultPetAiPersona()),
  };
}

function updateActiveSuite(
  preferences: PetPreferences,
  suitePatch: Partial<Omit<PetSuite, 'id' | 'name'>>,
): PetPreferences {
  const activeSuiteId = preferences.suiteLibrary.activeSuiteId;
  const suiteLibrary = {
    ...preferences.suiteLibrary,
    suites: preferences.suiteLibrary.suites.map((suite) =>
      suite.id === activeSuiteId
        ? {
            ...suite,
            ...suitePatch,
          }
        : suite,
    ),
  };

  return {
    ...preferences,
    ...suitePatch,
    suiteLibrary,
  };
}

function updateActiveSuiteGalleryItems(
  preferences: PetPreferences,
  galleryItems: PetGalleryItem[],
): PetPreferences {
  const activeSuiteId = preferences.suiteLibrary.activeSuiteId;
  const nextPreferences = updateActiveSuite(preferences, {
    galleryItems: galleryItems.map((item) => ({ ...item, suiteId: activeSuiteId })),
  });
  const activeSuite = getActiveSuite(nextPreferences);
  const projectedGalleryItems = activeSuite.galleryItems.map((item) => ({ ...item, suiteId: activeSuite.id }));

  return {
    ...nextPreferences,
    galleryItems: projectedGalleryItems,
    localAppState: {
      ...nextPreferences.localAppState,
      galleryItems: projectedGalleryItems,
    },
  };
}

function clonePreferences(preferences: PetPreferences): PetPreferences {
  return {
    ...preferences,
    restConfig: { ...preferences.restConfig },
    appearanceSources: { ...preferences.appearanceSources },
    appearanceRefs: { ...preferences.appearanceRefs },
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(preferences.actionEditorActionGroupSettings),
    createdActionGroups: preferences.createdActionGroups.map((group) => ({ ...group })),
    removedActionEditorActionGroupIds: [...(preferences.removedActionEditorActionGroupIds ?? [])],
    galleryItems: preferences.galleryItems.map((item) => ({ ...item })),
    aiPersona: clonePetAiPersona(preferences.aiPersona ?? createDefaultPetAiPersona()),
    gallerySystemItemNames: { ...preferences.gallerySystemItemNames },
    suiteLibrary: {
      activeSuiteId: preferences.suiteLibrary.activeSuiteId,
      suites: preferences.suiteLibrary.suites.map((suite) => ({
        ...suite,
        restConfig: { ...suite.restConfig },
        appearanceSources: { ...suite.appearanceSources },
        appearanceRefs: { ...suite.appearanceRefs },
        actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(suite.actionEditorActionGroupSettings),
        actionGroups: cloneActionEditorSuiteActionGroups(suite.actionGroups),
        createdActionGroups: suite.createdActionGroups.map((group) => ({ ...group })),
        removedActionEditorActionGroupIds: [...(suite.removedActionEditorActionGroupIds ?? [])],
        galleryItems: suite.galleryItems.map((item) => ({ ...item })),
        aiPersona: clonePetAiPersona(suite.aiPersona ?? createDefaultPetAiPersona()),
      })),
    },
    localAppState: {
      ...preferences.localAppState,
      galleryItems: preferences.localAppState.galleryItems.map((item) => ({ ...item })),
      gallerySystemItemNames: { ...preferences.localAppState.gallerySystemItemNames },
      ...(preferences.localAppState.petWindowPosition
        ? { petWindowPosition: { ...preferences.localAppState.petWindowPosition } }
        : {}),
    },
  };
}

function cloneActionEditorActionGroupSettings(
  settings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  return Object.fromEntries(
    Object.entries(settings).map(([slot, setting]) => [slot, { ...setting }]),
  ) as Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
}

function cloneActionEditorSuiteActionGroups(
  actionGroups: PetActionEditorSuiteActionGroupInput[] | undefined,
): PetActionEditorSuiteActionGroupInput[] {
  return (actionGroups ?? []).map((group) => ({ ...group }));
}
