import type { PetAppearanceConfig, PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetRuntimeProjection } from "../pet-app/runtime-projection";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import {
	createActionPreviewSession,
	type ActionPreviewSessionState,
} from "../runtime/action-preview-session";
import type { PetActionEditorActionGroup, PetActionEditorStateGroupId } from "../suite/pet-action-editor-model";
import { escapeHtml } from "./rendering";
import {
	createActionTemplatesViewModel,
	createMissingActionTemplateView,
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
}

interface ActionTemplatesPageState {
	viewMode: ActionTemplatesViewMode;
	stateFilter: ActionTemplatesStateFilter;
	selectedTemplateId: string;
	selectedActionGroupId: string | null;
	preview: ActionPreviewSessionState<ActionTemplatePreviewRequest>;
}

interface ActionTemplatePreviewRequest {
	id: string;
	actionGroupId: string;
	playbackMode: "once" | "loop";
	templateId: string;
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
	if (templateId !== null && templateId !== undefined) {
		return templateId;
	}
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
	return viewModel.exhibitTemplates[0]?.id ?? viewModel.allTemplates[0]?.id ?? "idle-baseline";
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
	if (selectedActionGroupId) {
		return viewModel.currentSuiteGroups.find((group) => group.actionGroupId === selectedActionGroupId) ?? null;
	}
	const template = resolveTemplate(viewModel, selectedTemplateId);
	return viewModel.currentSuiteGroups.find((group) => group.slotId === template.baseSlot.id) ?? null;
}

function resolvePreviewPlaybackType(template: ActionTemplateView, targetSlot: string): "once" | "loop" {
	return template.runtime.playbackBySlot[targetSlot as PetVisualSlot] ?? template.playbackType;
}

function resolvePreviewTargetSlot(template: ActionTemplateView, group: ActionTemplateCurrentSuiteGroupView | null): string {
	return group?.slotId ?? template.baseSlot.id;
}

