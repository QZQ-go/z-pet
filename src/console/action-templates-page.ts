import { createDefaultPetAppearanceConfig, type PetAppearanceConfig, type PetVisualSlot } from "../asset-store/pet-appearance";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import type { PetRuntimeProjection } from "../pet-app/runtime-projection";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { PetPreferences } from "../state/pet-preferences";
import type { ActionEditorPickerCatalog } from "./action-editor-gallery-catalog-adapter";
import { openActionTemplateGalleryPicker } from "./action-template-gallery-picker";
import { resolveGalleryItemLabel } from "./panels";
import {
	createActionPreviewSession,
	type ActionPreviewSessionState,
} from "../runtime/action-preview-session";
import type { PetActionEditorActionGroup, PetActionEditorStateGroupId } from "../suite/pet-action-editor-model";
import { compilePetRuntimeActionGroups } from "../pet-app/runtime-action-adapter";
import type { PetRuntimeActionGroup } from "../runtime/pet-runtime-contract";
import { escapeHtml } from "./rendering";
import {
	createActionTemplatesViewModel,
	filterCurrentSuiteTemplates,
	type ActionTemplateCurrentSuiteTemplateView,
	createMissingActionTemplateView,
	type ActionTemplatePreviewMaterialOverride,
	type ActionTemplateCurrentSuiteGroupView,
	type ActionTemplateView,
	type ActionTemplatesViewModel,
} from "./action-templates-view-model";
import {
	createPetActionDurationPresentation,
	formatPetActionDurationText,
	getPetActionPlaybackSemantics,
} from "./action-effect-presentation";
import {
	createSelectMenuController,
	renderSelectMenu,
	syncSelectMenuFromSelect,
} from "./select-menu";

export type ActionTemplatesViewMode = "all" | "current-suite";
export type ActionTemplatesStateFilter = PetActionEditorStateGroupId | "all";

export interface ActionTemplatesPagePreviewData {
	appearance: PetAppearanceConfig;
	projection: PetRuntimeProjection;
	performanceProfile?: PetPerformanceProfile;
}

export interface ActionTemplatesPageRenderOptions {
	viewModel: ActionTemplatesViewModel;
	previewData: ActionTemplatesPagePreviewData;
	initialTemplateId?: string | null;
	initialActionGroupId?: string | null;
	initialViewMode?: ActionTemplatesViewMode;
	initialStateFilter?: ActionTemplatesStateFilter;
}

export interface ActionTemplatesPageMountOptions extends ActionTemplatesPageRenderOptions {
	onReturnToBlueprint?: () => void;
	getGalleryCatalog?: () => ActionEditorPickerCatalog;
	getGalleryPreferences?: () => Pick<PetPreferences, "gallerySystemItemNames">;
}

interface ActionTemplatesPageState {
	viewMode: ActionTemplatesViewMode;
	stateFilter: ActionTemplatesStateFilter;
	selectedTemplateId: string;
	selectedActionGroupId: string | null;
	selectedMaterialId: string | null;
	/** One page-only image shared by all template-library previews. */
	libraryMaterialOverride: ActionTemplatePreviewMaterialOverride | null;
	preview: ActionPreviewSessionState<ActionTemplatePreviewRequest>;
}

interface ActionTemplatePreviewRequest {
	id: string;
	actionGroupId: string;
	playbackMode: "once" | "loop";
	templateId: string;
	source: "template-library" | "current-pet";
	materialId: string | null;
}

const STATE_GROUP_LABELS: Record<ActionTemplatesStateFilter, string> = {
	all: "全部状态组",
	idle: "静息",
	"free-activity": "自由活动",
	"user-feedback": "用户反馈",
	expression: "表情",
	working: "工作",
};

const STATE_GROUP_OPTIONS = (Object.keys(STATE_GROUP_LABELS) as ActionTemplatesStateFilter[]).map((value) => ({
	value,
	label: STATE_GROUP_LABELS[value],
}));

function normalizeTemplateId(
	viewModel: ActionTemplatesViewModel,
	templateId: string | null | undefined,
	actionGroupId: string | null | undefined,
): string {
	// Entering from the blueprint anchors on the group's effective template
	// first, so the stage and the group context agree before any click.
	if (actionGroupId) {
		const groupTemplateId = viewModel.currentSuiteGroups.find(
			(group) => group.actionGroupId === actionGroupId,
		)?.selectedTemplate.templateId;
		if (groupTemplateId !== null && groupTemplateId !== undefined) {
			return groupTemplateId;
		}
	}
	if (templateId !== null && templateId !== undefined) return templateId;
	return viewModel.templateLibraryItems[0]?.id ?? viewModel.allTemplates[0]?.id ?? "idle-baseline";
}

function resolveTemplate(viewModel: ActionTemplatesViewModel, templateId: string): ActionTemplateView {
	return viewModel.allTemplates.find((template) => template.id === templateId)
		?? createMissingActionTemplateView(templateId, viewModel.currentSuiteGroups);
}

function resolveCurrentGroup(
	viewModel: ActionTemplatesViewModel,
	selectedTemplateId: string,
	selectedActionGroupId: string | null,
): ActionTemplateCurrentSuiteGroupView | null {
	const usages = viewModel.currentSuiteTemplates.find((entry) => entry.templateId === selectedTemplateId)?.usages ?? [];
	return usages.find((group) => group.actionGroupId === selectedActionGroupId) ?? null;
}

/** Keep template, usage and material identities within the visible subset. */
function reconcileSelection(viewModel: ActionTemplatesViewModel, state: ActionTemplatesPageState, preserveUnknown = false): void {
	if (state.viewMode === "all") {
		const templates = resolveVisibleTemplates(viewModel, state);
		if (!templates.some((template) => template.id === state.selectedTemplateId) && !preserveUnknown) {
			state.selectedTemplateId = templates[0]?.id ?? "";
		}
		state.selectedActionGroupId = null;
		state.selectedMaterialId = null;
		return;
	}
	const entries = resolveVisibleSuiteTemplates(viewModel, state);
	const entry = entries.find((candidate) => candidate.templateId === state.selectedTemplateId)
		?? (preserveUnknown && !viewModel.allTemplates.some((template) => template.id === state.selectedTemplateId) ? null : entries[0]);
	if (!entry) {
		state.selectedActionGroupId = null;
		state.selectedMaterialId = null;
		return;
	}
	state.selectedTemplateId = entry.templateId;
	const group = entry.usages.find((usage) => usage.actionGroupId === state.selectedActionGroupId) ?? entry.usages[0]!;
	const sameUsage = state.selectedActionGroupId === group.actionGroupId;
	state.selectedActionGroupId = group.actionGroupId;
	state.selectedMaterialId = (sameUsage ? group.materials.find((material) => material.id === state.selectedMaterialId) : null)?.id
		?? group.materials.find((material) => material.enabled)?.id ?? group.materials[0]!.id;
}

