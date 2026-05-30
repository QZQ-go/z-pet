// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPetApp, resolvePetLayoutContract } from "../pet-app";
import {
	DEFAULT_PET_REST_CONFIG,
	PET_IDLE_REST_DELAY_JITTER_MS,
	PET_IDLE_REST_DELAY_MS,
} from "../runtime/pet-runtime-contract";
import { loadPetPreferences, savePetPreferences } from "../state/pet-preferences";
import {
	createStorageStub,
	createTestAppearance,
	createWindowControllerSpy,
	enterResizeMode,
	flushMicrotasks,
	getLastItem,
	getResizeHandle,
	resolveSubjectFrameAnchorPointForTest,
} from "./test-helpers";

describe("pet-app window layout", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1600,
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("restores the saved desktop pet window position after the initial layout sync", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		savePetPreferences(storage, {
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
			appearance: createTestAppearance(),
			storage,
			windowController,
		});
		await flushMicrotasks();

		expect(windowController.windowOperationCalls).toEqual([
			"sync-window-size",
			"save-window-position",
			"set-window-position",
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
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		windowController.savedWindowOuterPosition = { x: 480, y: 180 };

		savePetPreferences(storage, {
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
			appearance: createTestAppearance(),
			storage,
			windowController,
		});
		await flushMicrotasks();

		expect(windowController.windowOperationCalls).toEqual([
			"sync-window-size",
			"set-window-position",
			"show-window",
		]);
		expect(windowController.loadSavedWindowOuterPositionCalls).toBe(1);
		expect(windowController.saveWindowOuterPositionCalls).toEqual([]);
		expect(windowController.setWindowOuterPositionCalls).toEqual([
			{ x: 480, y: 180 },
		]);
	});

	it("ignores legacy desktop pet window positions outside the current screen before revealing", async () => {
		const storage = createStorageStub();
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

		savePetPreferences(storage, {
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
			{ x: 488, y: 158 },
		]);
		expect(windowController.saveWindowOuterPositionCalls).toEqual([
			{ x: 488, y: 158 },
		]);
		expect(windowController.centerWindowCalls).toBe(0);
		expect(windowController.showWindowCalls).toBe(1);
	});

	it("shows the desktop pet window only after the initial layout sync when no saved position exists", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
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
			{ x: 488, y: 508 },
		]);
		expect(windowController.saveWindowOuterPositionCalls).toEqual([
			{ x: 488, y: 508 },
		]);
		expect(windowController.centerWindowCalls).toBe(0);
		expect(windowController.showWindowCalls).toBe(1);
	});

	it("saves moved desktop pet window positions into local app state", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		await windowController.triggerMove({ x: 320, y: 240 });

		expect(loadPetPreferences(storage).localAppState.petWindowPosition).toEqual({
			x: 320,
			y: 240,
		});
		expect(windowController.saveWindowOuterPositionCalls).toContainEqual({
			x: 320,
			y: 240,
		});
	});

	it("keeps the resize draft scale when moving the desktop pet during resize editing", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
		vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		);

		const storage = createStorageStub();
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		enterResizeMode(root);
		await flushMicrotasks();

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				screenX: 600,
				screenY: 500,
			}),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				screenX: 660,
				screenY: 560,
			}),
		);

		const draftScale = Number(root.style.getPropertyValue("--pet-scale"));
		expect(draftScale).toBeGreaterThan(1);

		await windowController.triggerMove({ x: 320, y: 240 });

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBeCloseTo(
			draftScale,
			3,
		);
		expect(loadPetPreferences(storage).petScale).toBe(1);
		expect(loadPetPreferences(storage).localAppState.petWindowPosition).toEqual({
			x: 320,
			y: 240,
		});
	});

	it("expands the transparent window for resize controls without starting a resize feedback loop", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const restingWindowSize = resolvePetLayoutContract(1, false).windowSize;
		const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;

		await mountPetApp(root, {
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
		const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;

		await mountPetApp(root, {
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
		const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;
		const nativeResizeSize = {
			width: editingWindowSize.width + 24,
			height: editingWindowSize.height + 12,
		};

		await mountPetApp(root, {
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
		const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;

		await mountPetApp(root, {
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
		const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;

		await mountPetApp(root, {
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

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBeGreaterThan(
			1,
		);
	});

	it("refreshes pet scale styles when the host display scale factor changes", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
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
		const targetScale = 1.1;
		const nativeResizeSize = resolvePetLayoutContract(
			targetScale,
			true,
		).windowSize;

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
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

	it("uses manual resize on Windows so dragging inward past 5% stays locked at the minimum layout", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
		vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		);

		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const minimumEditingLayout = resolvePetLayoutContract(0.5, true).windowSize;

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		enterResizeMode(root);
		await flushMicrotasks();

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				screenX: 600,
				screenY: 500,
			}),
		);

		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				screenX: 0,
				screenY: 0,
			}),
		);
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			minimumEditingLayout,
		);

		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				screenX: -240,
				screenY: -240,
			}),
		);

		expect(windowController.startResizingCalls).toEqual([]);
		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(0.5);
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			minimumEditingLayout,
		);

		window.dispatchEvent(
			new MouseEvent("mouseup", {
				bubbles: true,
				screenX: -240,
				screenY: -240,
			}),
		);

		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			minimumEditingLayout,
		);
	});

	it.each([
		["top-left", "bottom-right"],
		["top-right", "bottom-left"],
		["bottom-left", "top-right"],
		["bottom-right", "top-left"],
	] as const)(
		"syncs Windows manual resize window sync during drag from %s",
		async (corner, expectedAnchor) => {
			vi.stubGlobal("__TAURI_INTERNALS__", {});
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
				appearance: createTestAppearance(),
				storage: createStorageStub(),
				windowController,
			});

			enterResizeMode(root);
			await flushMicrotasks();
			const syncCallCountBeforeDrag =
				windowController.syncWindowSizeCalls.length;

			const resizeHandle = getResizeHandle(root, corner);
			resizeHandle.dispatchEvent(
				new MouseEvent("mousedown", {
					bubbles: true,
					button: 0,
					screenX: 600,
					screenY: 500,
				}),
			);
			window.dispatchEvent(
				new MouseEvent("mousemove", {
					bubbles: true,
					screenX: corner.includes("left") ? 540 : 660,
					screenY: corner.includes("top") ? 440 : 560,
				}),
			);

			expect(windowController.syncWindowSizeCalls).toHaveLength(
				syncCallCountBeforeDrag + 1,
			);
			expect(getLastItem(windowController.syncWindowSizePointCalls)).toEqual({
				current: resolveSubjectFrameAnchorPointForTest(
					1,
					true,
					expectedAnchor,
				),
				next: resolveSubjectFrameAnchorPointForTest(
					Number(root.style.getPropertyValue("--pet-scale")),
					true,
					expectedAnchor,
				),
			});

			const syncCallCountAfterMove =
				windowController.syncWindowSizeCalls.length;
			window.dispatchEvent(
				new MouseEvent("mouseup", {
					bubbles: true,
					screenX: corner.includes("left") ? 540 : 660,
					screenY: corner.includes("top") ? 440 : 560,
				}),
			);
			expect(windowController.syncWindowSizeCalls).toHaveLength(
				syncCallCountAfterMove,
			);
			await windowController.triggerResize(
				resolvePetLayoutContract(
					Number(root.style.getPropertyValue("--pet-scale")),
					true,
				).windowSize,
			);
			expect(windowController.syncWindowSizeCalls).toHaveLength(
				syncCallCountAfterMove,
			);
		},
	);

	it("keeps the preview scale inside the available window height during manual Windows resize drags", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
		vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		);

		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const nativeResizeSize = { width: 540, height: 620 };
		const widthOnlyScale = (nativeResizeSize.width - 72 * 2) / 320;

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		enterResizeMode(root);
		await flushMicrotasks();

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				screenX: 600,
				screenY: 500,
			}),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				screenX: 540,
				screenY: 536,
			}),
		);

		const appliedScale = Number(root.style.getPropertyValue("--pet-scale"));
		const expectedLayout = resolvePetLayoutContract(appliedScale, true).windowSize;

		expect(appliedScale).toBeLessThan(widthOnlyScale);
		expect(expectedLayout.height).toBeLessThanOrEqual(nativeResizeSize.height);
		expect(expectedLayout.width).toBeLessThanOrEqual(nativeResizeSize.width);
	});

	it("suppresses echoed native resize feedback after a Windows manual resize drag begins", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
		vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		);

		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const echoedNativeScale = 1.1;
		const echoedNativeResizeSize = resolvePetLayoutContract(
			echoedNativeScale,
			true,
		).windowSize;

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		enterResizeMode(root);
		await flushMicrotasks();

		const resizeHandle = getResizeHandle(root, "bottom-right");
		resizeHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				screenX: 600,
				screenY: 500,
			}),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				screenX: 540,
				screenY: 536,
			}),
		);

		const previewScaleBeforeEcho = Number(
			root.style.getPropertyValue("--pet-scale"),
		);
		const scaleLabelBeforeEcho = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		)?.textContent;
		const syncCallCountBeforeEcho = windowController.syncWindowSizeCalls.length;

		await windowController.triggerResize(echoedNativeResizeSize);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBeCloseTo(
			previewScaleBeforeEcho,
			3,
		);
		expect(
			root.querySelector<HTMLElement>("[data-resize-scale-label]")?.textContent,
		).toBe(scaleLabelBeforeEcho);
		expect(windowController.syncWindowSizeCalls).toHaveLength(
			syncCallCountBeforeEcho,
		);
		expect(getLastItem(windowController.syncWindowSizeCalls)).not.toEqual(
			echoedNativeResizeSize,
		);
	});

	it("keeps the opposite corner fixed when correcting a native resize while a left-bottom drag is active", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;
		const nativeResizeSize = {
			width: editingWindowSize.width + 24,
			height: editingWindowSize.height + 12,
		};

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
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
		const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;

		await mountPetApp(root, {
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

	it("caps native resize growth so the pet stage never exceeds half the screen height", async () => {
		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1200,
		});

		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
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
		expect(scale).toBeCloseTo(1200 / 2 / 440, 3);
		expect(440 * scale).toBeLessThanOrEqual(600);
	});

	it("refreshes the idle rest cycle after resize mode closes without flipping the pet", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		vi.spyOn(Math, "random").mockReturnValue(0);

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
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

		expect(stage?.className).toBe("pet-stage pet--rest-phone");
	});

	it("saves a resized scale and restores it on remount", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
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
		expect(savedScale).toBeGreaterThan(1);
		expect(stage?.style.getPropertyValue("--pet-scale")).toBe(String(savedScale));

		const remountRoot = document.createElement("div");
		await mountPetApp(remountRoot, {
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
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const externallyUpdatedScale = 1.25;

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController,
		});

		savePetPreferences(storage, {
			petScale: externallyUpdatedScale,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
		});

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: "z-pet:preferences",
				newValue: storage.getItem("z-pet:preferences"),
			}),
		);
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
		const storage = {
			getItem(): string | null {
				return null;
			},
			setItem(): void {
				throw new Error("quota exceeded");
			},
		} as unknown as Storage;

		await mountPetApp(root, {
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

		expect(() => {
			root
				.querySelector<HTMLElement>('[data-action="save-resize"]')
				?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		}).not.toThrow();

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBeGreaterThan(
			1,
		);
	});

	it("cancels resize edits and restores the saved scale without flipping the pet", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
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
		expect(draftScale).toBeGreaterThan(1);

		card?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		expect(stage?.className).toBe("pet-stage pet--idle");

		root
			.querySelector<HTMLElement>('[data-action="cancel-resize"]')
			?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
		expect(stage?.className).toBe("pet-stage pet--idle");
		expect(getLastItem(windowController.minWindowSizeCalls)).toBeNull();
		expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
			resolvePetLayoutContract(1, false).windowSize,
		);
	});
});
