import { describe, expect, it, vi } from 'vitest';

// Stable fixture identities keep these tests focused on suite content and UI.
// The production allocator and deletion isolation are covered in pet-suite-local-id.test.ts.
vi.mock('./pet-suite-local-id', () => ({
  createPetSuiteLocalId(existingIds: Iterable<string>) {
    const existing = new Set(existingIds);
    let index = 1;
    while (existing.has(`suite-${index}`)) index += 1;
    return `suite-${index}`;
  },
}));
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import {
  createPetPreferencesService,
  isPetWindowPositionOnlyPreferencesStorageChange,
  type PetPreferencesService,
} from './pet-preferences-service';
import {
  DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
  PREFERENCES_KEY,
} from './pet-preferences-types';
import { PetPreferencesPersistenceError, sanitizePetPreferences } from './pet-preferences';
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import {
  createDefaultSystemSuiteAppearanceRefs,
  createDefaultSystemSuiteGalleryItems,
} from './pet-system-suite-template';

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

    expect(service.getSnapshot()).toMatchObject({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			appearanceRefs: createDefaultSystemSuiteAppearanceRefs(),
			actionEditorActionGroupSettings: {},
			createdActionGroups: [{ id: 'xiaoz-sleep' }, { id: 'xiaoz-stretch' }, { id: 'xiaoz-butterfly' }, { id: 'xiaoz-hover' }],
			triggerBindings: { 'pet-hover': 'xiaoz-hover' },
			galleryItems: createDefaultSystemSuiteGalleryItems(),
			gallerySystemItemNames: {},
			dividerPercent: 50,
			performancePowerMode: 'default',
			rendererPreference: 'webview',
		});
	});

	it('persists the global performance power mode outside suite state', () => {
		const storage = createStorageStub();
		const service = createPetPreferencesService({ storage });

		const updated = service.setPerformancePowerMode('low-power');

		expect(updated.performancePowerMode).toBe('low-power');
		expect(createPetPreferencesService({ storage }).getSnapshot().performancePowerMode).toBe('low-power');
	});

	it('persists the canonical webview renderer preference outside suite state', () => {
		const storage = createStorageStub();
		const service = createPetPreferencesService({ storage });

		const updated = service.setRendererPreference('webview');
		const storedPreferences = JSON.parse(
			storage.getItem(PREFERENCES_KEY) ?? '{}',
		) as Record<string, unknown>;

		expect(updated.rendererPreference).toBe('webview');
		expect(createPetPreferencesService({ storage }).getSnapshot().rendererPreference).toBe('webview');
		expect(storedPreferences.rendererPreference).toBe('webview');
		expect(storedPreferences.suiteLibrary).not.toHaveProperty('rendererPreference');
	});

	it('keeps the app-scoped theme preference across active suite switches in storage', () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				themePreference: 'dark',
				suiteLibrary: {
					activeSuiteId: 'suite-a',
					suites: [
						{
							id: 'suite-a',
							name: 'Suite A',
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
						},
						{
							id: 'suite-b',
							name: 'Suite B',
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
						},
					],
				},
			}),
		);
		const service = createPetPreferencesService({ storage });

		const switched = service.setActiveSuiteId('suite-b');
		const stored = JSON.parse(
			storage.getItem(PREFERENCES_KEY) ?? '{}',
		) as Record<string, unknown>;

		expect(switched.themePreference).toBe('dark');
		expect(createPetPreferencesService({ storage }).getSnapshot().themePreference).toBe('dark');
		expect(stored.themePreference).toBe('dark');
		expect(stored.suiteLibrary).not.toHaveProperty('themePreference');
		expect(stored.localAppState).not.toHaveProperty('themePreference');
	});

  it('persists pet window position without changing suite authoring state', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const beforePosition = service.getSnapshot();

    service.setPetWindowPosition({ x: 120, y: 240 });

    const storedPreferences = JSON.parse(
      storage.getItem(PREFERENCES_KEY) ?? '{}',
    ) as Record<string, unknown>;
    const { localAppState: _beforeLocalAppState, ...beforeComparable } =
      beforePosition;
    const { localAppState: _afterLocalAppState, ...afterComparable } =
      storedPreferences;

    expect(storedPreferences.localAppState).toMatchObject({
      petWindowPosition: { x: 120, y: 240 },
    });
    expect(afterComparable).toEqual(beforeComparable);
  });

  it('detects storage changes that only update pet window position', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const currentPreferences = service.getSnapshot();
    const oldValue = storage.getItem(PREFERENCES_KEY);

    service.setPetWindowPosition({ x: 120, y: 240 });

    expect(
      isPetWindowPositionOnlyPreferencesStorageChange({
        oldValue,
        newValue: storage.getItem(PREFERENCES_KEY),
        currentPreferences,
      }),
    ).toBe(true);
  });

	it('creates and duplicates suites as user-owned working copies', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });

		const created = service.createSuite('Custom Pet');
		expect(created.suiteLibrary.suites[1]).toMatchObject({
			id: 'suite-1',
			name: 'Custom Pet',
			provenance: { type: 'user' },
		});

		const duplicated = service.duplicateActiveSuite('Custom Pet Copy');
		expect(duplicated.suiteLibrary.suites[2]).toMatchObject({
			id: 'suite-2',
			name: 'Custom Pet Copy',
			provenance: { type: 'user' },
		});
	});

	it('adds a fresh default working suite from the system template without activating it', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });
		service.createSuite('Custom Pet');
		service.setRestConfig({
			...DEFAULT_PET_REST_CONFIG,
			idleRestDelayMs: 12_000,
			restDurationMs: 4_500,
		});
		service.deleteSuite('default-suite');

		const added = service.addDefaultSuiteFromTemplate();

		expect(added.suiteLibrary.activeSuiteId).toBe('suite-1');
		expect(added.suiteLibrary.suites.map((suite) => suite.id)).toEqual([
			'suite-1',
			'suite-2',
		]);
		expect(added.suiteLibrary.suites[1]).toMatchObject({
			id: 'suite-2',
			name: '猫娘小Z',
			provenance: {
				type: 'template-seeded',
				templateId: 'default-pet',
				templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
			},
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			appearanceRefs: createDefaultSystemSuiteAppearanceRefs(),
			createdActionGroups: [{ id: 'xiaoz-sleep' }, { id: 'xiaoz-stretch' }, { id: 'xiaoz-butterfly' }, { id: 'xiaoz-hover' }],
			triggerBindings: { 'pet-hover': 'xiaoz-hover' },
			removedActionEditorActionGroupIds: [],
			galleryItems: createDefaultSystemSuiteGalleryItems('suite-2'),
		});
		expect(added.restConfig).toEqual({
			...DEFAULT_PET_REST_CONFIG,
			idleRestDelayMs: 12_000,
			restDurationMs: DEFAULT_PET_REST_CONFIG.restDurationMs,
		});
	});

	it('adds numeric suffixes to default template suites when the default name already exists', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });

		const firstAdded = service.addDefaultSuiteFromTemplate();
		const secondAdded = service.addDefaultSuiteFromTemplate();

		expect(firstAdded.suiteLibrary.suites.map((suite) => suite.name)).toEqual([
			'猫娘小Z',
			'猫娘小Z(1)',
		]);
		expect(firstAdded.suiteLibrary.activeSuiteId).toBe('default-suite');
		expect(secondAdded.suiteLibrary.suites.map((suite) => suite.name)).toEqual([
			'猫娘小Z',
			'猫娘小Z(1)',
			'猫娘小Z(2)',
		]);
		expect(secondAdded.suiteLibrary.activeSuiteId).toBe('default-suite');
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
        suiteId: 'default-suite',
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
        suiteId: 'default-suite',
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

  it('saves configured pet scale to shared preferences and local app state', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const listener = vi.fn();
    service.subscribe(listener);

    const updated = service.setConfiguredPetScale(1.25);

    expect(updated.petScale).toBe(1.25);
    expect(updated.localAppState.petScale).toBe(1.25);
    expect(service.getSnapshot().petScale).toBe(1.25);
    expect(listener).toHaveBeenCalledWith(updated);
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

  it('rejects a failed write without publishing an unsaved snapshot', () => {
    const storage = createWriteFailingStorageStub();
    const onDiagnostic = vi.fn();
    const service = createPetPreferencesService({ storage, onDiagnostic });
    const listener = vi.fn();
    const beforeUpdate = service.getSnapshot();

    service.subscribe(listener);

    expect(() => service.setDividerPercent(35)).toThrow(PetPreferencesPersistenceError);

    expect(service.getSnapshot()).toEqual(beforeUpdate);
    expect(storage.getItem('z-pet:preferences')).toBeNull();
    expect(listener).not.toHaveBeenCalled();
    expect(onDiagnostic).toHaveBeenCalledWith({
      category: 'preferences-storage-write',
      message: 'preferences could not be persisted',
      reason: 'Error',
      payload: {
        suiteCount: 1,
        galleryItemCount: 15,
      },
    });
  });

  it('keeps the last saved state through repeated failures and publishes only the successful retry', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    service.renameActiveSuite('Saved name');
    service.setPetScale(0.8);
    const savedSnapshot = service.getSnapshot();
    const savedValue = storage.getItem(PREFERENCES_KEY);
    const listener = vi.fn();
    service.subscribe(listener);
    vi.spyOn(storage, 'setItem')
      .mockImplementationOnce(() => { throw new DOMException('Storage full', 'QuotaExceededError'); })
      .mockImplementationOnce(() => { throw new Error('Storage unavailable'); });

    expect(() => service.renameActiveSuite('Unsaved name')).toThrow(PetPreferencesPersistenceError);
    expect(service.getSnapshot()).toEqual(savedSnapshot);
    expect(listener).not.toHaveBeenCalled();
    expect(() => service.setPetScale(0.75)).toThrow(PetPreferencesPersistenceError);
    expect(service.getSnapshot()).toEqual(savedSnapshot);
    expect(storage.getItem(PREFERENCES_KEY)).toBe(savedValue);
    expect(listener).not.toHaveBeenCalled();

    const updated = service.renameActiveSuite('Retried name');

    expect(updated.suiteLibrary.suites[0].name).toBe('Retried name');
    expect(updated.petScale).toBe(0.8);
    expect(service.getSnapshot()).toEqual(updated);
    expect(createPetPreferencesService({ storage }).getSnapshot()).toEqual(updated);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(updated);
  });

  it('applies an unrelated edit after a failed write without publishing the failed edit', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    service.renameActiveSuite('Saved name');
    const listener = vi.fn();
    service.subscribe(listener);
    vi.spyOn(storage, 'setItem').mockImplementationOnce(() => { throw new Error('Storage full'); });

    expect(() => service.renameActiveSuite('Unsaved name')).toThrow(PetPreferencesPersistenceError);
    const updated = service.setPetScale(0.75);

    expect(updated.suiteLibrary.suites[0].name).toBe('Saved name');
    expect(updated.petScale).toBe(0.75);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(updated);
    expect(createPetPreferencesService({ storage }).getSnapshot()).toEqual(updated);
  });

  it('rejects a failed window position write without changing the snapshot or notifying subscribers', () => {
    const storage = createWriteFailingStorageStub();
    const service = createPetPreferencesService({ storage });
    const savedSnapshot = service.getSnapshot();
    const listener = vi.fn();
    service.subscribe(listener);

    expect(() => service.setPetWindowPosition({ x: 100, y: 200 })).toThrow(PetPreferencesPersistenceError);

    expect(service.getSnapshot()).toEqual(savedSnapshot);
    expect(listener).not.toHaveBeenCalled();
    expect(storage.getItem(PREFERENCES_KEY)).toBeNull();
  });

  it('supports targeted resetters without clearing unrelated persisted fields', () => {
    const service = createSeededService();

    service.resetAppearanceSource('idle');
    service.resetActionEditorActionGroupSetting('working');

    expect(service.getSnapshot()).toMatchObject({
      petScale: 1.25,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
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

	it('deletes a user-created action group from the active suite', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });
		const createdActionGroups = [
			{
				id: 'user-rest-1',
				stateGroupId: 'free-activity' as const,
				visualSlot: 'free-activity' as const,
				imageSrc: 'data:image/png;base64,user-rest-1',
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
			{
				id: 'user-rest-2',
				stateGroupId: 'free-activity' as const,
				visualSlot: 'free-activity' as const,
				durationMs: 5200,
				selectedAppliedActionId: 'expression-pop',
			},
		];
		const snapshot = service.getSnapshot();

		service.replacePreferences({
			...snapshot,
			createdActionGroups,
			suiteLibrary: {
				...snapshot.suiteLibrary,
				suites: snapshot.suiteLibrary.suites.map((suite) =>
					suite.id === snapshot.suiteLibrary.activeSuiteId
						? { ...suite, createdActionGroups }
						: suite,
				),
			},
		});

		const updated = service.deleteCreatedActionGroup('user-rest-1');

		expect(updated.createdActionGroups.map((group) => group.id)).toEqual(['user-rest-2']);
		expect(service.getSnapshot().createdActionGroups.map((group) => group.id)).toEqual(['user-rest-2']);
	});

	it('sets a created action group asset through the active suite and preserves gallery membership', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });
		const snapshot = service.getSnapshot();
		const createdActionGroups = [
			{
				id: 'user-rest-1',
				stateGroupId: 'free-activity' as const,
				visualSlot: 'free-activity' as const,
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
		];

		service.replacePreferences({
			...snapshot,
			createdActionGroups,
			suiteLibrary: {
				...snapshot.suiteLibrary,
				suites: snapshot.suiteLibrary.suites.map((suite) =>
					suite.id === snapshot.suiteLibrary.activeSuiteId
						? {
							...suite,
							createdActionGroups,
							actionGroups: [
								...(suite.actionGroups ?? []),
								{ ...createdActionGroups[0], source: 'user' as const },
							],
							galleryItems: [],
						}
						: suite,
				),
			},
		});

		const updated = service.setCreatedActionGroupAsset('user-rest-1', {
			assetRef: { type: 'user', assetId: 'user:upload/rest-phone' },
			imageSrc: 'asset://local/uploads/rest-phone.webp',
			galleryItem: {
				id: 'gallery-rest-phone',
				assetId: 'user:upload/rest-phone',
				name: 'Rest phone',
				originalImageName: 'rest-phone.webp',
				userImageName: '',
				src: 'asset://local/uploads/rest-phone.webp',
			},
		});

		expect(updated.createdActionGroups).toEqual([
			expect.objectContaining({
				id: 'user-rest-1',
				assetRef: { type: 'user', assetId: 'user:upload/rest-phone' },
				imageSrc: 'asset://local/uploads/rest-phone.webp',
			}),
		]);
		expect(updated.suiteLibrary.suites[0].actionGroups).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					id: 'user-rest-1',
					assetRef: { type: 'user', assetId: 'user:upload/rest-phone' },
					imageSrc: 'asset://local/uploads/rest-phone.webp',
				}),
			]),
		);
		expect(updated.galleryItems).toEqual([
			expect.objectContaining({
				id: 'gallery-rest-phone',
				assetId: 'user:upload/rest-phone',
				suiteId: 'default-suite',
			}),
		]);
	});

	it('clears a created action group asset ref when applying a legacy image-only selection', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });
		const snapshot = service.getSnapshot();
		const createdActionGroups = [
			{
				id: 'user-rest-1',
				stateGroupId: 'free-activity' as const,
				visualSlot: 'free-activity' as const,
				assetRef: { type: 'user' as const, assetId: 'user:upload/rest-phone' },
				imageSrc: 'asset://local/uploads/rest-phone.webp',
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
		];

		service.replacePreferences({
			...snapshot,
			createdActionGroups,
			suiteLibrary: {
				...snapshot.suiteLibrary,
				suites: snapshot.suiteLibrary.suites.map((suite) =>
					suite.id === snapshot.suiteLibrary.activeSuiteId
						? {
							...suite,
							createdActionGroups,
							actionGroups: [
								...(suite.actionGroups ?? []),
								{ ...createdActionGroups[0], source: 'user' as const },
							],
						}
						: suite,
				),
			},
		});

		const updated = service.setCreatedActionGroupAsset('user-rest-1', {
			imageSrc: 'data:image/png;base64,legacy-only',
		});

		expect(updated.createdActionGroups).toEqual([
			{
				id: 'user-rest-1',
				stateGroupId: 'free-activity',
				visualSlot: 'free-activity',
				imageSrc: 'data:image/png;base64,legacy-only',
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
		]);
		expect(updated.suiteLibrary.suites[0].actionGroups).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					id: 'user-rest-1',
					imageSrc: 'data:image/png;base64,legacy-only',
				}),
			]),
		);
		expect(updated.suiteLibrary.suites[0].actionGroups?.find(
			(group) => group.id === 'user-rest-1',
		)).not.toHaveProperty('assetRef');
	});

	it('marks built-in non-idle action groups removed from the active suite', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });

		service.deleteActionEditorActionGroup('rest-phone');
		service.deleteActionEditorActionGroup('feedback-shy');
		const updated = service.deleteActionEditorActionGroup('working');

		expect(updated.removedActionEditorActionGroupIds).toEqual([
			'rest-phone',
			'feedback-shy',
			'working',
		]);
		expect(service.getSnapshot().removedActionEditorActionGroupIds).toEqual([
			'rest-phone',
			'feedback-shy',
			'working',
		]);
		expect(service.getSnapshot().actionGroups?.map((group) => group.id)).not.toContain('working');
	});

	it('updates suite-owned action groups when built-in action card settings change', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });

		service.setActionEditorActionGroupSetting('feedback-shy', {
			durationMs: 7_500,
			selectedAppliedActionId: 'expression-angry-pop',
		});

		expect(service.getSnapshot().actionGroups?.find((group) => group.id === 'feedback-shy')).toMatchObject({
			durationMs: 7_500,
			selectedAppliedActionId: 'expression-angry-pop',
		});
	});

	it('keeps idle unchanged when action group deletion is requested', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });
		const before = service.getSnapshot();

		const updated = service.deleteActionEditorActionGroup('idle');

		expect(updated).toEqual(before);
		expect(service.getSnapshot()).toEqual(before);
	});

	it('keeps preferences unchanged when deleting a missing created action group', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });
		const before = service.getSnapshot();

		const updated = service.deleteCreatedActionGroup('missing-created-group');

		expect(updated).toEqual(before);
		expect(service.getSnapshot()).toEqual(before);
	});

  it('appends gallery items to the captured suite using its latest membership without switching suites', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const suiteId = service.getSnapshot().suiteLibrary.activeSuiteId;
    const otherWindow = createPetPreferencesService({ storage });
    const existingItem = {
      id: 'existing-upload', name: 'Existing image', originalImageName: 'existing.png',
      userImageName: 'Renamed during upload', src: 'data:image/png;base64,existing',
    };
    otherWindow.setGalleryItems([existingItem]);
    const activeSnapshot = otherWindow.createSuite('Other suite');
    const uploadedItem = {
      id: 'new-upload', name: 'New image', originalImageName: 'new.png',
      userImageName: '', src: 'data:image/png;base64,new',
    };

    const updated = service.appendSuiteGalleryItems(suiteId, [
      { ...existingItem, userImageName: 'Stale name' }, uploadedItem, uploadedItem,
    ]);

    expect(updated.suiteLibrary.activeSuiteId).toBe(activeSnapshot.suiteLibrary.activeSuiteId);
    expect(updated.galleryItems).toEqual(activeSnapshot.galleryItems);
    expect(updated.localAppState.galleryItems).toEqual(activeSnapshot.galleryItems);
    expect(updated.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.galleryItems).toEqual([
      { ...existingItem, suiteId }, { ...uploadedItem, suiteId },
    ]);
    expect(createPetPreferencesService({ storage }).getSnapshot()).toEqual(updated);
  });

  it('updates active suite projections when appending gallery items', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });
    service.createSuite('Upload target');
    const before = service.getSnapshot();
    const item = {
      id: 'new-upload', name: 'New image', originalImageName: 'new.png',
      userImageName: '', src: 'data:image/png;base64,new',
    };

    const updated = service.appendSuiteGalleryItems(before.suiteLibrary.activeSuiteId, [item]);

    expect(updated.galleryItems).toEqual([
      ...before.galleryItems.map((entry) => ({ ...entry, suiteId: before.suiteLibrary.activeSuiteId })),
      { ...item, suiteId: before.suiteLibrary.activeSuiteId },
    ]);
    expect(updated.localAppState.galleryItems).toEqual(updated.galleryItems);
    expect(updated.suiteLibrary.suites.find((suite) => suite.id === before.suiteLibrary.activeSuiteId)?.galleryItems)
      .toEqual(updated.galleryItems);
  });

	it('prepends uploaded gallery items while preserving their batch order', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });
		service.createSuite('Upload target');
		const suiteId = service.getSnapshot().suiteLibrary.activeSuiteId;
		service.appendSuiteGalleryItems(suiteId, [{
			id: 'existing-upload',
			name: 'Existing image',
			originalImageName: 'existing.png',
			userImageName: '',
			src: 'data:image/png;base64,existing',
		}]);
		const beforeDuplicate = service.getSnapshot();

		const updated = service.prependSuiteGalleryItems(suiteId, [
			{
				id: 'first-upload',
				name: 'First image',
				originalImageName: 'first.png',
				userImageName: '',
				src: 'data:image/png;base64,first',
			},
			{
				id: 'second-upload',
				name: 'Second image',
				originalImageName: 'second.png',
				userImageName: '',
				src: 'data:image/png;base64,second',
			},
		]);

		expect(updated.galleryItems.map((item) => item.id)).toEqual([
			'first-upload',
			'second-upload',
			'existing-upload',
		]);
		expect(updated.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.galleryItems
			.map((item) => item.id)).toEqual([
			'first-upload',
			'second-upload',
			'existing-upload',
		]);

		const unchanged = service.prependSuiteGalleryItems(suiteId, [
			{ ...updated.galleryItems[0], name: 'duplicate should be ignored' },
		]);
		expect(unchanged.galleryItems).toEqual(updated.galleryItems);
		expect(unchanged.galleryItems).not.toEqual(beforeDuplicate.galleryItems);
	});

  it('rejects gallery additions when the target suite was deleted during upload', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const targetSuiteId = service.createSuite('Temporary suite').suiteLibrary.activeSuiteId;
    const otherWindow = createPetPreferencesService({ storage });
    otherWindow.deleteSuite(targetSuiteId);
    const savedValue = storage.getItem(PREFERENCES_KEY);
    const beforeAppend = service.getSnapshot();
    const listener = vi.fn();
    service.subscribe(listener);

    expect(() => service.appendSuiteGalleryItems(targetSuiteId, [{
      id: 'new-upload', name: 'New image', originalImageName: 'new.png',
      userImageName: '', src: 'data:image/png;base64,new',
    }])).toThrow('Target suite no longer exists');

    expect(storage.getItem(PREFERENCES_KEY)).toBe(savedValue);
    expect(service.getSnapshot()).toEqual(beforeAppend);
    expect(listener).not.toHaveBeenCalled();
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
        suiteId: 'default-suite',
      },
      {
        id: 'gallery-2',
        name: 'Happy pose',
        originalImageName: 'happy-pose.png',
        userImageName: '快乐姿势',
        src: 'data:image/png;base64,gallery-happy',
        suiteId: 'default-suite',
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

  it('removes an unlocked gallery item from the active suite membership', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    service.createSuite('Imported Pet');
    service.setGalleryItems([
      {
        id: 'unused',
        name: 'unused',
        originalImageName: 'unused.webp',
        userImageName: '',
        src: '/unused.webp',
        assetId: 'user:imported/pkg-1/unused',
        suiteId: 'suite-1',
      },
    ]);

    const nextPreferences = service.deleteGalleryItem('unused');
    const activeSuite = nextPreferences.suiteLibrary.suites.find(
      (suite) => suite.id === nextPreferences.suiteLibrary.activeSuiteId,
    );

    expect(activeSuite?.galleryItems).toEqual([]);
    expect(nextPreferences.galleryItems).toEqual([]);
    expect(nextPreferences.localAppState.galleryItems).toEqual([]);
  });

  it('preserves locked gallery items referenced by active suite sources or refs', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    service.createSuite('Imported Pet');
    service.setGalleryItems([
      {
        id: 'idle-by-source',
        name: 'idle source',
        originalImageName: 'idle-source.webp',
        userImageName: '',
        src: '/idle-source.webp',
        assetId: 'user:imported/pkg-1/idle-source',
        suiteId: 'suite-1',
      },
      {
        id: 'working-by-ref',
        name: 'working ref',
        originalImageName: 'working-ref.webp',
        userImageName: '',
        src: '/working-ref.webp',
        assetId: 'user:imported/pkg-1/working-ref',
        suiteId: 'suite-1',
      },
    ]);
    service.setAppearanceSource('idle', '/idle-source.webp');
    service.replacePreferences({
      ...service.getSnapshot(),
      appearanceRefs: {
        ...service.getSnapshot().appearanceRefs,
        working: { type: 'user', assetId: 'user:imported/pkg-1/working-ref' },
      },
      suiteLibrary: {
        ...service.getSnapshot().suiteLibrary,
        suites: service.getSnapshot().suiteLibrary.suites.map((suite) =>
          suite.id === service.getSnapshot().suiteLibrary.activeSuiteId
            ? {
                ...suite,
                appearanceRefs: {
                  ...suite.appearanceRefs,
                  working: { type: 'user', assetId: 'user:imported/pkg-1/working-ref' },
                },
              }
            : suite,
        ),
      },
    });

    service.deleteGalleryItem('idle-by-source');
    const nextPreferences = service.deleteGalleryItem('working-by-ref');
    const activeSuite = nextPreferences.suiteLibrary.suites.find(
      (suite) => suite.id === nextPreferences.suiteLibrary.activeSuiteId,
    );

    expect(activeSuite?.galleryItems.map((item) => item.id)).toEqual([
      'idle-by-source',
      'working-by-ref',
    ]);
    expect(nextPreferences.galleryItems.map((item) => item.id)).toEqual([
      'idle-by-source',
      'working-by-ref',
    ]);
  });

  it('deletes a batch only from the explicit suite and keeps locked or system items', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    const suiteId = service.getSnapshot().suiteLibrary.activeSuiteId;
    const userItem = (id: string, assetId = `user:gallery/${id}`) => ({
      id,
      name: id,
      originalImageName: `${id}.webp`,
      userImageName: '',
      src: `/${id}.webp`,
      assetId,
      suiteId,
    });

    service.setGalleryItems([
      userItem('free'),
      userItem('locked'),
      userItem('system', 'system:bundled/test'),
    ]);
    service.setAppearanceSource('idle', '/locked.webp');

    const next = service.deleteSuiteGalleryItems(suiteId, [
      'free',
      'free',
      'locked',
      'system',
      'missing',
    ]);

    expect(next.galleryItems.map((item) => item.id)).toEqual(['locked', 'system']);
    expect(
      next.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.galleryItems.map((item) => item.id),
    ).toEqual(['locked', 'system']);
  });

  it('deletes a non-active suite batch without changing the active gallery projection', () => {
    const storage = createStorageStub();
    const service = createPetPreferencesService({ storage });
    service.createSuite('Second suite');
    const targetSuiteId = service.getSnapshot().suiteLibrary.activeSuiteId;
    const activeSuiteId = service.getSnapshot().suiteLibrary.suites.find(
      (suite) => suite.id !== targetSuiteId,
    )!.id;
    service.appendSuiteGalleryItems(targetSuiteId, [{
      id: 'target-only',
      name: 'target-only',
      originalImageName: 'target-only.webp',
      userImageName: '',
      src: '/target-only.webp',
      assetId: 'user:gallery/target-only',
      suiteId: targetSuiteId,
    }]);
    service.setActiveSuiteId(activeSuiteId);

    const before = service.getSnapshot();
    const next = service.deleteSuiteGalleryItems(targetSuiteId, ['target-only']);

    expect(next.suiteLibrary.activeSuiteId).toBe(activeSuiteId);
    expect(next.galleryItems).toEqual(before.galleryItems);
    expect(next.suiteLibrary.suites.find((suite) => suite.id === targetSuiteId)?.galleryItems)
      .toEqual(before.suiteLibrary.suites.find((suite) => suite.id === targetSuiteId)?.galleryItems
        .filter((item) => item.id !== 'target-only'));
  });

  it('rejects a batch when its target suite no longer exists', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });

    expect(() => service.deleteSuiteGalleryItems('removed-suite', ['item'])).toThrow(
      'Target suite no longer exists',
    );
  });

  it('preserves actionEditor action-group settings when resetting only surface-editable preferences', () => {
    const service = createSeededService();

    service.resetSurfaceEditablePreferences();

    expect(service.getSnapshot()).toMatchObject({
      petScale: 1.25,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {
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

  it('writes suite-scoped updates into the active suite without touching local app state', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });

    service.setDividerPercent(35);
    const updated = service.setRestConfig({
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 15_000,
      restDurationMs: 6_000,
    });

    expect(updated.suiteLibrary.suites).toEqual([
      expect.objectContaining({
        restConfig: {
          ...DEFAULT_PET_REST_CONFIG,
          idleRestDelayMs: 15_000,
          restDurationMs: 6_000,
        },
      }),
    ]);
    expect(updated.localAppState.dividerPercent).toBe(35);
  });

	it('deletes the template-seeded working suite when another suite remains', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });
		service.createSuite('Custom Pet');

		const updated = service.deleteSuite('default-suite');

		expect(updated.suiteLibrary.activeSuiteId).toBe('suite-1');
		expect(updated.suiteLibrary.suites.map((suite) => suite.id)).toEqual(['suite-1']);
	});

	it('resets the active template-seeded working suite from the system template', () => {
		const service = createPetPreferencesService({ storage: createStorageStub() });
		service.setRestConfig({
			...DEFAULT_PET_REST_CONFIG,
			idleRestDelayMs: 15_000,
			restDurationMs: 6_000,
		});
		service.setAppearanceSource('idle', 'data:image/png;base64,custom-idle');
		service.setDividerPercent(35);

		const updated = service.resetActiveSuiteFromTemplate();

		expect(updated.suiteLibrary.activeSuiteId).toBe('default-suite');
		expect(updated.suiteLibrary.suites[0]).toMatchObject({
			id: 'default-suite',
			name: '猫娘小Z',
			provenance: {
				type: 'template-seeded',
				templateId: 'default-pet',
				templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
			},
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			appearanceRefs: createDefaultSystemSuiteAppearanceRefs(),
			createdActionGroups: [{ id: 'xiaoz-sleep' }, { id: 'xiaoz-stretch' }, { id: 'xiaoz-butterfly' }, { id: 'xiaoz-hover' }],
			triggerBindings: { 'pet-hover': 'xiaoz-hover' },
			removedActionEditorActionGroupIds: [],
			galleryItems: createDefaultSystemSuiteGalleryItems(),
		});
		expect(updated.dividerPercent).toBe(35);
		expect(updated.localAppState.dividerPercent).toBe(35);
	});

  it('does not leak the previous active suite avatar into an avatar-less suite on switch', () => {
    const suiteAAvatar = {
      schemaVersion: 1,
      assetRef: { type: 'user', assetId: 'user:upload/avatar-a' },
    };
    const storage = createStorageStub();
    storage.setItem(
      'z-pet:preferences',
      JSON.stringify({
        suiteLibrary: {
          activeSuiteId: 'suite-a',
          suites: [
            {
              id: 'suite-a',
              name: 'Suite A',
              avatar: suiteAAvatar,
              restConfig: DEFAULT_PET_REST_CONFIG,
              appearanceSources: {},
              appearanceRefs: {},
              actionEditorActionGroupSettings: {},
              createdActionGroups: [],
            },
            {
              id: 'suite-b',
              name: 'Suite B',
              restConfig: DEFAULT_PET_REST_CONFIG,
              appearanceSources: {},
              appearanceRefs: {},
              actionEditorActionGroupSettings: {},
              createdActionGroups: [],
            },
          ],
        },
        localAppState: {
          petScale: 1,
          galleryItems: [],
          gallerySystemItemNames: {},
          dividerPercent: 50,
        },
      }),
    );
    const service = createPetPreferencesService({ storage });

    const switched = service.setActiveSuiteId('suite-b');

    expect(switched.avatar).toBeUndefined();
    expect(switched.suiteLibrary.suites[0].avatar).toEqual(suiteAAvatar);
    expect(switched.suiteLibrary.suites[1].avatar).toBeUndefined();

    const reloaded = createPetPreferencesService({ storage }).getSnapshot();
    expect(reloaded.suiteLibrary.suites[1].avatar).toBeUndefined();
    expect(reloaded.suiteLibrary.suites[0].avatar).toEqual(suiteAAvatar);
  });

  it('re-derives the top-level avatar from the target suite on switch', () => {
    const suiteBAvatar = {
      schemaVersion: 1,
      assetRef: { type: 'user', assetId: 'user:upload/avatar-b' },
    };
    const storage = createStorageStub();
    storage.setItem(
      'z-pet:preferences',
      JSON.stringify({
        suiteLibrary: {
          activeSuiteId: 'suite-a',
          suites: [
            {
              id: 'suite-a',
              name: 'Suite A',
              avatar: {
                schemaVersion: 1,
                assetRef: { type: 'user', assetId: 'user:upload/avatar-a' },
              },
              restConfig: DEFAULT_PET_REST_CONFIG,
              appearanceSources: {},
              appearanceRefs: {},
              actionEditorActionGroupSettings: {},
              createdActionGroups: [],
            },
            {
              id: 'suite-b',
              name: 'Suite B',
              avatar: suiteBAvatar,
              restConfig: DEFAULT_PET_REST_CONFIG,
              appearanceSources: {},
              appearanceRefs: {},
              actionEditorActionGroupSettings: {},
              createdActionGroups: [],
            },
          ],
        },
        localAppState: {
          petScale: 1,
          galleryItems: [],
          gallerySystemItemNames: {},
          dividerPercent: 50,
        },
      }),
    );
    const service = createPetPreferencesService({ storage });

    const switched = service.setActiveSuiteId('suite-b');

    expect(switched.avatar).toEqual(suiteBAvatar);
    expect(switched.suiteLibrary.suites[1].avatar).toEqual(suiteBAvatar);
    expect(switched.suiteLibrary.suites[0].avatar).not.toEqual(suiteBAvatar);
  });

  it('switches the active suite projection while preserving local app state', () => {
    const storage = createStorageStub();
    storage.setItem(
      'z-pet:preferences',
      JSON.stringify({
        suiteLibrary: {
          activeSuiteId: 'suite-a',
          suites: [
            {
              id: 'suite-a',
              name: 'Suite A',
              restConfig: {
                ...DEFAULT_PET_REST_CONFIG,
                idleRestDelayMs: 12_000,
                restDurationMs: 4_500,
              },
              appearanceSources: {
                idle: 'data:image/png;base64,suite-a-idle',
              },
              actionEditorActionGroupSettings: {},
              createdActionGroups: [],
            },
            {
              id: 'suite-b',
              name: 'Suite B',
              restConfig: {
                ...DEFAULT_PET_REST_CONFIG,
                idleRestDelayMs: 18_000,
                restDurationMs: 7_500,
              },
              appearanceSources: {
                working: 'data:image/png;base64,suite-b-working',
              },
              actionEditorActionGroupSettings: {},
              createdActionGroups: [],
            },
          ],
        },
        localAppState: {
          petScale: 1.25,
          galleryItems: [],
          gallerySystemItemNames: {},
          dividerPercent: 35,
        },
      }),
    );
    const service = createPetPreferencesService({ storage });

    const switched = service.setActiveSuiteId('suite-b');

    expect(switched.suiteLibrary.activeSuiteId).toBe('suite-b');
    expect(switched.restConfig).toMatchObject({
      idleRestDelayMs: 18_000,
      restDurationMs: 7_500,
    });
    expect(switched.appearanceSources).toEqual({
      working: 'data:image/png;base64,suite-b-working',
    });
    expect(switched.petScale).toBe(1.25);
    expect(switched.dividerPercent).toBe(35);
  });

  it('resolves system asset refs when switching the active suite projection', () => {
    const storage = createStorageStub();
    storage.setItem(
      'z-pet:preferences',
      JSON.stringify({
        suiteLibrary: {
          activeSuiteId: 'suite-a',
          suites: [
            {
              id: 'suite-a',
              name: 'Suite A',
              restConfig: DEFAULT_PET_REST_CONFIG,
              appearanceSources: {},
              appearanceRefs: {
                idle: { type: 'system', assetId: 'default-pet/idle' },
              },
              actionEditorActionGroupSettings: {},
              createdActionGroups: [],
            },
            {
              id: 'suite-b',
              name: 'Suite B',
              restConfig: DEFAULT_PET_REST_CONFIG,
              appearanceSources: {
                working: '/stale-working.webp',
              },
              appearanceRefs: {
                working: { type: 'system', assetId: 'default-pet/working' },
              },
              actionEditorActionGroupSettings: {},
              createdActionGroups: [],
            },
          ],
        },
        localAppState: {
          petScale: 1.25,
          galleryItems: [],
          gallerySystemItemNames: {},
          dividerPercent: 35,
        },
      }),
    );
    const service = createPetPreferencesService({ storage });

    const switched = service.setActiveSuiteId('suite-b');

    expect(switched.appearanceSources).toEqual({
      working: DEFAULT_BUNDLED_PET_ASSET_SOURCES.working,
    });
    expect(switched.suiteLibrary.suites[1].appearanceSources).toEqual({
      working: DEFAULT_BUNDLED_PET_ASSET_SOURCES.working,
    });
  });

  it('lets a direct image source replace an existing suite asset ref for the same slot', () => {
    const storage = createStorageStub();
    storage.setItem(
      'z-pet:preferences',
      JSON.stringify({
        suiteLibrary: {
          activeSuiteId: 'firefly-suite',
          suites: [
            {
              id: 'firefly-suite',
              name: 'Q版流萤',
              restConfig: DEFAULT_PET_REST_CONFIG,
              appearanceSources: {
                idle: '/uploads/firefly-idle.webp',
              },
              appearanceRefs: {
                idle: { type: 'system', assetId: 'default-pet/idle' },
              },
              actionEditorActionGroupSettings: {},
              createdActionGroups: [],
            },
          ],
        },
        localAppState: {
          petScale: 1.25,
          galleryItems: [],
          gallerySystemItemNames: {},
          dividerPercent: 35,
        },
      }),
    );
    const service = createPetPreferencesService({ storage });

    const updated = service.setAppearanceSource(
      'idle',
      'data:image/webp;base64,new-firefly-idle',
    );

    expect(updated.appearanceSources.idle).toBe(
      'data:image/webp;base64,new-firefly-idle',
    );
    expect(updated.appearanceRefs.idle).toBeUndefined();
    expect(updated.suiteLibrary.suites[0]?.appearanceSources.idle).toBe(
      'data:image/webp;base64,new-firefly-idle',
    );
    expect(updated.suiteLibrary.suites[0]?.appearanceRefs.idle).toBeUndefined();
  });

  it('isolates nested actionEditor action settings in returned snapshots', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });
    service.setActionEditorActionGroupSetting('working', {
      durationMs: 6_500,
      selectedAppliedActionId: null,
    });

    const snapshot = service.getSnapshot();
    const projectedSetting = snapshot.actionEditorActionGroupSettings.working;
    const suiteSetting = snapshot.suiteLibrary.suites[0]?.actionEditorActionGroupSettings.working;

    if (!projectedSetting || !suiteSetting) {
      throw new Error('Expected working settings to exist');
    }

    projectedSetting.durationMs = 1;
    suiteSetting.durationMs = 2;

    expect(service.getSnapshot().actionEditorActionGroupSettings.working).toEqual({
      durationMs: 6_500,
      selectedAppliedActionId: null,
    });
    expect(service.getSnapshot().suiteLibrary.suites[0]?.actionEditorActionGroupSettings.working).toEqual({
      durationMs: 6_500,
      selectedAppliedActionId: null,
    });
  });

  it('creates a new active suite with an empty gallery projection', () => {
    const service = createSeededService();

    const created = service.createSuite('  Night Owl  ');

    expect(created.suiteLibrary.activeSuiteId).toBe('suite-1');
    expect(created.suiteLibrary.suites).toHaveLength(2);
    expect(created.suiteLibrary.suites[created.suiteLibrary.suites.length - 1]).toMatchObject({
      id: 'suite-1',
      name: 'Night Owl',
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
    });
    expect(created.petScale).toBe(1.25);
    expect(created.dividerPercent).toBe(35);
    expect(created.galleryItems).toEqual([]);
    expect(created.localAppState.galleryItems).toEqual([]);
  });

  it('duplicates the active suite into an independent active suite', () => {
    const service = createSeededService();

    const duplicated = service.duplicateActiveSuite('  Working Copy  ');
    service.setRestConfig({
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 15_000,
      restDurationMs: 6_000,
    });

    const originalSuite = service.getSnapshot().suiteLibrary.suites.find((suite) => suite.id === 'default-suite');
    const duplicatedSuite = service.getSnapshot().suiteLibrary.suites.find((suite) => suite.id === duplicated.suiteLibrary.activeSuiteId);

    expect(duplicated.suiteLibrary.activeSuiteId).toBe('suite-1');
    expect(duplicatedSuite).toMatchObject({
      id: 'suite-1',
      name: 'Working Copy',
      appearanceSources: {
        idle: 'data:image/png;base64,custom-idle',
      },
      actionEditorActionGroupSettings: {
        working: {
          durationMs: 6_500,
          selectedAppliedActionId: null,
        },
      },
    });
    expect(originalSuite?.schedulerConfig).toMatchObject({
      ...DEFAULT_PET_SCHEDULER_CONFIG,
      freeActivityDelayMs: 12_000,
    });
    expect(duplicatedSuite?.schedulerConfig).toMatchObject({
      ...DEFAULT_PET_SCHEDULER_CONFIG,
      freeActivityDelayMs: 15_000,
    });
  });

  it('updates and duplicates suite-scoped AI persona', () => {
    const service = createSeededService();

    service.setActiveSuitePersona({
      schemaVersion: 1,
      identity: { name: '小火花' },
      soul: { personality: "温柔" },
      speechStyle: { tone: '元气' },
    });
    const duplicated = service.duplicateActiveSuite('Persona Copy');
    const duplicatedSuite = duplicated.suiteLibrary.suites.find(
      (suite) => suite.id === duplicated.suiteLibrary.activeSuiteId,
    );

    expect(service.getSnapshot().aiPersona).toMatchObject({
      identity: { name: '小火花' },
      soul: { personality: "温柔" },
      speechStyle: { tone: '元气' },
    });
    expect(duplicatedSuite?.aiPersona).toEqual(service.getSnapshot().aiPersona);
  });

  it('sets and clears the suite chat stage profile without touching other suites or local state', () => {
    const service = createSeededService();
    const profile = { schemaVersion: 1 as const, scaleMultiplier: 1.3, offsetX: 0.1, offsetY: -0.2 };
    const originalPetScale = service.getSnapshot().localAppState.petScale;

    const updated = service.setActiveSuiteChatStage(profile);
    const activeSuiteId = updated.suiteLibrary.activeSuiteId;
    expect(updated.suiteLibrary.suites.find((suite) => suite.id === activeSuiteId)?.chatStage)
      .toEqual(profile);
    // Suite-owned only: no top-level projection and no local app state drift.
    expect(updated).not.toHaveProperty('chatStage');
    expect(updated.localAppState.petScale).toBe(originalPetScale);
    for (const suite of updated.suiteLibrary.suites) {
      if (suite.id !== activeSuiteId) {
        expect(suite).not.toHaveProperty('chatStage');
      }
    }

    const duplicated = service.duplicateActiveSuite('Stage Copy');
    const duplicatedSuiteId = duplicated.suiteLibrary.activeSuiteId;
    const duplicatedSuite = duplicated.suiteLibrary.suites.find(
      (suite) => suite.id === duplicatedSuiteId,
    );
    expect(duplicatedSuite?.chatStage).toEqual(profile);

    // Clearing only touches the active (duplicated) suite; the original suite
    // keeps its own profile, which is what per-suite isolation requires.
    const cleared = service.setActiveSuiteChatStage(undefined);
    expect(cleared.suiteLibrary.suites.find((suite) => suite.id === duplicatedSuiteId))
      .not.toHaveProperty('chatStage');
    expect(cleared.suiteLibrary.suites.find((suite) => suite.id === activeSuiteId)?.chatStage)
      .toEqual(profile);
  });

  it('duplicates the suite speech pose config into an independent candidate list', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });
    const base = sanitizePetPreferences({});
    const template = base.suiteLibrary.suites[0];
    const speechPose = { version: 1 as const, actionGroupIds: ['idle', 'feedback-shy'], frequency: 'paragraph' as const };
    service.replacePreferences(sanitizePetPreferences({
      ...base,
      suiteLibrary: {
        activeSuiteId: template.id,
        suites: [{ ...template, speechPose }],
      },
    }));

    const duplicated = service.duplicateActiveSuite('Talking Copy');
    const original = duplicated.suiteLibrary.suites.find((suite) => suite.id === template.id);
    const copy = duplicated.suiteLibrary.suites.find((suite) => suite.id === duplicated.suiteLibrary.activeSuiteId);

    expect(copy?.speechPose).toEqual(speechPose);
    // The copy owns its candidate list; editing one suite never reorders the other.
    expect(copy?.speechPose).not.toBe(original?.speechPose);
    expect(copy?.speechPose?.actionGroupIds).not.toBe(original?.speechPose?.actionGroupIds);
  });

  it('duplicates a suite that never configured speaking without inventing a speech pose', () => {
    const service = createSeededService();

    const duplicated = service.duplicateActiveSuite('Silent Copy');
    const copy = duplicated.suiteLibrary.suites.find((suite) => suite.id === duplicated.suiteLibrary.activeSuiteId);

    expect(copy).not.toHaveProperty('speechPose');
  });

  it('returns cloned top-level AI persona snapshots', () => {
    const service = createSeededService();
    service.setActiveSuitePersona({
      schemaVersion: 1,
      identity: { name: '小火花' },
      soul: { personality: "温柔" },
      speechStyle: { tone: '元气' },
    });
    const snapshot = service.getSnapshot();

    if (snapshot.aiPersona) {
      snapshot.aiPersona.identity.name = '被外部修改';
      snapshot.aiPersona.soul.personality = '被外部修改的性格';
      snapshot.aiPersona.speechStyle.tone = '外部 tone';
    }

    expect(service.getSnapshot().aiPersona).toMatchObject({
      identity: { name: '小火花' },
      soul: { personality: "温柔" },
      speechStyle: { tone: '元气' },
    });
  });

  it('renames the active suite with normalized fallback names', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });

    expect(service.renameActiveSuite('  阿桃  ').suiteLibrary.suites[0]?.name).toBe('阿桃');
    expect(service.renameActiveSuite('   ').suiteLibrary.suites[0]?.name).toBe('猫娘小Z');
  });

  it('deletes inactive suites without changing the active suite or local app state', () => {
    const service = createSeededService();
    const created = service.createSuite('Second pet');
    const secondSuiteId = created.suiteLibrary.activeSuiteId;
    service.setActiveSuiteId('default-suite');

    const deleted = service.deleteSuite(secondSuiteId);

    expect(deleted.suiteLibrary.activeSuiteId).toBe('default-suite');
    expect(deleted.suiteLibrary.suites.map((suite) => suite.id)).toEqual(['default-suite']);
    expect(deleted.petScale).toBe(1.25);
    expect(deleted.dividerPercent).toBe(35);
  });

  it('moves to a safe remaining suite when deleting the active suite', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });
    service.createSuite('Second pet');

    const deleted = service.deleteSuite('suite-1');

    expect(deleted.suiteLibrary.activeSuiteId).toBe('default-suite');
    expect(deleted.suiteLibrary.suites.map((suite) => suite.id)).toEqual(['default-suite']);
    expect(deleted.restConfig).toEqual(DEFAULT_PET_REST_CONFIG);
  });

  it('deletes the template-seeded working suite when another suite exists', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });
    service.createSuite('Second pet');

    const afterDelete = service.deleteSuite('default-suite');

    expect(afterDelete.suiteLibrary.activeSuiteId).toBe('suite-1');
    expect(afterDelete.suiteLibrary.suites.map((suite) => suite.id)).toEqual(['suite-1']);
  });

  it('does nothing when delete is requested for a missing suite id', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });
    service.createSuite('Second pet');

    const beforeDelete = service.getSnapshot();

    const afterDelete = service.deleteSuite('missing-suite');

    expect(afterDelete.suiteLibrary.activeSuiteId).toBe('suite-1');
    expect(afterDelete.suiteLibrary.suites.map((suite) => suite.id)).toEqual([
      'default-suite',
      'suite-1',
    ]);
    expect(afterDelete).toMatchObject(beforeDelete);
  });

  it('keeps the last suite when delete is requested', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });

    const afterDelete = service.deleteSuite('default-suite');

    expect(afterDelete.suiteLibrary.activeSuiteId).toBe('default-suite');
    expect(afterDelete.suiteLibrary.suites).toHaveLength(1);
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
  service.setActionEditorActionGroupSetting('working', {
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
