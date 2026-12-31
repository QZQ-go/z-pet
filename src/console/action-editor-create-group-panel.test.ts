// @vitest-environment jsdom

import { getActiveSuite } from "../state/pet-preferences-service-state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { DEFAULT_PET_REST_CONFIG, PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import {
	createStorageStub,
	seedEditableSuitePreferences,
	createTestAppearance,
	expectDefaultSuiteRestPhoneSource,
	getActionEditorActionCard,
	openActionEditorAdvancedEditor,
	openActionEditorAssetsPanel,
	openActionEditorCreateGroupForm,
} from "./test-helpers";
import { readSandboxPreferences, flushMicrotasks } from "../pet-app/test-helpers";
import { mountActionEditorCreateGroupPanelInteractions } from "./action-editor-create-group-panel";
import { renderCustomActionGroupForm } from "./action-editor-custom-group-form";
import { createDefaultActionEditorPanelState } from "./action-editor-assets-state";
import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import type { PetPreferencesMutationPlan } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import { adaptAppliedPetActionForMode } from "../runtime/pet-applied-actions";
import { resolveAppliedActionMotionDurationMs } from "../runtime/pet-motion-lifecycle";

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

describe("action-editor-create-group-panel", () => {
	afterEach(() => {
		document.body.innerHTML = "";
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("does not expose free-activity action-group creation from an action card", async () => {
		const root = document.createElement("div");

		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);
		const restPhoneCard = getActionEditorActionCard(root, "rest-phone");

		expect(
			root.querySelector('[data-action-editor-add-action-group="free-activity"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-action-editor-state-group-detail="free-activity"]'),
		).toBeNull();
		expect(
			restPhoneCard.querySelector('[data-action-editor-open-group="free-activity"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-action-editor-open-group="free-activity"]'),
		).toBeNull();
		expect(root.textContent).not.toContain("创建自由活动动作组");
		expect(root.textContent).not.toContain("查看自由活动详情");
	});

	it("opens the custom action-group form as an action editor subpage", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAdvancedEditor(root);

		expect(root.querySelector("[data-action-editor-create-group-open]")).toBeNull();

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		const stateSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-workflow-state-select]",
		);
		if (!stateSelect) {
			throw new Error("Expected blueprint state selector to mount");
		}
		stateSelect.value = "free-activity";
		stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		const createTab = root.querySelector<HTMLButtonElement>(
			"[data-action-workflow-create-action]",
		);

		expect(createTab).not.toBeNull();
		expect(createTab?.textContent).toContain("新增动作");

		createTab?.click();

		expect(
			root.querySelector("[data-action-editor-create-group-form]"),
		).not.toBeNull();
		expect(
			root.querySelector("[data-action-editor-create-group-state-group]"),
		).not.toBeNull();
		expect(
			root.querySelector("[data-console-workspace-header] h1")?.textContent,
		).toContain("新增动作");
		expect(
			root.querySelector("[data-console-workspace-header] [data-action-editor-create-group-submit]"),
		).toBeNull();
		expect(root.querySelector("[data-action-editor-list-toolbar]")).toBeNull();
	});

	it("submits a custom free-activity action group after all built-in free-activity cards were removed", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			removedActionEditorActionGroupIds: [
				"rest-phone",
				"rest-tiptoe",
				"rest-popsicle",
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const submitButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!submitButton) {
			throw new Error("Expected custom action-group submit button to mount");
		}

		submitButton.click();

		await flushMicrotasks(12);
		const created = readSandboxPreferences(storage).createdActionGroups[0];
		expect(created).toBeDefined();
		expect(root.querySelector("[data-action-workflow-blueprint-root]")).not.toBeNull();
		expect(root.querySelector(`[data-action-workflow-node="${created?.id}"]`)?.getAttribute("aria-pressed")).toBe("true");
		expect(root.querySelector("[data-action-workflow-inspector]")?.textContent).toContain("随机动作组 1");
		expect(created?.name).toBe("随机动作组 1");
		expect(created?.description).toBe("属于自由活动动作池，按当前套组配置播放。");
	});

	it("renders the custom action-group form as left preview, right parameters, and bottom submit", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const layout = form.querySelector<HTMLElement>(
			"[data-action-editor-create-group-layout]",
		);
		const previewColumn = form.querySelector<HTMLElement>(
			"[data-action-editor-create-group-preview-column]",
		);
		const parameterColumn = form.querySelector<HTMLElement>(
			"[data-action-editor-create-group-parameters]",
		);
		const previewStage = previewColumn?.querySelector<HTMLElement>(
			"[data-action-editor-create-group-stage]",
		);
		const previewMenuTrigger = previewColumn?.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-menu-trigger]",
		);
		const previewMenu = previewColumn?.querySelector<HTMLElement>(
			"[data-action-editor-create-group-menu]",
		);
		const previewMenuAction = previewMenu?.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-image-picker-open]",
		);
		const previewReplaceAction = previewColumn?.querySelector<HTMLButtonElement>(
			".pet-action-editor-create-group-page__preview-actions [data-action-editor-create-group-image-picker-open]",
		);
		const toolbar = form.querySelector<HTMLElement>(".pet-console-toolbar");
		const submitButton = toolbar?.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!layout || !previewColumn || !parameterColumn || !previewStage || !previewMenuTrigger || !previewMenu || !previewMenuAction || !previewReplaceAction || !toolbar || !submitButton) {
			throw new Error("Expected custom action-group split form layout to mount");
		}
		const fieldGrid = parameterColumn.querySelector<HTMLElement>(
			".pet-action-editor-create-group-page__field-grid",
		);
		if (!fieldGrid) {
			throw new Error("Expected custom action-group field grid to mount");
		}

		expect(form.classList.contains("pet-action-editor-create-group-page")).toBe(true);
		expect(layout.children[0]).toBe(previewColumn);
		expect(layout.children[1]).toBe(parameterColumn);
		expect(previewColumn.querySelector("[data-action-editor-create-group-image-preview-trigger]")).toBeNull();
		expect(previewMenuTrigger.classList.contains("pet-ui-menu-trigger")).toBe(true);
		expect(previewMenu.hidden).toBe(true);
		expect(previewMenuAction.textContent).toContain("替换素材");
		expect(previewColumn.querySelector(".pet-action-editor-create-group-page__preview-header .pet-action-editor-create-group-page__preview-replace")).toBeNull();
		expect(previewReplaceAction.textContent).toContain("替换素材");
		expect(previewReplaceAction.getAttribute("aria-label")).toBe("替换当前预览素材");
		expect(previewReplaceAction.classList.contains("pet-ui-button--ghost")).toBe(true);
		expect(previewColumn.querySelector(".pet-action-editor-create-group-page__preview-actions-divider")).not.toBeNull();
		// ZP-2026-0097.5：预览菜单项接共享 pet-ui-menu__item。
		expect(previewMenuAction.classList.contains("pet-ui-menu__item")).toBe(true);
		expect(previewMenuAction.classList.contains("pet-context-menu__action")).toBe(false);
		expect(
			previewStage.querySelector("[data-action-editor-create-group-preview-host]"),
		).not.toBeNull();
		expect(
			previewStage.querySelector("[data-action-editor-create-group-preview-host] .pet-stage") ??
				previewStage.querySelector("[data-action-editor-create-group-image-preview]") ??
				previewStage.querySelector("[data-action-editor-empty-preview]"),
		).not.toBeNull();
		expect(
			previewColumn.querySelector(".pet-action-editor-create-group-page__preview-note"),
		).toBeNull();
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-image-preview-trigger]"),
		).toBeNull();
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-name]"),
		).not.toBeNull();
		expect(parameterColumn.querySelector("[data-action-editor-create-group-description]"))
			.not.toBeNull();
		expect(
			parameterColumn.querySelector(".pet-action-editor-create-group-page__inspector-header"),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector(".pet-action-editor-create-group-page__inspector-header span"),
		).toBeNull();
		expect(parameterColumn.children[1]).toBe(fieldGrid);
		expect(parameterColumn.textContent).not.toContain("待机默认");
		expect(
			parameterColumn.querySelector('[data-action-editor-create-group-section="behavior"]'),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector('[data-action-editor-create-group-section="motion"]'),
		).not.toBeNull();
		expect(
			parameterColumn
				.querySelector('[for="action-editor-create-group-name"]')
				?.classList.contains("pet-action-editor-create-group-page__name-field"),
		).toBe(true);
		expect(
			parameterColumn
				.querySelector('[for="action-editor-create-group-state-group-trigger"]')
				?.classList.contains("pet-action-editor-create-group-page__field--row"),
		).toBe(true);
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-state-group]"),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector(
				"[data-action-editor-create-group-state-group-menu] .pet-ui-select-menu__trigger",
			),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector(
				"[data-action-editor-create-group-slot-menu] .pet-ui-select-menu__trigger",
			),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-template]"),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector(
				"[data-action-editor-create-group-template-menu] .pet-ui-select-menu__trigger",
			),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-duration]"),
		).not.toBeNull();
		expect(parameterColumn.lastElementChild).toBe(toolbar);
		expect(submitButton.textContent?.trim()).toBe("创建动作组");
	});

	it("updates the custom action-group preview when changing an action template", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const templateSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-template]",
		);
		const initialPreview = form.querySelector<HTMLElement>("[data-action-editor-create-group-preview-host] .pet-stage");
		if (!templateSelect || !initialPreview) throw new Error("Expected live authoring preview");
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("trigger");

		templateSelect.value = "expression-pop";
		templateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		const updatedForm = root.querySelector<HTMLFormElement>("[data-action-editor-create-group-form]")!;
		expect(updatedForm.querySelector<HTMLSelectElement>("[data-action-editor-create-group-template]")?.value).toBe("expression-pop");
		expect(updatedForm.dataset.actionEditorCreateGroupPreviewPhase).toBe("trigger");
		expect(updatedForm.querySelector("[data-action-editor-create-group-preview-host] .pet-stage")).not.toBe(initialPreview);
		expect(initialPreview.parentNode).toBeNull();

	});

	it("creates a suite action template from the blueprint and references it in the new group", async () => {
		vi.useFakeTimers();
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		form.querySelector<HTMLButtonElement>(
			'[data-action-template-authoring-open="create"]',
		)?.click();

		const editor = form.querySelector<HTMLElement>("[data-action-template-authoring-editor]");
		const idInput = form.querySelector<HTMLInputElement>("[data-action-template-id]");
		const labelInput = form.querySelector<HTMLInputElement>("[data-action-template-label]");
		const baseSlot = form.querySelector<HTMLSelectElement>("[data-action-template-base-slot]");
		if (!editor || !idInput || !labelInput || !baseSlot) {
			throw new Error("Expected action-template authoring fields to mount");
		}

		expect(editor.hidden).toBe(false);
		expect(form.querySelector<HTMLSelectElement>("[data-action-template-timing-policy]")?.value).toBe("uniform");
		idInput.value = "user/blueprint-cheer";
		labelInput.value = "蓝图鼓励";
		baseSlot.value = "free-activity";
		form.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")?.click();
		await flushMicrotasks(14);

		const afterTemplate = readSandboxPreferences(storage);
		expect(getActiveSuite(afterTemplate)?.actionTemplates?.some((template) => template.id === "user/blueprint-cheer")).toBe(true);
		expect(getActiveSuite(afterTemplate)?.actionTemplates?.find((template) => template.id === "user/blueprint-cheer")?.motion.timingPolicy).toBe("uniform");
		const updatedForm = root.querySelector<HTMLFormElement>("[data-action-editor-create-group-form]");
		if (!updatedForm) throw new Error("Expected the blueprint form to remain mounted after saving a template");
		expect(updatedForm.querySelector('[data-action-editor-create-group-template] option[value="user/blueprint-cheer"]')).not.toBeNull();
		expect(updatedForm.querySelector<HTMLSelectElement>("[data-action-editor-create-group-template]")?.value).toBe("user/blueprint-cheer");

		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const preview = updatedForm.querySelector<HTMLElement>("[data-action-editor-create-group-preview-host] .pet-stage");
		expect(updatedForm.dataset.actionEditorCreateGroupPreviewPhase).toBe("action");
		expect(preview?.dataset.petAppliedActionId).toBe("user/blueprint-cheer");
		expect(preview?.dataset.petMotionCycleMs).toBe("3000");
		expect(afterTemplate.createdActionGroups).toMatchObject(createEditablePetPreferences().createdActionGroups);

		updatedForm.querySelector<HTMLButtonElement>("[data-action-editor-create-group-submit]")?.click();
		await flushMicrotasks(14);
		const afterGroup = readSandboxPreferences(storage);
		expect(afterGroup.createdActionGroups[afterGroup.createdActionGroups.length - 1]?.selectedAppliedActionId).toBe("user/blueprint-cheer");
	});

	it("copies the selected action template with a new id", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			actionTemplates: [{
				schemaVersion: 1,
				id: "user/quiet-cheer",
				display: { label: "安静鼓励" },
				baseSlot: "free-activity",
				motion: {
					effectPresets: ["micro-tilt"],
					playbackType: "once",
					motionCycleMs: 3_000,
				},
			}],
		});
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const templateSelect = form.querySelector<HTMLSelectElement>("[data-action-editor-create-group-template]");
		if (!templateSelect) throw new Error("Expected template selector");
		templateSelect.value = "user/quiet-cheer";
		templateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		const currentForm = root.querySelector<HTMLFormElement>("[data-action-editor-create-group-form]");
		const copyButton = currentForm?.querySelector<HTMLButtonElement>('[data-action-template-authoring-open="copy"]');
		if (!currentForm || !copyButton) throw new Error("Expected current template copy controls");
		copyButton.click();
		const idInput = currentForm.querySelector<HTMLInputElement>("[data-action-template-id]");
		if (!idInput) throw new Error("Expected copy template id field");
		expect(currentForm.querySelector<HTMLInputElement>("[data-action-template-label]")?.value).toBe("安静鼓励 副本");
		expect(currentForm.querySelector<HTMLSelectElement>("[data-action-template-timing-policy]")?.value).toBe("uniform");
		expect(currentForm.querySelector<HTMLInputElement>('[data-action-template-preset][value="micro-tilt"]')?.checked).toBe(true);
		idInput.value = "user/quiet-cheer-copy";
		currentForm.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")?.click();
		await flushMicrotasks(14);

		expect(readSandboxPreferences(storage).actionTemplates?.map((template) => template.id)).toEqual([
			"user/quiet-cheer",
			"user/quiet-cheer-copy",
		]);
	});

	it.each(["preset", "uniform"] as const)("saves a builtin copy with the selected %s cadence through the authoring form", async (timingPolicy) => {
		vi.useFakeTimers();
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const form = openActionEditorCreateGroupForm(root);
		const selectedId = form.querySelector<HTMLSelectElement>("[data-action-editor-create-group-template]")!.value;
		const original = adaptAppliedPetActionForMode(selectedId, "free-activity")!;
		form.querySelector<HTMLButtonElement>('[data-action-template-authoring-open="copy"]')!.click();
		const timing = form.querySelector<HTMLSelectElement>("[data-action-template-timing-policy]")!;
		const cycle = form.querySelector<HTMLInputElement>("[data-action-template-cycle]")!;
		expect(timing.value).toBe("preset");
		expect(form.querySelector("[data-action-template-cycle-label]")?.textContent).toBe("完成预算（毫秒）");
		expect(cycle.disabled).toBe(false);
		timing.value = timingPolicy;
		timing.dispatchEvent(new Event("change", { bubbles: true }));
		expect(form.querySelector("[data-action-template-cycle-label]")?.textContent).toBe(timingPolicy === "preset" ? "完成预算（毫秒）" : "统一周期（毫秒）");
		form.querySelector<HTMLInputElement>("[data-action-template-id]")!.value = "user/builtin-copy";
		form.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")!.click();
		await flushMicrotasks(14);
		const preferences = readSandboxPreferences(storage);
		const copied = preferences.actionTemplates!.find((template) => template.id === "user/builtin-copy")!;
		expect(copied.motion.timingPolicy).toBe(timingPolicy);
		const action = adaptAppliedPetActionForMode(copied.id, "free-activity", preferences.actionTemplates)!;
		expect(action.motionCycleMs).toBe(timingPolicy === "preset" ? undefined : Number(cycle.value));
		if (timingPolicy === "preset") {
			expect(resolveAppliedActionMotionDurationMs(action)).toBe(resolveAppliedActionMotionDurationMs(original));
		}
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const currentForm = root.querySelector<HTMLFormElement>("[data-action-editor-create-group-form]")!;
		const stage = currentForm.querySelector<HTMLElement>("[data-action-editor-create-group-preview-host] .pet-stage")!;
		expect(stage.dataset.petAppliedActionId).toBe(copied.id);
		expect(stage.dataset.petMotionCycleMs).toBe(timingPolicy === "preset" ? undefined : String(copied.motion.motionCycleMs));
	});

	it("updates cadence field visibility across playback changes and saves a preset loop's retained budget", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const form = openActionEditorCreateGroupForm(root);
		form.querySelector<HTMLButtonElement>('[data-action-template-authoring-open="create"]')!.click();
		const timing = form.querySelector<HTMLSelectElement>("[data-action-template-timing-policy]")!;
		const playback = form.querySelector<HTMLSelectElement>("[data-action-template-playback]")!;
		const cycle = form.querySelector<HTMLInputElement>("[data-action-template-cycle]")!;
		const field = form.querySelector<HTMLElement>("[data-action-template-cycle-field]")!;
		const label = form.querySelector<HTMLElement>("[data-action-template-cycle-label]")!;
		cycle.value = "3400";
		playback.value = "loop";
		playback.dispatchEvent(new Event("change", { bubbles: true }));
		expect(field.hidden).toBe(false);
		expect(label.textContent).toBe("统一周期（毫秒）");
		timing.value = "preset";
		timing.dispatchEvent(new Event("change", { bubbles: true }));
		expect(field.hidden).toBe(true);
		playback.value = "once";
		playback.dispatchEvent(new Event("change", { bubbles: true }));
		expect(field.hidden).toBe(false);
		expect(label.textContent).toBe("完成预算（毫秒）");
		expect(cycle.value).toBe("3400");
		playback.value = "loop";
		playback.dispatchEvent(new Event("change", { bubbles: true }));
		expect(field.hidden).toBe(true);
		timing.value = "uniform";
		timing.dispatchEvent(new Event("change", { bubbles: true }));
		expect(field.hidden).toBe(false);
		expect(cycle.value).toBe("3400");
		timing.value = "preset";
		timing.dispatchEvent(new Event("change", { bubbles: true }));
		form.querySelector<HTMLInputElement>("[data-action-template-id]")!.value = "user/preset-loop";
		form.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")!.click();
		await flushMicrotasks(14);
		expect(readSandboxPreferences(storage).actionTemplates?.find((template) => template.id === "user/preset-loop")?.motion).toMatchObject({
			timingPolicy: "preset", playbackType: "loop", motionCycleMs: 3400,
		});
	});

	it("hides the retained budget immediately when copying a builtin preset loop", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const form = openActionEditorCreateGroupForm(root);
		const templateSelect = form.querySelector<HTMLSelectElement>("[data-action-editor-create-group-template]")!;
		templateSelect.value = "soft-breath";
		templateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		const currentForm = root.querySelector<HTMLFormElement>("[data-action-editor-create-group-form]")!;
		currentForm.querySelector<HTMLButtonElement>('[data-action-template-authoring-open="copy"]')!.click();
		expect(currentForm.querySelector<HTMLSelectElement>("[data-action-template-timing-policy]")?.value).toBe("preset");
		expect(currentForm.querySelector<HTMLSelectElement>("[data-action-template-playback]")?.value).toBe("loop");
		expect(currentForm.querySelector<HTMLElement>("[data-action-template-cycle-field]")?.hidden).toBe(true);
		currentForm.querySelector<HTMLInputElement>("[data-action-template-id]")!.value = "user/breath-copy";
		currentForm.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")!.click();
		await flushMicrotasks(14);
		expect(readSandboxPreferences(storage).actionTemplates?.find((template) => template.id === "user/breath-copy")?.motion).toMatchObject({
			timingPolicy: "preset", playbackType: "loop", motionCycleMs: 2400,
		});
	});

	it("shows structured validation errors for empty presets and duplicate template ids", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			actionTemplates: [{
				schemaVersion: 1,
				id: "user/existing-template",
				display: { label: "已有模板" },
				baseSlot: "free-activity",
				motion: {
					effectPresets: ["micro-tilt"],
					playbackType: "once",
					motionCycleMs: 3_000,
				},
			}],
		});
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const form = openActionEditorCreateGroupForm(root);
		form.querySelector<HTMLButtonElement>('[data-action-template-authoring-open="create"]')?.click();
		const error = form.querySelector<HTMLElement>("[data-action-template-error]");
		const preset = form.querySelector<HTMLInputElement>('[data-action-template-preset][value="translate-y-bob"]');
		if (!error || !preset) throw new Error("Expected template validation controls");
		preset.checked = false;
		form.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")?.click();
		expect(error.hidden).toBe(false);
		expect(error.textContent).toContain("动效预设");

		form.querySelector<HTMLButtonElement>('[data-action-template-authoring-open="create"]')?.click();
		const idInput = form.querySelector<HTMLInputElement>("[data-action-template-id]");
		if (!idInput) throw new Error("Expected template id input");
		idInput.value = "user/existing-template";
		form.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")?.click();
		expect(error.hidden).toBe(false);
		expect(error.textContent).toContain("已存在");
		expect(readSandboxPreferences(storage).actionTemplates?.map((template) => template.id)).toEqual([
			"user/existing-template",
		]);

		form.querySelector<HTMLButtonElement>('[data-action-template-authoring-open="create"]')?.click();
		const cycleInput = form.querySelector<HTMLInputElement>("[data-action-template-cycle]");
		if (!cycleInput) throw new Error("Expected cycle field");
		for (const invalidCycle of ["499", "60001", "3000.5", ""]) {
			cycleInput.value = invalidCycle;
			form.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")?.click();
			expect(error.textContent).toContain("500–60000ms 的整数");
		}
	});

	it("keeps the template editor open with a save error when storage fails", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const form = openActionEditorCreateGroupForm(root);
		form.querySelector<HTMLButtonElement>('[data-action-template-authoring-open="create"]')?.click();
		const editor = form.querySelector<HTMLElement>("[data-action-template-authoring-editor]");
		const error = form.querySelector<HTMLElement>("[data-action-template-error]");
		if (!editor || !error) throw new Error("Expected template authoring editor");
		vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("disk full"); });
		form.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")?.click();
		await flushMicrotasks(14);
		expect(editor.hidden).toBe(false);
		expect(error.hidden).toBe(false);
		expect(error.textContent).toContain("未能保存");
		expect(form.querySelector<HTMLInputElement>("[data-action-template-label]")?.value).toBe("新动作模板");
		expect(form.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")?.disabled).toBe(false);
	});

	it("rebases template additions on the target suite and rejects a concurrent id conflict", async () => {
		const root = document.createElement("div");
		const preferences = createEditablePetPreferences();
		const targetSuiteId = preferences.suiteLibrary.activeSuiteId;
		const model = createDesktopPetActionEditorModel({ appearanceSources: {}, actionGroupSettings: {} });
		root.innerHTML = renderCustomActionGroupForm({
			actionGroups: model.actionGroups,
			actionGroupSettings: {},
			imageItems: [],
			draft: null,
		});
		const plans: PetPreferencesMutationPlan[] = [];
		mountActionEditorCreateGroupPanelInteractions({
			root,
			signal: new AbortController().signal,
			appearance: createTestAppearance(),
			state: { ...createDefaultActionEditorPanelState(), activeAssetsPage: "create-group" },
			actionGroups: model.actionGroups,
			actionGroupSettings: {},
			createPickerCatalog: () => ({ systemItems: [], galleryItems: [], allItems: [] }),
			refreshPickerCatalog: async () => ({ systemItems: [], galleryItems: [], allItems: [] }),
			applyLocalPreferenceUpdate: (update) => update(),
			getPreferences: () => preferences,
			preferencesService: {
				submitPlan: async (plan: PetPreferencesMutationPlan) => {
					plans.push(plan);
					return { status: "not-ready", snapshot: null };
				},
			} as unknown as PetPreferencesOperations,
			syncMarkup: vi.fn(),
			toastController: createPetConsoleToastControllerMock(),
		});
		root.querySelector<HTMLButtonElement>('[data-action-template-authoring-open="create"]')?.click();
		root.querySelector<HTMLButtonElement>("[data-action-template-authoring-save]")?.click();
		await flushMicrotasks(4);
		const plan = plans[0];
		if (!plan) throw new Error("Expected a template save plan");
		const existingTemplate = {
			schemaVersion: 1 as const,
			id: "user/concurrent-template",
			display: { label: "其他窗口新增" },
			baseSlot: "free-activity" as const,
			motion: { effectPresets: ["micro-tilt" as const], playbackType: "once" as const, motionCycleMs: 3000 },
		};
		const targetSuite = { ...getActiveSuite(preferences), actionTemplates: [existingTemplate] };
		const otherSuite = { ...targetSuite, id: "other-suite", actionTemplates: [] };
		const current = {
			...preferences,
			actionTemplates: [],
			suiteLibrary: { activeSuiteId: otherSuite.id, suites: [targetSuite, otherSuite] },
		};
		const saved = plan.recompute(current);
		expect(saved.suiteLibrary.activeSuiteId).toBe(otherSuite.id);
		expect(saved.actionTemplates).toEqual([]);
		expect(saved.suiteLibrary.suites.find((suite) => suite.id === targetSuiteId)?.actionTemplates?.map((template) => template.id)).toEqual([
			"user/concurrent-template", "user/action-template",
		]);
		expect(() => plan.recompute(saved)).toThrow("action-template-id-conflict");
	});

	it("cancels the custom action-group form without saving", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		await flushMicrotasks(12);
		const beforePreferences = readSandboxPreferences(storage);
		const form = openActionEditorCreateGroupForm(root);
		const cancelButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-cancel]",
		);

		if (!cancelButton) {
			throw new Error("Expected custom action-group cancel button to mount");
		}

		cancelButton.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage)).toEqual(beforePreferences);
		expect(root.querySelector("[data-action-editor-create-group-form]")).toBeNull();
		expect(root.querySelector("[data-action-workflow-blueprint-root]")).not.toBeNull();
		expect(root.querySelector("[data-action-editor-list-toolbar]")).toBeNull();
	});

	it("retains the create draft when saving fails", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const form = openActionEditorCreateGroupForm(root);
		const name = form.querySelector<HTMLInputElement>("[data-action-editor-create-group-name]");
		if (!name) throw new Error("Expected create name input");
		name.value = "保存后继续编辑";
		name.dispatchEvent(new Event("input", { bubbles: true }));
		await flushMicrotasks(12);
		const beforePreferences = readSandboxPreferences(storage);
		vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("disk full"); });
		form.querySelector<HTMLButtonElement>("[data-action-editor-create-group-submit]")?.click();
		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage)).toEqual(beforePreferences);
		expect(root.querySelector("[data-action-editor-create-group-form]")).toBe(form);
		expect(name.value).toBe("保存后继续编辑");
		expect(toastControllerShowMock).toHaveBeenLastCalledWith({
			title: "创建失败",
			message: "动作未能保存，请重试。",
		});
	});

	it("lets created action groups choose any non-idle state group and base slot", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const stateGroupSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-state-group]",
		);
		const slotSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-slot]",
		);

		if (!stateGroupSelect || !slotSelect) {
			throw new Error("Expected action-group creation selectors to mount");
		}

		expect(stateGroupSelect.disabled).toBe(false);
		expect(stateGroupSelect.value).toBe("free-activity");
		expect(
			form.querySelector('[for="action-editor-create-group-state-group-trigger"]')
				?.textContent,
		).toContain("归属状态组");
		expect(Array.from(stateGroupSelect.options).map((option) => option.value)).toEqual([
			"free-activity",
			"user-feedback",
			"expression",
			"working",
		]);
		expect(Array.from(slotSelect.options).map((option) => option.value)).toEqual([
			"free-activity",
			"free-activity",
			"free-activity",
		]);

		stateGroupSelect.value = "user-feedback";
		stateGroupSelect.dispatchEvent(new Event("change", { bubbles: true }));

		const updatedForm = root.querySelector<HTMLFormElement>(
			"[data-action-editor-create-group-form]",
		);
		const updatedSlotSelect = updatedForm?.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-slot]",
		);
		const submitButton = updatedForm?.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!updatedSlotSelect || !submitButton) {
			throw new Error("Expected updated action-group creation selectors to mount");
		}

		expect(updatedSlotSelect.value).toBe("feedback-head-pat");
		expect(Array.from(updatedSlotSelect.options).map((option) => option.value)).toEqual([
			"feedback-head-pat",
			"feedback-shy",
			"feedback-phone-call",
			"feedback-thinking",
		]);

		submitButton.click();

		await flushMicrotasks(12);
		const created = readSandboxPreferences(storage).createdActionGroups.find((group) => group.id.startsWith("created-"));
		expect(created).toMatchObject({
			stateGroupId: "user-feedback",
			visualSlot: "feedback-head-pat",
		});
		const createdNode = root.querySelector(`[data-action-workflow-node="${created?.id}"]`);
		expect(createdNode?.getAttribute("aria-pressed")).toBe("true");
		expect(createdNode?.getAttribute("data-action-workflow-connected")).toBe("false");
		expect(root.querySelector("[data-action-workflow-state]")?.getAttribute("data-action-workflow-state")).toBe("user-feedback");
	});

	it("offers all runtime templates when creating a custom free-activity action group", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const templateSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-template]",
		);
		const submitButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!templateSelect || !submitButton) {
			throw new Error("Expected custom action-group form controls to mount");
		}

		expect(Array.from(templateSelect.options).map((option) => option.value)).toContain(
			"expression-angry-pop",
		);
		expect(Array.from(templateSelect.options).map((option) => option.value)).toContain(
			"thinking-tilt",
		);

		templateSelect.value = "expression-angry-pop";
		templateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		submitButton.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).createdActionGroups.find((group) => group.id.startsWith("created-"))).toMatchObject({
			stateGroupId: "free-activity",
			visualSlot: "free-activity",
			selectedAppliedActionId: "expression-angry-pop",
		});
	});

	it("submits a custom free-activity action group through preferences and the action editor model", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-custom-rest",
					name: "自定义摸鱼图",
					assetId: "user:gallery-custom-rest",
					originalImageName: "custom-rest.webp",
					userImageName: "",
					src: "data:image/png;base64,custom-rest",
				},
			],
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const nameInput = form.querySelector<HTMLInputElement>(
			"[data-action-editor-create-group-name]",
		);
		const imagePickerOpenAction = form.querySelector<HTMLButtonElement>(
			".pet-action-editor-create-group-page__preview-actions [data-action-editor-create-group-image-picker-open]",
		);
		const stateGroupSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-state-group]",
		);
		const templateSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-template]",
		);
		const durationInput = form.querySelector<HTMLInputElement>(
			"[data-action-editor-create-group-duration]",
		);
		const submitButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (
			!nameInput ||
			!imagePickerOpenAction ||
			!stateGroupSelect ||
			!templateSelect ||
			!durationInput ||
			!submitButton
		) {
			throw new Error("Expected custom action-group form controls to mount");
		}

		nameInput.value = "摸鱼伸展";
		expect(stateGroupSelect.value).toBe("free-activity");
		templateSelect.value = "soft-breath";
		templateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		durationInput.value = "7500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		expect(
			form.querySelector<HTMLElement>("[data-action-editor-create-group-menu]")?.hidden,
		).toBe(true);
		imagePickerOpenAction.click();

		expect(root.querySelector("[data-action-editor-create-group-form]")).toBeNull();
		expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();

		const customImageItem = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-picker-item="gallery-custom-rest"]',
		);

		if (!customImageItem) {
			throw new Error("Expected custom image picker item to mount");
		}

		customImageItem.click();
		await flushMicrotasks(12);

		const updatedForm = root.querySelector<HTMLFormElement>(
			"[data-action-editor-create-group-form]",
		);
		const updatedPreview = updatedForm?.querySelector<HTMLImageElement>(
			"[data-action-editor-create-group-preview-host] img[src=\"data:image/png;base64,custom-rest\"]",
		);
		const updatedSubmitButton = updatedForm?.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!updatedForm || !updatedPreview || !updatedSubmitButton) {
			throw new Error("Expected custom action-group form to return after image pick");
		}

		expect(updatedPreview.src).toBe("data:image/png;base64,custom-rest");
		expect(updatedForm.querySelector("[data-action-editor-create-group-image]")).toBeNull();
		updatedSubmitButton.click();

		await flushMicrotasks(12);
		const savedGroup = readSandboxPreferences(storage).createdActionGroups.find((group) => group.id.startsWith("created-"));

		expect(savedGroup).toMatchObject({
			name: "摸鱼伸展",
			stateGroupId: "free-activity",
			visualSlot: "free-activity",
			assetRef: { type: "user", assetId: "user:gallery-custom-rest" },
			imageSrc: "data:image/png;base64,custom-rest",
			durationMs: 7500,
			selectedAppliedActionId: "soft-breath",
		});
		expect(savedGroup?.id).toMatch(/^created-free-activity-/u);
		await flushMicrotasks(12);
		expectDefaultSuiteRestPhoneSource(readSandboxPreferences(storage));
		expect(root.querySelector("[data-action-editor-create-group-form]")).toBeNull();
		openActionEditorAssetsPanel(root);
		const createdCard = root.querySelector<HTMLElement>(
			`[data-action-editor-action-card-id="${savedGroup?.id ?? ""}"]`,
		);

		expect(createdCard).not.toBeNull();
		expect(createdCard?.textContent).toContain("摸鱼伸展");
		createdCard?.click();
		const createdPreview = root.querySelector<HTMLElement>(
			`[data-action-editor-material-preview-group="${savedGroup?.id ?? ""}"]`,
		);

		expect(createdPreview).not.toBeNull();
		expect(
			createdPreview?.querySelector(
				'img[src="data:image/png;base64,custom-rest"]',
			),
		).not.toBeNull();
	});

	it("renders created custom action-group cards with the shared editable controls", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const submitButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!submitButton) {
			throw new Error("Expected custom action-group submit button to mount");
		}

		submitButton.click();
		await flushMicrotasks(12);
		openActionEditorAssetsPanel(root);

		const createdCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card-id^="created-"][data-action-editor-action-card-source="user"]',
		);

		if (!createdCard) {
			throw new Error("Expected created custom action-group card to mount");
		}

		await flushMicrotasks(12);
		const createdGroup = readSandboxPreferences(storage).createdActionGroups.find((group) => group.id.startsWith("created-"));
		if (!createdGroup) {
			throw new Error("Expected created custom action group to persist");
		}

		expect(createdCard.dataset.actionEditorActionCardSource).toBe("user");
		expect(createdCard.dataset.actionEditorActionCardId).toBe(createdGroup.id);
		expect(
			createdCard.querySelector(
				`[data-settings-status="${createdGroup.id}"]`,
			)?.textContent?.trim(),
		).toBe("Custom");
		expect(createdCard.classList.contains("pet-action-editor-gallery-row")).toBe(true);
		expect(createdCard.querySelector(".pet-action-editor-action-card__preview-shell")).toBeNull();
		expect(
			createdCard.querySelector(
				`[data-action-editor-detail-controls="${createdGroup.id}"]`,
			),
		).toBeNull();
		expect(
			createdCard.querySelector(
				`[data-action-editor-choose-library="${createdGroup.id}"]`,
			),
		).not.toBeNull();
		expect(createdCard.textContent).not.toContain("受控新增动作组");
		expect(createdCard.textContent).not.toContain("User");
	});

	it("persists user-created rest-phone edits by action group id without changing the system slot settings", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"free-activity": "data:image/png;base64,system-rest-phone",
			},
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 6500,
					selectedAppliedActionId: "expression-angry-pop",
				},
			},
			createdActionGroups: [
				{
					id: "user-rest-phone-edit-test",
					name: "用户手机动作组",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					imageSrc: "data:image/png;base64,user-rest-phone-initial",
					durationMs: 7000,
					selectedAppliedActionId: "soft-breath",
				},
			],
			galleryItems: [
				{
					id: "gallery-user-rest-phone-next",
					name: "用户手机新图",
					assetId: "user:gallery-user-rest-phone-next",
					originalImageName: "user-rest-phone-next.webp",
					userImageName: "",
					src: "data:image/png;base64,user-rest-phone-next",
				},
			],
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAdvancedEditor(root);
		const currentActionSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-editor-current-action]",
		);
		if (!currentActionSelect) {
			throw new Error("Expected action editor current action picker to mount");
		}
		currentActionSelect.value = "user-rest-phone-edit-test";
		currentActionSelect.dispatchEvent(new Event("change", { bubbles: true }));

		const systemCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card="rest-phone"][data-action-editor-action-card-source="system"]',
		);
		const userCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card-id="user-rest-phone-edit-test"][data-action-editor-action-card-source="user"]',
		);
		const userDurationInput = userCard?.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="user-rest-phone-edit-test"]',
		);
		const userTemplateSelect = userCard?.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="user-rest-phone-edit-test"]',
		);
		if (!userCard || !userDurationInput || !userTemplateSelect) {
			throw new Error("Expected user rest-phone advanced controls to mount");
		}

		expect(systemCard).toBeNull();
		expect(userCard.dataset.actionEditorActionCard).toBe("user-rest-phone-edit-test");
		expect(userCard.dataset.actionEditorActionCardSource).toBe("user");

		userDurationInput.value = "8500";
		userDurationInput.dispatchEvent(new Event("input", { bubbles: true }));
		userTemplateSelect.value = "expression-angry-pop";
		userTemplateSelect.dispatchEvent(new Event("change", { bubbles: true }));

		openActionEditorAssetsPanel(root);
		const userMaterialCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card-id="user-rest-phone-edit-test"][data-action-editor-action-card-source="user"]',
		);
		const userChooseButton = userMaterialCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-choose-library="user-rest-phone-edit-test"]',
		);
		if (!userChooseButton) {
			throw new Error("Expected user-created action group material action to mount");
		}
		userChooseButton.click();

		const pickerItem = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-picker-item="gallery-user-rest-phone-next"]',
		);
		if (!pickerItem) {
			throw new Error("Expected user-created action group image picker item to mount");
		}

		pickerItem.click();

		await flushMicrotasks(12);
		const savedPreferences = readSandboxPreferences(storage);
		expect(savedPreferences.createdActionGroups).toEqual([
			expect.objectContaining({
				id: "user-rest-phone-edit-test",
				visualSlot: "free-activity",
				imageSrc: "data:image/png;base64,user-rest-phone-next",
				assetRef: { type: "user", assetId: "user:gallery-user-rest-phone-next" },
				durationMs: 8500,
				selectedAppliedActionId: "expression-angry-pop",
			}),
		]);
		expect(savedPreferences.actionGroupMaterialPools).toContainEqual(
			expect.objectContaining({
				actionGroupId: "user-rest-phone-edit-test",
				coverAssetRef: {
					type: "user",
					assetId: "user:gallery-user-rest-phone-next",
				},
				materialRefs: [
					expect.objectContaining({
						assetRef: {
							type: "user",
							assetId: "user:gallery-user-rest-phone-next",
						},
						enabled: true,
					}),
				],
			}),
		);
		expect(savedPreferences.actionEditorActionGroupSettings["free-activity"]).toEqual({
			durationMs: 6500,
			selectedAppliedActionId: "expression-angry-pop",
		});
		expect(savedPreferences.appearanceSources["free-activity"]).toBe(
			"data:image/png;base64,system-rest-phone",
		);
		openActionEditorAssetsPanel(root);
		const editedCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card-id="user-rest-phone-edit-test"]',
		);

		expect(editedCard).not.toBeNull();
		editedCard?.click();
		const editedPreview = root.querySelector<HTMLElement>(
			'[data-action-editor-material-preview-group="user-rest-phone-edit-test"]',
		);

		expect(editedPreview).not.toBeNull();
			expect(
				editedPreview?.querySelector(
					'[data-action-editor-material-cover="true"]',
				),
			).not.toBeNull();
	});

	it("shows action-group card menus while enabling delete for non-idle and user-created groups", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-rest-delete-test",
					name: "可删除动作组",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const systemCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card="rest-phone"][data-action-editor-action-card-source="system"]',
		);
		const feedbackCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card="feedback-shy"][data-action-editor-action-card-source="system"]',
		);
		const userCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card-source="user"]',
		);

		const systemMenuTrigger = systemCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-action-group-menu-trigger="rest-phone"]',
		);
		const systemDeleteAction = systemCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="rest-phone"]',
		);
		const userDeleteAction = userCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="user-rest-delete-test"]',
		);
		const feedbackDeleteAction = feedbackCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="feedback-shy"]',
		);

		expect(systemMenuTrigger).not.toBeNull();
		expect(systemDeleteAction).not.toBeNull();
		expect(systemDeleteAction?.disabled).toBe(false);
		expect(systemDeleteAction?.getAttribute("aria-disabled")).toBeNull();
		expect(systemDeleteAction?.getAttribute("title")).toBeNull();
		expect(feedbackDeleteAction).not.toBeNull();
		expect(feedbackDeleteAction?.disabled).toBe(false);
		expect(feedbackDeleteAction?.getAttribute("aria-disabled")).toBeNull();
		expect(feedbackDeleteAction?.getAttribute("title")).toBeNull();
		expect(
			userDeleteAction,
		).not.toBeNull();
		expect(userDeleteAction?.disabled).toBe(false);
		expect(
			userCard?.querySelector(
				'[data-action-editor-action-group-menu-trigger="user-rest-delete-test"]',
			),
		).not.toBeNull();
	});

	it("toggles and dismisses the user-created action-group card menu", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		document.body.append(root);

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-rest-menu-test",
					name: "菜单动作组",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const menuTrigger = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-action-group-menu-trigger="user-rest-menu-test"]',
		);
		const menu = root.querySelector<HTMLElement>(
			'[data-action-editor-action-group-menu="user-rest-menu-test"]',
		);

		if (!menuTrigger || !menu) {
			throw new Error("Expected action group menu controls to mount");
		}

		expect(menu.hidden).toBe(true);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("false");

		menuTrigger.click();

		expect(menu.hidden).toBe(false);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("true");
		expect(menu.textContent).toContain("删除动作组");

		root.querySelector<HTMLElement>(".pet-console-sidebar__intro")?.click();

		expect(menu.hidden).toBe(true);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("false");

		menuTrigger.click();
		expect(menu.hidden).toBe(false);

		menuTrigger.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);

		expect(menu.hidden).toBe(true);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("false");
	});

	it("toggles the default system action-group card menu", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const menuTrigger = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-action-group-menu-trigger="idle"]',
		);
		const menu = root.querySelector<HTMLElement>(
			'[data-action-editor-action-group-menu="idle"]',
		);
		const deleteAction = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="idle"]',
		);

		if (!menuTrigger || !menu || !deleteAction) {
			throw new Error("Expected default action group menu controls to mount");
		}

		expect(menu.hidden).toBe(true);
		expect(deleteAction.disabled).toBe(true);

		menuTrigger.click();

		expect(menu.hidden).toBe(false);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("true");
		expect(menu.textContent).toContain("删除动作组");
	});

	it("deletes a user-created action group through the preferences service flow", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-rest-delete-test",
					name: "可删除动作组",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					imageSrc: "data:image/png;base64,user-rest-delete-test",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		root
			.querySelector<HTMLButtonElement>(
				'[data-action-editor-delete-action-group="user-rest-delete-test"]',
			)
			?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).createdActionGroups).toEqual([]);
		expect(
			root.querySelector(
				'[data-action-editor-delete-action-group="user-rest-delete-test"]',
			),
		).toBeNull();
		expect(root.textContent).not.toContain("可删除动作组");
	});

	it("deletes built-in non-idle action groups through the preferences service flow", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const feedbackDeleteAction = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="feedback-shy"]',
		);

		expect(feedbackDeleteAction).not.toBeNull();
		expect(feedbackDeleteAction?.disabled).toBe(false);

		feedbackDeleteAction?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).removedActionEditorActionGroupIds).toEqual([
			"feedback-shy",
		]);
		expect(
			root.querySelector(
				'[data-action-editor-action-card="feedback-shy"][data-action-editor-action-card-source="system"]',
			),
		).toBeNull();
		expect(
			root.querySelector('[data-action-editor-delete-action-group="idle"]'),
		).not.toBeNull();
	});

	it("does not expose the legacy free-activity add action outside the controlled form", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		expect(
			root.querySelector('[data-action-editor-add-action-group="free-activity"]'),
		).toBeNull();
		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).createdActionGroups).toEqual(createEditablePetPreferences().createdActionGroups);
	});

});
