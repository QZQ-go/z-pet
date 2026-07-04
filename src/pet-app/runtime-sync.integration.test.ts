// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPetApp } from "../pet-app";
import {
	DEFAULT_PET_REST_CONFIG,
	PET_IDLE_REST_DELAY_JITTER_MS,
	PET_IDLE_REST_DELAY_MS,
	type PetRuntimeCommand,
} from "../runtime/pet-runtime-contract";
import { savePetPreferences } from "../state/pet-preferences";
import {
	createStorageStub,
	createTestAppearance,
	createWindowControllerSpy,
	flushMicrotasks,
	getLastItem,
} from "./test-helpers";

const {
	createPetRuntimeMock,
	createPetRuntimeCallArgs,
	createPetRuntimeDispatches,
	createPetRuntimeImplementation,
	attachNativePetSurfaceSpikeMock,
	readNativePetSurfaceSpikeSnapshotMock,
	closeNativePetSurfaceSpikeMock,
	closeNativePetDcompSurfaceSpikeMock,
	submitNativePetSurfaceFrameProjectionMock,
	submitNativePetSurfaceFlipFrameProjectionMock,
	shouldEnableNativePetSurfaceSpikeMock,
	shouldOwnHostVisibilityForNativePetSurfaceSpikeMock,
	runtimeSetRenderingActiveCalls,
} = vi.hoisted(() => ({
	createPetRuntimeMock: vi.fn(),
	createPetRuntimeCallArgs: [] as Array<Record<string, unknown>>,
	createPetRuntimeDispatches: [] as Array<unknown>,
	createPetRuntimeImplementation: {
		current: null as null | ((options: any) => any),
	},
	attachNativePetSurfaceSpikeMock: vi.fn(async (): Promise<unknown> => null),
	readNativePetSurfaceSpikeSnapshotMock: vi.fn(async () => ({
		supported: true,
		visible: true,
		x: 120,
		y: 180,
		width: 128,
		height: 128,
		frameCount: 1,
		alphaHitTestThreshold: 24,
	})),
	closeNativePetSurfaceSpikeMock: vi.fn(async () => ({})),
	closeNativePetDcompSurfaceSpikeMock: vi.fn(async () => ({})),
	submitNativePetSurfaceFrameProjectionMock: vi.fn(async () => ({})),
	submitNativePetSurfaceFlipFrameProjectionMock: vi.fn(async () => ({})),
	shouldEnableNativePetSurfaceSpikeMock: vi.fn(() => false),
	shouldOwnHostVisibilityForNativePetSurfaceSpikeMock: vi.fn(() => false),
	runtimeSetRenderingActiveCalls: [] as boolean[],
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
				runtimeSetRenderingActiveCalls.push(active);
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
	attachNativePetSurfaceSpike: attachNativePetSurfaceSpikeMock,
	closeNativePetSurfaceSpike: closeNativePetSurfaceSpikeMock,
	closeNativePetDcompSurfaceSpike: closeNativePetDcompSurfaceSpikeMock,
	readNativePetSurfaceSpikeSnapshot: readNativePetSurfaceSpikeSnapshotMock,
	submitNativePetSurfaceFrameProjection: submitNativePetSurfaceFrameProjectionMock,
	submitNativePetSurfaceFlipFrameProjection:
		submitNativePetSurfaceFlipFrameProjectionMock,
	shouldEnableNativePetSurfaceSpike: shouldEnableNativePetSurfaceSpikeMock,
	shouldOwnHostVisibilityForNativePetSurfaceSpike:
		shouldOwnHostVisibilityForNativePetSurfaceSpikeMock,
}));

