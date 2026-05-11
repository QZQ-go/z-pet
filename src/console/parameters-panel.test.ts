// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { loadPetPreferences, savePetPreferences } from "../state/pet-preferences";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
	createStorageStub,
	createTestAppearance,
	openParametersPanel,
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

describe("parameters-panel", () => {
	afterEach(() => {
		document.body.innerHTML = "";
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("shows rhythm controls first and keeps advanced actions inside collapsed details", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openParametersPanel(root);

		const panel = root.querySelector<HTMLElement>(
			'[data-console-panel="parameters"]',
		);
		const primaryControls = root.querySelector<HTMLElement>(
			'[data-console-primary-controls="parameters"]',
		);
		const summary = root.querySelector<HTMLElement>(
			'[data-console-summary="parameters"]',
		);

		expect(panel).not.toBeNull();
		expect(primaryControls).not.toBeNull();
		expect(summary).not.toBeNull();

		if (!summary || !primaryControls) {
			throw new Error(
				"Expected parameter summary and primary controls to mount",
			);
		}

		expect(
			summary.compareDocumentPosition(primaryControls) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();

		const advanced = root.querySelector<HTMLDetailsElement>(
			'[data-console-advanced="parameters"]',
		);
		const resetAllAction = root.querySelector<HTMLElement>(
			'[data-action="reset-all"]',
		);

		expect(advanced).not.toBeNull();
		expect(advanced?.open).toBe(false);
		expect(advanced?.querySelector("summary")).not.toBeNull();
		expect(resetAllAction).not.toBeNull();
		expect(advanced?.contains(resetAllAction as Node)).toBe(true);
	});

	it("switches to parameter management and renders the persisted runtime metrics and sliders", () => {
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

		openParametersPanel(root);

		expect(
			root
				.querySelector('[data-console-nav="parameters"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(
			root.querySelector('[data-console-panel="parameters"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(
			root.querySelector('[data-console-metric="scale"]')?.textContent,
		).toBe("1.50x");
		expect(
			root.querySelector('[data-console-metric="idle-rest-delay"]')
				?.textContent,
		).toBe("12s");

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);
		const restDurationInput = root.querySelector<HTMLInputElement>(
			'[data-setting="rest-duration"]',
		);

		if (!idleRestDelayInput || !restDurationInput) {
			throw new Error("Expected console sliders to mount");
		}

		idleRestDelayInput.value = "5000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));
		restDurationInput.value = "2500";
		restDurationInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(loadPetPreferences(storage).restConfig).toMatchObject({
			idleRestDelayMs: 5000,
			restDurationMs: 2500,
		});
	});

	it("shows success toasts when rhythm parameters are committed with changed values", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openParametersPanel(root);

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);
		const restDurationInput = root.querySelector<HTMLInputElement>(
			'[data-setting="rest-duration"]',
		);

		if (!idleRestDelayInput || !restDurationInput) {
			throw new Error("Expected console sliders to mount");
		}

		idleRestDelayInput.value = "15000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));
		idleRestDelayInput.dispatchEvent(new Event("change", { bubbles: true }));
		restDurationInput.value = "2500";
		restDurationInput.dispatchEvent(new Event("input", { bubbles: true }));
		restDurationInput.dispatchEvent(new Event("change", { bubbles: true }));

		expect(toastControllerShowMock).toHaveBeenNthCalledWith(1, {
			title: "休息前等待已保存",
			message: "15s",
			tone: "success",
		});
		expect(toastControllerShowMock).toHaveBeenNthCalledWith(2, {
			title: "休息时长已保存",
			message: "2.5s",
			tone: "success",
		});
	});

	it("keeps the active parameter section after a slider-driven rerender", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openParametersPanel(root);

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);

		if (!idleRestDelayInput) {
			throw new Error("Expected idle rest delay slider to mount");
		}

		idleRestDelayInput.value = "5000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(
			root
				.querySelector('[data-console-nav="parameters"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(
			root.querySelector('[data-console-panel="parameters"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(
			root.querySelector('[data-setting="idle-rest-delay"]'),
		).not.toBeNull();
	});

	it("preserves externally written shared preferences when the console updates only rest settings", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openParametersPanel(root);

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			dividerPercent: 35,
		});

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);
		const restDurationInput = root.querySelector<HTMLInputElement>(
			'[data-setting="rest-duration"]',
		);

		if (!idleRestDelayInput || !restDurationInput) {
			throw new Error("Expected console sliders to mount");
		}

		idleRestDelayInput.value = "5000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));
		restDurationInput.value = "2500";
		restDurationInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(loadPetPreferences(storage)).toMatchObject({
			petScale: 1,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 5000,
				restDurationMs: 2500,
			},
			appearanceSources: {},
			gallerySystemItemNames: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			dividerPercent: 35,
		});
	});

	it("does not replace the active parameter slider node while dragging", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openParametersPanel(root);

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);

		if (!idleRestDelayInput) {
			throw new Error("Expected idle rest delay slider to mount");
		}

		idleRestDelayInput.focus();
		idleRestDelayInput.value = "5000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector('[data-setting="idle-rest-delay"]')).toBe(
			idleRestDelayInput,
		);
		expect(document.activeElement).toBe(idleRestDelayInput);
	});

	it("reset-all clears asset overrides and rest config while preserving scale, divider percent, gallery items, and actionEditor action-group settings", () => {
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
				working: "data:image/png;base64,working",
			},
			actionEditorActionGroupSettings: {
				working: {
					durationMs: 6_500,
					selectedAppliedActionId: null,
				},
			},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "安静待机",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			dividerPercent: 35,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openParametersPanel(root);

		const advanced = root.querySelector<HTMLDetailsElement>(
			'[data-console-advanced="parameters"]',
		);
		const resetAllButton = root.querySelector<HTMLButtonElement>(
			'[data-action="reset-all"]',
		);

		if (!advanced || !resetAllButton) {
			throw new Error("Expected advanced reset controls to mount");
		}

		advanced.open = true;
		resetAllButton.click();

		expect(loadPetPreferences(storage)).toMatchObject({
			petScale: 1.5,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			gallerySystemItemNames: {},
			actionEditorActionGroupSettings: {
				working: {
					durationMs: 6_500,
					selectedAppliedActionId: null,
				},
			},
			createdActionGroups: [],
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "安静待机",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			dividerPercent: 35,
		});
	});
});
