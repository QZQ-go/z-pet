// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPetApp, resolvePetLayoutContract } from "../pet-app";
import {
	DEFAULT_PET_REST_CONFIG,
} from "../runtime/pet-runtime-contract";
import { savePetPreferences } from "../state/pet-preferences";
import {
	createHitTesterSpy,
	createStorageStub,
	createTestAppearance,
	createWindowControllerSpy,
	enterResizeMode,
	getLastItem,
	openChatWindowFromMenu,
	openContextMenu,
	openLabWindowFromMenu,
	openSettingsConsole,
} from "./test-helpers";

const {
	openPetConsoleWindowMock,
	closePetConsoleWindowMock,
	isPetConsoleWindowOpenMock,
	openPetChatWindowMock,
	openPetLabWindowMock,
} = vi.hoisted(() => ({
	openPetConsoleWindowMock: vi.fn(async () => undefined),
	closePetConsoleWindowMock: vi.fn(async () => undefined),
	isPetConsoleWindowOpenMock: vi.fn(async () => false),
	openPetChatWindowMock: vi.fn(async () => undefined),
	openPetLabWindowMock: vi.fn(async () => undefined),
}));

vi.mock("../shell/pet-console-window", () => ({
	openPetConsoleWindow: openPetConsoleWindowMock,
	closePetConsoleWindow: closePetConsoleWindowMock,
	isPetConsoleWindowOpen: isPetConsoleWindowOpenMock,
}));

vi.mock("../shell/pet-chat-window", () => ({
	openPetChatWindow: openPetChatWindowMock,
}));

vi.mock("../shell/pet-lab-window", () => ({
	openPetLabWindow: openPetLabWindowMock,
}));