function resolvePreviewPlaybackType(template: ActionTemplateView, targetSlot: string): "once" | "loop" {
	return template.runtime.playbackBySlot[targetSlot as PetVisualSlot] ?? template.playbackType;
}

function resolvePreviewTargetSlot(template: ActionTemplateView, group: ActionTemplateCurrentSuiteGroupView | null): string {
	return group?.slotId ?? template.baseSlot.id;
}

function isIdlePreview(
	template: ActionTemplateView,
	group: ActionTemplateCurrentSuiteGroupView | null,
	viewMode: ActionTemplatesViewMode = "current-suite",
): boolean {
	return viewMode === "current-suite" && resolvePreviewTargetSlot(template, group) === "idle";
}

function renderStateFilterOptions(filter: ActionTemplatesStateFilter): string {
	return STATE_GROUP_OPTIONS
		.map(({ value, label }) => `<option value="${value}"${value === filter ? " selected" : ""}>${label}</option>`)
		.join("");
}

function renderPlaybackBadge(playbackType: ActionTemplateView["playbackType"]): string {
	return `<span class="pet-ui-tag console-action-templates__tag console-action-templates__tag--${playbackType}">${escapeHtml(getPetActionPlaybackSemantics(playbackType).label)}</span>`;
}

function renderTemplateListItem(template: ActionTemplateView, selectedTemplateId: string): string {
	const selected = template.id === selectedTemplateId;
	return `
		<button class="console-action-templates__item${selected ? " is-selected" : ""}" type="button"
			data-action-templates-template="${escapeHtml(template.id)}"
			aria-pressed="${selected}">
			<span class="console-action-templates__item-title">${escapeHtml(template.displayLabel)}</span>
			<span class="console-action-templates__item-meta">${escapeHtml(template.playback.label)}</span>
		</button>
	`.trim();
}

function renderCurrentSuiteTemplateListItem(entry: ActionTemplateCurrentSuiteTemplateView, selectedTemplateId: string): string {
	const selected = entry.templateId === selectedTemplateId;
	const count = entry.usageCount === entry.totalUsageCount
		? `${entry.usageCount} 处使用` : `${entry.usageCount} / ${entry.totalUsageCount} 处使用`;
	return `<button class="console-action-templates__item${selected ? " is-selected" : ""}" type="button"
		data-action-templates-current-template="${escapeHtml(entry.templateId)}"
		data-action-templates-template="${escapeHtml(entry.templateId)}" aria-pressed="${selected}">
		<span class="console-action-templates__item-title">${escapeHtml(entry.template.displayLabel)}${entry.template.runtime.availability.status === "unavailable" ? '<small class="console-action-templates__item-status is-warning">不可用</small>' : ""}</span>
		<span class="console-action-templates__item-meta">${count}</span>
	</button>`;
}

function resolveVisibleTemplates(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "stateFilter">,
): ActionTemplateView[] {
	if (state.stateFilter === "all") return [...viewModel.templateLibraryItems];
	return viewModel.templateLibraryItems.filter((template) => {
		const slot = template.baseSlot.id;
		const stateGroup = slot === "idle" ? "idle"
			: slot === "working" ? "working"
			: slot.startsWith("rest-") ? "free-activity"
			: slot.startsWith("feedback-") ? "user-feedback"
			: slot.startsWith("expression") ? "expression"
			: null;
		return stateGroup === state.stateFilter;
	});
}

function resolveVisibleSuiteTemplates(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "stateFilter">,
): readonly ActionTemplateCurrentSuiteTemplateView[] {
	return filterCurrentSuiteTemplates(viewModel.currentSuiteTemplates, state.stateFilter === "all" ? null : state.stateFilter);
}

function renderTemplateList(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "viewMode" | "stateFilter" | "selectedTemplateId" | "selectedActionGroupId">,
): string {
	const isCurrentSuite = state.viewMode === "current-suite";
	const visibleSuiteGroups = isCurrentSuite ? resolveVisibleSuiteTemplates(viewModel, state) : [];
	const visibleTemplates = isCurrentSuite ? [] : resolveVisibleTemplates(viewModel, state);
	const emptyState = isCurrentSuite
		? `<div class="pet-ui-empty pet-ui-empty--compact console-action-templates__empty"><strong>当前桌宠没有匹配的动作组</strong><span>调整状态组筛选，或切换到模板库浏览其他动作。</span></div>`
		: `<div class="pet-ui-empty pet-ui-empty--compact console-action-templates__empty"><strong>没有匹配的模板</strong><span>调整状态组筛选，先浏览其他已注册动作。</span></div>`;
	return isCurrentSuite
		? (visibleSuiteGroups.length > 0
			? visibleSuiteGroups.map((entry) => renderCurrentSuiteTemplateListItem(entry, state.selectedTemplateId)).join("")
			: emptyState)
		: (visibleTemplates.length > 0
			? visibleTemplates.map((template) => renderTemplateListItem(template, state.selectedTemplateId)).join("")
			: emptyState);
}

/**
 * 模板库素材操作并入查看器控制条：整组只在模板库视图显示，当前桌宠动作
 * 视图隐藏；当前素材名由舞台下方注解行承接，不再铺设独立卡片。
 */
function renderUsageBrowser(viewModel: ActionTemplatesViewModel, state: ActionTemplatesPageState): string {
	if (state.viewMode !== "current-suite") return "";
	const entry = resolveVisibleSuiteTemplates(viewModel, state).find((candidate) => candidate.templateId === state.selectedTemplateId);
	if (!entry || entry.usages.length < 2) return "";
	return `<label class="console-action-templates__usage-label">使用场景 <span>${entry.usageCount}</span>
		<select class="pet-ui-select pet-ui-select--compact" data-action-templates-usage aria-label="动作组使用场景">${entry.usages.map((usage) =>
			`<option value="${escapeHtml(usage.actionGroupId)}"${usage.actionGroupId === state.selectedActionGroupId ? " selected" : ""}>${escapeHtml(usage.name)} · ${escapeHtml(usage.stateGroup.tag)} · ${escapeHtml(usage.slotLabel ?? usage.slotId)}</option>`).join("")}</select></label>`;
}

