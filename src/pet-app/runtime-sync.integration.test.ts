// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPetApp } from "../pet-app";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	cloneSuite,
	getActiveSuite,
	setActiveSuiteInPreferences,
	updateActiveSuite,
} from "../state/pet-preferences-service-state";
import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import {
	DEFAULT_PET_REST_CONFIG,
	PET_IDLE_REST_DELAY_JITTER_MS,
	PET_IDLE_REST_DELAY_MS,
	type PetRuntimeCommand,
} from "../runtime/pet-runtime-contract";
import {
	commitSandboxPreferencesFromAnotherWindow,
	createHitTesterSpy,
	createStaticFreeActivityPreferences,
	createStorageStub,
	createTestAppearance,
	createWindowControllerSpy,
	flushMicrotasks,
	getLastItem,
	seedSandboxPreferences,
	stubGlobalLocalStorage,
} from "./test-helpers";

const {
	createPetRuntimeMock,
	createPetRuntimeCallArgs,
	createPetRuntimeDispatches,
	createPetRuntimeImplementation,
} = vi.hoisted(() => ({
	createPetRuntimeMock: vi.fn(),
	createPetRuntimeCallArgs: [] as Array<Record<string, unknown>>,
	createPetRuntimeDispatches: [] as Array<unknown>,
	createPetRuntimeImplementation: {
		current: null as null | ((options: any) => any),
	},
}));

vi.mock("../runtime/pet-runtime", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../runtime/pet-runtime")>();

	createPetRuntimeImplementation.current = (options) => {
		createPetRuntimeCallArgs.push(options as Record<string, unknown>);

		const runtime = actual.createPetRuntime(options);
		return {
			...runtime,
			async dispatch(command: PetRuntimeCommand) {
				createPetRuntimeDispatches.push(command);
				return runtime.dispatch(command);
			},
				setRenderingActive(active: boolean) {
					runtime.setRenderingActive(active);
				},
		};
	};

	createPetRuntimeMock.mockImplementation(createPetRuntimeImplementation.current);

	return {
		...actual,
		createPetRuntime: createPetRuntimeMock,
	};
});

vi.mock("../shell/native-pet-surface-spike", () => ({
	attachNativePetSurfaceSpike: vi.fn(async (): Promise<unknown> => null),
	closeNativePetDcompSurfaceSpike: vi.fn(async () => ({})),
	isDcompNativePetSurfaceSpikeMode: () => false,
}));

