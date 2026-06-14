// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import type {
	PetActionEditorModel,
	PetActionEditorModelInput,
} from "../suite/pet-action-editor-model";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { loadPetPreferences, savePetPreferences } from "../state/pet-preferences";
import { mountPetConsoleApp } from "./app";
import {
	createStorageStub,
	createTestAppearance,
	expectActionEditorRuntimePreview,
	getActionEditorActionCard,
	openActionEditorAssetsPanel,
	openRestPhoneActionEditorCard,
} from "./test-helpers";

type CreateDesktopPetActionEditorModel = (
	input: PetActionEditorModelInput,
) => PetActionEditorModel;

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

	it("persists rest-phone card duration and selected template edits", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);
		const chooseButton = actionCard.querySelector<HTMLButtonElement>(
			'[data-action-editor-choose-library="rest-phone"]',
		);
		const durationInput = actionCard.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="rest-phone"]',
		);
		const actionTemplateSelect = actionCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="rest-phone"]',
		);

		if (!chooseButton || !durationInput || !actionTemplateSelect) {
			throw new Error("Expected rest-phone actionEditor card controls to mount");
		}

		expect(chooseButton.textContent).toContain("更换图片");
		expect(actionTemplateSelect.disabled).toBe(false);
		expect(
			Array.from(actionTemplateSelect.options).map((option) =>
				option.textContent?.trim(),
			),
		).toEqual(expect.arrayContaining(["爪爪轻点", "静息", "害羞抖动"]));

		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));
		actionTemplateSelect.value = "paw-tap";
		actionTemplateSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(
			loadPetPreferences(storage).actionEditorActionGroupSettings["rest-phone"],
		).toEqual({
			durationMs: 6500,
			selectedAppliedActionId: "paw-tap",
		});
		expect(
			root.querySelector('[data-action-editor-action-card="rest-phone"]'),
		).not.toBeNull();
		expect(toastControllerShowMock).toHaveBeenNthCalledWith(1, {
			title: "停留时长已保存",
			message: "手机动作组 · 6.5s",
			tone: "success",
		});
		expect(toastControllerShowMock).toHaveBeenNthCalledWith(2, {
			title: "动作模板已保存",
			message: "爪爪轻点",
			tone: "success",
		});
	});


	it("deduplicates the duration toast when the same committed value dispatches change repeatedly", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);
		const durationInput = actionCard.querySelector<HTMLInputElement>(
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
			message: "手机动作组 · 6.5s",
			tone: "success",
		});
	});

	it("reports when an invalid action group duration is corrected in place", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);
		const durationInput = actionCard.querySelector<HTMLInputElement>(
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
		expect(
			loadPetPreferences(storage).actionEditorActionGroupSettings["rest-phone"],
		).toEqual({
			durationMs: 2000,
			selectedAppliedActionId: "paw-tap",
		});
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "停留时长已修正",
			message: "手机动作组 · 2s",
			tone: "success",
		});
	});


	it("renders rest-phone with a registered single template instead of the old empty-action placeholder", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const restPhoneCard = getActionEditorActionCard(root, "rest-phone");
		const select = restPhoneCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="rest-phone"]',
		);

		if (!select) {
			throw new Error("Expected rest-phone actionEditor select to mount");
		}

		expect(restPhoneCard.textContent).toContain("动作模板");
		expect(
			restPhoneCard.querySelector('[data-action-editor-summary-meta="rest-phone"]')
				?.textContent,
		).not.toContain("当前模板：爪爪轻点");
		expect(
			restPhoneCard.querySelector("[data-action-editor-applied-action]"),
		).toBeNull();
		expect(restPhoneCard.textContent).not.toContain("当前没有可选动作");
		expect(
			Array.from(select.options).map((option) => option.textContent?.trim()),
		).toEqual(expect.arrayContaining(["爪爪轻点", "静息", "害羞抖动"]));
		expect(select.disabled).toBe(false);
	});


	it("renders real applied actions in the actionEditor dropdown and persists changes", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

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
		).toEqual(expect.arrayContaining(["得意歪头", "害羞抖动", "静息"]));

		if (!select) {
			throw new Error("Expected feedback-shy select to mount");
		}

		select.value = "panic-shake";
		select.dispatchEvent(new Event("change", { bubbles: true }));

		expect(
			loadPetPreferences(storage).actionEditorActionGroupSettings["feedback-shy"],
		).toEqual({
			durationMs: 5000,
			selectedAppliedActionId: "panic-shake",
		});
	});


	it("shows a structured hint when the stored action template is incompatible", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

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
							{ id: "smug-tilt", label: "得意歪头" },
							{ id: "panic-shake", label: "害羞抖动" },
						],
						defaultAppliedActionId: "smug-tilt",
						selectedAppliedActionId: "smug-tilt",
						previewAppliedActionId: "smug-tilt",
						selectedAppliedActionLabel: "得意歪头",
						runtimeActionLabels: ["得意歪头", "害羞抖动"],
						runtimeActionSummary: "当前模板：得意歪头",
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

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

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
		expect(actionCard.textContent).toContain("当前模板：得意歪头");
	});


	it("updates the current actionEditor action card in place when changing an action template", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const actionEditorMain = root.querySelector<HTMLElement>(".pet-console-main");
		const actionCard = getActionEditorActionCard(root, "feedback-shy");
		const select = actionCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);
		const summaryMeta = actionCard.querySelector<HTMLElement>(
			'[data-action-editor-summary-meta="feedback-shy"]',
		);

		if (!actionEditorMain || !select || !summaryMeta) {
			throw new Error("Expected feedback-shy actionEditor card controls to mount");
		}

		actionEditorMain.scrollTop = 240;
		actionEditorMain.scrollLeft = 12;

		expect(summaryMeta.textContent).not.toContain("当前模板：得意歪头");
		expect(
			actionCard.querySelector("[data-action-editor-applied-action]"),
		).toBeNull();
		const runtimePreview = expectActionEditorRuntimePreview(actionCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "smug-tilt",
			playbackMode: "loop",
			effectPresets: "micro-tilt scale-pulse",
		});
		const playbackOutput = actionCard.querySelector<HTMLOutputElement>(
			'[data-action-editor-template-playback="feedback-shy"]',
		);

		if (!playbackOutput) {
			throw new Error("Expected template playback output to mount");
		}

		expect(playbackOutput.textContent).toBe("循环播放");
		const previousEffectPresets = runtimePreview.dataset.petEffectPresets;

		select.value = "panic-shake";
		select.focus();
		select.dispatchEvent(new Event("change", { bubbles: true }));

		const updatedActionEditorMain =
			root.querySelector<HTMLElement>(".pet-console-main");
		const updatedActionCard = getActionEditorActionCard(root, "feedback-shy");
		const updatedSelect = updatedActionCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);
		const updatedSummaryMeta = updatedActionCard.querySelector<HTMLElement>(
			'[data-action-editor-summary-meta="feedback-shy"]',
		);
		const updatedPlaybackOutput =
			updatedActionCard.querySelector<HTMLOutputElement>(
				'[data-action-editor-template-playback="feedback-shy"]',
			);

		if (!updatedPlaybackOutput) {
			throw new Error("Expected template playback output to mount");
		}

		expect(updatedActionEditorMain).toBe(actionEditorMain);
		expect(updatedActionCard).toBe(actionCard);
		expect(updatedSelect).toBe(select);
		expect(updatedPlaybackOutput).toBe(playbackOutput);
		expect(updatedActionEditorMain?.scrollTop).toBe(240);
		expect(updatedActionEditorMain?.scrollLeft).toBe(12);
		expect(updatedSummaryMeta?.textContent).not.toContain("当前模板：害羞抖动");
		expect(
			updatedActionCard.querySelector("[data-action-editor-applied-action]"),
		).toBeNull();
		const updatedRuntimePreview = expectActionEditorRuntimePreview(
			updatedActionCard,
			{
				actionEditorPreviewStage: "runtime-action",
				runtimePreview: "action",
				appliedActionId: "panic-shake",
				playbackMode: "once",
				effectPresets: "alert-pop micro-tilt",
			},
		);
		expect(updatedRuntimePreview.dataset.petEffectPresets).not.toBe(
			previousEffectPresets,
		);
		expect(updatedPlaybackOutput.textContent).toBe("单次播放");
	});


	it("renders a multi-action select as enabled and populated from available applied actions", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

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
		).toEqual(expect.arrayContaining(["得意歪头", "害羞抖动", "静息"]));
	});


	it("persists actionEditor action select changes through preferencesService.setActionEditorActionGroupSetting", () => {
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

		openActionEditorAssetsPanel(root);

		const select = getActionEditorActionCard(
			root,
			"feedback-shy",
		).querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!select) {
			throw new Error("Expected feedback-shy actionEditor select to mount");
		}

		select.value = "panic-shake";
		select.dispatchEvent(new Event("change", { bubbles: true }));

		expect(
			loadPetPreferences(storage).actionEditorActionGroupSettings["feedback-shy"],
		).toEqual({
			durationMs: 7000,
			selectedAppliedActionId: "panic-shake",
		});
	});


	it("keeps the layered action selected when duration sync runs", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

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
						selectedAppliedActionId: "panic-shake",
						isCustomized: false,
					},
					summary: {
						availableAppliedActions: [
							{ id: "smug-tilt", label: "得意歪头" },
							{ id: "panic-shake", label: "害羞抖动" },
						],
						defaultAppliedActionId: "smug-tilt",
						selectedAppliedActionId: "panic-shake",
						previewAppliedActionId: "panic-shake",
						selectedAppliedActionLabel: "害羞抖动",
						runtimeActionLabels: ["得意歪头", "害羞抖动"],
						runtimeActionSummary: "当前动作：害羞抖动",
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

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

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

		expect(actionTemplateSelect.value).toBe("panic-shake");

		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(actionTemplateSelect.value).toBe("panic-shake");
	});


	it("renders idle as unbound by default while preserving its template candidates", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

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
		expect(idleCard.textContent).toContain("可选模板：静息");
	});


	it("keeps the active actionEditor action-group duration control mounted while editing", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();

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