function renderMaterialBrowser(viewModel: ActionTemplatesViewModel, state: ActionTemplatesPageState): string {
	if (state.viewMode !== "current-suite" || !state.selectedActionGroupId) return "";
	const group = resolveCurrentGroup(viewModel, state.selectedTemplateId, state.selectedActionGroupId);
	if (!group || group.materials.length < 2) return "";
	return `<div class="console-action-templates__materials-heading">预览素材 <span>${group.materials.length}</span></div>
		<div class="console-action-templates__materials-list" role="group" aria-label="动作组预览素材">${group.materials.map((material) =>
			`<button type="button" class="console-action-templates__material${material.id === state.selectedMaterialId ? " is-selected" : ""}" data-action-templates-current-material="${escapeHtml(material.id)}" aria-pressed="${material.id === state.selectedMaterialId}">
				<img src="${escapeHtml(material.src)}" alt="" loading="lazy" />
				<span><strong>${escapeHtml(material.label ?? "未命名素材")}</strong><small>${material.previewOnly ? "已停用 · 仅预览" : "已启用"}</small></span>
			</button>`).join("")}</div>`;
}

function renderLibraryMaterialControls(
	state: Pick<ActionTemplatesPageState, "viewMode" | "libraryMaterialOverride">,
): string {
	return `
		<span class="console-action-templates__material-controls" data-action-templates-material-controls${state.viewMode === "all" ? "" : " hidden"}>
			<span class="console-action-templates__controls-divider" aria-hidden="true"></span>
			<button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-material-open>替换素材</button>
			<button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-material-reset${state.libraryMaterialOverride ? "" : " disabled"}>恢复默认</button>
		</span>
	`.trim();
}

/**
 * 播放语义标签：只回答“这条动作怎么播”。模板不可用、待机不可试演等异常
 * 取代播放类型标签，避免首屏堆叠无任务用途的状态徽章。
 */
function renderViewerTags(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "viewMode" | "selectedTemplateId" | "selectedActionGroupId">,
): string {
	const template = resolveTemplate(viewModel, state.selectedTemplateId);
	if (template.runtime.availability.status === "unavailable") {
		return `<span class="pet-ui-tag console-action-templates__tag console-action-templates__tag--warning">不可用</span>`;
	}
	const currentGroup = state.viewMode === "current-suite"
		? resolveCurrentGroup(viewModel, template.id, state.selectedActionGroupId)
		: null;
	if (isIdlePreview(template, currentGroup, state.viewMode)) {
		return `<span class="pet-ui-tag console-action-templates__tag">不可试演</span>`;
	}
	return renderPlaybackBadge(resolvePreviewPlaybackType(template, resolvePreviewTargetSlot(template, currentGroup)));
}

/**
 * 舞台下方的一行注解：一条备注加零散的浏览上下文（节奏、当前动作组、
 * 素材来源、不可用原因与修复方向）。技术事实（action id、motion token、
 * required duration）由蓝图 Inspector 的 disclosure 承接，不进入本页。
 */
function renderViewerNote(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "viewMode" | "selectedTemplateId" | "selectedActionGroupId" | "selectedMaterialId" | "libraryMaterialOverride">,
): string {
	const template = resolveTemplate(viewModel, state.selectedTemplateId);
	const currentGroup = state.viewMode === "current-suite"
		? resolveCurrentGroup(viewModel, template.id, state.selectedActionGroupId)
		: null;
	const targetSlot = resolvePreviewTargetSlot(template, currentGroup);
	const missingTemplate = template.runtime.availability.reasonCode === "missing-template";
	const idleUnavailable = isIdlePreview(template, currentGroup, state.viewMode);
	const playbackType = resolvePreviewPlaybackType(template, targetSlot);
	const usesPresetTiming = template.timingPolicy === "preset";
	const motionDurationMs = template.runtime.motionDurationBySlot[targetSlot as PetVisualSlot] ?? template.templateMotionCycleMs;
	const duration = createPetActionDurationPresentation({
		templateMotionCycleMs: template.templateMotionCycleMs,
		actionGroupStayMs: currentGroup?.duration.actionGroupStayMs,
	});
	const description = currentGroup?.description.trim() || template.description.trim() || template.notes.trim() || "暂无备注";
	const meta: string[] = [];
	if (!missingTemplate && !idleUnavailable) {
		meta.push(usesPresetTiming ? "预置节奏" : `运动周期约 ${escapeHtml(duration.templateMotionCycleText)}`);
		if (usesPresetTiming && playbackType === "once") {
			meta.push(`<span data-action-templates-motion-duration>动作完成约 ${escapeHtml(formatPetActionDurationText(motionDurationMs))}</span>`);
		}
	}
	if (state.viewMode === "all") {
		const override = state.libraryMaterialOverride;
		const overrideLabel = override?.label ? `「${escapeHtml(override.label)}」` : "";
		meta.push(override ? `临时素材${overrideLabel} · 仅用于本次预览` : "默认桌宠素材 · 仅用于预览");
	} else if (currentGroup && state.selectedActionGroupId) {
		meta.push(`当前动作组 · ${escapeHtml(currentGroup.name)}`);
		meta.push(`${escapeHtml(currentGroup.stateGroup.tag)} · ${escapeHtml(currentGroup.slotLabel ?? currentGroup.slotId)}`);
		if (duration.actionGroupStayText) meta.push(`停留 ${escapeHtml(duration.actionGroupStayText)}`);
		if (currentGroup.returnTargetLabel) meta.push(`回落 ${escapeHtml(currentGroup.returnTargetLabel)}`);
		const material = currentGroup.materials.find((candidate) => candidate.id === state.selectedMaterialId);
		if (material) meta.push(`素材「${escapeHtml(material.label ?? "未命名素材")}」${material.previewOnly ? " · 已停用 / 仅预览" : ""}`);
	} else {
		meta.push("当前筛选下没有可预览的动作组");
	}
	if (template.runtime.availability.status === "unavailable") {
		meta.push(`${escapeHtml(template.runtime.availability.message)} · 修复：${escapeHtml(template.runtime.availability.repairDirection)}`);
	}
	return `
		<p class="console-action-templates__note-text">${escapeHtml(description)}</p>
		${meta.length > 0 ? `<p class="console-action-templates__note-meta">${meta.join(`<span class="console-action-templates__note-separator" aria-hidden="true">·</span>`)}</p>` : ""}
	`.trim();
}

