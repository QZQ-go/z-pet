import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetTriggerBindings } from "../state/pet-trigger-bindings";
import {
	createDesktopPetActionEditorModel,
	type PetActionEditorStateGroupId,
	type PetActionGroupSetting,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorSuiteActionGroupInput,
} from "../suite/pet-action-editor-model";
import {
	createPetActionOrchestrationWorkflowViewModel,
	type PetActionWorkflowChain,
	type PetActionWorkflowStateGroup,
	type PetActionWorkflowTone,
	type PetActionWorkflowViewModel,
} from "../playground/pet-action-orchestration-workflow-view-model";
import { escapeHtml } from "./rendering";

export interface RenderActionWorkflowPanelOptions {
	suiteName: string;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups: PetActionEditorCreatedActionGroupInput[];
	actionGroupMaterialPools?: Parameters<typeof createDesktopPetActionEditorModel>[0]["actionGroupMaterialPools"];
	removedActionEditorActionGroupIds: string[];
	triggerBindings: PetTriggerBindings;
}

export interface MountActionWorkflowPanelInteractionsOptions {
	root: HTMLElement;
	createViewModel: () => PetActionWorkflowViewModel;
	idleImageSrc: string | null;
}

const GRAPH_WIDTH = 760;
const GRAPH_PADDING_TOP = 32;
const GRAPH_ROW_HEIGHT = 112;
const GRAPH_MIN_HEIGHT = 380;
const GRAPH_FIT_PADDING = 48;
const HUB_NODE = { x: 24, width: 180, height: 92 } as const;
const ACTION_NODE = { x: 470, width: 270, portY: 48 } as const;
const AUTO_FIT_MIN_ZOOM = 0.5;
const MANUAL_ZOOM_MIN = 0.55;
const MANUAL_ZOOM_MAX = 1.25;

function toneClass(tone: PetActionWorkflowTone): string {
	return tone === "success" || tone === "warning" || tone === "danger" || tone === "info" ? tone : "neutral";
}

export function createActionWorkflowConsoleViewModel(
	options: RenderActionWorkflowPanelOptions,
): PetActionWorkflowViewModel {
	const model = createDesktopPetActionEditorModel({
		appearanceSources: options.appearanceSources,
		actionGroupSettings: options.actionEditorActionGroupSettings,
		actionGroups: options.actionGroups,
		createdActionGroups: options.createdActionGroups,
		actionGroupMaterialPools: options.actionGroupMaterialPools,
		removedActionEditorActionGroupIds: options.removedActionEditorActionGroupIds,
	});
	return createPetActionOrchestrationWorkflowViewModel({
		suiteName: options.suiteName,
		model,
		triggerBindings: options.triggerBindings,
	});
}

function resolveDefaultStateGroupId(viewModel: PetActionWorkflowViewModel): PetActionEditorStateGroupId | null {
	if (viewModel.stateGroups.some((group) => group.id === "user-feedback")) {
		return "user-feedback";
	}
	return viewModel.stateGroups[0]?.id ?? null;
}

function graphHeightFor(chainCount: number): number {
	return Math.max(GRAPH_MIN_HEIGHT, GRAPH_PADDING_TOP * 2 + chainCount * GRAPH_ROW_HEIGHT);
}

function actionRowTop(index: number): number {
	return GRAPH_PADDING_TOP + index * GRAPH_ROW_HEIGHT;
}

function hubTopFor(graphHeight: number): number {
	return Math.round((graphHeight - HUB_NODE.height) / 2);
}

function hubPort(graphHeight: number): { x: number; y: number } {
	return { x: HUB_NODE.x + HUB_NODE.width, y: hubTopFor(graphHeight) + HUB_NODE.height / 2 };
}

function actionPort(index: number): { x: number; y: number } {
	return { x: ACTION_NODE.x, y: actionRowTop(index) + ACTION_NODE.portY };
}

