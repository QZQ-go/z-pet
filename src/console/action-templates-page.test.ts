// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createActionWorkflowPreviewData } from "../playground/pet-action-workflow-preview";
import {
	PET_FLIP_TRANSITION_MS,
	PET_PRESENCE_LEASE_TIMEOUT_MS,
} from "../runtime/pet-runtime-contract";
import {
	createDesktopPetActionEditorModel,
	type PetActionEditorModelInput,
} from "../suite/pet-action-editor-model";
import { createActionTemplatesViewModel } from "./action-templates-view-model";
import { mountActionTemplatesPage } from "./action-templates-page";

let cleanup: (() => void) | undefined;
let root: HTMLElement | undefined;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	cleanup?.();
	cleanup = undefined;
	root?.remove();
	root = undefined;
	vi.restoreAllMocks();
	vi.useRealTimers();
});

function mountPage(
	options: {
		editorInput?: PetActionEditorModelInput;
		initialTemplateId?: string | null;
		initialActionGroupId?: string | null;
		initialViewMode?: "all" | "current-suite";
		initialStateFilter?: string;
		previewData?: ReturnType<typeof createActionWorkflowPreviewData>;
	} = {},
) {
	const viewModel = createActionTemplatesViewModel({
		actionEditorModel: createDesktopPetActionEditorModel(
			options.editorInput ?? { appearanceSources: {}, actionGroupSettings: {} },
		),
	});
	const previewData = options.previewData ?? createActionWorkflowPreviewData();
	const host = document.createElement("div");
	document.body.appendChild(host);
	root = host;
	cleanup = mountActionTemplatesPage(host, {
		viewModel,
		previewData,
		initialTemplateId: options.initialTemplateId ?? null,
		initialActionGroupId: options.initialActionGroupId ?? null,
		initialViewMode: options.initialViewMode,
		initialStateFilter: options.initialStateFilter as "all",
	});
	return { host, viewModel, previewData };
}