function renderPageShell(
	viewModel: ActionTemplatesViewModel,
	state: ActionTemplatesPageState,
): string {
	const template = resolveTemplate(viewModel, state.selectedTemplateId);
	const isCurrentSuite = state.viewMode === "current-suite";
	const currentGroup = isCurrentSuite
		? resolveCurrentGroup(viewModel, template.id, state.selectedActionGroupId)
		: null;
	const canPlay = template.runtime.availability.status === "available" && (!isCurrentSuite || Boolean(currentGroup && state.selectedActionGroupId)) && !isIdlePreview(template, currentGroup, state.viewMode);
	return `
		<section class="console-action-templates" data-action-templates-page data-action-templates-phase="${escapeHtml(state.preview.phase)}">
			<aside class="console-action-templates__browser" aria-label="动作模板浏览">
				<div class="console-action-templates__browser-controls">
					<div class="console-action-templates__view-switch" role="group" aria-label="模板范围">
						<button class="console-action-templates__view-tab${state.viewMode === "current-suite" ? " is-active" : ""}" type="button" aria-pressed="${state.viewMode === "current-suite"}" data-action-templates-view="current-suite">当前桌宠动作</button>
						<button class="console-action-templates__view-tab${state.viewMode === "all" ? " is-active" : ""}" type="button" aria-pressed="${state.viewMode === "all"}" data-action-templates-view="all">模板库</button>
					</div>
					<select class="pet-ui-select pet-ui-select--compact console-action-templates__filter pet-ui-native-select-proxy" data-action-templates-state-filter aria-label="状态组筛选" aria-hidden="true" tabindex="-1">${renderStateFilterOptions(state.stateFilter)}</select>
					${renderSelectMenu({
						options: STATE_GROUP_OPTIONS,
						currentValue: state.stateFilter,
						ariaLabel: "状态组筛选",
						menuAttribute: "data-action-templates-state-filter-menu",
						className: "console-action-templates__filter-menu",
					})}
				</div>
				<div class="console-action-templates__list" data-action-templates-rail role="group" aria-label="${isCurrentSuite ? "当前桌宠模板列表" : "动作模板列表"}">${renderTemplateList(viewModel, state)}</div>
			</aside>
			<div class="console-action-templates__viewer">
				<header class="console-action-templates__viewer-head">
					<h2 data-action-templates-stage-title>${escapeHtml(template.displayLabel)}</h2>
					<span class="console-action-templates__viewer-tags" data-action-templates-viewer-tags>${renderViewerTags(viewModel, state)}</span>
					<span class="console-action-templates__phase" data-action-templates-phase-label aria-live="polite" aria-atomic="true">${state.preview.phase === "idle" ? "待命" : "动作执行"}</span>
				</header>
				<div class="console-action-templates__usage" data-action-templates-usage-browser>${renderUsageBrowser(viewModel, state)}</div>
				<div class="console-action-templates__stage" data-action-templates-preview-host aria-label="动作模板实时预览"></div>
				<div class="console-action-templates__materials" data-action-templates-material-browser>${renderMaterialBrowser(viewModel, state)}</div>
				<div class="console-action-templates__bar">
					<div class="console-action-templates__hud" data-action-templates-preview-hud role="status" aria-live="polite" aria-atomic="true"><span class="console-action-templates__hud-dot" aria-hidden="true"></span><strong data-action-templates-hud-title>${state.preview.phase === "idle" ? "准备播放" : escapeHtml(template.displayLabel)}</strong><span data-action-templates-hud-detail>${state.preview.phase === "idle" ? "选择模板后自动播放一次" : escapeHtml(template.playback.label)}</span></div>
					<div class="console-action-templates__controls" role="toolbar" aria-label="舞台与素材控制"><button class="pet-ui-button pet-ui-button--primary" type="button" data-action-templates-play${canPlay ? "" : " disabled"}>播放</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-replay disabled>重播</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-stop disabled>停止</button>${renderLibraryMaterialControls(state)}</div>
				</div>
				<div class="console-action-templates__note" data-action-templates-detail>${renderViewerNote(viewModel, state)}</div>
			</div>
		</section>
	`.trim();
}

/**
 * Preview-only synthetic group id prefix. Slots without a suite action group
 * (for example `rest-looking` in the default suite) get one stable synthetic
 * group per slot for the page lifetime, instead of a single mount-time
 * `action-template-preview` group shared by every template: each play request
 * resolves to a stable actionGroupId that exists in the preview projection,
 * so `update-action-groups` overrides, restore and stop/replay dispatches all
 * agree with each other.
 */
const ACTION_TEMPLATE_PREVIEW_GROUP_ID_PREFIX = "action-template-preview:";

function createTemplatePreviewMaterial(id: string, src: string | null, label: string) {
	return {
		id,
		assetRef: null,
		src,
		enabled: Boolean(src),
		isLegacySingleMaterial: true,
		label,
	};
}

function createSyntheticTemplatePreviewGroup(
	source: PetActionEditorActionGroup,
	slot: PetVisualSlot,
	actionGroupId: string,
): PetActionEditorActionGroup {
	const src = source.resolvedVisual?.src
		?? source.materialPool.enabledMaterials.find((material) => material.src)?.src
		?? source.materialPool.coverMaterial?.src
		?? null;
	const material = createTemplatePreviewMaterial(`${actionGroupId}:material`, src, "模板预览素材");
	return {
		...source,
		id: actionGroupId,
		slot,
		materialPool: {
			...source.materialPool,
			usesLegacySingleMaterial: true,
			materials: src ? [material] : [],
			enabledMaterials: src ? [material] : [],
			coverMaterial: src ? material : null,
		},
		resolvedVisual: src ? { src, hitTestSrc: src, assetKey: material.id } : undefined,
	};
}

interface ActionTemplatePreviewRuntime {
	/** Isolated projection copy consumed by the page preview session only. */
	projection: PetRuntimeProjection;
	/** Stable preview actionGroupId for a template's base slot. */
	resolveActionGroupId(template: ActionTemplateView, preferredActionGroupId?: string | null): string | null;
}

