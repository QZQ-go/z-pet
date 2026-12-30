// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPetApp, resolvePetLayoutContract } from "../pet-app";
import type { PetAssetGeometryResolver } from "../asset-store/pet-asset-geometry";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	DEFAULT_PET_REST_CONFIG,
	PET_IDLE_REST_DELAY_JITTER_MS,
	PET_IDLE_REST_DELAY_MS,
} from "../runtime/pet-runtime-contract";
import {
	commitSandboxPreferencesFromAnotherWindow,
	createHitTesterSpy,
	createStaticFreeActivityPreferences,
	createStorageStub,
	createTestAppearance,
	createWindowControllerSpy,
	enterResizeMode,
	flushMicrotasks,
	getLastItem,
	getResizeHandle,
	readSandboxPreferences,
	seedSandboxPreferences,
} from "./test-helpers";
import {
	PET_RESIZE_EDITOR_CANCEL_EVENT,
	type PetResizeEditorApplyPayload,
	type PetResizeEditorCancelPayload,
	type PetResizeEditorInitPayload,
	type PetResizeEditorReadyPayload,
} from "../resize-editor/events";
import type { OpenPetResizeEditorWindowOptions } from "../shell/pet-resize-editor-window";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";

const {
	listenMock,
	emitMock,
	resolveResizeEditorOverlayMetricsMock,
	openPetResizeEditorWindowMock,
	emitPetResizeEditorInitPayloadMock,
	closePetResizeEditorWindowMock,
	recordRendererDiagnosticMock,
} = vi.hoisted(() => ({
	listenMock: vi.fn(async () => vi.fn()),
	emitMock: vi.fn(async () => undefined),
	resolveResizeEditorOverlayMetricsMock: vi.fn(async () => ({
		originPhysicalPx: { x: 0, y: 0 },
		sizePhysicalPx: { width: 360, height: 480 },
		sizeLogicalPx: { width: 360, height: 480 },
		scaleFactor: 1,
		boundsKind: "work-area",
	})),
	openPetResizeEditorWindowMock: vi.fn(async () => ({
		originPhysicalPx: { x: 0, y: 0 },
		sizePhysicalPx: { width: 360, height: 480 },
		sizeLogicalPx: { width: 360, height: 480 },
		scaleFactor: 1,
		boundsKind: "work-area",
	})),
	emitPetResizeEditorInitPayloadMock: vi.fn(async () => undefined),
	closePetResizeEditorWindowMock: vi.fn(async () => undefined),
	recordRendererDiagnosticMock: vi.fn(),
}));

const getFirstResizeEditorOpenOptions = ():
	| OpenPetResizeEditorWindowOptions
	| undefined =>
	(openPetResizeEditorWindowMock.mock.calls as unknown as Array<
		[OpenPetResizeEditorWindowOptions]
	>)[0]?.[0];

const setListenMockImplementation = (
	implementation: (eventName: string, handler: unknown) => Promise<() => void>,
): void => {
	(
		listenMock as unknown as {
			mockImplementation(nextImplementation: typeof implementation): void;
		}
	).mockImplementation(implementation);
};

vi.mock("@tauri-apps/api/event", () => ({
	listen: listenMock,
	emit: emitMock,
}));

vi.mock("../shell/pet-chat-event-relay", () => ({
	listenAuthenticatedChatEvent: listenMock,
	emitAuthenticatedChatEvent: emitMock,
	cancelChatRuntimeHandoff: vi.fn(async () => undefined),
}));

