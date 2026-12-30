import { describe, expect, it, vi } from "vitest";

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
import {
	createDesktopPetActionEditorModel,
	type PetActionEditorCreatedActionGroupInput,
} from "../suite/pet-action-editor-model";
import { createDefaultPetAiPersona } from "../ai/pet-ai-persona";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import { DEFAULT_SYSTEM_ASSET_IDS } from "../asset-store/pet-asset-registry";
import {
	DEFAULT_PET_SCALE,
	DEFAULT_PET_SUITE_ID,
	DEFAULT_PET_SUITE_NAME,
	DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
	DEFAULT_PET_TRIGGER_BINDINGS,
	DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS,
	WINDOWS_DEFAULT_GLOBAL_SHORTCUTS,
	exportActivePetSuitePackage,
	importPetSuitePackage,
	loadPetPreferences,
	MAX_DIVIDER_PERCENT,
	MAX_PET_SCALE,
	PREFERENCES_KEY,
	PetPreferencesPersistenceError,
	sanitizePetPreferences,
	resolvePetRuntimeSchedulerConfig,
	savePetPreferences,
	type PetPreferences,
} from "./pet-preferences";
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG } from "../runtime/pet-runtime-contract";
import {
	createDefaultSystemSuiteActionGroups,
	createDefaultSystemSuiteAppearanceRefs,
	createDefaultSystemSuiteGalleryItems,
} from "./pet-system-suite-template";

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

function getDefaultMaterialAssetIds(
	preferences: PetPreferences,
	actionGroupId: string,
): string[] {
	return preferences.actionGroupMaterialPools
		?.find((pool) => pool.actionGroupId === actionGroupId)
		?.materialRefs.map((materialRef) => materialRef.assetRef.assetId) ?? [];
}

function getDefaultV2MaterialAssetIds(
	preferences: PetPreferences,
	actionGroupId: string,
): string[] {
	return preferences.actionGroupsV2?.groups
		.find((group) => group.id === actionGroupId)
		?.visual.materialPool.materials.map((material) => material.assetRef.assetId) ?? [];
}

