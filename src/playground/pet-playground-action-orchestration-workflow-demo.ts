import {
	createActionWorkflowPreviewData,
	mountActionWorkflowPreview,
	WORKFLOW_PREVIEW_PHASE_LABELS,
	type WorkflowPreviewPhase,
	type WorkflowPreviewState,
} from './pet-action-workflow-preview';
import type { PetActionEditorStateGroupId } from '../suite/pet-action-editor-model';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';
import {
	type PetActionWorkflowChain,
	type PetActionWorkflowStateGroup,
	type PetActionWorkflowTone,
} from './pet-action-orchestration-workflow-view-model';

const ACTION_WORKFLOW_DATA = createActionWorkflowPreviewData();
export type ActionWorkflowWorkspaceData = ReturnType<typeof createActionWorkflowPreviewData>;
export const ACTION_WORKFLOW_NAVIGATE_EVENT = 'pet-action-workflow:navigate-editor';

export interface ActionWorkflowWorkspaceState {
	stateGroupId: PetActionEditorStateGroupId | null;
	selectedActionGroupId: string | null;
	zoom: number;
	autoFitZoom: boolean;
	canvasScrollLeft: number;
	canvasScrollTop: number;
	inspectorScrollTop: number;
}

export function createDefaultActionWorkflowWorkspaceState(): ActionWorkflowWorkspaceState {
	return {
		stateGroupId: null,
		selectedActionGroupId: null,
		zoom: 1,
		autoFitZoom: true,
		canvasScrollLeft: 0,
		canvasScrollTop: 0,
		inspectorScrollTop: 0,
	};
}

function resolveDefaultStateGroupId(viewModel: ActionWorkflowWorkspaceData['viewModel']): PetActionEditorStateGroupId {
	return viewModel.stateGroups.some((group) => group.id === 'user-feedback')
		? 'user-feedback'
		: (viewModel.stateGroups[0]?.id ?? 'idle');
}

function resolveWorkspaceSelection(
	data: ActionWorkflowWorkspaceData,
	state: ActionWorkflowWorkspaceState,
): { stateGroupId: PetActionEditorStateGroupId; selectedActionGroupId: string } {
	const fallbackStateGroupId = resolveDefaultStateGroupId(data.viewModel);
	const group = data.viewModel.stateGroups.find(
		(candidate) => candidate.id === state.stateGroupId,
	) ?? data.viewModel.stateGroups.find(
		(candidate) => candidate.id === fallbackStateGroupId,
	) ?? data.viewModel.stateGroups[0];
	const selectedActionGroupId = group?.chains.some(
		(chain) => chain.action.id === state.selectedActionGroupId,
	)
		? state.selectedActionGroupId ?? ''
		: group?.chains[0]?.action.id ?? '';

	return {
		stateGroupId: group?.id ?? fallbackStateGroupId,
		selectedActionGroupId,
	};
}

function renderWorkflowChip(label: string, tone: PetActionWorkflowTone = 'neutral'): string {
	return `<span class="pet-ui-tag pet-action-workflow__chip" data-tone="${tone}">${label}</span>`;
}

function renderActionNodeCover(coverSrc: string | null, name: string): string {
	if (coverSrc) {
		return `<img class="pet-action-workflow__node-cover" src="${coverSrc}" alt="${name}封面" />`;
	}

	return `<span class="pet-action-workflow__node-cover pet-action-workflow__node-cover--empty" aria-hidden="true"></span>`;
}

function renderActionNode(chain: WorkflowChain, selectedNodeId: string, current: boolean): string {
	const action = chain.action;
	const selected = action.id === selectedNodeId;
	return `
		<button
			class="pet-action-workflow__node pet-action-workflow__node--action${selected ? ' pet-action-workflow__node--selected' : ''}"
			type="button"
			data-action-workflow-node="${action.id}"
			data-action-workflow-node-kind="action"
			data-action-workflow-node-status="${action.statusLabel}"
			aria-pressed="${selected ? 'true' : 'false'}"
			aria-current="${current}"
		>
			${renderActionNodeCover(action.coverSrc, action.name)}
			<span class="pet-action-workflow__node-copy">
				<span class="pet-action-workflow__node-kicker">动作组</span>
				<strong class="pet-action-workflow__node-title">${action.name}</strong>
				<span class="pet-action-workflow__node-meta">素材 ${action.materialCount} · 启用 ${action.enabledCount}</span>
				<span class="pet-action-workflow__node-meta">${action.template} · ${action.duration}</span>
				<span class="pet-action-workflow__node-meta pet-action-workflow__node-fallback" data-action-workflow-node-fallback>↩ ${chain.fallback}</span>
				${renderWorkflowChip(action.statusLabel, action.tone)}
			</span>
		</button>
	`;
}

