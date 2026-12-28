import { createDefaultPetAppearanceConfig, type PetAppearanceConfig, type PetVisualSlot } from "../asset-store/pet-appearance";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import type { PetRuntimeProjection } from "../pet-app/runtime-projection";
import type { PetIdleMotionStyle } from "../runtime/pet-idle-motion-style";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { PetPreferences } from "../state/pet-preferences";
import type { ActionEditorPickerCatalog } from "./action-editor-gallery-catalog-adapter";
import { openActionTemplateGalleryPicker } from "./action-template-gallery-picker";
import { renderActionTemplateIcon } from "./action-template-icons";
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
	idleMotionStyle?: PetIdleMotionStyle;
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

function renderTemplateItemContent(template: ActionTemplateView, meta: string): string {
	const unavailable = template.runtime.availability.status === "unavailable"
		? '<small class="console-action-templates__item-status is-warning">不可用</small>' : "";
	return `
		<span class="console-action-templates__item-symbol" aria-hidden="true">${renderActionTemplateIcon(template.id)}</span>
		<span class="console-action-templates__item-copy">
			<span class="console-action-templates__item-title"><span class="console-action-templates__item-name">${escapeHtml(template.displayLabel)}</span>${unavailable}</span>
			<span class="console-action-templates__item-meta">${escapeHtml(meta)}</span>
		</span>
	`.trim();
}

