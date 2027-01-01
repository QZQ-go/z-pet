// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPetApp, resolvePetLayoutContract } from "../pet-app";
import * as overlay from "../shell/pet-overlay-window";
import * as speech from "./pet-speech-anchor";
import type { PetHitTester } from "../runtime/pet-hit-test";
import {
	DEFAULT_PET_REST_CONFIG,
} from "../runtime/pet-runtime-contract";
import {
	createHitTesterSpy,
	createStorageStub,
	createTestAppearance,
	createWindowControllerSpy,
	enterResizeMode,
	flushMicrotasks,
	getLastItem,
	openChatWindowFromMenu,
	openContextMenu,
	openSettingsConsole,
	seedSandboxPreferences,
} from "./test-helpers";

const {
	openPetConsoleWindowMock,
	openPetChatWindowMock,
	listenMock,
	emitMock,
	resolveResizeEditorOverlayMetricsMock,
	openPetResizeEditorWindowMock,
	emitPetResizeEditorInitPayloadMock,
	closePetResizeEditorWindowMock,
} = vi.hoisted(() => ({
	openPetConsoleWindowMock: vi.fn(async () => undefined),
	openPetChatWindowMock: vi.fn(async () => undefined),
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
}));

vi.mock("@tauri-apps/api/event", () => ({
	listen: listenMock,
	emit: emitMock,
}));

vi.mock("../shell/pet-chat-event-relay", () => ({
	listenAuthenticatedChatEvent: listenMock,
	emitAuthenticatedChatEvent: emitMock,
	cancelChatRuntimeHandoff: vi.fn(async () => undefined),
}));

vi.mock("../shell/pet-console-window", () => ({
	openPetConsoleWindow: openPetConsoleWindowMock,
}));

vi.mock("../shell/pet-chat-window", () => ({
	openPetChatWindow: openPetChatWindowMock,
}));

vi.mock("../shell/pet-resize-editor-window", () => ({
	resolveResizeEditorOverlayMetrics: resolveResizeEditorOverlayMetricsMock,
	openPetResizeEditorWindow: openPetResizeEditorWindowMock,
	emitPetResizeEditorInitPayload: emitPetResizeEditorInitPayloadMock,
	closePetResizeEditorWindow: closePetResizeEditorWindowMock,
}));