function renderStatusChip(label: string, tone: PetActionWorkflowTone): string {
	return `<em class="pet-action-workflow-console__chip" data-tone="${toneClass(tone)}">${escapeHtml(label)}</em>`;
}

function renderTriggerEdge(chain: PetActionWorkflowChain, index: number, graphHeight: number): string {
	const from = hubPort(graphHeight);
	const to = actionPort(index);
	const bend = (to.x - from.x) / 2;
	const d = `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
	const classes = [
		"pet-action-workflow-console__edge",
		chain.trigger.bound ? "" : "is-unbound",
	].filter(Boolean).join(" ");
	return `<path class="${classes}" data-action-workflow-console-edge="${escapeHtml(chain.id)}" d="${d}" marker-end="url(#pet-action-workflow-console-arrow)" />`;
}

function renderTriggerEdgeLabels(group: PetActionWorkflowStateGroup, graphHeight: number): string {
	const chainIndicesByTriggerId = new Map<string, number[]>();
	group.chains.forEach((chain, index) => {
		const indices = chainIndicesByTriggerId.get(chain.trigger.id) ?? [];
		indices.push(index);
		chainIndicesByTriggerId.set(chain.trigger.id, indices);
	});

	return [...chainIndicesByTriggerId.values()].map((indices) => {
		const medianIndex = indices[Math.floor(indices.length / 2)];
		const chain = group.chains[medianIndex];
		if (medianIndex === undefined || !chain) {
			return "";
		}
		const from = hubPort(graphHeight);
		const to = actionPort(medianIndex);
		const midX = Math.round((from.x + to.x) / 2);
		const midY = Math.round((from.y + to.y) / 2);
		const unbound = chain.trigger.bound ? "" : " is-unbound";
		const title = chain.trigger.bound ? "" : ` title="未绑定动作组"`;
		return `<span class="pet-action-workflow-console__edge-label${unbound}" style="left:${midX}px;top:${midY}px"${title}>${escapeHtml(chain.trigger.name)}</span>`;
	}).join("");
}

function renderHubNode(graphHeight: number, idleImageSrc: string | null): string {
	const image = idleImageSrc
		? `<img class="pet-action-workflow-console__hub-image" src="${escapeHtml(idleImageSrc)}" alt="" />`
		: `<span class="pet-action-workflow-console__hub-image pet-action-workflow-console__hub-image--empty" aria-hidden="true"></span>`;
	return `
		<div class="pet-action-workflow-console__hub" data-action-workflow-console-hub style="left:${HUB_NODE.x}px;top:${hubTopFor(graphHeight)}px;width:${HUB_NODE.width}px;height:${HUB_NODE.height}px">
			${image}
			<div class="pet-action-workflow-console__hub-copy">
				<small>出发点</small>
				<strong>静息状态</strong>
				<span>默认回落目标</span>
			</div>
		</div>
	`.trim();
}

function renderActionNode(chain: PetActionWorkflowChain, index: number, selectedActionId: string): string {
	const action = chain.action;
	const selected = action.id === selectedActionId;
	const cover = action.coverSrc
		? `<img class="pet-action-workflow-console__node-cover" src="${escapeHtml(action.coverSrc)}" alt="" />`
		: `<span class="pet-action-workflow-console__node-cover pet-action-workflow-console__node-cover--empty" aria-hidden="true"></span>`;
	return `
		<button
			type="button"
			class="pet-action-workflow-console__node${selected ? " pet-action-workflow-console__node--selected" : ""}"
			style="left:${ACTION_NODE.x}px;top:${actionRowTop(index)}px;width:${ACTION_NODE.width}px"
			data-action-workflow-console-node="${escapeHtml(action.id)}"
			aria-pressed="${selected ? "true" : "false"}"
		>
			${cover}
			<span class="pet-action-workflow-console__node-copy">
				<strong>${escapeHtml(action.name)}</strong>
				<span>素材 ${action.materialCount} · 启用 ${action.enabledCount}</span>
				<span>${escapeHtml(action.template)} · ${escapeHtml(action.duration)}</span>
				<span class="pet-action-workflow-console__node-fallback">↩ ${escapeHtml(chain.fallback)}</span>
			</span>
			${renderStatusChip(action.statusLabel, action.tone)}
		</button>
	`.trim();
}

function renderWorkflowCanvas(
	group: PetActionWorkflowStateGroup,
	selectedActionId: string,
	idleImageSrc: string | null,
): string {
	const graphHeight = graphHeightFor(group.chains.length);
	return `
		<div class="pet-action-workflow-console__canvas" data-action-workflow-console-canvas>
			<div class="pet-action-workflow-console__canvas-toolbar">
				<span><strong>${escapeHtml(group.navLabel)}</strong><small>1 个出发点 · ${group.chains.length} 条触发线路</small></span>
				<div class="pet-action-workflow-console__canvas-tools" role="toolbar" aria-label="画布工具">
					<button type="button" title="缩小画布" aria-label="缩小画布" data-action-workflow-console-zoom-out>−</button>
					<span data-action-workflow-console-zoom>100%</span>
					<button type="button" title="放大画布" aria-label="放大画布" data-action-workflow-console-zoom-in>+</button>
					<button type="button" title="自适应画布" aria-label="自适应画布" data-action-workflow-console-zoom-reset>自适应</button>
				</div>
			</div>
			<div class="pet-action-workflow-console__graph-viewport" data-action-workflow-console-graph-viewport>
				<div class="pet-action-workflow-console__graph-size" data-action-workflow-console-graph-size style="width:${GRAPH_WIDTH}px;height:${graphHeight}px">
					<div class="pet-action-workflow-console__graph" data-action-workflow-console-graph style="width:${GRAPH_WIDTH}px;height:${graphHeight}px">
						<svg class="pet-action-workflow-console__graph-edges" viewBox="0 0 ${GRAPH_WIDTH} ${graphHeight}" style="width:${GRAPH_WIDTH}px;height:${graphHeight}px" aria-label="${escapeHtml(group.navLabel)}触发线路">
							<defs><marker id="pet-action-workflow-console-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 z" /></marker></defs>
							${group.chains.map((chain, index) => renderTriggerEdge(chain, index, graphHeight)).join("")}
						</svg>
						${renderTriggerEdgeLabels(group, graphHeight)}
						${renderHubNode(graphHeight, idleImageSrc)}
						${group.chains.map((chain, index) => renderActionNode(chain, index, selectedActionId)).join("")}
					</div>
				</div>
			</div>
		</div>
	`.trim();
}

function renderInspectorMaterialRows(chain: PetActionWorkflowChain): string {
	if (chain.action.materials.length === 0) {
		const message = chain.trigger.bound
			? "暂无动作素材，可在动作素材页补充。"
			: "该触发尚未绑定动作组。";
		return `<li class="pet-ui-list-row pet-action-workflow-console__material-row">
			<span class="pet-ui-list-row__copy">
				<span class="pet-ui-list-row__title">${chain.trigger.bound ? "暂无动作素材" : "未绑定动作组"}</span>
				<span class="pet-ui-list-row__meta">${message}</span>
			</span>
		</li>`;
	}
	return chain.action.materials.map((material) => `
		<li class="pet-ui-list-row pet-action-workflow-console__material-row">
			<span class="pet-ui-list-row__copy">
				<span class="pet-ui-list-row__title">${escapeHtml(material.name)}</span>
			</span>
			<span class="pet-ui-list-row__value">${material.enabled ? "已启用" : "已禁用"}</span>
		</li>
	`.trim()).join("");
}

function renderWorkflowInspector(group: PetActionWorkflowStateGroup, chain: PetActionWorkflowChain): string {
	const action = chain.action;
	return `
		<aside class="pet-action-workflow-console__inspector" data-action-workflow-console-inspector>
			<header class="pet-action-workflow-console__inspector-header">
				<div>
					<p class="pet-action-workflow-console__inspector-kicker">${escapeHtml(group.navLabel)} · 动作组</p>
					<h3>${escapeHtml(action.name)}</h3>
				</div>
				${renderStatusChip(action.statusLabel, action.tone)}
			</header>
			<div class="pet-action-workflow-console__inspector-body">
				<section class="pet-action-workflow-console__inspector-section" aria-label="触发摘要">
					<h4>触发摘要</h4>
					<ul class="pet-action-workflow-console__summary-rows">
						<li class="pet-ui-list-row">
							<span class="pet-ui-list-row__copy">
								<span class="pet-ui-list-row__title">触发入口</span>
								<span class="pet-ui-list-row__meta">${escapeHtml(chain.trigger.source)}</span>
							</span>
							<span class="pet-ui-list-row__value">${escapeHtml(chain.trigger.name)}</span>
						</li>
						<li class="pet-ui-list-row">
							<span class="pet-ui-list-row__copy">
								<span class="pet-ui-list-row__title">回落目标</span>
							</span>
							<span class="pet-ui-list-row__value">${escapeHtml(chain.fallback)}</span>
						</li>
					</ul>
				</section>
				<section class="pet-action-workflow-console__inspector-section" aria-label="动作素材">
					<h4>动作素材 · ${action.enabledCount} / ${action.materialCount} 启用</h4>
					<ul class="pet-action-workflow-console__material-list">
						${renderInspectorMaterialRows(chain)}
					</ul>
				</section>
				<section class="pet-action-workflow-console__inspector-section" aria-label="行为参数">
					<h4>行为参数</h4>
					<label class="pet-ui-field">
						<div class="pet-ui-field__header">
							<span class="pet-ui-field__title">动作模板</span>
						</div>
						<select class="pet-ui-select" disabled>
							<option>${escapeHtml(action.template)}</option>
						</select>
					</label>
					<label class="pet-ui-field">
						<div class="pet-ui-field__header">
							<span class="pet-ui-field__title">时长</span>
						</div>
						<input class="pet-ui-text-input" value="${escapeHtml(action.duration)}" readonly />
					</label>
				</section>
			</div>
			<footer class="pet-action-workflow-console__inspector-footer">
				<a class="pet-ui-button pet-ui-button--ghost pet-console-button" href="?view=console&section=action-editor">在动作编辑中调整</a>
			</footer>
		</aside>
	`.trim();
}

export function renderActionWorkflowPanel(options: RenderActionWorkflowPanelOptions): string {
	const viewModel = createActionWorkflowConsoleViewModel(options);
	const activeGroupId = resolveDefaultStateGroupId(viewModel);
	const activeGroup = viewModel.stateGroups.find((group) => group.id === activeGroupId) ?? null;
	const selectedActionId = activeGroup?.chains[0]?.action.id ?? "";

	if (!activeGroup) {
		return `
			<section class="pet-action-workflow-console" data-action-workflow-console-root>
				<p class="pet-action-workflow-console__empty">当前套组暂无可投影的动作线路。</p>
			</section>
		`.trim();
	}

	return `
		<section class="pet-action-workflow-console" data-action-workflow-console-root>
			<div class="pet-action-workflow-console__toolbar">
				<div class="pet-action-workflow-console__tabs" aria-label="动作状态组">
					${viewModel.stateGroups.map((group) => `
						<button
							type="button"
							class="pet-action-workflow-console__tab${group.id === activeGroup.id ? " is-active" : ""}"
							data-action-workflow-console-tab="${escapeHtml(group.id)}"
							aria-pressed="${group.id === activeGroup.id ? "true" : "false"}"
						><span>${escapeHtml(group.navLabel)}</span><small>${group.chains.length} 条线路</small></button>
					`.trim()).join("")}
				</div>
				<div class="pet-action-workflow-console__toolbar-actions">
					<a class="pet-ui-button pet-ui-button--ghost pet-console-button" href="?view=playground&demo=action-orchestration-workflow&frame=standalone">交互蓝图</a>
					<a class="pet-ui-button pet-ui-button--ghost pet-console-button" href="?view=console&section=action-editor">进入动作编辑</a>
				</div>
			</div>
			<div class="pet-action-workflow-console__workspace">
				<div class="pet-action-workflow-console__canvas-host" data-action-workflow-console-canvas-host>
					${renderWorkflowCanvas(activeGroup, selectedActionId, options.appearanceSources.idle ?? null)}
				</div>
				<div class="pet-action-workflow-console__inspector-host" data-action-workflow-console-inspector-host>
					${renderWorkflowInspector(activeGroup, activeGroup.chains[0])}
				</div>
			</div>
		</section>
	`.trim();
}

export function mountActionWorkflowPanelInteractions({
	root,
	createViewModel,
	idleImageSrc,
}: MountActionWorkflowPanelInteractionsOptions): () => void {
	const host = root.querySelector<HTMLElement>("[data-action-workflow-console-root]");
	if (!host) {
		return () => {};
	}
	const viewModel = createViewModel();
	const defaultGroupId = resolveDefaultStateGroupId(viewModel);
	if (!defaultGroupId) {
		return () => {};
	}
	const canvasHost = host.querySelector<HTMLElement>("[data-action-workflow-console-canvas-host]");
	const inspectorHost = host.querySelector<HTMLElement>("[data-action-workflow-console-inspector-host]");
	if (!canvasHost || !inspectorHost) {
		return () => {};
	}

	let activeGroupId: PetActionEditorStateGroupId = defaultGroupId;
	let zoom = 1;
	let autoFitZoom = true;
	const currentGroup = (): PetActionWorkflowStateGroup =>
		viewModel.stateGroups.find((group) => group.id === activeGroupId) ?? viewModel.stateGroups[0];
	let selectedActionId = currentGroup().chains[0]?.action.id ?? "";

	const currentChain = (): PetActionWorkflowChain =>
		currentGroup().chains.find((chain) => chain.action.id === selectedActionId) ?? currentGroup().chains[0];

	const resolveEffectiveZoom = (): number => {
		if (!autoFitZoom) {
			return zoom;
		}
		const viewport = canvasHost.querySelector<HTMLElement>("[data-action-workflow-console-graph-viewport]");
		const available = viewport ? viewport.clientWidth - GRAPH_FIT_PADDING : 0;
		if (!available || available <= 0) {
			return zoom;
		}
		return Math.min(1, Math.max(AUTO_FIT_MIN_ZOOM, Math.floor((available / GRAPH_WIDTH) * 100) / 100));
	};

	const applyZoom = (): void => {
		const effectiveZoom = resolveEffectiveZoom();
		const size = canvasHost.querySelector<HTMLElement>("[data-action-workflow-console-graph-size]");
		const graph = canvasHost.querySelector<HTMLElement>("[data-action-workflow-console-graph]");
		const label = canvasHost.querySelector<HTMLElement>("[data-action-workflow-console-zoom]");
		if (!size || !graph || !label) {
			return;
		}
		const graphWidth = Number.parseFloat(graph.style.width) || GRAPH_WIDTH;
		const graphHeight = Number.parseFloat(graph.style.height) || GRAPH_MIN_HEIGHT;
		size.style.width = `${graphWidth * effectiveZoom}px`;
		size.style.height = `${graphHeight * effectiveZoom}px`;
		graph.style.transform = `scale(${effectiveZoom})`;
		label.textContent = `${Math.round(effectiveZoom * 100)}%`;
	};

	const renderCanvas = (): void => {
		const viewport = canvasHost.querySelector<HTMLElement>("[data-action-workflow-console-graph-viewport]");
		const scrollLeft = viewport?.scrollLeft ?? 0;
		const scrollTop = viewport?.scrollTop ?? 0;
		const focusedNode = document.activeElement instanceof HTMLElement && canvasHost.contains(document.activeElement)
			? document.activeElement.dataset.actionWorkflowConsoleNode ?? null
			: null;
		canvasHost.innerHTML = renderWorkflowCanvas(currentGroup(), selectedActionId, idleImageSrc);
		applyZoom();
		const nextViewport = canvasHost.querySelector<HTMLElement>("[data-action-workflow-console-graph-viewport]");
		if (nextViewport) {
			nextViewport.scrollLeft = scrollLeft;
			nextViewport.scrollTop = scrollTop;
		}
		if (focusedNode) {
			canvasHost.querySelector<HTMLElement>(`[data-action-workflow-console-node="${focusedNode}"]`)?.focus({ preventScroll: true });
		}
	};

	const renderInspector = (): void => {
		inspectorHost.innerHTML = renderWorkflowInspector(currentGroup(), currentChain());
	};

	const syncTabs = (): void => {
		for (const tab of host.querySelectorAll<HTMLElement>("[data-action-workflow-console-tab]")) {
			const isActive = tab.dataset.actionWorkflowConsoleTab === activeGroupId;
			tab.classList.toggle("is-active", isActive);
			tab.setAttribute("aria-pressed", String(isActive));
		}
	};

	const handleClick = (event: Event): void => {
		const control = event.target instanceof Element
			? event.target.closest<HTMLElement>("[data-action-workflow-console-tab], [data-action-workflow-console-node], [data-action-workflow-console-zoom-in], [data-action-workflow-console-zoom-out], [data-action-workflow-console-zoom-reset]")
			: null;
		if (!control || !host.contains(control)) {
			return;
		}

		if (control.dataset.actionWorkflowConsoleTab) {
			const nextGroupId = control.dataset.actionWorkflowConsoleTab as PetActionEditorStateGroupId;
			if (nextGroupId === activeGroupId) {
				return;
			}
			activeGroupId = nextGroupId;
			selectedActionId = currentGroup().chains[0]?.action.id ?? "";
			syncTabs();
			renderCanvas();
			renderInspector();
			return;
		}

		if (control.dataset.actionWorkflowConsoleNode) {
			if (control.dataset.actionWorkflowConsoleNode === selectedActionId) {
				return;
			}
			selectedActionId = control.dataset.actionWorkflowConsoleNode;
			renderCanvas();
			renderInspector();
			return;
		}

		if ("actionWorkflowConsoleZoomIn" in control.dataset) {
			zoom = Math.min(MANUAL_ZOOM_MAX, Math.round((resolveEffectiveZoom() + 0.1) * 10) / 10);
			autoFitZoom = false;
			applyZoom();
			return;
		}

		if ("actionWorkflowConsoleZoomOut" in control.dataset) {
			zoom = Math.max(MANUAL_ZOOM_MIN, Math.round((resolveEffectiveZoom() - 0.1) * 10) / 10);
			autoFitZoom = false;
			applyZoom();
			return;
		}

		if ("actionWorkflowConsoleZoomReset" in control.dataset) {
			zoom = 1;
			autoFitZoom = true;
			applyZoom();
		}
	};

	const handleResize = (): void => {
		if (autoFitZoom) {
			applyZoom();
		}
	};

	host.addEventListener("click", handleClick);
	const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(handleResize);
	resizeObserver?.observe(canvasHost);
	if (!resizeObserver) {
		window.addEventListener("resize", handleResize);
	}
	applyZoom();

	return () => {
		host.removeEventListener("click", handleClick);
		resizeObserver?.disconnect();
		if (!resizeObserver) {
			window.removeEventListener("resize", handleResize);
		}
	};
}
