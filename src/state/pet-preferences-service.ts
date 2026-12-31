import { changesBuiltinPet } from './pet-preferences-builtin';
import { isBuiltinPetSuiteId } from './pet-suite-policy';
import {
  createDefaultPetActionEditorSuiteActionGroups,
  type PetActionGroupSetting,
} from '../suite/pet-action-editor-model';
import { type PetAiPersona } from '../ai/pet-ai-persona';
import type { PetChatStageProfile } from './pet-chat-stage-profile';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import {
  collectGalleryAssetUsage,
  resolveGalleryItemUsage,
} from './pet-gallery-usage';
import { planPetGalleryBatchDeletion, pruneBatchDeletedGalleryLegacyItems } from './pet-gallery-batch-deletion';
import {
  loadPetPreferences,
  PREFERENCES_KEY,
  type PetGalleryItem,
  type PetPreferences,
  type PetSuite,
  type PetSuiteAvatar,
  type PetPreferencesLoadOptions,
  type PetRendererPreference,
  type PetWindowPosition,
  sanitizePetPreferences,
  savePetPreferences,
} from './pet-preferences';
import {
  DEFAULT_PET_REST_CONFIG,
  DEFAULT_PET_SCHEDULER_CONFIG,
  type PetRuntimeRestConfig,
  type PetSchedulerConfig,
} from '../runtime/pet-runtime-contract';
import { createPetPreferencesSaveCandidate } from './pet-preferences-storage';
import { createNextImportedSuiteId } from './pet-preferences-suite-library';
import type { PetPerformancePowerMode } from '../runtime/pet-performance-profile';
import {
  canDeleteSuite,
  clonePreferences,
  cloneSuite,
  createBlankSuite,
  createNextSuiteId,
  deleteActionEditorActionGroupFromPreferences,
  deleteCreatedActionGroupFromPreferences,
  getActiveSuite,
  normalizeSuiteName,
  retainCanonicalLegacyMemory,
  setCreatedActionGroupAssetInPreferences,
  type PetCreatedActionGroupAssetSelection,
  updateActiveSuite,
  updateActiveSuiteGalleryItems,
} from './pet-preferences-service-state';

export type { PetCreatedActionGroupAssetSelection } from './pet-preferences-service-state';

export interface PetPreferencesService {
  getSnapshot(): PetPreferences;
  subscribe(listener: (snapshot: PetPreferences) => void): () => void;
  reloadFromStorage(): PetPreferences;
  replacePreferences(preferences: PetPreferences): PetPreferences;
  appendImportedSuite(suite: PetSuite): PetPreferences;
  setActiveSuiteId(suiteId: string): PetPreferences;
  createSuite(name: string): PetPreferences;
  duplicateActiveSuite(name: string): PetPreferences;
  renameActiveSuite(name: string): PetPreferences;
  deleteSuite(suiteId: string): PetPreferences;
  setPetWindowPosition(position: PetWindowPosition): PetPreferences;
  setConfiguredPetScale(petScale: number): PetPreferences;
  setPetScale(petScale: number): PetPreferences;
  setPerformancePowerMode(powerMode: PetPerformancePowerMode): PetPreferences;
  setRendererPreference(rendererPreference: PetRendererPreference): PetPreferences;
  setSchedulerConfig(schedulerConfig: PetSchedulerConfig): PetPreferences;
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
  appendSuiteGalleryItems(suiteId: string, galleryItems: PetGalleryItem[]): PetPreferences;
  prependSuiteGalleryItems(suiteId: string, galleryItems: PetGalleryItem[]): PetPreferences;
  deleteSuiteGalleryItems(suiteId: string, itemIds: readonly string[]): PetPreferences;
  setGalleryItemUserImageName(itemId: string, userImageName: string): PetPreferences;
  deleteGalleryItem(itemId: string): PetPreferences;
  setGallerySystemItemName(itemId: string, name: string): PetPreferences;
  setActiveSuitePersona(aiPersona: PetAiPersona): PetPreferences;
  setActiveSuiteAvatar(avatar: PetSuiteAvatar | undefined): PetPreferences;
  setActiveSuiteChatStage(chatStage: PetChatStageProfile | undefined): PetPreferences;
  resetSurfaceEditablePreferences(): PetPreferences;
}