function isIdlePreview(template: ActionTemplateView, group: ActionTemplateCurrentSuiteGroupView | null): boolean {
	return resolvePreviewTargetSlot(template, group) === "idle";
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

/**
 * “当前套组” list entries are action groups, not filtered template cards: the
 * group's effective template stays the headline while the group name and
 * material status carry the suite context. Groups without usable materials
 * keep previewing through the catalog sample asset, explicitly marked so it
 * is never mistaken for saved configuration.
 */
function renderCurrentSuiteGroupListItem(
	group: ActionTemplateCurrentSuiteGroupView,
	selectedTemplateId: string,
	selectedActionGroupId: string | null,
): string {
	const templateId = group.selectedTemplate.templateId;
	const selected = selectedActionGroupId
		? group.actionGroupId === selectedActionGroupId
		: templateId !== null && templateId === selectedTemplateId;
	const headline = group.selectedTemplate.label ?? templateId ?? group.name;
	const assetMeta = group.asset.status === "ready" ? `启用素材 ${group.asset.enabledMaterialCount}` : "示例素材";
	const statusLabel = group.selectedTemplate.failureReason
		? "不可用"
		: group.slotId === "idle"
			? "基础待机"
			: group.templatePlayback.runtimeLivePlaybackType
				? getPetActionPlaybackSemantics(group.templatePlayback.runtimeLivePlaybackType).label
				: null;
	return `
		<button class="console-action-templates__item${selected ? " is-selected" : ""}" type="button"
			data-action-templates-suite-group="${escapeHtml(group.actionGroupId)}"
			${templateId !== null ? `data-action-templates-template="${escapeHtml(templateId)}"` : ""}
			aria-pressed="${selected}">
			<span class="console-action-templates__item-title">${escapeHtml(headline)}${statusLabel ? `<small class="console-action-templates__item-status${group.selectedTemplate.failureReason ? " is-warning" : ""}">${escapeHtml(statusLabel)}</small>` : ""}</span>
			<span class="console-action-templates__item-meta">${escapeHtml(group.name)} · ${escapeHtml(assetMeta)}</span>
		</button>
	`.trim();
}

function resolveVisibleTemplates(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "stateFilter">,
): ActionTemplateView[] {
	if (state.stateFilter === "all") return [...viewModel.exhibitTemplates];
	const selectedInState = new Set(
		viewModel.currentSuiteGroups
			.filter((group) => group.stateGroup.id === state.stateFilter)
			.map((group) => group.selectedTemplate.templateId)
			.filter((id): id is string => id !== null),
	);
	return viewModel.exhibitTemplates.filter((template) =>
		selectedInState.has(template.id) || !template.currentSuiteUsage.isSelectedInCurrentSuite,
	);
}

function resolveVisibleSuiteGroups(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "stateFilter">,
): ActionTemplateCurrentSuiteGroupView[] {
	return viewModel.currentSuiteGroups.filter((group) =>
		state.stateFilter === "all" || group.stateGroup.id === state.stateFilter,
	);
}

function renderTemplateList(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "viewMode" | "stateFilter" | "selectedTemplateId" | "selectedActionGroupId">,
): string {
	const isCurrentSuite = state.viewMode === "current-suite";
	const visibleSuiteGroups = isCurrentSuite ? resolveVisibleSuiteGroups(viewModel, state) : [];
	const visibleTemplates = isCurrentSuite ? [] : resolveVisibleTemplates(viewModel, state);
	const emptyState = isCurrentSuite
		? `<div class="pet-ui-empty pet-ui-empty--compact console-action-templates__empty"><strong>当前套组没有匹配的动作组</strong><span>调整状态组筛选，或切换到全部模板浏览已注册的动作。</span></div>`
		: `<div class="pet-ui-empty pet-ui-empty--compact console-action-templates__empty"><strong>没有匹配的模板</strong><span>调整状态组筛选，先浏览其他已注册动作。</span></div>`;
	return isCurrentSuite
		? (visibleSuiteGroups.length > 0
			? visibleSuiteGroups.map((group) => renderCurrentSuiteGroupListItem(group, state.selectedTemplateId, state.selectedActionGroupId)).join("")
			: emptyState)
		: (visibleTemplates.length > 0
			? visibleTemplates.map((template) => renderTemplateListItem(template, state.selectedTemplateId)).join("")
			: emptyState);
}

/**
 * 播放语义标签：只回答“这条动作怎么播”。模板不可用、待机不可试演等异常
 * 取代播放类型标签，避免首屏堆叠无任务用途的状态徽章。
 */
function renderViewerTags(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "selectedTemplateId" | "selectedActionGroupId">,
): string {
	const template = resolveTemplate(viewModel, state.selectedTemplateId);
	if (template.runtime.availability.status === "unavailable") {
		return `<span class="pet-ui-tag console-action-templates__tag console-action-templates__tag--warning">不可用</span>`;
	}
	const currentGroup = resolveCurrentGroup(viewModel, template.id, state.selectedActionGroupId);
	if (isIdlePreview(template, currentGroup)) {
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
	state: Pick<ActionTemplatesPageState, "selectedTemplateId" | "selectedActionGroupId">,
): string {
	const template = resolveTemplate(viewModel, state.selectedTemplateId);
	const currentGroup = resolveCurrentGroup(viewModel, template.id, state.selectedActionGroupId);
	const targetSlot = resolvePreviewTargetSlot(template, currentGroup);
	const missingTemplate = template.runtime.availability.reasonCode === "missing-template";
	const idleUnavailable = isIdlePreview(template, currentGroup);
	const playbackType = resolvePreviewPlaybackType(template, targetSlot);
	const usesPresetTiming = template.timingPolicy === "preset";
	const motionDurationMs = template.runtime.motionDurationBySlot[targetSlot as PetVisualSlot] ?? template.templateMotionCycleMs;
	const duration = createPetActionDurationPresentation({
		templateMotionCycleMs: template.templateMotionCycleMs,
		actionGroupStayMs: currentGroup?.duration.actionGroupStayMs,
	});
	const description = template.description.trim() || template.notes.trim() || "暂无备注";
	const meta: string[] = [];
	if (!missingTemplate && !idleUnavailable) {
		meta.push(usesPresetTiming ? "预置节奏" : `运动周期约 ${escapeHtml(duration.templateMotionCycleText)}`);
		if (usesPresetTiming && playbackType === "once") {
			meta.push(`<span data-action-templates-motion-duration>动作完成约 ${escapeHtml(formatPetActionDurationText(motionDurationMs))}</span>`);
		}
	}
	if (currentGroup) {
		const isSelectedInGroup = currentGroup.selectedTemplate.templateId === template.id;
		meta.push(isSelectedInGroup ? `当前动作组 · ${escapeHtml(currentGroup.name)}` : "当前动作组未选择此模板");
		if (isSelectedInGroup && duration.hasSeparatedStayDuration && duration.actionGroupStayText) {
			meta.push(playbackType === "loop"
				? `停留 ${escapeHtml(duration.actionGroupStayText)}，期间持续循环`
				: `停留 ${escapeHtml(duration.actionGroupStayText)}`);
		}
	} else {
		meta.push("当前套组未选择此模板");
	}
	if (currentGroup?.asset.status !== "ready") {
		meta.push(currentGroup ? "当前动作组缺少可用素材，预览使用示例素材" : "示例素材，不代表已保存配置");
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
	const currentGroup = resolveCurrentGroup(viewModel, template.id, state.selectedActionGroupId);
	const canPlay = template.runtime.availability.status === "available" && !isIdlePreview(template, currentGroup);
	const isCurrentSuite = state.viewMode === "current-suite";
	return `
		<section class="console-action-templates" data-action-templates-page data-action-templates-phase="${escapeHtml(state.preview.phase)}">
			<aside class="console-action-templates__browser" aria-label="动作模板浏览">
				<div class="console-action-templates__browser-controls">
					<div class="console-action-templates__view-switch" role="group" aria-label="模板范围">
						<button class="console-action-templates__view-tab${state.viewMode === "all" ? " is-active" : ""}" type="button" aria-pressed="${state.viewMode === "all"}" data-action-templates-view="all">全部模板</button>
						<button class="console-action-templates__view-tab${state.viewMode === "current-suite" ? " is-active" : ""}" type="button" aria-pressed="${state.viewMode === "current-suite"}" data-action-templates-view="current-suite">当前套组</button>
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
				<div class="console-action-templates__list" data-action-templates-rail role="group" aria-label="${isCurrentSuite ? "当前套组动作组列表" : "动作模板列表"}">${renderTemplateList(viewModel, state)}</div>
			</aside>
			<div class="console-action-templates__viewer">
				<header class="console-action-templates__viewer-head">
					<h2 data-action-templates-stage-title>${escapeHtml(template.displayLabel)}</h2>
					<span class="console-action-templates__viewer-tags" data-action-templates-viewer-tags>${renderViewerTags(viewModel, state)}</span>
					<span class="console-action-templates__phase" data-action-templates-phase-label aria-live="polite" aria-atomic="true">${state.preview.phase === "idle" ? "待命" : "动作执行"}</span>
				</header>
				<div class="console-action-templates__stage" data-action-templates-preview-host aria-label="动作模板实时预览"></div>
				<div class="console-action-templates__bar">
					<div class="console-action-templates__hud" data-action-templates-preview-hud role="status" aria-live="polite" aria-atomic="true"><span class="console-action-templates__hud-dot" aria-hidden="true"></span><strong data-action-templates-hud-title>${state.preview.phase === "idle" ? "准备播放" : escapeHtml(template.displayLabel)}</strong><span data-action-templates-hud-detail>${state.preview.phase === "idle" ? "选择模板后自动播放一次" : escapeHtml(template.playback.label)}</span></div>
					<div class="console-action-templates__controls" role="toolbar" aria-label="动作播放控制"><button class="pet-ui-button pet-ui-button--primary" type="button" data-action-templates-play${canPlay ? "" : " disabled"}>播放</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-replay disabled>重播</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-stop disabled>停止</button></div>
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

function isSyntheticTemplatePreviewGroupId(actionGroupId: string): boolean {
	return actionGroupId.startsWith(ACTION_TEMPLATE_PREVIEW_GROUP_ID_PREFIX);
}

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
	for (const template of viewModel.exhibitTemplates) {
		const slot = template.baseSlot.id as PetVisualSlot;
		if (slot === "idle" || actionGroupIdBySlot.has(slot)) continue;
		const actionGroupId = `${ACTION_TEMPLATE_PREVIEW_GROUP_ID_PREFIX}${slot}`;
		syntheticGroups.push(createSyntheticTemplatePreviewGroup(fallbackSource, slot, actionGroupId));
		actionGroupIdBySlot.set(slot, actionGroupId);
	}
	const projection: PetRuntimeProjection = syntheticGroups.length === 0 && suiteGroups.length === projectedGroups.length
		&& suiteGroups.every((group, index) => group === projectedGroups[index])
		? previewData.projection
		: {
				...previewData.projection,
				actionGroups: [...suiteGroups, ...syntheticGroups],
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
 * the isolated runtime, while the material follows the group context — suite
 * groups keep their own current material, and groups without one (plus
 * synthetic slots) fall back to that template's catalog sample asset.
 */
function createTemplatePreviewGroupResolver(viewModel: ActionTemplatesViewModel) {
	return (request: ActionTemplatePreviewRequest, group: PetActionEditorActionGroup): PetActionEditorActionGroup => {
		const selected = resolveTemplate(viewModel, request.templateId);
		const playbackType = resolvePreviewPlaybackType(selected, group.slot);
		const keepsOwnSuiteMaterial = !isSyntheticTemplatePreviewGroupId(group.id)
			&& (group.materialPool.enabledMaterials.some((material) => Boolean(material.src))
				|| (group.materialPool.usesLegacySingleMaterial && Boolean(group.resolvedVisual?.src)));
		// A missing/synthetic group must use this template's catalog base asset,
		// not the aggregate preview asset that may belong to another suite group.
		const asset = selected.catalogBaseAssetSrc;
		const substituteMaterial = !keepsOwnSuiteMaterial && asset
			? createTemplatePreviewMaterial(
				`action-template-preview:${selected.id}`,
				asset,
				"示例素材",
			)
			: null;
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

function updatePhaseUi(root: HTMLElement, state: ActionPreviewSessionState<ActionTemplatePreviewRequest>, template: ActionTemplateView, group: ActionTemplateCurrentSuiteGroupView | null): void {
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
		? resolvePreviewFailurePresentation(template, state.message)
		: null;
	const title = root.querySelector<HTMLElement>("[data-action-templates-hud-title]");
	const unavailable = template.runtime.availability.status === "unavailable";
	const idleUnavailable = isIdlePreview(template, group);
	const playback = getPetActionPlaybackSemantics(resolvePreviewPlaybackType(template, resolvePreviewTargetSlot(template, group)));
	if (title) title.textContent = state.phase === "error"
		? previewFailure?.title ?? template.displayLabel
		: unavailable || idleUnavailable ? "无法播放"
		: state.phase === "idle" ? "准备播放"
		: template.displayLabel;
	const detail = root.querySelector<HTMLElement>("[data-action-templates-hud-detail]");
	if (detail) detail.textContent = state.phase === "error"
		? previewFailure?.detail ?? state.message ?? template.playback.label
		: unavailable ? template.runtime.availability.message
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
			detail: "请检查示例素材或当前套组素材是否仍可访问，必要时重新导入素材后重试。",
		};
	}
	if (rawMessage?.includes("没有可用素材") || template.previewAsset.src === null) {
		return {
			title: "素材不可用",
			detail: "请在当前动作组导入并启用素材，或确认 catalog 示例素材可访问后重试。",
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
		viewMode: options.initialViewMode ?? "all",
		stateFilter: options.initialStateFilter ?? "all",
		selectedTemplateId,
		selectedActionGroupId: options.initialActionGroupId ?? null,
		preview: { phase: "idle", request: null, lastRequest: null, message: null },
	};
	return renderPageShell(options.viewModel, state);
}

export function mountActionTemplatesPage(
	root: HTMLElement,
	options: ActionTemplatesPageMountOptions,
): () => void {
	const selectedTemplateId = normalizeTemplateId(options.viewModel, options.initialTemplateId, options.initialActionGroupId);
	const state: ActionTemplatesPageState = {
		viewMode: options.initialViewMode ?? "all",
		stateFilter: options.initialStateFilter ?? "all",
		selectedTemplateId,
		selectedActionGroupId: options.initialActionGroupId ?? null,
		preview: { phase: "idle", request: null, lastRequest: null, message: null },
	};
	root.innerHTML = renderPageShell(options.viewModel, state);
	const page = root.querySelector<HTMLElement>("[data-action-templates-page]")!;
	const previewHost = page.querySelector<HTMLElement>("[data-action-templates-preview-host]")!;
	const filterSelect = page.querySelector<HTMLSelectElement>("[data-action-templates-state-filter]");
	const filterMenu = page.querySelector<HTMLElement>("[data-action-templates-state-filter-menu]");
	const { closeSelectMenus, mountSelectMenu } = createSelectMenuController({
		menus: filterMenu ? [filterMenu] : [],
	});
	let disposed = false;
	mountSelectMenu({
		menu: filterMenu,
		select: filterSelect,
	});

	// One isolated runtime for the whole page stay. Template selection only
	// changes page state; play/stop/replay requests and the per-request
	// `resolveActionGroup` override keep the session, the preview projection
	// and the runtime dispatches consistent while switching templates.
	const getTemplate = (): ActionTemplateView => resolveTemplate(options.viewModel, state.selectedTemplateId);
	const getCurrentGroup = (): ActionTemplateCurrentSuiteGroupView | null =>
		resolveCurrentGroup(options.viewModel, state.selectedTemplateId, state.selectedActionGroupId);
	const previewRuntime = createTemplatePreviewRuntime(options.previewData, options.viewModel);
	const preview = createActionPreviewSession<ActionTemplatePreviewRequest>({
		host: previewHost,
		appearance: options.previewData.appearance,
		projection: previewRuntime.projection,
		performanceProfile: options.previewData.performanceProfile,
		label: `${resolveTemplate(options.viewModel, selectedTemplateId).displayLabel}预览`,
		isRequestPlayable: (request, group) =>
			group.slot !== "idle" && resolveTemplate(options.viewModel, request.templateId).runtime.availability.status === "available",
		resolveActionGroup: createTemplatePreviewGroupResolver(options.viewModel),
		messages: {
			unavailable: "该模板未注册到运行时或没有可用素材，无法试演",
		},
		onStateChange: (next) => {
			if (disposed) return;
			state.preview = next;
			updatePhaseUi(page, next, getTemplate(), getCurrentGroup());
		},
	});

	const updateStageLabel = (template: ActionTemplateView): void => {
		const stageLabel = `${template.displayLabel}预览`;
		previewHost.querySelector<HTMLElement>(".pet-card")?.setAttribute("aria-label", stageLabel);
		previewHost.querySelectorAll("img").forEach((image) => image.setAttribute("alt", stageLabel));
	};
	const renderRailAndDetail = (): void => {
		page.querySelector<HTMLElement>("[data-action-templates-rail]")!.innerHTML = renderTemplateList(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-rail]")!.setAttribute("aria-label", state.viewMode === "current-suite" ? "当前套组动作组列表" : "动作模板列表");
		page.querySelector<HTMLElement>("[data-action-templates-detail]")!.innerHTML = renderViewerNote(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-viewer-tags]")!.innerHTML = renderViewerTags(options.viewModel, state);
		page.querySelectorAll<HTMLButtonElement>("[data-action-templates-view]").forEach((tab) => {
			const active = tab.dataset.actionTemplatesView === state.viewMode;
			tab.classList.toggle("is-active", active);
			tab.setAttribute("aria-pressed", String(active));
		});
		const template = getTemplate();
		page.querySelector<HTMLElement>("[data-action-templates-stage-title]")!.textContent = template.displayLabel;
		updateStageLabel(template);
		updatePhaseUi(page, state.preview, template, getCurrentGroup());
	};
	const playSelectedTemplate = (): void => {
		const template = getTemplate();
		const currentGroup = getCurrentGroup();
		if (template.runtime.availability.status !== "available" || isIdlePreview(template, currentGroup)) return;
		const actionGroupId = previewRuntime.resolveActionGroupId(template, state.selectedActionGroupId);
		if (!actionGroupId) return;
		preview.play({
			id: `template:${template.id}`,
			actionGroupId,
			playbackMode: resolvePreviewPlaybackType(template, resolvePreviewTargetSlot(template, currentGroup)),
			templateId: template.id,
		});
	};
	const selectAndPlayTemplate = (): void => {
		preview.stop();
		renderRailAndDetail();
		playSelectedTemplate();
	};
	const focusSelectedRailItem = (): void => {
		const candidates = state.viewMode === "current-suite"
			? Array.from(page.querySelectorAll<HTMLButtonElement>("[data-action-templates-suite-group]"))
			: Array.from(page.querySelectorAll<HTMLButtonElement>("[data-action-templates-template]"));
		const selected = candidates.find((candidate) => state.viewMode === "current-suite"
			? candidate.dataset.actionTemplatesSuiteGroup === state.selectedActionGroupId
			: candidate.dataset.actionTemplatesTemplate === state.selectedTemplateId);
		selected?.focus({ preventScroll: true });
	};

	const handleClick = (event: Event): void => {
		if (disposed) return;
		const target = event.target instanceof Element ? event.target : null;
		const view = target?.closest<HTMLButtonElement>("[data-action-templates-view]");
		if (view) {
			closeSelectMenus();
			state.viewMode = view.dataset.actionTemplatesView as ActionTemplatesViewMode;
			renderRailAndDetail();
			return;
		}
		const filter = target?.closest<HTMLSelectElement>("[data-action-templates-state-filter]");
		if (filter) {
			state.stateFilter = filter.value as ActionTemplatesStateFilter;
			syncSelectMenuFromSelect({ menu: filterMenu, select: filterSelect });
			renderRailAndDetail();
			return;
		}
		const suiteGroupCard = target?.closest<HTMLButtonElement>("[data-action-templates-suite-group]");
		if (suiteGroupCard) {
			closeSelectMenus();
			state.selectedActionGroupId = suiteGroupCard.dataset.actionTemplatesSuiteGroup ?? null;
			const templateId = suiteGroupCard.dataset.actionTemplatesTemplate;
			if (templateId !== undefined) state.selectedTemplateId = normalizeTemplateId(options.viewModel, templateId, state.selectedActionGroupId);
			selectAndPlayTemplate();
			focusSelectedRailItem();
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
			if (isIdlePreview(getTemplate(), getCurrentGroup())) return;
			// 重播始终对着舞台当前展示的模板：同一模板重放最近一次请求，
			// 切换过模板则从当前模板重新起播，避免舞台与播放目标错位。
			const lastRequest = state.preview.lastRequest;
			if (lastRequest && lastRequest.templateId === state.selectedTemplateId) preview.replay();
			else playSelectedTemplate();
			return;
		}
		if (target?.closest("[data-action-templates-stop]")) { preview.stop(); return; }
	};

	page.addEventListener("click", handleClick);
	page.addEventListener("change", handleClick);
	state.preview = preview.getState();
	updatePhaseUi(page, state.preview, getTemplate(), getCurrentGroup());
	return () => {
		disposed = true;
		closeSelectMenus();
		page.removeEventListener("click", handleClick);
		page.removeEventListener("change", handleClick);
		preview.destroy();
	};
}

export function createActionTemplatesViewModelForPage(actionEditorModel: Parameters<typeof createActionTemplatesViewModel>[0]["actionEditorModel"]): ActionTemplatesViewModel {
	return createActionTemplatesViewModel({ actionEditorModel });
}
