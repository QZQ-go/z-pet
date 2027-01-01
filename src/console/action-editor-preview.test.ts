// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { flushMicrotasks, readSandboxPreferences } from "../pet-app/test-helpers";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
	PREFERENCES_KEY,
	savePetPreferences,
} from "../state/pet-preferences";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { mountPetConsoleApp } from "./app";
import {
	createStorageStub,
	seedEditableSuitePreferences,
	createTestAppearance,
	expectActionEditorRuntimePreview,
	getActionEditorActionCard,
	openActionEditorAdvancedEditor,
	openActionEditorCreateGroupForm,
	openRestPhoneActionEditorCard,
} from "./test-helpers";
import { createActionEditorOncePreviewLifecycleController } from "./action-editor-preview-lifecycle";
import { resolveActionEditorActionGroupPanelState, renderActionEditorAdvancedWorkspace } from "./action-editor";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import { createPetPerformanceProfile } from "../runtime/pet-performance-profile";
import { DEFAULT_PET_TRIGGER_BINDINGS } from "../state/pet-trigger-bindings";

const SLOW_PREVIEW_TEMPLATE = {
	schemaVersion: 1 as const, id: "user/slow-card-preview", display: { label: "Slow card motion" }, baseSlot: "free-activity" as const,
	motion: { effectPresets: ["micro-tilt"] as const, playbackType: "once" as const, motionCycleMs: 3400 },
};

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

	it.each([3400, 6000])("plays a %sms user once motion to completion and restores its cadence when replayed", async (motionCycleMs) => {
		vi.useFakeTimers();
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1, appearanceSources: {}, dividerPercent: 50,
			actionTemplates: [{ ...SLOW_PREVIEW_TEMPLATE, motion: { ...SLOW_PREVIEW_TEMPLATE.motion, motionCycleMs } }],
			createdActionGroups: [{
				id: "created-free-activity-slow-preview", name: "Slow preview", stateGroupId: "free-activity", visualSlot: "free-activity",
				imageSrc: "data:image/png;base64,slow-preview", durationMs: 7000, selectedAppliedActionId: SLOW_PREVIEW_TEMPLATE.id,
			}],
		});
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openActionEditorAdvancedEditor(root);
		const currentAction = root.querySelector<HTMLSelectElement>("[data-action-editor-current-action]")!;
		currentAction.value = "created-free-activity-slow-preview";
		currentAction.dispatchEvent(new Event("change", { bubbles: true }));
		const preview = root.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')!;
		expect(preview.dataset.petMotionCycleMs).toBe(String(motionCycleMs));
		expect(preview.style.getPropertyValue("--pet-action-motion-cycle")).toBe(`${motionCycleMs}ms`);
		vi.advanceTimersByTime(motionCycleMs - 1);
		expect(preview.dataset.actionEditorRuntimePreview).toBe("action");
		vi.advanceTimersByTime(1);
		expect(preview.dataset.actionEditorRuntimePreview).toBe("idle");
		expect(preview.dataset.petMotionCycleMs).toBeUndefined();
		expect(preview.style.getPropertyValue("--pet-action-motion-cycle")).toBe("");
		const idleHoldMs = motionCycleMs === 3400 ? 600 : 500;
		vi.advanceTimersByTime(idleHoldMs - 1);
		expect(preview.dataset.actionEditorRuntimePreview).toBe("idle");
		vi.advanceTimersByTime(1);
		expect(preview.dataset.actionEditorRuntimePreview).toBe("action");
		expect(preview.dataset.petMotionCycleMs).toBe(String(motionCycleMs));
		expect(preview.style.getPropertyValue("--pet-action-motion-cycle")).toBe(`${motionCycleMs}ms`);
	});

	it("renders the authored uniform cycle in both initial and locally refreshed card markup", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: { "free-activity": "/slow-preview.webp" }, actionGroupSettings: { "free-activity": { durationMs: 5000, selectedAppliedActionId: SLOW_PREVIEW_TEMPLATE.id } },
			actionTemplates: [SLOW_PREVIEW_TEMPLATE],
		});
		const initialMarkup = renderActionEditorAdvancedWorkspace({
			actionGroups: model.actionGroups, triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS, openMenuId: null, activeActionGroupId: "rest-phone",
		});
		const refreshed = resolveActionEditorActionGroupPanelState({
			actionGroupId: "rest-phone", appearance: createTestAppearance(), appearanceSources: {},
			actionGroupSettings: { "free-activity": { durationMs: 5000, selectedAppliedActionId: SLOW_PREVIEW_TEMPLATE.id } },
			actionTemplates: [SLOW_PREVIEW_TEMPLATE], removedActionEditorActionGroupIds: [],
		})!;
		for (const markup of [initialMarkup, refreshed.previewMediaMarkup]) {
			const root = document.createElement("div");
			root.innerHTML = markup;
			const preview = root.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')!;
			expect(preview.dataset.petMotionCycleMs).toBe("3400");
			expect(preview.dataset.actionEditorPreviewMotionDurationMs).toBe("3400");
			expect(preview.style.getPropertyValue("--pet-action-motion-cycle")).toBe("3400ms");
		}
	});

	it.each([
		["rest-tiptoe", "expression-pop", 1200],
		["working", "expression-angry-pop", 900],
	] as const)("finishes preset %s card preview at the runtime completion time", (actionGroupId, selectedAppliedActionId, durationMs) => {
		vi.useFakeTimers();
		const state = resolveActionEditorActionGroupPanelState({
			actionGroupId, appearance: createTestAppearance(), appearanceSources: {},
			actionGroupSettings: { [actionGroupId]: { durationMs: 5000, selectedAppliedActionId } },
			removedActionEditorActionGroupIds: [],
		})!;
		const root = document.createElement("div");
		root.innerHTML = state.previewMediaMarkup;
		const preview = root.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')!;
		const lifecycle = createActionEditorOncePreviewLifecycleController(root);
		lifecycle.arm();
		expect(preview.dataset.petMotionCycleMs).toBeUndefined();
		expect(preview.style.getPropertyValue("--pet-action-motion-cycle")).toBe("");
		vi.advanceTimersByTime(durationMs - 1);
		expect(preview.dataset.actionEditorRuntimePreview).toBe("action");
		vi.advanceTimersByTime(1);
		expect(preview.dataset.actionEditorRuntimePreview).toBe("idle");
		lifecycle.clear();
	});

	it.each(["once", "loop"] as const)("filters a low-power card %s preview with the runtime effect policy", (playbackType) => {
		const template = {
			...SLOW_PREVIEW_TEMPLATE,
			motion: { ...SLOW_PREVIEW_TEMPLATE.motion, effectPresets: ["micro-tilt", "alert-pop"] as const, playbackType },
		};
		const performanceProfile = createPetPerformanceProfile("mac", { powerMode: "low-power" });
		const settings = { "free-activity": { durationMs: 5000, selectedAppliedActionId: template.id } };
		const model = createDesktopPetActionEditorModel({ appearanceSources: { "free-activity": "/slow-preview.webp" }, actionGroupSettings: settings, actionTemplates: [template] });
		const initialMarkup = renderActionEditorAdvancedWorkspace({
			actionGroups: model.actionGroups, triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS, openMenuId: null, activeActionGroupId: "rest-phone", performanceProfile,
		});
		const refreshed = resolveActionEditorActionGroupPanelState({
			actionGroupId: "rest-phone", appearance: createTestAppearance(), appearanceSources: {}, actionGroupSettings: settings,
			actionTemplates: [template], removedActionEditorActionGroupIds: [], performanceProfile,
		})!;
		for (const markup of [initialMarkup, refreshed.previewMediaMarkup]) {
			const root = document.createElement("div");
			root.innerHTML = markup;
			const preview = root.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')!;
			expect(preview.dataset.petEffectPresets).toBe(playbackType === "loop" ? "micro-tilt" : "micro-tilt alert-pop");
			expect(preview.dataset.petMotionCycleMs).toBe("3400");
		}
	});

	it("keeps the level-1 action editor focused on material gallery rows instead of runtime preview cards", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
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

		await seedEditableSuitePreferences(storage);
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

		await seedEditableSuitePreferences(storage);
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

		await seedEditableSuitePreferences(storage);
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
		await seedEditableSuitePreferences(storage, {
			petScale: 1, appearanceSources: {}, dividerPercent: 50,
			actionTemplates: [{
				schemaVersion: 1, id: "user/saved-preview", display: { label: "自定义试演" }, baseSlot: "free-activity",
				motion: { effectPresets: ["micro-tilt"], playbackType: "loop", motionCycleMs: 2400 },
			}],
			createdActionGroups: [{
				id: "created-free-activity-custom-preview-group", name: "试演动作组", stateGroupId: "free-activity", visualSlot: "free-activity",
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
					data-pet-applied-action-id="expression-angry-pop"
					data-action-editor-preview-action-id="expression-angry-pop"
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
