// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { loadPetPreferences, savePetPreferences } from "../state/pet-preferences";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
	createStorageStub,
	createTestAppearance,
	openDividerPanel,
} from "./test-helpers";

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

vi.mock("../pet-console-toast", () => ({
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

	it("switches to the divider page and renders the persisted divider preview around the idle asset", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 35,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openDividerPanel(root);

		expect(root.querySelector('[data-console-panel="divider"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(
			root.querySelector('[data-console-panel-tone="advanced"]'),
		).not.toBeNull();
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
			root
				.querySelector<HTMLImageElement>("[data-divider-preview-image]")
				?.getAttribute("src"),
		).toBe("/idle.webp");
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

	it("persists keyboard divider changes, updates the preview, and keeps the divider page active", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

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

		expect(loadPetPreferences(storage).dividerPercent).toBe(35);
		expect(
			root
				.querySelector('[data-console-nav="divider"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="divider"]')).not.toBeNull();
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
	});

	it("lets users drag the preview divider line to persist the divider ratio directly", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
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

		expect(loadPetPreferences(storage).dividerPercent).toBe(35);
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
	});

	it("shows a success toast when the divider ratio is committed with a new value", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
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

		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "分区比例已保存",
			message: "Head area 35%",
			tone: "success",
		});
	});

	it("does not replace the active divider handle node while dragging", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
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
