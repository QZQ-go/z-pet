import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from '../state/pet-system-suite-template';
import petIdleUrl from '../assets/pet-xiaoz-idle.webp';
import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	sanitizePetTriggerBindings,
} from '../state/pet-trigger-bindings';
import { createDesktopPetActionEditorModel } from '../suite/pet-action-editor-model';
import type { PetActionEditorStateGroupId } from '../suite/pet-action-editor-model';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';
import {
	createPetActionOrchestrationWorkflowViewModel,
	type PetActionWorkflowChain,
	type PetActionWorkflowStateGroup,
	type PetActionWorkflowTone,
} from './pet-action-orchestration-workflow-view-model';

function createDefaultWorkflowViewModel() {
	const suite = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
	const model = createDesktopPetActionEditorModel({
		appearanceSources: suite.appearanceSources,
		actionGroupSettings: suite.actionEditorActionGroupSettings,
		actionGroups: suite.actionGroups,
		createdActionGroups: suite.createdActionGroups,
		actionGroupMaterialPools: suite.actionGroupMaterialPools,
		removedActionEditorActionGroupIds: suite.removedActionEditorActionGroupIds,
	});

	return createPetActionOrchestrationWorkflowViewModel({
		suiteName: suite.name,
		model,
		triggerBindings: suite.triggerBindings
			? sanitizePetTriggerBindings(suite.triggerBindings)
			: DEFAULT_PET_TRIGGER_BINDINGS,
	});
}

const ACTION_WORKFLOW_VIEW_MODEL = createDefaultWorkflowViewModel();
const DEFAULT_STATE_GROUP_ID: PetActionEditorStateGroupId = ACTION_WORKFLOW_VIEW_MODEL.stateGroups.some(
	(group) => group.id === 'user-feedback',
)
	? 'user-feedback'
	: (ACTION_WORKFLOW_VIEW_MODEL.stateGroups[0]?.id ?? 'idle');

function renderWorkflowChip(label: string, tone: PetActionWorkflowTone = 'neutral'): string {
	return `<span class="pet-ui-tag pet-action-workflow__chip" data-tone="${tone}">${label}</span>`;
}

function renderActionNodeCover(coverSrc: string | null, name: string): string {
	if (coverSrc) {
		return `<img class="pet-action-workflow__node-cover" src="${coverSrc}" alt="${name}封面" />`;
	}

	return `<span class="pet-action-workflow__node-cover pet-action-workflow__node-cover--empty" aria-hidden="true"></span>`;
}