function click(element: Element | null): void {
	expect(element, "expected a clickable control in the page").toBeInstanceOf(Element);
	element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

function clickTemplateCard(host: HTMLElement, templateId: string): void {
	click(host.querySelector(`[data-action-templates-template="${templateId}"]`));
}

function clickPlay(host: HTMLElement): void {
	click(host.querySelector("[data-action-templates-play]"));
}

function clickStop(host: HTMLElement): void {
	click(host.querySelector("[data-action-templates-stop]"));
}

function clickReplay(host: HTMLElement): void {
	click(host.querySelector("[data-action-templates-replay]"));
}

function stage(host: HTMLElement): HTMLElement {
	const stageElement = host.querySelector<HTMLElement>("[data-action-templates-preview-host] .pet-stage");
	expect(stageElement, "expected the preview stage to stay mounted").not.toBeNull();
	return stageElement!;
}

function phase(host: HTMLElement): string {
	return host.querySelector<HTMLElement>("[data-action-templates-page]")!.dataset.actionTemplatesPhase!;
}

describe("action-templates-page", () => {
	it("keeps an unknown blueprint template selected and disables playback", () => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: {},
				actionGroupSettings: { "rest-phone": { durationMs: 5000, selectedAppliedActionId: "unknown.template" } },
			},
			initialActionGroupId: "rest-phone",
			initialViewMode: "current-suite",
		});
		expect(host.querySelector("[data-action-templates-stage-title]")?.textContent).toBe("unknown.template");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("模板定义缺失");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
		expect(host.querySelector("[data-action-templates-hud-title]")?.textContent).toBe("无法播放");
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
	});

	it.each(["unknown.direct-template", ""])("preserves explicit unavailable page selection %j", (templateId) => {
		const { host } = mountPage({ initialTemplateId: templateId });
		expect(host.querySelector("[data-action-templates-stage-title]")?.textContent).toBe(templateId || "空模板引用");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
	});

	it("stops an active preview when selecting a suite group with a missing template", () => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: {},
				actionGroupSettings: { "rest-phone": { durationMs: 5000, selectedAppliedActionId: "unknown.template" } },
			},
		});
		clickTemplateCard(host, "follow-look");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		click(host.querySelector('[data-action-templates-view="current-suite"]'));
		click(host.querySelector('[data-action-templates-suite-group="rest-phone"]'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(host.querySelector("[data-action-templates-stage-title]")?.textContent).toBe("unknown.template");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-replay]")?.disabled).toBe(true);
		expect(host.querySelector("[data-action-templates-hud-detail]")?.textContent).toContain("找不到动作模板");
		expect(phase(host)).toBe("idle");
		clickReplay(host);
		vi.advanceTimersByTime(5000);
		expect(phase(host)).toBe("idle");
	});

	it("can inspect another available template when the preview source group has a missing selection", () => {
		const previewData = createActionWorkflowPreviewData();
		const idle = previewData.projection.actionGroups.find((group) => group.slot === "idle")!;
		previewData.projection.actionGroups = [{
			...idle,
			summary: {
				...idle.summary,
				selectedAppliedActionId: "unknown.idle-template",
				selectedTemplateCompatibility: "fallback",
				selectedTemplateFailureReason: "Action template unknown.idle-template is not registered.",
			},
		}];
		const { host } = mountPage({ previewData });
		clickTemplateCard(host, "follow-look");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBe("follow-look");
		expect(previewData.projection.actionGroups[0]?.summary.selectedTemplateFailureReason).toContain("unknown.idle-template");
	});

	it("enters on the all-templates view by default with template cards only", () => {
		const { host } = mountPage();
		expect(host.querySelector<HTMLButtonElement>('[data-action-templates-view="all"]')?.getAttribute("aria-pressed")).toBe("true");
		expect(host.querySelector<HTMLButtonElement>('[data-action-templates-view="current-suite"]')?.getAttribute("aria-pressed")).toBe("false");
		expect(host.querySelector("[data-action-templates-suite-group]")).toBeNull();
		expect(host.querySelectorAll("[data-action-templates-template]").length).toBeGreaterThan(1);
	});

	it("disables unavailable initial templates without blocking later available selections", () => {
		const { host } = mountPage({ initialTemplateId: "slow-blink" });
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
		expect(host.querySelector<HTMLElement>("[data-action-templates-detail]")?.textContent).toContain("改选已注册模板");
		clickTemplateCard(host, "paw-tap");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(false);
	});

	it("discloses the template base slot and handoff contract", () => {
		const { host } = mountPage({ initialTemplateId: "paw-tap" });
		const detail = host.querySelector<HTMLElement>("[data-action-templates-detail]");

		expect(detail?.textContent).toContain("base-slot id");
		expect(detail?.textContent).toContain("rest-phone");
		expect(detail?.textContent).toContain("handoff");
		expect(detail?.textContent).toContain("中立姿态");
		expect(detail?.textContent).toContain("已通过 runtime motion contract");
	});

	it("keeps the idle baseline honest when its loop play is already the runtime baseline", () => {
		const { host } = mountPage();
		clickPlay(host);
		expect(phase(host)).toBe("action");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-stop]")?.disabled).toBe(false);
		expect(stage(host).classList.contains("pet--idle")).toBe(true);

		clickStop(host);
		expect(phase(host)).toBe("idle");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-replay]")?.disabled).toBe(false);
		clickReplay(host);
		expect(phase(host)).toBe("action");
		clickStop(host);
	});

	it("plays templates on their base slots through one persistent session", () => {
		const { host, previewData } = mountPage();
		const initialStage = stage(host);

		// Selecting a card starts one preview so the new template is immediately understandable.
		clickTemplateCard(host, "paw-tap");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).classList.contains("pet--rest-phone")).toBe(true);
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("once");

		// A once preview completes through the runtime hold and returns to idle.
		vi.advanceTimersByTime(5_000 + PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
		expect(stage(host).classList.contains("pet--idle")).toBe(true);

		// Switching templates keeps the same stage/session (no remount churn)
		// and plays the next template on its own base slot, including a slot
		// without a suite action group (synthetic rest-looking preview group).
		clickTemplateCard(host, "follow-look");
		expect(stage(host)).toBe(initialStage);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).classList.contains("pet--rest-looking")).toBe(true);
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("loop");
		expect(stage(host).getAttribute("data-pet-effect-presets")).toContain("micro-tilt");

		// Loop keeps running until the explicit stop button.
		vi.advanceTimersByTime(PET_PRESENCE_LEASE_TIMEOUT_MS * 3);
		expect(phase(host)).toBe("action");
		clickStop(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
		expect(stage(host).classList.contains("pet--idle")).toBe(true);

		// The host projection is never polluted by preview groups or slots.
		expect(previewData.projection.actionGroups.every((group) => !group.id.startsWith("action-template-preview:"))).toBe(true);
		expect(previewData.projection.actionGroups.some((group) => group.slot === "rest-looking")).toBe(false);
		expect(previewData.projection.availableActionGroupModes).not.toContain("rest-looking");
	});

	it("replays the template the stage shows, not a stale previous request", () => {
		const { host } = mountPage();
		clickTemplateCard(host, "peek-out");
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(stage(host).getAttribute("data-pet-effect-presets")).toContain("peek-hide-reveal");
		vi.advanceTimersByTime(5_000 + PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-replay]")?.disabled).toBe(false);

		// Switch to another template on the same slot, then replay: the page
		// auto-plays the current selection instead of retaining the stale request.
		clickTemplateCard(host, "notice-pop");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).getAttribute("data-pet-effect-presets")).toContain("alert-pop");
		expect(stage(host).getAttribute("data-pet-effect-presets")).not.toContain("peek-hide-reveal");
	});

	it("previews through sample assets when the slot has no suite group", () => {
		const { host, viewModel } = mountPage();
		const followLook = viewModel.allTemplates.find((template) => template.id === "follow-look")!;
		expect(followLook.previewAsset.isSampleAsset).toBe(true);
		const sampleSrc = followLook.previewAsset.src!;

		clickTemplateCard(host, "follow-look");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === sampleSrc)).toBe(true);
		// The suite view model keeps reporting that no group selected it.
		expect(followLook.currentSuiteUsage.isSelectedInCurrentSuite).toBe(false);
		expect(viewModel.currentSuiteGroups.every((group) => group.selectedTemplate.templateId !== "follow-look")).toBe(true);
	});

	it("shows current-suite action group context with explicit sample markers", () => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: { "feedback-shy": "/fixtures/feedback-shy.webp" },
				actionGroupSettings: {},
			},
			initialViewMode: "current-suite",
		});
		const rail = host.querySelector<HTMLElement>("[data-action-templates-rail]")!;
		const groupCards = rail.querySelectorAll("[data-action-templates-suite-group]");
		expect(groupCards.length).toBeGreaterThan(1);
		expect(rail.querySelectorAll("[data-action-templates-template]").length).toBe(groupCards.length);

		const restPhoneCard = rail.querySelector<HTMLButtonElement>('[data-action-templates-suite-group="rest-phone"]')!;
		expect(restPhoneCard.textContent).toContain("手机动作组");
		expect(restPhoneCard.textContent).toContain("爪爪轻点");
		expect(restPhoneCard.textContent).toContain("示例素材");

		const feedbackShyCard = rail.querySelector<HTMLButtonElement>('[data-action-templates-suite-group="feedback-shy"]')!;
		expect(feedbackShyCard.textContent).toContain("启用素材 1");
		expect(feedbackShyCard.querySelector(".pet-ui-tag")?.textContent).not.toBe("示例素材");

		// Group cards carry the suite context into the details panel.
		click(restPhoneCard);
		const detail = host.querySelector<HTMLElement>("[data-action-templates-detail]")!;
		expect(detail.textContent).toContain("当前动作组");
		expect(detail.textContent).toContain("手机动作组");
		expect(detail.textContent).toContain("示例素材");
		expect(host.querySelector<HTMLElement>("[data-action-templates-stage-title]")?.textContent).toBe("爪爪轻点");
		// The rail re-renders on selection, so re-query for the selected card.
		expect(host.querySelector<HTMLButtonElement>('[data-action-templates-suite-group="rest-phone"]')?.classList.contains("is-selected")).toBe(true);

		// The group's own template starts previewing after the context jump.
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).classList.contains("pet--rest-phone")).toBe(true);
	});

	it("keeps a suite-less template honest about the missing group context", () => {
		const { host } = mountPage();
		clickTemplateCard(host, "edge-peek");
		const detail = host.querySelector<HTMLElement>("[data-action-templates-detail]")!;
		expect(detail.textContent).toContain("未选择此模板");
		expect(detail.textContent).not.toContain("当前动作组");
	});

	it("categorizes image failures and gives a repair direction", () => {
		const { host } = mountPage({ initialTemplateId: "paw-tap" });
		clickPlay(host);
		const image = stage(host).querySelector("img");
		expect(image).not.toBeNull();
		image!.dispatchEvent(new Event("error", { bubbles: true }));

		expect(host.querySelector<HTMLElement>("[data-action-templates-hud-title]")?.textContent).toBe("素材加载失败");
		expect(host.querySelector<HTMLElement>("[data-action-templates-hud-detail]")?.textContent).toContain("重新导入素材");
	});
});