export interface PetPreferencesStorageChange {
  oldValue: string | null;
  newValue: string | null;
  currentPreferences: PetPreferences;
}

function normalizeStoragePreferencesForLocalAppStateSync(
  rawValue: string | null,
): unknown {
  if (!rawValue || rawValue.trim().length === 0) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawValue) as Record<string, unknown>;
    const localAppState =
      typeof parsed.localAppState === 'object' && parsed.localAppState !== null
        ? { ...(parsed.localAppState as Record<string, unknown>) }
        : undefined;

    if (localAppState) {
      delete localAppState.petWindowPosition;
    }

    return {
      ...parsed,
      ...(localAppState ? { localAppState } : {}),
    };
  } catch {
    return rawValue;
  }
}

function normalizePreferencesForLocalAppStateSync(preferences: PetPreferences): unknown {
  const localAppState = { ...preferences.localAppState };
  delete localAppState.petWindowPosition;

  return {
    ...preferences,
    localAppState,
  };
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;

    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value);
}

export function isPetWindowPositionOnlyPreferencesStorageChange({
  oldValue,
  newValue,
  currentPreferences,
}: PetPreferencesStorageChange): boolean {
  if (!newValue) {
    return false;
  }

  const normalizedNewValue = stableStringify(
    normalizeStoragePreferencesForLocalAppStateSync(newValue),
  );

  if (
    stableStringify(normalizeStoragePreferencesForLocalAppStateSync(oldValue)) ===
    normalizedNewValue
  ) {
    return true;
  }

  return (
    normalizedNewValue ===
    stableStringify(normalizePreferencesForLocalAppStateSync(currentPreferences))
  );
}