vi.mock("../shell/pet-resize-editor-window", () => ({
	resolveResizeEditorOverlayMetrics: resolveResizeEditorOverlayMetricsMock,
	openPetResizeEditorWindow: openPetResizeEditorWindowMock,
	emitPetResizeEditorInitPayload: emitPetResizeEditorInitPayloadMock,
	closePetResizeEditorWindow: closePetResizeEditorWindowMock,
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

vi.mock("../shell/native-pet-surface-spike", () => ({
	attachNativePetSurfaceSpike: vi.fn(async (): Promise<unknown> => null),
	closeNativePetDcompSurfaceSpike: vi.fn(async () => ({})),
	isDcompNativePetSurfaceSpikeMode: () => false,
}));

describe("pet-app window layout", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		// jsdom 下 Node 实验 localStorage 缺少 getItem：legacy 候选采集需要可用桩。
		vi.stubGlobal("localStorage", createStorageStub());
		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1600,
		});
		listenMock.mockClear();
		emitMock.mockClear();
		resolveResizeEditorOverlayMetricsMock.mockClear();
		openPetResizeEditorWindowMock.mockClear();
		emitPetResizeEditorInitPayloadMock.mockClear();
		closePetResizeEditorWindowMock.mockClear();
		recordRendererDiagnosticMock.mockClear();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
	});

	it("restores the saved desktop pet window position after the initial layout sync", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
			localAppState: {
				petScale: 1,
				galleryItems: [],
				gallerySystemItemNames: {},
				dividerPercent: 50,
				petWindowPosition: { x: 240, y: -120 },
			},
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});
		await flushMicrotasks();

		expect(windowController.windowOperationCalls).toEqual([
			"sync-window-size",
			"set-window-position",
			"save-window-position",
			"show-window",
		]);
		expect(windowController.setWindowOuterPositionCalls).toEqual([
			{ x: 240, y: -120 },
		]);
		expect(windowController.saveWindowOuterPositionCalls).toEqual([
			{ x: 240, y: -120 },
		]);
		expect(windowController.showWindowCalls).toBe(1);
	});

	it("uses shell desktop pet window state over legacy positions before revealing the window", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		windowController.savedWindowOuterPosition = { x: 480, y: 180 };

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
			localAppState: {
				petScale: 1,
				galleryItems: [],
				gallerySystemItemNames: {},
				dividerPercent: 50,
				petWindowPosition: { x: 240, y: -120 },
			},
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});
		await flushMicrotasks();

		expect(windowController.windowOperationCalls).toEqual([
			"sync-window-size",
			"set-window-position",
			"save-window-position",
			"show-window",
		]);
		expect(windowController.loadSavedWindowOuterPositionCalls).toBe(1);
		expect(windowController.saveWindowOuterPositionCalls).toEqual([{ x: 480, y: 180 }]);
		expect(windowController.setWindowOuterPositionCalls).toEqual([
			{ x: 480, y: 180 },
		]);
	});

	it("ignores legacy desktop pet window positions outside the current screen before revealing", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		Object.defineProperty(window.screen, "availWidth", {
			configurable: true,
			value: 1440,
		});
		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 900,
		});

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
			localAppState: {
				petScale: 1,
				galleryItems: [],
				gallerySystemItemNames: {},
				dividerPercent: 50,
				petWindowPosition: { x: 1184, y: 2566 },
			},
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});
		await flushMicrotasks();

		expect(windowController.windowOperationCalls).toEqual([
			"sync-window-size",
			"set-window-position",
			"save-window-position",
			"show-window",
		]);
		expect(windowController.setWindowOuterPositionCalls).toEqual([
			{ x: 524, y: 194 },
		]);
		expect(windowController.saveWindowOuterPositionCalls).toEqual([
			{ x: 524, y: 194 },
		]);
		expect(windowController.centerWindowCalls).toBe(0);
		expect(windowController.showWindowCalls).toBe(1);
	});

	it("shows the desktop pet window only after the initial layout sync when no saved position exists", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});
		await flushMicrotasks();

		expect(windowController.windowOperationCalls).toEqual([
			"sync-window-size",
			"set-window-position",
			"save-window-position",
			"show-window",
		]);
		expect(windowController.setWindowOuterPositionCalls).toEqual([
			{ x: 524, y: 544 },
		]);
		expect(windowController.saveWindowOuterPositionCalls).toEqual([
			{ x: 524, y: 544 },
		]);
		expect(windowController.centerWindowCalls).toBe(0);
		expect(windowController.showWindowCalls).toBe(1);
	});

	it("saves moved desktop pet window positions through the host shell", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		await windowController.triggerMove({ x: 320, y: 240 });

		// 窗口位置唯一事实源是 Host Shell 的 pet-window-state.json；
		// preferences 不再写 localAppState.petWindowPosition。
		expect(windowController.saveWindowOuterPositionCalls).toContainEqual({
			x: 320,
			y: 240,
		});
		expect(
			readSandboxPreferences(storage).localAppState.petWindowPosition,
		).toBeUndefined();
	});

	it("ignores bootstrap move events until the saved placement has been restored and shown", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		let resolvePosition!: (position: { x: number; y: number }) => void;
		const loadSavedWindowOuterPosition = vi.fn(() => new Promise<{ x: number; y: number }>((resolve) => {
			resolvePosition = resolve;
		}));
		windowController.loadSavedWindowOuterPosition = loadSavedWindowOuterPosition;
		const mounted = mountPetApp(root, { hitTester: createHitTesterSpy(), appearance: createTestAppearance(), storage, windowController });
		await vi.waitFor(() => {
			expect(loadSavedWindowOuterPosition).toHaveBeenCalled();
		});
		await windowController.triggerMove({ x: 0, y: 0 });
		expect(windowController.saveWindowOuterPositionCalls).toEqual([]);
		expect(windowController.showWindowCalls).toBe(0);
		resolvePosition({ x: 2894, y: 374 });
		await mounted;
		expect(windowController.saveWindowOuterPositionCalls).toEqual([{ x: 2894, y: 374 }]);
		expect(windowController.windowOperationCalls.slice(-3)).toEqual([
			"set-window-position", "save-window-position", "show-window",
		]);
		await windowController.triggerMove({ x: 2800, y: 500 });
		expect(windowController.saveWindowOuterPositionCalls).toContainEqual({ x: 2800, y: 500 });
	});

	it("saves moved positions through the host shell without writing preferences storage", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		await mountPetApp(root, { hitTester: createHitTesterSpy(), appearance: createTestAppearance(), storage, windowController });
		const canonicalBefore = storage.getItem("z-pet:preferences:sandbox");
		vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("Storage full"); });
		await windowController.triggerMove({ x: 320, y: 240 });

		expect(windowController.saveWindowOuterPositionCalls).toContainEqual({ x: 320, y: 240 });
		expect(storage.getItem("z-pet:preferences:sandbox")).toBe(canonicalBefore);
	});

	it("opens the isolated resize editor instead of entering main-window handle editing", async () => {
		Object.defineProperty(window, "__TAURI_INTERNALS__", {
			configurable: true,
			value: {},
		});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
		vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		);

		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		enterResizeMode(root);
		await vi.waitFor(() => {
			expect(openPetResizeEditorWindowMock).toHaveBeenCalledTimes(1);
		});

		expect(root.querySelector<HTMLElement>(".pet-resize-overlay")?.hidden).toBe(
			true,
		);
		expect(resolveResizeEditorOverlayMetricsMock).toHaveBeenCalled();
		expect(resolveResizeEditorOverlayMetricsMock).toHaveBeenCalledWith(
			expect.any(Object),
			"work-area",
			{ width: 464, height: 692 },
		);
		expect(openPetResizeEditorWindowMock).toHaveBeenCalledWith(
			expect.objectContaining({
				editorSizeLogicalPx: { width: 464, height: 692 },
			}),
		);
		expect(root.querySelector("[data-resize-slider]")).toBeNull();
		expect(root.querySelectorAll(".pet-resize-handle")).toHaveLength(4);
		expect(
			Array.from(root.querySelectorAll<HTMLElement>(".pet-resize-handle")).every(
				(handle) => handle.hidden,
			),
		).toBe(true);
		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
		expect(windowController.startResizingCalls).toEqual([]);

		await windowController.triggerMove({ x: 320, y: 240 });

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBeCloseTo(
			1,
			3,
		);
		expect(readSandboxPreferences(storage).petScale).toBe(1);
		expect(windowController.saveWindowOuterPositionCalls).toContainEqual({
			x: 320,
			y: 240,
		});
	});

	it("freezes each isolated handoff to the active idle source and geometry revision", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
		let cancelListener: ((event: { payload: PetResizeEditorCancelPayload }) => void) | undefined;
		setListenMockImplementation(async (eventName, handler) => {
			if (eventName === PET_RESIZE_EDITOR_CANCEL_EVENT) {
				cancelListener = handler as typeof cancelListener;
			}
			return vi.fn<() => void>(() => {});
		});
		const idleSrc = "asset://local/idle.webp";
		const assetId = "user:upload/idle";
		const revision = (value: number) => ({ assetId, indexedSrc: idleSrc, revision: value });
		const registry: InstalledAssetRegistry = {
			[assetId]: {
				type: "user",
				assetId,
				src: idleSrc,
				hitTestSrc: idleSrc,
				geometryMetadata: { assetIdentity: revision(1) },
			},
		};
		const resolve = vi.fn<PetAssetGeometryResolver["resolve"]>(async ({ imageUrl, alphaThreshold, metadata }) => ({
			status: "ready",
			source: "computed",
			imageUrl,
			alphaThreshold,
			geometry: {
				imageSize: { width: 1500, height: 2000 },
				bounds: {
					left: metadata?.assetIdentity?.revision === 1 ? 0.1 : 0.3,
					top: 0.4,
					right: 0.8,
					bottom: 0.95,
				},
			},
		}));
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const defaults = createDefaultPetPreferences();
		const originalSuite = defaults.suiteLibrary.suites[0];
		const otherSuite = {
			...originalSuite,
			id: "suite-other-pet",
			name: "Other pet",
			appearanceRefs: {},
			appearanceSources: {},
		};
		await seedSandboxPreferences(storage, {
			...defaults,
			appearanceRefs: { idle: { type: "user", assetId } },
			suiteLibrary: {
				activeSuiteId: originalSuite.id,
				suites: [{ ...originalSuite, appearanceRefs: { idle: { type: "user", assetId } } }, otherSuite],
			},
			installedAssetRegistry: registry,
		});
		const root = document.createElement("div");
		await mountPetApp(root, {
			appearance: createTestAppearance(),
			installedAssetRegistry: registry,
			assetGeometryResolver: { resolve },
			hitTester: createHitTesterSpy(),
			storage,
			windowController: createWindowControllerSpy(),
		});
		const openEditor = async (openCount: number) => {
			enterResizeMode(root);
			await vi.waitFor(() => expect(openPetResizeEditorWindowMock).toHaveBeenCalledTimes(openCount));
			const calls = openPetResizeEditorWindowMock.mock.calls as unknown as [OpenPetResizeEditorWindowOptions][];
			const options = calls[calls.length - 1]?.[0];
			if (!options?.initPayload) throw new Error("Expected resize editor handoff payload");
			return options.initPayload as PetResizeEditorInitPayload;
		};
		const initial = await openEditor(1);
		expect(initial).toMatchObject({
			visualSnapshot: { mode: "idle", frontAssetSrc: idleSrc },
			visualGeometry: { status: "ready", geometry: { bounds: { left: 0.1 } } },
		});
		registry[assetId].geometryMetadata = { assetIdentity: revision(2) };
		cancelListener?.({ payload: { handoffId: initial.handoffId } });
		await flushMicrotasks(8);
		const replaced = await openEditor(2);
		expect(replaced).toMatchObject({
			visualSnapshot: { frontAssetSrc: idleSrc },
			visualGeometry: { status: "ready", geometry: { bounds: { left: 0.3 } } },
		});
		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			appearanceRefs: otherSuite.appearanceRefs,
			appearanceSources: otherSuite.appearanceSources,
			suiteLibrary: { ...preferences.suiteLibrary, activeSuiteId: otherSuite.id },
		}));
		cancelListener?.({ payload: { handoffId: replaced.handoffId } });
		await flushMicrotasks(8);
		const switched = await openEditor(3);
		expect(switched.visualSnapshot.frontAssetSrc).toBe("/src/assets/pet-xiaoz-idle.webp");
		expect(initial.visualGeometry).toMatchObject({ status: "ready", geometry: { bounds: { left: 0.1 } } });
	});

	it.each([false, true])("temporarily moves the pet into the isolated resize editor safe area and restores it on cancel (save fails: %s)", async (writeFails) => {
		Object.defineProperty(window, "__TAURI_INTERNALS__", {
			configurable: true,
			value: {},
		});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
		vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		);
		resolveResizeEditorOverlayMetricsMock.mockResolvedValue({
			originPhysicalPx: { x: 0, y: 0 },
			sizePhysicalPx: { width: 800, height: 700 },
			sizeLogicalPx: { width: 800, height: 700 },
			scaleFactor: 1,
			boundsKind: "work-area",
		});
		let cancelListener:
			| ((event: { payload: PetResizeEditorCancelPayload }) => void)
			| undefined;
		setListenMockImplementation(
			async (
				eventName: string,
				handler: unknown,
			) => {
				if (eventName === "pet-resize-editor:cancel") {
					cancelListener = handler as (
						event: { payload: PetResizeEditorCancelPayload },
					) => void;
				}

				return vi.fn<() => void>(() => {});
			},
		);

		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		windowController.windowOuterPosition = { x: 100, y: 420 };
		windowController.savedWindowOuterPosition = { x: 100, y: 420 };
		windowController.windowOuterSize = resolvePetLayoutContract(1, false)
			.windowSize;

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});
		windowController.setWindowOuterPositionCalls.length = 0;
		windowController.saveWindowOuterPositionCalls.length = 0;
		windowController.windowOperationCalls.length = 0;
		if (writeFails) {
			vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("Storage full"); });
		}

		enterResizeMode(root);
		await vi.waitFor(() => {
			expect(openPetResizeEditorWindowMock).toHaveBeenCalledTimes(1);
		});

		expect(windowController.setWindowOuterPositionCalls).toContainEqual({
			x: 100,
			y: 42,
		});
		expect(getFirstResizeEditorOpenOptions()).toEqual(expect.objectContaining({
			mainWindow: expect.objectContaining({
				outerPositionPhysicalPx: { x: 100, y: 42 },
			}),
		}));
		// 窗口位置由 Host Shell 管理：preferences 不记录临时安全区位置。
		expect(
			readSandboxPreferences(storage).localAppState.petWindowPosition,
		).toBeUndefined();

		const handoffId = (getFirstResizeEditorOpenOptions()?.initPayload as { handoffId: string }).handoffId;
		cancelListener?.({ payload: { handoffId: "other-handoff" } });
		cancelListener?.({ payload: {} });
		await flushMicrotasks(2);
		expect(getLastItem(windowController.setWindowOuterPositionCalls)).toEqual({ x: 100, y: 42 });
		cancelListener?.({ payload: { handoffId } });
		await flushMicrotasks(8);

		expect(getLastItem(windowController.setWindowOuterPositionCalls)).toEqual({
			x: 100,
			y: 420,
		});
		expect(
			readSandboxPreferences(storage).localAppState.petWindowPosition,
		).toBeUndefined();
		expect(windowController.showWindowCalls).toBeGreaterThan(0);
	});

	it("ignores preview callbacks from a cancelled resize handoff after the editor reopens", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
		const readyListeners: Array<(event: { payload: PetResizeEditorReadyPayload }) => void> = [];
		const cancelListeners: Array<(event: { payload: PetResizeEditorCancelPayload }) => void> = [];
		setListenMockImplementation(async (name, handler) => {
			if (name === "pet-resize-editor:ready") readyListeners.push(handler as typeof readyListeners[number]);
			if (name === PET_RESIZE_EDITOR_CANCEL_EVENT) cancelListeners.push(handler as typeof cancelListeners[number]);
			return () => {};
		});
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		await mountPetApp(root, {
			appearance: createTestAppearance(), hitTester: createHitTesterSpy(), windowController,
			storage: createStorageStub(),
		});

		enterResizeMode(root);
		await vi.waitFor(() => expect(openPetResizeEditorWindowMock).toHaveBeenCalledTimes(1));
		const first = getFirstResizeEditorOpenOptions()?.initPayload as PetResizeEditorInitPayload;
		cancelListeners[0]({ payload: { handoffId: first.handoffId } });
		await flushMicrotasks(12);
		await vi.advanceTimersByTimeAsync(1_100);

		enterResizeMode(root);
		await vi.waitFor(() => expect(openPetResizeEditorWindowMock).toHaveBeenCalledTimes(2));
		const [secondOpen] = openPetResizeEditorWindowMock.mock.lastCall as unknown as [OpenPetResizeEditorWindowOptions];
		const second = secondOpen.initPayload as PetResizeEditorInitPayload;
		readyListeners[0]({ payload: { handoffId: first.handoffId, phase: "preview" } });
		cancelListeners[0]({ payload: { handoffId: first.handoffId } });
		await vi.advanceTimersByTimeAsync(500);
		expect(closePetResizeEditorWindowMock).not.toHaveBeenCalled();
		expect(windowController.hideWindowCalls).toBe(0);

		readyListeners[1]({ payload: { handoffId: second.handoffId, phase: "preview" } });
		await flushMicrotasks(8);
		expect(windowController.hideWindowCalls).toBe(1);
		cancelListeners[1]({ payload: { handoffId: second.handoffId } });
		await flushMicrotasks(12);
	});

	it("budgets the isolated resize editor entry position for the max editable scale even when the current pet is smaller", async () => {
		Object.defineProperty(window, "__TAURI_INTERNALS__", {
			configurable: true,
			value: {},
		});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
		vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		);
		resolveResizeEditorOverlayMetricsMock.mockResolvedValue({
			originPhysicalPx: { x: 0, y: 0 },
			sizePhysicalPx: { width: 800, height: 700 },
			sizeLogicalPx: { width: 800, height: 700 },
			scaleFactor: 1,
			boundsKind: "work-area",
		});

		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedSandboxPreferences(storage, {
			petScale: 0.57,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
		});
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		windowController.windowOuterPosition = { x: 100, y: 420 };
		windowController.savedWindowOuterPosition = { x: 100, y: 420 };
		windowController.windowOuterSize = resolvePetLayoutContract(0.57, false)
			.windowSize;

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});
		windowController.setWindowOuterPositionCalls.length = 0;

		enterResizeMode(root);
		await vi.waitFor(() => {
			expect(openPetResizeEditorWindowMock).toHaveBeenCalledTimes(1);
		});

		expect(windowController.setWindowOuterPositionCalls).toContainEqual({
			x: 100,
			y: 231,
		});
		expect(getFirstResizeEditorOpenOptions()).toEqual(expect.objectContaining({
			mainWindow: expect.objectContaining({
				outerPositionPhysicalPx: { x: 100, y: 231 },
			}),
		}));
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "main",
			category: "resize-editor-handoff-geometry",
			severity: "info",
			message: "resolved isolated resize editor handoff geometry",
			payload: expect.objectContaining({
				petScale: 0.57,
				maxPetScale: 1,
				originalWindowX: 100,
				originalWindowY: 420,
				visibleWindowX: 100,
				visibleWindowY: 231,
				visibleViewportInsetX: 42,
				visibleViewportInsetY: 62,
				didMove: true,
			}),
		});
	});

	it.each([false, true])("keeps the applied isolated resize editor result instead of restoring the temporary entry position (save fails: %s)", async (writeFails) => {
		Object.defineProperty(window, "__TAURI_INTERNALS__", {
			configurable: true,
			value: {},
		});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
		vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		);
		resolveResizeEditorOverlayMetricsMock.mockResolvedValue({
			originPhysicalPx: { x: 0, y: 0 },
			sizePhysicalPx: { width: 800, height: 700 },
			sizeLogicalPx: { width: 800, height: 700 },
			scaleFactor: 1,
			boundsKind: "work-area",
		});
		let applyListener:
			| ((event: { payload: PetResizeEditorApplyPayload }) => void)
			| undefined;
		let readyListener:
			| ((event: { payload: PetResizeEditorReadyPayload }) => void)
			| undefined;
		setListenMockImplementation(
			async (
				eventName: string,
				handler: unknown,
			) => {
				if (eventName === "pet-resize-editor:apply") {
					applyListener = handler as (
						event: { payload: PetResizeEditorApplyPayload },
					) => void;
				}
				if (eventName === "pet-resize-editor:ready") {
					readyListener = handler as (
						event: { payload: PetResizeEditorReadyPayload },
					) => void;
				}

				return vi.fn<() => void>(() => {});
			},
		);

		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		windowController.setWindowPlacementLayout = vi.fn();
		windowController.windowOuterPosition = { x: 100, y: 420 };
		windowController.savedWindowOuterPosition = { x: 100, y: 420 };
		windowController.windowOuterSize = resolvePetLayoutContract(1, false)
			.windowSize;

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});
		windowController.setWindowOuterPositionCalls.length = 0;
		windowController.saveWindowOuterPositionCalls.length = 0;
		windowController.windowOperationCalls.length = 0;

		enterResizeMode(root);
		await vi.waitFor(() => {
			expect(openPetResizeEditorWindowMock).toHaveBeenCalledTimes(1);
		});

		const openedOptions = getFirstResizeEditorOpenOptions();
		const openedPayload = openedOptions?.initPayload as
			| { handoffId?: string }
			| undefined;
		const handoffId = openedPayload?.handoffId;
		if (!handoffId) {
			throw new Error("Expected resize editor handoff id");
		}
		readyListener?.({ payload: { handoffId, phase: "preview" } });
		if (writeFails) {
			vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("Storage full"); });
		}
		applyListener?.({
			payload: {
				handoffId,
				petScale: 0.8,
				previewBottomCenterPhysicalPx: { x: 350, y: 520 },
			},
		});
		await flushMicrotasks(12);

		expect(windowController.setWindowOuterPositionCalls).toContainEqual({
			x: 100,
			y: 42,
		});
		expect(getLastItem(windowController.setWindowOuterPositionCalls)).toEqual({
			x: 186,
			y: 132,
		});
		expect(windowController.setWindowOuterPositionCalls).not.toContainEqual({
			x: 100,
			y: 420,
		});
		expect(windowController.setWindowPlacementLayout).toHaveBeenLastCalledWith(resolvePetLayoutContract(0.8, false));
		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(0.8);
		expect(readSandboxPreferences(storage).petScale).toBe(writeFails ? 1 : 0.8);
		expect(windowController.showWindowCalls).toBeGreaterThan(0);
		if (writeFails) {
			expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(expect.objectContaining({
				category: "pet-host-preferences-save-failed",
				payload: expect.objectContaining({ operation: "resize-scale" }),
			}));
		}
	});

	it("expands the transparent window for resize controls without starting a resize feedback loop", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const restingWindowSize = resolvePetLayoutContract(1, false).windowSize;
		const editingWindowSize = resolvePetLayoutContract(
			1,
			true,
		).windowSize;

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		await flushMicrotasks();
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			restingWindowSize,
		);

		enterResizeMode(root);
		await vi.waitFor(() => {
			expect(windowController.syncWindowSizeCalls).toContainEqual(
				editingWindowSize,
			);
		});

		const editLayout = getLastItem(windowController.syncWindowSizeCalls);
		expect(editLayout).toEqual(editingWindowSize);

		const resizeHandle = getResizeHandle(root, "top-left");
		resizeHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientX: 100,
				clientY: 100,
			}),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientX: 40,
				clientY: 40,
			}),
		);

		expect(windowController.startResizingCalls).toEqual(["top-left"]);
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(editLayout);
		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
	});

	it("keeps the subject frame anchored when entering resize editing without a corner drag", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const restingWindowSize = resolvePetLayoutContract(1, false).windowSize;
		const editingWindowSize = resolvePetLayoutContract(
			1,
			true,
		).windowSize;

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		await flushMicrotasks();
		expect(windowController.syncWindowSizeCenterCalls).toContainEqual(
			restingWindowSize,
		);
		expect(windowController.syncWindowSizeBottomCenterCalls).toEqual([]);

		enterResizeMode(root);
		await vi.waitFor(() => {
			expect(windowController.syncWindowSizeCalls).toContainEqual(
				editingWindowSize,
			);
			expect(windowController.syncWindowSizePointCalls).toContainEqual({
				current: { x: 72, y: 72 },
				next: { x: 72, y: 72 },
			});
		});

		expect(windowController.syncWindowSizeBottomCenterCalls).toEqual([]);
		expect(windowController.syncWindowSizeAnchorCalls).toEqual([]);
	});

	it("uses center-stable correction after native resize events when no resize corner is active", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const editingWindowSize = resolvePetLayoutContract(
			1,
			true,
		).windowSize;
		const nativeResizeSize = {
			width: editingWindowSize.width + 24,
			height: editingWindowSize.height + 12,
		};

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		enterResizeMode(root);
		await vi.waitFor(() => {
			expect(windowController.syncWindowSizePointCalls).toContainEqual({
				current: { x: 72, y: 72 },
				next: { x: 72, y: 72 },
			});
		});

		const centerCallCountBeforeCorrection =
			windowController.syncWindowSizeCenterCalls.length;

		await windowController.triggerResize(nativeResizeSize);

		await vi.waitFor(() => {
			expect(windowController.syncWindowSizeCenterCalls).toHaveLength(
				centerCallCountBeforeCorrection + 1,
			);
		});

		expect(getLastItem(windowController.syncWindowSizeCenterCalls)).not.toEqual(
			nativeResizeSize,
		);
		expect(getLastItem(windowController.syncWindowSizeCenterCalls)).toEqual(
			windowController.windowOuterSize,
		);
		expect(windowController.syncWindowSizeBottomCenterCalls).toEqual([]);
		expect(windowController.syncWindowSizeAnchorCalls).toEqual([]);
	});

	it("keeps the existing pet scale when the edit-mode layout resize event is reported back", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const editingWindowSize = resolvePetLayoutContract(
			1,
			true,
		).windowSize;

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		enterResizeMode(root);
		const scaleLabelBeforeResizeEvent = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		)?.textContent;
		await windowController.triggerResize(editingWindowSize);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBeCloseTo(
			1,
			3,
		);
		expect(
			root.querySelector<HTMLElement>("[data-resize-scale-label]")?.textContent,
		).toBe(scaleLabelBeforeResizeEvent);
	});

	it("ignores stale native resize echoes while entering resize editing", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const restingWindowSize = resolvePetLayoutContract(1, false).windowSize;
		const editingWindowSize = resolvePetLayoutContract(
			1,
			true,
		).windowSize;

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		await flushMicrotasks();
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			restingWindowSize,
		);

		enterResizeMode(root);
		await windowController.triggerResize(restingWindowSize);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBeCloseTo(
			1,
			3,
		);
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			editingWindowSize,
		);

		await flushMicrotasks();
		await windowController.triggerResize({
			width: editingWindowSize.width + 120,
			height: editingWindowSize.height + 120,
		});

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
	});

	it("refreshes pet scale styles when the host display scale factor changes", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		const stage = root.querySelector<HTMLElement>(".pet-stage");
		if (!stage) {
			throw new Error("Expected mounted pet stage to exist");
		}

		root.style.setProperty("--pet-scale", "stale");
		stage.style.setProperty("--pet-scale", "stale");
		root.style.setProperty("--pet-subject-frame-width", "1px");
		stage.style.setProperty("--pet-subject-frame-width", "1px");

		await windowController.triggerScaleChange();

		expect(root.style.getPropertyValue("--pet-scale")).toBe("1");
		expect(stage.style.getPropertyValue("--pet-scale")).toBe("1");
		expect(root.style.getPropertyValue("--pet-subject-frame-width")).toBe(
			"320px",
		);
		expect(stage.style.getPropertyValue("--pet-subject-frame-width")).toBe(
			"320px",
		);
	});

	it("updates the preview scale from native resize events instead of pointer geometry", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const targetScale = 1;
		const nativeResizeSize = resolvePetLayoutContract(
			targetScale,
			true,
		).windowSize;

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		enterResizeMode(root);

		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		);

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientX: 100,
				clientY: 100,
			}),
		);

		await windowController.triggerResize(nativeResizeSize);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBeCloseTo(
			targetScale,
			3,
		);
		expect(scaleLabel?.textContent).toBeTruthy();
	});

	it("keeps the main-window handle UI out of the isolated resize editor route", async () => {
		Object.defineProperty(window, "__TAURI_INTERNALS__", {
			configurable: true,
			value: {},
		});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
		vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		);

		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});
		await flushMicrotasks();
		const initialSyncCallCount = windowController.syncWindowSizeCalls.length;

		enterResizeMode(root);
		await vi.waitFor(() => {
			expect(openPetResizeEditorWindowMock).toHaveBeenCalledTimes(1);
		});

		expect(root.querySelector<HTMLElement>(".pet-resize-overlay")?.hidden).toBe(
			true,
		);
		expect(root.querySelector<HTMLElement>("[data-resize-scale-label]")?.hidden).toBe(
			true,
		);
		expect(root.querySelector("[data-resize-slider]")).toBeNull();
		expect(
			Array.from(root.querySelectorAll<HTMLElement>(".pet-resize-handle")).every(
				(handle) => handle.hidden,
			),
		).toBe(true);
		expect(windowController.syncWindowSizeCalls).toContainEqual(
			resolvePetLayoutContract(1, false, "interactive-overlay").windowSize,
		);
		expect(windowController.syncWindowSizeCalls).toHaveLength(initialSyncCallCount + 2);
		expect(openPetResizeEditorWindowMock).toHaveBeenCalledTimes(1);
		expect(windowController.startResizingCalls).toEqual([]);
		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
	});

	it("keeps the opposite corner fixed when correcting a native resize while a left-bottom drag is active", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const editingWindowSize = resolvePetLayoutContract(1, true)
			.windowSize;
		const nativeResizeSize = {
			width: editingWindowSize.width + 24,
			height: editingWindowSize.height + 12,
		};

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		enterResizeMode(root);

		const resizeHandle = getResizeHandle(root, "bottom-left");
		resizeHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientX: 100,
				clientY: 100,
			}),
		);

		await windowController.triggerResize(nativeResizeSize);

		expect(getLastItem(windowController.syncWindowSizeAnchorCalls)).toBe(
			"top-right",
		);
	});

	it("starts native resize dragging from the handle instead of queuing manual window syncs", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const restingWindowSize = resolvePetLayoutContract(1, false).windowSize;
		const editingWindowSize = resolvePetLayoutContract(
			1,
			true,
		).windowSize;

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			restingWindowSize,
		);

		enterResizeMode(root);
		await flushMicrotasks();
		const syncCallCountBeforeResize = windowController.syncWindowSizeCalls.length;
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			editingWindowSize,
		);

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientX: 100,
				clientY: 100,
				screenX: 600,
				screenY: 500,
			}),
		);

		expect(windowController.startResizingCalls).toEqual(["bottom-right"]);
		expect(windowController.syncWindowSizeCalls).toHaveLength(
			syncCallCountBeforeResize,
		);
	});

	it("caps native resize growth so the edit layout stays within the current screen height", async () => {
		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1200,
		});

		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		enterResizeMode(root);

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientX: 100,
				clientY: 100,
			}),
		);

		await windowController.triggerResize({ width: 1000, height: 1300 });

		const scale = Number(root.style.getPropertyValue("--pet-scale"));
		expect(scale).toBeCloseTo(1, 3);
		expect(resolvePetLayoutContract(scale, true).windowSize.height).toBeLessThanOrEqual(1200);
	});

	it("refreshes the idle free-activity cycle after resize mode closes without flipping the pet", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const storage = createStorageStub();
		await seedSandboxPreferences(storage, createStaticFreeActivityPreferences());
		vi.spyOn(Math, "random").mockReturnValue(0);

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		const stage = root.querySelector<HTMLElement>(".pet-stage");

		enterResizeMode(root);
		root
			.querySelector<HTMLElement>('[data-action="save-resize"]')
			?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await vi.advanceTimersByTimeAsync(
			PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS - 1,
		);

		expect(getLastItem(windowController.minWindowSizeCalls)).toBeNull();
		expect(stage?.className).toBe("pet-stage pet--idle");

		await vi.advanceTimersByTimeAsync(1);

		expect(stage?.className).toBe("pet-stage pet--idle");

		await vi.advanceTimersByTimeAsync(200);

		expect(stage?.className).toBe("pet-stage pet--free-activity");
	});

	it("saves a resized scale and restores it on remount", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		enterResizeMode(root);

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle?.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientX: 100,
				clientY: 100,
			}),
		);
		await windowController.triggerResize({ width: 540, height: 720 });

		root
			.querySelector<HTMLElement>('[data-action="save-resize"]')
			?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

		const savedScale = Number(root.style.getPropertyValue("--pet-scale"));
		const stage = root.querySelector<HTMLElement>(".pet-stage");
		expect(savedScale).toBe(1);
		expect(stage?.style.getPropertyValue("--pet-scale")).toBe(String(savedScale));

		const remountRoot = document.createElement("div");
		await mountPetApp(remountRoot, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		expect(Number(remountRoot.style.getPropertyValue("--pet-scale"))).toBe(
			savedScale,
		);
	});

	it("keeps externally reloaded scale as the resize baseline after preferences service updates", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const externallyUpdatedScale = 0.8;

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			petScale: externallyUpdatedScale,
			localAppState: {
				...preferences.localAppState,
				petScale: externallyUpdatedScale,
			},
		}));
		await flushMicrotasks(4);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(
			externallyUpdatedScale,
		);
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			resolvePetLayoutContract(externallyUpdatedScale, false).windowSize,
		);

		enterResizeMode(root);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(
			externallyUpdatedScale,
		);
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			resolvePetLayoutContract(externallyUpdatedScale, true).windowSize,
		);

		root
			.querySelector<HTMLElement>('[data-action="cancel-resize"]')
			?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await vi.advanceTimersByTimeAsync(200);
		await flushMicrotasks(4);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(
			externallyUpdatedScale,
		);
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			resolvePetLayoutContract(externallyUpdatedScale, false).windowSize,
		);
	});

	it.each([["top-left"], ["top-right"], ["bottom-left"], ["bottom-right"]])(
		"starts native resize dragging when the %s resize grip is pressed",
		async (corner) => {
			const root = document.createElement("div");
			const windowController = createWindowControllerSpy();

			await mountPetApp(root, {
				hitTester: createHitTesterSpy(),
				appearance: createTestAppearance(),
				storage: createStorageStub(),
				windowController,
			});

			enterResizeMode(root);

			const resizeHandle = getResizeHandle(root, corner);
			resizeHandle.dispatchEvent(
				new MouseEvent("mousedown", {
					bubbles: true,
					button: 0,
					clientX: 100,
					clientY: 100,
				}),
			);
			expect(windowController.startResizingCalls).toEqual([corner]);
		},
	);

	it("applies the resized scale even when saving preferences throws", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		// canonical 建立后让 sandbox 提交失败：会话内缩放仍生效，只记录低敏诊断。
		vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("quota exceeded"); });

		enterResizeMode(root);

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle?.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientX: 100,
				clientY: 100,
			}),
		);
		await windowController.triggerResize({ width: 540, height: 720 });

		expect(() => {
			root
				.querySelector<HTMLElement>('[data-action="save-resize"]')
				?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		}).not.toThrow();

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
		await vi.advanceTimersByTimeAsync(250);
		await flushMicrotasks(4);
		expect(root.querySelector<HTMLElement>(".pet-resize-overlay")?.hidden).toBe(true);
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(expect.objectContaining({
			category: "pet-host-preferences-save-failed",
			payload: expect.objectContaining({ operation: "resize-scale" }),
		}));
	});

	it("cancels resize edits and restores the saved scale without flipping the pet", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		const card = root.querySelector<HTMLElement>(".pet-card");
		const stage = root.querySelector<HTMLElement>(".pet-stage");

		enterResizeMode(root);

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle?.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientX: 100,
				clientY: 100,
			}),
		);
		await windowController.triggerResize({ width: 540, height: 720 });

		const draftScale = Number(root.style.getPropertyValue("--pet-scale"));
		expect(draftScale).toBe(1);

		card?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		expect(stage?.className).toBe("pet-stage pet--idle");

		root
			.querySelector<HTMLElement>('[data-action="cancel-resize"]')
			?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await vi.advanceTimersByTimeAsync(200);
		await flushMicrotasks(4);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
		expect(stage?.className).toBe("pet-stage pet--idle");
		expect(getLastItem(windowController.minWindowSizeCalls)).toBeNull();
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			resolvePetLayoutContract(1, false).windowSize,
		);
	});
});