function renderTemplateListItem(template: ActionTemplateView, selectedTemplateId: string): string {
	const selected = template.id === selectedTemplateId;
	return `
		<button class="console-action-templates__item${selected ? " is-selected" : ""}" type="button"
			data-action-templates-template="${escapeHtml(template.id)}"
			aria-pressed="${selected}">
			${renderTemplateItemContent(template, template.playback.label)}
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
		${renderTemplateItemContent(entry.template, count)}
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
 * 视图隐藏；临时素材名由舞台下方注解行的元信息承接，不再铺设独立卡片。
 */
/**
 * 使用场景上下文并入查看器标题行：隐藏原生 select 承接值与 change 链路，
 * 可见交互复用共享紧凑选择菜单（与状态组筛选同一语言），避免原生弹层与
 * 全宽行把标题和舞台撑开。使用数量已由左侧卡片承接，不再铺设前缀标签；
 * 单 usage 同位渲染静态当前动作组文本，标题行高度与舞台画幅在模板切换间
 * 保持一致。
 */
function renderUsageBrowser(viewModel: ActionTemplatesViewModel, state: ActionTemplatesPageState): string {
	if (state.viewMode !== "current-suite") return "";
	const entry = resolveVisibleSuiteTemplates(viewModel, state).find((candidate) => candidate.templateId === state.selectedTemplateId);
	if (!entry || entry.usages.length === 0) return "";
	const usageLabel = (usage: ActionTemplateCurrentSuiteGroupView): string =>
		`${usage.name} · ${usage.stateGroup.tag} · ${usage.slotLabel ?? usage.slotId}`;
	if (entry.usages.length === 1) {
		const label = usageLabel(entry.usages[0]!);
		return `
			<span class="console-action-templates__usage-static" data-action-templates-usage-static title="${escapeHtml(label)}">${escapeHtml(label)}</span>
		`.trim();
	}
	const options = entry.usages.map((usage) => ({
		value: usage.actionGroupId,
		label: usageLabel(usage),
	}));
	return `
		<span class="console-action-templates__usage-select">
			<select class="pet-ui-select pet-ui-select--compact pet-ui-native-select-proxy" data-action-templates-usage aria-label="动作组使用场景" aria-hidden="true" tabindex="-1">${options.map((option) =>
				`<option value="${escapeHtml(option.value)}"${option.value === state.selectedActionGroupId ? " selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}</select>
			${renderSelectMenu({
				options,
				currentValue: state.selectedActionGroupId ?? entry.usages[0]!.actionGroupId,
				ariaLabel: "使用场景",
				menuAttribute: "data-action-templates-usage-menu",
				className: "console-action-templates__usage-menu",
			})}
		</span>
	`.trim();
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
 * 舞台下方注解：常规态只保留一条动作组 / 模板备注，没有备注就不占位。
 * 节奏、停留、回落与素材归属不再常驻——行为由预览直接呈现，技术事实
 * （action id、motion token、required duration）由蓝图 Inspector 的
 * disclosure 承接，不进入本页。元信息行只在非常规状态出现：模板不可用
 * （原因 + 修复方向）、当前筛选没有可预览动作组、模板库临时替换素材。
 */
function renderViewerNote(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "viewMode" | "selectedTemplateId" | "selectedActionGroupId" | "libraryMaterialOverride">,
): string {
	const template = resolveTemplate(viewModel, state.selectedTemplateId);
	const currentGroup = state.viewMode === "current-suite"
		? resolveCurrentGroup(viewModel, template.id, state.selectedActionGroupId)
		: null;
	const description = currentGroup?.description.trim() || template.description.trim() || template.notes.trim();
	const meta: string[] = [];
	if (state.viewMode === "all") {
		const override = state.libraryMaterialOverride;
		if (override) meta.push(`临时素材${override.label ? `「${escapeHtml(override.label)}」` : ""} · 仅用于本次预览`);
	} else if (!currentGroup || !state.selectedActionGroupId) {
		meta.push("当前筛选下没有可预览的动作组");
	}
	if (template.runtime.availability.status === "unavailable") {
		meta.push(`${escapeHtml(template.runtime.availability.message)} · 修复：${escapeHtml(template.runtime.availability.repairDirection)}`);
	}
	return `
		${description ? `<p class="console-action-templates__note-text">${escapeHtml(description)}</p>` : ""}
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
	// HUD 初始态与 updatePhaseUi 的 idle 分支保持一致：常规待命留白，
	// 只有不可播放 / 不可试演这类异常才在首次渲染时呈现文字。
	const hudUnavailable = template.runtime.availability.status === "unavailable" || (isCurrentSuite && !currentGroup);
	const hudIdleUnavailable = isIdlePreview(template, currentGroup, state.viewMode);
	const hudTitle = hudUnavailable || hudIdleUnavailable ? "无法播放" : "";
	const hudDetail = hudUnavailable
		? template.runtime.availability.message ?? "当前筛选下没有可预览的动作组"
		: hudIdleUnavailable ? "待机模板暂不支持试演" : "";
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
					<h2 data-action-templates-stage-title title="${escapeHtml(template.displayLabel)}">${escapeHtml(template.displayLabel)}</h2>
					<span class="console-action-templates__viewer-tags" data-action-templates-viewer-tags>${renderViewerTags(viewModel, state)}</span>
					<span class="console-action-templates__usage" data-action-templates-usage-browser>${renderUsageBrowser(viewModel, state)}</span>
				</header>
				<div class="console-action-templates__stage" data-action-templates-preview-host aria-label="动作模板实时预览"></div>
				<div class="console-action-templates__bar">
					<div class="console-action-templates__hud${hudTitle === "" && hudDetail === "" ? " is-empty" : ""}" data-action-templates-preview-hud role="status" aria-live="polite" aria-atomic="true"><span class="console-action-templates__hud-dot" aria-hidden="true"></span><strong data-action-templates-hud-title>${escapeHtml(hudTitle)}</strong><span data-action-templates-hud-detail>${escapeHtml(hudDetail)}</span></div>
					<div class="console-action-templates__controls" role="toolbar" aria-label="舞台与素材控制"><button class="pet-ui-button pet-ui-button--primary" type="button" data-action-templates-play${canPlay ? "" : " disabled"}>播放</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-replay disabled>重播</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-stop disabled>停止</button>${renderLibraryMaterialControls(state)}</div>
				</div>
				<div class="console-action-templates__note" data-action-templates-detail>${renderViewerNote(viewModel, state)}</div>
			</div>
		</section>
	`.trim();
}

/**
 * Preview-only synthetic group id prefix. Slots without a suite action group
 * (for example a free-activity group without a matching template) get one stable synthetic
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
		const previewSlot = slot === "idle" ? "free-activity" : slot;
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
	// 预览阶段并入 HUD：圆点随 phase 变色，文字以前缀拼进 detail，
	// 标题行只保留对象身份与浏览上下文，不再单独承接实时状态。
	// 常规待命（idle）保持空白并隐藏圆点，HUD 只在播放中、不可播放
	// 与试演失败时说话；DOM 常驻以保住 aria-live 通告。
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
		: state.phase === "idle" ? ""
		: template.displayLabel;
	const detail = root.querySelector<HTMLElement>("[data-action-templates-hud-detail]");
	if (detail) detail.textContent = state.phase === "error"
		? previewFailure?.detail ?? state.message ?? template.playback.label
		: unavailable ? template.runtime.availability.message ?? "当前筛选下没有可预览的动作组"
		: idleUnavailable ? "待机模板暂不支持试演"
		: state.message ?? (state.phase === "idle" ? "" : `${phaseLabel[state.phase]} · ${playback.label}`);
	const hud = root.querySelector<HTMLElement>("[data-action-templates-preview-hud]");
	hud?.classList.toggle("is-empty", (title?.textContent ?? "") === "" && (detail?.textContent ?? "") === "");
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
	// 使用场景菜单随查看器标题行重绘重建，controller 的 menus 用同一数组按当前
	// DOM 更新引用，保证互斥关闭始终落在活节点上。
	const managedSelectMenus: HTMLElement[] = [];
	if (filterMenu) managedSelectMenus.push(filterMenu);
	const initialUsageMenu = page.querySelector<HTMLElement>("[data-action-templates-usage-menu]");
	if (initialUsageMenu) managedSelectMenus.push(initialUsageMenu);
	const { closeSelectMenus, mountSelectMenu, dispose: disposeSelectMenus } = createSelectMenuController({
		menus: managedSelectMenus,
	});
	let disposed = false;
	let closeGallery: (() => void) | null = null;
	mountSelectMenu({
		menu: filterMenu,
		select: filterSelect,
	});
	mountSelectMenu({
		menu: initialUsageMenu,
		select: page.querySelector<HTMLSelectElement>("[data-action-templates-usage]"),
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
		const isCurrentSuite = state.viewMode === "current-suite";
		preview.updateAppearance(isCurrentSuite ? options.previewData.appearance : createLibraryAppearance());
		preview.setIdleMotionStyle(isCurrentSuite ? options.previewData.idleMotionStyle : undefined);
	};
	const preview = createActionPreviewSession<ActionTemplatePreviewRequest>({
		host: previewHost,
		appearance: options.previewData.appearance,
		projection: previewRuntime.projection,
		performanceProfile: options.previewData.performanceProfile,
		idleMotionStyle: state.viewMode === "current-suite" ? options.previewData.idleMotionStyle : undefined,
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
	const renderRailAndDetail = (): void => {
		page.querySelector<HTMLElement>("[data-action-templates-rail]")!.innerHTML = renderTemplateList(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-rail]")!.setAttribute("aria-label", state.viewMode === "current-suite" ? "当前桌宠模板列表" : "动作模板列表");
		page.querySelector<HTMLElement>("[data-action-templates-detail]")!.innerHTML = renderViewerNote(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-viewer-tags]")!.innerHTML = renderViewerTags(options.viewModel, state);
		const usageBrowser = page.querySelector<HTMLElement>("[data-action-templates-usage-browser]")!;
		usageBrowser.innerHTML = renderUsageBrowser(options.viewModel, state);
		const staleUsageMenuIndex = managedSelectMenus.findIndex((menu) => menu.hasAttribute("data-action-templates-usage-menu"));
		if (staleUsageMenuIndex >= 0) managedSelectMenus.splice(staleUsageMenuIndex, 1);
		const usageMenu = usageBrowser.querySelector<HTMLElement>("[data-action-templates-usage-menu]");
		if (usageMenu) managedSelectMenus.push(usageMenu);
		mountSelectMenu({
			menu: usageMenu,
			select: usageBrowser.querySelector<HTMLSelectElement>("[data-action-templates-usage]"),
		});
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
		const stageTitle = page.querySelector<HTMLElement>("[data-action-templates-stage-title]")!;
		stageTitle.textContent = template.displayLabel;
		stageTitle.title = template.displayLabel;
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
		// The picker tracks gallery item IDs. The isolated preview group uses the temporary asset key.
		const materialId = source === "current-pet" ? state.selectedMaterialId : state.libraryMaterialOverride?.assetKey ?? null;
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
			page.querySelector<HTMLElement>("[data-action-templates-usage-menu] [data-select-menu-trigger]")?.focus({ preventScroll: true });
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
