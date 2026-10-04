import type { PetAppearanceConfig, PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetRuntimeProjection } from "../pet-app/runtime-projection";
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
	getPetActionEffectIntensityLabel,
	getPetActionPlaybackSemantics,
} from "./action-effect-presentation";

export type ActionTemplatesViewMode = "all" | "current-suite";
export type ActionTemplatesStateFilter = PetActionEditorStateGroupId | "all";

export interface ActionTemplatesPagePreviewData {
	appearance: PetAppearanceConfig;
	projection: PetRuntimeProjection;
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
	stateFilter: ActionTemplatesStateFilter,
): ActionTemplateCurrentSuiteGroupView | null {
	const groups = viewModel.currentSuiteGroups.filter((group) =>
		stateFilter === "all" || group.stateGroup.id === stateFilter,
	);
	if (selectedActionGroupId) {
		const selected = groups.find((group) => group.actionGroupId === selectedActionGroupId);
		if (selected?.selectedTemplate.templateId === selectedTemplateId) return selected;
	}
	// No arbitrary group fallback: a template the suite never selected must
	// surface the "未选择此模板" context instead of borrowing an unrelated
	// group's material, duration or return story. The selected blueprint group
	// remains available to the isolated preview resolver, but not as a false
	// details context after the user browses to another template.
	return groups.find((group) => group.selectedTemplate.templateId === selectedTemplateId) ?? null;
}

function renderStateFilterOptions(filter: ActionTemplatesStateFilter): string {
	return (Object.keys(STATE_GROUP_LABELS) as ActionTemplatesStateFilter[])
		.map((id) => `<option value="${id}"${id === filter ? " selected" : ""}>${STATE_GROUP_LABELS[id]}</option>`)
		.join("");
}

function renderPlaybackBadge(playbackType: ActionTemplateView["playbackType"]): string {
	return `<span class="pet-ui-tag console-action-templates__tag console-action-templates__tag--${playbackType}">${escapeHtml(getPetActionPlaybackSemantics(playbackType).label)}</span>`;
}

function renderTemplateCard(template: ActionTemplateView, selectedTemplateId: string): string {
	const selected = template.id === selectedTemplateId;
	const usage = template.currentSuiteUsage;
	return `
		<button class="console-action-templates__template-card${selected ? " is-selected" : ""}" type="button"
			data-action-templates-template="${escapeHtml(template.id)}"
			aria-pressed="${selected}">
			<span class="console-action-templates__template-card-media">
				${template.previewAsset.src ? `<img src="${escapeHtml(template.previewAsset.src)}" alt="" />` : `<span class="console-action-templates__template-card-empty">无预览</span>`}
			</span>
			<span class="console-action-templates__template-card-copy">
				<span class="console-action-templates__template-card-title">${escapeHtml(template.displayLabel)}</span>
				<span class="console-action-templates__template-card-footer">${renderPlaybackBadge(template.playbackType)}<small>${usage.isSelectedInCurrentSuite ? "当前套组" : "可预览"}</small></span>
			</span>
		</button>
	`.trim();
}

/**
 * “当前套组” rail entries are action groups, not filtered template cards: the
 * group's effective template stays the headline while the group name, state
 * group and material status carry the suite context. Groups without usable
 * materials keep previewing through the catalog sample asset, explicitly
 * marked so it is never mistaken for saved configuration.
 */
