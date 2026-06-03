// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { savePetPreferences } from "../state/pet-preferences";
import { mountPetConsoleApp } from "./app";
import {
	createStorageStub,
	createTestAppearance,
	openDividerPanel,
} from "./test-helpers";

const {
	clearConsoleLocalDiagnosticsMock,
	createConsoleLocalDiagnosticCopyMock,
	toastControllerShowMock,
	createPetConsoleToastControllerMock,
	toastControllerDestroyMock,
} = vi.hoisted(() => {
	const clearConsoleLocalDiagnosticsMock = vi.fn(() => Promise.resolve("ok"));
	const createConsoleLocalDiagnosticCopyMock = vi.fn(() =>
		Promise.resolve("{}"),
	);
	const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");
	const toastControllerDestroyMock = vi.fn();

	return {
		clearConsoleLocalDiagnosticsMock,
		createConsoleLocalDiagnosticCopyMock,
		toastControllerShowMock,
		createPetConsoleToastControllerMock: vi.fn(() => ({
			show: toastControllerShowMock,
			dismiss: vi.fn(),
			clear: vi.fn(),
			destroy: toastControllerDestroyMock,
		})),
		toastControllerDestroyMock,
	};
});

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

vi.mock("../diagnostics/local-diagnostics-copy", () => ({
	clearConsoleLocalDiagnostics: clearConsoleLocalDiagnosticsMock,
	createConsoleLocalDiagnosticCopy: createConsoleLocalDiagnosticCopyMock,
	createConsoleLocalDiagnosticSummary: () => ({
		copyText: "",
		eventCount: 0,
		nativeStatus: "unknown",
	}),
}));

describe("console app", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		clearConsoleLocalDiagnosticsMock.mockClear();
		createConsoleLocalDiagnosticCopyMock.mockClear();
		toastControllerShowMock.mockClear();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerDestroyMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("ignores the removed nav active style demo query and renders the normal console shell", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&demo=nav-active-styles",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root.querySelector('[data-console-demo="nav-active-styles"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-console-panel="overview"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-summary="hero"]')).not.toBeNull();
		expect(root.querySelectorAll("[data-console-nav]")).toHaveLength(7);
		expect(
			root.querySelector(".pet-console-shell > .pet-shell-titlebar-drag-region")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(
			root.querySelector(".pet-console-sidebar__intro")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(
			root
				.querySelector('[data-console-nav="overview"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.textContent).toContain("Control Panel");
	});

	it("mounts one persistent toast host outside the rerendered console markup", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const toastHost = root.querySelector<HTMLElement>(
			"[data-console-toast-host]",
		);

		expect(toastHost).not.toBeNull();
		expect(createPetConsoleToastControllerMock).toHaveBeenCalledTimes(1);

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();
		root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();

		expect(root.querySelector("[data-console-toast-host]")).toBe(toastHost);
		expect(createPetConsoleToastControllerMock).toHaveBeenCalledTimes(1);
	});

	it("renders a summary-first overview with lightweight navigation and keeps divider access inside traits", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1.5,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			appearanceSources: {
				idle: "data:image/png;base64,idle",
			},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const navItems = Array.from(
			root.querySelectorAll<HTMLElement>("[data-console-nav]"),
		);

		expect(navItems).toHaveLength(7);
		expect(
			navItems.map((item) =>
				item.querySelector("[data-console-nav-label]")?.textContent?.trim(),
			),
		).toEqual([
			"概览",
			"桌宠套组",
			"桌宠属性",
			"AI 设置",
			"动作编辑",
			"图片库",
			"高级",
		]);
		expect(root.querySelector(".pet-console-shell")).not.toBeNull();
		expect(root.querySelector("[data-console-shell-layout]")).toBeNull();
		expect(root.querySelector(".pet-console-shell--overview")).toBeNull();
		expect(
			root
				.querySelector('[data-console-nav="overview"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(
			root.querySelector('[data-console-panel="overview"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-panel="assets"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="advanced"]')).toBeNull();
		expect(root.querySelector('[data-console-nav="parameters"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="parameters"]')).toBeNull();
		expect(root.querySelector('[data-console-nav="divider"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="divider"]')).toBeNull();
		expect(root.querySelector('[data-console-summary="hero"]')).not.toBeNull();
		expect(root.querySelectorAll("[data-console-summary-row]")).toHaveLength(6);
		expect(
			root.querySelector('[data-console-summary-row][data-console-target="advanced"]'),
		).toBeNull();
		expect(root.querySelector("[data-local-diagnostic-summary]")).toBeNull();
		expect(root.querySelector("[data-console-overview-grid]")).toBeNull();
		expect(root.textContent).toContain("Control Panel");
	});

	it("keeps local diagnostics under the advanced section", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=advanced",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="advanced"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="advanced"]')).not.toBeNull();
		expect(root.querySelector("[data-local-diagnostic-summary]")).not.toBeNull();
		expect(root.querySelector("[data-local-diagnostic-copy]")).not.toBeNull();
		expect(root.querySelector("[data-local-diagnostic-clear]")).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	it("clears local diagnostics from the advanced section", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=advanced",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLButtonElement>("[data-local-diagnostic-clear]")?.click();
		await Promise.resolve();

		expect(clearConsoleLocalDiagnosticsMock).toHaveBeenCalledTimes(1);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "诊断已清除",
			message: "已清除最近本机诊断。",
			tone: "success",
		});
	});

	it("opens the intended panel when clicking an overview summary row", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(root.querySelector("[data-console-shell-layout]")).toBeNull();

		const assetsSummaryRow = root.querySelector<HTMLElement>(
			'[data-console-summary-row][data-console-target="assets"]',
		);

		if (!assetsSummaryRow) {
			throw new Error("Expected overview summary row for assets to mount");
		}

		assetsSummaryRow.click();

		expect(root.querySelector("[data-console-shell-layout]")).toBeNull();
		expect(root.querySelector(".pet-console-shell--overview")).toBeNull();
		expect(
			root
				.querySelector('[data-console-nav="assets"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="assets"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	it("honors the requested console section from the url", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=gallery",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="gallery"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="gallery"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	it("returns a cleanup function that unregisters the storage listener", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const addEventListenerSpy = vi.spyOn(window, "addEventListener");
		const removeEventListenerSpy = vi.spyOn(window, "removeEventListener");

		const cleanup = mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(typeof cleanup).toBe("function");

		cleanup?.();

		const storageListener = addEventListenerSpy.mock.calls.find(
			([type]) => type === "storage",
		)?.[1];
		expect(storageListener).toBeTypeOf("function");
		expect(removeEventListenerSpy).toHaveBeenCalledWith(
			"storage",
			storageListener,
		);
		expect(toastControllerDestroyMock).toHaveBeenCalledTimes(1);
	});

	it("cleans up divider drag listeners when switching sections", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const removeEventListenerSpy = vi.spyOn(window, "removeEventListener");

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openDividerPanel(root);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!dividerHandle) {
			throw new Error("Expected divider handle to mount");
		}

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientY: 20,
			}),
		);
		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		const removedListenerTypes = removeEventListenerSpy.mock.calls.map(
			([type]) => type,
		);
		expect(removedListenerTypes).toContain("mousemove");
		expect(removedListenerTypes).toContain("mouseup");
	});

	it("honors the requested pet-suite section from the url", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=suite",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="suite"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="suite"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

});