function createTemplatePreviewRuntime(
	previewData: ActionTemplatesPagePreviewData,
	viewModel: ActionTemplatesViewModel,
): ActionTemplatePreviewRuntime {
	const projectedGroups = previewData.projection.actionGroups;
	const projectedGroupsById = new Map(projectedGroups.map((group) => [group.id, group]));
	const editorGroupIds = new Set(viewModel.currentSuiteGroups.map((group) => group.actionGroupId));
	const suiteGroups = [
		...viewModel.currentSuiteGroups.map((group) => projectedGroupsById.get(group.actionGroupId) ?? group.previewActionGroup),
		...projectedGroups.filter((group) => !editorGroupIds.has(group.id)),
	];
	if (suiteGroups.length === 0) {
		throw new Error("Action template preview requires an action group.");
	}
	const actionGroupIdBySlot = new Map<PetVisualSlot, string>();
	for (const group of suiteGroups) {
		if (!actionGroupIdBySlot.has(group.slot)) actionGroupIdBySlot.set(group.slot, group.id);
	}
	const fallbackSource = suiteGroups.find((group) =>
			group.slot !== "idle"
			&& (group.materialPool.enabledMaterials.length > 0 || Boolean(group.resolvedVisual?.src)),
		)
		?? suiteGroups.find((group) => group.slot !== "idle")
		?? suiteGroups[0]!;
	const syntheticGroups: PetActionEditorActionGroup[] = [];
	for (const template of viewModel.templateLibraryItems) {
		const slot = template.baseSlot.id as PetVisualSlot;
		if (slot !== "idle" && actionGroupIdBySlot.has(slot)) continue;
		const actionGroupId = `${ACTION_TEMPLATE_PREVIEW_GROUP_ID_PREFIX}${slot}`;
		// The runtime treats idle as a fallback anchor and rejects applied
		// actions there. Template-library idle entries still need a real preview,
		// so they borrow a temporary non-idle slot while keeping the idle asset
		// and template motion in the resolver below.
		const previewSlot = slot === "idle" ? "rest-phone" : slot;
		syntheticGroups.push(createSyntheticTemplatePreviewGroup(fallbackSource, previewSlot, actionGroupId));
		actionGroupIdBySlot.set(slot, actionGroupId);
	}
	const projection: PetRuntimeProjection = syntheticGroups.length === 0 && suiteGroups.length === projectedGroups.length
		&& suiteGroups.every((group, index) => group === projectedGroups[index])
		? previewData.projection
		: {
				...previewData.projection,
				actionGroups: [...suiteGroups, ...syntheticGroups],
				runtimeActionGroups: compilePetRuntimeActionGroups([...suiteGroups, ...syntheticGroups]),
				runtimeFreeActivityActionGroups: compilePetRuntimeActionGroups(
					[...suiteGroups, ...syntheticGroups].filter((group) => group.summary.stateGroupId === "free-activity"),
				),
				availableActionGroupModes: [
					...new Set([
						...previewData.projection.availableActionGroupModes,
						...suiteGroups.map((group) => group.slot),
						...syntheticGroups.map((group) => group.slot),
					]),
				],
			};
	return {
		projection,
		resolveActionGroupId: (template, preferredActionGroupId) => {
			const slot = template.baseSlot.id as PetVisualSlot;
			const preferredGroup = preferredActionGroupId
				? suiteGroups.find((group) => group.id === preferredActionGroupId)
				: undefined;
			return preferredGroup?.id ?? actionGroupIdBySlot.get(slot) ?? null;
		},
	};
}

/**
 * Per-request preview override: the template's motion/summary always drives
 * the isolated runtime. Current-pet groups keep their own material; the library
 * uses a gallery image only after explicit selection, otherwise bundled art.
 */
function createTemplatePreviewGroupResolver(
	viewModel: ActionTemplatesViewModel,
	getLibraryMaterial: (template: ActionTemplateView) => ActionTemplatePreviewMaterialOverride | null = () => null,
) {
	return (request: ActionTemplatePreviewRequest, group: PetRuntimeActionGroup): PetRuntimeActionGroup => {
		const selected = resolveTemplate(viewModel, request.templateId);
		const playbackType = resolvePreviewPlaybackType(selected, group.slot);
		const currentMaterial = request.source === "current-pet"
			? viewModel.currentSuiteGroups.find((usage) => usage.actionGroupId === request.actionGroupId)?.materials.find((material) => material.id === request.materialId)
			: null;
		const libraryMaterial = request.source === "template-library"
			? getLibraryMaterial(selected)
			: null;
		const asset = request.source === "current-pet" ? currentMaterial?.src
			: libraryMaterial?.src ?? selected.templateLibraryPreviewAsset.src ?? selected.catalogBaseAssetSrc;
		if (!asset) throw new Error("Selected preview material is unavailable.");
		const substituteMaterial = createTemplatePreviewMaterial(
			currentMaterial?.id ?? libraryMaterial?.assetKey ?? `action-template-preview:${selected.id}`,
			asset, currentMaterial?.label ?? libraryMaterial?.label ?? "默认桌宠素材",
		);
		return {
			...group,
			...(substituteMaterial
				? {
						materialPool: {
							...group.materialPool,
							usesLegacySingleMaterial: true,
							materials: [substituteMaterial],
							enabledMaterials: [substituteMaterial],
							coverMaterial: substituteMaterial,
						},
						resolvedVisual: { src: substituteMaterial.src!, hitTestSrc: substituteMaterial.src!, assetKey: substituteMaterial.id },
					}
				: {}),
			summary: {
				...group.summary,
				usesSystemDefault: false,
				selectedTemplateCompatibility: "compatible",
				selectedTemplateFailureReason: null,
				selectedAppliedActionId: selected.id,
				runtimeSelectedAppliedActionId: selected.id,
				previewAppliedActionId: selected.id,
				previewTemplatePlaybackType: selected.playbackType,
				previewRuntimePlaybackType: playbackType,
				selectedTemplatePlaybackType: selected.playbackType,
				selectedTemplatePlaybackLabel: selected.playback.label,
				selectedAppliedActionLabel: selected.label,
				selectedAppliedActionEffectPresets: selected.technical.motionTokens.join(" "),
				previewAppliedActionEffectPresets: selected.technical.motionTokens.join(" "),
				requiredMotionDurationMs: selected.technical.requiredMotionDurationMs,
				hasRuntimeAction: true,
			},
			editable: { ...group.editable, selectedAppliedActionId: selected.id },
		};
	};
}

