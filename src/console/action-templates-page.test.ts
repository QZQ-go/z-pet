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
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from "../state/pet-system-suite-template";
import type { PetPreferences } from "../state/pet-preferences";
import type { ActionEditorPickerCatalog } from "./action-editor-gallery-catalog-adapter";
import { createActionTemplatesViewModel } from "./action-templates-view-model";
import { mountActionTemplatesPage } from "./action-templates-page";

let cleanup: (() => void) | undefined;
let root: HTMLElement | undefined;

/**
 * `rest-looking` is the only built-in base slot without a suite action group,
 * so a suite-owned template based on it is how "template without group context"
 * still happens at runtime.
 */
const SUITE_LESS_TEMPLATE_ID = "user/rest-looking-sample";
const SUITE_LESS_TEMPLATE = {
	schemaVersion: 1,
	id: SUITE_LESS_TEMPLATE_ID,
	display: { label: "张望样例", englishName: "Rest looking sample" },
	baseSlot: "rest-looking",
	motion: {
		effectPresets: ["peek-hide-reveal", "micro-tilt"],
		playbackType: "once",
		motionCycleMs: 1500,
		timingPolicy: "preset",
	},
} as const;

function createGalleryCatalog(): ActionEditorPickerCatalog {
	const galleryItems = [{
		id: "gallery-custom", assetId: "user:preview/custom", suiteId: "preview-suite",
		name: "图库自选图", originalImageName: "custom.webp", userImageName: "", src: "/gallery-custom.webp",
	}, {
		id: "gallery-legacy", suiteId: "preview-suite",
		name: "历史图片", originalImageName: "legacy.webp", userImageName: "", src: "/gallery-legacy.webp",
	}];
	const systemItems = [{
		id: "system-preview", assetId: "system:preview", title: "系统图片", description: "", src: "/gallery-system.webp",
	}];
	return { galleryItems, systemItems, allItems: [...galleryItems, ...systemItems] };
}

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
		getGalleryCatalog?: () => ActionEditorPickerCatalog;
		getGalleryPreferences?: () => Pick<PetPreferences, "gallerySystemItemNames">;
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
		getGalleryCatalog: options.getGalleryCatalog ?? createGalleryCatalog,
		getGalleryPreferences: options.getGalleryPreferences ?? (() => ({ gallerySystemItemNames: {} })),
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

function selectGalleryItem(host: HTMLElement, itemId = "gallery-custom"): void {
	click(host.querySelector("[data-action-templates-material-open]"));
	click(host.querySelector(`[data-action-editor-picker-item="${itemId}"]`));
}

function expectStageMaterial(host: HTMLElement, src: string): void {
	const images = Array.from(stage(host).querySelectorAll("img"));
	expect(images.length).toBeGreaterThan(0);
	expect(images.every((image) => image.getAttribute("src") === src)).toBe(true);
}

function createCurrentPetBrowserFixture() {
	const editorInput: PetActionEditorModelInput = {
		appearanceSources: {},
		actionGroupSettings: {},
		actionGroups: [
			{ id: "phone-first", name: "第一手机组", stateGroupId: "free-activity", visualSlot: "rest-phone", imageSrc: "/first-phone.webp", durationMs: 6000, selectedAppliedActionId: "expression-pop" },
			{ id: "work", name: "工作组", stateGroupId: "working", visualSlot: "working", imageSrc: "/working.webp", durationMs: 8000, selectedAppliedActionId: "happy-sway" },
			{ id: "feedback", name: "摸头回应", stateGroupId: "user-feedback", visualSlot: "feedback-head-pat", imageSrc: "/feedback.webp", durationMs: 3500, selectedAppliedActionId: "expression-pop" },
			{ id: "phone-second", name: "第二手机组", stateGroupId: "free-activity", visualSlot: "rest-phone", imageSrc: "/second-phone.webp", durationMs: 9000, selectedAppliedActionId: "expression-pop" },
			{ id: "empty", name: "缺素材组", stateGroupId: "free-activity", visualSlot: "rest-phone", durationMs: 5000, selectedAppliedActionId: "expression-pop" },
		],
		actionGroupMaterialPools: [{
			actionGroupId: "phone-first",
			coverAssetRef: { type: "user", assetId: "first" },
			materialRefs: [
				{ assetRef: { type: "user", assetId: "first" }, enabled: true, label: "手机正面" },
				{ assetRef: { type: "user", assetId: "disabled" }, enabled: false, label: "停用侧面" },
				{ assetRef: { type: "user", assetId: "duplicate" }, enabled: false, label: "同图另一素材" },
			],
			resolvedMaterialSources: { first: "/first-phone.webp", disabled: "/disabled-phone.webp", duplicate: "/disabled-phone.webp" },
		}],
	};
	const previewData = createActionWorkflowPreviewData();
	previewData.projection.actionGroups = createDesktopPetActionEditorModel(editorInput).actionGroups;
	return { editorInput, previewData };
}

function selectUsage(host: HTMLElement, actionGroupId: string): HTMLSelectElement {
	const select = host.querySelector<HTMLSelectElement>("[data-action-templates-usage]")!;
	expect(select).not.toBeNull();
	select.value = actionGroupId;
	select.dispatchEvent(new Event("change", { bubbles: true }));
	return host.querySelector<HTMLSelectElement>("[data-action-templates-usage]")!;
}