describe("pet-app runtime sync", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.clearAllMocks();
		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1600,
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		if (createPetRuntimeImplementation.current) {
			createPetRuntimeMock.mockImplementation(
				createPetRuntimeImplementation.current,
			);
		}
		createPetRuntimeMock.mockClear();
		createPetRuntimeCallArgs.length = 0;
		createPetRuntimeDispatches.length = 0;
	});

	it("syncs appearance updates pushed from the external console storage", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		await seedSandboxPreferences(storage, createEditablePetPreferences());
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 5000,
				restDurationMs: 2500,
			},
			appearanceSources: {
				idle: "data:image/png;base64,custom-idle",
			},
		}));
		await flushMicrotasks(4);

		expect(
			root
				.querySelector<HTMLImageElement>(".pet-card__face--front .pet-image")
				?.getAttribute("src"),
		).toBe("data:image/png;base64,custom-idle");
	});

	it("applies a late installed asset to the mounted pet after same-revision reload", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		await seedSandboxPreferences(storage, createEditablePetPreferences({
			appearanceSources: { idle: "" },
			appearanceRefs: {
				idle: { type: "user", assetId: "user:upload/late-idle" },
			},
		}));
		const registry: InstalledAssetRegistry = {};
		let notifyLateResolution: (() => void | Promise<void>) | undefined;
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			installedAssetRegistry: registry,
			ensureInstalledAssetsForSuite: async (_suite, onLateResolution) => {
				notifyLateResolution = onLateResolution;
				return false;
			},
			windowController: createWindowControllerSpy(),
		});

		const frontImage = root.querySelector<HTMLImageElement>(
			".pet-card__face--front .pet-image",
		);
		expect(frontImage?.getAttribute("src")).not.toBe("asset://resolved-late-idle");
		registry["user:upload/late-idle"] = {
			type: "user",
			assetId: "user:upload/late-idle",
			src: "asset://resolved-late-idle",
			hitTestSrc: "asset://resolved-late-idle",
		};
		await notifyLateResolution?.();
		await flushMicrotasks(6);

		expect(frontImage?.getAttribute("src")).toBe("asset://resolved-late-idle");
	});

	it("keeps the last rapidly switched suite appearance on the mounted runtime", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		const sourceSuite = getActiveSuite(createEditablePetPreferences());
		const suiteA = {
			...cloneSuite(sourceSuite, { id: "suite-a", name: "Suite A" }),
			appearanceRefs: Object.fromEntries(Object.entries(sourceSuite.appearanceRefs)
				.filter(([slot]) => slot !== "idle")),
			appearanceSources: { idle: "data:image/png;base64,suite-a" },
		};
		const suiteB = {
			...cloneSuite(sourceSuite, { id: "suite-b", name: "Suite B" }),
			appearanceRefs: Object.fromEntries(Object.entries(sourceSuite.appearanceRefs)
				.filter(([slot]) => slot !== "idle")),
			appearanceSources: { idle: "data:image/png;base64,suite-b" },
		};
		await seedSandboxPreferences(storage, {
			petScale: 1,
			dividerPercent: 50,
			appearanceSources: suiteA.appearanceSources,
			suiteLibrary: { activeSuiteId: suiteA.id, suites: [suiteA, suiteB] },
		});
		const root = document.createElement("div");
		let suiteAssetResolutionCalls = 0;
		const releaseSuiteAssetResolution = new Map<string, () => void>();
		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			ensureInstalledAssetsForSuite: async (suite) => {
				suiteAssetResolutionCalls += 1;
				if (suiteAssetResolutionCalls === 1) return false;
				return new Promise<boolean>((resolve) => {
					releaseSuiteAssetResolution.set(suite.id, () => resolve(false));
				});
			},
			windowController: createWindowControllerSpy(),
		});
		expect(root.querySelector<HTMLImageElement>(".pet-card__face--front .pet-image")
			?.getAttribute("src")).toBe("data:image/png;base64,suite-a");

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) =>
			setActiveSuiteInPreferences(preferences, suiteB.id),
		);
		await flushMicrotasks(8);
		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) =>
			setActiveSuiteInPreferences(preferences, suiteA.id),
		);
		await flushMicrotasks(8);
		releaseSuiteAssetResolution.get(suiteB.id)?.();
		await flushMicrotasks(8);
		releaseSuiteAssetResolution.get(suiteA.id)?.();
		await flushMicrotasks(8);

		expect(root.querySelector<HTMLImageElement>(".pet-card__face--front .pet-image")
			?.getAttribute("src")).toBe("data:image/png;base64,suite-a");
		expect(getLastItem(createPetRuntimeDispatches)).toMatchObject({
			type: "commit-snapshot",
			snapshot: expect.objectContaining({
				appearance: expect.any(Object),
			}),
		});
	});

	it("uses the configured head-pat applied action after external preference reloads", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		await seedSandboxPreferences(storage, createEditablePetPreferences());
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const card = root.querySelector<HTMLElement>(".pet-card");
		const stage = root.querySelector<HTMLElement>(".pet-stage");

		if (!card || !stage) {
			throw new Error("Expected mounted pet stage to exist");
		}

		vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			actionEditorActionGroupSettings: {
				"feedback-head-pat": {
					durationMs: 5000,
					selectedAppliedActionId: "expression-pop",
				},
			},
		}));
		await flushMicrotasks(4);

		card.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 10 }));

		expect(stage.className).toBe("pet-stage pet--feedback-head-pat");
		expect(stage.dataset.petAppliedActionId).toBe("expression-pop");
		expect(stage.dataset.petEffectPresets).toBe("alert-pop scale-pulse");
		expect(stage.dataset.petPlaybackMode).toBe("once");
	});

	it("returns to idle when an external preference reload names a retired head-pat template", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		await seedSandboxPreferences(storage, createEditablePetPreferences());
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const card = root.querySelector<HTMLElement>(".pet-card");
		const stage = root.querySelector<HTMLElement>(".pet-stage");

		if (!card || !stage) {
			throw new Error("Expected mounted pet stage to exist");
		}

		vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		card.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 10 }));
		expect(stage.dataset.petAppliedActionId).toBe("happy-sway");

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			actionEditorActionGroupSettings: {
				"feedback-head-pat": {
					durationMs: 5000,
					selectedAppliedActionId: "notice-pop",
				},
			},
		}));
		await flushMicrotasks(4);

		expect(stage.className).toBe("pet-stage pet--idle");
		expect(stage.dataset.petAppliedActionId).toBeUndefined();

		await vi.advanceTimersByTimeAsync(5_000);
		expect(stage.className).toBe("pet-stage pet--idle");

		card.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 10 }));
		expect(stage.className).toBe("pet-stage pet--idle");
		expect(stage.dataset.petAppliedActionId).toBeUndefined();
		expect(stage.dataset.petEffectPresets).toBeUndefined();
		expect(stage.dataset.petPlaybackMode).toBeUndefined();

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			actionEditorActionGroupSettings: {
				"feedback-head-pat": {
					durationMs: 5000,
					selectedAppliedActionId: "expression-pop",
				},
			},
		}));
		await flushMicrotasks(4);
		card.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 10 }));
		expect(stage.dataset.petAppliedActionId).toBe("expression-pop");
		expect(stage.dataset.petEffectPresets).toBe("alert-pop scale-pulse");
		expect(stage.dataset.petPlaybackMode).toBe("once");
	});

	it("uses externally reloaded head-pat feedback durations without remounting", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		await seedSandboxPreferences(storage, createEditablePetPreferences());
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const card = root.querySelector<HTMLElement>(".pet-card");
		const stage = root.querySelector<HTMLElement>(".pet-stage");

		if (!card || !stage) {
			throw new Error("Expected mounted pet stage to exist");
		}

		vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			actionEditorActionGroupSettings: {
				"feedback-head-pat": {
					durationMs: 8_000,
					selectedAppliedActionId: null,
				},
			},
		}));
		await flushMicrotasks(4);

		card.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 10 }));
		expect(stage.className).toBe("pet-stage pet--feedback-head-pat");

		await vi.advanceTimersByTimeAsync(7_999);
		expect(stage.className).toBe("pet-stage pet--feedback-head-pat");

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe("pet-stage pet--idle");
	});

	it("uses externally reloaded rest-group durations without remounting", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		await seedSandboxPreferences(storage, createStaticFreeActivityPreferences());
		const root = document.createElement("div");
		vi.spyOn(Math, "random")
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0)
			.mockReturnValue(0.5);

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const stage = root.querySelector<HTMLElement>(".pet-stage");

		if (!stage) {
			throw new Error("Expected mounted pet stage to exist");
		}

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 2_500,
					selectedAppliedActionId: null,
				},
			},
		}));
		await flushMicrotasks(4);

		await vi.advanceTimersByTimeAsync(
			PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS,
		);
		expect(stage.className).toBe("pet-stage pet--free-activity");

		await vi.advanceTimersByTimeAsync(2_499);
		expect(stage.className).toBe("pet-stage pet--free-activity");

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe("pet-stage pet--idle");
	});

	it("keeps the current idle-to-rest countdown when external reloads only change rest-group durations", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		await seedSandboxPreferences(storage, createStaticFreeActivityPreferences());
		const root = document.createElement("div");
		vi.spyOn(Math, "random")
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0)
			.mockReturnValue(0.5);

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const stage = root.querySelector<HTMLElement>(".pet-stage");

		if (!stage) {
			throw new Error("Expected mounted pet stage to exist");
		}

		const idleFireDelayMs = PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS;
		const halfIdleDelayMs = Math.floor(idleFireDelayMs / 2);

		await vi.advanceTimersByTimeAsync(halfIdleDelayMs);

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 2_500,
					selectedAppliedActionId: null,
				},
			},
		}));
		await flushMicrotasks(4);

		await vi.advanceTimersByTimeAsync(idleFireDelayMs - halfIdleDelayMs - 1);
		expect(stage.className).toBe("pet-stage pet--idle");

		await vi.advanceTimersByTimeAsync(1);
  expect(stage.className).toBe("pet-stage pet--free-activity");

		await vi.advanceTimersByTimeAsync(2_499);
		expect(stage.className).toBe("pet-stage pet--free-activity");

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe("pet-stage pet--idle");
	});

	it("passes the prepared free-activity projection into runtime creation and preference updates", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		const root = document.createElement("div");

		await seedSandboxPreferences(storage, updateActiveSuite(createEditablePetPreferences(), {
			createdActionGroups: [
				{
					id: "user-rest-phone",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
		}));

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		expect(getLastItem(createPetRuntimeCallArgs)).toMatchObject({
			schedulerConfig: { freeActivityDelayMs: 10_000, freeActivityDelayJitterMs: 2_000 },
			freeActivityActionGroups: expect.arrayContaining([
				expect.objectContaining({ id: "user-rest-phone" }),
			]),
			availableActionGroupModes: expect.arrayContaining([
					"free-activity",
				"feedback-shy",
			]),
		});

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			createdActionGroups: [
				{
					id: "user-rest-phone-2",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 5200,
					selectedAppliedActionId: null,
				},
			],
		}));
		await flushMicrotasks(4);

		expect(createPetRuntimeDispatches).toContainEqual({
			type: "commit-snapshot",
			snapshot: expect.objectContaining({
				freeActivityActionGroups: expect.arrayContaining([
					expect.objectContaining({ id: "user-rest-phone-2" }),
				]),
				availableActionGroupModes: expect.arrayContaining([
					"free-activity",
					"feedback-shy",
				]),
			}),
		});
	});

	it("passes an empty free-activity array to runtime when every built-in group is removed", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);
		const root = document.createElement("div");

		await seedSandboxPreferences(storage, updateActiveSuite(createEditablePetPreferences(), {
			createdActionGroups: [],
			removedActionEditorActionGroupIds: [
				"rest-phone",
				"rest-tiptoe",
				"rest-popsicle",
			],
		}));

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		expect(getLastItem(createPetRuntimeCallArgs)).toMatchObject({
			freeActivityActionGroups: [],
			availableActionGroupModes: expect.not.arrayContaining([
				"rest-phone",
				"rest-tiptoe",
				"rest-popsicle",
			]),
		});
	});

	it("restores custom sprite replacements on remount from persisted preferences", async () => {
		const storage = createStorageStub();
		stubGlobalLocalStorage(storage);

		await seedSandboxPreferences(storage, createEditablePetPreferences({
			appearanceRefs: {},
			appearanceSources: {
				idle: "data:image/png;base64,custom-idle",
			},
		}));

		const remountRoot = document.createElement("div");
		await mountPetApp(remountRoot, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		expect(
			remountRoot
				.querySelector<HTMLImageElement>(".pet-card__face--front .pet-image")
				?.getAttribute("src"),
		).toBe("data:image/png;base64,custom-idle");
	});
});