function renderCurrentSuiteGroupCard(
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
	return `
		<button class="console-action-templates__template-card${selected ? " is-selected" : ""}" type="button"
			data-action-templates-suite-group="${escapeHtml(group.actionGroupId)}"
			${templateId !== null ? `data-action-templates-template="${escapeHtml(templateId)}"` : ""}
			aria-pressed="${selected}">
			<span class="console-action-templates__template-card-media">
				${group.previewAsset.src ? `<img src="${escapeHtml(group.previewAsset.src)}" alt="" />` : `<span class="console-action-templates__template-card-empty">无预览</span>`}
			</span>
			<span class="console-action-templates__template-card-copy">
				<span class="console-action-templates__template-card-title">${escapeHtml(headline)}</span>
				<span class="console-action-templates__template-card-meta">${escapeHtml(group.name)}</span>
				<span class="console-action-templates__template-card-footer">${group.selectedTemplate.failureReason ? '<span class="pet-ui-tag console-action-templates__tag">不可用</span>' : group.templatePlayback.templatePlaybackType ? renderPlaybackBadge(group.templatePlayback.templatePlaybackType) : ""}<small>${escapeHtml(assetMeta)}</small></span>
			</span>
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

function renderTemplateRail(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "viewMode" | "stateFilter" | "selectedTemplateId" | "selectedActionGroupId">,
): string {
	const isCurrentSuite = state.viewMode === "current-suite";
	const visibleSuiteGroups = isCurrentSuite ? resolveVisibleSuiteGroups(viewModel, state) : [];
	const visibleTemplates = isCurrentSuite ? [] : resolveVisibleTemplates(viewModel, state);
	const emptyState = isCurrentSuite
		? `<div class="pet-ui-empty pet-ui-empty--compact console-action-templates__empty"><strong>当前套组没有匹配的动作组</strong><span>调整状态组筛选，或切换到全部模板浏览已注册的动作。</span></div>`
		: `<div class="pet-ui-empty pet-ui-empty--compact console-action-templates__empty"><strong>没有匹配的模板</strong><span>调整状态组筛选，先浏览其他已注册动作。</span></div>`;
	return `
		<div class="console-action-templates__rail-header">
			<div>
				<p class="console-action-templates__eyebrow">${isCurrentSuite ? "当前套组动作组" : "动作模板"}</p>
				<strong>${isCurrentSuite ? "当前套组" : "全部模板"}</strong>
			</div>
			<span>${isCurrentSuite ? `${visibleSuiteGroups.length} 个动作组` : `${visibleTemplates.length} 个可预览`}</span>
		</div>
		<div class="console-action-templates__template-list" role="group" aria-label="${isCurrentSuite ? "当前套组动作组" : "动作模板"}">
			${isCurrentSuite
				? (visibleSuiteGroups.length > 0
					? visibleSuiteGroups.map((group) => renderCurrentSuiteGroupCard(group, state.selectedTemplateId, state.selectedActionGroupId)).join("")
					: emptyState)
				: (visibleTemplates.length > 0
					? visibleTemplates.map((template) => renderTemplateCard(template, state.selectedTemplateId)).join("")
					: emptyState)}
		</div>
	`.trim();
}

function renderEffectComposition(template: ActionTemplateView): string {
	const composition = template.effectComposition;
	return `
		<div class="console-action-templates__effect-list">
			${composition.presets.map((preset) => `
				<div class="console-action-templates__effect-row">
					<span class="console-action-templates__effect-dot" aria-hidden="true"></span>
					<span class="console-action-templates__effect-copy"><strong>${escapeHtml(preset.summary)}</strong><small>${escapeHtml(preset.properties.join(" · "))}</small></span>
					<span class="console-action-templates__effect-intensity">${escapeHtml(preset.intensityLabel)}</span>
				</div>
			`).join("") || `<span class="console-action-templates__muted">暂无动效组成</span>`}
		</div>
	`.trim();
}

function renderDetails(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "selectedTemplateId" | "selectedActionGroupId" | "stateFilter">,
): string {
	const template = resolveTemplate(viewModel, state.selectedTemplateId);
	const missingTemplate = template.runtime.availability.reasonCode === "missing-template";
	const currentGroup = resolveCurrentGroup(viewModel, template.id, state.selectedActionGroupId, state.stateFilter);
	const duration = createPetActionDurationPresentation({
		templateMotionCycleMs: template.templateMotionCycleMs,
		actionGroupStayMs: currentGroup?.duration.actionGroupStayMs,
	});
	// When a suite group is selected, its asset view wins over the template's
	// aggregate preview asset. The latter may come from another group that uses
	// the same template and must not masquerade as this group's configuration.
	const assetView = currentGroup?.previewAsset ?? template.previewAsset;
	const assetNote = assetView.isSampleAsset
		? assetView.note ?? "示例素材：不代表当前套组已保存配置。"
		: assetView.materialLabel
			? `当前套组素材 · ${assetView.materialLabel}`
			: "当前套组素材";
	const runtimeNotice = template.runtime.availability.status === "available"
		? "已注册到 runtime"
		: template.runtime.availability.message ?? "暂不可用";
	const runtimeRepairDirection = template.runtime.availability.status === "unavailable"
		? template.runtime.availability.repairDirection
		: null;
	const handoffSummaries = [...new Set(template.technical.handoffs.map((handoff) => handoff.summary))];
	const handoffSummary = handoffSummaries.length > 0
		? handoffSummaries.join("；")
		: "暂无 handoff 记录";
	const compatibilitySummary = template.runtime.availability.status === "available"
		? "已通过 runtime motion contract"
		: `${template.runtime.availability.reasonCode}：${template.runtime.availability.message}`;
	return `
		<div class="console-action-templates__detail-header">
			<div>
				<h2>${escapeHtml(template.displayLabel)}</h2>
				<p class="console-action-templates__description">${escapeHtml(template.description)}</p>
			</div>
			<div class="console-action-templates__detail-badges">${missingTemplate ? '<span class="pet-ui-tag console-action-templates__tag">不可用</span>' : renderPlaybackBadge(template.playbackType)}<span class="pet-ui-tag console-action-templates__tag">${escapeHtml(template.baseSlot.label ?? template.baseSlot.id)}</span></div>
		</div>
		<div class="console-action-templates__detail-summary">
			<div><span>播放</span><strong>${missingTemplate ? "未知" : escapeHtml(template.playback.label)}</strong></div>
			<div><span>运动周期</span><strong>${missingTemplate ? "未知" : escapeHtml(duration.templateMotionCycleText)}</strong></div>
			<div><span>幅度</span><strong>${missingTemplate ? "未知" : escapeHtml(getPetActionEffectIntensityLabel(template.effectComposition.dominantIntensity))}</strong></div>
		</div>
		<div class="console-action-templates__detail-context">
			<span class="console-action-templates__status-dot${template.runtime.availability.status === "available" ? " is-ready" : " is-warning"}"></span>
			<span>${currentGroup ? `当前动作组 · ${escapeHtml(currentGroup.name)}` : "当前套组未选择此模板"}</span>
			<small>${escapeHtml(runtimeNotice)}</small>
		</div>
		${runtimeRepairDirection ? `<div class="console-action-templates__more-row" data-action-templates-runtime-diagnostic><span>修复方向</span><strong>${escapeHtml(runtimeRepairDirection)}</strong></div>` : ""}
		<details class="pet-ui-disclosure console-action-templates__more"><summary>查看动作信息</summary>
			<div class="console-action-templates__more-content">
				<div class="console-action-templates__more-row"><span>视觉效果</span><strong>${escapeHtml(template.effectComposition.properties.join(" · ") || "暂无")}</strong></div>
				${renderEffectComposition(template)}
				<div class="console-action-templates__asset-row"><span class="console-action-templates__asset-thumb">${assetView.src ? `<img src="${escapeHtml(assetView.src)}" alt="${escapeHtml(template.displayLabel)}预览素材" />` : ""}</span><span><strong>${escapeHtml(assetNote)}</strong><small>${escapeHtml(template.requiresNewArt ? "建议使用更明确的新姿态素材。" : "预览不会修改动作组素材池。")}</small></span></div>
				${currentGroup?.asset.repairDirection ? `<div class="console-action-templates__more-row"><span>素材修复</span><strong>${escapeHtml(currentGroup.asset.repairDirection)}</strong></div>` : ""}
				${duration.hasSeparatedStayDuration ? `<div class="console-action-templates__more-row"><span>动作组停留</span><strong>${escapeHtml(duration.actionGroupStayText ?? "")} · ${escapeHtml(duration.note ?? "")}</strong></div>` : ""}
				${currentGroup?.returnTargetLabel ? `<div class="console-action-templates__more-row"><span>回落</span><strong>${escapeHtml(currentGroup.returnTargetLabel)}</strong></div>` : ""}
				<div class="console-action-templates__more-row"><span>兼容性诊断</span><strong>${escapeHtml(compatibilitySummary)}</strong>${runtimeRepairDirection ? `<small>修复：${escapeHtml(runtimeRepairDirection)}</small>` : ""}</div>
				<div class="console-action-templates__more-row"><span>handoff</span><strong>${escapeHtml(handoffSummary)}</strong></div>
				<div class="console-action-templates__technical-grid"><div><span>action id</span><code>${escapeHtml(template.technical.actionId ?? "—")}</code></div><div><span>base-slot id</span><code>${escapeHtml(template.technical.baseSlotId ?? "—")}</code></div><div><span>motion token</span><code>${escapeHtml(template.technical.motionTokens.join(" · ") || "—")}</code></div><div><span>required duration</span><code>${escapeHtml(formatPetActionDurationText(template.technical.requiredMotionDurationMs))}</code></div></div>
			</div>
		</details>
	`.trim();
}

function renderPageShell(
	viewModel: ActionTemplatesViewModel,
	state: ActionTemplatesPageState,
): string {
	const template = resolveTemplate(viewModel, state.selectedTemplateId);
	return `
		<section class="console-action-templates" data-action-templates-page data-action-templates-phase="${escapeHtml(state.preview.phase)}">
			<div class="console-action-templates__toolbar">
				<div class="console-action-templates__toolbar-title"><span>选择一个动作，立即试演</span></div>
				<div class="console-action-templates__view-switch" role="group" aria-label="模板范围">
					<button class="pet-ui-button pet-ui-button--ghost console-action-templates__view-tab${state.viewMode === "all" ? " is-active" : ""}" type="button" aria-pressed="${state.viewMode === "all"}" data-action-templates-view="all">全部模板</button>
					<button class="pet-ui-button pet-ui-button--ghost console-action-templates__view-tab${state.viewMode === "current-suite" ? " is-active" : ""}" type="button" aria-pressed="${state.viewMode === "current-suite"}" data-action-templates-view="current-suite">当前套组</button>
				</div>
				<label class="console-action-templates__filter"><span>状态组</span><select class="pet-ui-select pet-ui-select--compact" data-action-templates-state-filter aria-label="状态组筛选">${renderStateFilterOptions(state.stateFilter)}</select></label>
			</div>
			<div class="console-action-templates__workspace">
				<section class="console-action-templates__stage-column" aria-label="动作预览">
					<div class="console-action-templates__stage-head"><div><strong data-action-templates-stage-title>${escapeHtml(template.displayLabel)}</strong><span>实时预览</span></div><span class="console-action-templates__phase" data-action-templates-phase-label aria-live="polite" aria-atomic="true">${state.preview.phase === "idle" ? "待命" : "动作执行"}</span></div>
					<div class="console-action-templates__stage" data-action-templates-preview-host aria-label="动作模板实时预览"></div>
					<div class="console-action-templates__hud" data-action-templates-preview-hud role="status" aria-live="polite" aria-atomic="true"><span class="console-action-templates__hud-dot" aria-hidden="true"></span><strong data-action-templates-hud-title>${state.preview.phase === "idle" ? "准备播放" : escapeHtml(template.displayLabel)}</strong><span data-action-templates-hud-detail>${state.preview.phase === "idle" ? "选择模板后自动播放一次" : escapeHtml(template.playback.label)}</span></div>
					<div class="console-action-templates__controls" role="toolbar" aria-label="动作播放控制"><button class="pet-ui-button pet-ui-button--primary" type="button" data-action-templates-play${template.runtime.availability.status === "available" ? "" : " disabled"}>播放</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-replay disabled>重播</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-stop disabled>停止</button></div>
				</section>
				<aside class="console-action-templates__detail-column" aria-label="动作模板详情" data-action-templates-detail>${renderDetails(viewModel, state)}</aside>
			</div>
			<section class="console-action-templates__rail" aria-label="${state.viewMode === "current-suite" ? "当前套组动作组列表" : "动作模板列表"}" data-action-templates-rail>${renderTemplateRail(viewModel, state)}</section>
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
	const suiteGroups = previewData.projection.actionGroups;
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
	const projection: PetRuntimeProjection = syntheticGroups.length === 0
		? previewData.projection
		: {
				...previewData.projection,
				actionGroups: [...suiteGroups, ...syntheticGroups],
				availableActionGroupModes: [
					...new Set([
						...previewData.projection.availableActionGroupModes,
						...syntheticGroups.map((group) => group.slot),
					]),
				],
			};
	return {
		projection,
		resolveActionGroupId: (template, preferredActionGroupId) => {
			const slot = template.baseSlot.id as PetVisualSlot;
			const preferredGroup = preferredActionGroupId
				? suiteGroups.find((group) => group.id === preferredActionGroupId && group.slot === slot)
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
		const keepsOwnSuiteMaterial = !isSyntheticTemplatePreviewGroupId(group.id)
			&& (group.materialPool.enabledMaterials.length > 0 || Boolean(group.resolvedVisual?.src));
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
				previewRuntimePlaybackType: selected.playbackType,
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

function updatePhaseUi(root: HTMLElement, state: ActionPreviewSessionState<ActionTemplatePreviewRequest>, template: ActionTemplateView): void {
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
	if (title) title.textContent = state.phase === "error"
		? previewFailure?.title ?? template.displayLabel
		: unavailable ? "无法播放"
		: state.phase === "idle" ? "准备播放"
		: template.displayLabel;
	const detail = root.querySelector<HTMLElement>("[data-action-templates-hud-detail]");
	if (detail) detail.textContent = state.phase === "error"
		? previewFailure?.detail ?? state.message ?? template.playback.label
		: unavailable ? template.runtime.availability.message
		: state.message ?? (state.phase === "idle" ? "选择模板后自动播放一次" : template.playback.label);
	root.querySelector<HTMLButtonElement>("[data-action-templates-play]")!.disabled = template.runtime.availability.status !== "available";
	root.querySelector<HTMLButtonElement>("[data-action-templates-stop]")!.disabled = state.request === null;
	root.querySelector<HTMLButtonElement>("[data-action-templates-replay]")!.disabled = state.lastRequest === null || template.runtime.availability.status !== "available";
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
	let disposed = false;

	// One isolated runtime for the whole page stay. Template selection only
	// changes page state; play/stop/replay requests and the per-request
	// `resolveActionGroup` override keep the session, the preview projection
	// and the runtime dispatches consistent while switching templates.
	const getTemplate = (): ActionTemplateView => resolveTemplate(options.viewModel, state.selectedTemplateId);
	const previewRuntime = createTemplatePreviewRuntime(options.previewData, options.viewModel);
	const preview = createActionPreviewSession<ActionTemplatePreviewRequest>({
		host: previewHost,
		appearance: options.previewData.appearance,
		projection: previewRuntime.projection,
		label: `${resolveTemplate(options.viewModel, selectedTemplateId).displayLabel}预览`,
		isRequestPlayable: (request) =>
			resolveTemplate(options.viewModel, request.templateId).runtime.availability.status === "available",
		resolveActionGroup: createTemplatePreviewGroupResolver(options.viewModel),
		messages: {
			unavailable: "该模板未注册到运行时或没有可用素材，无法试演",
		},
		onStateChange: (next) => {
			if (disposed) return;
			state.preview = next;
			updatePhaseUi(page, next, getTemplate());
		},
	});

	const updateStageLabel = (template: ActionTemplateView): void => {
		const stageLabel = `${template.displayLabel}预览`;
		previewHost.querySelector<HTMLElement>(".pet-card")?.setAttribute("aria-label", stageLabel);
		previewHost.querySelectorAll("img").forEach((image) => image.setAttribute("alt", stageLabel));
	};
	const renderRailAndDetail = (): void => {
		page.querySelector<HTMLElement>("[data-action-templates-rail]")!.innerHTML = renderTemplateRail(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-detail]")!.innerHTML = renderDetails(options.viewModel, state);
		const template = getTemplate();
		page.querySelector<HTMLElement>("[data-action-templates-stage-title]")!.textContent = template.displayLabel;
		updateStageLabel(template);
		updatePhaseUi(page, state.preview, template);
	};
	const playSelectedTemplate = (): void => {
		const template = getTemplate();
		if (template.runtime.availability.status !== "available") return;
		const actionGroupId = previewRuntime.resolveActionGroupId(template, state.selectedActionGroupId);
		if (!actionGroupId) return;
		preview.play({
			id: `template:${template.id}`,
			actionGroupId,
			playbackMode: template.playbackType,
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
			state.viewMode = view.dataset.actionTemplatesView as ActionTemplatesViewMode;
			renderRailAndDetail();
			return;
		}
		const filter = target?.closest<HTMLSelectElement>("[data-action-templates-state-filter]");
		if (filter) {
			state.stateFilter = filter.value as ActionTemplatesStateFilter;
			renderRailAndDetail();
			return;
		}
		const suiteGroupCard = target?.closest<HTMLButtonElement>("[data-action-templates-suite-group]");
		if (suiteGroupCard) {
			state.selectedActionGroupId = suiteGroupCard.dataset.actionTemplatesSuiteGroup ?? null;
			const templateId = suiteGroupCard.dataset.actionTemplatesTemplate;
			if (templateId !== undefined) state.selectedTemplateId = normalizeTemplateId(options.viewModel, templateId, state.selectedActionGroupId);
			selectAndPlayTemplate();
			focusSelectedRailItem();
			return;
		}
		const card = target?.closest<HTMLButtonElement>("[data-action-templates-template]");
		if (card) {
			state.selectedTemplateId = card.dataset.actionTemplatesTemplate ?? state.selectedTemplateId;
			state.selectedActionGroupId = null;
			selectAndPlayTemplate();
			focusSelectedRailItem();
			return;
		}
		if (target?.closest("[data-action-templates-play]")) {
			playSelectedTemplate();
			return;
		}
		if (target?.closest("[data-action-templates-replay]")) {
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
	updatePhaseUi(page, state.preview, getTemplate());
	return () => {
		disposed = true;
		page.removeEventListener("click", handleClick);
		page.removeEventListener("change", handleClick);
		preview.destroy();
	};
}

export function createActionTemplatesViewModelForPage(actionEditorModel: Parameters<typeof createActionTemplatesViewModel>[0]["actionEditorModel"]): ActionTemplatesViewModel {
	return createActionTemplatesViewModel({ actionEditorModel });
}