vi.mock("./pet-renderer-backend", () => ({
	resolvePetRendererBackend: () =>
		shouldEnableNativePetSurfaceSpikeMock()
			? "windows-native-layered"
			: "webview",
	shouldSuppressInitialWindowRevealForPetRenderer: () =>
		shouldEnableNativePetSurfaceSpikeMock() &&
		shouldOwnHostVisibilityForNativePetSurfaceSpikeMock(),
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
		attachNativePetSurfaceSpikeMock.mockClear();
		closeNativePetSurfaceSpikeMock.mockClear();
		closeNativePetDcompSurfaceSpikeMock.mockClear();
		readNativePetSurfaceSpikeSnapshotMock.mockClear();
		submitNativePetSurfaceFrameProjectionMock.mockClear();
		shouldEnableNativePetSurfaceSpikeMock.mockReset();
		shouldEnableNativePetSurfaceSpikeMock.mockReturnValue(false);
		shouldOwnHostVisibilityForNativePetSurfaceSpikeMock.mockReset();
		shouldOwnHostVisibilityForNativePetSurfaceSpikeMock.mockReturnValue(false);
		runtimeSetRenderingActiveCalls.length = 0;
	});

	it("syncs appearance updates pushed from the external console storage", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 5000,
				restDurationMs: 2500,
			},
			appearanceSources: {
				idle: "data:image/png;base64,custom-idle",
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: "z-pet:preferences",
				newValue: storage.getItem("z-pet:preferences"),
			}),
		);
		await flushMicrotasks(4);

		expect(
			root
				.querySelector<HTMLImageElement>(".pet-card__face--front .pet-image")
				?.getAttribute("src"),
		).toBe("data:image/png;base64,custom-idle");
	});

	it("uses the configured head-pat applied action after external preference reloads", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		await mountPetApp(root, {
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

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-head-pat": {
					durationMs: 5000,
					selectedAppliedActionId: "notice-pop",
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: "z-pet:preferences",
				newValue: storage.getItem("z-pet:preferences"),
			}),
		);
		await flushMicrotasks(4);

		card.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 10 }));

		expect(stage.className).toBe("pet-stage pet--feedback-head-pat");
		expect(stage.dataset.petAppliedActionId).toBe("notice-pop");
		expect(stage.dataset.petEffectPresets).toBe("alert-pop translate-y-bob");
		expect(stage.dataset.petPlaybackMode).toBe("loop");
	});

	it("keeps the current head-pat applied action until the next entry after external preference reloads", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		await mountPetApp(root, {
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
		expect(stage.dataset.petAppliedActionId).toBe("peek-out");

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-head-pat": {
					durationMs: 5000,
					selectedAppliedActionId: "notice-pop",
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: "z-pet:preferences",
				newValue: storage.getItem("z-pet:preferences"),
			}),
		);
		await flushMicrotasks(4);

		expect(stage.className).toBe("pet-stage pet--feedback-head-pat");
		expect(stage.dataset.petAppliedActionId).toBe("peek-out");

		await vi.advanceTimersByTimeAsync(4_999);
		expect(stage.className).toBe("pet-stage pet--feedback-head-pat");

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe("pet-stage pet--idle");

		card.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 10 }));
		expect(stage.className).toBe("pet-stage pet--feedback-head-pat");
		expect(stage.dataset.petAppliedActionId).toBe("notice-pop");
	});

	it("uses externally reloaded head-pat feedback durations without remounting", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		await mountPetApp(root, {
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

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-head-pat": {
					durationMs: 8_000,
					selectedAppliedActionId: null,
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: "z-pet:preferences",
				newValue: storage.getItem("z-pet:preferences"),
			}),
		);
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
		const root = document.createElement("div");
		vi.spyOn(Math, "random")
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0.5);

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const stage = root.querySelector<HTMLElement>(".pet-stage");

		if (!stage) {
			throw new Error("Expected mounted pet stage to exist");
		}

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"rest-phone": {
					durationMs: 2_500,
					selectedAppliedActionId: null,
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: "z-pet:preferences",
				newValue: storage.getItem("z-pet:preferences"),
			}),
		);
		await flushMicrotasks(4);

		await vi.advanceTimersByTimeAsync(
			PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS,
		);
		expect(stage.className).toBe("pet-stage pet--rest-phone");

		await vi.advanceTimersByTimeAsync(2_499);
		expect(stage.className).toBe("pet-stage pet--rest-phone");

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe("pet-stage pet--idle");
	});

	it("keeps the current idle-to-rest countdown when external reloads only change rest-group durations", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");
		vi.spyOn(Math, "random")
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0.5);

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const stage = root.querySelector<HTMLElement>(".pet-stage");

		if (!stage) {
			throw new Error("Expected mounted pet stage to exist");
		}

		await vi.advanceTimersByTimeAsync(10_000);

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"rest-phone": {
					durationMs: 2_500,
					selectedAppliedActionId: null,
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: "z-pet:preferences",
				newValue: storage.getItem("z-pet:preferences"),
			}),
		);
		await flushMicrotasks(4);

		await vi.advanceTimersByTimeAsync(
			PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS - 10_001,
		);
		expect(stage.className).toBe("pet-stage pet--idle");

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe("pet-stage pet--rest-phone");

		await vi.advanceTimersByTimeAsync(2_499);
		expect(stage.className).toBe("pet-stage pet--rest-phone");

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe("pet-stage pet--idle");
	});

	it("passes the prepared free-activity projection into runtime creation and preference updates", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-rest-phone",
					stateGroupId: "free-activity",
					visualSlot: "rest-phone",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
			dividerPercent: 50,
		});

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		expect(getLastItem(createPetRuntimeCallArgs)).toMatchObject({
			freeActivityActionGroups: expect.arrayContaining([
				expect.objectContaining({ id: "user-rest-phone" }),
			]),
			availableActionGroupModes: expect.arrayContaining([
				"rest-phone",
				"feedback-shy",
			]),
		});

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-rest-phone-2",
					stateGroupId: "free-activity",
					visualSlot: "rest-tiptoe",
					durationMs: 5200,
					selectedAppliedActionId: null,
				},
			],
			dividerPercent: 50,
		});

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: "z-pet:preferences",
				newValue: storage.getItem("z-pet:preferences"),
			}),
		);
		await flushMicrotasks(4);

		expect(createPetRuntimeDispatches).toContainEqual({
			type: "update-free-activity-action-groups",
			freeActivityActionGroups: expect.arrayContaining([
				expect.objectContaining({ id: "user-rest-phone-2" }),
			]),
		});
		expect(createPetRuntimeDispatches).toContainEqual({
			type: "update-available-action-group-modes",
			availableActionGroupModes: expect.arrayContaining([
				"rest-tiptoe",
				"feedback-shy",
			]),
		});
	});

	it("passes an empty free-activity array to runtime when every built-in group is removed", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			removedActionEditorActionGroupIds: [
				"rest-phone",
				"rest-tiptoe",
				"rest-popsicle",
			],
			dividerPercent: 50,
		});

		await mountPetApp(root, {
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

	it("pauses WebView runtime rendering while the native renderer owns visibility", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		shouldEnableNativePetSurfaceSpikeMock.mockReturnValue(true);
		shouldOwnHostVisibilityForNativePetSurfaceSpikeMock.mockReturnValue(true);
		attachNativePetSurfaceSpikeMock.mockResolvedValue({
			supported: true,
			visible: true,
			frameCount: 1,
			width: 160,
			height: 220,
			x: 20,
			y: 30,
			currentFrameIndex: 0,
			rightClickCount: 0,
			lastError: null,
		});

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});
		await flushMicrotasks(6);

		await windowController.triggerVisibilityChange(true, { reason: "visible" });
		await flushMicrotasks(4);

		expect(runtimeSetRenderingActiveCalls).toContain(false);
		expect(runtimeSetRenderingActiveCalls).toContain(true);
		expect(runtimeSetRenderingActiveCalls.indexOf(false)).toBeLessThan(
			runtimeSetRenderingActiveCalls.lastIndexOf(true),
		);
		expect(closeNativePetSurfaceSpikeMock).toHaveBeenCalledOnce();
		expect(closeNativePetDcompSurfaceSpikeMock).toHaveBeenCalledOnce();
	});

	it("restores custom sprite replacements on remount from persisted preferences", async () => {
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				idle: "data:image/png;base64,custom-idle",
			},
			dividerPercent: 50,
		});

		const remountRoot = document.createElement("div");
		await mountPetApp(remountRoot, {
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
