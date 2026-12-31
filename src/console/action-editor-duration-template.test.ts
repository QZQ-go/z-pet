// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import type {
	PetActionEditorModel,
	PetActionEditorModelInput,
} from "../suite/pet-action-editor-model";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { mountPetConsoleApp } from "./app";
import {
	createStorageStub,
	seedEditableSuitePreferences,
	createTestAppearance,
	getActionEditorActionCard,
	openActionEditorAdvancedEditor,
	openRestPhoneActionEditorCard,
} from "./test-helpers";
import { readSandboxPreferences, flushMicrotasks } from "../pet-app/test-helpers";

type CreateDesktopPetActionEditorModel = (
	input: PetActionEditorModelInput,
) => PetActionEditorModel;

function openActionGroupDetail(root: HTMLElement, actionGroupId: string): HTMLElement {
	openActionEditorAdvancedEditor(root);
	const detail = getActionEditorActionCard(root, actionGroupId);

	if (!detail) {
		throw new Error(`Expected ${actionGroupId} action-group detail to mount`);
	}

	return detail;
}

const {
	createDesktopPetActionEditorModelMock,
	createDesktopPetActionEditorModelActualRef,
	createPetConsoleToastControllerMock,
	toastControllerShowMock,
} = vi.hoisted(() => {
	const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");

	return {
		createDesktopPetActionEditorModelMock: vi.fn(),
		createDesktopPetActionEditorModelActualRef: {
			current: null as null | CreateDesktopPetActionEditorModel,
		},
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

vi.mock("../suite/pet-action-editor-model", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../suite/pet-action-editor-model")>();

	createDesktopPetActionEditorModelActualRef.current =
		actual.createDesktopPetActionEditorModel;
	createDesktopPetActionEditorModelMock.mockImplementation(
		actual.createDesktopPetActionEditorModel,
	);

	return {
		...actual,
		createDesktopPetActionEditorModel: createDesktopPetActionEditorModelMock,
	};
});

describe("action-editor-duration-template", () => {
	afterEach(() => {
		document.body.innerHTML = "";
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createDesktopPetActionEditorModelMock.mockReset();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		if (createDesktopPetActionEditorModelActualRef.current) {
			createDesktopPetActionEditorModelMock.mockImplementation(
				createDesktopPetActionEditorModelActualRef.current,
			);
		}
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("persists rest-phone card duration and selected template edits", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const detail = openActionGroupDetail(root, "rest-phone");
		const durationInput = detail.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="rest-phone"]',
		);
		const actionTemplateSelect = detail.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="rest-phone"]',
		);

		if (!durationInput || !actionTemplateSelect) {
			throw new Error("Expected rest-phone actionEditor card controls to mount");
		}

		expect(
			detail.querySelector('[data-action-editor-switch-material="rest-phone"]'),
		).toBeNull();
		expect(
			detail.querySelector('[data-action-editor-add-material="rest-phone"]'),
		).toBeNull();
		expect(
			detail.querySelector("[data-action-editor-material-menu-trigger]"),
		).toBeNull();
		expect(actionTemplateSelect.disabled).toBe(false);
		expect(
			Array.from(actionTemplateSelect.options).map((option) =>
				option.textContent?.trim(),
			),
		).toEqual(expect.arrayContaining(["强力回弹", "静息", "强力回弹"]));

		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));
		actionTemplateSelect.value = "expression-angry-pop";
		actionTemplateSelect.dispatchEvent(new Event("change", { bubbles: true }));

		await flushMicrotasks(12);
		expect(
			readSandboxPreferences(storage).actionEditorActionGroupSettings["free-activity"],
		).toEqual({
			durationMs: 6500,
			selectedAppliedActionId: "expression-angry-pop",
		});
		expect(
			root.querySelector('[data-action-editor-action-card-id="rest-phone"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-action-editor-manage-materials="rest-phone"]'),
		).toBeNull();
		expect(toastControllerShowMock).toHaveBeenNthCalledWith(1, {
			title: "停留时长已保存",
			message: "玩手机 · 6.5s",
			tone: "success",
		});
		expect(toastControllerShowMock).toHaveBeenNthCalledWith(2, {
			title: "动作模板已保存",
			message: "强力回弹",
			tone: "success",
		});
	});


	it("deduplicates the duration toast when the same committed value dispatches change repeatedly", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorCard(root);
		const detail = openActionGroupDetail(root, "rest-phone");
		const durationInput = detail.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="rest-phone"]',
		);

		if (!durationInput) {
			throw new Error("Expected rest-phone actionEditor duration input to mount");
		}

		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));

		expect(toastControllerShowMock).toHaveBeenCalledTimes(1);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "停留时长已保存",
			message: "玩手机 · 6.5s",
			tone: "success",
		});
	});

	it("reports when an invalid action group duration is corrected in place", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorCard(root);
		const detail = openActionGroupDetail(root, "rest-phone");
		const durationInput = detail.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="rest-phone"]',
		);

		if (!durationInput) {
			throw new Error("Expected rest-phone actionEditor duration input to mount");
		}

		let rawDurationValue = "1000";
		Object.defineProperty(durationInput, "value", {
			configurable: true,
			get: () => rawDurationValue,
			set: (value) => {
				rawDurationValue = String(value);
			},
		});
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));

		expect(durationInput.value).toBe("2000");
		await flushMicrotasks(12);
		expect(
			readSandboxPreferences(storage).actionEditorActionGroupSettings["free-activity"],
		).toEqual({
			durationMs: 2000,
			selectedAppliedActionId: "expression-angry-pop",
		});
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "停留时长已修正",
			message: "玩手机 · 2s",
			tone: "success",
		});
	});


	it("renders rest-phone with a registered single template instead of the old empty-action placeholder", async () => {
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
		const select = restPhoneCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="rest-phone"]',
		);

		if (!select) {
			throw new Error("Expected rest-phone actionEditor select to mount");
		}

		expect(restPhoneCard.textContent).toContain("动作模板");
		expect(
			restPhoneCard.querySelector("[data-action-editor-applied-action]"),
		).toBeNull();
		expect(restPhoneCard.textContent).not.toContain("当前没有可选动作");
		expect(
			Array.from(select.options).map((option) => option.textContent?.trim()),
		).toEqual(expect.arrayContaining(["强力回弹", "静息", "强力回弹"]));
		expect(select.selectedOptions[0]?.textContent?.trim()).toBe("强力回弹");
		expect(select.disabled).toBe(false);
	});


	it("renders real applied actions in the actionEditor dropdown and persists changes", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);

		const select = getActionEditorActionCard(
			root,
			"feedback-shy",
		).querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		expect(
			Array.from(select?.options ?? []).map((option) =>
				option.textContent?.trim(),
			),
		).toEqual(expect.arrayContaining(["轻轻歪头", "强力回弹", "静息"]));

		if (!select) {
			throw new Error("Expected feedback-shy select to mount");
		}

		select.value = "expression-angry-pop";
		select.dispatchEvent(new Event("change", { bubbles: true }));

		await flushMicrotasks(12);
		expect(
			readSandboxPreferences(storage).actionEditorActionGroupSettings["feedback-shy"],
		).toEqual({
			durationMs: 5000,
			selectedAppliedActionId: "expression-angry-pop",
		});
	});


	it("shows a structured hint when the stored action template is incompatible", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		createDesktopPetActionEditorModelMock.mockImplementation(() => ({
			actionGroups: [
				{
					id: "feedback-shy",
					slot: "feedback-shy",
					definition: {
						id: "feedback-shy",
						behaviorState: "user-feedback",
						visualSlot: "feedback-shy",
						name: "害羞反馈组",
						description: "用户触发害羞反馈时使用的动作。",
						stateGroupName: "用户反馈状态组",
						stateGroupTag: "用户反馈",
						stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
					},
					editable: {
						durationMs: 7000,
						selectedAppliedActionId: "smug-tilt",
						isCustomized: false,
					},
					summary: {
						availableAppliedActions: [
							{ id: "smug-tilt", label: "轻轻歪头" },
							{ id: "expression-angry-pop", label: "强力回弹" },
						],
						defaultAppliedActionId: "smug-tilt",
						selectedAppliedActionId: "smug-tilt",
						previewAppliedActionId: "smug-tilt",
						selectedAppliedActionLabel: "轻轻歪头",
						runtimeActionLabels: ["轻轻歪头", "强力回弹"],
						runtimeActionSummary: "当前模板：轻轻歪头",
						canSwitchAction: true,
						selectedTemplatePlaybackType: "loop",
						selectedTemplatePlaybackLabel: "循环播放",
						selectedTemplateCompatibility: "fallback",
						selectedTemplateFailureReason:
							"missing-action 不兼容 feedback-shy，已回退到默认模板。",
						selectedAppliedActionEffectPresets: "micro-tilt",
						previewTemplatePlaybackType: "loop",
						previewAppliedActionEffectPresets: "micro-tilt",
						hasRuntimeAction: true,
						stateGroupId: "user-feedback",
						stateGroupName: "用户反馈状态组",
						stateGroupTag: "用户反馈",
						stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
					},
				},
			],
		}));

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);

		const actionCard = getActionEditorActionCard(root, "feedback-shy");
		const select = actionCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!select) {
			throw new Error("Expected feedback-shy actionEditor select to mount");
		}

		expect(select.value).toBe("smug-tilt");
		expect(actionCard.textContent).toContain("missing-action");
		expect(actionCard.textContent).toContain("feedback-shy");
		expect(actionCard.textContent).toContain("轻轻歪头");
	});

	it.each([
		["notice-pop", "feedback-head-pat"],
		["double-take", "feedback-phone-call"],
	] as const)("round-trips retired template %s while editing %s duration", async (retiredId, actionGroupId) => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				[actionGroupId]: {
					durationMs: 7000,
					selectedAppliedActionId: retiredId,
				},
			},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const detail = openActionGroupDetail(root, actionGroupId);
		const durationInput = detail.querySelector<HTMLInputElement>(
			`[data-action-editor-duration="${actionGroupId}"]`,
		);
		const actionTemplateSelect = detail.querySelector<HTMLSelectElement>(
			`[data-action-editor-action-template="${actionGroupId}"]`,
		);
		const unavailableOption = detail.querySelector<HTMLOptionElement>(
			"[data-action-editor-unavailable-template]",
		);

		if (!durationInput || !actionTemplateSelect || !unavailableOption) {
			throw new Error(`Expected ${actionGroupId} stale-template controls to mount`);
		}

		expect(actionTemplateSelect.value).toBe(retiredId);
		expect(unavailableOption.value).toBe(retiredId);
		expect(unavailableOption.disabled).toBe(true);
		expect(unavailableOption.textContent?.trim()).toBe(`不可用：${retiredId}`);

		durationInput.value = "7500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).actionEditorActionGroupSettings[actionGroupId]).toEqual({
			durationMs: 7500,
			selectedAppliedActionId: retiredId,
		});

		actionTemplateSelect.value = "expression-pop";
		actionTemplateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).actionEditorActionGroupSettings[actionGroupId]).toEqual({
			durationMs: 7500,
			selectedAppliedActionId: "expression-pop",
		});
	});


	it("updates the current actionEditor action card in place when changing an action template", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);
		const detail = openActionGroupDetail(root, "feedback-shy");

		const actionEditorMain = root.querySelector<HTMLElement>(".pet-console-main");
		const select = detail.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);
		const playbackOutput = detail.querySelector<HTMLOutputElement>(
			'[data-action-editor-template-playback="feedback-shy"]',
		);

		if (!actionEditorMain || !select || !playbackOutput) {
			throw new Error("Expected feedback-shy actionEditor detail controls to mount");
		}

		actionEditorMain.scrollTop = 240;
		actionEditorMain.scrollLeft = 12;

		expect(playbackOutput.textContent).toBe("循环播放");

		select.value = "expression-angry-pop";
		select.focus();
		select.dispatchEvent(new Event("change", { bubbles: true }));
		await flushMicrotasks(12);

		const updatedActionEditorMain =
			root.querySelector<HTMLElement>(".pet-console-main");
		const updatedDetail = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card-id="feedback-shy"]',
		);
		const updatedSelect = updatedDetail?.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);
		const updatedPlaybackOutput =
			updatedDetail?.querySelector<HTMLOutputElement>(
				'[data-action-editor-template-playback="feedback-shy"]',
			);

		if (!updatedPlaybackOutput) {
			throw new Error("Expected template playback output to mount");
		}

		expect(updatedActionEditorMain).toBe(actionEditorMain);
		expect(updatedDetail).toBe(detail);
		expect(updatedSelect).toBe(select);
		expect(updatedPlaybackOutput).toBe(playbackOutput);
		expect(updatedActionEditorMain?.scrollTop).toBe(240);
		expect(updatedActionEditorMain?.scrollLeft).toBe(12);
		expect(updatedPlaybackOutput.textContent).toBe("单次播放");
	});

	it("uses the shared select menu for the current action picker", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);

		const currentActionSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-editor-current-action]",
		);
		const currentActionMenu = root.querySelector<HTMLElement>(
			"[data-action-editor-current-action-menu]",
		);
		const currentActionTrigger =
			currentActionMenu?.querySelector<HTMLButtonElement>(
				".pet-ui-select-menu__trigger",
			);
		const feedbackShyOption =
			currentActionMenu?.querySelector<HTMLButtonElement>(
				'[data-select-menu-value="feedback-shy"]',
			);

		if (
			!currentActionSelect ||
			!currentActionMenu ||
			!currentActionTrigger ||
			!feedbackShyOption
		) {
			throw new Error("Expected current action shared select menu to mount");
		}

		expect(currentActionSelect.classList.contains("pet-ui-native-select-proxy")).toBe(
			true,
		);
		expect(
			currentActionMenu.classList.contains("pet-ui-select-menu--compact"),
		).toBe(true);
		expect(currentActionTrigger.getAttribute("aria-expanded")).toBe("false");

		currentActionTrigger.click();
		expect(currentActionTrigger.getAttribute("aria-expanded")).toBe("true");
		expect(
			currentActionMenu.querySelector<HTMLElement>(".pet-ui-select-menu__list")
				?.hidden,
		).toBe(false);

		feedbackShyOption.click();

		expect(currentActionSelect.value).toBe("feedback-shy");
		expect(
			root.querySelector('[data-action-editor-action-card-id="feedback-shy"]'),
		).not.toBeNull();
	});


	it("renders a multi-action select as enabled and populated from available applied actions", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);

		const select = getActionEditorActionCard(
			root,
			"feedback-shy",
		).querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!select) {
			throw new Error("Expected feedback-shy actionEditor select to mount");
		}

		expect(select.disabled).toBe(false);
		expect(
			Array.from(select.options).map((option) => option.textContent?.trim()),
		).toEqual(expect.arrayContaining(["轻轻歪头", "强力回弹", "静息"]));
	});


	it("persists actionEditor action select changes through preferencesService.setActionEditorActionGroupSetting", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage, {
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

		const select = getActionEditorActionCard(
			root,
			"feedback-shy",
		).querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!select) {
			throw new Error("Expected feedback-shy actionEditor select to mount");
		}

		select.value = "expression-angry-pop";
		select.dispatchEvent(new Event("change", { bubbles: true }));

		await flushMicrotasks(12);
		expect(
			readSandboxPreferences(storage).actionEditorActionGroupSettings["feedback-shy"],
		).toEqual({
			durationMs: 7000,
			selectedAppliedActionId: "expression-angry-pop",
		});
	});


	it("keeps the layered action selected when duration sync runs", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		createDesktopPetActionEditorModelMock.mockImplementation(() => ({
			actionGroups: [
				{
					id: "feedback-shy",
					slot: "feedback-shy",
					definition: {
						id: "feedback-shy",
						behaviorState: "user-feedback",
						visualSlot: "feedback-shy",
						name: "害羞反馈组",
						description: "用户触发害羞反馈时使用的动作。",
						stateGroupName: "用户反馈状态组",
						stateGroupTag: "用户反馈",
						stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
					},
					editable: {
						durationMs: 7000,
						selectedAppliedActionId: "expression-angry-pop",
						isCustomized: false,
					},
					summary: {
						availableAppliedActions: [
							{ id: "smug-tilt", label: "轻轻歪头" },
							{ id: "expression-angry-pop", label: "强力回弹" },
						],
						defaultAppliedActionId: "smug-tilt",
						selectedAppliedActionId: "expression-angry-pop",
						previewAppliedActionId: "expression-angry-pop",
						selectedAppliedActionLabel: "强力回弹",
						runtimeActionLabels: ["轻轻歪头", "强力回弹"],
						runtimeActionSummary: "当前动作：强力回弹",
						canSwitchAction: true,
						selectedTemplatePlaybackType: "once",
						selectedTemplatePlaybackLabel: "单次播放",
						selectedAppliedActionEffectPresets: "micro-tilt",
						previewTemplatePlaybackType: "once",
						previewAppliedActionEffectPresets: "micro-tilt",
						hasRuntimeAction: true,
						stateGroupId: "user-feedback",
						stateGroupName: "用户反馈状态组",
						stateGroupTag: "用户反馈",
						stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
					},
				},
			],
		}));

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);

		const actionCard = getActionEditorActionCard(root, "feedback-shy");
		const durationInput = actionCard.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="feedback-shy"]',
		);
		const actionTemplateSelect = actionCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!durationInput || !actionTemplateSelect) {
			throw new Error("Expected feedback-shy actionEditor controls to mount");
		}

		expect(actionTemplateSelect.value).toBe("expression-angry-pop");

		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(actionTemplateSelect.value).toBe("expression-angry-pop");
	});


	it("renders idle as unbound by default while preserving its template candidates", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);

		const idleCard = getActionEditorActionCard(root, "idle");
		const select = idleCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="idle"]',
		);

		if (!select) {
			throw new Error("Expected idle actionEditor select to mount");
		}

		expect(select.disabled).toBe(true);
		expect(select.value).toBe("");
		expect(
			Array.from(select.options).map((option) => option.textContent?.trim()),
		).toEqual(["默认待机", "静息"]);
		expect(idleCard.getAttribute("data-action-editor-uses-system-default")).toBe(
			"true",
		);
		expect(idleCard.textContent).not.toContain("当前没有可选动作");
		expect(idleCard.textContent).toContain("默认待机");
	});


	it("keeps the active actionEditor action-group duration control mounted while editing", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		document.body.append(root);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAdvancedEditor(root);

		const actionCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card="rest-phone"]',
		);
		const durationInput = root.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="rest-phone"]',
		);

		if (!actionCard || !durationInput) {
			throw new Error("Expected actionEditor duration control to mount");
		}

		durationInput.focus();
		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector('[data-action-editor-duration="rest-phone"]')).toBe(
			durationInput,
		);
		expect(document.activeElement).toBe(durationInput);
		expect(root.querySelector('[data-action-editor-action-card="rest-phone"]')).toBe(
			actionCard,
		);
	});

});