describe("pet-app control surface", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		openPetConsoleWindowMock.mockClear();
		closePetConsoleWindowMock.mockClear();
		isPetConsoleWindowOpenMock.mockClear();
		isPetConsoleWindowOpenMock.mockResolvedValue(false);
		openPetChatWindowMock.mockClear();
		openPetLabWindowMock.mockClear();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		openPetConsoleWindowMock.mockClear();
		closePetConsoleWindowMock.mockClear();
		isPetConsoleWindowOpenMock.mockClear();
		openPetChatWindowMock.mockClear();
		openPetLabWindowMock.mockClear();
	});

	it("opens the custom menu on right click and enters resize mode", async () => {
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

		const resizeHandles = Array.from(
			root.querySelectorAll<HTMLElement>(".pet-resize-handle"),
		);
		const menu = root.querySelector<HTMLElement>(".pet-context-menu");
		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		);
		const slider = root.querySelector<HTMLInputElement>("[data-resize-slider]");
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
		expect(resizeHandles.every((handle) => handle.hidden)).toBe(true);
		expect(slider?.hidden).toBe(false);
		expect(slider?.value).toBe("100");
		expect(scaleLabel?.hidden).toBe(false);
		expect(scaleLabel?.textContent).toBe("100%");
		expect(saveButton?.hidden).toBe(false);
		expect(cancelButton?.hidden).toBe(false);
		expect(getLastItem(windowController.minWindowSizeCalls)).toEqual(
			resolvePetLayoutContract(1, true).windowSize,
		);
	});

	it("opens resize mode from the persisted 50 percent scale instead of jumping to 100 percent", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		savePetPreferences(storage, {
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
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		enterResizeMode(root);

		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		);
		const slider = root.querySelector<HTMLInputElement>("[data-resize-slider]");

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(0.5);
		expect(slider?.value).toBe("50");
		expect(scaleLabel?.textContent).toBe("50%");
	});

	it("clamps resize mode to the 100 percent user-facing max when the configured scale is larger", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		savePetPreferences(storage, {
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
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		enterResizeMode(root);

		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		);
		const slider = root.querySelector<HTMLInputElement>("[data-resize-slider]");

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
		expect(slider?.max).toBe("100");
		expect(slider?.value).toBe("100");
		expect(scaleLabel?.textContent).toBe("100%");
	});

	it("keeps the mounted display at the effective 100 percent max when stored configured scale is larger", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		savePetPreferences(storage, {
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
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);
	});

	it("opens resize mode from the configured 100 percent scale at 827px available height", async () => {
		const storage = createStorageStub();
		const root = document.createElement("div");

		savePetPreferences(storage, {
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
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		expect(Number(root.style.getPropertyValue("--pet-scale"))).toBe(1);

		enterResizeMode(root);

		const scaleLabel = root.querySelector<HTMLElement>(
			"[data-resize-scale-label]",
		);
		const slider = root.querySelector<HTMLInputElement>("[data-resize-slider]");

		expect(slider?.value).toBe("100");
		expect(scaleLabel?.textContent).toBe("100%");
	});

	it("opens the control console overview from the custom menu settings action", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		openSettingsConsole(root);
		await Promise.resolve();

		expect(openPetConsoleWindowMock).toHaveBeenCalledTimes(1);
		expect(openPetConsoleWindowMock).toHaveBeenCalledWith();
		expect(
			root.querySelector<HTMLElement>(".pet-settings-panel")?.hidden,
		).toBe(true);
	});

	it("does not render a dedicated AI settings custom menu action", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		openContextMenu(root);

		expect(root.querySelector('[data-action="open-ai-settings"]')).toBeNull();
		expect(openPetConsoleWindowMock).not.toHaveBeenCalled();
	});

	it("closes the control console from the custom menu when it is already open", async () => {
		const root = document.createElement("div");
		isPetConsoleWindowOpenMock.mockResolvedValue(true);

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		openSettingsConsole(root);
		await Promise.resolve();

		expect(openPetConsoleWindowMock).not.toHaveBeenCalled();
		expect(closePetConsoleWindowMock).toHaveBeenCalledTimes(1);
	});

	it("opens the chat window from the custom menu chat action", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		const menu = openChatWindowFromMenu(root);

		expect(openPetChatWindowMock).toHaveBeenCalledTimes(1);
		expect(openPetChatWindowMock).toHaveBeenCalledWith();
		expect(menu.hidden).toBe(true);
	});

	it("opens the desktop pet lab window from the custom menu lab action", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController: createWindowControllerSpy(),
		});

		const menu = openLabWindowFromMenu(root);

		expect(openPetLabWindowMock).toHaveBeenCalledTimes(1);
		expect(openPetLabWindowMock).toHaveBeenCalledWith();
		expect(menu.hidden).toBe(true);
	});

	it("does not render embedded divider controls in the mounted stage settings panel", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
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

	it("dismisses the custom menu when clicking elsewhere in the document", async () => {
		const root = document.createElement("div");

		await mountPetApp(root, {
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

	it("keeps the custom menu open when the pet window loses focus", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		const menu = openContextMenu(root);
		expect(menu.hidden).toBe(false);

		await windowController.triggerFocusChange(false);

		expect(menu.hidden).toBe(false);
	});

	it("activates the pet window before opening the custom menu", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			windowController,
		});

		const menu = openContextMenu(root);

		expect(windowController.focusWindowCalls).toBe(1);
		expect(menu.hidden).toBe(false);
	});

	it("closes the pet window from the custom menu action", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		await mountPetApp(root, {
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

	it("keeps the window interactive while the custom menu is open", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const hitTester = createHitTesterSpy();

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			hitTester,
			storage: createStorageStub(),
			windowController,
		});

		await Promise.resolve();
		expect(windowController.setInteractiveCalls).toEqual([false]);

		openContextMenu(root);
		expect(windowController.setInteractiveCalls).toEqual([false, true]);

		windowController.cursorPosition = {
			x: window.innerWidth + 200,
			y: window.innerHeight + 200,
		};
		await vi.advanceTimersByTimeAsync(120);

		expect(windowController.setInteractiveCalls).toEqual([false, true]);

		root
			.querySelector<HTMLElement>(".pet-context-menu")
			?.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
		await vi.advanceTimersByTimeAsync(2000);

		expect(windowController.setInteractiveCalls).toEqual([false, true]);
	});
});
