// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
	createStorageStub,
	createTestAppearance,
	openDividerPanel,
} from "./test-helpers";
import { readSandboxPreferences, flushMicrotasks, seedSandboxPreferences } from "../pet-app/test-helpers";

const { createPetConsoleToastControllerMock, toastControllerShowMock } =
	vi.hoisted(() => {
		const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");

		return {
			createPetConsoleToastControllerMock: vi.fn(() => ({
				show: toastControllerShowMock,
				dismiss: vi.fn(),
				clear: vi.fn(),
				destroy: vi.fn(),
			})),
			toastControllerShowMock,
		};
	});

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

function mockDividerPreviewFrameRect(previewFrame: HTMLElement): void {
	previewFrame.getBoundingClientRect = () =>
		({
			x: 0,
			y: 100,
			left: 0,
			top: 100,
			right: 320,
			bottom: 300,
			width: 320,
			height: 200,
			toJSON: () => ({}),
		}) satisfies DOMRect;
}

describe("divider-panel", () => {
	afterEach(() => {
		document.body.innerHTML = "";
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("opens the preview menu with arrow keys and returns focus on Escape", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const trigger = root.querySelector<HTMLButtonElement>("[data-traits-preview-menu-trigger]")!;
		const menu = root.querySelector<HTMLElement>("[data-traits-preview-menu]")!;
		const action = root.querySelector<HTMLButtonElement>("[data-traits-divider-open]")!;
		// ZP-2026-0097.5：人格预览菜单项接共享 pet-ui-menu__item。
		expect(action.classList.contains("pet-ui-menu__item")).toBe(true);
		expect(action.classList.contains("pet-context-menu__action")).toBe(false);

		trigger.focus();
		trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
		expect(menu.hidden).toBe(false);
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		expect(document.activeElement).toBe(action);

		action.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(menu.hidden).toBe(true);
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(trigger);

		trigger.click();
		trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(menu.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
		cleanup();
	});

	it("opens divider calibration directly over the traits preview", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 35,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openDividerPanel(root);

		expect(root.querySelector('[data-console-panel="traits"]')).not.toBeNull();
		expect(root.querySelector("[data-divider-editor]")?.hasAttribute("hidden")).toBe(false);
		expect(
			root.querySelector(".pet-console-traits-preview__stage [data-divider-editor]"),
		).not.toBeNull();
		expect(
			root.querySelector("[data-traits-preview-menu-trigger]")?.hasAttribute("hidden"),
		).toBe(true);
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(
			root.querySelector('[data-console-panel-tone="advanced"]'),
		).toBeNull();
		expect(root.querySelector('[data-console-summary="divider"]')).toBeNull();
		expect(root.querySelector("[data-divider-direct-control]")).toBeNull();
		expect(root.textContent).not.toContain(
			"直接抓住预览中的细线向上或向下拖动",
		);
		const dividerHelp = root.querySelector<HTMLElement>("[data-divider-help]");
		const dividerHelpTooltip = root.querySelector<HTMLElement>(
			"[data-divider-help-tooltip]",
		);

		expect(dividerHelp?.textContent?.trim()).toBe("");
		expect(
			dividerHelp?.querySelector("[data-divider-help-icon]"),
		).not.toBeNull();
		expect(dividerHelp?.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
			"true",
		);
		expect(dividerHelp?.getAttribute("aria-label")).toBe("查看分割线拖动说明");
		expect(dividerHelp?.getAttribute("aria-describedby")).toBe(
			"console-divider-help-tooltip",
		);
		expect(dividerHelpTooltip?.getAttribute("role")).toBe("tooltip");
		expect(dividerHelpTooltip?.textContent).toContain(
			"把鼠标放到预览中的横线上拖动；键盘用户可聚焦横线后用 ↑ / ↓ 或 PageUp / PageDown 调整。",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		expect(dividerHandle?.getAttribute("role")).toBe("slider");
		expect(dividerHandle?.getAttribute("aria-orientation")).toBe("vertical");
		expect(dividerHandle?.getAttribute("aria-valuenow")).toBe("35");
		expect(dividerHandle?.getAttribute("aria-valuetext")).toBe(
			"Head area 35%, Shy area 65%",
		);
		expect(
			root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]'),
		).toBeNull();
		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("35");
		expect(
			root.querySelector<HTMLImageElement>("[data-divider-preview-image]"),
		).toBeNull();
		expect(
			root.querySelector<HTMLImageElement>(
				".pet-console-traits-preview__image",
			),
		).not.toBeNull();
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")
				?.textContent,
		).toContain("Head pat");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")
				?.textContent,
		).toContain("35%");
		expect(
			root.querySelector("[data-setting-output='divider-head']"),
		).toBeNull();
		expect(
			root.querySelector("[data-setting-output='divider-body']"),
		).toBeNull();
		expect(root.querySelector("[data-divider-readout]")).toBeNull();
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-body]")
				?.textContent,
		).toContain("65%");
	});

	it("keeps keyboard divider changes as a draft until users save from the traits preview", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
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
			new KeyboardEvent("keydown", {
				bubbles: true,
				key: "PageUp",
			}),
		);
		for (let stepIndex = 0; stepIndex < 5; stepIndex += 1) {
			dividerHandle.dispatchEvent(
				new KeyboardEvent("keydown", {
					bubbles: true,
					key: "ArrowUp",
				}),
			);
		}

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(50);
		expect(
			root
				.querySelector('[data-console-nav="traits"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="traits"]')).not.toBeNull();
		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("35");
		expect(dividerHandle.getAttribute("aria-valuenow")).toBe("35");
		expect(dividerHandle.getAttribute("aria-valuetext")).toBe(
			"Head area 35%, Shy area 65%",
		);
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")
				?.textContent,
		).toContain("35%");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-body]")
				?.textContent,
		).toContain("65%");

		root.querySelector<HTMLButtonElement>("[data-divider-save]")?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(35);
		expect(root.querySelector("[data-divider-editor]")?.hasAttribute("hidden")).toBe(true);
		expect(
			root.querySelector("[data-traits-preview-menu-trigger]")?.hasAttribute("hidden"),
		).toBe(false);
	});

	it("lets users drag the preview divider line and persist the draft on save", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openDividerPanel(root);

		const previewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!previewFrame || !dividerHandle) {
			throw new Error("Expected draggable divider preview controls to mount");
		}

		mockDividerPreviewFrameRect(previewFrame);

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientY: 200,
			}),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientY: 170,
			}),
		);
		window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(50);
		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("35");
		expect(dividerHandle.getAttribute("aria-valuenow")).toBe("35");
		expect(dividerHandle.getAttribute("aria-valuetext")).toBe(
			"Head area 35%, Shy area 65%",
		);
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")
				?.textContent,
		).toContain("35%");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-body]")
				?.textContent,
		).toContain("65%");

		root.querySelector<HTMLButtonElement>("[data-divider-save]")?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(35);
	});

	it("cancels divider draft changes and reopens with the persisted ratio", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		document.body.append(root);

		await mountPetConsoleApp(root, {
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
			new KeyboardEvent("keydown", {
				bubbles: true,
				key: "PageUp",
			}),
		);

		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("40");

		root.querySelector<HTMLButtonElement>("[data-divider-cancel]")?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(50);
		expect(root.querySelector("[data-divider-editor]")?.hasAttribute("hidden")).toBe(true);
		expect(document.activeElement).toBe(
			root.querySelector("[data-traits-preview-menu-trigger]"),
		);

		openDividerPanel(root);

		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("50");
		expect(
			root.querySelector<HTMLElement>("[data-divider-handle]")?.getAttribute(
				"aria-valuenow",
			),
		).toBe("50");
	});

	it("shows a success toast when the divider ratio is committed with a new value", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openDividerPanel(root);

		const previewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!previewFrame || !dividerHandle) {
			throw new Error("Expected divider drag controls to mount");
		}

		mockDividerPreviewFrameRect(previewFrame);

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientY: 200,
			}),
		);
		expect(dividerHandle.getAttribute("aria-grabbed")).toBe("true");
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientY: 170,
			}),
		);
		window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
		expect(dividerHandle.getAttribute("aria-grabbed")).toBe("false");

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(50);
		root.querySelector<HTMLButtonElement>("[data-divider-save]")?.click();

		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "分区比例已保存",
			message: "Head area 35%",
			tone: "success",
		});
	});

	it("does not replace the active divider handle node while dragging", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openDividerPanel(root);

		const previewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!previewFrame || !dividerHandle) {
			throw new Error("Expected divider handle to mount");
		}

		mockDividerPreviewFrameRect(previewFrame);

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientY: 200,
			}),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientY: 170,
			}),
		);

		expect(root.querySelector("[data-divider-handle]")).toBe(dividerHandle);
		expect(root.contains(dividerHandle)).toBe(true);

		window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
	});
});