function updatePhaseUi(
	root: HTMLElement,
	state: ActionPreviewSessionState<ActionTemplatePreviewRequest>,
	template: ActionTemplateView,
	group: ActionTemplateCurrentSuiteGroupView | null,
	viewMode: ActionTemplatesViewMode,
): void {
	const phaseLabel: Record<ActionPreviewSessionState["phase"], string> = {
		idle: "待命", trigger: "翻牌入场", action: "动作执行", hold: "姿态保持", fallback: "回到基础状态", error: "试演失败",
	};
	// Callers pass the page section itself, so match it directly before
	// looking through its descendants; otherwise the phase attribute would
	// stay frozen at the mount-time value.
	const pageElement = root.matches("[data-action-templates-page]")
		? root
		: root.querySelector<HTMLElement>("[data-action-templates-page]");
	pageElement?.setAttribute("data-action-templates-phase", state.phase);
	const label = root.querySelector<HTMLElement>("[data-action-templates-phase-label]");
	if (label) label.textContent = phaseLabel[state.phase];
	const previewFailure = state.phase === "error"
		? resolvePreviewFailurePresentation(
			template,
			state.message,
			viewMode === "all" ? template.templateLibraryPreviewAsset.src : template.previewAsset.src,
			viewMode === "all" ? "template-library" : "current-pet",
		)
		: null;
	const title = root.querySelector<HTMLElement>("[data-action-templates-hud-title]");
	const unavailable = template.runtime.availability.status === "unavailable" || (viewMode === "current-suite" && !group);
	const idleUnavailable = isIdlePreview(template, group, viewMode);
	const playback = getPetActionPlaybackSemantics(resolvePreviewPlaybackType(template, resolvePreviewTargetSlot(template, group)));
	if (title) title.textContent = state.phase === "error"
		? previewFailure?.title ?? template.displayLabel
		: unavailable || idleUnavailable ? "无法播放"
		: state.phase === "idle" ? "准备播放"
		: template.displayLabel;
	const detail = root.querySelector<HTMLElement>("[data-action-templates-hud-detail]");
	if (detail) detail.textContent = state.phase === "error"
		? previewFailure?.detail ?? state.message ?? template.playback.label
		: unavailable ? template.runtime.availability.message ?? "当前筛选下没有可预览的动作组"
		: idleUnavailable ? "待机模板暂不支持试演"
		: state.message ?? (state.phase === "idle" ? "选择模板后自动播放" : playback.label);
	root.querySelector<HTMLButtonElement>("[data-action-templates-play]")!.disabled = unavailable || idleUnavailable;
	root.querySelector<HTMLButtonElement>("[data-action-templates-stop]")!.disabled = state.request === null;
	root.querySelector<HTMLButtonElement>("[data-action-templates-replay]")!.disabled = state.lastRequest === null || unavailable || idleUnavailable;
}

interface ActionTemplatePreviewFailurePresentation {
	title: string;
	detail: string;
}

function resolvePreviewFailurePresentation(
	template: ActionTemplateView,
	rawMessage: string | null,
	previewAssetSrc: string | null,
	materialContext: "template-library" | "current-pet",
): ActionTemplatePreviewFailurePresentation {
	const availability = template.runtime.availability;
	if (availability.status === "unavailable") {
		if (availability.reasonCode === "not-runtime-registered") {
			return {
				title: "模板未注册",
				detail: `${availability.message} 修复：${availability.repairDirection}`,
			};
		}
		return {
			title: "运动契约不满足",
			detail: `${availability.message} 修复：${availability.repairDirection}`,
		};
	}
	if (rawMessage?.includes("素材加载失败")) {
		return {
			title: "素材加载失败",
			detail: materialContext === "template-library"
				? "请检查默认桌宠素材或临时替换素材是否仍可访问，必要时恢复默认后重试。"
				: "请检查当前套组素材是否仍可访问，必要时重新导入素材后重试。",
		};
	}
	if (rawMessage?.includes("没有可用素材") || previewAssetSrc === null) {
		return {
			title: "素材不可用",
			detail: materialContext === "template-library"
				? "请确认默认桌宠素材可访问，或恢复默认素材后重试。"
				: "请在当前动作组导入并启用素材，或确认 catalog 示例素材可访问后重试。",
		};
	}
	return {
		title: "试演失败",
		detail: rawMessage ?? "预览运行时未能完成动作。请重试，仍失败时检查当前动作组和素材。",
	};
}

export function renderActionTemplatesPage(options: ActionTemplatesPageRenderOptions): string {
	const selectedTemplateId = normalizeTemplateId(options.viewModel, options.initialTemplateId, options.initialActionGroupId);
	const state: ActionTemplatesPageState = {
		viewMode: options.initialViewMode ?? "current-suite",
		stateFilter: options.initialStateFilter ?? "all",
		selectedTemplateId,
		selectedActionGroupId: options.initialActionGroupId ?? null,
		selectedMaterialId: null,
		libraryMaterialOverride: null,
		preview: { phase: "idle", request: null, lastRequest: null, message: null },
	};
	reconcileSelection(options.viewModel, state, options.initialTemplateId != null && !options.initialActionGroupId);
	return renderPageShell(options.viewModel, state);
}