function selectStateFilter(host: HTMLElement, stateGroupId: string): void {
	const select = host.querySelector<HTMLSelectElement>("[data-action-templates-state-filter]")!;
	select.value = stateGroupId;
	select.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("action-templates-page", () => {
	it("labels the initial stage with the reconciled current-pet template", () => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: { "rest-phone": "/phone.webp" },
				actionGroupSettings: { "rest-phone": { durationMs: 6000, selectedAppliedActionId: "expression-pop" } },
			},
		});
		const title = host.querySelector("[data-action-templates-stage-title]")?.textContent;
		expect(title).toBe("弹起回落");
		expect(host.querySelector('[data-action-templates-current-template="expression-pop"]')?.getAttribute("aria-pressed")).toBe("true");
		expect(host.querySelector("[data-action-templates-preview-host] .pet-card")?.getAttribute("aria-label")).toBe(`${title}预览`);
		expect(Array.from(stage(host).querySelectorAll("img")).map((image) => image.alt)).toEqual([`${title}预览`, `${title}预览`]);
	});

	it("preserves the material list scroll position and selected focus after choosing a later material", () => {
		const materialIds = Array.from({ length: 12 }, (_, index) => `material-${index + 1}`);
		const { host } = mountPage({
			editorInput: {
				appearanceSources: {},
				actionGroupSettings: { "rest-phone": { durationMs: 6000, selectedAppliedActionId: "expression-pop" } },
				actionGroupMaterialPools: [{
					actionGroupId: "rest-phone", coverAssetRef: null,
					materialRefs: materialIds.map((assetId, index) => ({ assetRef: { type: "user" as const, assetId }, enabled: true, label: `手机素材 ${index + 1}` })),
					resolvedMaterialSources: Object.fromEntries(materialIds.map((id) => [id, `/${id}.webp`])),
				}],
			},
			initialActionGroupId: "rest-phone",
		});
		const materialList = host.querySelector<HTMLElement>(".console-action-templates__materials-list")!;
		expect(materialList.querySelectorAll("[data-action-templates-current-material]")).toHaveLength(12);
		materialList.scrollTop = 240;
		click(host.querySelector('[data-action-templates-current-material="rest-phone:material-10"]'));
		const updatedList = host.querySelector<HTMLElement>(".console-action-templates__materials-list")!;
		const selectedMaterial = host.querySelector<HTMLButtonElement>('[data-action-templates-current-material="rest-phone:material-10"]')!;
		expect(updatedList.scrollTop).toBe(240);
		expect(selectedMaterial.getAttribute("aria-pressed")).toBe("true");
		expect(document.activeElement).toBe(selectedMaterial);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expectStageMaterial(host, "/material-10.webp");
	});

	it("aggregates template rows and filters usage counts before restoring a visible selection", () => {
		const fixture = createCurrentPetBrowserFixture();
		const { host } = mountPage({ ...fixture, initialActionGroupId: "feedback", initialTemplateId: "happy-sway" });
		const cards = Array.from(host.querySelectorAll<HTMLButtonElement>("[data-action-templates-current-template]"));
		expect(cards.map((card) => card.dataset.actionTemplatesCurrentTemplate)).toEqual(["expression-pop", "happy-sway"]);
		expect(cards[0]?.textContent).toContain("3 处使用");
		expect(cards[0]?.getAttribute("aria-pressed")).toBe("true");
		const usage = host.querySelector<HTMLSelectElement>("[data-action-templates-usage]")!;
		expect(usage.value).toBe("feedback");
		expect(Array.from(usage.options).map((option) => option.value)).toEqual(["phone-first", "feedback", "phone-second"]);
		expect(host.querySelector("[data-action-templates-stage-title]")?.textContent).toContain("弹起回落");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("摸头回应");

		selectStateFilter(host, "free-activity");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(host.querySelectorAll("[data-action-templates-current-template]")).toHaveLength(1);
		expect(host.querySelector("[data-action-templates-current-template]")?.textContent).toContain("2 / 3 处使用");
		const filteredUsage = host.querySelector<HTMLSelectElement>("[data-action-templates-usage]")!;
		expect(filteredUsage.value).toBe("phone-first");
		expect(Array.from(filteredUsage.options).map((option) => option.value)).toEqual(["phone-first", "phone-second"]);
		expectStageMaterial(host, "/first-phone.webp");

		selectStateFilter(host, "user-feedback");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(host.querySelector("[data-action-templates-current-template]")?.textContent).toContain("1 / 3 处使用");
		expect(host.querySelector("[data-action-templates-usage]")).toBeNull();
		expect(host.querySelector("[data-action-templates-current-material]")).toBeNull();
		expectStageMaterial(host, "/feedback.webp");

		selectStateFilter(host, "expression");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(host.querySelector("[data-action-templates-current-template]")).toBeNull();
		expect(host.querySelector("[data-action-templates-usage]")).toBeNull();
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
		expect(phase(host)).toBe("idle");
	});

	it("switches one template across slots and repeated-slot usages without stale context", () => {
		const fixture = createCurrentPetBrowserFixture();
		const { host } = mountPage({ ...fixture, initialActionGroupId: "phone-first" });
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const originalStage = stage(host);
		expectStageMaterial(host, "/first-phone.webp");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("6s");

		const usage = selectUsage(host, "feedback");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(document.activeElement).toBe(usage);
		expect(stage(host)).toBe(originalStage);
		expect(stage(host).classList.contains("pet--feedback-head-pat")).toBe(true);
		expect(stage(host).dataset.petAppliedActionId).toBe("expression-pop");
		expectStageMaterial(host, "/feedback.webp");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("摸头回应");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("3.5s");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).not.toContain("第一手机组");

		selectUsage(host, "phone-second");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(stage(host).classList.contains("pet--rest-phone")).toBe(true);
		expectStageMaterial(host, "/second-phone.webp");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("第二手机组");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("9s");
		clickReplay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expectStageMaterial(host, "/second-phone.webp");
	});

	it("previews disabled materials by entry identity and restores normal state on Escape", () => {
		const fixture = createCurrentPetBrowserFixture();
		const sourceSnapshot = structuredClone(fixture);
		const { host, viewModel } = mountPage({ ...fixture, initialActionGroupId: "phone-first" });
		const viewSnapshot = structuredClone(viewModel);
		const materials = Array.from(host.querySelectorAll<HTMLButtonElement>("[data-action-templates-current-material]"));
		expect(materials).toHaveLength(3);
		expect(materials[0]?.getAttribute("aria-pressed")).toBe("true");
		expect(materials[1]?.textContent).toContain("已停用 · 仅预览");
		expect(materials[1]?.disabled).toBe(false);

		click(materials[1]);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expectStageMaterial(host, "/disabled-phone.webp");
		expect(host.querySelector('[data-action-templates-current-material="phone-first:material-2"]')?.getAttribute("aria-pressed")).toBe("true");
		expect(document.activeElement).toBe(host.querySelector('[data-action-templates-current-material="phone-first:material-2"]'));
		vi.advanceTimersByTime(1600);
		expect(phase(host)).toBe("hold");

		click(host.querySelector('[data-action-templates-current-material="phone-first:material-3"]'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(phase(host)).toBe("action");
		expectStageMaterial(host, "/disabled-phone.webp");
		expect(host.querySelector('[data-action-templates-current-material="phone-first:material-2"]')?.getAttribute("aria-pressed")).toBe("false");
		const selectedMaterial = host.querySelector<HTMLButtonElement>('[data-action-templates-current-material="phone-first:material-3"]')!;
		expect(selectedMaterial.getAttribute("aria-pressed")).toBe("true");
		expect(document.activeElement).toBe(selectedMaterial);
		selectedMaterial.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(phase(host)).toBe("idle");
		expect(stage(host).classList.contains("pet--idle")).toBe(true);
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === "/disabled-phone.webp")).toBe(false);
		clickReplay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expectStageMaterial(host, "/disabled-phone.webp");
		expect(fixture).toEqual(sourceSnapshot);
		expect(viewModel).toEqual(viewSnapshot);
	});

	it("previews a disabled-only usage absent from runtime without enabling its material", () => {
		const editorInput: PetActionEditorModelInput = {
			appearanceSources: {},
			actionGroupSettings: { "rest-phone": { durationMs: 6000, selectedAppliedActionId: "expression-pop" } },
			actionGroupMaterialPools: [{
				actionGroupId: "rest-phone", coverAssetRef: null,
				materialRefs: [{ assetRef: { type: "user", assetId: "disabled" }, enabled: false, label: "停用手机" }],
				resolvedMaterialSources: { disabled: "/disabled-only.webp" },
			}],
		};
		const previewData = createActionWorkflowPreviewData();
		previewData.projection.actionGroups = previewData.projection.actionGroups.filter((group) => group.id !== "rest-phone");
		const snapshot = structuredClone({ editorInput, previewData });
		const { host } = mountPage({ editorInput, previewData, initialActionGroupId: "rest-phone" });
		expect(host.querySelectorAll("[data-action-templates-current-template]")).toHaveLength(1);
		expect(host.querySelector("[data-action-templates-usage]")).toBeNull();
		expect(host.querySelector("[data-action-templates-current-material]")).toBeNull();
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("仅预览");
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).dataset.petAppliedActionId).toBe("expression-pop");
		expectStageMaterial(host, "/disabled-only.webp");
		clickStop(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(phase(host)).toBe("idle");
		expect({ editorInput, previewData }).toEqual(snapshot);
	});

	it("restores a deep-linked usage only when it belongs to the visible filter", () => {
		const fixture = createCurrentPetBrowserFixture();
		const { host } = mountPage({
			...fixture, initialActionGroupId: "feedback", initialTemplateId: "happy-sway", initialStateFilter: "free-activity",
		});
		expect(host.querySelector<HTMLSelectElement>("[data-action-templates-usage]")?.value).toBe("phone-first");
		expect(host.querySelector("[data-action-templates-stage-title]")?.textContent).toContain("弹起回落");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("第一手机组");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).not.toContain("摸头回应");
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expectStageMaterial(host, "/first-phone.webp");
	});

	it("keeps same-template library and current-pet materials independent through switching and teardown", () => {
		const fixture = createCurrentPetBrowserFixture();
		const catalog = createGalleryCatalog();
		const snapshot = structuredClone({ ...fixture, catalog });
		const { host } = mountPage({ ...fixture, getGalleryCatalog: () => catalog, initialTemplateId: "expression-pop", initialViewMode: "all" });
		selectGalleryItem(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expectStageMaterial(host, "/gallery-custom.webp");
		expect(host.querySelector("[data-action-templates-current-material]")).toBeNull();

		click(host.querySelector('[data-action-templates-view="current-suite"]'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expectStageMaterial(host, "/first-phone.webp");
		expect(host.querySelector<HTMLSelectElement>("[data-action-templates-usage]")?.value).toBe("phone-first");
		click(host.querySelector('[data-action-templates-current-material="phone-first:material-2"]'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expectStageMaterial(host, "/disabled-phone.webp");
		click(host.querySelector('[data-action-templates-view="all"]'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expectStageMaterial(host, "/gallery-custom.webp");
		expect(host.querySelector("[data-action-templates-usage]")).toBeNull();
		expect(host.querySelector("[data-action-templates-current-material]")).toBeNull();
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("临时素材「图库自选图」");
		clickReplay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expectStageMaterial(host, "/gallery-custom.webp");

		cleanup?.();
		cleanup = undefined;
		expect(host.querySelector(".pet-stage")).toBeNull();
		expect({ ...fixture, catalog }).toEqual(snapshot);
	});

	it("keeps an unknown blueprint template selected and disables playback", () => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: { "rest-phone": "/rest-phone.webp" },
				actionGroupSettings: { "rest-phone": { durationMs: 5000, selectedAppliedActionId: "unknown.template" } },
			},
			initialActionGroupId: "rest-phone",
			initialViewMode: "current-suite",
		});
		expect(host.querySelector("[data-action-templates-stage-title]")?.textContent).toBe("unknown.template");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("找不到动作模板");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
		expect(host.querySelector("[data-action-templates-hud-title]")?.textContent).toBe("无法播放");
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
	});

	it.each(["unknown.direct-template", ""])("preserves explicit unavailable page selection %j", (templateId) => {
		const { host } = mountPage({ initialTemplateId: templateId, initialViewMode: "all" });
		expect(host.querySelector("[data-action-templates-stage-title]")?.textContent).toBe(templateId || "空模板引用");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
	});

	it("stops an active preview when selecting a suite group with a missing template", () => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: { "rest-phone": "/rest-phone.webp" },
				actionGroupSettings: { "rest-phone": { durationMs: 5000, selectedAppliedActionId: "unknown.template" } },
			},
			initialViewMode: "all",
		});
		clickTemplateCard(host, "expression-angry-pop");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		click(host.querySelector('[data-action-templates-view="current-suite"]'));
		clickTemplateCard(host, "unknown.template");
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
		const { host } = mountPage({ previewData, initialViewMode: "all" });
		clickTemplateCard(host, "expression-angry-pop");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBe("expression-angry-pop");
		expect(previewData.projection.actionGroups[0]?.summary.selectedTemplateFailureReason).toContain("unknown.idle-template");
	});

	it("enters on the current-pet view by default with the library tab second", () => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: { "rest-phone": "/rest-phone.webp" },
				actionGroupSettings: {},
			},
		});
		const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>("[data-action-templates-view]"));
		expect(tabs.map((tab) => tab.dataset.actionTemplatesView)).toEqual(["current-suite", "all"]);
		expect(tabs[0]?.getAttribute("aria-pressed")).toBe("true");
		expect(tabs[1]?.getAttribute("aria-pressed")).toBe("false");
		expect(host.querySelector("[data-action-templates-current-template]")).not.toBeNull();
		// 当前桌宠按模板聚合，轨道内每一行都是一个模板。
		const railItems = Array.from(host.querySelectorAll<HTMLElement>("[data-action-templates-rail] .console-action-templates__item"));
		expect(railItems.length).toBeGreaterThan(0);
		expect(railItems.every((item) => item.matches("[data-action-templates-current-template]"))).toBe(true);
	});

	it("selects a gallery image for the page without changing the host projection or catalog", () => {
		const previewData = createActionWorkflowPreviewData();
		const catalog = createGalleryCatalog();
		const hostSnapshot = structuredClone(previewData);
		const catalogSnapshot = structuredClone(catalog);
		const { host, viewModel } = mountPage({ previewData, getGalleryCatalog: () => catalog, initialViewMode: "all" });
		expect(host.querySelector('[data-action-templates-view="all"]')?.textContent).toBe("模板库");
		expect(host.querySelector('[data-action-templates-view="current-suite"]')?.textContent).toBe("当前桌宠动作");
		clickTemplateCard(host, "expression-angry-pop");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		selectGalleryItem(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(host.querySelector("[data-action-templates-gallery-modal]")).toBeNull();
		expectStageMaterial(host, catalog.galleryItems[0]!.src);
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("临时素材「图库自选图」");
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBe("expression-angry-pop");
		click(host.querySelector("[data-action-templates-material-reset]"));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		const defaultSrc = viewModel.templateLibraryItems.find((entry) => entry.id === "expression-angry-pop")!.templateLibraryPreviewAsset.src;
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === defaultSrc)).toBe(true);
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("默认桌宠素材");
		expect(previewData).toEqual(hostSnapshot);
		expect(catalog).toEqual(catalogSnapshot);
	});

	it("keeps one gallery image across slots, filtering, natural fallback, stop and replay", () => {
		const { host } = mountPage({ initialTemplateId: "expression-angry-pop", initialViewMode: "all" });
		selectGalleryItem(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expectStageMaterial(host, "/gallery-custom.webp");
		vi.advanceTimersByTime(5_000 + PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
		expectStageMaterial(host, "/gallery-custom.webp");

		const filter = host.querySelector<HTMLSelectElement>("[data-action-templates-state-filter]")!;
		filter.value = "user-feedback";
		filter.dispatchEvent(new Event("change", { bubbles: true }));
		clickTemplateCard(host, "happy-sway");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(stage(host).classList.contains("pet--feedback-head-pat")).toBe(true);
		expectStageMaterial(host, "/gallery-custom.webp");
		clickStop(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
		expectStageMaterial(host, "/gallery-custom.webp");
		clickReplay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBe("happy-sway");
		expectStageMaterial(host, "/gallery-custom.webp");
	});

	it("keeps the gallery choice out of current-pet playback and restores it when returning", () => {
		const previewData = createActionWorkflowPreviewData();
		const target = previewData.projection.actionGroups.find((group) => group.id === "rest-phone")!;
		const material = { ...target.materialPool.enabledMaterials[0]!, src: "/current-pet-phone.webp" };
		previewData.projection.actionGroups = previewData.projection.actionGroups.map((group) => group.id === target.id ? {
			...group,
			materialPool: { ...group.materialPool, usesLegacySingleMaterial: true, materials: [material], enabledMaterials: [material], coverMaterial: material },
			resolvedVisual: { src: material.src, hitTestSrc: material.src, assetKey: material.id },
		} : group);
		const snapshot = structuredClone(previewData);
		const { host, viewModel } = mountPage({
			previewData,
			editorInput: {
				appearanceSources: { "rest-phone": material.src },
				actionGroupSettings: {},
			},
			initialTemplateId: "expression-angry-pop",
			initialViewMode: "all",
		});
		selectGalleryItem(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expectStageMaterial(host, "/gallery-custom.webp");
		click(host.querySelector('[data-action-templates-view="current-suite"]'));
		clickTemplateCard(host, viewModel.currentSuiteGroups.find((group) => group.actionGroupId === "rest-phone")!.selectedTemplate.templateId!);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(host.querySelector<HTMLElement>("[data-action-templates-material-controls]")?.hidden).toBe(true);
		expectStageMaterial(host, material.src);
		click(host.querySelector('[data-action-templates-view="all"]'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(host.querySelector<HTMLElement>("[data-action-templates-material-controls]")?.hidden).toBe(false);
		expectStageMaterial(host, "/gallery-custom.webp");
		expect(previewData).toEqual(snapshot);
	});

	it("allows a valid legacy gallery image without a saved asset reference", () => {
		const { host } = mountPage({ initialTemplateId: "expression-angry-pop", initialViewMode: "all" });
		selectGalleryItem(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		click(host.querySelector("[data-action-templates-material-open]"));
		const legacy = host.querySelector<HTMLButtonElement>('[data-action-editor-picker-item="gallery-legacy"]');
		expect(legacy?.disabled).toBe(false);
		click(legacy);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(host.querySelector("[data-action-templates-gallery-modal]")).toBeNull();
		expectStageMaterial(host, "/gallery-legacy.webp");
		clickReplay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expectStageMaterial(host, "/gallery-legacy.webp");
	});

	it("searches the gallery and closes without restarting the running preview", () => {
		const { host } = mountPage({ initialTemplateId: "expression-singing-pop", initialViewMode: "all" });
		selectGalleryItem(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const originalStage = stage(host);
		const opener = host.querySelector<HTMLButtonElement>("[data-action-templates-material-open]")!;
		opener.focus();
		click(opener);
		const search = host.querySelector<HTMLInputElement>("[data-action-editor-picker-search]")!;
		search.value = "历史";
		search.dispatchEvent(new Event("input", { bubbles: true }));
		expect(host.querySelector('[data-action-editor-picker-item="gallery-legacy"]')).not.toBeNull();
		expect(host.querySelector('[data-action-editor-picker-item="gallery-custom"]')).toBeNull();
		click(host.querySelector("[data-action-templates-gallery-close]"));
		expect(host.querySelector("[data-action-templates-gallery-modal]")).toBeNull();
		expect(stage(host)).toBe(originalStage);
		expect(phase(host)).toBe("action");
		expectStageMaterial(host, "/gallery-custom.webp");

		click(opener);
		const dialogSearch = host.querySelector<HTMLInputElement>("[data-action-editor-picker-search]")!;
		dialogSearch.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(host.querySelector("[data-action-templates-gallery-modal]")).toBeNull();
		expect(document.activeElement).toBe(opener);
		expect(phase(host)).toBe("action");
		expectStageMaterial(host, "/gallery-custom.webp");
	});

	it("retains the selected gallery identity when two entries share one image URL", () => {
		const catalog = createGalleryCatalog();
		catalog.galleryItems.push({
			...catalog.galleryItems[0]!, id: "gallery-duplicate", assetId: "user:preview/duplicate", userImageName: "同源备选图",
		});
		catalog.allItems = [...catalog.galleryItems, ...catalog.systemItems];
		const { host } = mountPage({ initialTemplateId: "expression-singing-pop", getGalleryCatalog: () => catalog, initialViewMode: "all" });
		selectGalleryItem(host, "gallery-duplicate");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		click(host.querySelector("[data-action-templates-material-open]"));
		expect(host.querySelector('[data-action-editor-picker-item="gallery-duplicate"]')?.getAttribute("data-action-editor-picker-item-current")).toBe("true");
		expect(host.querySelector('[data-action-editor-picker-item="gallery-duplicate"]')?.getAttribute("data-action-editor-picker-item-applied")).toBe("true");
		expect(host.querySelector('[data-action-editor-picker-item="gallery-custom"]')?.getAttribute("data-action-editor-picker-item-current")).toBe("false");
		expect(host.querySelector('[data-action-editor-picker-item="gallery-custom"]')?.getAttribute("data-action-editor-picker-item-applied")).toBe("false");
	});

	it("rejects a gallery item that disappeared while the picker was open and keeps the old image", () => {
		let catalog = createGalleryCatalog();
		const { host } = mountPage({ initialTemplateId: "expression-singing-pop", getGalleryCatalog: () => catalog, initialViewMode: "all" });
		selectGalleryItem(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		click(host.querySelector("[data-action-templates-material-open]"));
		catalog = { galleryItems: [], systemItems: [], allItems: [] };
		click(host.querySelector('[data-action-editor-picker-item="gallery-legacy"]'));
		expect(host.querySelector("[data-action-templates-gallery-modal]")).not.toBeNull();
		const error = host.querySelector<HTMLElement>("[data-action-templates-gallery-error]");
		expect(error?.hidden).toBe(false);
		expect(error?.textContent).toContain("不可用");
		expect(phase(host)).toBe("action");
		expectStageMaterial(host, "/gallery-custom.webp");
		click(host.querySelector("[data-action-templates-gallery-close]"));
		expect(host.querySelector("[data-action-templates-gallery-modal]")).toBeNull();
	});

	it("drops the temporary gallery choice and dialog when the page is destroyed", () => {
		const { host } = mountPage({ initialTemplateId: "expression-angry-pop", initialViewMode: "all" });
		selectGalleryItem(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		click(host.querySelector("[data-action-templates-material-open]"));
		cleanup?.();
		cleanup = undefined;
		expect(host.querySelector("[data-action-templates-gallery-modal]")).toBeNull();
		expect(host.querySelector(".pet-stage")).toBeNull();
		host.remove();
		const remounted = mountPage({ initialTemplateId: "expression-angry-pop", initialViewMode: "all" });
		expect(remounted.host.querySelector("[data-action-templates-detail]")?.textContent).toContain("默认桌宠素材");
		expect(remounted.host.querySelector<HTMLButtonElement>("[data-action-templates-material-reset]")?.disabled).toBe(true);
		clickPlay(remounted.host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(Array.from(stage(remounted.host).querySelectorAll("img")).some((image) => image.getAttribute("src") === "/gallery-custom.webp")).toBe(false);
	});

	it("uses the shared select menu for the state-group filter", () => {
		const { host } = mountPage();
		const nativeSelect = host.querySelector<HTMLSelectElement>("[data-action-templates-state-filter]");
		const menu = host.querySelector<HTMLElement>("[data-action-templates-state-filter-menu]");
		const trigger = menu?.querySelector<HTMLButtonElement>(".pet-ui-select-menu__trigger");

		expect(nativeSelect?.classList.contains("pet-ui-native-select-proxy")).toBe(true);
		expect(menu?.classList.contains("pet-ui-select-menu")).toBe(true);
		expect(menu?.classList.contains("pet-ui-select-menu--compact")).toBe(true);
		expect(trigger?.textContent?.trim()).toBe("全部状态组");

		trigger?.click();
		expect(menu?.querySelector<HTMLElement>(".pet-ui-select-menu__list")?.hidden).toBe(false);
		menu?.querySelector<HTMLButtonElement>('[data-select-menu-value="working"]')?.click();
		expect(nativeSelect?.value).toBe("working");
		expect(trigger?.textContent?.trim()).toBe("工作");
	});

	it("disables unavailable initial templates without blocking later available selections", () => {
		const { host } = mountPage({ initialTemplateId: "slow-blink", initialViewMode: "all" });
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
		expect(host.querySelector<HTMLElement>("[data-action-templates-detail]")?.textContent).toContain("改选已注册模板");
		clickTemplateCard(host, "expression-angry-pop");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(false);
	});

	it("keeps technical facts off the browsing surface", () => {
		const { host } = mountPage({ initialTemplateId: "expression-angry-pop", initialViewMode: "all" });
		const detail = host.querySelector<HTMLElement>("[data-action-templates-detail]");

		// 技术事实由蓝图 Inspector 的 disclosure 承接，浏览页只保留播放语义。
		expect(host.querySelector("[data-action-templates-viewer-tags]")?.textContent).toContain("单次播放");
		expect(detail?.textContent).not.toContain("base-slot id");
		expect(detail?.textContent).not.toContain("motion token");
		expect(detail?.textContent).not.toContain("handoff");
	});

	it("previews idle templates in the library without changing the current-pet idle contract", () => {
		const { host } = mountPage({
			editorInput: { appearanceSources: { idle: "/current-idle.webp" }, actionGroupSettings: {} },
			initialViewMode: "all",
		});
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(false);
		expect(host.querySelector("[data-action-templates-hud-detail]")?.textContent).toBe("选择模板后自动播放");
		expect(host.querySelector("[data-action-templates-viewer-tags]")?.textContent).toContain("循环播放");
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).classList.contains("pet--rest-phone")).toBe(true);
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBe("soft-breath");
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("loop");
		clickStop(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
		expect(stage(host).classList.contains("pet--idle")).toBe(true);
		// A current-pet idle group still cannot execute an applied action.
		click(host.querySelector('[data-action-templates-view="current-suite"]'));
		const idleGroup = host.querySelector<HTMLButtonElement>('[data-action-templates-current-template="soft-breath"]');
		click(idleGroup);
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("当前动作组");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
	});

	it("plays templates on their base slots through one persistent session", () => {
		const { host, previewData } = mountPage({ initialViewMode: "all" });
		const initialStage = stage(host);

		// Selecting a card starts one preview so the new template is immediately understandable.
		clickTemplateCard(host, "expression-angry-pop");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).classList.contains("pet--expression-angry")).toBe(true);
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("once");

		// A once preview completes through the runtime hold and returns to idle.
		vi.advanceTimersByTime(5_000 + PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
		expect(stage(host).classList.contains("pet--idle")).toBe(true);

		// Switching templates keeps the same stage/session (no remount churn)
		// and plays the next template on its own base slot, including a slot
		// without a suite action group (synthetic preview group).
		clickTemplateCard(host, "happy-sway");
		expect(stage(host)).toBe(initialStage);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).classList.contains("pet--feedback-head-pat")).toBe(true);
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("loop");
		expect(stage(host).getAttribute("data-pet-effect-presets")).toContain("peek-hide-reveal");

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
		const { host } = mountPage({ initialViewMode: "all" });
		clickTemplateCard(host, "happy-sway");
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(stage(host).getAttribute("data-pet-effect-presets")).toContain("peek-hide-reveal");
		vi.advanceTimersByTime(5_000 + PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("loop");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-replay]")?.disabled).toBe(false);
		clickStop(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);

		// Switch to another template on the same slot, then replay: the page
		// auto-plays the current selection instead of retaining the stale request.
		clickTemplateCard(host, "expression-pop");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(stage(host).getAttribute("data-pet-effect-presets")).toContain("alert-pop");
		expect(stage(host).getAttribute("data-pet-effect-presets")).not.toContain("peek-hide-reveal");
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("once");
		expect(host.querySelector("[data-action-templates-stage-title]")?.textContent).toContain("弹起回落");
		expect(host.querySelector("[data-action-templates-viewer-tags]")?.textContent).toContain("单次播放");
		expect(host.querySelector("[data-action-templates-playback-difference]")).toBeNull();
		vi.advanceTimersByTime(1500);
		expect(phase(host)).toBe("hold");
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBeNull();
	});

	it("uses the selected template base slot and default material in the template library", () => {
		const previewData = createActionWorkflowPreviewData();
		const target = previewData.projection.actionGroups.find((group) => group.id === "rest-phone")!;
		const material = { ...target.materialPool.enabledMaterials[0]!, src: "/target-phone.webp" };
		previewData.projection.actionGroups = previewData.projection.actionGroups.map((group) => group.id === target.id ? {
			...group,
			editable: { ...group.editable, durationMs: 8000 },
			materialPool: { ...group.materialPool, usesLegacySingleMaterial: true, materials: [material], enabledMaterials: [material], coverMaterial: material },
			resolvedVisual: { src: material.src, hitTestSrc: material.src, assetKey: material.id },
		} : group);
		const { host, viewModel } = mountPage({
			previewData,
			editorInput: {
				appearanceSources: { "rest-phone": material.src },
				actionGroupSettings: { "rest-phone": { durationMs: 8000, selectedAppliedActionId: "expression-singing-pop" } },
			},
			initialActionGroupId: "rest-phone",
			initialViewMode: "current-suite",
		});
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(stage(host).classList.contains("pet--rest-phone")).toBe(true);
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBe("expression-singing-pop");
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("once");
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === material.src)).toBe(true);
		const detail = host.querySelector("[data-action-templates-detail]")!;
		expect(detail.textContent).toContain("当前动作组 · 手机动作组");
		expect(detail.textContent).toContain("8s");
		expect(detail.querySelector("[data-action-templates-playback-difference]")).toBeNull();
		vi.advanceTimersByTime(5000);
		expect(phase(host)).toBe("hold");
		expect(stage(host).classList.contains("pet--rest-phone")).toBe(true);

		click(host.querySelector('[data-action-templates-view="all"]'));
		clickTemplateCard(host, "expression-singing-pop");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(stage(host).classList.contains("pet--expression-singing")).toBe(true);
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBe("expression-singing-pop");
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("once");
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(false);
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("默认桌宠素材");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).not.toContain("当前动作组 · 手机动作组");
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === viewModel.templateLibraryItems.find((template) => template.id === "expression-singing-pop")?.templateLibraryPreviewAsset.src)).toBe(true);
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === "/target-phone.webp")).toBe(false);

		click(host.querySelector('[data-action-templates-view="current-suite"]'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(stage(host).classList.contains("pet--rest-phone")).toBe(true);
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === material.src)).toBe(true);
	});

	it("keeps a once template authored on another slot once in a head-pat group", () => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: { "feedback-head-pat": "/head-pat.webp" },
				actionGroupSettings: { "feedback-head-pat": { durationMs: 5000, selectedAppliedActionId: "expression-angry-pop" } },
			},
			initialActionGroupId: "feedback-head-pat",
			initialTemplateId: "expression-angry-pop",
			initialViewMode: "current-suite",
		});
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(stage(host).classList.contains("pet--feedback-head-pat")).toBe(true);
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBe("expression-angry-pop");
		expect(stage(host).getAttribute("data-pet-playback-mode")).toBe("once");
		expect(host.querySelector("[data-action-templates-viewer-tags]")?.textContent).toContain("单次播放");
		expect(host.querySelector("[data-action-templates-playback-difference]")).toBeNull();
		vi.advanceTimersByTime(1500);
		expect(phase(host)).toBe("hold");
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBeNull();
	});

	it.each([
		{ templateId: "expression-singing-pop", label: "探头显现", playback: "once", effectPresets: "scale-pulse micro-tilt" },
		{ templateId: "happy-sway", label: "快乐摇摆", playback: "loop", effectPresets: "peek-hide-reveal micro-tilt" },
	].flatMap((template) => ["feedback-head-pat", "expression-crying", "rest-phone"].map((targetSlot) => ({
		...template, targetSlot,
	}))))("keeps $templateId playback consistent between the library and $targetSlot", ({ templateId, label, playback, effectPresets, targetSlot }) => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: { [targetSlot]: "/target-material.webp" },
				actionGroupSettings: { [targetSlot]: { durationMs: 8000, selectedAppliedActionId: templateId } },
			},
			initialActionGroupId: targetSlot,
			initialViewMode: "current-suite",
		});
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(stage(host).classList.contains(`pet--${targetSlot}`)).toBe(true);
		expect(stage(host).dataset.petAppliedActionId).toBe(templateId);
		expect(stage(host).dataset.petPlaybackMode).toBe(playback);
		expect(stage(host).dataset.petEffectPresets).toBe(effectPresets);
		expect(host.querySelector("[data-action-templates-stage-title]")?.textContent).toBe(label);
		expect(host.querySelector("[data-action-templates-viewer-tags]")?.textContent).toContain(playback === "loop" ? "循环播放" : "单次播放");
		vi.advanceTimersByTime(1800);
		expect(phase(host)).toBe(playback === "loop" ? "action" : "hold");
		clickStop(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		click(host.querySelector('[data-action-templates-view="all"]'));
		clickTemplateCard(host, templateId);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(stage(host).classList.contains(templateId === "expression-singing-pop" ? "pet--expression-singing" : "pet--feedback-head-pat")).toBe(true);
		expect(stage(host).dataset.petAppliedActionId).toBe(templateId);
		expect(stage(host).dataset.petPlaybackMode).toBe(playback);
		expect(stage(host).dataset.petEffectPresets).toBe(effectPresets);
		vi.advanceTimersByTime(1800);
		expect(phase(host)).toBe(playback === "loop" ? "action" : "hold");
	});

	it.each(["empty", "unresolved", "empty-stale", "disabled-stale", "unresolved-stale"])("excludes a target group with %s materials without falling back to bundled art", (materialState) => {
		const previewData = createActionWorkflowPreviewData();
		const hasStaleImage = materialState.endsWith("-stale");
		const hasPool = materialState !== "empty";
		const hasPoolMaterial = materialState !== "empty-stale";
		const { host } = mountPage({
			previewData,
				editorInput: {
				appearanceSources: {}, actionGroupSettings: {},
				createdActionGroups: [{
					id: "empty-phone-target", name: "空素材目标组", stateGroupId: "free-activity", visualSlot: "rest-phone",
					durationMs: 8000, selectedAppliedActionId: "expression-singing-pop",
					...(hasStaleImage ? { imageSrc: "/stale-legacy.webp" } : {}),
				}],
				...(hasPool ? {
					actionGroupMaterialPools: [{
						actionGroupId: "empty-phone-target",
						coverAssetRef: hasPoolMaterial ? { type: "user" as const, assetId: "unresolved-target-material" } : null,
						materialRefs: hasPoolMaterial ? [{
							assetRef: { type: "user" as const, assetId: "unresolved-target-material" },
							enabled: materialState !== "disabled-stale",
						}] : [],
					}],
				} : {}),
				},
				initialActionGroupId: "empty-phone-target",
				initialViewMode: "current-suite",
			});
		expect(previewData.projection.actionGroups.some((group) => group.id === "empty-phone-target")).toBe(false);
		expect(host.querySelector("[data-action-templates-current-template]")).toBeNull();
		expect(host.querySelector("[data-action-templates-usage]")).toBeNull();
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-play]")?.disabled).toBe(true);
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-replay]")?.disabled).toBe(true);
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("idle");
		expect(stage(host).getAttribute("data-pet-applied-action-id")).toBeNull();
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === "/stale-legacy.webp")).toBe(false);
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).not.toContain("预览使用示例素材");
	});

	it("keeps the first editor group as both detail and runtime context for repeated slots", () => {
		const editorInput: PetActionEditorModelInput = {
			appearanceSources: {}, actionGroupSettings: {},
			actionGroups: [
				{ id: "idle", stateGroupId: "idle", visualSlot: "idle", durationMs: 5000, selectedAppliedActionId: null },
				{ id: "phone-first", name: "第一手机组", stateGroupId: "free-activity", visualSlot: "rest-phone", imageSrc: "/first-phone.webp", durationMs: 6000, selectedAppliedActionId: "expression-angry-pop" },
				{ id: "phone-second", name: "第二手机组", stateGroupId: "free-activity", visualSlot: "rest-phone", imageSrc: "/second-phone.webp", durationMs: 9000, selectedAppliedActionId: "expression-angry-pop" },
			],
		};
		const previewData = createActionWorkflowPreviewData();
		previewData.projection.actionGroups = [...createDesktopPetActionEditorModel(editorInput).actionGroups].reverse();
		const { host } = mountPage({ editorInput, previewData, initialActionGroupId: "phone-first", initialTemplateId: "expression-angry-pop", initialViewMode: "current-suite" });
		clickPlay(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === "/first-phone.webp")).toBe(true);
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("当前动作组 · 第一手机组");
		expect(host.querySelector("[data-action-templates-detail]")?.textContent).toContain("6s");
	});

	it("displays actual preset cadence without presenting the legacy budget as a shared cycle", () => {
		const { host } = mountPage({ initialTemplateId: "happy-sway", initialViewMode: "all" });
		const detail = host.querySelector("[data-action-templates-detail]")!;
		expect(detail.textContent).toContain("预置节奏");
		expect(detail.textContent).not.toContain("1.8s");
		expect(detail.querySelector("[data-action-templates-preset-timing]")).toBeNull();
	});

	it("shows the once completion budget separately from preset timing", () => {
		const { host } = mountPage({ initialTemplateId: "expression-singing-pop", initialViewMode: "all" });
		const detail = host.querySelector("[data-action-templates-detail]")!;
		expect(detail.textContent).toContain("预置节奏");
		expect(detail.querySelector("[data-action-templates-motion-duration]")?.textContent).toContain("动作完成约 1.2s");
		expect(detail.querySelector("[data-action-templates-preset-timing]")).toBeNull();
	});

	it("displays working completion from runtime layer duration instead of the nominal budget", () => {
		const { host } = mountPage({ initialTemplateId: "expression-angry-pop", initialViewMode: "all" });
		expect(host.querySelector("[data-action-templates-motion-duration]")?.textContent).toContain("1.2s");
		expect(host.querySelector("[data-action-templates-motion-duration]")?.textContent).not.toContain("1.7s");
	});

	it("previews through sample assets when the slot has no suite group", () => {
		// The preview runtime reads suite-owned templates from the projection, so
		// the sample template has to exist in both the page view model and the
		// previewed suite.
		const previewData = createActionWorkflowPreviewData({
			...DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite(),
			actionTemplates: [SUITE_LESS_TEMPLATE],
		});
		const { host, viewModel } = mountPage({
			editorInput: {
				appearanceSources: {},
				actionGroupSettings: {},
				actionTemplates: [SUITE_LESS_TEMPLATE],
			},
			previewData,
			initialViewMode: "all",
		});
		const suiteLessTemplate = viewModel.allTemplates.find((template) => template.id === SUITE_LESS_TEMPLATE_ID)!;
		expect(suiteLessTemplate.previewAsset.isSampleAsset).toBe(true);
		const sampleSrc = suiteLessTemplate.previewAsset.src!;

		clickTemplateCard(host, SUITE_LESS_TEMPLATE_ID);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(phase(host)).toBe("action");
		expect(Array.from(stage(host).querySelectorAll("img")).some((image) => image.getAttribute("src") === sampleSrc)).toBe(true);
		// The suite view model keeps reporting that no group selected it.
		expect(suiteLessTemplate.currentSuiteUsage.isSelectedInCurrentSuite).toBe(false);
		expect(viewModel.currentSuiteGroups.every((group) => group.selectedTemplate.templateId !== SUITE_LESS_TEMPLATE_ID)).toBe(true);
	});

	it("hides current-suite action groups without materials while keeping them in the template library", () => {
		const { host, viewModel } = mountPage({
			editorInput: {
				appearanceSources: { "feedback-shy": "/fixtures/feedback-shy.webp" },
				actionGroupSettings: {},
			},
			initialViewMode: "current-suite",
		});
		const rail = host.querySelector<HTMLElement>("[data-action-templates-rail]")!;
		const groupCards = rail.querySelectorAll("[data-action-templates-current-template]");
		expect(groupCards.length).toBe(1);
		expect(rail.querySelectorAll("[data-action-templates-template]").length).toBe(groupCards.length);

		expect(viewModel.currentSuiteTemplates.flatMap((entry) => entry.usages).some((usage) => usage.actionGroupId === "rest-phone")).toBe(false);
		const restPhoneGroup = viewModel.currentSuiteGroups.find((group) => group.actionGroupId === "rest-phone")!;
		expect(restPhoneGroup.asset.status).toBe("missing");
		expect(viewModel.templateLibraryItems.some((template) => template.id === restPhoneGroup.selectedTemplate.templateId)).toBe(true);

		const feedbackShyCard = rail.querySelector<HTMLButtonElement>("[data-action-templates-current-template]")!;
		expect(feedbackShyCard.textContent).toContain("1 处使用");
		expect(feedbackShyCard.querySelector(".pet-ui-tag")?.textContent).not.toBe("示例素材");
	});

	it("keeps a suite-less template honest about the missing group context", () => {
		const { host } = mountPage({
			editorInput: {
				appearanceSources: {},
				actionGroupSettings: {},
				actionTemplates: [SUITE_LESS_TEMPLATE],
			},
			initialViewMode: "all",
		});
		clickTemplateCard(host, SUITE_LESS_TEMPLATE_ID);
		const detail = host.querySelector<HTMLElement>("[data-action-templates-detail]")!;
		expect(detail.textContent).toContain("默认桌宠素材");
		expect(detail.textContent).not.toContain("当前动作组");
	});

	it("categorizes image failures and gives a repair direction", () => {
		const { host, viewModel } = mountPage({ initialTemplateId: "expression-angry-pop", initialViewMode: "all" });
		selectGalleryItem(host);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expectStageMaterial(host, "/gallery-custom.webp");
		const image = stage(host).querySelector("img");
		expect(image).not.toBeNull();
		image!.dispatchEvent(new Event("error", { bubbles: true }));

		expect(host.querySelector<HTMLElement>("[data-action-templates-hud-title]")?.textContent).toBe("素材加载失败");
		expect(host.querySelector<HTMLElement>("[data-action-templates-hud-detail]")?.textContent).toContain("恢复默认");
		click(host.querySelector("[data-action-templates-material-reset]"));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(["action", "hold"]).toContain(phase(host));
		const defaultSrc = viewModel.templateLibraryItems.find((entry) => entry.id === "expression-angry-pop")!.templateLibraryPreviewAsset.src;
		expect(Array.from(stage(host).querySelectorAll("img")).some((stageImage) => stageImage.getAttribute("src") === defaultSrc)).toBe(true);
		expect(host.querySelector<HTMLButtonElement>("[data-action-templates-material-reset]")?.disabled).toBe(true);
	});
});