export function createPetPreferencesService({
  installedAssetRegistry,
  onDiagnostic,
  storage,
}: {
  installedAssetRegistry?: InstalledAssetRegistry;
  onDiagnostic?: PetPreferencesLoadOptions['onDiagnostic'];
  storage: Pick<Storage, 'getItem' | 'setItem'>;
}): PetPreferencesService {
  const loadOptions = { installedAssetRegistry, onDiagnostic };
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
    const nextSnapshot = updateSnapshot(currentSnapshot);

    if (nextSnapshot === currentSnapshot) {
      return clonePreferences(snapshot);
    }

    const sanitizedSnapshot = sanitizePetPreferences({
      ...nextSnapshot,
      installedAssetRegistry,
    });
    savePetPreferences(storage, {
      ...sanitizedSnapshot,
      installedAssetRegistry,
    }, loadOptions);
    snapshot = sanitizedSnapshot;
    emit();
    return clonePreferences(snapshot);
  }

  function replace(nextSnapshot: PetPreferences): PetPreferences {
    snapshot = nextSnapshot;
    emit();
    return clonePreferences(snapshot);
  }

  function persistPetWindowPosition(position: PetWindowPosition): void {
    try {
      const rawValue = storage.getItem(PREFERENCES_KEY);
      const storedValue =
        rawValue && rawValue.trim().length > 0
          ? JSON.parse(rawValue) as Record<string, unknown>
          : snapshot as unknown as Record<string, unknown>;
      const localAppState =
        typeof storedValue.localAppState === 'object' &&
        storedValue.localAppState !== null
          ? storedValue.localAppState as Record<string, unknown>
          : {};

      storage.setItem(
        PREFERENCES_KEY,
        JSON.stringify({
          ...storedValue,
          localAppState: {
            ...localAppState,
            petWindowPosition: { ...position },
          },
        }),
      );
    } catch {
      savePetPreferences(storage, {
        ...snapshot,
        localAppState: {
          ...snapshot.localAppState,
          petWindowPosition: { ...position },
        },
        installedAssetRegistry,
      }, loadOptions);
    }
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
      return commit((current) =>
        changesBuiltinPet(current, preferences) ? current :
        preferences.suiteLibrary.activeSuiteId === current.suiteLibrary.activeSuiteId
          ? sanitizePetPreferences(createPetPreferencesSaveCandidate(preferences, current))
          : preferences,
      );
    },
    appendImportedSuite(suite) {
      if (isBuiltinPetSuiteId(suite.id)) return clonePreferences(snapshot);
      return commit((current) => {
        const id = current.suiteLibrary.suites.some((existing) => existing.id === suite.id)
          ? createNextImportedSuiteId(current.suiteLibrary.suites)
          : suite.id;
        return {
          ...current,
          suiteLibrary: {
            ...current.suiteLibrary,
            suites: [
              ...current.suiteLibrary.suites,
              {
                ...suite,
                provenance: suite.provenance?.type === 'imported' ? suite.provenance : { type: 'imported' },
                id,
                galleryItems: suite.galleryItems.map((item) => ({ ...item, suiteId: id })),
              },
            ],
          },
        };
      });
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
        if (isBuiltinPetSuiteId(currentSnapshot.suiteLibrary.activeSuiteId)) return currentSnapshot;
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
        if (isBuiltinPetSuiteId(currentSnapshot.suiteLibrary.activeSuiteId)) return currentSnapshot;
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
      persistPetWindowPosition(position);
      snapshot = {
        ...snapshot,
        localAppState: {
          ...snapshot.localAppState,
          petWindowPosition: { ...position },
        },
      };
      emit();
      return clonePreferences(snapshot);
    },
    setConfiguredPetScale(petScale) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        petScale,
        localAppState: {
          ...currentSnapshot.localAppState,
          petScale,
        },
      }));
    },
    setPetScale(petScale) {
      return this.setConfiguredPetScale(petScale);
    },
    setPerformancePowerMode(powerMode) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        performancePowerMode: powerMode,
      }));
    },
    setRendererPreference(rendererPreference) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        rendererPreference,
      }));
    },
    setSchedulerConfig(schedulerConfig) {
      return commit((currentSnapshot) => updateActiveSuite(currentSnapshot, {
        schedulerConfig: { ...schedulerConfig },
      }));
    },
    setRestConfig(restConfig) {
      return commit((currentSnapshot) => updateActiveSuite(currentSnapshot, {
        schedulerConfig: {
          freeActivityDelayMs: restConfig.idleRestDelayMs,
          freeActivityDelayJitterMs: restConfig.idleRestDelayJitterMs,
        },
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
    appendSuiteGalleryItems(suiteId, galleryItems) {
      return commit((currentSnapshot) => {
        if (isBuiltinPetSuiteId(suiteId)) return currentSnapshot;
        const targetSuite = currentSnapshot.suiteLibrary.suites.find((suite) => suite.id === suiteId);
        if (!targetSuite) {
          throw new Error('Target suite no longer exists');
        }

        const existingIds = new Set(targetSuite.galleryItems.map((item) => item.id));
        const additions = galleryItems.filter((item) => {
          if (existingIds.has(item.id)) return false;
          existingIds.add(item.id);
          return true;
        }).map((item) => ({ ...item, suiteId }));
        if (additions.length === 0) return currentSnapshot;

        const nextGalleryItems = [...targetSuite.galleryItems, ...additions];
        if (suiteId === currentSnapshot.suiteLibrary.activeSuiteId) {
          return updateActiveSuiteGalleryItems(currentSnapshot, nextGalleryItems);
        }

        return {
          ...currentSnapshot,
          suiteLibrary: {
            ...currentSnapshot.suiteLibrary,
            suites: currentSnapshot.suiteLibrary.suites.map((suite) =>
              suite.id === suiteId ? { ...suite, galleryItems: nextGalleryItems } : suite,
            ),
          },
        };
      });
    },
    prependSuiteGalleryItems(suiteId, galleryItems) {
      return commit((currentSnapshot) => {
        if (isBuiltinPetSuiteId(suiteId)) return currentSnapshot;
        const targetSuite = currentSnapshot.suiteLibrary.suites.find((suite) => suite.id === suiteId);
        if (!targetSuite) {
          throw new Error('Target suite no longer exists');
        }

        const existingIds = new Set(targetSuite.galleryItems.map((item) => item.id));
        const additions = galleryItems.filter((item) => {
          if (existingIds.has(item.id)) return false;
          existingIds.add(item.id);
          return true;
        }).map((item) => ({ ...item, suiteId }));
        if (additions.length === 0) return currentSnapshot;

        const nextGalleryItems = [...additions, ...targetSuite.galleryItems];
        if (suiteId === currentSnapshot.suiteLibrary.activeSuiteId) {
          return updateActiveSuiteGalleryItems(currentSnapshot, nextGalleryItems);
        }

        return {
          ...currentSnapshot,
          suiteLibrary: {
            ...currentSnapshot.suiteLibrary,
            suites: currentSnapshot.suiteLibrary.suites.map((suite) =>
              suite.id === suiteId ? { ...suite, galleryItems: nextGalleryItems } : suite,
            ),
          },
        };
      });
    },
    deleteSuiteGalleryItems(suiteId, itemIds) {
      return commit((currentSnapshot) => {
        if (isBuiltinPetSuiteId(suiteId)) return currentSnapshot;
        const plan = planPetGalleryBatchDeletion(
          currentSnapshot,
          suiteId,
          itemIds,
          { installedAssetRegistry },
        );
        if (!plan) {
          throw new Error('Target suite no longer exists');
        }

        if (plan.summary.removedCount === 0) {
          return currentSnapshot;
        }

        if (suiteId === currentSnapshot.suiteLibrary.activeSuiteId) {
          return pruneBatchDeletedGalleryLegacyItems(
            updateActiveSuiteGalleryItems(currentSnapshot, plan.nextGalleryItems),
            plan,
          );
        }

        return pruneBatchDeletedGalleryLegacyItems({
          ...currentSnapshot,
          suiteLibrary: {
            ...currentSnapshot.suiteLibrary,
            suites: currentSnapshot.suiteLibrary.suites.map((suite) =>
              suite.id === suiteId
                ? { ...suite, galleryItems: plan.nextGalleryItems }
                : suite,
            ),
          },
        }, plan);
      });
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
        if (isBuiltinPetSuiteId(currentSnapshot.suiteLibrary.activeSuiteId)) return currentSnapshot;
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
      return commit((currentSnapshot) => updateActiveSuite(currentSnapshot, {
        aiPersona: retainCanonicalLegacyMemory(aiPersona, currentSnapshot.suiteLibrary.suites.find(
          (suite) => suite.id === currentSnapshot.suiteLibrary.activeSuiteId,
        )?.aiPersona),
      }));
    },
    setActiveSuiteAvatar(avatar) {
      return commit((currentSnapshot) => updateActiveSuite(currentSnapshot, { avatar }));
    },
    setActiveSuiteChatStage(chatStage) {
      // Clearing the override restores the automatic chat-stage position.
      return commit((currentSnapshot) => updateActiveSuite(currentSnapshot, {
        ...(chatStage ? { chatStage } : { chatStage: undefined }),
      }));
    },
    resetSurfaceEditablePreferences() {
      return commit((currentSnapshot) => updateActiveSuite(currentSnapshot, {
        schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG },
        restConfig: { ...DEFAULT_PET_REST_CONFIG },
        appearanceSources: {},
        appearanceRefs: {},
      }));
    },
  };
}