export function mountActionTemplatesPage(
	root: HTMLElement,
	options: ActionTemplatesPageMountOptions,
): () => void {
	const selectedTemplateId = normalizeTemplateId(options.viewModel, options.initialTemplateId, options.initialActionGroupId);
	const state: ActionTemplatesPageState = {
		viewMode: options.initialViewMode ?? "current-suite",
		stateFilter: options.initialStateFilter ?? "all",
		selectedTemplateId,
		selectedActionGroupId: options.initialActionGroupId ?? null,
		selectedMaterialId: null,
		libraryMaterialOverride: null,
		preview: { phase: "idle", request: null, lastRequest: null, message: null },
	};
	reconcileSelection(options.viewModel, state, options.initialTemplateId != null && !options.initialActionGroupId);
	root.innerHTML = renderPageShell(options.viewModel, state);
	const page = root.querySelector<HTMLElement>("[data-action-templates-page]")!;
	const previewHost = page.querySelector<HTMLElement>("[data-action-templates-preview-host]")!;
	const filterSelect = page.querySelector<HTMLSelectElement>("[data-action-templates-state-filter]");
	const filterMenu = page.querySelector<HTMLElement>("[data-action-templates-state-filter-menu]");
	const { closeSelectMenus, mountSelectMenu, dispose: disposeSelectMenus } = createSelectMenuController({
		menus: filterMenu ? [filterMenu] : [],
	});
	let disposed = false;
	let closeGallery: (() => void) | null = null;
	mountSelectMenu({
		menu: filterMenu,
		select: filterSelect,
	});

	// One isolated runtime for the whole page stay. Template selection only
	// changes page state; play/stop/replay requests and the per-request
	// `resolveActionGroup` override keep the session, the preview projection
	// and the runtime dispatches consistent while switching templates.
	const getTemplate = (): ActionTemplateView => resolveTemplate(options.viewModel, state.selectedTemplateId);
	const getCurrentGroup = (): ActionTemplateCurrentSuiteGroupView | null => state.viewMode === "current-suite" && state.selectedActionGroupId !== null
		? resolveCurrentGroup(options.viewModel, state.selectedTemplateId, state.selectedActionGroupId)
		: null;
	const previewRuntime = createTemplatePreviewRuntime(options.previewData, options.viewModel);
	const createLibraryAppearance = (): PetAppearanceConfig => {
		const appearance = createDefaultPetAppearanceConfig(DEFAULT_BUNDLED_PET_ASSET_SOURCES);
		const override = state.libraryMaterialOverride;
		if (override) {
			appearance.assets[override.assetKey] = { key: override.assetKey, src: override.src, hitTestSrc: override.src };
			for (const slot of Object.keys(appearance.slotBindings) as PetVisualSlot[]) {
				appearance.slotBindings[slot] = override.assetKey;
			}
		}
		return appearance;
	};
	const updatePreviewAppearance = (): void => {
		preview.updateAppearance(state.viewMode === "current-suite" ? options.previewData.appearance : createLibraryAppearance());
	};
	const preview = createActionPreviewSession<ActionTemplatePreviewRequest>({
		host: previewHost,
		appearance: options.previewData.appearance,
		projection: previewRuntime.projection,
		performanceProfile: options.previewData.performanceProfile,
		label: `${getTemplate().displayLabel}预览`,
		isRequestPlayable: (request, group) =>
			(request.source === "template-library" || group.slot !== "idle")
				&& resolveTemplate(options.viewModel, request.templateId).runtime.availability.status === "available",
		resolveActionGroup: createTemplatePreviewGroupResolver(
			options.viewModel,
			() => state.libraryMaterialOverride,
		),
		messages: {
			unavailable: "该模板未注册到运行时或没有可用素材，无法试演",
		},
		onStateChange: (next) => {
			if (disposed) return;
			state.preview = next;
			updatePhaseUi(page, next, getTemplate(), getCurrentGroup(), state.viewMode);
		},
	});

	const updateStageLabel = (template: ActionTemplateView): void => {
		const stageLabel = `${template.displayLabel}预览`;
		previewHost.querySelector<HTMLElement>(".pet-card")?.setAttribute("aria-label", stageLabel);
		previewHost.querySelectorAll("img").forEach((image) => image.setAttribute("alt", stageLabel));
	};
	let renderedActionGroupId = state.selectedActionGroupId;
	const renderRailAndDetail = (): void => {
		const materialScrollTop = renderedActionGroupId === state.selectedActionGroupId
			? page.querySelector<HTMLElement>(".console-action-templates__materials-list")?.scrollTop ?? 0 : 0;
		page.querySelector<HTMLElement>("[data-action-templates-rail]")!.innerHTML = renderTemplateList(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-rail]")!.setAttribute("aria-label", state.viewMode === "current-suite" ? "当前桌宠模板列表" : "动作模板列表");
		page.querySelector<HTMLElement>("[data-action-templates-detail]")!.innerHTML = renderViewerNote(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-viewer-tags]")!.innerHTML = renderViewerTags(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-usage-browser]")!.innerHTML = renderUsageBrowser(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-material-browser]")!.innerHTML = renderMaterialBrowser(options.viewModel, state);
		const materialList = page.querySelector<HTMLElement>(".console-action-templates__materials-list");
		if (materialList) materialList.scrollTop = materialScrollTop;
		renderedActionGroupId = state.selectedActionGroupId;
		const materialControls = page.querySelector<HTMLElement>("[data-action-templates-material-controls]");
		if (materialControls) materialControls.hidden = state.viewMode !== "all";
		const materialReset = page.querySelector<HTMLButtonElement>("[data-action-templates-material-reset]");
		if (materialReset) materialReset.disabled = state.libraryMaterialOverride === null;
		page.querySelectorAll<HTMLButtonElement>("[data-action-templates-view]").forEach((tab) => {
			const active = tab.dataset.actionTemplatesView === state.viewMode;
			tab.classList.toggle("is-active", active);
			tab.setAttribute("aria-pressed", String(active));
		});
		const template = getTemplate();
		page.querySelector<HTMLElement>("[data-action-templates-stage-title]")!.textContent = template.displayLabel;
		updateStageLabel(template);
		updatePhaseUi(page, state.preview, template, getCurrentGroup(), state.viewMode);
	};
	const createSelectedRequest = (): ActionTemplatePreviewRequest | null => {
		const template = getTemplate();
		const currentGroup = getCurrentGroup();
		if (template.runtime.availability.status !== "available" || isIdlePreview(template, currentGroup, state.viewMode)
			|| (state.viewMode === "current-suite" && !currentGroup)) return null;
		const actionGroupId = previewRuntime.resolveActionGroupId(
			template,
			state.viewMode === "current-suite" ? state.selectedActionGroupId : null,
		);
		if (!actionGroupId) return null;
		const source = state.viewMode === "current-suite" ? "current-pet" : "template-library";
		const materialId = source === "current-pet" ? state.selectedMaterialId : state.libraryMaterialOverride?.id ?? null;
		return {
			id: JSON.stringify([source, template.id, actionGroupId, materialId, source === "template-library" ? state.libraryMaterialOverride?.src ?? null : null]),
			actionGroupId,
			materialId,
			playbackMode: resolvePreviewPlaybackType(template, resolvePreviewTargetSlot(template, currentGroup)),
			templateId: template.id,
			source,
		};
	};
	const playSelectedTemplate = (): void => {
		const request = createSelectedRequest();
		if (request) preview.play(request);
	};
	updatePreviewAppearance();
	const selectAndPlayTemplate = (): void => {
		preview.stop();
		reconcileSelection(options.viewModel, state);
		renderRailAndDetail();
		playSelectedTemplate();
	};
	const focusSelectedRailItem = (): void => {
		Array.from(page.querySelectorAll<HTMLButtonElement>("[data-action-templates-template]"))
			.find((candidate) => candidate.dataset.actionTemplatesTemplate === state.selectedTemplateId)?.focus({ preventScroll: true });
	};

	const handleClick = (event: Event): void => {
		if (disposed) return;
		const target = event.target instanceof Element ? event.target : null;
		const view = target?.closest<HTMLButtonElement>("[data-action-templates-view]");
		if (view) {
			closeSelectMenus();
			state.viewMode = view.dataset.actionTemplatesView as ActionTemplatesViewMode;
			reconcileSelection(options.viewModel, state);
			preview.stop();
			updatePreviewAppearance();
			renderRailAndDetail();
			playSelectedTemplate();
			return;
		}
		const openMaterial = target?.closest<HTMLButtonElement>("[data-action-templates-material-open]");
		if (openMaterial && state.viewMode === "all" && !closeGallery) {
			closeSelectMenus();
			openMaterial.focus({ preventScroll: true });
			const template = getTemplate();
			closeGallery = openActionTemplateGalleryPicker({
				root, slot: template.baseSlot.id as PetVisualSlot, appearance: createLibraryAppearance(),
				imageSrc: state.libraryMaterialOverride?.src ?? template.templateLibraryPreviewAsset.src,
				selectedItemId: state.libraryMaterialOverride?.id,
				getCatalog: options.getGalleryCatalog ?? (() => ({ systemItems: [], galleryItems: [], allItems: [] })),
				getPreferences: options.getGalleryPreferences ?? (() => ({ gallerySystemItemNames: {} })),
				onClose: () => { closeGallery = null; },
				onSelect: (item) => {
					if (disposed) return;
					state.libraryMaterialOverride = {
						id: item.id, assetKey: `action-template-gallery:${item.assetId ?? item.id}`,
						src: item.src, label: resolveGalleryItemLabel(item, options.getGalleryPreferences?.() ?? { gallerySystemItemNames: {} }),
						source: "gallery",
					};
					preview.stop();
					updatePreviewAppearance();
					renderRailAndDetail();
					playSelectedTemplate();
					page.querySelector<HTMLButtonElement>("[data-action-templates-material-open]")?.focus({ preventScroll: true });
				},
			});
			return;
		}
		const resetMaterial = target?.closest<HTMLButtonElement>("[data-action-templates-material-reset]");
		if (resetMaterial) {
			state.libraryMaterialOverride = null;
			preview.stop();
			updatePreviewAppearance();
			renderRailAndDetail();
			playSelectedTemplate();
			page.querySelector<HTMLButtonElement>("[data-action-templates-material-open]")?.focus({ preventScroll: true });
			return;
		}
		const filter = target?.closest<HTMLSelectElement>("[data-action-templates-state-filter]");
		if (filter && event.type === "change") {
			state.stateFilter = filter.value as ActionTemplatesStateFilter;
			syncSelectMenuFromSelect({ menu: filterMenu, select: filterSelect });
			selectAndPlayTemplate();
			return;
		}
		const usage = target?.closest<HTMLSelectElement>("[data-action-templates-usage]");
		if (usage && event.type === "change") {
			state.selectedActionGroupId = usage.value;
			state.selectedMaterialId = null;
			selectAndPlayTemplate();
			page.querySelector<HTMLElement>("[data-action-templates-usage]")?.focus({ preventScroll: true });
			return;
		}
		const material = target?.closest<HTMLButtonElement>("[data-action-templates-current-material]");
		if (material) {
			state.selectedMaterialId = material.dataset.actionTemplatesCurrentMaterial ?? null;
			selectAndPlayTemplate();
			const selectedMaterial = Array.from(page.querySelectorAll<HTMLButtonElement>("[data-action-templates-current-material]"))
				.find((candidate) => candidate.dataset.actionTemplatesCurrentMaterial === state.selectedMaterialId);
			selectedMaterial?.focus({ preventScroll: true });
			selectedMaterial?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
			return;
		}
		const card = target?.closest<HTMLButtonElement>("[data-action-templates-template]");
		if (card) {
			closeSelectMenus();
			state.selectedTemplateId = card.dataset.actionTemplatesTemplate ?? state.selectedTemplateId;
			selectAndPlayTemplate();
			focusSelectedRailItem();
			return;
		}
		if (target?.closest("[data-action-templates-play]")) {
			playSelectedTemplate();
			return;
		}
		if (target?.closest("[data-action-templates-replay]")) {
			if (isIdlePreview(getTemplate(), getCurrentGroup(), state.viewMode)) return;
			// 重播始终对着舞台当前展示的模板：同一模板重放最近一次请求，
			// 切换过模板则从当前模板重新起播，避免舞台与播放目标错位。
			const lastRequest = state.preview.lastRequest;
			if (lastRequest && lastRequest.id === createSelectedRequest()?.id) preview.replay();
			else playSelectedTemplate();
			return;
		}
		if (target?.closest("[data-action-templates-stop]")) { preview.stop(); return; }
	};
	const handleKeyDown = (event: KeyboardEvent): void => {
		if (event.key !== "Escape" || closeGallery || event.defaultPrevented) return;
		closeSelectMenus();
		preview.stop();
	};
	page.addEventListener("keydown", handleKeyDown);
	page.addEventListener("click", handleClick);
	page.addEventListener("change", handleClick);
	state.preview = preview.getState();
	updatePhaseUi(page, state.preview, getTemplate(), getCurrentGroup(), state.viewMode);
	return () => {
		disposed = true;
		closeGallery?.();
		state.libraryMaterialOverride = null;
		state.selectedMaterialId = null;
		disposeSelectMenus();
		page.removeEventListener("keydown", handleKeyDown);
		page.removeEventListener("click", handleClick);
		page.removeEventListener("change", handleClick);
		preview.destroy();
	};
}

export function createActionTemplatesViewModelForPage(actionEditorModel: Parameters<typeof createActionTemplatesViewModel>[0]["actionEditorModel"]): ActionTemplatesViewModel {
	return createActionTemplatesViewModel({ actionEditorModel });
}