function renderActionNode(chain: WorkflowChain, selectedNodeId: string): string {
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

type WorkflowPhase = 'idle' | 'trigger' | 'action' | 'fallback';

const GRAPH_WIDTH = 900;
const GRAPH_PADDING_TOP = 36;
const GRAPH_ROW_HEIGHT = 132;
const HUB_NODE = { x: 44, width: 240, height: 214 } as const;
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

function renderTriggerEdge(chain: WorkflowChain, index: number, graphHeight: number, active: boolean, phase: WorkflowPhase): string {
	const from = hubPort(graphHeight);
	const to = actionPort(index);
	const bend = (to.x - from.x) / 2;
	const classes = [
		'pet-action-workflow__graph-edge',
		active && phase !== 'idle' ? 'is-active' : '',
		chain.trigger.bound ? '' : 'is-unbound',
	].filter(Boolean).join(' ');
	const d = `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
	return `<path class="${classes}" data-action-workflow-edge="${chain.id}" data-action-workflow-edge-kind="trigger" d="${d}" />${chain.trigger.bound ? `<path class="pet-action-workflow__graph-edge-hit" data-action-workflow-edge-trigger-chain="${chain.id}" d="${d}" aria-hidden="true" />` : ''}`;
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

function renderTriggerEdgeLabels(group: WorkflowStateGroup, graphHeight: number): string {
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
		return chain.trigger.bound
				? `<button type="button" class="pet-action-workflow__edge-label" style="left: ${midX}px; top: ${midY}px" data-action-workflow-edge-trigger="${chain.trigger.id}" data-action-workflow-edge-trigger-chain="${chain.id}" aria-label="触发${chain.action.name}">${chain.trigger.name}</button>`
				: `<span class="pet-action-workflow__edge-label is-unbound" style="left: ${midX}px; top: ${midY}px" data-action-workflow-edge-trigger="${chain.trigger.id}" title="未绑定线路不可触发">${chain.trigger.name}</span>`;
	}).join('');
}

function renderHubNode(group: WorkflowStateGroup, activeChainIndex: number, phase: WorkflowPhase, graphHeight: number): string {
	const activeChain = activeChainIndex >= 0 ? group.chains[activeChainIndex] : undefined;
	const hubPetSrc = phase === 'action' && activeChain?.action.coverSrc ? activeChain.action.coverSrc : petIdleUrl;
	const phaseLabel = !activeChain
		? '待命 · 点击触发边'
		: phase === 'trigger'
			? `待命 · ${activeChain.trigger.name}`
			: phase === 'action'
				? `执行 · ${activeChain.action.name}`
				: `回落 · ${activeChain.fallback}`;
	return `
		<div class="pet-action-workflow__graph-node pet-action-workflow__graph-node--hub" style="left: ${HUB_NODE.x}px; top: ${hubTopFor(graphHeight)}px; width: ${HUB_NODE.width}px; height: ${HUB_NODE.height}px">
			<div class="pet-action-workflow__hub${phase === 'action' ? ' is-live' : ''}" data-action-workflow-hub data-action-workflow-node-kind="hub">
				<div class="pet-action-workflow__hub-stage" data-action-workflow-hub-stage>
					<img src="${hubPetSrc}" alt="桌宠当前状态" data-action-workflow-hub-pet />
				</div>
				<span class="pet-action-workflow__node-kicker">出发点 · 状态锚点</span>
				<strong class="pet-action-workflow__node-title">静息状态</strong>
				<span class="pet-action-workflow__hub-phase" data-action-workflow-hub-phase>${phaseLabel}</span>
			</div>
		</div>
	`;
}

function renderGraphCanvas(group: WorkflowStateGroup, selectedNodeId: string, activeChainIndex: number, phase: WorkflowPhase, zoom: number): string {
	const graphHeight = graphHeightFor(group.chains.length);
	return `
		<div class="pet-action-workflow__canvas" data-action-workflow-canvas>
			<div class="pet-action-workflow__canvas-toolbar">
				<span><b>动作线路</b><small>1 个出发点 · ${group.chains.length} 条触发边</small></span>
				<div class="pet-action-workflow__canvas-tools" role="toolbar" aria-label="画布工具">
					<button type="button" title="缩小画布" aria-label="缩小画布" data-action-workflow-zoom-out>−</button>
					<span data-action-workflow-zoom>${Math.round(zoom * 100)}%</span>
					<button type="button" title="放大画布" aria-label="放大画布" data-action-workflow-zoom-in>+</button>
					<button type="button" title="重置画布" aria-label="重置画布" data-action-workflow-zoom-reset>重置</button>
				</div>
			</div>
			<div class="pet-action-workflow__graph-viewport" data-action-workflow-graph-viewport>
				<div class="pet-action-workflow__graph" data-action-workflow-graph style="width: ${GRAPH_WIDTH}px; height: ${graphHeight}px; transform: scale(${zoom});">
					<svg class="pet-action-workflow__graph-edges" viewBox="0 0 ${GRAPH_WIDTH} ${graphHeight}" style="width: ${GRAPH_WIDTH}px; height: ${graphHeight}px" aria-label="触发线路">
						<defs>
							<marker id="pet-action-workflow-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 z" /></marker>
							<marker id="pet-action-workflow-arrow-accent" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path class="pet-action-workflow__graph-arrow-accent" d="M 0 0 L 7 3.5 L 0 7 z" /></marker>
						</defs>
						${group.chains.map((chain, index) => {
							const active = index === activeChainIndex;
							return `${renderTriggerEdge(chain, index, graphHeight, active, phase)}${active ? renderReturnEdge(chain, index, graphHeight, phase) : ''}`;
						}).join('')}
					</svg>
					${renderTriggerEdgeLabels(group, graphHeight)}
					${renderHubNode(group, activeChainIndex, phase, graphHeight)}
					${group.chains.map((chain, index) => {
						const active = index === activeChainIndex;
						return `
							<div class="pet-action-workflow__graph-chain${active ? ' is-active' : ''}" data-action-workflow-chain="${chain.id}" data-action-workflow-phase="${active ? phase : 'idle'}">
								<div class="pet-action-workflow__graph-node pet-action-workflow__graph-node--action${active ? ' is-active' : ''}" style="left: ${ACTION_NODE.x}px; top: ${actionRowTop(index)}px; width: ${ACTION_NODE.width}px">${renderActionNode(chain, selectedNodeId)}</div>
							</div>
						`;
					}).join('')}
				</div>
			</div>
		</div>
	`;
}

function renderRuntimeOverview(group: WorkflowStateGroup, activeChainIndex: number, phase: WorkflowPhase): string {
	const chain = group.chains[activeChainIndex] ?? group.chains[0];
	if (!chain) return '';
	const phaseLabel = phase === 'idle' ? '待命 · 点击触发边' : phase === 'trigger' ? '触发已接收' : phase === 'action' ? '动作执行中' : '回落中';
	const progress = phase === 'idle' ? 0 : phase === 'trigger' ? 18 : phase === 'action' ? 58 : 88;
	const petSrc = phase === 'action' ? chain.action.coverSrc ?? petIdleUrl : petIdleUrl;
	return `
		<section class="pet-action-workflow__runtime" data-action-workflow-runtime data-action-workflow-runtime-phase="${phase}">
				<div class="pet-action-workflow__runtime-pet">
					<div class="pet-action-workflow__runtime-stage">
						<img src="${petSrc}" alt="${phase === 'idle' ? '桌宠待命预览' : `${chain.action.name}运行预览`}" data-action-workflow-runtime-pet />
					</div>
					<div class="pet-action-workflow__runtime-caption">
						<span class="pet-action-workflow__runtime-live"><i aria-hidden="true"></i>实时运行态</span>
						<strong data-action-workflow-runtime-action>${phase === 'idle' ? '未触发线路' : chain.action.name}</strong>
						<span>${phase === 'idle' ? '点击线路开始试演' : `${phaseLabel} · ${chain.trigger.name}`}</span>
				</div>
			</div>
			<div class="pet-action-workflow__runtime-route">
				<div class="pet-action-workflow__runtime-route-header">
					<div><p class="pet-action-workflow__kicker">执行指针</p><strong>${phase === 'idle' ? '尚未触发' : `${group.navLabel} · ${activeChainIndex + 1} / ${group.chains.length}`}</strong></div>
					<span class="pet-action-workflow__runtime-phase">${phaseLabel}</span>
				</div>
				<div class="pet-action-workflow__runtime-track" style="--pet-action-workflow-progress: ${progress}%">
					<div class="pet-action-workflow__runtime-track-line"><span></span></div>
						<div class="pet-action-workflow__runtime-step${phase === 'trigger' ? ' is-active' : phase === 'idle' ? '' : ' is-done'}"><b>1</b><span>${chain.trigger.name}</span></div>
					<div class="pet-action-workflow__runtime-step${phase === 'action' ? ' is-active' : phase === 'fallback' ? ' is-done' : ''}"><b>2</b><span>${chain.action.name}</span></div>
					<div class="pet-action-workflow__runtime-step${phase === 'fallback' ? ' is-active' : ''}"><b>3</b><span>${chain.fallback}</span></div>
				</div>
				<div class="pet-action-workflow__runtime-meta"><span>${chain.action.template}</span><span>${chain.action.duration}</span><span>${chain.action.enabledCount} / ${chain.action.materialCount} 素材</span></div>
			</div>
		</section>
	`;
}

function renderRouteOverview(currentGroupId: PetActionEditorStateGroupId): string {
	return `
		<section class="pet-action-workflow__route-overview" data-action-workflow-route-overview>
			<div class="pet-action-workflow__route-overview-header"><div><p class="pet-action-workflow__kicker">线路总览</p><strong>所有状态组的动作去向</strong></div><span>点击线路切换局部画布</span></div>
			<div class="pet-action-workflow__route-map">
				${ACTION_WORKFLOW_VIEW_MODEL.stateGroups.map((state) => `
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

	return `
		<aside class="pet-action-workflow__inspector" data-action-workflow-inspector data-action-workflow-selected="${selectedNode}">
			<header class="pet-action-workflow__inspector-header">
				<div>
					<p class="pet-action-workflow__kicker">Inspector · ${group.navLabel}</p>
					<h3>${action.name}</h3>
				</div>
				<div class="pet-action-workflow__inspector-chips">
					${renderWorkflowChip(action.statusLabel, action.tone)}
					${renderWorkflowChip('未保存', 'neutral')}
				</div>
			</header>
			<div class="pet-action-workflow__preview-stage" data-action-workflow-preview>
				${action.coverSrc
					? `<img src="${action.coverSrc}" alt="${action.name}预览" />`
					: '<span class="pet-action-workflow__preview-empty">暂无素材</span>'}
			</div>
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
					<select class="pet-ui-select">
						<option>${action.template}</option>
					</select>
				</label>
				<label class="pet-ui-field">
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">时长</span>
					</div>
					<input class="pet-ui-text-input" value="${action.duration}" />
				</label>
			</section>
		</aside>
	`;
}

function renderWorkspace(group: WorkflowStateGroup, selectedNodeId: string, activeChainIndex = -1, phase: WorkflowPhase = 'idle', zoom = 1): string {
	const selectedChain = group.chains.find((chain) => chain.action.id === selectedNodeId) ?? group.chains[0];
	return `
		<div class="pet-action-workflow__window" data-action-workflow-state="${group.id}">
			<aside class="pet-action-workflow__sidebar" aria-label="状态组导航">
				<nav class="pet-action-workflow__state-nav" data-action-workflow-state-navigation>
					${ACTION_WORKFLOW_VIEW_MODEL.stateGroups.map((state) => `
						<button
							class="pet-action-workflow__state-nav-item"
							type="button"
							aria-pressed="${state.id === group.id ? 'true' : 'false'}"
							data-action-workflow-state-nav="${state.id}"
						>
							<span>${state.navLabel}</span>
							<small>${state.navMeta}</small>
						</button>
					`).join('')}
				</nav>
				<p class="pet-action-workflow__state-rule">${group.ruleSummary}</p>
			</aside>
			<main class="pet-action-workflow__main">
				<header class="pet-action-workflow__topbar" data-action-workflow-object-bar>
					<div>
						<p class="pet-action-workflow__kicker">动作编排工作流</p>
						<h2>${group.navLabel}</h2>
					</div>
					<div class="pet-action-workflow__topbar-chips">
						${renderWorkflowChip(`${ACTION_WORKFLOW_VIEW_MODEL.suiteName} · 当前套组`, 'neutral')}
						${renderWorkflowChip('未保存', 'warning')}
					</div>
				</header>
				<div class="pet-ui-status-strip pet-action-workflow__status" data-action-workflow-status-strip>
					<span class="pet-ui-status-strip__label">链路</span>
					<span class="pet-ui-status-strip__meta">${group.chains.length} 条 · ${group.navLabel} · 点击触发边运行链路</span>
				</div>
				${renderRuntimeOverview(group, activeChainIndex, phase)}
				${renderRouteOverview(group.id)}
				<div class="pet-action-workflow__workspace">
					${renderGraphCanvas(group, selectedNodeId, activeChainIndex, phase, zoom)}
					${renderInspector(group, selectedChain, selectedNodeId)}
				</div>
			</main>
		</div>
	`;
}

type WorkflowChain = PetActionWorkflowChain;
type WorkflowStateGroup = PetActionWorkflowStateGroup;

function setupActionWorkflowInteraction(root: HTMLElement): () => void {
	const host = root.querySelector<HTMLElement>('[data-action-workflow-demo-root]');
	if (!host) {
		return () => {};
	}

	let stateGroupId: PetActionEditorStateGroupId = DEFAULT_STATE_GROUP_ID;
	let activeChainIndex = -1;
	let phase: WorkflowPhase = 'idle';
	let zoom = 1;
	let autoFitZoom = true;
	let playbackTimer: number | null = null;
	let selectedNodeId =
		ACTION_WORKFLOW_VIEW_MODEL.stateGroups.find((group) => group.id === stateGroupId)?.chains[0]?.action.id ??
		ACTION_WORKFLOW_VIEW_MODEL.stateGroups[0]?.chains[0]?.action.id ??
		'';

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

	const render = (): void => {
		const group = ACTION_WORKFLOW_VIEW_MODEL.stateGroups.find((state) => state.id === stateGroupId) ??
			ACTION_WORKFLOW_VIEW_MODEL.stateGroups[0];
		if (!group) {
			return;
		}
		if (!group.chains.some((chain) => chain.action.id === selectedNodeId)) {
			selectedNodeId = group.chains[0].action.id;
		}
		host.innerHTML = renderWorkspace(group, selectedNodeId, activeChainIndex, phase, resolveEffectiveZoom());
		for (const control of host.querySelectorAll<HTMLElement>('[data-action-workflow-state-nav], [data-action-workflow-node], [data-action-workflow-route-state], [data-action-workflow-zoom-in], [data-action-workflow-zoom-out], [data-action-workflow-zoom-reset], [data-action-workflow-edge-trigger-chain]')) {
			control.addEventListener('click', handleClick);
		}
	};

	const clearPlayback = (): void => {
		if (playbackTimer !== null) {
			window.clearTimeout(playbackTimer);
			playbackTimer = null;
		}
	};

	const scheduleNextPhase = (): void => {
		clearPlayback();
		playbackTimer = window.setTimeout(() => {
			if (activeChainIndex < 0 || phase === 'idle') return;
			if (phase === 'trigger') phase = 'action';
			else if (phase === 'action') phase = 'fallback';
			else {
				phase = 'idle';
				activeChainIndex = -1;
			}
			render();
			if (phase !== 'idle') scheduleNextPhase();
		}, 1400);
	};

	const handleClick = (event: Event): void => {
		const button = event.currentTarget as HTMLElement;
		let startsPlayback = false;
		if (button.dataset.actionWorkflowStateNav) {
			clearPlayback();
			stateGroupId = button.dataset.actionWorkflowStateNav as PetActionEditorStateGroupId;
			activeChainIndex = -1;
			phase = 'idle';
		} else if (button.dataset.actionWorkflowRouteState) {
			clearPlayback();
			stateGroupId = button.dataset.actionWorkflowRouteState as PetActionEditorStateGroupId;
			activeChainIndex = -1;
			phase = 'idle';
		} else if (button.dataset.actionWorkflowEdgeTriggerChain) {
			clearPlayback();
			const group = ACTION_WORKFLOW_VIEW_MODEL.stateGroups.find((state) => state.id === stateGroupId);
			const chainIndex = group?.chains.findIndex((chain) => chain.id === button.dataset.actionWorkflowEdgeTriggerChain);
			if (chainIndex === undefined || chainIndex < 0) return;
			activeChainIndex = chainIndex;
			phase = 'trigger';
			startsPlayback = true;
		} else if (button.dataset.actionWorkflowNode && button.dataset.actionWorkflowNodeKind === 'action') {
			selectedNodeId = button.dataset.actionWorkflowNode;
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
		render();
		if (startsPlayback) scheduleNextPhase();
	};

	const handleResize = (): void => {
		if (autoFitZoom) render();
	};

	render();
	window.addEventListener('resize', handleResize);

	return () => {
		clearPlayback();
		window.removeEventListener('resize', handleResize);
		for (const control of host.querySelectorAll<HTMLElement>('[data-action-workflow-state-nav], [data-action-workflow-node], [data-action-workflow-route-state], [data-action-workflow-zoom-in], [data-action-workflow-zoom-out], [data-action-workflow-zoom-reset], [data-action-workflow-edge-trigger-chain]')) {
			control.removeEventListener('click', handleClick);
		}
	};
}

export const petPlaygroundActionOrchestrationWorkflowDemo: PetPlaygroundDemoDefinition = {
	id: 'action-orchestration-workflow',
	label: '动作编排工作流',
	description: '从 PetActionEditorModel 投影的触发入口、动作组与回落目标工作流 demo',
	render: () => {
		const defaultGroup = ACTION_WORKFLOW_VIEW_MODEL.stateGroups.find((group) => group.id === DEFAULT_STATE_GROUP_ID) ??
			ACTION_WORKFLOW_VIEW_MODEL.stateGroups[0];

		return `
			<section class="pet-playground-demo pet-action-workflow" data-action-workflow-demo-root>
				${defaultGroup ? renderWorkspace(defaultGroup, defaultGroup.chains[0].action.id) : ''}
			</section>
		`.trim();
	},
	setup: (root) => setupActionWorkflowInteraction(root),
};
