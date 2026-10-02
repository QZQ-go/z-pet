import type { PetAppearanceConfig, PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetRuntimeProjection } from "../pet-app/runtime-projection";
import {
	createActionPreviewSession,
	type ActionPreviewSession,
	type ActionPreviewSessionState,
} from "../runtime/action-preview-session";
import type { PetActionEditorActionGroup, PetActionEditorStateGroupId } from "../suite/pet-action-editor-model";
import { escapeHtml } from "./rendering";
import {
	createActionTemplatesViewModel,
	 type ActionTemplateCurrentSuiteGroupView,
	type ActionTemplateView,
	type ActionTemplatesViewModel,
} from "./action-templates-view-model";
import {
	createPetActionDurationPresentation,
	formatPetActionDurationText,
	getPetActionEffectIntensityLabel,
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

interface ActionTemplatePreviewTarget {
	id: string;
	slot: PetVisualSlot;
	group: PetActionEditorActionGroup;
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
): string {
	const preferred = templateId
		? viewModel.allTemplates.find((template) => template.id === templateId)
		: undefined;
	return preferred?.id ?? viewModel.exhibitTemplates[0]?.id ?? viewModel.allTemplates[0]?.id ?? "idle-baseline";
}

function resolveTemplate(viewModel: ActionTemplatesViewModel, templateId: string): ActionTemplateView {
	return viewModel.allTemplates.find((template) => template.id === templateId)
		?? viewModel.exhibitTemplates[0]
		?? viewModel.allTemplates[0];
}

function resolveCurrentGroup(
	viewModel: ActionTemplatesViewModel,	selectedTemplateId: string,
	selectedActionGroupId: string | null,
	stateFilter: ActionTemplatesStateFilter,
): ActionTemplateCurrentSuiteGroupView | null {
	const groups = viewModel.currentSuiteGroups.filter((group) =>
		stateFilter === "all" || group.stateGroup.id === stateFilter,
	);
	if (selectedActionGroupId) {
		const selected = groups.find((group) => group.actionGroupId === selectedActionGroupId);
		if (selected) return selected;
	}
	return groups.find((group) => group.selectedTemplate.templateId === selectedTemplateId)
		?? groups[0]
		?? null;
}

function renderStateFilterOptions(filter: ActionTemplatesStateFilter): string {
	return (Object.keys(STATE_GROUP_LABELS) as ActionTemplatesStateFilter[])
		.map((id) => `<option value="${id}"${id === filter ? " selected" : ""}>${STATE_GROUP_LABELS[id]}</option>`)
		.join("");
}

function renderPlaybackBadge(template: ActionTemplateView): string {
	return `<span class="pet-ui-tag console-action-templates__tag console-action-templates__tag--${template.playbackType}">${escapeHtml(template.playback.label)}</span>`;
}

function renderTemplateCard(
	template: ActionTemplateView,
	selectedTemplateId: string,
	selectedActionGroupId: string | null,
	viewMode: ActionTemplatesViewMode,
): string {
	const selected = template.id === selectedTemplateId;
	const usage = template.currentSuiteUsage;
	const context = usage.isSelectedInCurrentSuite
		? `${usage.selectedByActionGroupIds.length} 个动作组使用`
		: "当前套组未选择";
	return `
		<button class="console-action-templates__template-card${selected ? " is-selected" : ""}" type="button"
			data-action-templates-template="${escapeHtml(template.id)}"
			aria-pressed="${selected}"
			${selectedActionGroupId && viewMode === "current-suite" ? `data-action-templates-action-group="${escapeHtml(selectedActionGroupId)}"` : ""}>
			<span class="console-action-templates__template-card-media">
				${template.previewAsset.src ? `<img src="${escapeHtml(template.previewAsset.src)}" alt="" />` : `<span class="console-action-templates__template-card-empty">无预览</span>`}
			</span>
			<span class="console-action-templates__template-card-copy">
				<span class="console-action-templates__template-card-title">${escapeHtml(template.displayLabel)}</span>
				<span class="console-action-templates__template-card-meta">${escapeHtml(template.effectComposition.summaryText)}</span>
				<span class="console-action-templates__template-card-footer">${renderPlaybackBadge(template)}<small>${escapeHtml(context)}</small></span>
			</span>
		</button>
	`.trim();
}

function resolveVisibleTemplates(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "viewMode" | "stateFilter">,
): ActionTemplateView[] {
	if (state.viewMode === "current-suite") {
		const selectedIds = new Set(
			viewModel.currentSuiteGroups
				.filter((group) => state.stateFilter === "all" || group.stateGroup.id === state.stateFilter)
				.map((group) => group.selectedTemplate.templateId)
				.filter((id): id is string => id !== null),
		);
		return viewModel.exhibitTemplates.filter((template) => selectedIds.has(template.id));
	}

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

function renderTemplateRail(
	viewModel: ActionTemplatesViewModel,
	state: Pick<ActionTemplatesPageState, "viewMode" | "stateFilter" | "selectedTemplateId" | "selectedActionGroupId">,
): string {
	const visibleTemplates = resolveVisibleTemplates(viewModel, state);
	return `
		<div class="console-action-templates__rail-header">
			<div>
				<p class="console-action-templates__eyebrow">动作模板</p>
				<strong>${state.viewMode === "all" ? "全部模板" : "当前套组"}</strong>
			</div>
			<span>${visibleTemplates.length} 个可预览</span>
		</div>
		<div class="console-action-templates__template-list" role="listbox" aria-label="动作模板">
			${visibleTemplates.length > 0
				? visibleTemplates.map((template) => renderTemplateCard(template, state.selectedTemplateId, state.selectedActionGroupId, state.viewMode)).join("")
				: `<div class="pet-ui-empty pet-ui-empty--compact console-action-templates__empty"><strong>当前套组还没有已选模板</strong><span>切换到全部模板，先浏览已注册的动作。</span></div>`}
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
	const currentGroup = resolveCurrentGroup(viewModel, template.id, state.selectedActionGroupId, state.stateFilter);
	const duration = createPetActionDurationPresentation({
		templateMotionCycleMs: template.templateMotionCycleMs,
		actionGroupStayMs: currentGroup?.duration.actionGroupStayMs,
	});
	const assetNote = template.previewAsset.isSampleAsset
		? template.previewAsset.note ?? "示例素材：不代表当前套组已保存配置。"
		: template.previewAsset.materialLabel
			? `当前套组素材 · ${template.previewAsset.materialLabel}`
			: "当前套组素材";
	const runtimeNotice = template.runtime.availability.status === "available"
		? "已注册到 runtime"
		: template.runtime.availability.message ?? "暂不可用";
	return `
		<div class="console-action-templates__detail-header">
			<div>
				<p class="console-action-templates__eyebrow">动作模板</p>
				<h2>${escapeHtml(template.displayLabel)}</h2>
				<p class="console-action-templates__description">${escapeHtml(template.description)}</p>
			</div>
			<div class="console-action-templates__detail-badges">${renderPlaybackBadge(template)}<span class="pet-ui-tag console-action-templates__tag">${escapeHtml(template.baseSlot.label ?? template.baseSlot.id)}</span></div>
		</div>
		<div class="console-action-templates__detail-section console-action-templates__detail-section--identity">
			<div class="console-action-templates__status-line"><span class="console-action-templates__status-dot${template.runtime.availability.status === "available" ? " is-ready" : " is-warning"}"></span><span>${escapeHtml(runtimeNotice)}</span></div>
			${currentGroup
				? `<div class="console-action-templates__context-row"><span>当前动作组</span><strong>${escapeHtml(currentGroup.name)}</strong><small>${escapeHtml(currentGroup.stateGroup.tag)} · ${escapeHtml(currentGroup.previewAsset.isSampleAsset ? "示例素材" : "当前套组素材")}</small></div>`
				: `<div class="console-action-templates__context-row"><span>当前套组</span><strong>未选择此模板</strong><small>可以先用示例素材预览，再回到交互蓝图配置动作组。</small></div>`}
		</div>
		<div class="console-action-templates__detail-section">
			<h3>播放语义</h3>
			<div class="console-action-templates__metric-grid">
				<div><span>播放方式</span><strong>${escapeHtml(template.playback.label)}</strong><small>${escapeHtml(template.playback.description)}</small></div>
				<div><span>模板运动周期</span><strong>${escapeHtml(duration.templateMotionCycleText)}</strong><small>这条表演本身的运动节奏</small></div>
				${duration.hasSeparatedStayDuration ? `<div><span>动作组停留</span><strong>${escapeHtml(duration.actionGroupStayText ?? "")}</strong><small>${escapeHtml(duration.note ?? "当前动作组的保持时间")}</small></div>` : ""}
			</div>
		</div>
		<div class="console-action-templates__detail-section">
			<h3>动效组成 <span>${escapeHtml(getPetActionEffectIntensityLabel(template.effectComposition.dominantIntensity))}</span></h3>
			${renderEffectComposition(template)}
			<div class="console-action-templates__property-line"><span>视觉属性</span><strong>${escapeHtml(template.effectComposition.properties.join(" · ") || "暂无")}</strong></div>
		</div>
		<div class="console-action-templates__detail-section console-action-templates__detail-section--asset">
			<h3>素材</h3>
			<div class="console-action-templates__asset-row"><span class="console-action-templates__asset-thumb">${template.previewAsset.src ? `<img src="${escapeHtml(template.previewAsset.src)}" alt="${escapeHtml(template.displayLabel)}预览素材" />` : ""}</span><span><strong>${escapeHtml(assetNote)}</strong><small>${escapeHtml(template.requiresNewArt ? "该模板建议使用更明确的新姿态素材。" : "当前展示不修改动作组素材池。")}</small></span></div>
		</div>
		${currentGroup?.returnTargetLabel ? `<div class="console-action-templates__detail-section"><h3>回落</h3><p class="console-action-templates__return-note">${escapeHtml(currentGroup.returnTargetLabel)}</p></div>` : ""}
		<details class="pet-ui-disclosure console-action-templates__technical"><summary>查看高级详情</summary><div class="console-action-templates__technical-grid"><div><span>action id</span><code>${escapeHtml(template.technical.actionId ?? "—")}</code></div><div><span>base slot</span><code>${escapeHtml(template.technical.baseSlotId ?? "—")}</code></div><div><span>motion token</span><code>${escapeHtml(template.technical.motionTokens.join(" · ") || "—")}</code></div><div><span>required duration</span><code>${escapeHtml(formatPetActionDurationText(template.technical.requiredMotionDurationMs))}</code></div></div></details>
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
				<div class="console-action-templates__view-switch" role="tablist" aria-label="模板范围">
					<button class="pet-ui-button pet-ui-button--ghost console-action-templates__view-tab${state.viewMode === "all" ? " is-active" : ""}" type="button" role="tab" aria-selected="${state.viewMode === "all"}" data-action-templates-view="all">全部模板</button>
					<button class="pet-ui-button pet-ui-button--ghost console-action-templates__view-tab${state.viewMode === "current-suite" ? " is-active" : ""}" type="button" role="tab" aria-selected="${state.viewMode === "current-suite"}" data-action-templates-view="current-suite">当前套组</button>
				</div>
				<label class="console-action-templates__filter"><span>状态组</span><select class="pet-ui-select pet-ui-select--compact" data-action-templates-state-filter aria-label="状态组筛选">${renderStateFilterOptions(state.stateFilter)}</select></label>
			</div>
			<div class="console-action-templates__workspace">
				<section class="console-action-templates__stage-column" aria-label="动作预览">
					<div class="console-action-templates__stage-head"><div><p class="console-action-templates__eyebrow">实时舞台</p><strong data-action-templates-stage-title>${escapeHtml(template.displayLabel)}</strong></div><span class="console-action-templates__phase" data-action-templates-phase-label>${state.preview.phase === "idle" ? "待命" : "动作执行"}</span></div>
					<div class="console-action-templates__stage" data-action-templates-preview-host aria-label="动作模板实时预览"></div>
					<div class="console-action-templates__hud" data-action-templates-preview-hud><span class="console-action-templates__hud-dot" aria-hidden="true"></span><strong data-action-templates-hud-title>${state.preview.phase === "idle" ? "准备播放" : escapeHtml(template.displayLabel)}</strong><span data-action-templates-hud-detail>${state.preview.phase === "idle" ? "选择模板后点击播放" : escapeHtml(template.playback.label)}</span></div>
					<div class="console-action-templates__controls" role="toolbar" aria-label="动作播放控制"><button class="pet-ui-button pet-ui-button--primary" type="button" data-action-templates-play>播放</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-replay disabled>重播</button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-templates-stop disabled>停止</button></div>
				</section>
				<aside class="console-action-templates__detail-column" aria-label="动作模板详情" data-action-templates-detail>${renderDetails(viewModel, state)}</aside>
			</div>
			<section class="console-action-templates__rail" aria-label="动作模板列表" data-action-templates-rail>${renderTemplateRail(viewModel, state)}</section>
		</section>
	`.trim();
}

function createPreviewProjection(
	previewData: ActionTemplatesPagePreviewData,
	template: ActionTemplateView,
): { projection: PetRuntimeProjection; target: ActionTemplatePreviewTarget } {
	const available = previewData.projection.actionGroups.find((group) =>
		group.slot !== "idle" && (group.materialPool.enabledMaterials.length > 0 || group.resolvedVisual?.src),
	);
	const fallback = previewData.projection.actionGroups.find((group) => group.slot !== "idle")
		?? previewData.projection.actionGroups[0];
	if (!fallback) {
		throw new Error("Action template preview requires an action group.");
	}
	const source = available ?? fallback;
	const initialAsset = template.previewAsset.src ?? source.resolvedVisual?.src ?? source.materialPool.coverMaterial?.src ?? "";
	const material = {
		id: `action-template-preview:${template.id}`,
		assetRef: null,
		src: initialAsset || null,
		enabled: Boolean(initialAsset),
		isLegacySingleMaterial: true,
		label: "预览素材",
	};
	const targetGroup: PetActionEditorActionGroup = {
		...source,
		id: "action-template-preview",
		slot: source.slot === "idle" ? "feedback-head-pat" : source.slot,
		materialPool: {
			...source.materialPool,
			usesLegacySingleMaterial: true,
			materials: [material],
			enabledMaterials: initialAsset ? [material] : [],
			coverMaterial: initialAsset ? material : null,
		},
		resolvedVisual: initialAsset ? { src: initialAsset, hitTestSrc: initialAsset, assetKey: material.id } : undefined,
		summary: {
			...source.summary,
			selectedAppliedActionId: template.id,
			runtimeSelectedAppliedActionId: template.id,
			previewAppliedActionId: template.id,
			previewTemplatePlaybackType: template.playbackType,
			previewRuntimePlaybackType: template.playbackType,
			selectedTemplatePlaybackType: template.playbackType,
			selectedTemplatePlaybackLabel: template.playback.label,
			selectedAppliedActionLabel: template.label,
			selectedAppliedActionEffectPresets: template.technical.motionTokens.join(" "),
			previewAppliedActionEffectPresets: template.technical.motionTokens.join(" "),
			requiredMotionDurationMs: template.technical.requiredMotionDurationMs,
			hasRuntimeAction: true,
		},
		editable: { ...source.editable, selectedAppliedActionId: template.id },
	};
	const projection: PetRuntimeProjection = {
		...previewData.projection,
		actionGroups: [...previewData.projection.actionGroups.filter((group) => group.id !== targetGroup.id), targetGroup],
		availableActionGroupModes: previewData.projection.availableActionGroupModes.includes(targetGroup.slot)
			? previewData.projection.availableActionGroupModes
			: [...previewData.projection.availableActionGroupModes, targetGroup.slot],
		selectedAppliedActionIds: { ...previewData.projection.selectedAppliedActionIds, [targetGroup.slot]: template.id },
	};
	return { projection, target: { id: targetGroup.id, slot: targetGroup.slot, group: targetGroup } };
}

function updatePhaseUi(root: HTMLElement, state: ActionPreviewSessionState<ActionTemplatePreviewRequest>, template: ActionTemplateView): void {
	const phaseLabel: Record<ActionPreviewSessionState["phase"], string> = {
		idle: "待命", trigger: "翻牌入场", action: "动作执行", hold: "姿态保持", fallback: "回到基础状态", error: "试演失败",
	};
	root.querySelector<HTMLElement>("[data-action-templates-page]")?.setAttribute("data-action-templates-phase", state.phase);
	const label = root.querySelector<HTMLElement>("[data-action-templates-phase-label]");
	if (label) label.textContent = phaseLabel[state.phase];
	const title = root.querySelector<HTMLElement>("[data-action-templates-hud-title]");
	if (title) title.textContent = state.phase === "idle" ? "准备播放" : state.phase === "error" ? "无法播放" : template.displayLabel;
	const detail = root.querySelector<HTMLElement>("[data-action-templates-hud-detail]");
	if (detail) detail.textContent = state.message ?? (state.phase === "idle" ? "选择模板后点击播放" : template.playback.label);
	root.querySelector<HTMLButtonElement>("[data-action-templates-stop]")!.disabled = state.request === null;
	root.querySelector<HTMLButtonElement>("[data-action-templates-replay]")!.disabled = state.lastRequest === null;
}

export function renderActionTemplatesPage(options: ActionTemplatesPageRenderOptions): string {
	const selectedTemplateId = normalizeTemplateId(options.viewModel, options.initialTemplateId);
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
	const selectedTemplateId = normalizeTemplateId(options.viewModel, options.initialTemplateId);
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
	let preview: ActionPreviewSession<ActionTemplatePreviewRequest> | null = null;
	let disposed = false;

	const getTemplate = (): ActionTemplateView => resolveTemplate(options.viewModel, state.selectedTemplateId);
	const renderRailAndDetail = (): void => {
		page.querySelector<HTMLElement>("[data-action-templates-rail]")!.innerHTML = renderTemplateRail(options.viewModel, state);
		page.querySelector<HTMLElement>("[data-action-templates-detail]")!.innerHTML = renderDetails(options.viewModel, state);
		const template = getTemplate();
		page.querySelector<HTMLElement>("[data-action-templates-stage-title]")!.textContent = template.displayLabel;
		updatePhaseUi(page, state.preview, template);
	};
	const mountPreview = (): void => {
		preview?.destroy();
		const template = getTemplate();
		const prepared = createPreviewProjection(options.previewData, template);
		preview = createActionPreviewSession<ActionTemplatePreviewRequest>({
			host: previewHost,
			appearance: options.previewData.appearance,
			projection: prepared.projection,
			label: `${template.displayLabel}预览`,
			isRequestPlayable: (_request, group) => group.materialPool.enabledMaterials.length > 0 || Boolean(group.resolvedVisual?.src),
			resolveActionGroup: (request, group) => {
				const selected = resolveTemplate(options.viewModel, request.templateId);
				const asset = selected.previewAsset.src;
				const material = {
					id: `action-template-preview:${selected.id}`,
					assetRef: null,
					src: asset,
					enabled: Boolean(asset),
					isLegacySingleMaterial: true,
					label: selected.previewAsset.isSampleAsset ? "示例素材" : "当前套组素材",
				};
				return {
					...group,
					materialPool: { ...group.materialPool, usesLegacySingleMaterial: true, materials: [material], enabledMaterials: asset ? [material] : [], coverMaterial: asset ? material : null },
					resolvedVisual: asset ? { src: asset, hitTestSrc: asset, assetKey: material.id } : group.resolvedVisual,
					summary: { ...group.summary, selectedAppliedActionId: selected.id, runtimeSelectedAppliedActionId: selected.id, previewAppliedActionId: selected.id, selectedAppliedActionLabel: selected.label, previewTemplatePlaybackType: selected.playbackType, previewRuntimePlaybackType: selected.playbackType, selectedTemplatePlaybackType: selected.playbackType, selectedTemplatePlaybackLabel: selected.playback.label, selectedAppliedActionEffectPresets: selected.technical.motionTokens.join(" "), previewAppliedActionEffectPresets: selected.technical.motionTokens.join(" "), requiredMotionDurationMs: selected.technical.requiredMotionDurationMs },
					editable: { ...group.editable, selectedAppliedActionId: selected.id },
				};
			},
			onStateChange: (next) => {
				if (disposed) return;
				state.preview = next;
				updatePhaseUi(page, next, getTemplate());
			},
		});
		state.preview = preview.getState();
		updatePhaseUi(page, state.preview, template);
	};

	const handleClick = (event: Event): void => {
		if (disposed) return;
		const target = event.target instanceof Element ? event.target : null;
		const view = target?.closest<HTMLButtonElement>("[data-action-templates-view]");
		if (view) {
			state.viewMode = view.dataset.actionTemplatesView as ActionTemplatesViewMode;
			state.selectedActionGroupId = state.viewMode === "all" ? state.selectedActionGroupId : state.selectedActionGroupId;
			renderRailAndDetail();
			return;
		}
		const filter = target?.closest<HTMLSelectElement>("[data-action-templates-state-filter]");
		if (filter) {
			state.stateFilter = filter.value as ActionTemplatesStateFilter;
			renderRailAndDetail();
			return;
		}
		const card = target?.closest<HTMLButtonElement>("[data-action-templates-template]");
		if (card) {
			state.selectedTemplateId = card.dataset.actionTemplatesTemplate ?? state.selectedTemplateId;
			state.selectedActionGroupId = card.dataset.actionTemplatesActionGroup ?? state.selectedActionGroupId;
			preview?.stop();
			mountPreview();
			renderRailAndDetail();
			return;
		}
		if (target?.closest("[data-action-templates-play]")) {
			const template = getTemplate();
			const targetGroup = createPreviewProjection(options.previewData, template).target;
			preview?.play({ id: `template:${template.id}`, actionGroupId: targetGroup.id, playbackMode: template.playbackType, templateId: template.id });
			return;
		}
		if (target?.closest("[data-action-templates-replay]")) { preview?.replay(); return; }
		if (target?.closest("[data-action-templates-stop]")) { preview?.stop(); return; }
	};

	page.addEventListener("click", handleClick);
	page.addEventListener("change", handleClick);
	mountPreview();
	return () => {
		disposed = true;
		page.removeEventListener("click", handleClick);
		page.removeEventListener("change", handleClick);
		preview?.destroy();
		preview = null;
	};
}

export function createActionTemplatesViewModelForPage(actionEditorModel: Parameters<typeof createActionTemplatesViewModel>[0]["actionEditorModel"]): ActionTemplatesViewModel {
	return createActionTemplatesViewModel({ actionEditorModel });
}
