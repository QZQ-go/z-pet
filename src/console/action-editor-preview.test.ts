// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { seedSandboxPreferences, flushMicrotasks, readSandboxPreferences } from "../pet-app/test-helpers";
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
		vi.useRealTimers();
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
		const preview = form.querySelector<HTMLElement>("[data-action-editor-create-group-preview-host] .pet-stage");
		expect(preview).not.toBeNull();
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("trigger");
		expect(form.querySelector("[data-action-editor-create-group-preview-stop]")?.hasAttribute("disabled")).toBe(false);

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
		const preview = form.querySelector("[data-action-editor-create-group-preview-host] .pet-stage");
		expect(preview).not.toBeNull();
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

		expect(root.querySelector("[data-action-editor-create-group-preview-host] .pet-stage")).toBe(
			preview,
		);
	});

	it("keeps a saved custom template available after changing its action-group duration", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedSandboxPreferences(storage, {
			petScale: 1, appearanceSources: {}, dividerPercent: 50,
			actionTemplates: [{
				schemaVersion: 1, id: "user/saved-preview", display: { label: "自定义试演" }, baseSlot: "rest-phone",
				motion: { effectPresets: ["micro-tilt"], playbackType: "loop", motionCycleMs: 2400 },
			}],
			createdActionGroups: [{
				id: "created-free-activity-custom-preview-group", name: "试演动作组", stateGroupId: "free-activity", visualSlot: "rest-phone",
				imageSrc: "data:image/png;base64,custom-preview", durationMs: 5000, selectedAppliedActionId: "user/saved-preview",
			}],
		});
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openActionEditorAdvancedEditor(root);
		const currentAction = root.querySelector<HTMLSelectElement>("[data-action-editor-current-action]")!;
		currentAction.value = "created-free-activity-custom-preview-group";
		currentAction.dispatchEvent(new Event("change", { bubbles: true }));
		const card = root.querySelector<HTMLElement>('[data-action-editor-action-card-id="created-free-activity-custom-preview-group"]')!;
		const duration = card.querySelector<HTMLInputElement>('[data-action-editor-duration="created-free-activity-custom-preview-group"]')!;
		duration.value = "6000";
		duration.dispatchEvent(new Event("input", { bubbles: true }));
		await flushMicrotasks(14);
		expect(readSandboxPreferences(storage).createdActionGroups[0]?.durationMs).toBe(6000);
		expect(card.querySelector<HTMLSelectElement>('[data-action-editor-action-template="created-free-activity-custom-preview-group"]')?.value).toBe("user/saved-preview");
		expectActionEditorRuntimePreview(card, {
			actionEditorPreviewStage: "runtime-action", runtimePreview: "action", appliedActionId: "user/saved-preview",
			playbackMode: "loop", effectPresets: "micro-tilt",
		});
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
