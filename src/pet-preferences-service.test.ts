import { describe, expect, it, vi } from 'vitest';
import {
  createPetPreferencesService,
  type PetPreferencesService,
} from './pet-preferences-service';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';

function createStorageStub(): Storage {
  const map = new Map<string, string>();

  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('createPetPreferencesService', () => {
  it('loads the sanitized snapshot once and exposes it to consumers', () => {
    const service = createPetPreferencesService({
      storage: createStorageStub(),
    });

    expect(service.getSnapshot()).toEqual({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			terminalActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});
	});

  it('notifies subscribers after targeted writes while preserving unrelated fields', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);

    service.setGalleryItems([
      {
        id: 'gallery-1',
        name: 'Quiet idle',
        originalImageName: 'quiet-idle.png',
        userImageName: '安静待机',
        src: 'data:image/png;base64,gallery-idle',
      },
    ]);
    service.setDividerPercent(35);
    service.setRestConfig({
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12_000,
      restDurationMs: 4_500,
    });

    expect(service.getSnapshot().galleryItems).toEqual([
      {
        id: 'gallery-1',
        name: 'Quiet idle',
        originalImageName: 'quiet-idle.png',
        userImageName: '安静待机',
        src: 'data:image/png;base64,gallery-idle',
      },
    ]);
    expect(service.getSnapshot().dividerPercent).toBe(35);
    expect(service.getSnapshot().restConfig).toEqual({
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12_000,
      restDurationMs: 4_500,
    });
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
  });

  it('reloads from storage after an external write and emits the fresh snapshot', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const listener = vi.fn();
    service.subscribe(listener);

    storage.setItem(
      'z-pet:preferences',
      JSON.stringify({
        petScale: 1.5,
        restConfig: {
          ...DEFAULT_PET_REST_CONFIG,
          idleRestDelayMs: 15_000,
          restDurationMs: 6_000,
        },
        appearanceSources: {
          idle: 'data:image/png;base64,external-idle',
        },
        dividerPercent: 25,
      }),
    );

    const reloaded = service.reloadFromStorage();

    expect(reloaded.petScale).toBe(1.5);
    expect(reloaded.appearanceSources.idle).toBe('data:image/png;base64,external-idle');
    expect(reloaded.dividerPercent).toBe(25);
    expect(listener).toHaveBeenCalledWith(reloaded);
  });

  it('preserves the in-memory snapshot when a targeted write cannot be persisted', () => {
    const storage = createWriteFailingStorageStub();
    const service = createPetPreferencesService({ storage });
    const listener = vi.fn();

    service.subscribe(listener);

    const updated = service.setDividerPercent(35);

    expect(updated.dividerPercent).toBe(35);
    expect(service.getSnapshot().dividerPercent).toBe(35);
    expect(storage.getItem('z-pet:preferences')).toBeNull();
    expect(listener).toHaveBeenCalledWith(updated);
  });

  it('supports targeted resetters without clearing unrelated persisted fields', () => {
    const service = createSeededService();

    service.resetAppearanceSource('idle');
    service.resetTerminalActionGroupSetting('working');

    expect(service.getSnapshot()).toMatchObject({
      petScale: 1.25,
      appearanceSources: {},
      terminalActionGroupSettings: {},
      galleryItems: [
        {
          id: 'gallery-1',
          name: 'Quiet idle',
          originalImageName: 'quiet-idle.png',
          userImageName: '安静待机',
          src: 'data:image/png;base64,gallery-idle',
        },
      ],
      dividerPercent: 35,
    });
  });

	it('updates one gallery item user name without rewriting immutable or unrelated fields', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });

    service.setGalleryItems([
      {
        id: 'gallery-1',
        name: 'Quiet idle',
        originalImageName: 'quiet-idle.png',
        userImageName: '安静待机',
        src: 'data:image/png;base64,gallery-idle',
      },
      {
        id: 'gallery-2',
        name: 'Happy pose',
        originalImageName: 'happy-pose.png',
        userImageName: '',
        src: 'data:image/png;base64,gallery-happy',
      },
    ]);

    const renameGalleryItem = (
      service as PetPreferencesService & {
        setGalleryItemUserImageName?: (itemId: string, userImageName: string) => ReturnType<PetPreferencesService['getSnapshot']>;
      }
    ).setGalleryItemUserImageName;

    expect(renameGalleryItem).toBeTypeOf('function');

    if (typeof renameGalleryItem !== 'function') {
      return;
    }

    renameGalleryItem('gallery-2', '快乐姿势');

    expect(service.getSnapshot().galleryItems).toEqual([
      {
        id: 'gallery-1',
        name: 'Quiet idle',
        originalImageName: 'quiet-idle.png',
        userImageName: '安静待机',
        src: 'data:image/png;base64,gallery-idle',
      },
      {
        id: 'gallery-2',
        name: 'Happy pose',
        originalImageName: 'happy-pose.png',
        userImageName: '快乐姿势',
        src: 'data:image/png;base64,gallery-happy',
      },
		]);
	});

	it('updates one system gallery item name and removes the override when saved as empty', () => {
		const storage = createStorageStub();
		const service = createPetPreferencesService({ storage });

		service.setGallerySystemItemName('idle', '默认待机');
		expect(service.getSnapshot().gallerySystemItemNames).toEqual({
			idle: '默认待机',
		});

		service.setGallerySystemItemName('idle', '   ');
		expect(service.getSnapshot().gallerySystemItemNames).toEqual({});
	});

  it('preserves terminal action-group settings when resetting only surface-editable preferences', () => {
    const service = createSeededService();

    service.resetSurfaceEditablePreferences();

    expect(service.getSnapshot()).toMatchObject({
      petScale: 1.25,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      terminalActionGroupSettings: {
        working: {
          durationMs: 6_500,
          selectedAppliedActionId: null,
        },
      },
      galleryItems: [
        {
          id: 'gallery-1',
          name: 'Quiet idle',
          originalImageName: 'quiet-idle.png',
          userImageName: '安静待机',
          src: 'data:image/png;base64,gallery-idle',
        },
      ],
      dividerPercent: 35,
    });
  });
});

function createSeededService(): PetPreferencesService {
  const storage = createStorageStub();
  const service = createPetPreferencesService({ storage });

  service.setPetScale(1.25);
  service.setRestConfig({
    ...DEFAULT_PET_REST_CONFIG,
    idleRestDelayMs: 12_000,
    restDurationMs: 4_500,
  });
  service.setAppearanceSource('idle', 'data:image/png;base64,custom-idle');
  service.setTerminalActionGroupSetting('working', {
    durationMs: 6_500,
    selectedAppliedActionId: null,
  });
  service.setGalleryItems([
    {
      id: 'gallery-1',
      name: 'Quiet idle',
      originalImageName: 'quiet-idle.png',
      userImageName: '安静待机',
      src: 'data:image/png;base64,gallery-idle',
    },
  ]);
  service.setDividerPercent(35);

  return service;
}

function createWriteFailingStorageStub(): Storage {
  const storage = createStorageStub();

  return {
    ...storage,
    setItem() {
      throw new Error('disk full');
    },
  };
}