type WorkflowPhase = WorkflowPreviewPhase;

const GRAPH_WIDTH = 900;
const GRAPH_PADDING_TOP = 36;
const GRAPH_ROW_HEIGHT = 132;
const HUB_NODE = { x: 44, width: 240, height: 112 } as const;
const ACTION_NODE = { x: 600, width: 280, portY: 56 } as const;
const GRAPH_FIT_PADDING = 40;

function graphHeightFor(chainCount: number): number {
	return Math.max(430, GRAPH_PADDING_TOP * 2 + chainCount * GRAPH_ROW_HEIGHT);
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

function canPreviewChain(data: ActionWorkflowWorkspaceData, chain: WorkflowChain): boolean {
	return chain.trigger.bound && chain.action.enabledCount > 0
		&& data.projection.actionGroups.some((group) => group.id === chain.action.id);
}

function renderTriggerEdge(data: ActionWorkflowWorkspaceData, chain: WorkflowChain, index: number, graphHeight: number, active: boolean, phase: WorkflowPhase): string {
	const from = hubPort(graphHeight);
	const to = actionPort(index);
	const bend = (to.x - from.x) / 2;
	const classes = [
		'pet-action-workflow__graph-edge',
		active && phase !== 'idle' ? 'is-active' : '',
		canPreviewChain(data, chain) ? '' : 'is-unbound',
	].filter(Boolean).join(' ');
	const d = `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
	return `<path class="${classes}" data-action-workflow-edge="${chain.id}" data-action-workflow-edge-kind="trigger" d="${d}" />${canPreviewChain(data, chain) ? `<path class="pet-action-workflow__graph-edge-hit" data-action-workflow-edge-trigger-chain="${chain.id}" d="${d}" aria-hidden="true" />` : ''}`;
}

function renderReturnEdge(chain: WorkflowChain, index: number, graphHeight: number, phase: WorkflowPhase): string {
	const from = actionPort(index);
	const to = hubPort(graphHeight);
	const bend = (from.x - to.x) / 2;
	const bulge = 96;
	const classes = [
		'pet-action-workflow__graph-edge',
		'pet-action-workflow__graph-edge--return',
		phase === 'fallback' ? 'is-active' : '',
	].filter(Boolean).join(' ');
	return `<path class="${classes}" data-action-workflow-edge="${chain.id}" data-action-workflow-edge-kind="fallback" d="M ${from.x} ${from.y} C ${from.x - bend} ${from.y + bulge}, ${to.x + bend} ${to.y + bulge}, ${to.x} ${to.y}" />`;
}

function renderTriggerEdgeLabels(data: ActionWorkflowWorkspaceData, group: WorkflowStateGroup, graphHeight: number): string {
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
			return '';
		}
		const from = hubPort(graphHeight);
		const to = actionPort(medianIndex);
		const midX = (from.x + to.x) / 2;
		const midY = (from.y + to.y) / 2;
		return canPreviewChain(data, chain)
				? `<button type="button" class="pet-action-workflow__edge-label" style="left: ${midX}px; top: ${midY}px" data-action-workflow-edge-trigger="${chain.trigger.id}" data-action-workflow-edge-trigger-chain="${chain.id}" aria-label="触发${chain.action.name}">${chain.trigger.name}</button>`
				: `<button type="button" class="pet-action-workflow__edge-label is-unbound" style="left: ${midX}px; top: ${midY}px" data-action-workflow-edge-trigger="${chain.trigger.id}" data-action-workflow-edge-unavailable="${chain.id}" aria-label="${chain.trigger.bound ? '没有可用动作素材' : '未绑定动作组'}：${chain.trigger.name}">${chain.trigger.name}</button>`;
	}).join('');
}

function renderHubNode(graphHeight: number, current: boolean): string {
	return `
		<div class="pet-action-workflow__graph-node pet-action-workflow__graph-node--hub${current ? ' is-active' : ''}" style="left: ${HUB_NODE.x}px; top: ${hubTopFor(graphHeight)}px; width: ${HUB_NODE.width}px; height: ${HUB_NODE.height}px">
			<div class="pet-action-workflow__hub" data-action-workflow-hub data-action-workflow-node-kind="hub" aria-current="${current}">
				<span class="pet-action-workflow__node-kicker">出发点 · 状态锚点</span>
				<strong class="pet-action-workflow__node-title">静息状态</strong>
				<span class="pet-action-workflow__hub-phase">默认回落目标</span>
			</div>
		</div>
	`;
}

function renderGraphCanvas(data: ActionWorkflowWorkspaceData, group: WorkflowStateGroup, selectedNodeId: string, activeChainIndex: number, phase: WorkflowPhase, zoom: number, settledChainId: string | null = null): string {
	const graphHeight = graphHeightFor(group.chains.length);
	return `
		<div class="pet-action-workflow__canvas" data-action-workflow-canvas>
			<div class="pet-action-workflow__canvas-toolbar">
				<div class="pet-action-workflow__canvas-toolbar-context" data-action-workflow-tab-bar>
					<nav class="pet-action-workflow__state-nav" data-action-workflow-state-navigation>
						<label class="pet-action-workflow__state-picker">
							<span class="pet-action-workflow__state-picker-label">状态组</span>
							<select class="pet-ui-select" data-action-workflow-state-select aria-label="状态组">
								${data.viewModel.stateGroups.map((state) => `
									<option value="${state.id}"${state.id === group.id ? ' selected' : ''}>${state.navLabel}</option>
								`).join('')}
										</select>
									</label>
									</nav>
				</div>
				<div class="pet-action-workflow__canvas-tools" role="toolbar" aria-label="画布工具">
					<button type="button" class="pet-action-workflow__assets-overview" title="查看动作素材总览" data-action-workflow-open-assets-overview>素材总览</button>
					${group.id !== 'idle' ? '<button type="button" class="pet-action-workflow__create-action" title="新增动作" aria-label="新增动作" data-action-workflow-create-action>+ 新增动作</button>' : ''}
					<button type="button" title="缩小画布" aria-label="缩小画布" data-action-workflow-zoom-out>−</button>
					<span data-action-workflow-zoom>${Math.round(zoom * 100)}%</span>
					<button type="button" title="放大画布" aria-label="放大画布" data-action-workflow-zoom-in>+</button>
					<button type="button" title="重置画布" aria-label="重置画布" data-action-workflow-zoom-reset>重置</button>
				</div>
			</div>
			<div class="pet-action-workflow__graph-viewport" data-action-workflow-graph-viewport>
				<div class="pet-action-workflow__graph-size" style="width: ${GRAPH_WIDTH * zoom}px; height: ${graphHeight * zoom}px">
				<div class="pet-action-workflow__graph" data-action-workflow-graph style="width: ${GRAPH_WIDTH}px; height: ${graphHeight}px; transform: scale(${zoom});">
					<svg class="pet-action-workflow__graph-edges" viewBox="0 0 ${GRAPH_WIDTH} ${graphHeight}" style="width: ${GRAPH_WIDTH}px; height: ${graphHeight}px" aria-label="触发线路">
						<defs>
							<marker id="pet-action-workflow-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 z" /></marker>
							<marker id="pet-action-workflow-arrow-accent" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path class="pet-action-workflow__graph-arrow-accent" d="M 0 0 L 7 3.5 L 0 7 z" /></marker>
						</defs>
						${group.chains.map((chain, index) => {
							const active = index === activeChainIndex;
							return `${renderTriggerEdge(data, chain, index, graphHeight, active, phase)}${active ? renderReturnEdge(chain, index, graphHeight, phase) : ''}`;
						}).join('')}
					</svg>
					${renderTriggerEdgeLabels(data, group, graphHeight)}
					${renderHubNode(graphHeight, phase !== 'error' && settledChainId === null)}
					${group.chains.map((chain, index) => {
						const active = index === activeChainIndex;
						const current = phase !== 'error' && chain.id === settledChainId;
						return `
							<div class="pet-action-workflow__graph-chain${active ? ' is-active' : ''}" data-action-workflow-chain="${chain.id}" data-action-workflow-phase="${active ? phase : 'idle'}">
								<div class="pet-action-workflow__graph-node pet-action-workflow__graph-node--action${current ? ' is-active' : ''}" style="left: ${ACTION_NODE.x}px; top: ${actionRowTop(index)}px; width: ${ACTION_NODE.width}px">${renderActionNode(chain, selectedNodeId, current)}</div>
							</div>
						`;
					}).join('')}
				</div>
				</div>
			</div>
		</div>
	`;
}

function renderRuntimePreview(): string {
	return `
		<section class="pet-action-workflow__live-preview" data-action-workflow-runtime data-action-workflow-runtime-phase="idle" aria-label="桌宠试演">
			<header class="pet-action-workflow__live-header">
				<h3>实时预览</h3>
				<div class="pet-action-workflow__live-tools" role="toolbar" aria-label="试演控制">
					<button type="button" class="pet-ui-icon-button" title="重播上次线路" aria-label="重播上次线路" data-action-workflow-replay disabled><span aria-hidden="true">↻</span></button>
					<button type="button" class="pet-ui-icon-button" title="停止试演" aria-label="停止试演" data-action-workflow-stop disabled><span aria-hidden="true">■</span></button>
				</div>
			</header>
			<div class="pet-action-workflow__live-stage" data-action-workflow-runtime-pet></div>
			<div class="pet-action-workflow__live-status" role="status" aria-live="polite">
				<span class="pet-action-workflow__live-phase" data-action-workflow-live-phase>静息</span>
				<strong data-action-workflow-runtime-action>静息状态</strong>
				<span data-action-workflow-live-detail>待命</span>
			</div>
		</section>
	`;
}

function renderRouteOverview(data: ActionWorkflowWorkspaceData, currentGroupId: PetActionEditorStateGroupId): string {
	return `
		<section class="pet-action-workflow__route-overview" data-action-workflow-route-overview>
			<div class="pet-action-workflow__route-overview-header"><div><p class="pet-action-workflow__kicker">线路总览</p><strong>所有状态组的动作去向</strong></div><span>点击线路切换局部画布</span></div>
			<div class="pet-action-workflow__route-map">
				${data.viewModel.stateGroups.map((state) => `
					<button class="pet-action-workflow__route-lane${state.id === currentGroupId ? ' is-current' : ''}" type="button" data-action-workflow-route-state="${state.id}">
						<span class="pet-action-workflow__route-state"><i aria-hidden="true"></i>${state.navLabel}</span>
						<span class="pet-action-workflow__route-actions">${state.chains.slice(0, 3).map((chain) => `<em>${chain.action.name}</em>`).join('')}${state.chains.length > 3 ? `<small>+${state.chains.length - 3}</small>` : ''}</span>
						<span class="pet-action-workflow__route-fallback"><b aria-hidden="true">↘</b>${state.chains[0]?.fallback ?? '—'}</span>
					</button>
				`).join('')}
			</div>
		</section>
	`;
}

function renderInspectorMaterialRow(material: { name: string; enabled: boolean }): string {
	return `
		<li class="pet-ui-list-row pet-action-workflow__material-row">
			<span class="pet-ui-list-row__copy">
				<span class="pet-ui-list-row__title">${material.name}</span>
			</span>
			<span class="pet-ui-list-row__value">${material.enabled ? '已启用' : '已禁用'}</span>
		</li>
	`;
}

function renderInspectorEmptyMaterials(): string {
	return `<li class="pet-ui-list-row pet-action-workflow__material-row">
		<span class="pet-ui-list-row__copy">
			<span class="pet-ui-list-row__title">暂无动作素材</span>
			<span class="pet-ui-list-row__meta">在动作素材页补充后，此处会同步显示。</span>
		</span>
	</li>`;
}

function renderInspector(group: WorkflowStateGroup, chain: WorkflowChain, selectedNodeId: string): string {
	const action = chain.action;
	const isSelectedAction = action.id === selectedNodeId;
	const selectedNode = isSelectedAction ? 'action' : chain.trigger.id === selectedNodeId ? 'trigger' : 'fallback';
	const isEditableAction = !action.id.startsWith('unbound-');
	const isUnavailableAction = action.statusLabel === '未绑定' || action.statusLabel === '无素材';

	return `
		<aside class="pet-action-workflow__inspector" data-action-workflow-inspector data-action-workflow-selected="${selectedNode}">
			<header class="pet-action-workflow__inspector-header">
				<div>
					<p class="pet-action-workflow__kicker">Inspector · ${group.navLabel}</p>
					<h3>${action.name}</h3>
				</div>
				<div class="pet-action-workflow__inspector-chips">
					${renderWorkflowChip(action.statusLabel, action.tone)}
				</div>
			</header>
			<section class="pet-action-workflow__inspector-section" aria-label="触发摘要">
				<h4>触发摘要</h4>
				<ul class="pet-action-workflow__summary-rows">
					<li class="pet-ui-list-row">
						<span class="pet-ui-list-row__copy">
							<span class="pet-ui-list-row__title">触发入口</span>
							<span class="pet-ui-list-row__meta">${chain.trigger.source}</span>
						</span>
						<span class="pet-ui-list-row__value">${chain.trigger.name}</span>
					</li>
					<li class="pet-ui-list-row">
						<span class="pet-ui-list-row__copy">
							<span class="pet-ui-list-row__title">回落目标</span>
						</span>
						<span class="pet-ui-list-row__value">${chain.fallback}</span>
					</li>
				</ul>
			</section>
			<section class="pet-action-workflow__inspector-section" aria-label="动作素材">
				<h4>动作素材 · ${action.enabledCount} / ${action.materialCount} 启用</h4>
				<ul class="pet-action-workflow__material-list">
					${action.materials.length > 0 ? action.materials.map(renderInspectorMaterialRow).join('') : renderInspectorEmptyMaterials()}
				</ul>
			</section>
			<section class="pet-action-workflow__inspector-section" aria-label="行为参数">
				<h4>行为参数</h4>
				<label class="pet-ui-field">
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">动作模板</span>
					</div>
					<select class="pet-ui-select" disabled>
						<option>${action.template}</option>
					</select>
				</label>
				<label class="pet-ui-field">
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">时长</span>
					</div>
					<input class="pet-ui-text-input" value="${action.duration}" readonly />
				</label>
				</section>
				${isEditableAction ? `
					<div class="pet-action-workflow__inspector-actions" role="toolbar" aria-label="动作编辑入口">
						<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-workflow-edit-assets="${action.id}">管理素材</button>
						<button type="button" class="pet-ui-button pet-ui-button--primary" data-action-workflow-edit-behavior="${action.id}">编辑行为</button>
					</div>
				` : isUnavailableAction && chain.trigger.token ? `
					<div class="pet-action-workflow__inspector-actions" role="toolbar" aria-label="触发修复入口">
						<button type="button" class="pet-ui-button pet-ui-button--primary" data-action-workflow-edit-trigger="${chain.trigger.token}">进入触发绑定</button>
					</div>
				` : ''}
		</aside>
	`;
}

function renderWorkspace(data: ActionWorkflowWorkspaceData, group: WorkflowStateGroup, selectedNodeId: string, activeChainIndex = -1, phase: WorkflowPhase = 'idle', zoom = 1): string {
	const selectedChain = group.chains.find((chain) => chain.action.id === selectedNodeId) ?? group.chains[0];
	return `
		<div class="pet-action-workflow__window" data-action-workflow-state="${group.id}">
			<main class="pet-action-workflow__main">
				<div class="pet-ui-status-strip pet-action-workflow__status" data-action-workflow-status-strip>
					<span class="pet-ui-status-strip__label">链路</span>
					<span class="pet-ui-status-strip__meta">${group.chains.length} 条 · ${group.navLabel}</span>
				</div>
				${renderRouteOverview(data, group.id)}
				<div class="pet-action-workflow__workspace">
					<div class="pet-action-workflow__canvas-host" data-action-workflow-canvas-host>${renderGraphCanvas(data, group, selectedNodeId, activeChainIndex, phase, zoom)}</div>
					<div class="pet-action-workflow__detail-rail">
						${renderRuntimePreview()}
						<div class="pet-action-workflow__inspector-host" data-action-workflow-inspector-host>${renderInspector(group, selectedChain, selectedNodeId)}</div>
					</div>
				</div>
			</main>
		</div>
	`;
}

type WorkflowChain = PetActionWorkflowChain;
type WorkflowStateGroup = PetActionWorkflowStateGroup;

function setupActionWorkflowInteraction(
	root: HTMLElement,
	data: ActionWorkflowWorkspaceData,
	workspaceState: ActionWorkflowWorkspaceState,
): () => void {
	const host = root.querySelector<HTMLElement>('[data-action-workflow-demo-root], [data-action-workflow-blueprint-root]');
	if (!host) {
		return () => {};
	}

	const initialSelection = resolveWorkspaceSelection(data, workspaceState);
	let stateGroupId = initialSelection.stateGroupId;
	let playback: WorkflowPreviewState = { phase: 'idle', chain: null, lastChain: null, message: null };
	let settledChainId: string | null = null;
	let zoom = workspaceState.zoom;
	let autoFitZoom = workspaceState.autoFitZoom;
	let selectedNodeId = initialSelection.selectedActionGroupId;
	const currentGroup = (): WorkflowStateGroup => data.viewModel.stateGroups.find((group) => group.id === stateGroupId)!;
	host.innerHTML = renderWorkspace(data, currentGroup(), selectedNodeId);
	// In the standalone review frame the compact tab bar moves into the shell
	// titlebar next to the back link; in the default playground frame it stays
	// as the workspace's own top bar.
	const titlebarSlot = host.closest('[data-playground-shell]')?.querySelector<HTMLElement>('[data-playground-titlebar-slot]') ?? null;
	const canvasHost = host.querySelector<HTMLElement>('[data-action-workflow-canvas-host]')!;
	const inspectorHost = host.querySelector<HTMLElement>('[data-action-workflow-inspector-host]')!;
	const previewHost = host.querySelector<HTMLElement>('[data-action-workflow-runtime-pet]')!;
	const persistWorkspaceState = (): void => {
		const viewport = host.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]');
		workspaceState.stateGroupId = stateGroupId;
		workspaceState.selectedActionGroupId = selectedNodeId;
		workspaceState.zoom = zoom;
		workspaceState.autoFitZoom = autoFitZoom;
		workspaceState.canvasScrollLeft = viewport?.scrollLeft ?? workspaceState.canvasScrollLeft;
		workspaceState.canvasScrollTop = viewport?.scrollTop ?? workspaceState.canvasScrollTop;
		workspaceState.inspectorScrollTop = inspectorHost.scrollTop;
	};
	const restoreWorkspaceScroll = (): void => {
		const viewport = host.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]');
		if (viewport) {
			viewport.scrollLeft = workspaceState.canvasScrollLeft;
			viewport.scrollTop = workspaceState.canvasScrollTop;
		}
		inspectorHost.scrollTop = workspaceState.inspectorScrollTop;
	};
	restoreWorkspaceScroll();
	persistWorkspaceState();

	const resolveEffectiveZoom = (): number => {
		if (!autoFitZoom) {
			return zoom;
		}
		const viewport = host.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]');
		const available = viewport ? viewport.clientWidth - GRAPH_FIT_PADDING : 0;
		if (!available || available <= 0) {
			return zoom;
		}
		return Math.min(1, Math.max(0.7, Math.floor((available / GRAPH_WIDTH) * 20) / 20));
	};

	const renderCanvas = (): void => {
		const viewport = canvasHost.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]');
		const scrollLeft = viewport?.scrollLeft ?? 0;
		const scrollTop = viewport?.scrollTop ?? 0;
		const focused = document.activeElement instanceof HTMLElement && canvasHost.contains(document.activeElement)
			? document.activeElement : null;
		const focusedChain = focused?.dataset.actionWorkflowEdgeTriggerChain;
		const focusedNode = focused?.dataset.actionWorkflowNode;
		const group = currentGroup();
		const activeIndex = group.chains.findIndex((chain) => chain.id === playback.chain?.id);
		canvasHost.innerHTML = renderGraphCanvas(data, group, selectedNodeId, activeIndex, playback.phase, resolveEffectiveZoom(), settledChainId);
		const nextViewport = canvasHost.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		nextViewport.scrollLeft = scrollLeft;
		nextViewport.scrollTop = scrollTop;
		if (focusedChain || focusedNode) {
			Array.from(canvasHost.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
				focusedChain ? button.dataset.actionWorkflowEdgeTriggerChain === focusedChain : button.dataset.actionWorkflowNode === focusedNode,
			)?.focus({ preventScroll: true });
		}
	};
	const renderInspectorSelection = (): void => {
		const group = currentGroup();
		const chain = group.chains.find((candidate) => candidate.action.id === selectedNodeId) ?? group.chains[0];
		selectedNodeId = chain.action.id;
		inspectorHost.innerHTML = renderInspector(group, chain, selectedNodeId);
	};
	const preview = mountActionWorkflowPreview(previewHost, data, (state) => {
		playback = state;
		// Keep the last landed node highlighted until the next visual transition completes.
		if (state.phase === 'idle' || state.phase === 'error') settledChainId = null;
		else if (state.phase === 'action' || state.phase === 'hold') settledChainId = state.chain?.id ?? null;
		const panel = host.querySelector<HTMLElement>('[data-action-workflow-runtime]')!;
		panel.dataset.actionWorkflowRuntimePhase = state.phase;
		panel.querySelector<HTMLElement>('[data-action-workflow-live-phase]')!.textContent = WORKFLOW_PREVIEW_PHASE_LABELS[state.phase];
		panel.querySelector<HTMLElement>('[data-action-workflow-runtime-action]')!.textContent = state.chain?.action.name ?? '静息状态';
		panel.querySelector<HTMLElement>('[data-action-workflow-live-detail]')!.textContent = state.message
			?? (state.chain ? `${state.chain.trigger.name} · ${state.chain.fallback === '跟随工作信号' ? '持续至停止' : state.chain.action.duration}` : '待命');
		panel.querySelector<HTMLButtonElement>('[data-action-workflow-replay]')!.disabled = !state.lastChain;
		panel.querySelector<HTMLButtonElement>('[data-action-workflow-stop]')!.disabled = !state.chain;
		renderCanvas();
	});
	const tabBar = host.querySelector<HTMLElement>('[data-action-workflow-tab-bar]');
	if (titlebarSlot && tabBar) {
		titlebarSlot.appendChild(tabBar);
	}
	const tabBarHost = titlebarSlot && tabBar ? titlebarSlot : host;

	const selectStateGroup = (nextStateGroupId: PetActionEditorStateGroupId): void => {
		preview.stop();
		stateGroupId = nextStateGroupId;
		selectedNodeId = currentGroup().chains[0]?.action.id ?? '';
		workspaceState.canvasScrollLeft = 0;
		workspaceState.canvasScrollTop = 0;
		workspaceState.inspectorScrollTop = 0;
		host.querySelector<HTMLElement>('[data-action-workflow-state]')!.dataset.actionWorkflowState = stateGroupId;
		const currentStateSelect = tabBarHost.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]');
		if (currentStateSelect) currentStateSelect.value = stateGroupId;
		for (const route of host.querySelectorAll<HTMLElement>('[data-action-workflow-route-state]')) {
			route.classList.toggle('is-current', route.dataset.actionWorkflowRouteState === stateGroupId);
		}
		renderInspectorSelection();
	};

	const handleStateSelect = (event: Event): void => {
		const select = event.target instanceof HTMLSelectElement && event.target.matches('[data-action-workflow-state-select]')
			? event.target
			: null;
		if (select?.value) {
			selectStateGroup(select.value as PetActionEditorStateGroupId);
			renderCanvas();
			persistWorkspaceState();
		}
	};

	const handleClick = (event: Event): void => {
		const button = event.target instanceof Element
			? event.target.closest<HTMLElement>('[data-action-workflow-route-state], [data-action-workflow-node], [data-action-workflow-edge-trigger-chain], [data-action-workflow-edge-unavailable], [data-action-workflow-zoom-in], [data-action-workflow-zoom-out], [data-action-workflow-zoom-reset], [data-action-workflow-replay], [data-action-workflow-stop], [data-action-workflow-edit-assets], [data-action-workflow-edit-behavior], [data-action-workflow-edit-trigger], [data-action-workflow-create-action], [data-action-workflow-open-assets-overview]')
			: null;
		if (!button || !(host.contains(button) || tabBarHost.contains(button))) return;
		if ('actionWorkflowOpenAssetsOverview' in button.dataset) {
			persistWorkspaceState();
			host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
				bubbles: true,
				detail: { section: 'assets', stateGroupId },
			}));
			return;
		} else if ('actionWorkflowCreateAction' in button.dataset && stateGroupId !== 'idle') {
			persistWorkspaceState();
			host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
				bubbles: true,
				detail: { section: 'action-create', stateGroupId },
			}));
			return;
		} else if (button.dataset.actionWorkflowEditTrigger) {
			persistWorkspaceState();
			host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
				bubbles: true,
				detail: { section: 'action-editor', stateGroupId, triggerToken: button.dataset.actionWorkflowEditTrigger },
			}));
			return;
		} else if (button.dataset.actionWorkflowEditAssets || button.dataset.actionWorkflowEditBehavior) {
			persistWorkspaceState();
			const section = button.dataset.actionWorkflowEditAssets ? 'assets' : 'action-editor';
			host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
				bubbles: true,
				detail: {
					section,
					actionGroupId: button.dataset.actionWorkflowEditAssets ?? button.dataset.actionWorkflowEditBehavior,
					stateGroupId,
				},
			}));
			return;
		} else if (button.dataset.actionWorkflowEdgeUnavailable) {
			persistWorkspaceState();
			const chain = currentGroup().chains.find((candidate) => candidate.id === button.dataset.actionWorkflowEdgeUnavailable);
			if (chain?.trigger.token) {
				host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
					bubbles: true,
					detail: {
						section: 'action-editor',
						actionGroupId: chain.action.id.startsWith('unbound-') ? undefined : chain.action.id,
						stateGroupId,
						triggerToken: chain.trigger.token,
					},
				}));
			}
			return;
		} else if (button.dataset.actionWorkflowRouteState) {
			selectStateGroup(button.dataset.actionWorkflowRouteState as PetActionEditorStateGroupId);
		} else if (button.dataset.actionWorkflowEdgeTriggerChain) {
			const chain = currentGroup().chains.find((candidate) => candidate.id === button.dataset.actionWorkflowEdgeTriggerChain);
			if (chain && canPreviewChain(data, chain)) preview.play(chain);
			return;
		} else if ('actionWorkflowReplay' in button.dataset) {
			preview.replay();
			return;
		} else if ('actionWorkflowStop' in button.dataset) {
			preview.stop();
			return;
		} else if (button.dataset.actionWorkflowNode && button.dataset.actionWorkflowNodeKind === 'action') {
			selectedNodeId = button.dataset.actionWorkflowNode;
			renderInspectorSelection();
		} else if ('actionWorkflowZoomIn' in button.dataset) {
			zoom = Math.min(1.25, Math.round((resolveEffectiveZoom() + 0.1) * 10) / 10);
			autoFitZoom = false;
		} else if ('actionWorkflowZoomOut' in button.dataset) {
			zoom = Math.max(0.7, Math.round((resolveEffectiveZoom() - 0.1) * 10) / 10);
			autoFitZoom = false;
		} else if ('actionWorkflowZoomReset' in button.dataset) {
			zoom = 1;
			autoFitZoom = true;
		}
		renderCanvas();
		persistWorkspaceState();
	};

	const handleResize = (): void => {
		if (autoFitZoom) renderCanvas();
	};

	host.addEventListener('click', handleClick);
	tabBarHost.addEventListener('change', handleStateSelect);
	if (tabBarHost !== host) {
		tabBarHost.addEventListener('click', handleClick);
	}
	window.addEventListener('resize', handleResize);

	return () => {
		persistWorkspaceState();
		preview.destroy();
		host.removeEventListener('click', handleClick);
		tabBarHost.removeEventListener('change', handleStateSelect);
		if (tabBarHost !== host) {
			tabBarHost.removeEventListener('click', handleClick);
		}
		window.removeEventListener('resize', handleResize);
	};
}

export function renderActionWorkflowWorkspace(
	data: ActionWorkflowWorkspaceData,
	workspaceState: ActionWorkflowWorkspaceState = createDefaultActionWorkflowWorkspaceState(),
): string {
	const selection = resolveWorkspaceSelection(data, workspaceState);
	const defaultGroup = data.viewModel.stateGroups.find(
		(group) => group.id === selection.stateGroupId,
	) ?? data.viewModel.stateGroups[0];

	return `
		<section class="pet-playground-demo pet-action-workflow" data-action-workflow-demo-root data-action-workflow-blueprint-root>
				${defaultGroup ? renderWorkspace(data, defaultGroup, selection.selectedActionGroupId) : ''}
		</section>
	`.trim();
}

export function mountActionWorkflowWorkspace(
	root: HTMLElement,
	data: ActionWorkflowWorkspaceData,
	workspaceState: ActionWorkflowWorkspaceState = createDefaultActionWorkflowWorkspaceState(),
): () => void {
	return setupActionWorkflowInteraction(root, data, workspaceState);
}

export const petPlaygroundActionOrchestrationWorkflowDemo: PetPlaygroundDemoDefinition = {
	id: 'action-orchestration-workflow',
	label: '交互蓝图',
	description: '查看并试演当前桌宠的触发入口、动作组与回落线路',
	render: () => renderActionWorkflowWorkspace(ACTION_WORKFLOW_DATA),
	setup: (root) => mountActionWorkflowWorkspace(root, ACTION_WORKFLOW_DATA),
};
