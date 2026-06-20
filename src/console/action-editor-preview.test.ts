// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { savePetPreferences } from "../state/pet-preferences";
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

	it("keeps the level-1 action editor focused on material gallery rows instead of runtime preview cards", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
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
		expect(detailsButton?.textContent).toContain("管理素材");
		expect(actionCard.querySelector("[data-action-editor-preview-overlay]")).toBeNull();
	});

	it("keeps action template playback context as row summary and detail inspector controls", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);
		const shyCard = getActionEditorActionCard(root, "feedback-shy");

		expect(shyCard.textContent).toContain("循环播放");
		expect(shyCard.querySelector("[data-action-editor-runtime-preview]")).toBeNull();

		shyCard
			.querySelector<HTMLButtonElement>(
				'[data-action-editor-manage-materials="feedback-shy"]',
			)
			?.click();

		const detailPage = root.querySelector<HTMLElement>(
			'[data-action-editor-material-manager="feedback-shy"]',
		);
		const actionTemplateSelect = detailPage?.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);
		const playback = detailPage?.querySelector<HTMLElement>(
			'[data-action-editor-template-playback="feedback-shy"]',
		);

		expect(detailPage).not.toBeNull();
		expect(actionTemplateSelect?.value).toBe("smug-tilt");
		expect(playback?.textContent).toContain("循环播放");
	});

	it("renders runtime motion preview in the custom action-group create form", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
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
});
