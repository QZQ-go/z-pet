// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
	PREFERENCES_KEY,
	savePetPreferences,
} from "../state/pet-preferences";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { mountPetConsoleApp } from "./app";
import {
	createStorageStub,
	createTestAppearance,
	expectActionEditorRuntimePreview,
	getActionEditorActionCard,
	openActionEditorAdvancedEditor,
	openActionEditorCreateGroupForm,
	openRestPhoneActionEditorCard,
} from "./test-helpers";
import { createActionEditorOncePreviewLifecycleController } from "./action-editor-preview-lifecycle";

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

describe("action-editor-preview", () => {
	afterEach(() => {
		document.body.innerHTML = "";
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("keeps the level-1 action editor focused on material gallery rows instead of runtime preview cards", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);
		const addTile = actionCard.querySelector<HTMLButtonElement>(
			'[data-action-editor-add-material="rest-phone"]',
		);
		const detailsButton = actionCard.querySelector<HTMLButtonElement>(
			'[data-action-editor-manage-materials="rest-phone"]',
		);

		expect(actionCard.classList.contains("pet-action-editor-gallery-row")).toBe(true);
		expect(actionCard.querySelector("[data-action-editor-preview-trigger]")).toBeNull();
		expect(actionCard.querySelector("[data-action-editor-preview-stage]")).toBeNull();
		expect(actionCard.querySelector("[data-action-editor-runtime-preview]")).toBeNull();
		expect(addTile).not.toBeNull();
		expect(addTile?.textContent).toContain("添加素材");
		expect(detailsButton?.textContent).toContain("管理");
		expect(actionCard.querySelector("[data-action-editor-preview-overlay]")).toBeNull();
	});

	it("keeps action template playback context as row summary and detail inspector controls", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "smug-tilt",
				},
			},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);
		const shyCard = getActionEditorActionCard(root, "feedback-shy");

		expect(shyCard.textContent).toContain("循环播放");
		expect(
			shyCard.querySelector("[data-action-editor-runtime-preview]"),
		).not.toBeNull();

		const actionTemplateSelect = shyCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);
		const playback = shyCard.querySelector<HTMLElement>(
			'[data-action-editor-template-playback="feedback-shy"]',
		);

		expect(actionTemplateSelect?.value).toBe("smug-tilt");
		expect(playback?.textContent).toContain("循环播放");
	});

	it("renders runtime motion preview in the custom action-group create form", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const form = openActionEditorCreateGroupForm(root);
		const previewImage = form.querySelector<HTMLImageElement>(
			"[data-action-editor-create-group-image-preview]",
		);

		expectActionEditorRuntimePreview(form, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "paw-tap",
			playbackMode: "once",
			effectPresets: "overshoot-bounce micro-tilt",
		});
		expect(previewImage?.dataset.settingsPreview).toBe("rest-phone");
		expect(previewImage?.getAttribute("alt")).toBe("手机动作组 副本");
	});

	it("keeps the custom action-group preview mounted when another window only stores pet position", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const preview = expectActionEditorRuntimePreview(form, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "paw-tap",
			playbackMode: "once",
			effectPresets: "overshoot-bounce micro-tilt",
		});
		const oldValue = storage.getItem(PREFERENCES_KEY);
		createPetPreferencesService({ storage }).setPetWindowPosition({
			x: 120,
			y: 240,
		});
		window.dispatchEvent(
			new StorageEvent("storage", {
				key: PREFERENCES_KEY,
				oldValue,
				newValue: storage.getItem(PREFERENCES_KEY),
			}),
		);

		expect(root.querySelector("[data-action-editor-runtime-preview]")).toBe(
			preview,
		);
	});

	it("does not stack duplicate once preview timers when armed repeatedly", () => {
		vi.useFakeTimers();
		const root = document.createElement("div");
		root.innerHTML = `
			<div data-action-editor-preview-stage="runtime-action">
				<div
					data-action-editor-runtime-preview="action"
					data-pet-playback-mode="once"
					data-pet-applied-action-id="paw-tap"
					data-action-editor-preview-action-id="paw-tap"
					data-action-editor-preview-effect-presets="overshoot-bounce micro-tilt"
					data-pet-effect-presets="overshoot-bounce micro-tilt"
				></div>
			</div>
		`;
		document.body.append(root);
		const lifecycle = createActionEditorOncePreviewLifecycleController(root);
		const preview = root.querySelector<HTMLElement>(
			"[data-action-editor-runtime-preview]",
		);

		if (!preview) {
			throw new Error("Expected once preview fixture to mount");
		}

		lifecycle.arm();
		lifecycle.arm();
		vi.advanceTimersByTime(980);

		expect(preview.dataset.actionEditorRuntimePreview).toBe("idle");

		lifecycle.arm();
		vi.advanceTimersByTime(3020);

		expect(preview.dataset.actionEditorRuntimePreview).toBe("action");

		vi.advanceTimersByTime(979);
		expect(preview.dataset.actionEditorRuntimePreview).toBe("action");

		vi.advanceTimersByTime(1);
		expect(preview.dataset.actionEditorRuntimePreview).toBe("idle");

		lifecycle.clear();
		vi.useRealTimers();
	});
});
