import type { PetVisualSlot } from './pet-appearance';
import {
  type PetGalleryItem,
  type PetPreferences,
  loadPetPreferences,
  savePetPreferences,
  sanitizePetPreferences,
} from './pet-preferences';
import {
  DEFAULT_PET_REST_CONFIG,
  type PetRuntimeRestConfig,
} from './pet-runtime-contract';
import type { PetActionGroupSetting } from './pet-terminal-model';

export interface PetPreferencesService {
  getSnapshot(): PetPreferences;
  subscribe(listener: (snapshot: PetPreferences) => void): () => void;
  reloadFromStorage(): PetPreferences;
  setPetScale(petScale: number): PetPreferences;
  setRestConfig(restConfig: PetRuntimeRestConfig): PetPreferences;
  setAppearanceSource(slot: PetVisualSlot, source: string): PetPreferences;
  resetAppearanceSource(slot: PetVisualSlot): PetPreferences;
  setDividerPercent(dividerPercent: number): PetPreferences;
  setTerminalActionGroupSetting(slot: PetVisualSlot, setting: PetActionGroupSetting): PetPreferences;
  resetTerminalActionGroupSetting(slot: PetVisualSlot): PetPreferences;
  setGalleryItems(galleryItems: PetGalleryItem[]): PetPreferences;
  setGalleryItemUserImageName(itemId: string, userImageName: string): PetPreferences;
  setGallerySystemItemName(itemId: string, name: string): PetPreferences;
  resetSurfaceEditablePreferences(): PetPreferences;
}

export function createPetPreferencesService({
  storage,
}: {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
}): PetPreferencesService {
  let snapshot = loadPetPreferences(storage);
  const listeners = new Set<(snapshot: PetPreferences) => void>();

  function emit(): void {
    const currentSnapshot = clonePreferences(snapshot);
    listeners.forEach((listener) => {
      listener(currentSnapshot);
    });
  }

  function commit(updateSnapshot: (currentSnapshot: PetPreferences) => PetPreferences): PetPreferences {
    const currentSnapshot = loadPetPreferences(storage);
    snapshot = sanitizePetPreferences(updateSnapshot(currentSnapshot));
    savePetPreferences(storage, snapshot);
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
      return replace(loadPetPreferences(storage));
    },
    setPetScale(petScale) {
      return commit((currentSnapshot) => ({ ...currentSnapshot, petScale }));
    },
    setRestConfig(restConfig) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        restConfig: { ...restConfig },
      }));
    },
    setAppearanceSource(slot, source) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        appearanceSources: {
          ...currentSnapshot.appearanceSources,
          [slot]: source,
        },
      }));
    },
    resetAppearanceSource(slot) {
      return commit((currentSnapshot) => {
        const { [slot]: _removed, ...appearanceSources } = currentSnapshot.appearanceSources;
        return {
          ...currentSnapshot,
          appearanceSources,
        };
      });
    },
    setDividerPercent(dividerPercent) {
      return commit((currentSnapshot) => ({ ...currentSnapshot, dividerPercent }));
    },
    setTerminalActionGroupSetting(slot, setting) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        terminalActionGroupSettings: {
          ...currentSnapshot.terminalActionGroupSettings,
          [slot]: setting,
        },
      }));
    },
    resetTerminalActionGroupSetting(slot) {
      return commit((currentSnapshot) => {
        const { [slot]: _removed, ...terminalActionGroupSettings } = currentSnapshot.terminalActionGroupSettings;
        return {
          ...currentSnapshot,
          terminalActionGroupSettings,
        };
      });
    },
    setGalleryItems(galleryItems) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        galleryItems: [...galleryItems],
      }));
    },
    setGalleryItemUserImageName(itemId, userImageName) {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        galleryItems: currentSnapshot.galleryItems.map((item) =>
          item.id === itemId
            ? {
                ...item,
                userImageName,
              }
          : item,
        ),
      }));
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
        };
      });
    },
    resetSurfaceEditablePreferences() {
      return commit((currentSnapshot) => ({
        ...currentSnapshot,
        restConfig: { ...DEFAULT_PET_REST_CONFIG },
        appearanceSources: {},
      }));
    },
  };
}

function clonePreferences(preferences: PetPreferences): PetPreferences {
  return {
    ...preferences,
    restConfig: { ...preferences.restConfig },
    appearanceSources: { ...preferences.appearanceSources },
    terminalActionGroupSettings: { ...preferences.terminalActionGroupSettings },
    galleryItems: preferences.galleryItems.map((item) => ({ ...item })),
    gallerySystemItemNames: { ...preferences.gallerySystemItemNames },
  };
}