describe("pet-app control surface", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		// jsdom 下 Node 实验 localStorage 缺少 getItem：legacy 候选采集需要可用桩。
		vi.stubGlobal("localStorage", createStorageStub());
		openPetConsoleWindowMock.mockClear();
		openPetChatWindowMock.mockClear();
		listenMock.mockClear();
		emitMock.mockClear();
		resolveResizeEditorOverlayMetricsMock.mockClear();
		openPetResizeEditorWindowMock.mockClear();
		emitPetResizeEditorInitPayloadMock.mockClear();
		closePetResizeEditorWindowMock.mockClear();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		document.body.innerHTML = "";
		openPetConsoleWindowMock.mockClear();
		openPetChatWindowMock.mockClear();
		listenMock.mockClear();
		emitMock.mockClear();
		resolveResizeEditorOverlayMetricsMock.mockClear();
		openPetResizeEditorWindowMock.mockClear();
		emitPetResizeEditorInitPayloadMock.mockClear();
		closePetResizeEditorWindowMock.mockClear();
	});

	function stubOverlayHost() {
		vi.stubGlobal("__zpetPetWindowMode", "single-display-overlay");
		vi.stubGlobal("__zpetPetOverlaySessionId", 1);
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		const monitor = { monitorName: "test", monitorPosition: { x: 0, y: 0 } };
		const area = {
			...monitor, sessionId: 1, origin: { x: 0, y: 0 },
			size: { width: window.innerWidth, height: window.innerHeight }, scaleFactor: 1,
		};
		vi.spyOn(overlay, "getPetOverlayWorkArea").mockResolvedValue(area);
		const sync = vi.spyOn(overlay, "syncPetOverlayWorkArea").mockResolvedValue(area);
		vi.spyOn(overlay, "readPetOverlayPlacement").mockResolvedValue(null);
		const lease = vi.spyOn(overlay, "renewPetOverlayInputLease").mockResolvedValue();
		return { area, lease, monitor, sync };
	}

	it("renews only with fresh hit tests and releases a lost press on hide or blur", async () => {
		const { lease } = stubOverlayHost();
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const hitTester = createHitTesterSpy();
		hitTester.responses.idle = true;
		windowController.cursorPosition = { x: 500, y: 400 };
		await mountPetApp(root, {
			hitTester, appearance: createTestAppearance(), storage: createStorageStub(), windowController,
		});
		await vi.advanceTimersByTimeAsync(550);
		expect(lease).toHaveBeenLastCalledWith(1, true);
		expect(lease.mock.calls.filter(([, active]) => active)).toHaveLength(2);
		const poll = vi.spyOn(windowController, "getCursorPosition").mockImplementation(() => new Promise(() => {}));
		await vi.advanceTimersByTimeAsync(600);
		lease.mockClear();
		await vi.advanceTimersByTimeAsync(1600);
		expect(lease).not.toHaveBeenCalled();
		poll.mockRestore();

		const press = () => root.querySelector(".pet-card")!.dispatchEvent(new MouseEvent("mousedown", {
			bubbles: true, clientX: 500, clientY: 400,
		}));
		press();
		await windowController.triggerFocusChange(false);
		await flushMicrotasks(8);
		expect(lease).toHaveBeenLastCalledWith(1, false);
		press();
		await flushMicrotasks(8);
		expect(lease).toHaveBeenLastCalledWith(1, true);
		await windowController.triggerVisibilityChange(false);
		await flushMicrotasks(8);
		expect(lease).toHaveBeenLastCalledWith(1, false);
		lease.mockClear();
		await vi.advanceTimersByTimeAsync(1_500);
		expect(lease).not.toHaveBeenCalled();
		expect(windowController.setInteractiveCalls).toEqual([]);
		window.dispatchEvent(new Event("beforeunload"));
	});

	it("keeps a visible reply beside the face throughout an overlay drag and after switching sides", async () => {
		const { monitor } = stubOverlayHost();
		const save = vi.spyOn(overlay, "writePetOverlayPlacement").mockResolvedValue();
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		let setBubble!: (bubble: HTMLElement | null) => void;
		await mountPetApp(root, {
			hitTester: createHitTesterSpy(), appearance: createTestAppearance(),
			storage: createStorageStub(), windowController,
			onReplyBubblePlacementReady(set) { setBubble = set; },
		});
		const stage = root.querySelector<HTMLElement>(".pet-stage")!;
		const position = () => ({
			x: parseFloat(stage.style.getPropertyValue("--pet-overlay-pet-x")),
			y: parseFloat(stage.style.getPropertyValue("--pet-overlay-pet-y")),
		});
		vi.spyOn(speech, "readPetSpeechAnchor").mockImplementation(() => {
			const { x, y } = position();
			return { left: x + 80, right: x + 160, y: y + 90 };
		});
		const bubble = document.createElement("div");
		vi.spyOn(bubble, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 100));
		const start = position();
		root.querySelector(".pet-card")!.dispatchEvent(new MouseEvent("mousedown", {
			bubbles: true, clientX: start.x + 100, clientY: start.y + 90,
		}));
		const dragTo = async (x: number, y: number) => {
			window.dispatchEvent(new MouseEvent("mousemove", { clientX: x + 100, clientY: y + 90 }));
			await vi.advanceTimersByTimeAsync(32);
		};
		await dragTo(700, 250);
		setBubble(bubble);
		await vi.advanceTimersByTimeAsync(64);
		expect(bubble.dataset.petReplyBubbleSide).toBe("left");
		expect(bubble.style.left).toBe("462px");
		await dragTo(600, 200);
		expect(bubble.style.left).toBe("362px");
		expect(bubble.style.top).toBe("225px");
		await dragTo(50, 100);
		expect(bubble.dataset.petReplyBubbleSide).toBe("right");
		expect(bubble.dataset.petSpeechBubbleSide).toBe("left");
		expect(bubble.style.left).toBe("228px");
		expect(bubble.style.top).toBe("125px");
		setBubble(null);
		await dragTo(120, 150);
		window.dispatchEvent(new MouseEvent("mouseup"));
		expect(position()).toEqual({ x: 120, y: 150 });
		expect(save).toHaveBeenCalledWith(1, "test", monitor.monitorPosition, position());
		expect(windowController.startDraggingCalls).toBe(0);
		expect(windowController.setWindowOuterPositionCalls).toEqual([]);
		expect(windowController.syncWindowSizeCalls).toEqual([]);
		window.dispatchEvent(new Event("beforeunload"));
	});

	it("keeps the cursor grab point when an overlay drag crosses a display", async () => {
		const { area, sync } = stubOverlayHost();
		const secondDisplay = { x: window.innerWidth, y: 0 };
		const save = vi.spyOn(overlay, "writePetOverlayPlacement").mockResolvedValue();
		sync.mockResolvedValue({
			...area, monitorName: "second", monitorPosition: secondDisplay, origin: secondDisplay,
		});
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		await mountPetApp(root, {
			hitTester: createHitTesterSpy(), appearance: createTestAppearance(),
			storage: createStorageStub(), windowController,
		});
		const stage = root.querySelector<HTMLElement>(".pet-stage")!;
		const x = parseFloat(stage.style.getPropertyValue("--pet-overlay-pet-x"));
		const y = parseFloat(stage.style.getPropertyValue("--pet-overlay-pet-y"));
		root.querySelector(".pet-card")!.dispatchEvent(new MouseEvent("mousedown", {
			bubbles: true, clientX: x + 100, clientY: y + 90,
		}));
		window.dispatchEvent(new MouseEvent("mousemove", { clientX: window.innerWidth + 300, clientY: 250 }));
		windowController.cursorPosition = { x: window.innerWidth + 300, y: 250 };
		await vi.advanceTimersByTimeAsync(32);
		expect(sync).toHaveBeenCalledWith(1, true);
		expect(stage.style.getPropertyValue("--pet-overlay-pet-x")).toBe("200px");
		expect(stage.style.getPropertyValue("--pet-overlay-pet-y")).toBe("160px");
		window.dispatchEvent(new MouseEvent("mousemove", { clientX: 330, clientY: 255 }));
		window.dispatchEvent(new MouseEvent("mouseup"));
		expect(save).toHaveBeenLastCalledWith(1, "second", secondDisplay, { x: 230, y: 165 });
		window.dispatchEvent(new Event("beforeunload"));
	});

	it("releases the lease on unload and ignores a late work-area refresh", async () => {
		const { area, lease, sync } = stubOverlayHost();
		let finishRefresh!: (value: typeof area) => void;
		sync.mockImplementation(() => new Promise((resolve) => { finishRefresh = resolve; }));
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		await mountPetApp(root, {
			hitTester: createHitTesterSpy(), appearance: createTestAppearance(),
			storage: createStorageStub(), windowController,
		});
		const stage = root.querySelector<HTMLElement>(".pet-stage")!;
		const x = stage.style.getPropertyValue("--pet-overlay-pet-x");
		await vi.advanceTimersByTimeAsync(1_000);
		expect(sync).toHaveBeenCalledExactlyOnceWith(1, false);
		const poll = vi.spyOn(windowController, "getCursorPosition");
		window.dispatchEvent(new Event("beforeunload"));
		expect(lease).toHaveBeenLastCalledWith(1, false);
		finishRefresh({ ...area, origin: { x: 300, y: 0 } });
		await vi.advanceTimersByTimeAsync(2_000);
		expect(poll).not.toHaveBeenCalled();
		vi.stubGlobal("innerWidth", 100);
		window.dispatchEvent(new Event("resize"));
		await flushMicrotasks();
		expect(stage.style.getPropertyValue("--pet-overlay-pet-x")).toBe(x);
		expect(sync).toHaveBeenCalledTimes(1);
	});

	it("opens the custom menu on right click and enters resize mode", async () => {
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

		enterResizeMode(root);

		const resizeHandles = Array.from(
			root.querySelectorAll<HTMLElement>(".pet-resize-handle"),
		);
		const menu = root.querySelector<HTMLElement>(".pet-context-menu");
		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		);
		const saveButton = root.querySelector<HTMLElement>(
			'[data-action="save-resize"]',
		);
		const cancelButton = root.querySelector<HTMLElement>(
			'[data-action="cancel-resize"]',
		);

		expect(resizeHandles).toHaveLength(4);
		expect(resizeHandles.map((handle) => handle.dataset.resizeCorner)).toEqual([
			"top-left",
			"top-right",
			"bottom-left",
			"bottom-right",
		]);
		expect(menu?.hidden).toBe(true);
		expect(resizeHandles.every((handle) => handle.hidden)).toBe(false);
		expect(scaleLabel?.hidden).toBe(false);
		expect(scaleLabel?.textContent).toBe("100%");
		expect(saveButton?.hidden).toBe(false);
		expect(cancelButton?.hidden).toBe(false);
		expect(getLastItem(windowController.minWindowSizeCalls)).toEqual(
			resolvePetLayoutContract(0.5, true).windowSize,
		);
	});

	it("opens resize mode from the persisted 50 percent scale instead of jumping to 100 percent", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");
		vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 0.5,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
		});

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		enterResizeMode(root);

		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(0.5);
		expect(scaleLabel?.textContent).toBe("50%");
	});

	it("clamps resize mode to the 100 percent user-facing max when the configured scale is larger", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");
		vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1.25,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
		});

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1320,
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		enterResizeMode(root);

		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		);

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
		expect(scaleLabel?.textContent).toBe("100%");
	});

	it("keeps the mounted display at the effective 100 percent max when stored configured scale is larger", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");
		vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 2,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
		});

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 1600,
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
	});

	it("opens resize mode from the configured 100 percent scale at 827px available height", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");
		vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
		});

		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 827,
		});

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);

		enterResizeMode(root);

		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		);

		expect(scaleLabel?.textContent).toBe("100%");
	});

	it("opens the console without targeting a page from the custom menu settings action", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		openSettingsConsole(root);
		await Promise.resolve();

		expect(openPetConsoleWindowMock).toHaveBeenCalledTimes(1);
		expect(openPetConsoleWindowMock).toHaveBeenCalledWith();
		expect(root.querySelector(".pet-settings-panel")).toBeNull();
	});

	it("interrupts the current line as soon as the menu opens, before native positioning", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const onInteractionInterrupt = vi.fn();
		let finishPositioning!: () => void;
		windowController.getWorkAreaAt = () => new Promise(resolve => {
			finishPositioning = () => resolve({ position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } });
		});
		await mountPetApp(root, {
			hitTester: createHitTesterSpy(), appearance: createTestAppearance(),
			storage: createStorageStub(), windowController, onInteractionInterrupt,
		});
		const menu = openContextMenu(root);
		expect(onInteractionInterrupt).toHaveBeenCalledOnce();
		await flushMicrotasks(8);
		expect(menu.style.visibility).toBe("hidden");
		finishPositioning();
		await vi.advanceTimersByTimeAsync(0);
		vi.stubGlobal("innerWidth", windowController.windowOuterSize.width);
		vi.stubGlobal("innerHeight", windowController.windowOuterSize.height);
		await vi.advanceTimersByTimeAsync(32);
		expect(menu.style.visibility).toBe("");
		expect(onInteractionInterrupt).toHaveBeenCalledOnce();
	});

	it("does not render a dedicated AI settings custom menu action", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		openContextMenu(root);

		expect(root.querySelector('[data-action="open-ai-settings"]')).toBeNull();
		expect(openPetConsoleWindowMock).not.toHaveBeenCalled();
	});

	it("opens the chat window from the custom menu chat action", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		const menu = openChatWindowFromMenu(root);

		expect(openPetChatWindowMock).toHaveBeenCalledTimes(1);
		expect(openPetChatWindowMock).toHaveBeenCalledWith();
		expect(menu.hidden).toBe(true);
	});

	it("does not expose the frozen pet lab from the custom menu", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		const menu = openContextMenu(root);

		expect(root.querySelector('[data-action="open-lab"]')).toBeNull();
		expect(root.textContent).not.toContain("桌宠实验室");
		expect(menu.hidden).toBe(false);
	});

	it("does not render embedded divider controls in the mounted stage settings panel", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		expect(root.querySelector('[data-setting="divider-percent"]')).toBeNull();
		expect(root.querySelector('[data-setting-output="divider-head"]')).toBeNull();
		expect(root.querySelector('[data-setting-output="divider-body"]')).toBeNull();
		expect(root.textContent).not.toContain("分割线调整");
	});

	it("keeps the context menu inside the viewport bounds with shadow-safe insets", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		const card = root.querySelector<HTMLElement>(".pet-card");
		const menu = root.querySelector<HTMLElement>(".pet-context-menu");

		if (!menu) {
			throw new Error("Expected context menu to mount");
		}

		vi.spyOn(menu, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			width: 108,
			height: 44,
			top: 0,
			right: 108,
			bottom: 44,
			left: 0,
			toJSON: () => ({}),
		});
		root.querySelector<HTMLElement>('[data-action="open-chat"]')!.getBoundingClientRect = () => ({
			x: 140, y: 120, width: 40, height: 40, top: 120, right: 180, bottom: 160, left: 140,
			toJSON: () => ({}),
		} as DOMRect);

		card?.dispatchEvent(
			new MouseEvent("contextmenu", {
				bubbles: true,
				cancelable: true,
				clientX: window.innerWidth + 200,
				clientY: window.innerHeight + 200,
			}),
		);

		expect(Number.parseFloat(menu.style.left)).toBeLessThanOrEqual(
			window.innerWidth - 108 - 18,
		);
		expect(Number.parseFloat(menu.style.top)).toBeLessThanOrEqual(
			window.innerHeight - 44 - 18,
		);

		card?.dispatchEvent(
			new MouseEvent("contextmenu", {
				bubbles: true,
				cancelable: true,
				clientX: 0,
				clientY: 0,
			}),
		);

		expect(Number.parseFloat(menu.style.left)).toBeGreaterThanOrEqual(18);
		expect(Number.parseFloat(menu.style.top)).toBeGreaterThanOrEqual(18);
	});

	it.each([
		{ dwellMs: 100, phase: "pending", hidden: true },
		{ dwellMs: 600, phase: "visible", hidden: false },
	])("requires a fresh hover when the menu took over $phase actions", async ({ dwellMs, hidden }) => {
		stubOverlayHost();
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const onPet = { x: 80, y: 120 };
		windowController.cursorPosition = onPet;
		await mountPetApp(root, {
			hitTester: { async isInteractiveAt({ point }) { return point.x === onPet.x && point.y === onPet.y; } },
			appearance: createTestAppearance(), storage: createStorageStub(), windowController,
		});
		const actions = root.querySelector<HTMLElement>(".pet-hover-actions")!;
		await vi.advanceTimersByTimeAsync(dwellMs);
		expect(actions.hidden).toBe(hidden);

		const menu = openContextMenu(root);
		await vi.advanceTimersByTimeAsync(500);
		expect(menu.hidden).toBe(false);
		expect(actions.hidden).toBe(true);
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		await vi.advanceTimersByTimeAsync(2_500);
		expect(menu.hidden).toBe(true);
		expect(actions.hidden).toBe(true);

		windowController.cursorPosition = { x: -1, y: -1 };
		await vi.advanceTimersByTimeAsync(150);
		windowController.cursorPosition = onPet;
		await vi.advanceTimersByTimeAsync(600);
		expect(actions.hidden).toBe(false);
		window.dispatchEvent(new Event("beforeunload"));
		expect(actions.hidden).toBe(true);
		expect(actions.querySelector("[data-action='open-chat']")).toBeNull();
	});

	it("stops small-window cursor polling and pending quick actions on unload", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		windowController.cursorPosition = { x: 80, y: 120 };
		const poll = vi.spyOn(windowController, "getCursorPosition");
		const hitTester = createHitTesterSpy();
		hitTester.responses.idle = true;
		await mountPetApp(root, {
			hitTester, appearance: createTestAppearance(), storage: createStorageStub(), windowController,
		});
		await vi.advanceTimersByTimeAsync(200);
		expect(poll).toHaveBeenCalled();
		window.dispatchEvent(new Event("beforeunload"));
		poll.mockClear();
		await vi.advanceTimersByTimeAsync(1_000);
		expect(poll).not.toHaveBeenCalled();
		expect(root.querySelector<HTMLElement>(".pet-hover-actions")!.hidden).toBe(true);
	});

	it("dismisses the custom menu when clicking elsewhere in the document", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		const menu = openContextMenu(root);
		expect(menu.hidden).toBe(false);

		document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

		expect(menu.hidden).toBe(true);
	});

	it("waits briefly before dismissing when the pointer moves away without ever entering the menu box", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		const card = root.querySelector<HTMLElement>(".pet-card");
		const menu = root.querySelector<HTMLElement>(".pet-context-menu");

		if (!menu) {
			throw new Error("Expected context menu to mount");
		}

		vi.spyOn(menu, "getBoundingClientRect").mockReturnValue({
			x: 140,
			y: 120,
			width: 108,
			height: 44,
			top: 120,
			right: 248,
			bottom: 164,
			left: 140,
			toJSON: () => ({}),
		});
		root.querySelector<HTMLElement>('[data-action="open-chat"]')!.getBoundingClientRect = () => ({
			x: 140, y: 120, width: 40, height: 40, top: 120, right: 180, bottom: 160, left: 140,
			toJSON: () => ({}),
		} as DOMRect);

		card?.dispatchEvent(
			new MouseEvent("contextmenu", {
				bubbles: true,
				cancelable: true,
				clientX: 80,
				clientY: 120,
			}),
		);

		expect(menu.hidden).toBe(false);

		document.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientX: 32,
				clientY: 120,
			}),
		);

		expect(menu.hidden).toBe(false);

		await vi.advanceTimersByTimeAsync(1999);
		expect(menu.hidden).toBe(false);

		await vi.advanceTimersByTimeAsync(1);
		expect(menu.hidden).toBe(true);
	});

	it("keeps the custom menu open when the pointer returns during the close grace period", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		const card = root.querySelector<HTMLElement>(".pet-card");
		const menu = root.querySelector<HTMLElement>(".pet-context-menu");

		if (!menu) {
			throw new Error("Expected context menu to mount");
		}

		vi.spyOn(menu, "getBoundingClientRect").mockReturnValue({
			x: 140,
			y: 120,
			width: 108,
			height: 44,
			top: 120,
			right: 248,
			bottom: 164,
			left: 140,
			toJSON: () => ({}),
		});
		root.querySelector<HTMLElement>('[data-action="open-chat"]')!.getBoundingClientRect = () => ({
			x: 140, y: 120, width: 40, height: 40, top: 120, right: 180, bottom: 160, left: 140,
			toJSON: () => ({}),
		} as DOMRect);

		card?.dispatchEvent(
			new MouseEvent("contextmenu", {
				bubbles: true,
				cancelable: true,
				clientX: 80,
				clientY: 120,
			}),
		);

		document.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientX: 32,
				clientY: 120,
			}),
		);

		await vi.advanceTimersByTimeAsync(1000);

		document.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientX: 144,
				clientY: 124,
			}),
		);

		await vi.advanceTimersByTimeAsync(2000);
		expect(menu.hidden).toBe(false);
	});

	it("closes after the pointer leaves every circular button even inside the menu host bounds", async () => {
		const root = document.createElement("div");
		await mountPetApp(root, {
			hitTester: createHitTesterSpy(), appearance: createTestAppearance(),
			storage: createStorageStub(), windowController: createWindowControllerSpy(),
		});
		const menu = openContextMenu(root);
		const buttons = Array.from(root.querySelectorAll<HTMLElement>('[data-action]'));
		menu.getBoundingClientRect = () => ({
			x: 100, y: 100, width: 400, height: 180, top: 100, right: 500, bottom: 280, left: 100,
			toJSON: () => ({}),
		} as DOMRect);
		buttons.forEach((button, index) => {
			const x = index < 3 ? 100 : 460;
			const y = 110 + (index % 3) * 50;
			button.getBoundingClientRect = () => ({
				x, y, width: 40, height: 40, top: y, right: x + 40, bottom: y + 40, left: x,
				toJSON: () => ({}),
			} as DOMRect);
		});

		document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 250, clientY: 150 }));
		await vi.advanceTimersByTimeAsync(1999);
		expect(menu.hidden).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(menu.hidden).toBe(true);
	});

	it("keeps the custom menu open when the pet window loses focus", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		const menu = openContextMenu(root);
		expect(menu.hidden).toBe(false);

		await windowController.triggerFocusChange(false);

		expect(menu.hidden).toBe(false);
	});

	it("does not focus the pet window again when opening the custom menu", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		const menu = openContextMenu(root);

		// DComp 右键流程由 spike 侧负责 raise/focus；控制面只做菜单与姿态，
		// 避免迟到的 focus 在菜单关闭后把隐藏宿主重新排到 DComp 前方。
		expect(windowController.focusWindowCalls).toBe(0);
		expect(menu.hidden).toBe(false);
	});

	it("closes the pet window from the custom menu action", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			hitTester: createHitTesterSpy(),
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		const menu = openContextMenu(root);
		const closeAction = root.querySelector<HTMLElement>(
			'[data-action="close-window"]',
		);

		expect(closeAction?.textContent).toBe("关闭桌宠");

		closeAction?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

		expect(windowController.closeWindowCalls).toBe(1);
		expect(menu.hidden).toBe(true);
	});

	it("keeps menu discs interactive while gaps click through and closes after the pointer leaves", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const hitTester: PetHitTester = { async isInteractiveAt(): Promise<boolean> { return false; } };

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			hitTester,
			storage: createStorageStub(),
			windowController,
		});

		await Promise.resolve();
		expect(windowController.setInteractiveCalls).toEqual([false]);

		openContextMenu(root);
		const button = root.querySelector<HTMLElement>('[data-action="open-chat"]');
		button!.getBoundingClientRect = () => ({
			x: 100, y: 100, left: 100, top: 100, right: 140, bottom: 140,
			width: 40, height: 40, toJSON: () => ({}),
		} as DOMRect);
		windowController.cursorPosition = { x: 120, y: 120 };
		await vi.advanceTimersByTimeAsync(120);
		await flushMicrotasks();
		expect(getLastItem(windowController.setInteractiveCalls)).toBe(true);

		// A square corner lies inside the button box but outside its circular hit target.
		windowController.cursorPosition = { x: 139, y: 139 };
		await vi.advanceTimersByTimeAsync(120);
		await flushMicrotasks();
		expect(getLastItem(windowController.setInteractiveCalls)).toBe(false);

		windowController.cursorPosition = { x: window.innerWidth + 200, y: window.innerHeight + 200 };
		await vi.advanceTimersByTimeAsync(120);
		await flushMicrotasks();
		expect(getLastItem(windowController.setInteractiveCalls)).toBe(false);
		expect(root.querySelector<HTMLElement>(".pet-context-menu")?.hidden).toBe(false);

		root
			.querySelector<HTMLElement>(".pet-context-menu")
			?.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
		await vi.advanceTimersByTimeAsync(2000);

		expect(root.querySelector<HTMLElement>(".pet-context-menu")?.hidden).toBe(true);
		expect(getLastItem(windowController.setInteractiveCalls)).toBe(false);
	});

	it("lets transparent resize editing whitespace click through", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const hitTester: PetHitTester = {
			async isInteractiveAt(): Promise<boolean> {
				return false;
			},
		};

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			hitTester,
			storage: createStorageStub(),
			windowController,
		});

		windowController.cursorPosition = { x: 12, y: 12 };
		enterResizeMode(root);
		await vi.advanceTimersByTimeAsync(120);
		await flushMicrotasks();

		expect(getLastItem(windowController.setInteractiveCalls)).toBe(false);
	});

	it("keeps the resize control panel interactive while transparent whitespace passes through", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const hitTester: PetHitTester = {
			async isInteractiveAt(): Promise<boolean> {
				return false;
			},
		};
		const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

		HTMLElement.prototype.getBoundingClientRect =
			function getBoundingClientRectMock(this: HTMLElement) {
				if (this.matches(".pet-resize-actions")) {
					return {
						x: 100,
						y: 100,
						width: 112,
						height: 58,
						top: 100,
						right: 212,
						bottom: 158,
						left: 100,
						toJSON: () => ({}),
					} as DOMRect;
				}

				return originalGetBoundingClientRect.call(this);
			};

		try {
			await mountPetApp(root, {
				appearance: createTestAppearance(),
				hitTester,
				storage: createStorageStub(),
				windowController,
			});

			windowController.cursorPosition = { x: 12, y: 12 };
			enterResizeMode(root);
			await vi.advanceTimersByTimeAsync(120);
			await flushMicrotasks();
			expect(getLastItem(windowController.setInteractiveCalls)).toBe(false);

			windowController.cursorPosition = { x: 186, y: 146 };
			await vi.advanceTimersByTimeAsync(120);
			await flushMicrotasks();

			expect(getLastItem(windowController.setInteractiveCalls)).toBe(true);
		} finally {
			HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
		}
	});

	it("keeps the lower resize action row interactive when the panel rect is clipped", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const hitTester: PetHitTester = {
			async isInteractiveAt(): Promise<boolean> {
				return false;
			},
		};
		const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

		HTMLElement.prototype.getBoundingClientRect =
			function getBoundingClientRectMock(this: HTMLElement) {
				if (this.matches(".pet-resize-actions")) {
					return {
						x: 100,
						y: 100,
						width: 112,
						height: 26,
						top: 100,
						right: 212,
						bottom: 126,
						left: 100,
						toJSON: () => ({}),
					} as DOMRect;
				}

				if (
					this.matches(".pet-resize-actions")
					|| this.matches("[data-resize-scale-label]")
					|| this.matches('[data-action="save-resize"]')
					|| this.matches('[data-action="cancel-resize"]')
				) {
					return {
						x: 0,
						y: 0,
						width: 0,
						height: 0,
						top: 0,
						right: 0,
						bottom: 0,
						left: 0,
						toJSON: () => ({}),
					} as DOMRect;
				}

				return originalGetBoundingClientRect.call(this);
			};

		try {
			await mountPetApp(root, {
				appearance: createTestAppearance(),
				hitTester,
				storage: createStorageStub(),
				windowController,
			});

			windowController.cursorPosition = { x: 156, y: 158 };
			enterResizeMode(root);
			await vi.advanceTimersByTimeAsync(120);
			await flushMicrotasks();

			expect(getLastItem(windowController.setInteractiveCalls)).toBe(true);
		} finally {
			HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
		}
	});

	it("shows resize hit-test debug geometry when enabled", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const hitTester: PetHitTester = {
			async isInteractiveAt(): Promise<boolean> {
				return false;
			},
		};
		const originalUrl = window.location.href;
		const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

		window.history.replaceState({}, "", "http://localhost:3000/?debugResizeHitTest=1");
		HTMLElement.prototype.getBoundingClientRect =
			function getBoundingClientRectMock(this: HTMLElement) {
				if (this.matches(".pet-resize-actions")) {
					return {
						x: 100,
						y: 100,
						width: 112,
						height: 58,
						top: 100,
						right: 212,
						bottom: 158,
						left: 100,
						toJSON: () => ({}),
					} as DOMRect;
				}

				return originalGetBoundingClientRect.call(this);
			};

		try {
			await mountPetApp(root, {
				appearance: createTestAppearance(),
				hitTester,
				storage: createStorageStub(),
				windowController,
			});

			windowController.cursorPosition = { x: 186, y: 146 };
			enterResizeMode(root);
			await vi.advanceTimersByTimeAsync(120);
			await flushMicrotasks();

			const debugOverlay = root.querySelector<HTMLElement>("[data-resize-hit-test-debug]");
			expect(debugOverlay?.hidden).toBe(false);
			expect(debugOverlay?.textContent).toContain("interactive=true");
			expect(debugOverlay?.textContent).toContain("pointer: x=186 y=146");
			expect(debugOverlay?.textContent).toContain("panel: x=100 y=100 w=112 h=58");
		} finally {
			HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
			window.history.replaceState({}, "", originalUrl);
		}
	});

	it("keeps resize controls interactive until the click can dispatch", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const windowController = createWindowControllerSpy();
		const hitTester: PetHitTester = {
			async isInteractiveAt(): Promise<boolean> {
				return false;
			},
		};
		const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

		HTMLElement.prototype.getBoundingClientRect =
			function getBoundingClientRectMock(this: HTMLElement) {
				if (this.matches(".pet-resize-actions")) {
					return {
						x: 100,
						y: 100,
						width: 112,
						height: 58,
						top: 100,
						right: 212,
						bottom: 158,
						left: 100,
						toJSON: () => ({}),
					} as DOMRect;
				}

				if (this.matches('[data-action="save-resize"]')) {
					return {
						x: 100,
						y: 120,
						width: 48,
						height: 24,
						top: 120,
						right: 148,
						bottom: 144,
						left: 100,
						toJSON: () => ({}),
					} as DOMRect;
				}

				return originalGetBoundingClientRect.call(this);
			};

		try {
			await mountPetApp(root, {
				appearance: createTestAppearance(),
				hitTester,
				storage: createStorageStub(),
				windowController,
			});

			const saveButton = root.querySelector<HTMLElement>('[data-action="save-resize"]');
			windowController.cursorPosition = { x: 112, y: 128 };
			enterResizeMode(root);
			await vi.advanceTimersByTimeAsync(120);
			await flushMicrotasks();
			expect(getLastItem(windowController.setInteractiveCalls)).toBe(true);

			saveButton?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
			windowController.cursorPosition = { x: 12, y: 12 };
			window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

			await vi.advanceTimersByTimeAsync(119);
			await flushMicrotasks();
			expect(getLastItem(windowController.setInteractiveCalls)).toBe(true);

			await vi.advanceTimersByTimeAsync(1);
			await flushMicrotasks(4);
			expect(getLastItem(windowController.setInteractiveCalls)).toBe(false);
		} finally {
			HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
		}
	});
});
