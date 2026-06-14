// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { PET_MOTION_PRESET_ONCE_DURATIONS_MS } from "../runtime/pet-motion-contract";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { savePetPreferences } from "../state/pet-preferences";
import { mountPetConsoleApp } from "./app";
import {
	createStorageStub,
	createTestAppearance,
	expectActionEditorRuntimePreview,
	getActionEditorActionCard,
	openActionEditorAssetsPanel,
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

	it("renders a button-like actionEditor preview trigger with visual-only overlay copy", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);
		const previewTrigger = actionCard.querySelector<HTMLButtonElement>(
			'[data-action-editor-preview-trigger="rest-phone"]',
		);
		const chooseButton = actionCard.querySelector<HTMLButtonElement>(
			'[data-action-editor-choose-library="rest-phone"]',
		);
		const previewActions = actionCard.querySelector<HTMLElement>(
			"[data-action-editor-preview-actions]",
		);
		const resetButton = actionCard.querySelector<HTMLButtonElement>(
			'[data-action="reset-action-editor-asset"][data-slot="rest-phone"]',
		);
		const previewImage = actionCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="rest-phone"]',
		);

		if (
			!previewTrigger ||
			!previewActions ||
			!chooseButton ||
			!resetButton ||
			!previewImage
		) {
			throw new Error("Expected rest-phone preview controls to mount");
		}

		expect(previewTrigger.tagName).toBe("BUTTON");
		expect(previewTrigger.getAttribute("type")).toBe("button");
		expect(previewTrigger.getAttribute("aria-label")).toContain("预览");
		expect(previewActions.contains(chooseButton)).toBe(true);
		expect(previewActions.contains(resetButton)).toBe(true);
		expect(
			actionCard
				.querySelector(".pet-action-editor-action-card__preview-shell")
				?.contains(previewActions),
		).toBe(true);
		expect(
			actionCard.querySelector("[data-action-editor-preview-overlay]"),
		).toBeNull();
		expect(previewImage.getAttribute("src")).toBe("/rest-phone.webp");
		expect(previewImage.getAttribute("alt")).toBe("手机动作组");
		expectActionEditorRuntimePreview(actionCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "paw-tap",
			playbackMode: "once",
			effectPresets: "overshoot-bounce micro-tilt",
		});
		expect(actionCard.textContent).toContain("单次播放");
		expect(chooseButton.textContent).toContain("更换图片");

		previewTrigger?.focus();

		expect(
			root.querySelector('[data-action-editor-preview-trigger="rest-phone"]'),
		).toBe(previewTrigger);
		expect(document.activeElement).toBe(previewTrigger);
		expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
	});


	it("renders a looping preview stage for actionEditor action groups with a loopable applied action", () => {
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

		const shyCard = getActionEditorActionCard(root, "feedback-shy");
		const previewImage = shyCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="feedback-shy"]',
		);

		expectActionEditorRuntimePreview(shyCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "smug-tilt",
			playbackMode: "loop",
			effectPresets: "micro-tilt scale-pulse",
		});
		expect(previewImage?.getAttribute("src")).toContain(
			"pet-xiaoz-feedback-shy.webp",
		);
		expect(previewImage?.getAttribute("alt")).toBe("害羞反馈组");
	});


	it("renders the idle actionEditor preview with runtime idle motion inside the shared preview shell", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const idleCard = getActionEditorActionCard(root, "idle");
		const previewImage = idleCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="idle"]',
		);
		const runtimePreview = expectActionEditorRuntimePreview(idleCard, {
			actionEditorPreviewStage: "runtime-idle",
			runtimePreview: "idle",
			appliedActionId: null,
			playbackMode: null,
			effectPresets: "",
		});

		expect(idleCard.getAttribute("data-action-editor-system-role")).toBe(
			"baseline-fallback",
		);
		expect(
			runtimePreview.querySelector(
				'.pet-card__face[data-pet-face-visibility="visible"] .pet-image',
			),
		).toBe(previewImage);
		expect(
			previewImage?.classList.contains("pet-action-editor-action-card__preview"),
		).toBe(true);
		expect(previewImage?.classList.contains("pet-card__image--front")).toBe(
			true,
		);
		expect(previewImage?.classList.contains("pet-image")).toBe(true);
		expect(previewImage?.getAttribute("src")).toBe("/idle.webp");
		expect(previewImage?.getAttribute("alt")).toBe("默认动作组");
	});


	it("keeps the idle actionEditor preview on the live idle stage when soft-breath is explicitly selected", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				idle: {
					durationMs: 5000,
					selectedAppliedActionId: "soft-breath",
				},
			},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const idleCard = getActionEditorActionCard(root, "idle");

		expect(
			idleCard.querySelector("[data-action-review-preview-stage]"),
		).toBeNull();
		expect(
			idleCard.querySelector<HTMLElement>("[data-action-editor-preview-stage]")
				?.dataset.actionEditorPreviewStage,
		).toBe("runtime-idle");
		expect(
			idleCard.querySelector<HTMLElement>(
				'[data-action-editor-runtime-preview="idle"]',
			)?.dataset.petEffectPresets,
		).toBeUndefined();
	});


	it("renders a looping preview stage for free-activity groups that only have once-actions", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const tiptoeCard = getActionEditorActionCard(root, "rest-tiptoe");
		const previewImage = tiptoeCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="rest-tiptoe"]',
		);

		expectActionEditorRuntimePreview(tiptoeCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "stretch-pop",
			playbackMode: "once",
			effectPresets: "overshoot-bounce scale-pulse",
		});
		expect(
			tiptoeCard
				.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')
				?.getAttribute("data-action-editor-preview-loop-cadence"),
		).toBeNull();
		expect(tiptoeCard.textContent).toContain("单次播放");
		expect(previewImage?.getAttribute("src")).toBe("/rest-tiptoe.webp");
		expect(previewImage?.getAttribute("alt")).toBe("踮脚动作组");
	});


	it("cycles once-template actionEditor previews through action, idle hold, then action again", () => {
		vi.useFakeTimers();

		try {
			const root = document.createElement("div");
			const storage = createStorageStub();

			mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});

			openActionEditorAssetsPanel(root);

			const tiptoeCard = getActionEditorActionCard(root, "rest-tiptoe");
			const onceDurationMs =
				PET_MOTION_PRESET_ONCE_DURATIONS_MS["overshoot-bounce"];
			const cycleDurationMs = 4000;
			const getRuntimePreview = (): HTMLElement => {
				const preview = tiptoeCard.querySelector<HTMLElement>(
					"[data-action-editor-runtime-preview]",
				);

				if (!preview) {
					throw new Error("Expected actionEditor runtime preview to mount");
				}

				return preview;
			};

			expectActionEditorRuntimePreview(tiptoeCard, {
				actionEditorPreviewStage: "runtime-action",
				runtimePreview: "action",
				appliedActionId: "stretch-pop",
				playbackMode: "once",
				effectPresets: "overshoot-bounce scale-pulse",
			});
			expect(
				getRuntimePreview().getAttribute("data-action-editor-preview-action-id"),
			).toBe("stretch-pop");

			vi.advanceTimersByTime(onceDurationMs - 1);
			expect(getRuntimePreview().dataset.actionEditorRuntimePreview).toBe("action");
			expect(getRuntimePreview().dataset.petAppliedActionId).toBe(
				"stretch-pop",
			);

			vi.advanceTimersByTime(1);
			expect(getRuntimePreview().dataset.actionEditorRuntimePreview).toBe("idle");
			expect(
				getRuntimePreview().getAttribute("data-pet-applied-action-id"),
			).toBeNull();
			expect(
				getRuntimePreview().getAttribute("data-pet-playback-mode"),
			).toBeNull();
			expect(
				getRuntimePreview().getAttribute("data-pet-effect-presets"),
			).toBeNull();
			expect(
				tiptoeCard.querySelector<HTMLElement>("[data-action-editor-preview-stage]")
					?.dataset.actionEditorPreviewStage,
			).toBe("runtime-idle");

			vi.advanceTimersByTime(cycleDurationMs - onceDurationMs - 1);
			expect(getRuntimePreview().dataset.actionEditorRuntimePreview).toBe("idle");

			vi.advanceTimersByTime(1);
			expectActionEditorRuntimePreview(tiptoeCard, {
				actionEditorPreviewStage: "runtime-action",
				runtimePreview: "action",
				appliedActionId: "stretch-pop",
				playbackMode: "once",
				effectPresets: "overshoot-bounce scale-pulse",
			});
		} finally {
			vi.useRealTimers();
		}
	});


	it("renders a looping preview stage for user-feedback groups that only have once-actions", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const headPatCard = getActionEditorActionCard(root, "feedback-head-pat");
		const previewImage = headPatCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="feedback-head-pat"]',
		);

		expectActionEditorRuntimePreview(headPatCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "peek-out",
			playbackMode: "loop",
			effectPresets: "peek-hide-reveal micro-tilt",
		});
		expect(headPatCard.textContent).toContain("单次播放");
		expect(previewImage?.getAttribute("src")).toBe("/feedback-head-pat.webp");
		expect(previewImage?.getAttribute("alt")).toBe("摸头反馈组");
	});


	it("updates actionEditor preview playback mode when the selected template changes", () => {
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

		const shyCard = getActionEditorActionCard(root, "feedback-shy");
		const actionTemplateSelect = shyCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!actionTemplateSelect) {
			throw new Error("Expected feedback-shy actionEditor action select to mount");
		}

		expectActionEditorRuntimePreview(shyCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "smug-tilt",
			playbackMode: "loop",
			effectPresets: "micro-tilt scale-pulse",
		});
		expect(
			shyCard
				.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')
				?.getAttribute("data-action-editor-preview-loop-cadence"),
		).toBeNull();

		actionTemplateSelect.value = "panic-shake";
		actionTemplateSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expectActionEditorRuntimePreview(shyCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "panic-shake",
			playbackMode: "once",
			effectPresets: "alert-pop micro-tilt",
		});
	});


	it("renders actionEditor action previews through runtime motion layers and runtime data attributes", () => {
		const root = document.createElement("div");

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
		});
		openActionEditorAssetsPanel(root);
		const card = getActionEditorActionCard(root, "rest-tiptoe");
		const runtimePreview = card.querySelector(
			'[data-action-editor-runtime-preview="action"]',
		);

		expect(runtimePreview).not.toBeNull();
		expect(runtimePreview?.getAttribute("data-pet-effect-presets")).toMatch(
			/\S/u,
		);
		expect(runtimePreview?.getAttribute("data-pet-playback-mode")).toMatch(
			/^(once|loop)$/u,
		);
		expect(
			runtimePreview?.querySelector('[data-pet-motion-layer="frame"]'),
		).not.toBeNull();
		expect(
			runtimePreview?.querySelector('[data-pet-motion-layer="tilt"]'),
		).not.toBeNull();
		expect(
			runtimePreview?.querySelector('[data-pet-motion-layer="scale"]'),
		).not.toBeNull();
		expect(
			runtimePreview?.querySelector('[data-pet-motion-layer="mask"]'),
		).not.toBeNull();
		expect(
			runtimePreview?.querySelector("[data-action-review-preview-stage]"),
		).toBeNull();
	});

});