describe("pet-preferences", () => {
	it("reports a failed save and throws a recognizable error without replacing persisted data", () => {
		const storage = createStorageStub();
		const preferences = loadPetPreferences(storage);
		savePetPreferences(storage, preferences);
		const storedValue = storage.getItem(PREFERENCES_KEY);
		const cause = new DOMException("Storage full", "QuotaExceededError");
		const onDiagnostic = vi.fn(() => { throw new Error("Diagnostic unavailable"); });
		vi.spyOn(storage, "setItem").mockImplementation(() => { throw cause; });

		expect(() => savePetPreferences(storage, { ...preferences, dividerPercent: 35 }, { onDiagnostic }))
			.toThrow(expect.objectContaining({ name: "PetPreferencesPersistenceError", cause }));
		expect(storage.getItem(PREFERENCES_KEY)).toBe(storedValue);
		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			category: "preferences-storage-write",
			reason: "QuotaExceededError",
		}));
		expect(() => savePetPreferences(storage, preferences)).toThrow(PetPreferencesPersistenceError);
	});

	it("seeds the default suite material pools with bundled variants", () => {
		const preferences = loadPetPreferences(createStorageStub());

		expect(getDefaultMaterialAssetIds(preferences, "rest-phone")).toEqual([
			"default-pet/rest-phone",
			"bundled/xiaoz-rest-phone-2",
			"bundled/xiaoz-rest-phone-3",
		]);
		expect(getDefaultMaterialAssetIds(preferences, "rest-popsicle")).toEqual([
			"default-pet/rest-popsicle",
			"bundled/xiaoz-rest-popsicle-2",
		]);
		expect(getDefaultMaterialAssetIds(preferences, "feedback-shy")).toEqual([
			"default-pet/feedback-shy",
			"bundled/xiaoz-feedback-shy-2",
			"bundled/xiaoz-feedback-shy-3",
		]);
		expect(getDefaultV2MaterialAssetIds(preferences, "rest-phone")).toEqual(
			getDefaultMaterialAssetIds(preferences, "rest-phone"),
		);
		expect(getDefaultV2MaterialAssetIds(preferences, "rest-popsicle")).toEqual(
			getDefaultMaterialAssetIds(preferences, "rest-popsicle"),
		);
		expect(getDefaultV2MaterialAssetIds(preferences, "feedback-shy")).toEqual(
			getDefaultMaterialAssetIds(preferences, "feedback-shy"),
		);
	});

	it("preserves an explicit V2 material pool instead of backfilling bundled variants", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: DEFAULT_PET_SUITE_ID,
				suites: [
					{
						id: DEFAULT_PET_SUITE_ID,
						name: DEFAULT_PET_SUITE_NAME,
						provenance: {
							type: "template-seeded",
							templateId: "default-pet",
							templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
						},
						appearanceSources: {},
						appearanceRefs: {
							"free-activity": {
								type: "system",
								assetId: "default-pet/rest-phone",
							},
						},
						actionEditorActionGroupSettings: {},
						actionGroups: [
							{
								id: "rest-phone",
								stateGroupId: "free-activity",
								visualSlot: "free-activity",
								assetRef: {
									type: "system",
									assetId: "default-pet/rest-phone",
								},
								durationMs: 5_000,
								selectedAppliedActionId: null,
							},
						],
						actionGroupsV2: {
							version: 2,
							groups: [
								{
									id: "rest-phone",
									source: "system",
									lifecycle: { state: "active" },
									display: { name: "手机动作组" },
									behavior: {
										stateGroupId: "free-activity",
										trigger: { triggerRef: "scheduler.free-activity" },
										motion: { selectedAppliedActionId: null },
										duration: { type: "fixed", durationMs: 5_000 },
										returnTarget: { type: "idle" },
									},
									visual: {
										slotRef: "free-activity",
										materialPool: {
											coverMaterialId: "mat_existing_phone",
											materials: [
												{
													id: "mat_existing_phone",
													assetRef: {
														type: "system",
														assetId: "default-pet/rest-phone",
													},
													enabled: true,
													weight: 2,
												},
											],
										},
									},
								},
							],
						},
						galleryItems: [],
					},
				],
			},
		});
		const restPhoneV2 = preferences.actionGroupsV2?.groups.find(
			(group) => group.id === "rest-phone",
		);

		expect(getDefaultMaterialAssetIds(preferences, "rest-phone")).toEqual([
			"default-pet/rest-phone",
		]);
		expect(restPhoneV2?.visual.materialPool.materials.map((material) => ({
			id: material.id,
			assetId: material.assetRef.assetId,
			weight: material.weight,
		}))).toEqual([
			{
				id: "mat_existing_phone",
				assetId: "default-pet/rest-phone",
				weight: 2,
			},
		]);
	});

	it("carries resolved material sources for imported suite user assets into the active suite projection", () => {
		const userAssetRef = {
			type: "user" as const,
			assetId: "user:imported/pkg-1/feedback-shy",
		};
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			installedAssetRegistry: {
				"user:imported/pkg-1/feedback-shy": {
					type: "user",
					assetId: "user:imported/pkg-1/feedback-shy",
					src: "app-data://imported/pkg-1/feedback-shy.webp",
					hitTestSrc: "app-data://imported/pkg-1/feedback-shy.webp",
				},
			},
			suiteLibrary: {
				activeSuiteId: "imported-suite",
				suites: [
					{
						id: "imported-suite",
						name: "Imported",
						provenance: { type: "imported" },
						appearanceSources: {},
						appearanceRefs: { "feedback-shy": userAssetRef },
						actionEditorActionGroupSettings: {},
						actionGroups: [
							{
								id: "feedback-shy",
								stateGroupId: "user-feedback",
								visualSlot: "feedback-shy",
								durationMs: 5_000,
								selectedAppliedActionId: null,
							},
						],
						actionGroupMaterialPools: [
							{
								actionGroupId: "feedback-shy",
								coverAssetRef: userAssetRef,
								materialRefs: [
									{ assetRef: userAssetRef, enabled: true, label: "害羞" },
								],
							},
						],
						createdActionGroups: [],
						galleryItems: [],
					},
				],
			},
		});

		const rootPool = preferences.actionGroupMaterialPools?.find(
			(pool) => pool.actionGroupId === "feedback-shy",
		);
		const resolvedRootPool = rootPool as
			| (typeof rootPool & { resolvedMaterialSources?: Record<string, string> })
			| undefined;

		expect(rootPool).toBeTruthy();
		expect(
			resolvedRootPool?.resolvedMaterialSources?.["user:imported/pkg-1/feedback-shy"],
		).toBe("app-data://imported/pkg-1/feedback-shy.webp");
	});

	it("records a low-sensitivity diagnostic when stored preferences cannot be parsed", () => {
		const storage = createStorageStub();
		const onDiagnostic = vi.fn();
		storage.setItem(PREFERENCES_KEY, "{not-json");

		const preferences = loadPetPreferences(storage, { onDiagnostic });

		expect(preferences.petScale).toBe(DEFAULT_PET_SCALE);
		expect(onDiagnostic).toHaveBeenCalledWith({
			category: "preferences-storage-read",
			message: "stored preferences could not be parsed",
			reason: "SyntaxError",
			payload: {
				rawLength: 9,
			},
		});
	});

	it("normalizes legacy renderer preference values to canonical webview persistence", () => {
		for (const legacyRendererPreference of [
			"windows-native-layered-experimental",
			"native-layered",
		]) {
			const storage = createStorageStub();
			storage.setItem(
				PREFERENCES_KEY,
				JSON.stringify({ rendererPreference: legacyRendererPreference }),
			);

			const loaded = loadPetPreferences(storage);
			expect(loaded.rendererPreference).toBe("webview");

			savePetPreferences(storage, loaded);

			expect(
				(JSON.parse(storage.getItem(PREFERENCES_KEY) ?? "{}") as Record<string, unknown>)
					.rendererPreference,
			).toBe("webview");
		}
	});

	it("defaults the theme preference to light for stored data without the field", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				petScale: 1.5,
				dividerPercent: 35,
				performancePowerMode: "low-power",
			}),
		);

		const loaded = loadPetPreferences(storage);

		expect(loaded.themePreference).toBe("light");
		expect(loaded.replyBubbleDurationSeconds).toBe(5);
	});

	it("normalizes the quick reply bubble duration to a whole number from 3 to 15 seconds", () => {
		expect(sanitizePetPreferences({ replyBubbleDurationSeconds: 2 }).replyBubbleDurationSeconds).toBe(3);
		expect(sanitizePetPreferences({ replyBubbleDurationSeconds: 16 }).replyBubbleDurationSeconds).toBe(15);
		expect(sanitizePetPreferences({ replyBubbleDurationSeconds: 7.6 }).replyBubbleDurationSeconds).toBe(8);
		expect(sanitizePetPreferences({ replyBubbleDurationSeconds: "8" }).replyBubbleDurationSeconds).toBe(5);
	});

	it("migrates a missing global activity interval from the active suite once", () => {
		const legacy = sanitizePetPreferences({
			suiteLibrary: {
				activeSuiteId: "suite-b",
				suites: [
					{ id: "suite-a", name: "A", schedulerConfig: { freeActivityDelayMs: 12_000, freeActivityDelayJitterMs: 1_000 } },
					{ id: "suite-b", name: "B", schedulerConfig: { freeActivityDelayMs: 37_000, freeActivityDelayJitterMs: 4_000 } },
				],
			},
		});

		expect(legacy.freeActivityIntervalSeconds).toBe(37);
		expect(legacy.schedulerConfig).toEqual({ freeActivityDelayMs: 37_000, freeActivityDelayJitterMs: 4_000 });

		const migrated = sanitizePetPreferences({ ...legacy, suiteLibrary: {
			...legacy.suiteLibrary,
			suites: legacy.suiteLibrary.suites.map((suite) => ({ ...suite, schedulerConfig: { ...suite.schedulerConfig, freeActivityDelayMs: 12_000 } })),
		} });
		expect(migrated.freeActivityIntervalSeconds).toBe(37);
	});

	it("clamps global activity interval and overlays it while preserving suite jitter", () => {
		const preferences = sanitizePetPreferences({
			freeActivityIntervalSeconds: 60,
			suiteLibrary: {
				activeSuiteId: "suite-a",
				suites: [{ id: "suite-a", name: "A", schedulerConfig: { freeActivityDelayMs: 14_000, freeActivityDelayJitterMs: 3_000 } }],
			},
		});
		expect(preferences.freeActivityIntervalSeconds).toBe(60);
		expect(resolvePetRuntimeSchedulerConfig(preferences)).toEqual({ freeActivityDelayMs: 60_000, freeActivityDelayJitterMs: 3_000 });
		expect(sanitizePetPreferences({ freeActivityIntervalSeconds: 4 }).freeActivityIntervalSeconds).toBe(5);
		expect(sanitizePetPreferences({}).freeActivityIntervalSeconds).toBe(DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS);
	});

	it("disables clips only for an explicit false and preserves the preference on partial saves", () => {
		for (const value of [undefined, null, 0, "false", true]) {
			expect(sanitizePetPreferences({ freeActivityClipsEnabled: value }).freeActivityClipsEnabled).toBe(true);
		}
		const storage = createStorageStub();
		savePetPreferences(storage, { ...loadPetPreferences(storage), freeActivityClipsEnabled: false });
		expect(loadPetPreferences(storage).freeActivityClipsEnabled).toBe(false);
		savePetPreferences(storage, { ...loadPetPreferences(storage), freeActivityClipsEnabled: undefined, petScale: 0.8 });
		expect(loadPetPreferences(storage).freeActivityClipsEnabled).toBe(false);
	});

	it("defaults unsupported activity line chances and preserves the selected chance on partial saves", () => {
		for (const value of [undefined, null, 0, 50, 101, "100"]) {
			expect(sanitizePetPreferences({ freeActivityLineChancePercent: value }).freeActivityLineChancePercent).toBe(25);
		}
		const storage = createStorageStub();
		savePetPreferences(storage, { ...loadPetPreferences(storage), freeActivityLineChancePercent: 100 });
		savePetPreferences(storage, { ...loadPetPreferences(storage), freeActivityLineChancePercent: undefined, petScale: 0.8 });
		expect(loadPetPreferences(storage).freeActivityLineChancePercent).toBe(100);
	});

	it("sanitizes stored global shortcut combinations and chooses platform defaults", () => {
		expect(sanitizePetPreferences({}).globalShortcuts).toEqual(
			/Win/i.test(`${globalThis.navigator?.userAgent ?? ""} ${globalThis.navigator?.platform ?? ""}`)
				? WINDOWS_DEFAULT_GLOBAL_SHORTCUTS
				: { quickInput: "CommandOrControl+Shift+Space", togglePet: "CommandOrControl+Alt+P" },
		);
		expect(sanitizePetPreferences({ globalShortcuts: { quickInput: "", togglePet: "Ctrl+Alt+P" } }).globalShortcuts.togglePet).toBe("Ctrl+Alt+P");
	});

	it("normalizes invalid stored theme preference values back to light", () => {
		for (const invalidThemePreference of [
			"midnight",
			"Light",
			"DARK",
			"",
			null,
			42,
			{ theme: "dark" },
		]) {
			const storage = createStorageStub();
			storage.setItem(
				PREFERENCES_KEY,
				JSON.stringify({ themePreference: invalidThemePreference }),
			);

			expect(loadPetPreferences(storage).themePreference).toBe("light");
		}
	});

	it("round-trips a dark theme preference through save and load as app-scoped data", () => {
		const storage = createStorageStub();
		const preferences = loadPetPreferences(storage);

		savePetPreferences(storage, { ...preferences, themePreference: "dark" });

		const stored = JSON.parse(
			storage.getItem(PREFERENCES_KEY) ?? "{}",
		) as Record<string, unknown>;

		expect(stored.themePreference).toBe("dark");
		expect(loadPetPreferences(storage).themePreference).toBe("dark");
		// App-scoped only: the theme never lands in suite or local app state.
		expect(stored.suiteLibrary).not.toHaveProperty("themePreference");
		expect(stored.localAppState).not.toHaveProperty("themePreference");
	});

	it("keeps app-scoped preferences out of portable suite packages", () => {
		const preferences = sanitizePetPreferences({
			themePreference: "dark",
			replyBubbleDurationSeconds: 10,
			freeActivityIntervalSeconds: 32,
			freeActivityClipsEnabled: false,
			freeActivityLineChancePercent: 100,
			globalShortcuts: { quickInput: "Ctrl+Alt+Space", togglePet: "Ctrl+Alt+P" },
		});

		expect(preferences.themePreference).toBe("dark");
		expect(preferences.replyBubbleDurationSeconds).toBe(10);
		expect(
			JSON.stringify(exportActivePetSuitePackage(preferences)),
		).not.toContain("themePreference");
		expect(
			JSON.stringify(exportActivePetSuitePackage(preferences)),
		).not.toContain("replyBubbleDurationSeconds");
		expect(JSON.stringify(exportActivePetSuitePackage(preferences))).not.toContain("freeActivityIntervalSeconds");
		expect(JSON.stringify(exportActivePetSuitePackage(preferences))).not.toContain("freeActivityClipsEnabled");
		expect(JSON.stringify(exportActivePetSuitePackage(preferences))).not.toContain("freeActivityLineChancePercent");
		expect(JSON.stringify(exportActivePetSuitePackage(preferences))).not.toContain("globalShortcuts");
	});

	it("keeps the theme preference when sanitizing a suite-library projection", () => {
		const preferences = sanitizePetPreferences({
			themePreference: "dark",
			suiteLibrary: {
				activeSuiteId: "suite-active",
				suites: [
					{
						id: "suite-active",
						name: "Active pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
				],
			},
		});

		expect(preferences.themePreference).toBe("dark");
		for (const suite of preferences.suiteLibrary.suites) {
			expect(suite).not.toHaveProperty("themePreference");
		}
		expect(preferences.localAppState).not.toHaveProperty("themePreference");
	});

	it("migrates the legacy default suite into a template-seeded working suite", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: DEFAULT_PET_SUITE_ID,
				suites: [
					{
						id: DEFAULT_PET_SUITE_ID,
						name: "用户改过的默认桌宠",
						restConfig: {
							...DEFAULT_PET_REST_CONFIG,
							idleRestDelayMs: 15_000,
						},
						appearanceSources: {
							idle: "data:image/png;base64,custom-idle",
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
				],
			},
		});

		expect(preferences.suiteLibrary.suites[0]).toMatchObject({
			id: DEFAULT_PET_SUITE_ID,
			name: "用户改过的默认桌宠",
			provenance: {
				type: "template-seeded",
				templateId: "default-pet",
				templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
			},
			appearanceSources: {
				idle: "data:image/png;base64,custom-idle",
			},
		});
	});

	it("backfills legacy added default template suites outside the default id", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-imported",
				suites: [
					{
						id: "suite-1",
						name: "猫娘小Z",
						provenance: {
							type: "template-seeded",
							templateId: "default-pet",
							templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
						},
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
					{
						id: "suite-imported",
						name: "Imported",
						provenance: { type: "imported" },
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
				],
			},
		});
		const defaultSuite = preferences.suiteLibrary.suites[0];

		expect(defaultSuite.appearanceRefs).toEqual(createDefaultSystemSuiteAppearanceRefs());
		expect(defaultSuite.galleryItems).toEqual(createDefaultSystemSuiteGalleryItems("suite-1"));
		expect(defaultSuite.actionGroups).toMatchObject(
			createDefaultSystemSuiteActionGroups({
				actionGroupSettings: { 'feedback-head-pat': { durationMs: 5000, selectedAppliedActionId: 'happy-sway' } },
			}).map((group) =>
					group.stateGroupId === 'free-activity'
						? { ...group, name: '自由活动动作组', description: '属于自由活动动作池，按当前套组配置播放。' }
						: group,
				),
	);
		expect(preferences.appearanceRefs).toEqual({});
	});

	it("preserves canonical v2 material identity and trigger contract across legacy saves", () => {
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			appearanceRefs: {},
			actionEditorActionGroupSettings: {},
			actionGroupsV2: {
				version: 2,
				groups: [
					{
						id: "feedback-shy",
						source: "system",
						lifecycle: { state: "active" },
						display: { name: "害羞" },
						behavior: {
							stateGroupId: "user-feedback",
							trigger: { triggerRef: "pet-click.head" },
							motion: { selectedAppliedActionId: null },
							duration: { type: "fixed", durationMs: 5_000 },
							returnTarget: { type: "previous" },
						},
						visual: {
							slotRef: "feedback-shy",
							materialPool: {
								coverMaterialId: "mat_shy_a",
								materials: [
									{
										id: "mat_shy_a",
										assetRef: { type: "user", assetId: "user:shy-a" },
										enabled: true,
										label: "Shy A",
										weight: 3,
										tags: ["favorite"],
									},
								],
							},
						},
					},
				],
			},
			actionGroupMaterialPools: [
				{
					actionGroupId: "feedback-shy",
					coverAssetRef: { type: "user", assetId: "user:shy-a" },
					materialRefs: [
						{
							assetRef: { type: "user", assetId: "user:shy-a" },
							enabled: true,
							label: "Shy A renamed",
						},
					],
				},
			],
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		savePetPreferences(storage, {
			...loadPetPreferences(storage),
			actionEditorActionGroupSettings: {
				"feedback-shy": {
					durationMs: 6_000,
					selectedAppliedActionId: null,
				},
			},
		});

		const preferences = loadPetPreferences(storage);
		const feedbackShy = preferences.actionGroupsV2?.groups.find(
			(group) => group.id === "feedback-shy",
		);

		expect(feedbackShy?.behavior.trigger.triggerRef).toBe("pet-click.head");
		expect(feedbackShy?.visual.materialPool.materials[0]).toEqual({
			id: "mat_shy_a",
			assetRef: { type: "user", assetId: "user:shy-a" },
			enabled: true,
			label: "Shy A",
			weight: 3,
			tags: ["favorite"],
		});
	});

	it("backfills thinking presence binding for old default template-seeded suites", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: DEFAULT_PET_SUITE_ID,
				suites: [
					{
						id: DEFAULT_PET_SUITE_ID,
						name: DEFAULT_PET_SUITE_NAME,
						provenance: {
							type: "template-seeded",
							templateId: "default-pet",
							templateVersion: 1,
						},
						actionEditorActionGroupSettings: {},
						actionGroups: [
							{
								id: "feedback-thinking",
								stateGroupId: "user-feedback",
								visualSlot: "feedback-thinking",
								durationMs: 5_000,
								selectedAppliedActionId: null,
							},
						],
						triggerBindings: {
							...DEFAULT_PET_TRIGGER_BINDINGS,
							"ai.presence.thinking": null,
						},
					},
				],
			},
		});
		const suite = preferences.suiteLibrary.suites[0];

		expect(suite?.triggerBindings?.["ai.presence.thinking"]).toBe("feedback-thinking");
		expect(suite?.provenance).toMatchObject({
			type: "template-seeded",
			templateId: "default-pet",
			templateVersion: 4,
		});
		expect(preferences.triggerBindings["ai.presence.thinking"]).toBe("feedback-thinking");
	});

	it("keeps v4 working suites unchanged when the new template adds a hover action", () => {
		const preferences = sanitizePetPreferences({
			suiteLibrary: {
				activeSuiteId: DEFAULT_PET_SUITE_ID,
				suites: [{
					id: DEFAULT_PET_SUITE_ID,
					name: "我的小 Z",
					provenance: { type: "template-seeded", templateId: "default-pet", templateVersion: 4 },
					triggerBindings: { "ai.presence.thinking": null },
				}],
			},
		});
		expect(preferences.triggerBindings["ai.presence.thinking"]).toBeNull();
		expect(preferences.triggerBindings["pet-hover"]).toBeNull();
		expect(preferences.actionGroupsV2?.groups.some(({ id }) => id === "xiaoz-hover")).toBe(false);
		expect(preferences.suiteLibrary.suites[0]?.provenance).toMatchObject({ templateVersion: 4 });
	});

	it("preserves disabled thinking presence binding for user suites", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-user",
				suites: [
					{
						id: "suite-user",
						name: "Custom",
						provenance: { type: "user" },
						actionEditorActionGroupSettings: {},
						actionGroups: [
							{
								id: "feedback-thinking",
								stateGroupId: "user-feedback",
								visualSlot: "feedback-thinking",
								durationMs: 5_000,
								selectedAppliedActionId: null,
							},
						],
						triggerBindings: {
							...DEFAULT_PET_TRIGGER_BINDINGS,
							"ai.presence.thinking": null,
						},
					},
				],
			},
		});

		expect(preferences.triggerBindings["ai.presence.thinking"]).toBeNull();
		expect(preferences.suiteLibrary.suites[0]?.triggerBindings?.["ai.presence.thinking"]).toBeNull();
	});

	it("sanitizes suite-scoped AI persona and projects the active suite persona", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-active",
				suites: [
					{
						id: "suite-active",
						name: "Persona pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {
							idle: { type: "user", assetId: "user:upload/ganyu-idle" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						aiPersona: {
							identity: { name: "  小火花  ", shortDescription: "  猫  " },
							soul: { personality: " 温柔 \n" },
							speechStyle: { tone: " 元气 ", catchphrases: ["喵"] },
							memorySummary: "用户喜欢被叫小 Q",
						},
					},
				],
			},
		});

		expect(preferences.aiPersona).toMatchObject({
			identity: { name: "小火花", shortDescription: "猫" },
			soul: { personality: "温柔" },
			speechStyle: { tone: "元气" },
			memorySummary: "用户喜欢被叫小 Q",
		});
		expect(preferences.aiPersona?.speechStyle).not.toHaveProperty("catchphrases");
		expect(preferences.suiteLibrary.suites[0]?.aiPersona).toEqual(preferences.aiPersona);
	});

	it("sanitizes suite-scoped chat stage profiles and keeps them out of the top-level projection", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-stage",
				suites: [
					{
						id: "suite-stage",
						name: "Stage pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						chatStage: { schemaVersion: 1, scaleMultiplier: 1.25, offsetX: -0.15, offsetY: 0.1 },
					},
					{
						id: "suite-bad-stage",
						name: "Bad stage pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						chatStage: { schemaVersion: 7, scaleMultiplier: 1 } as never,
					},
				],
			},
		});

		expect(preferences.suiteLibrary.suites[0]?.chatStage).toEqual({
			schemaVersion: 1,
			scaleMultiplier: 1.25,
			offsetX: -0.15,
			offsetY: 0.1,
		});
		// Structurally invalid profiles drop back to the identity default.
		expect(preferences.suiteLibrary.suites[1]?.chatStage).toBeUndefined();
		// The chat stage profile is suite-owned only; it never projects onto
		// top-level preferences fields.
		expect(preferences).not.toHaveProperty("chatStage");
	});

	it("persists suite chat stage profiles through save and load", () => {
		const storage = createStorageStub();
		const preferences = sanitizePetPreferences({
			suiteLibrary: {
				activeSuiteId: "suite-stage",
				suites: [
					{
						id: "suite-stage",
						name: "Stage pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						chatStage: { schemaVersion: 1, scaleMultiplier: 9, offsetX: -4, offsetY: 0 },
					},
				],
			},
		});

		savePetPreferences(storage, preferences);

		const stored = loadPetPreferences(storage);
		expect(stored.suiteLibrary.suites[0]?.chatStage).toEqual({
			schemaVersion: 1,
			scaleMultiplier: 2,
			offsetX: -1,
			offsetY: 0,
		});
	});

	it("keeps the suite chat stage profile across export and import round-trips", () => {
		const preferences = sanitizePetPreferences({
			suiteLibrary: {
				activeSuiteId: "suite-stage",
				suites: [
					{
						id: "suite-stage",
						name: "Stage pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						chatStage: { schemaVersion: 1, scaleMultiplier: 1.25, offsetX: -0.15, offsetY: 0.1 },
					},
				],
			},
		});

		const exported = exportActivePetSuitePackage(preferences);
		expect(exported.suite.chatStage).toEqual({
			schemaVersion: 1,
			scaleMultiplier: 1.25,
			offsetX: -0.15,
			offsetY: 0.1,
		});

		const imported = importPetSuitePackage(preferences, exported);
		expect(imported).not.toBeNull();
		const importedSuite = imported?.suiteLibrary.suites[imported.suiteLibrary.suites.length - 1];
		expect(importedSuite?.chatStage).toEqual(exported.suite.chatStage);
		// The import creates a new suite; the original one keeps its profile too.
		expect(imported?.suiteLibrary.suites[0]?.chatStage).toEqual(exported.suite.chatStage);

		const replacementPackage = {
			...exported,
			metadata: { ...exported.metadata, name: 'Replacement package', version: '2.0' },
			suite: { ...exported.suite, name: 'Replacement package' },
		};
		const replaced = importPetSuitePackage(preferences, replacementPackage, { replaceSuiteId: 'suite-stage' });
		expect(replaced?.suiteLibrary.suites).toHaveLength(1);
		expect(replaced?.suiteLibrary.activeSuiteId).toBe('suite-stage');
		expect(replaced?.suiteLibrary.suites[0]).toMatchObject({ id: 'suite-stage', name: 'Replacement package' });
		expect(replaced?.suiteRecoverySlots).toEqual({});
		expect(JSON.stringify(replacementPackage)).not.toContain('suiteRecoverySlots');
	});

	it("sanitizes suite speech pose configs: valid ones stay, invalid ones are repaired to never configured", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-talk",
				suites: [
					{
						id: "suite-talk",
						name: "Talking pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						speechPose: { version: 1, actionGroupIds: ["idle", "feedback-shy", "idle"], frequency: "paragraph" },
					},
					{
						id: "suite-unbound",
						name: "Unbound pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						speechPose: { version: 1, actionGroupIds: [], frequency: "reply" },
					},
					{
						id: "suite-bad-pose",
						name: "Bad pose pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						speechPose: { version: 1, actionGroupIds: ["idle"], frequency: "sentence" },
					},
				],
			},
		});

		expect(preferences.suiteLibrary.suites[0]?.speechPose).toEqual({
			version: 1,
			actionGroupIds: ["idle", "feedback-shy"],
			frequency: "paragraph",
		});
		// Explicit unbinding survives local load; it never degrades to absent.
		expect(preferences.suiteLibrary.suites[1]?.speechPose).toEqual({ version: 1, actionGroupIds: [], frequency: "reply" });
		// Local data is repaired, not refused: an invalid config becomes "never configured".
		expect(preferences.suiteLibrary.suites[2]?.speechPose).toBeUndefined();
		expect(preferences.suiteLibrary.suites[2]).not.toHaveProperty("speechPose");
		// The speech pose is suite-owned only; it never projects onto top-level preferences fields.
		expect(preferences).not.toHaveProperty("speechPose");
	});

	it("persists suite speech pose configs through save and load", () => {
		const storage = createStorageStub();
		const preferences = sanitizePetPreferences({
			suiteLibrary: {
				activeSuiteId: "suite-talk",
				suites: [
					{
						id: "suite-talk",
						name: "Talking pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						speechPose: { version: 1, actionGroupIds: ["idle", "feedback-shy"], frequency: "paragraph" },
					},
				],
			},
		});

		savePetPreferences(storage, preferences);

		const stored = loadPetPreferences(storage);
		expect(stored.suiteLibrary.suites[0]?.speechPose).toEqual({
			version: 1,
			actionGroupIds: ["idle", "feedback-shy"],
			frequency: "paragraph",
		});
	});

	it("keeps the suite speech pose config across inline export and import round-trips", () => {
		const preferences = sanitizePetPreferences({
			suiteLibrary: {
				activeSuiteId: "suite-talk",
				suites: [
					{
						id: "suite-talk",
						name: "Talking pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						speechPose: { version: 1, actionGroupIds: ["idle", "feedback-shy"], frequency: "paragraph" },
					},
				],
			},
		});

		const exported = exportActivePetSuitePackage(preferences);
		expect(exported.suite.speechPose).toEqual({
			version: 1,
			actionGroupIds: ["idle", "feedback-shy"],
			frequency: "paragraph",
		});

		const imported = importPetSuitePackage(preferences, exported);
		expect(imported).not.toBeNull();
		const importedSuite = imported?.suiteLibrary.suites[imported.suiteLibrary.suites.length - 1];
		expect(importedSuite?.speechPose).toEqual(exported.suite.speechPose);

		// A package without the field imports as never configured.
		const { speechPose: _dropped, ...suiteWithoutPose } = exported.suite;
		const legacy = importPetSuitePackage(preferences, { ...exported, suite: suiteWithoutPose });
		expect(legacy?.suiteLibrary.suites[legacy.suiteLibrary.suites.length - 1]).not.toHaveProperty("speechPose");
	});

	it("retains a corrupt recovery-slot marker without exposing an invalid snapshot", () => {
		const base = sanitizePetPreferences({});
		const suiteId = base.suiteLibrary.activeSuiteId;
		const preferences = sanitizePetPreferences({
			...base,
			suiteRecoverySlots: {
				[suiteId]: {
					suite: { id: "different-suite", name: "Damaged" },
					savedAt: "not-a-date",
				},
			},
		});
		expect(preferences.suiteRecoverySlots).toEqual({});
		expect(preferences.suiteRecoveryCorruptSuiteIds).toEqual([suiteId]);
	});

	it("leaves user suites without explicit AI persona empty instead of falling back to the default persona", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "firefly-suite",
				suites: [
					{
						id: "firefly-suite",
						name: "Q版流萤",
						provenance: { type: "user" },
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {
							idle: { type: "user", assetId: "user:upload/ganyu-idle" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
				],
			},
		});

		expect(preferences.aiPersona).toBeUndefined();
		expect(preferences.suiteLibrary.suites[0]).not.toHaveProperty("aiPersona");
	});

	it("drops legacy default AI persona pollution from non-template suites", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "user-ganyu-suite",
				suites: [
					{
						id: "user-ganyu-suite",
						name: "Q版甘雨",
						provenance: { type: "user" },
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {
							idle: { type: "user", assetId: "user:upload/ganyu-idle" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						aiPersona: createDefaultPetAiPersona(),
					},
				],
			},
		});

		expect(preferences.aiPersona).toBeUndefined();
		expect(preferences.suiteLibrary.suites[0]).not.toHaveProperty("aiPersona");
	});

	it("drops legacy default avatar pollution from non-template suites", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "user-ganyu-suite",
				suites: [
					{
						id: "user-ganyu-suite",
						name: "Q版甘雨",
						provenance: { type: "imported" },
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {
							idle: { type: "user", assetId: "user:upload/ganyu-idle" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						avatar: {
							schemaVersion: 1,
							assetRef: { type: "system", assetId: "default-pet/avatar" },
						},
					},
				],
			},
		});

		expect(preferences.avatar).toBeUndefined();
		expect(preferences.suiteLibrary.suites[0]).not.toHaveProperty("avatar");
	});

	it("migrates legacy top-level AI persona into the fallback suite", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			aiPersona: {
				identity: { name: "旧人格" },
				soul: { personality: "温柔" },
				speechStyle: { tone: "轻声" },
			},
		});

		expect(preferences.aiPersona).toMatchObject({
			identity: { name: "旧人格" },
			soul: { personality: "温柔" },
			speechStyle: { tone: "轻声" },
		});
		expect(preferences.suiteLibrary.suites[0]?.aiPersona).toEqual(preferences.aiPersona);
	});

	it("loads legacy top-level AI persona from persisted preferences", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				petScale: 1,
				restConfig: DEFAULT_PET_REST_CONFIG,
				appearanceSources: {},
				actionEditorActionGroupSettings: {},
				createdActionGroups: [],
				galleryItems: [],
				gallerySystemItemNames: {},
				dividerPercent: 50,
				aiPersona: {
					identity: { name: "持久化旧人格" },
					soul: { personality: "冷静" },
					speechStyle: { tone: "简短" },
				},
			}),
		);

		const preferences = loadPetPreferences(storage);

		expect(preferences.aiPersona).toMatchObject({
			identity: { name: "持久化旧人格" },
			soul: { personality: "冷静" },
			speechStyle: { tone: "简短" },
		});
		expect(preferences.suiteLibrary.suites[0]?.aiPersona).toEqual(preferences.aiPersona);
	});

	it("migrates legacy preferences into suite-scoped and local app state fields", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				petScale: 1.5,
				schedulerConfig: {
					...DEFAULT_PET_SCHEDULER_CONFIG,
					freeActivityDelayMs: 12_000,
				},
				appearanceSources: {
					idle: "data:image/png;base64,legacy-idle",
				},
				actionEditorActionGroupSettings: {
					working: {
						durationMs: 6_500,
						selectedAppliedActionId: null,
					},
				},
						createdActionGroups: [
							{
								id: "user-free-activity-1",
						stateGroupId: "free-activity",
						visualSlot: "free-activity",
						durationMs: 6_400,
						selectedAppliedActionId: null,
					},
				],
				galleryItems: [
					{
						id: "gallery-1",
						name: "Quiet idle",
						originalImageName: "quiet-idle.png",
						userImageName: "安静待机",
						src: "data:image/png;base64,gallery-idle",
					},
				],
				gallerySystemItemNames: {
					idle: "默认待机",
				},
				dividerPercent: 35,
			}),
		);

		const preferences = loadPetPreferences(storage);

		expect(preferences.suiteLibrary).toEqual({
			activeSuiteId: DEFAULT_PET_SUITE_ID,
			suites: [
					{
						id: DEFAULT_PET_SUITE_ID,
						name: DEFAULT_PET_SUITE_NAME,
						provenance: {
							type: "template-seeded",
							templateId: "default-pet",
							templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
						},
						restConfig: {
							...DEFAULT_PET_REST_CONFIG,
						},
						schedulerConfig: {
							...DEFAULT_PET_SCHEDULER_CONFIG,
							freeActivityDelayMs: 12_000,
						},
					appearanceSources: {
						idle: "data:image/png;base64,legacy-idle",
					},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {
						working: {
							durationMs: 6_500,
							selectedAppliedActionId: null,
						},
						},
						actionTemplatePlaybackVersion: 2,
						actionGroups: expect.arrayContaining([
						expect.objectContaining({ id: "idle" }),
						expect.objectContaining({ id: "user-free-activity-1", source: "user" }),
						expect.objectContaining({ id: "working", durationMs: 6_500 }),
					]),
					createdActionGroups: [
						{
							id: "user-free-activity-1",
							stateGroupId: "free-activity",
							visualSlot: "free-activity",
							durationMs: 6_400,
							selectedAppliedActionId: null,
							},
						],
						actionGroupMaterialPools: [],
						removedActionEditorActionGroupIds: [],
					triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
					aiPersona: createDefaultPetAiPersona(),
					galleryItems: [
						{
							id: "gallery-1",
							name: "Quiet idle",
							originalImageName: "quiet-idle.png",
							userImageName: "安静待机",
							src: "data:image/png;base64,gallery-idle",
							suiteId: DEFAULT_PET_SUITE_ID,
						},
					],
				},
			],
		});
		expect(preferences.localAppState).toEqual({
			petScale: 1.5,
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "安静待机",
					src: "data:image/png;base64,gallery-idle",
					suiteId: DEFAULT_PET_SUITE_ID,
				},
			],
			gallerySystemItemNames: {
				idle: "默认待机",
			},
			dividerPercent: 35,
		});
	});

	it("projects the active suite over legacy top-level suite fields", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				idle: "data:image/png;base64,legacy-idle",
			},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-active",
				suites: [
					{
						id: "suite-active",
						name: "Active pet",
						restConfig: {
							...DEFAULT_PET_REST_CONFIG,
							idleRestDelayMs: 15_000,
							restDurationMs: 6_000,
						},
						appearanceSources: {
							working: "data:image/png;base64,active-working",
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
		});

		expect(preferences.restConfig).toMatchObject({
			idleRestDelayMs: 15_000,
			restDurationMs: 6_000,
		});
		expect(preferences.appearanceSources).toEqual({
			working: "data:image/png;base64,active-working",
		});
		expect(preferences.petScale).toBe(1.25);
		expect(preferences.dividerPercent).toBe(35);
	});

	it("migrates suite-tagged gallery items into their owning suites", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [
				{
					id: "suite-1-gallery-idle",
					assetId: "user:imported/pkg-1/idle",
					name: "idle",
					originalImageName: "idle.webp",
					userImageName: "",
					src: "asset://local/imported/pkg-1/idle.webp",
					suiteId: "suite-1",
				},
			],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [
					{
						id: "suite-1",
						name: "Imported Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
					{
						id: "suite-2",
						name: "Inactive Pet",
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
				galleryItems: [
					{
						id: "suite-1-gallery-working",
						assetId: "user:imported/pkg-1/working",
						name: "working",
						originalImageName: "working.webp",
						userImageName: "",
						src: "asset://local/imported/pkg-1/working.webp",
						suiteId: "suite-1",
					},
					{
						id: "suite-2-gallery-idle",
						assetId: "user:imported/pkg-2/idle",
						name: "inactive idle",
						originalImageName: "idle.webp",
						userImageName: "",
						src: "asset://local/imported/pkg-2/idle.webp",
						suiteId: "suite-2",
					},
				],
				gallerySystemItemNames: {},
				dividerPercent: 50,
			},
		});

		expect(preferences.suiteLibrary.suites[0].galleryItems).toEqual([
			expect.objectContaining({
				id: "suite-1-gallery-idle",
				assetId: "user:imported/pkg-1/idle",
				src: "asset://local/imported/pkg-1/idle.webp",
				suiteId: "suite-1",
			}),
			expect.objectContaining({
				id: "suite-1-gallery-working",
				assetId: "user:imported/pkg-1/working",
				src: "asset://local/imported/pkg-1/working.webp",
				suiteId: "suite-1",
			}),
		]);
		expect(preferences.suiteLibrary.suites[1].galleryItems).toEqual([
			expect.objectContaining({ id: "suite-2-gallery-idle", suiteId: "suite-2" }),
		]);
		expect(preferences.galleryItems).toEqual(preferences.suiteLibrary.suites[0].galleryItems);
		expect(preferences.localAppState.galleryItems).toEqual(preferences.suiteLibrary.suites[0].galleryItems);
	});

	it("drops the retired temporary built-in Ganyu suite from persisted suite libraries", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "built-in-ganyu-suite",
				suites: [
					{
						id: DEFAULT_PET_SUITE_ID,
						name: DEFAULT_PET_SUITE_NAME,
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
					{
						id: "built-in-ganyu-suite",
						name: "Q版甘雨",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: "/assets/pet-gallery-ganyu-idle.webp",
						},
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
		});

		expect(preferences.suiteLibrary.activeSuiteId).toBe(DEFAULT_PET_SUITE_ID);
		expect(preferences.suiteLibrary.suites.map((suite) => suite.id)).toEqual([
			DEFAULT_PET_SUITE_ID,
		]);
	});

	it("drops retired Ganyu suites even when persisted under a local suite id", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [
					{
						id: DEFAULT_PET_SUITE_ID,
						name: DEFAULT_PET_SUITE_NAME,
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
					{
						id: "suite-1",
						name: "Q版甘雨",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
					{
						id: "suite-2",
						name: "Retired asset refs",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: "/assets/pet-gallery-ganyu-idle.webp",
						},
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
		});

		expect(preferences.suiteLibrary.activeSuiteId).toBe(DEFAULT_PET_SUITE_ID);
		expect(preferences.suiteLibrary.suites.map((suite) => suite.id)).toEqual([
			DEFAULT_PET_SUITE_ID,
		]);
	});

	it("keeps idle default unbound while preserving idle template candidates when settings are empty", () => {
		const preferences = loadPetPreferences(createStorageStub());
		const model = createDesktopPetActionEditorModel({
			appearanceSources: preferences.appearanceSources,
			actionGroupSettings: preferences.actionEditorActionGroupSettings,
		});

		expect(model.actionGroups.find((group) => group.slot === "idle")).toMatchObject({
			summary: {
				defaultAppliedActionId: "soft-breath",
				selectedAppliedActionId: null,
			},
			editable: {
				selectedAppliedActionId: null,
			},
		});
	});

	it("migrates legacy actionType-only actionEditor settings to a selected applied action id", () => {
		const storage = createStorageStub();

		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				actionEditorActionGroupSettings: {
					"free-activity": {
						actionType: "sway",
					},
				},
			}),
		);

		expect(loadPetPreferences(storage).actionEditorActionGroupSettings["free-activity"]).toEqual({
			durationMs: 5_000,
			selectedAppliedActionId: "expression-angry-pop",
		});
	});

	it("loads the pre-rename action group settings key into actionEditor settings", () => {
		const storage = createStorageStub();
		const legacySettingsKey = ["ter", "minalActionGroupSettings"].join("");

		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				[legacySettingsKey]: {
					"free-activity": {
						durationMs: 6_500,
						selectedAppliedActionId: "expression-pop",
					},
				},
			}),
		);

		expect(loadPetPreferences(storage).actionEditorActionGroupSettings["free-activity"]).toEqual({
			durationMs: 6_500,
			selectedAppliedActionId: "expression-pop",
		});
	});

	it("loads the intermediate pre-final settings key into actionEditor settings", () => {
		const storage = createStorageStub();
		const legacySettingsKey = ["action", "Studio", "ActionGroupSettings"].join("");

		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				[legacySettingsKey]: {
					"free-activity": {
						durationMs: 6_500,
						selectedAppliedActionId: "expression-pop",
					},
				},
			}),
		);

		expect(loadPetPreferences(storage).actionEditorActionGroupSettings["free-activity"]).toEqual({
			durationMs: 6_500,
			selectedAppliedActionId: "expression-pop",
		});
	});

	it("clamps invalid stored values back into the safe range", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				petScale: 99,
				dividerPercent: 999,
				restConfig: {
					idleRestDelayMs: 999_999,
					restDurationMs: 100,
				},
				appearanceSources: {
					idle: "/custom-idle.png",
					unknown: "/ignored.png",
				},
				actionEditorActionGroupSettings: {
					"free-activity": {
						durationMs: 6500,
						actionType: "sway",
					},
				working: {
					durationMs: 999_999,
					actionType: "sway",
				},
					"feedback-shy": {
						durationMs: 0,
						actionType: "sway",
					},
				},
				galleryItems: [
					{
						id: "gallery-1",
						src: "data:image/png;base64,one",
					},
					{
						id: "",
						name: "Ignored",
						src: "data:image/png;base64,missing-id",
					},
					{
						id: "gallery-2",
						name: "",
						src: "data:image/png;base64,two",
					},
					{
						id: "gallery-3",
						name: "Broken",
						src: "",
					},
				],
			}),
		);

		expect(loadPetPreferences(storage)).toMatchObject({
			petScale: MAX_PET_SCALE,
			restConfig: {
				idleRestDelayMs: 60_000,
				idleRestDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
				restDurationMs: 2_000,
				restDurationJitterMs: DEFAULT_PET_REST_CONFIG.restDurationJitterMs,
			},
			appearanceSources: {
				idle: "/custom-idle.png",
			},
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 6500,
					selectedAppliedActionId: "expression-angry-pop",
				},
				working: {
					durationMs: 20_000,
					selectedAppliedActionId: "expression-angry-pop",
				},
				"feedback-shy": {
					durationMs: 2_000,
					selectedAppliedActionId: "smug-tilt",
				},
			},
			createdActionGroups: [],
			galleryItems: [
				{
					id: "gallery-1",
					name: "Uploaded image",
					originalImageName: "Uploaded image",
					userImageName: "",
					src: "data:image/png;base64,one",
				},
				{
					id: "gallery-2",
					name: "Uploaded image",
					originalImageName: "Uploaded image",
					userImageName: "",
					src: "data:image/png;base64,two",
				},
			],
			gallerySystemItemNames: {},
			dividerPercent: MAX_DIVIDER_PERCENT,
		});
	});

	it("maps legacy gallery items into the expanded metadata shape", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				galleryItems: [
					{
						id: "gallery-legacy",
						name: "Quiet idle",
						src: "data:image/png;base64,legacy",
					},
				],
			}),
		);

		expect(loadPetPreferences(storage).galleryItems).toEqual([
			{
				id: "gallery-legacy",
				name: "Quiet idle",
				originalImageName: "Quiet idle",
				userImageName: "",
				src: "data:image/png;base64,legacy",
				suiteId: DEFAULT_PET_SUITE_ID,
			},
		]);
	});

	it("migrates unlabeled legacy items when the suite library has no usable suites", () => {
		const preferences = sanitizePetPreferences({
			galleryItems: [
				{
					id: "gallery-orphan-library",
					name: "Quiet idle",
					src: "data:image/png;base64,orphan",
				},
			],
			suiteLibrary: { activeSuiteId: "default-suite", suites: [] },
		});

		expect(preferences.suiteLibrary.suites).toHaveLength(1);
		expect(preferences.suiteLibrary.suites[0].id).toBe(DEFAULT_PET_SUITE_ID);
		expect(preferences.suiteLibrary.suites[0].galleryItems).toContainEqual({
			id: "gallery-orphan-library",
			name: "Quiet idle",
			originalImageName: "Quiet idle",
			userImageName: "",
			src: "data:image/png;base64,orphan",
			suiteId: DEFAULT_PET_SUITE_ID,
		});
	});

	it("does not reassign unlabeled top-level items once a suite library exists", () => {
		const preferences = sanitizePetPreferences({
			galleryItems: [
				{
					id: "leaked-avatar",
					name: "Avatar",
					src: "data:image/png;base64,leaked",
				},
			],
			suiteLibrary: {
				activeSuiteId: "other-suite",
				suites: [
					{
						id: "other-suite",
						name: "Other pet",
						galleryItems: [],
					},
				],
			},
		});

		expect(
			preferences.suiteLibrary.suites.some((suite) =>
				suite.galleryItems.some((item) => item.id === "leaked-avatar"),
			),
		).toBe(false);
		expect(preferences.suiteLibrary.suites[0].galleryItems).toEqual([]);
	});

	it("keeps suite gallery membership and ownership stable across repeated sanitize", () => {
		const base = sanitizePetPreferences({});
		const baseSuite = base.suiteLibrary.suites[0];
		const fixture = {
			...base,
			suiteLibrary: {
				activeSuiteId: baseSuite.id,
				suites: [
					{
						...baseSuite,
						galleryItems: [
							{
								id: "user:upload/avatar-history",
								assetRef: { type: "user" as const, assetId: "user:upload/avatar-history" },
								assetId: "user:upload/avatar-history",
								name: "Avatar",
								originalImageName: "avatar.png",
								userImageName: "",
								src: "data:image/png;base64,history",
							},
						],
					},
				],
			},
		};

		const once = sanitizePetPreferences(fixture);
		expect(once.suiteLibrary.suites[0].galleryItems).toEqual([
			{
				id: "user:upload/avatar-history",
				assetRef: { type: "user", assetId: "user:upload/avatar-history" },
				assetId: "user:upload/avatar-history",
				name: "Avatar",
				originalImageName: "avatar.png",
				userImageName: "",
				src: "data:image/png;base64,history",
				suiteId: baseSuite.id,
			},
		]);

		const twice = sanitizePetPreferences(once);
		expect(twice.suiteLibrary.suites[0].galleryItems).toEqual(once.suiteLibrary.suites[0].galleryItems);
		expect(twice.galleryItems).toEqual(once.galleryItems);
		expect(twice.localAppState.galleryItems).toEqual(once.localAppState.galleryItems);
	});

	it("rejects unsafe persisted image sources", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				appearanceSources: {
					idle: "javascript:alert(1)",
					working: "file:///Users/example/private.png",
					"free-activity": "data:text/html;base64,PHNjcmlwdD4=",
				},
				galleryItems: [
					{
						id: "unsafe-http",
						name: "Remote",
						src: "https://example.com/pet.png",
					},
					{
						id: "unsafe-data",
						name: "HTML",
						src: "data:text/html;base64,PHNjcmlwdD4=",
					},
					{
						id: "safe-data",
						name: "Image",
						src: "data:image/png;base64,abc",
					},
				],
			}),
		);

		const preferences = loadPetPreferences(storage);

		expect(preferences.appearanceSources).toEqual({});
		expect(preferences.galleryItems).toEqual([
			{
				id: "safe-data",
				name: "Image",
				originalImageName: "Image",
				userImageName: "",
				src: "data:image/png;base64,abc",
				suiteId: DEFAULT_PET_SUITE_ID,
			},
		]);
	});

	it("drops retired bundled default image overrides so refreshed system defaults can apply", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				appearanceSources: {
					idle: "/src/assets/pet-gallery-qxiaowu-idle.webp",
					working: "/assets/pet-working-abc123.webp",
					"free-activity": "/src/assets/pet-xiaoz-rest-phone.webp",
				},
			}),
		);

		expect(loadPetPreferences(storage).appearanceSources).toEqual({
			"free-activity": "/src/assets/pet-xiaoz-rest-phone.webp",
		});
	});

	it("sanitizes stable suite asset refs separately from runtime image sources", () => {
		const rawPreferences = {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				idle: "/runtime-idle.webp",
			},
			appearanceRefs: {
				idle: { type: "system", assetId: "default-pet/idle" },
				working: { type: "user", assetId: "user:upload/working" },
				"free-activity": { type: "user", assetId: "../private" },
				"feedback-shy": { type: "system", assetId: "" },
			},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		};

		const preferences = sanitizePetPreferences(rawPreferences);

		expect(preferences.appearanceSources).toEqual({
			idle: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
		});
		expect(preferences.appearanceRefs).toEqual({
			idle: { type: "system", assetId: "default-pet/idle" },
			working: { type: "user", assetId: "user:upload/working" },
		});
		expect(preferences.suiteLibrary.suites[0].appearanceRefs).toEqual({
			idle: { type: "system", assetId: "default-pet/idle" },
			working: { type: "user", assetId: "user:upload/working" },
		});
		expect(preferences.suiteLibrary.suites[0].appearanceSources).toEqual({
			idle: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
		});
	});

	it("resolves system suite asset refs into runtime image sources", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				idle: "/stale-built-output-idle.webp",
				working: "/user-working.webp",
			},
			appearanceRefs: {
				idle: { type: "system", assetId: "default-pet/idle" },
				"free-activity": { type: "system", assetId: "default-pet/rest-phone" },
				working: { type: "user", assetId: "user:upload/working" },
				"feedback-shy": { type: "system", assetId: "missing/system-asset" },
			},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		expect(preferences.appearanceSources).toEqual({
			idle: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
			"free-activity": "/src/assets/pet-xiaoz-rest-phone.webp",
			working: "/user-working.webp",
		});
		expect(preferences.suiteLibrary.suites[0].appearanceSources).toEqual({
			idle: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
			"free-activity": "/src/assets/pet-xiaoz-rest-phone.webp",
			working: "/user-working.webp",
		});
	});

	it("resolves installed user asset refs when an installed asset registry is provided", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			appearanceRefs: {
				idle: { type: "user", assetId: "user:upload/ganyu-idle" },
			},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			installedAssetRegistry: {
				"user:upload/ganyu-idle": {
					type: "user",
					assetId: "user:upload/ganyu-idle",
					src: "asset://ganyu-idle.webp",
					hitTestSrc: "asset://ganyu-idle.webp",
				},
			},
		});

		expect(preferences.appearanceSources).toEqual({
			idle: "asset://ganyu-idle.webp",
		});
		expect(preferences.suiteLibrary.suites[0].appearanceSources).toEqual({
			idle: "asset://ganyu-idle.webp",
		});
	});

	it("loads legacy stored preferences without actionEditor metadata", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				petScale: 1.5,
				restConfig: {
					...DEFAULT_PET_REST_CONFIG,
					idleRestDelayMs: 12_000,
					restDurationMs: 4_500,
				},
				appearanceSources: {
					working: "data:image/png;base64,abc",
				},
				dividerPercent: 35,
			}),
		);

		expect(loadPetPreferences(storage)).toMatchObject({
			petScale: 1.5,
			restConfig: {
				idleRestDelayMs: 12_000,
				idleRestDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
				restDurationMs: 4_500,
				restDurationJitterMs: DEFAULT_PET_REST_CONFIG.restDurationJitterMs,
			},
			appearanceSources: {
				working: "data:image/png;base64,abc",
			},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 35,
		});
	});

	it("loads and sanitizes created action groups from storage", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				createdActionGroups: [
					{
						id: "user-free-activity-1",
						name: "摸鱼伸展",
						stateGroupId: "free-activity",
						visualSlot: "free-activity",
						imageSrc: "data:image/png;base64,custom-rest",
						durationMs: 6400,
						selectedAppliedActionId: null,
					},
					{
						id: "",
						stateGroupId: "free-activity",
						visualSlot: "free-activity",
						durationMs: 7000,
						selectedAppliedActionId: "expression-pop",
					},
					{
						id: "missing-fields",
						stateGroupId: "free-activity",
					},
				],
			}),
		);

		expect((loadPetPreferences(storage) as { createdActionGroups: PetActionEditorCreatedActionGroupInput[] }).createdActionGroups).toEqual([
			{
				id: "user-free-activity-1",
				name: "摸鱼伸展",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				imageSrc: "data:image/png;base64,custom-rest",
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
		]);
	});

	it("loads stable asset refs for created action groups from storage", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				createdActionGroups: [
					{
						id: "user-free-activity-1",
						stateGroupId: "free-activity",
						visualSlot: "free-activity",
						assetRef: {
							type: "user",
							assetId: "user:imported/pkg-1/rest-phone",
						},
						imageSrc: "asset://local/imported/pkg-1/rest-phone.webp",
						durationMs: 6400,
						selectedAppliedActionId: null,
					},
				],
			}),
		);

		expect(loadPetPreferences(storage).createdActionGroups).toEqual([
			{
				id: "user-free-activity-1",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				assetRef: {
					type: "user",
					assetId: "user:imported/pkg-1/rest-phone",
				},
				imageSrc: "asset://local/imported/pkg-1/rest-phone.webp",
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
		]);
	});

	it("preserves cross-slot and missing template references for custom free-activity action groups", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				createdActionGroups: [
					{
						id: "user-rest-phone-panic",
						stateGroupId: "free-activity",
						visualSlot: "free-activity",
						durationMs: 7000,
						selectedAppliedActionId: "expression-angry-pop",
					},
					{
						id: "user-rest-phone-missing",
						stateGroupId: "free-activity",
						visualSlot: "free-activity",
						durationMs: 7000,
						selectedAppliedActionId: "missing-action",
					},
				],
			}),
		);

		expect(loadPetPreferences(storage).createdActionGroups).toEqual([
			{
				id: "user-rest-phone-panic",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				durationMs: 7000,
				selectedAppliedActionId: "expression-angry-pop",
			},
			{
				id: "user-rest-phone-missing",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				durationMs: 7000,
				selectedAppliedActionId: "missing-action",
			},
		]);
	});

	it("loads and sanitizes removed non-idle action editor action group ids from storage", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				removedActionEditorActionGroupIds: [
					"rest-phone",
					"idle",
					"rest-phone",
					"feedback-shy",
					"expression",
					"working",
					"missing-action-group",
					" rest-tiptoe ",
				],
			}),
		);

		expect(loadPetPreferences(storage).removedActionEditorActionGroupIds).toEqual([
			"rest-phone",
			"feedback-shy",
			"expression",
			"working",
			"rest-tiptoe",
		]);
	});

	it("seeds suite-owned action groups from legacy settings and removals", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				actionEditorActionGroupSettings: {
					working: {
						durationMs: 7_000,
						selectedAppliedActionId: "soft-breath",
					},
				},
				createdActionGroups: [
					{
						id: "user-rest-phone",
						name: "摸鱼动作",
						stateGroupId: "free-activity",
						visualSlot: "free-activity",
						durationMs: 6_400,
						selectedAppliedActionId: null,
					},
				],
				removedActionEditorActionGroupIds: ["feedback-shy"],
			}),
		);

		const preferences = loadPetPreferences(storage);

		expect(preferences.actionGroups?.map((group) => group.id)).toEqual([
			"idle",
			"rest-phone",
			"rest-tiptoe",
			"rest-popsicle",
			"user-rest-phone",
			"feedback-head-pat",
			"feedback-phone-call",
			"feedback-thinking",
			"expression",
			"expression-singing",
			"expression-crying",
			"expression-angry",
			"expression-happy",
			"expression-sleepy",
			"expression-smug",
			"expression-confused",
			"working",
		]);
		expect(preferences.actionGroups?.find((group) => group.id === "working")).toMatchObject({
			durationMs: 7_000,
			selectedAppliedActionId: "soft-breath",
		});
		expect(preferences.actionGroups?.find((group) => group.id === "user-rest-phone")).toMatchObject({
			source: "user",
		});
	});

	it("prefers stored suite-owned action groups over legacy removal overlays while backfilling new built-ins", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				actionGroups: [
					{
						id: "idle",
						stateGroupId: "idle",
						visualSlot: "idle",
						durationMs: 5_000,
						selectedAppliedActionId: null,
					},
					{
						id: "working",
						stateGroupId: "working",
						visualSlot: "working",
						durationMs: 8_000,
						selectedAppliedActionId: "soft-breath",
					},
				],
				removedActionEditorActionGroupIds: ["working"],
			}),
		);

		const preferences = loadPetPreferences(storage);

		expect(preferences.actionGroups?.map((group) => group.id)).toEqual([
			"idle",
			"feedback-thinking",
			"working",
		]);
	});

	it("migrates old thinking presence bindings to the dedicated thinking feedback group", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				actionGroups: [
					{
						id: "idle",
						stateGroupId: "idle",
						visualSlot: "idle",
						durationMs: 5_000,
						selectedAppliedActionId: null,
					},
					{
						id: "expression-confused",
						stateGroupId: "expression",
						visualSlot: "expression-confused",
						durationMs: 5_000,
						selectedAppliedActionId: null,
					},
				],
				triggerBindings: {
					...DEFAULT_PET_TRIGGER_BINDINGS,
					"ai.presence.thinking": "expression-confused",
				},
			}),
		);

		const preferences = loadPetPreferences(storage);

		expect(preferences.actionGroups?.map((group) => group.id)).toEqual([
			"idle",
			"feedback-thinking",
			"expression-confused",
		]);
		expect(preferences.triggerBindings["ai.presence.thinking"]).toBe("feedback-thinking");
	});

	it("keeps an explicit thinking presence binding once the thinking group already exists", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				actionGroups: [
					{
						id: "idle",
						stateGroupId: "idle",
						visualSlot: "idle",
						durationMs: 5_000,
						selectedAppliedActionId: null,
					},
					{
						id: "feedback-thinking",
						stateGroupId: "user-feedback",
						visualSlot: "feedback-thinking",
						durationMs: 5_000,
						selectedAppliedActionId: null,
					},
					{
						id: "expression-confused",
						stateGroupId: "expression",
						visualSlot: "expression-confused",
						durationMs: 5_000,
						selectedAppliedActionId: null,
					},
				],
				triggerBindings: {
					...DEFAULT_PET_TRIGGER_BINDINGS,
					"ai.presence.thinking": "expression-confused",
				},
			}),
		);

		expect(loadPetPreferences(storage).triggerBindings["ai.presence.thinking"]).toBe("expression-confused");
	});

	it("migrates legacy sway actionEditor settings to selected applied action ids", () => {
		const storage = createStorageStub();

		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				actionEditorActionGroupSettings: {
					"free-activity": {
						durationMs: 6500,
						actionType: "sway",
					},
				},
			}),
		);

		expect(loadPetPreferences(storage).actionEditorActionGroupSettings["free-activity"]).toEqual({
			durationMs: 6500,
			selectedAppliedActionId: "expression-angry-pop",
		});
	});

	it("preserves missing stored applied action references for registry diagnostics", () => {
		const storage = createStorageStub();

		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				actionEditorActionGroupSettings: {
					"feedback-shy": {
						durationMs: 7000,
						selectedAppliedActionId: "missing-action",
					},
				},
			}),
		);

		expect(loadPetPreferences(storage).actionEditorActionGroupSettings["feedback-shy"]).toEqual({
			durationMs: 7000,
			selectedAppliedActionId: "missing-action",
		});
	});

	it("preserves missing working template references instead of substituting the slot default", () => {
		const storage = createStorageStub();

		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				actionEditorActionGroupSettings: {
					working: {
						durationMs: 7_000,
						selectedAppliedActionId: "missing-action",
					},
				},
			}),
		);

		expect(loadPetPreferences(storage).actionEditorActionGroupSettings.working).toEqual({
			durationMs: 7_000,
			selectedAppliedActionId: "missing-action",
		});
	});

	it("keeps soft-breath as a valid stored selected applied action id for non-idle groups", () => {
		const storage = createStorageStub();

		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				actionEditorActionGroupSettings: {
					working: {
						durationMs: 7_000,
						selectedAppliedActionId: "soft-breath",
					},
				},
			}),
		);

		expect(loadPetPreferences(storage).actionEditorActionGroupSettings.working).toEqual({
			durationMs: 7_000,
			selectedAppliedActionId: "soft-breath",
		});
	});

	it("loads expression action editor settings and appearance overrides", () => {
		const storage = createStorageStub();

		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				appearanceSources: {
					expression: "data:image/webp;base64,expression",
				},
				actionEditorActionGroupSettings: {
					expression: {
						durationMs: 500,
						selectedAppliedActionId: "expression-pop",
					},
				},
			}),
		);

		expect(loadPetPreferences(storage)).toMatchObject({
			appearanceSources: {
				expression: "data:image/webp;base64,expression",
			},
			actionEditorActionGroupSettings: {
				expression: {
					durationMs: 900,
					selectedAppliedActionId: "expression-pop",
				},
			},
		});
	});

	it("clamps actionEditor action duration to the selected action required motion duration", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: undefined,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 500,
					selectedAppliedActionId: "expression-pop",
				},
			},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		expect(preferences.actionEditorActionGroupSettings["free-activity"]).toEqual({
			durationMs: 900,
			selectedAppliedActionId: "expression-pop",
		});
	});

	it("clamps created action group duration to the selected action required motion duration", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: undefined,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "custom-tiptoe",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 500,
					selectedAppliedActionId: "expression-pop",
				},
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		expect(preferences.createdActionGroups).toEqual([
			{
				id: "custom-tiptoe",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				durationMs: 900,
				selectedAppliedActionId: "expression-pop",
			},
		]);
	});

	it("saves legacy preference payloads without actionEditor metadata as empty settings", () => {
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
						restConfig: {
							...DEFAULT_PET_REST_CONFIG,
							restDurationMs: DEFAULT_PET_REST_CONFIG.restDurationMs,
						},
						schedulerConfig: {
							...DEFAULT_PET_SCHEDULER_CONFIG,
							freeActivityDelayMs: 12_000,
						},
			appearanceSources: {
				idle: "data:image/png;base64,legacy-idle",
			},
			dividerPercent: 50,
		});

		expect(Object.keys(loadPetPreferences(storage).suiteLibrary.suites[0].clips!).sort())
			.toEqual(["butterfly", "ice", "look", "phone", "sleep", "stretch"]);
		expect(loadPetPreferences(storage)).toMatchObject({
			appearanceSources: {
				idle: "data:image/png;base64,legacy-idle",
			},
			appearanceRefs: {
				working: { type: "system", assetId: DEFAULT_SYSTEM_ASSET_IDS.working },
			},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [{ id: "xiaoz-sleep" }, { id: "xiaoz-stretch" }, { id: "xiaoz-butterfly" }, { id: "xiaoz-hover" }],
			galleryItems: createDefaultSystemSuiteGalleryItems(),
			gallerySystemItemNames: {},
		});
	});

	it("preserves existing created action groups when saving unrelated preferences", () => {
		const storage = createStorageStub();
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				createdActionGroups: [
					{
						id: "user-free-activity-1",
						stateGroupId: "free-activity",
						visualSlot: "free-activity",
						durationMs: 6400,
						selectedAppliedActionId: null,
					},
				],
			}),
		);

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		expect((loadPetPreferences(storage) as { createdActionGroups: PetActionEditorCreatedActionGroupInput[] }).createdActionGroups).toEqual([
			{
				id: "user-free-activity-1",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
		]);
	});

	it("saves created action groups alongside the rest of the preference payload", () => {
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-free-activity-2",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 5200,
					selectedAppliedActionId: "expression-pop",
				},
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		expect(JSON.parse(storage.getItem(PREFERENCES_KEY) ?? "{}")).toMatchObject({
			createdActionGroups: [
				{
					id: "user-free-activity-2",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 5200,
					selectedAppliedActionId: "expression-pop",
				},
			],
		});
	});

	it("keeps actionEditor action group settings slot-keyed on disk in phase 1", () => {
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "expression-angry-pop",
				},
			},
			dividerPercent: 50,
		});

		expect(JSON.parse(storage.getItem(PREFERENCES_KEY) ?? "{}"))
			.toMatchObject({
			actionEditorActionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "expression-angry-pop",
				},
			},
		});
	});

	it("saves and reloads a valid divider percentage", () => {
		const storage = createStorageStub();
		savePetPreferences(storage, {
			petScale: 1.25,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			appearanceSources: {
				working: "data:image/png;base64,abc",
			},
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 6500.2,
					selectedAppliedActionId: null,
				},
				working: {
					durationMs: 999_999,
					selectedAppliedActionId: null,
				},
				"feedback-phone-call": {
					durationMs: 2500,
					selectedAppliedActionId: "double-take",
				},
			},
			galleryItems: [
				{
					id: "gallery-saved",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "休息室待机",
					src: "data:image/png;base64,gallery-saved",
				},
				{
					id: "gallery-fallback-name",
					name: "",
					originalImageName: "",
					userImageName: "",
					src: "data:image/png;base64,gallery-fallback",
				},
			],
			dividerPercent: 35,
		});

			expect(JSON.parse(storage.getItem(PREFERENCES_KEY) ?? "{}"))
			.toMatchObject({
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 6500,
					selectedAppliedActionId: null,
				},
				working: {
					durationMs: 20_000,
					selectedAppliedActionId: null,
				},
				"feedback-phone-call": {
					durationMs: 2500,
					selectedAppliedActionId: "double-take",
				},
			},
				galleryItems: [
					{
						id: "gallery-saved",
						name: "Quiet idle",
						originalImageName: "quiet-idle.png",
						userImageName: "休息室待机",
						src: "data:image/png;base64,gallery-saved",
					},
					{
						id: "gallery-fallback-name",
						name: "Uploaded image",
						originalImageName: "Uploaded image",
					userImageName: "",
					src: "data:image/png;base64,gallery-fallback",
				},
			],
			gallerySystemItemNames: {},
		});

		expect(loadPetPreferences(storage)).toMatchObject({
			petScale: 1.25,
			restConfig: {
				idleRestDelayMs: 12_000,
				idleRestDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
				restDurationMs: DEFAULT_PET_REST_CONFIG.restDurationMs,
				restDurationJitterMs: DEFAULT_PET_REST_CONFIG.restDurationJitterMs,
			},
			appearanceSources: {
				working: "data:image/png;base64,abc",
			},
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 6500,
					selectedAppliedActionId: null,
				},
				working: {
					durationMs: 20_000,
					selectedAppliedActionId: null,
				},
				"feedback-phone-call": {
					durationMs: 2500,
					selectedAppliedActionId: "double-take",
				},
			},
			createdActionGroups: [{ id: "xiaoz-sleep" }, { id: "xiaoz-stretch" }, { id: "xiaoz-butterfly" }, { id: "xiaoz-hover" }],
			galleryItems: [
				{
					id: "gallery-saved",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "休息室待机",
					src: "data:image/png;base64,gallery-saved",
				},
				{
					id: "gallery-fallback-name",
					name: "Uploaded image",
					originalImageName: "Uploaded image",
					userImageName: "",
					src: "data:image/png;base64,gallery-fallback",
				},
			],
			gallerySystemItemNames: {},
			dividerPercent: 35,
		});
	});

	it("exports only the active suite into a portable package", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1.5,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [
				{
					id: "gallery-local-only",
					name: "Local only",
					originalImageName: "local.png",
					userImageName: "本机图库",
					src: "data:image/png;base64,local",
				},
			],
			gallerySystemItemNames: {
				idle: "本机默认名",
			},
			dividerPercent: 35,
			suiteLibrary: {
				activeSuiteId: "suite-b",
				suites: [
					{
						id: "suite-a",
						name: "Suite A",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: "/suite-a-idle.webp",
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
					{
						id: "suite-b",
						name: "Suite B",
						restConfig: {
							...DEFAULT_PET_REST_CONFIG,
							idleRestDelayMs: 12_000,
							restDurationMs: 4_500,
						},
						schedulerConfig: {
							...DEFAULT_PET_SCHEDULER_CONFIG,
							freeActivityDelayMs: 12_000,
						},
						appearanceSources: {
							working: "data:image/png;base64,suite-b-working",
						},
						actionEditorActionGroupSettings: {
							working: {
								durationMs: 6_500,
								selectedAppliedActionId: null,
							},
						},
						createdActionGroups: [
							{
								id: "created-1",
								stateGroupId: "free-activity",
								visualSlot: "free-activity",
								durationMs: 6_400,
								selectedAppliedActionId: null,
							},
						],
					},
				],
			},
			localAppState: {
				petScale: 1.5,
				galleryItems: [],
				gallerySystemItemNames: {},
				dividerPercent: 35,
			},
		});

		expect(exportActivePetSuitePackage(preferences)).toEqual({
			format: "zpet",
			version: 3,
			metadata: {
				id: "suite-b",
				name: "Suite B",
				author: "",
				version: "",
				description: "",
			},
			suite: expect.objectContaining({
				name: "Suite B",
				provenance: {
					type: "user",
				},
				schedulerConfig: {
					...DEFAULT_PET_SCHEDULER_CONFIG,
					freeActivityDelayMs: 12_000,
				},
				appearanceSources: {
					working: "data:image/png;base64,suite-b-working",
				},
				appearanceRefs: {},
				actionGroups: expect.arrayContaining([
					expect.objectContaining({ id: "idle" }),
					expect.objectContaining({ id: "created-1", source: "user" }),
					expect.objectContaining({ id: "working", durationMs: 6_500 }),
				]),
				createdActionGroups: [
					{
						id: "created-1",
						stateGroupId: "free-activity",
						visualSlot: "free-activity",
						durationMs: 6_400,
						selectedAppliedActionId: null,
					},
				],
				actionGroupMaterialPools: [],
				removedActionEditorActionGroupIds: [],
				triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
				galleryItems: [],
			}),
		});
	});

	it("exports and imports action group material pools", () => {
		const preferences = sanitizePetPreferences({
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			actionGroupMaterialPools: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-custom",
				suites: [
					{
						id: "suite-custom",
						name: "Custom Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						actionGroupMaterialPools: [
							{
								actionGroupId: "rest-popsicle",
								coverAssetRef: { type: "user", assetId: "user:upload/popsicle-a" },
								materialRefs: [
									{
										assetRef: { type: "user", assetId: "user:upload/popsicle-a" },
										enabled: true,
										label: "雪糕 A",
									},
									{
										assetRef: { type: "system", assetId: "default-pet/rest-popsicle" },
										enabled: false,
									},
								],
							},
						],
						galleryItems: [],
					},
				],
			},
		});

		const suitePackage = exportActivePetSuitePackage(preferences);

		expect(suitePackage.suite.actionGroupMaterialPools).toEqual([
			{
				actionGroupId: "rest-popsicle",
				coverAssetRef: { type: "user", assetId: "user:upload/popsicle-a" },
				materialRefs: [
					{
						assetRef: { type: "user", assetId: "user:upload/popsicle-a" },
						enabled: true,
						label: "雪糕 A",
					},
					{
						assetRef: { type: "system", assetId: "default-pet/rest-popsicle" },
						enabled: false,
					},
				],
			},
		]);

		const imported = importPetSuitePackage(sanitizePetPreferences({}), suitePackage);

		expect(imported?.suiteLibrary.suites[1].actionGroupMaterialPools?.find((pool) => pool.actionGroupId === 'rest-popsicle')).toMatchObject(
			suitePackage.suite.actionGroupMaterialPools?.[0] ?? {},
		);
	});

	it("exports the active suite stable asset refs without local app state", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1.5,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 35,
			suiteLibrary: {
				activeSuiteId: "suite-b",
				suites: [
					{
						id: "suite-a",
						name: "Suite A",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: "/suite-a-idle.webp",
						},
						appearanceRefs: {
							idle: { type: "system", assetId: "default-pet/idle" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
					{
						id: "suite-b",
						name: "Suite B",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							working: "/suite-b-working.webp",
						},
						appearanceRefs: {
							working: { type: "user", assetId: "user:upload/working" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
				],
			},
			localAppState: {
				petScale: 1.5,
				galleryItems: [],
				gallerySystemItemNames: {},
				dividerPercent: 35,
			},
		});

		expect(exportActivePetSuitePackage(preferences).suite).toMatchObject({
			name: "Suite B",
			appearanceSources: {
				working: "/suite-b-working.webp",
			},
			appearanceRefs: {
				working: { type: "user", assetId: "user:upload/working" },
			},
		});
	});

	it("exports and imports portable suite gallery membership", () => {
		const preferences = sanitizePetPreferences({
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-custom",
				suites: [
					{
						id: "suite-custom",
						name: "Custom Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "candidate-smile",
								assetId: "user:upload/smile",
								name: "Smile candidate",
								originalImageName: "smile.webp",
								userImageName: "微笑",
								src: "asset://local/uploads/smile.webp",
								suiteId: "suite-custom",
							},
						],
					},
				],
			},
		});

		const suitePackage = exportActivePetSuitePackage(preferences);

		expect(suitePackage.suite.galleryItems).toEqual([
			expect.objectContaining({
				id: "candidate-smile",
				assetId: "user:upload/smile",
				suiteId: "suite-custom",
			}),
		]);

		const imported = importPetSuitePackage(sanitizePetPreferences({}), suitePackage);

		expect(imported?.suiteLibrary.suites[1].galleryItems).toEqual([
			expect.objectContaining({
				id: "candidate-smile",
				assetId: "user:upload/smile",
			}),
		]);
	});

	it("imports a portable suite package as a new inactive local suite", () => {
		const preferences = sanitizePetPreferences({
			freeActivityIntervalSeconds: 60,
			freeActivityClipsEnabled: false,
			petScale: 1.25,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 35,
		});

		const imported = importPetSuitePackage(preferences, {
			format: "zpet",
			version: 3,
			suite: {
				name: "  Imported Pet  ",
				restConfig: {
					...DEFAULT_PET_REST_CONFIG,
					idleRestDelayMs: 15_000,
					restDurationMs: 6_000,
				},
				appearanceSources: {
					idle: "javascript:alert(1)",
					working: "/imported-working.webp",
				},
				actionEditorActionGroupSettings: {
					working: {
						durationMs: 6_500,
						selectedAppliedActionId: null,
					},
				},
				createdActionGroups: [],
			},
		});

		expect(imported).not.toBeNull();
		expect(imported?.freeActivityIntervalSeconds).toBe(60);
		expect(imported?.freeActivityClipsEnabled).toBe(false);
		expect(imported?.suiteLibrary.activeSuiteId).toBe(DEFAULT_PET_SUITE_ID);
		expect(imported?.suiteLibrary.suites).toHaveLength(2);
		expect(imported?.suiteLibrary.suites[1]).toMatchObject({
			id: "suite-1",
			name: "Imported Pet",
			provenance: {
				type: "imported",
			},
			schedulerConfig: {
				...DEFAULT_PET_SCHEDULER_CONFIG,
				freeActivityDelayMs: 15_000,
			},
			appearanceSources: {
				working: "/imported-working.webp",
			},
			actionEditorActionGroupSettings: {
				working: {
					durationMs: 6_500,
					selectedAppliedActionId: null,
				},
			},
		});
		expect(imported?.petScale).toBe(1.25);
		expect(imported?.dividerPercent).toBe(35);
	});

	it("renames duplicate suite imports with a Windows-style duplicate index", () => {
		const preferences = sanitizePetPreferences({
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-whale",
				suites: [
					{
						id: "suite-whale",
						name: "鲸鱼娘",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
				],
			},
		});

		const whalePackage = {
			format: "zpet",
			version: 3,
			suite: {
				name: "鲸鱼娘",
				restConfig: DEFAULT_PET_REST_CONFIG,
				appearanceSources: {},
				actionEditorActionGroupSettings: {},
				createdActionGroups: [],
			},
		} as const;

		const firstImport = importPetSuitePackage(preferences, whalePackage);
		expect(firstImport?.suiteLibrary.suites.map((suite) => suite.name)).toEqual([
			"鲸鱼娘",
			"鲸鱼娘（1）",
		]);

		const secondImport = importPetSuitePackage(firstImport!, whalePackage);
		expect(secondImport?.suiteLibrary.suites.map((suite) => suite.name)).toEqual([
			"鲸鱼娘",
			"鲸鱼娘（1）",
			"鲸鱼娘（2）",
		]);

		// Re-importing a package that already carries a duplicate suffix
		// increments from the stripped base name instead of nesting suffixes.
		const suffixedImport = importPetSuitePackage(secondImport!, {
			...whalePackage,
			suite: { ...whalePackage.suite, name: "鲸鱼娘（1）" },
		});
		expect(suffixedImport?.suiteLibrary.suites.map((suite) => suite.name)).toEqual([
			"鲸鱼娘",
			"鲸鱼娘（1）",
			"鲸鱼娘（2）",
			"鲸鱼娘（3）",
		]);
	});

	it("exports suite-scoped AI persona but does not trust imported persona by default", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: DEFAULT_PET_SUITE_ID,
				suites: [
					{
						id: DEFAULT_PET_SUITE_ID,
						name: "Persona Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						aiPersona: {
							identity: { name: "小火花" },
							soul: { personality: "温柔" },
							speechStyle: { tone: "元气" },
						},
					},
				],
			},
		});

		const suitePackage = exportActivePetSuitePackage(preferences);
		const imported = importPetSuitePackage(loadPetPreferences(createStorageStub()), suitePackage);

		expect(suitePackage.suite.aiPersona).toMatchObject({
			identity: { name: "小火花" },
			soul: { personality: "温柔" },
			speechStyle: { tone: "元气" },
		});
		expect(imported?.suiteLibrary.suites[1]).not.toHaveProperty("aiPersona");
	});

	it("can explicitly trust imported suite persona for controlled imports", () => {
		const preferences = loadPetPreferences(createStorageStub());
		const imported = importPetSuitePackage(preferences, {
			format: "zpet",
			version: 3,
			suite: {
				name: "Persona Pet",
				restConfig: DEFAULT_PET_REST_CONFIG,
				appearanceSources: {},
				actionEditorActionGroupSettings: {},
				createdActionGroups: [],
				aiPersona: {
					identity: { name: "小火花" },
					soul: { personality: "温柔" },
					speechStyle: { tone: "元气" },
				},
			},
		}, { trustImportedPersona: true });

		expect(imported?.suiteLibrary.suites[1]?.aiPersona).toMatchObject({
			identity: { name: "小火花" },
			soul: { personality: "温柔" },
			speechStyle: { tone: "元气" },
		});
	});

	it("does not migrate the private persona memory summary when trusting imported suite persona", () => {
		const preferences = loadPetPreferences(createStorageStub());
		const imported = importPetSuitePackage(preferences, {
			format: "zpet",
			version: 3,
			suite: {
				name: "Persona Pet",
				restConfig: DEFAULT_PET_REST_CONFIG,
				appearanceSources: {},
				actionEditorActionGroupSettings: {},
				createdActionGroups: [],
				aiPersona: {
					identity: { name: "小火花" },
					soul: { personality: "温柔" },
					speechStyle: { tone: "元气" },
					memorySummary: "主人喜欢在深夜被提醒喝水。",
				},
			},
		}, { trustImportedPersona: true });

		expect(imported?.suiteLibrary.suites[1]?.aiPersona).toMatchObject({
			identity: { name: "小火花" },
			soul: { personality: "温柔" },
			speechStyle: { tone: "元气" },
		});
		expect(imported?.suiteLibrary.suites[1]?.aiPersona).not.toHaveProperty("memorySummary");
	});

	it("keeps the suite knowledge skill in the portable export but only imports it when trusted", () => {
		const preferences = sanitizePetPreferences({
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 35,
			suiteLibrary: {
				activeSuiteId: "suite-lore",
				suites: [
					{
						id: "suite-lore",
						name: "Lore Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						knowledgeSkill: {
							schemaVersion: 1,
							kind: "lore",
							text: "# 星穹列车\n\n流萤的虚构经历。",
							source: "作者手记",
						},
					},
				],
			},
		});

		const suitePackage = exportActivePetSuitePackage(preferences);
		expect(suitePackage.suite.knowledgeSkill).toEqual({
			schemaVersion: 1,
			kind: "lore",
			text: "# 星穹列车\n\n流萤的虚构经历。",
			source: "作者手记",
		});

		const untrusted = importPetSuitePackage(loadPetPreferences(createStorageStub()), suitePackage);
		expect(untrusted?.suiteLibrary.suites[1]).not.toHaveProperty("knowledgeSkill");

		const trusted = importPetSuitePackage(
			loadPetPreferences(createStorageStub()),
			suitePackage,
			{ trustImportedKnowledgeSkill: true },
		);
		expect(trusted?.suiteLibrary.suites[1]?.knowledgeSkill).toEqual({
			schemaVersion: 1,
			kind: "lore",
			text: "# 星穹列车\n\n流萤的虚构经历。",
			source: "作者手记",
		});
	});

	it("imports stable asset refs from portable suite packages", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1.25,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 35,
		});

		const imported = importPetSuitePackage(preferences, {
			format: "zpet",
			version: 3,
			suite: {
				name: "Imported Refs",
				restConfig: DEFAULT_PET_REST_CONFIG,
				appearanceSources: {
					working: "/imported-working.webp",
				},
				appearanceRefs: {
					working: { type: "user", assetId: "user:imported/pack/working" },
					"free-activity": { type: "system", assetId: "default-pet/rest-phone" },
				},
				actionEditorActionGroupSettings: {},
				createdActionGroups: [],
			},
		});

		expect(imported?.suiteLibrary.suites[1]).toMatchObject({
			id: "suite-1",
			name: "Imported Refs",
			appearanceSources: {
				working: "/imported-working.webp",
			},
			appearanceRefs: {
				working: { type: "user", assetId: "user:imported/pack/working" },
				"free-activity": { type: "system", assetId: "default-pet/rest-phone" },
			},
		});
		expect(imported?.appearanceRefs).toEqual(createDefaultSystemSuiteAppearanceRefs());
	});

	it("fails safely for incompatible portable suite packages", () => {
		const preferences = loadPetPreferences(createStorageStub());

		expect(importPetSuitePackage(preferences, null)).toBeNull();
		expect(importPetSuitePackage(preferences, { format: "zpet", version: 999 })).toBeNull();
		expect(importPetSuitePackage(preferences, { format: "zpet", version: 2 })).toBeNull();
		expect(importPetSuitePackage(preferences, { format: "wrong", version: 1, suite: {} })).toBeNull();
		expect(preferences.suiteLibrary.suites).toHaveLength(1);
	});

	it("loads explicit actionGroupsV2 storage from legacy top-level input", () => {
		const storage = createStorageStub();
		storage.setItem(PREFERENCES_KEY, JSON.stringify({
			petScale: 1,
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			actionGroupsV2: {
				version: 2,
				groups: [
					{
						id: "feedback-shy",
						source: "system",
						lifecycle: { state: "active" },
						display: { name: "Shy" },
						behavior: {
							stateGroupId: "user-feedback",
							trigger: { triggerRef: "pet-click.body" },
							motion: { selectedAppliedActionId: null },
							duration: { type: "fixed", durationMs: 4321 },
							returnTarget: { type: "previous" },
						},
						visual: {
							slotRef: "feedback-shy",
							materialPool: {
								coverMaterialId: "mat_shy",
								materials: [
									{
										id: "mat_shy",
										assetRef: {
											type: "system",
											assetId: "default-pet/feedback-shy",
										},
										enabled: true,
									},
								],
							},
						},
					},
				],
			},
		}));

		const preferences = loadPetPreferences(storage);

		expect(preferences.actionGroupsV2).toEqual({
			version: 2,
			groups: [
				expect.objectContaining({
					id: "feedback-shy",
					behavior: expect.objectContaining({
						trigger: { triggerRef: "pet-click.body" },
						duration: { type: "fixed", durationMs: 4321 },
					}),
				}),
			],
		});
		expect(preferences.suiteLibrary.suites[0]?.actionGroupsV2).toEqual(
			preferences.actionGroupsV2,
		);
	});

	it("drops unsupported actionGroupsV2 versions instead of inferring by fields", () => {
		const preferences = sanitizePetPreferences({
			petScale: 1,
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			actionGroupsV2: {
				version: 3,
				groups: [],
			},
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		expect(preferences.actionGroupsV2).toBeUndefined();
		expect(preferences.suiteLibrary.suites[0]?.actionGroupsV2).toBeUndefined();
	});

	it("keeps canonical routes when a candidate contains routes without other suite fields", () => {
		const actionRoutes = {
			version: 1 as const,
			routes: [
				{
					id: "route:pet-click.body",
					trigger: { token: "pet-click.body" as const },
					selection: { type: "single" as const, actionGroupId: "feedback-shy" },
					completion: { type: "return" as const, target: "previous" as const },
				},
			],
		};
		const preferences = sanitizePetPreferences({ actionRoutes });

		expect(preferences.actionRoutes).toEqual(actionRoutes);
		expect(preferences.suiteLibrary.suites[0]?.actionRoutes).toEqual(actionRoutes);
	});

	it("writes actionGroupsV2 from legacy editing fields while preserving v1 compatibility fields", () => {
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			appearanceRefs: {
				"free-activity": { type: "system", assetId: "default-pet/rest-phone" },
			},
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 6400,
					selectedAppliedActionId: "soft-breath",
				},
			},
			createdActionGroups: [],
			actionGroupMaterialPools: [
				{
					actionGroupId: "rest-phone",
					coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
					materialRefs: [
						{
							assetRef: { type: "system", assetId: "default-pet/rest-phone" },
							enabled: true,
							label: "Phone",
						},
					],
				},
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		const preferences = loadPetPreferences(storage);
		const restPhoneV2 = preferences.actionGroupsV2?.groups.find(
			(group) => group.id === "rest-phone",
		);

		const materialId = restPhoneV2?.visual.materialPool.materials[0]?.id;
		expect(materialId).toBeTruthy();
		expect(restPhoneV2?.visual.materialPool.coverMaterialId).toBe(materialId);
		expect(preferences.actionGroupMaterialPools).toContainEqual({
			actionGroupId: "rest-phone",
			coverMaterialId: materialId,
			coverAssetRef: { type: "system", assetId: "default-pet/rest-phone" },
			materialRefs: [
				{
					materialId,
					assetRef: { type: "system", assetId: "default-pet/rest-phone" },
					clipRef: { id: "phone", enabled: true },
					enabled: true,
					label: "Phone",
				},
			],
		});
		expect(getDefaultMaterialAssetIds(preferences, "rest-popsicle")).toEqual([
			"default-pet/rest-popsicle",
			"bundled/xiaoz-rest-popsicle-2",
		]);
		expect(getDefaultMaterialAssetIds(preferences, "feedback-shy")).toEqual([
			"default-pet/feedback-shy",
			"bundled/xiaoz-feedback-shy-2",
			"bundled/xiaoz-feedback-shy-3",
		]);
		expect(preferences.actionGroupsV2?.version).toBe(2);
		expect(restPhoneV2).toMatchObject({
			behavior: {
				duration: { type: "fixed", durationMs: 6400 },
				motion: { selectedAppliedActionId: "soft-breath" },
			},
			visual: {
				materialPool: {
					materials: [
						{
							assetRef: { type: "system", assetId: "default-pet/rest-phone" },
							enabled: true,
							label: "Phone",
						},
					],
				},
			},
		});
		expect(preferences.suiteLibrary.suites[0]?.actionGroupsV2).toEqual(
			preferences.actionGroupsV2,
		);
	});
});
