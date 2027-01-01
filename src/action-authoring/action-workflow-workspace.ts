import {
	createActionWorkflowPreviewData,
	mountActionWorkflowPreview,
	WORKFLOW_PREVIEW_PHASE_LABELS,
	type WorkflowPreviewPhase,
	type WorkflowPreviewState,
} from './pet-action-workflow-preview';
import type { PetActionEditorStateGroupId } from '../suite/pet-action-editor-model';
import {
	SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
	type PetTriggerToken,
} from '../state/pet-trigger-bindings';
import { PET_FLIP_TRANSITION_MS } from '../runtime/pet-runtime-contract';
import { escapeHtml } from '../console/rendering';
import { renderConsoleFloatingAction } from '../console/workspace-header-actions';
import { mountActionWorkflowDropdown } from './pet-action-workflow-dropdown';
import {
	formatDurationLabel,
	getFreeActivityPoolChains,
	isSpeechPoolChain,
	type PetActionWorkflowActionGroup,
	type PetActionWorkflowChain,
	type PetActionWorkflowStateGroup,
	type PetActionWorkflowTone,
} from './pet-action-orchestration-workflow-view-model';
import {
	createBlueprintInspectorControls,
	inspectorAction,
	renderInspector,
	renderMaterialPreviewOverlay,
	type ActionWorkflowLineTrialDetail,
} from './blueprint-action-inspector';
import { graphViewportFor, mountWorkflowCanvasGestures } from './action-workflow-canvas-gestures';
import {
	ACTION_WORKFLOW_BEHAVIOR_EVENT,
	ACTION_WORKFLOW_DELETE_EVENT,
	ACTION_WORKFLOW_EDIT_CLIP_EVENT,
	ACTION_WORKFLOW_LINES_EVENT,
	ACTION_WORKFLOW_LINE_TRIAL_EVENT,
	ACTION_WORKFLOW_NAVIGATE_EVENT,
	ACTION_WORKFLOW_SPEECH_POSE_EVENT,
	ACTION_WORKFLOW_TRIGGER_EVENT,
} from './pet-action-workflow-events';

export type ActionWorkflowWorkspaceData = ReturnType<typeof createActionWorkflowPreviewData>;
// 事件名 contract 移至轻量模块（ZP-2026-0160）；这里再导出保持既有导入路径。
export {
	ACTION_WORKFLOW_NAVIGATE_EVENT,
	ACTION_WORKFLOW_BEHAVIOR_EVENT,
	ACTION_WORKFLOW_TRIGGER_EVENT,
	ACTION_WORKFLOW_SPEECH_POSE_EVENT,
	ACTION_WORKFLOW_DELETE_EVENT,
	ACTION_WORKFLOW_EDIT_CLIP_EVENT,
	ACTION_WORKFLOW_LINES_EVENT,
	ACTION_WORKFLOW_LINE_TRIAL_EVENT,
};

function renderActivitySettingsButton(group: WorkflowStateGroup, showActivitySettings: boolean): string {
	if (!showActivitySettings) return '';
	return `<button type="button" class="pet-ui-button pet-ui-button--ghost pet-action-workflow__activity-settings" data-action-workflow-general-settings${group.id === 'free-activity' ? '' : ' hidden'}>调整活动间隔</button>`;
}





export type {
	ActionWorkflowBehaviorUpdateDetail,
	ActionWorkflowEditClipDetail,
	ActionWorkflowLinesUpdateDetail,
	ActionWorkflowLineTrialDetail,
	ActionWorkflowSpeechPoseUpdateDetail,
	ActionWorkflowTriggerUpdateDetail,
} from './blueprint-action-inspector';

export interface ActionWorkflowWorkspaceOptions {
	/**
	 * 开启后 inspector 渲染可编辑行为控件并派发保存事件；
	 * standalone 审阅帧保持默认只读，不挂载写入监听。
	 */
	behaviorEditable?: boolean;
	/** The console also hosts a clip timeline when the selected suite is read-only. */
	showClipTimeline?: boolean;
	/** Activity timing is a profile setting, available even when the suite is read-only. */
	showActivitySettings?: boolean;
}

export interface ActionWorkflowWorkspaceState {
	stateGroupId: PetActionEditorStateGroupId | null;
	selectedActionGroupId: string | null;
	zoom: number;
	autoFitZoom: boolean;
	canvasPanX: number;
	canvasPanY: number;
	/** 平移由视口推导（内容居中）；用户手动平移或缩放后变为 false。 */
	autoCenterPan?: boolean;
	inspectorScrollTop: number;
	previewCollapsed?: boolean;
	/** 未手动选择时按初始画布尺寸决定随机池的折叠状态。 */
	freeActivityPoolExpanded?: boolean;
	revealSelectedAction?: boolean;
}

export function createDefaultActionWorkflowWorkspaceState(): ActionWorkflowWorkspaceState {
	return {
		stateGroupId: null,
		selectedActionGroupId: null,
		zoom: 1,
		autoFitZoom: true,
		canvasPanX: 0,
		canvasPanY: 0,
		autoCenterPan: true,
		inspectorScrollTop: 0,
	};
}

function resolveDefaultStateGroupId(viewModel: ActionWorkflowWorkspaceData['viewModel']): PetActionEditorStateGroupId {
	// Show the group with the most action nodes first. Stable ordering breaks ties,
	// with a non-idle group preferred over idle when their action counts are equal.
	let best: PetActionWorkflowStateGroup | undefined;
	for (const group of viewModel.stateGroups) {
		if (!best
			|| group.actions.length > best.actions.length
			|| (group.actions.length === best.actions.length && best.id === 'idle' && group.id !== 'idle')) {
			best = group;
		}
	}
	return best?.id ?? 'idle';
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
	const selectedActionGroupId = group && (group.actions.some(
		(action) => action.id === state.selectedActionGroupId,
	) || group.chains.some((chain) => chain.action.id === state.selectedActionGroupId))
		? state.selectedActionGroupId ?? ''
		: '';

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
		return `<img class="pet-action-workflow__node-cover" src="${escapeHtml(coverSrc)}" alt="${escapeHtml(name)}封面" />`;
	}

	return `<span class="pet-action-workflow__node-cover pet-action-workflow__node-cover--empty" aria-hidden="true"></span>`;
}

function renderActionNode(action: PetActionWorkflowActionGroup, selectedNodeId: string, current: boolean): string {
	const selected = action.id === selectedNodeId;
	// 节点只承担识别与封面展示：模板、时长、回落目标与素材明细统一由 inspector 呈现，
	// 常态状态（已绑定 / 系统默认 / 未连接等）不再贴 chip，仅异常态在节点上直接告警。
	const showStatus = action.tone === 'warning' || action.tone === 'danger';
	return `
		<button
			class="pet-action-workflow__node pet-action-workflow__node--action${selected ? ' pet-action-workflow__node--selected' : ''}"
			type="button"
			data-action-workflow-node="${escapeHtml(action.id)}"
			data-action-workflow-connected="${action.connected}"
			data-action-workflow-node-kind="action"
			data-action-workflow-node-status="${action.statusLabel}"
			aria-pressed="${selected ? 'true' : 'false'}"
			aria-current="${current}"
		>
			${renderActionNodeCover(action.coverSrc, action.name)}
			<span class="pet-action-workflow__node-copy">
				<strong class="pet-action-workflow__node-title">${escapeHtml(action.name)}</strong>
				<span class="pet-action-workflow__node-note">素材 ${action.materialCount} 张</span>
				${showStatus ? renderWorkflowChip(action.statusLabel, action.tone) : ''}
			</span>
		</button>
	`;
}

type WorkflowPhase = WorkflowPreviewPhase;

const GRAPH_WIDTH = 770;
const GRAPH_PADDING_TOP = 36;
const GRAPH_ROW_HEIGHT = 148;
const HUB_NODE = { x: 44, width: 240, height: 88 } as const;
// height 是动作节点卡的渲染高度（CSS min-height 114 加上下边框），只用于内容包围盒；
// 行列位置仍由 GRAPH_ROW_HEIGHT 决定。
const ACTION_NODE = { x: 480, width: 260, height: 118, portY: 57 } as const;
const POOL_NODE_HEIGHT = 80;
const POOL_ROW_HEIGHT = 112;
const GRAPH_FIT_PADDING = 40;
// viewport 自身的内边距（`padding: 20px 20px 60px`），图内容原点从它开始。
const GRAPH_CONTENT_ORIGIN = { x: 20, y: 20 } as const;
const GRAPH_MIN_ZOOM = 0.25;
const GRAPH_MAX_ZOOM = 2;
const MIN_COLLAPSIBLE_POOL_SIZE = 4;
const GRAPH_VERTICAL_UI_ALLOWANCE = 100;
const CREATE_ACTION_CLEARANCE = 4;

function createGraphLayout(group: WorkflowStateGroup, collapsed = false) {
	let top = GRAPH_PADDING_TOP;
	const poolChains = collapsed ? getFreeActivityPoolChains(group) : [];
	const poolChainIds = new Set(poolChains.map((chain) => chain.id));
	const poolMemberIds = new Set(poolChains.map((chain) => chain.action.id));
	const chains = group.chains.filter((chain) => !poolChainIds.has(chain.id));
	const visibleActions = group.actions.filter((action) => !poolMemberIds.has(action.id)
		|| chains.some((chain) => chain.trigger.bound && chain.action.id === action.id));
	const nodes = [...visibleActions.filter((action) => action.connected), ...visibleActions.filter((action) => !action.connected)];
	const poolTop = collapsed && poolChains.length > 0 ? top : null;
	if (poolTop !== null) top += POOL_ROW_HEIGHT;
	const positions = new Map<string, number>();
	let disconnectedTop: number | null = null;
	for (const action of nodes) {
		if (!action.connected && disconnectedTop === null) {
			disconnectedTop = top;
			top += 36;
		}
		const incoming = chains.filter((chain) => chain.trigger.bound && chain.action.id === action.id).length;
		const rowHeight = Math.max(GRAPH_ROW_HEIGHT, incoming * 80);
		positions.set(action.id, top + (rowHeight - GRAPH_ROW_HEIGHT) / 2);
		top += rowHeight;
	}
	return { nodes, positions, chains, poolChains, poolTop, disconnectedTop, height: Math.max(430, top + GRAPH_PADDING_TOP), connectedHeight: Math.max(300, disconnectedTop ?? top) };
}

function hubTopFor(graphHeight: number): number {
	return Math.round((graphHeight - HUB_NODE.height) / 2);
}

function hubPort(graphHeight: number): { x: number; y: number } {
	return { x: HUB_NODE.x + HUB_NODE.width, y: hubTopFor(graphHeight) + HUB_NODE.height / 2 };
}

function actionPort(top: number, portY: number = ACTION_NODE.portY): { x: number; y: number } {
	return { x: ACTION_NODE.x, y: top + portY };
}

/**
 * 画布内容的包围盒：hub 与动作节点列的并集，行距里的剩余空隙不计入。
 * 初始视图与重置按它把图放到画布中间，而不是贴住视口左上角。
 */
function graphContentBounds(group: WorkflowStateGroup, collapsed = false): { left: number; top: number; right: number; bottom: number } {
	const layout = createGraphLayout(group, collapsed);
	const hubTop = hubTopFor(layout.connectedHeight);
	let bottom = Math.max(hubTop + HUB_NODE.height, layout.poolTop === null ? 0 : layout.poolTop + POOL_NODE_HEIGHT);
	for (const action of layout.nodes) {
		bottom = Math.max(bottom, (layout.positions.get(action.id) ?? 0) + ACTION_NODE.height);
	}
	return {
		left: HUB_NODE.x,
		top: Math.min(GRAPH_PADDING_TOP, hubTop),
		right: ACTION_NODE.x + ACTION_NODE.width,
		bottom,
	};
}

function canCollapseFreeActivityPool(group: WorkflowStateGroup): boolean {
	return getFreeActivityPoolChains(group).length >= MIN_COLLAPSIBLE_POOL_SIZE;
}

function shouldCollapseFreeActivityPool(group: WorkflowStateGroup, viewportHeight: number, zoom: number): boolean {
	if (!canCollapseFreeActivityPool(group)) return false;
	const bounds = graphContentBounds(group);
	return (bounds.bottom - bounds.top) * zoom > viewportHeight - GRAPH_VERTICAL_UI_ALLOWANCE;
}

function canPreviewChain(data: ActionWorkflowWorkspaceData, chain: WorkflowChain): boolean {
	return chain.trigger.bound && chain.action.enabledCount > 0
		&& data.projection.actionGroups.some((group) => group.id === chain.action.id);
}

function resolveUnbindableEdgeToken(chain: WorkflowChain): PetTriggerToken | null {
	return chain.trigger.bound && chain.trigger.token !== 'scheduler.free-activity' && chain.action.canBindToTriggers
		? chain.trigger.token ?? null
		: null;
}

/**
 * 线路右键菜单的可达范围：普通已绑定触发，以及快捷回复说话池线路（它的「解除」
 * 是退出说话池，不是改 triggerBindings）。系统锚点、工作信号与随机池线路不在此列。
 */
function canOpenEdgeContextMenu(chain: WorkflowChain): boolean {
	return resolveUnbindableEdgeToken(chain) !== null
		|| (isSpeechPoolChain(chain) && chain.action.canBindToTriggers);
}

interface WorkflowEdgePoint {
	x: number;
	y: number;
}

interface WorkflowEdgeGeometry {
	from: WorkflowEdgePoint;
	c1: WorkflowEdgePoint;
	c2: WorkflowEdgePoint;
	to: WorkflowEdgePoint;
}

function triggerEdgeGeometry(top: number, graphHeight: number, offset = 0, portY: number = ACTION_NODE.portY): WorkflowEdgeGeometry {
	const from = hubPort(graphHeight);
	const to = actionPort(top, portY);
	const bend = (to.x - from.x) / 2;
	return {
		from,
		c1: { x: from.x + bend, y: from.y + offset },
		c2: { x: to.x - bend, y: to.y + offset },
		to,
	};
}

function triggerEdgePath({ from, c1, c2, to }: WorkflowEdgeGeometry): string {
	return `M ${from.x} ${from.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${to.x} ${to.y}`;
}

function renderTriggerEdge(data: ActionWorkflowWorkspaceData, chain: WorkflowChain, top: number, graphHeight: number, active: boolean, phase: WorkflowPhase, offset = 0, editable = false): string {
	const geometry = triggerEdgeGeometry(top, graphHeight, offset);
	// 回落阶段实线熄灭，由回程光点接管方向表达。
	const classes = [
		'pet-action-workflow__graph-edge',
		active && phase !== 'idle' && phase !== 'fallback' ? 'is-active' : '',
		canPreviewChain(data, chain) ? '' : 'is-unbound',
	].filter(Boolean).join(' ');
	const d = triggerEdgePath(geometry);
	const contextAttribute = editable && canOpenEdgeContextMenu(chain)
		? ` data-action-workflow-edge-context-chain="${chain.id}"` : '';
	const previewAttribute = canPreviewChain(data, chain)
		? ` data-action-workflow-edge-trigger-chain="${chain.id}"` : '';
	return `<path class="${classes}" data-action-workflow-edge="${chain.id}" data-action-workflow-edge-kind="trigger" d="${d}" />${previewAttribute || contextAttribute ? `<path class="pet-action-workflow__graph-edge-hit"${previewAttribute}${contextAttribute} d="${d}" aria-hidden="true" />` : ''}`;
}

function prefersReducedMotion(): boolean {
	return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * 触发/回落翻牌期间沿线飞行的光点。去程在 trigger 阶段从 hub 飞向目标动作节点，
 * 回程在 fallback 阶段沿同一条线飞回 hub；reduced-motion 下不渲染，由节点点亮承担离散反馈。
 */
function renderTraveler(chain: WorkflowChain, top: number, graphHeight: number, phase: WorkflowPhase, offset = 0, portY: number = ACTION_NODE.portY): string {
	if ((phase !== 'trigger' && phase !== 'fallback') || prefersReducedMotion()) return '';
	const geometry = triggerEdgeGeometry(top, graphHeight, offset, portY);
	const points = phase === 'fallback'
		? [geometry.to, geometry.c2, geometry.c1, geometry.from]
		: [geometry.from, geometry.c1, geometry.c2, geometry.to];
	const [p0, p1, p2, p3] = points as [WorkflowEdgePoint, WorkflowEdgePoint, WorkflowEdgePoint, WorkflowEdgePoint];
	return `<g class="pet-action-workflow__graph-traveler" data-action-workflow-traveler="${phase === 'fallback' ? 'inbound' : 'outbound'}" data-action-workflow-traveler-chain="${chain.id}" data-traveler-p0="${p0.x} ${p0.y}" data-traveler-p1="${p1.x} ${p1.y}" data-traveler-p2="${p2.x} ${p2.y}" data-traveler-p3="${p3.x} ${p3.y}" transform="translate(${p0.x} ${p0.y})" aria-hidden="true"><circle class="pet-action-workflow__graph-traveler-halo" r="9" /><circle class="pet-action-workflow__graph-traveler-core" r="3.5" /></g>`;
}

function triggerOffset(chains: WorkflowChain[], chain: WorkflowChain): number {
	const incoming = chains.filter((candidate) => candidate.trigger.bound && candidate.action.id === chain.action.id);
	return (incoming.findIndex((candidate) => candidate.id === chain.id) - (incoming.length - 1) / 2) * 48;
}

function renderActiveTraveler(layout: ReturnType<typeof createGraphLayout>, chain: WorkflowChain | undefined, phase: WorkflowPhase): string {
	if (!chain || !chain.trigger.bound) return '';
	if (layout.poolTop !== null && layout.poolChains.includes(chain)) {
		return renderTraveler(chain, layout.poolTop, layout.connectedHeight, phase, 0, POOL_NODE_HEIGHT / 2);
	}
	return renderTraveler(chain, layout.positions.get(chain.action.id) ?? 0, layout.connectedHeight, phase, triggerOffset(layout.chains, chain));
}

function renderTriggerEdgeLabels(data: ActionWorkflowWorkspaceData, layout: ReturnType<typeof createGraphLayout>, editable: boolean): string {
	const chainIndicesByLabel = new Map<string, number[]>();
	layout.chains.forEach((chain, index) => {
		if (!chain.trigger.bound) return;
		// 说话池逐成员试演、解除，不能像随机活动那样共用一个键盘入口。
		const labelId = isSpeechPoolChain(chain) ? chain.id : chain.trigger.id;
		const indices = chainIndicesByLabel.get(labelId) ?? [];
		indices.push(index);
		chainIndicesByLabel.set(labelId, indices);
	});

	return [...chainIndicesByLabel.values()].map((indices) => {
		const medianIndex = indices[Math.floor(indices.length / 2)];
		const chain = layout.chains[medianIndex];
		if (medianIndex === undefined || !chain) {
			return '';
		}
		const from = hubPort(layout.connectedHeight);
		const to = actionPort(layout.positions.get(chain.action.id) ?? 0);
		const midX = (from.x + to.x) / 2;
		const midY = (from.y + to.y) / 2 + triggerOffset(layout.chains, chain) * 0.75;
		const contextAttributes = editable && canOpenEdgeContextMenu(chain)
			? ` data-action-workflow-edge-context-chain="${chain.id}" aria-haspopup="menu" aria-controls="action-workflow-edge-menu"` : '';
		return canPreviewChain(data, chain)
				? `<button type="button" class="pet-action-workflow__edge-label" style="left: ${midX}px; top: ${midY}px" data-action-workflow-edge-trigger="${chain.trigger.id}" data-action-workflow-edge-trigger-chain="${chain.id}"${contextAttributes} aria-label="触发${escapeHtml(chain.action.name)}">${chain.trigger.name}</button>`
				: `<button type="button" class="pet-action-workflow__edge-label is-unbound" style="left: ${midX}px; top: ${midY}px" data-action-workflow-edge-trigger="${chain.trigger.id}" data-action-workflow-edge-unavailable="${chain.id}"${contextAttributes} aria-label="${chain.trigger.bound ? '没有可用动作素材' : '未绑定动作组'}：${chain.trigger.name}">${chain.trigger.name}</button>`;
	}).join('');
}

function renderHubNode(graphHeight: number, current: boolean): string {
	return `
		<div class="pet-action-workflow__graph-node pet-action-workflow__graph-node--hub${current ? ' is-active' : ''}" style="left: ${HUB_NODE.x}px; top: ${hubTopFor(graphHeight)}px; width: ${HUB_NODE.width}px; height: ${HUB_NODE.height}px">
			<div class="pet-action-workflow__hub" data-action-workflow-hub data-action-workflow-node-kind="hub" aria-current="${current}">
				<strong class="pet-action-workflow__node-title">静息状态</strong>
				<span class="pet-action-workflow__hub-phase">出发点 · 默认回落目标</span>
			</div>
		</div>
	`;
}

/**
 * 画布命令入口：齿轮触发器直接浮动在画布右上角，不再经由窗口控件行承接。
 * 菜单内容与键盘行为不变；弹层对齐触发器右缘。
 */
function renderWorkspaceToolbar(group: WorkflowStateGroup, editable: boolean): string {
	return `<div class="pet-action-workflow__canvas-menu pet-action-workflow__workspace-menu pet-action-workflow__workspace-menu--end" data-action-workflow-menu-container>
		<button type="button" class="pet-ui-button pet-ui-button--ghost pet-ui-menu-trigger pet-action-workflow__menu-trigger" aria-label="交互蓝图菜单" title="交互蓝图菜单" aria-haspopup="menu" aria-expanded="false" aria-controls="action-workflow-workspace-menu" data-action-workflow-menu-trigger><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg></button>
		<div class="pet-ui-menu pet-action-workflow__menu" id="action-workflow-workspace-menu" role="menu" aria-label="交互蓝图" data-action-workflow-menu hidden>
			${editable ? `<button type="button" class="pet-ui-button pet-ui-button--ghost" role="menuitem" tabindex="-1" aria-label="新增动作" data-action-workflow-create-action${group.id === 'idle' ? ' hidden' : ''}>新增动作…<span class="pet-action-workflow__menu-context" data-action-workflow-create-context>${escapeHtml(group.navLabel)}</span></button>
			<div class="pet-action-workflow__menu-separator" role="separator"${group.id === 'idle' ? ' hidden' : ''}></div>` : ''}
			<button type="button" class="pet-ui-button pet-ui-button--ghost" role="menuitem" tabindex="-1" data-action-workflow-zoom-reset>重置画布</button>
			<button type="button" class="pet-ui-button pet-ui-button--ghost" role="menuitem" tabindex="-1" data-action-workflow-preview-visibility>收起实时预览</button>
		</div>
	</div>`;
}

function actionGroupCreateLabel(group: WorkflowStateGroup): string {
	return `添加动作组 · ${group.navLabel}`;
}

function renderCreateActionAffordance(group: WorkflowStateGroup): string {
	const label = actionGroupCreateLabel(group);
	return `
		<div class="pet-action-workflow__create-action-anchor" data-action-workflow-create-action-anchor${group.id === 'idle' ? ' hidden' : ''}>
			${renderConsoleFloatingAction({
				label,
				title: null,
				attributes: { 'data-action-workflow-create-action-float': '' },
				extraClassName: 'pet-action-workflow__create-action-button',
			})}
		</div>
	`.trim();
}

/**
 * 画布顶部工具组：状态组按钮组悬浮于画布顶部居中，频率控件与齿轮菜单靠右。
 * 按钮组与其他画布浮动控件同质感、同高度，组名直接可见，不再依赖下拉框。
 */
function renderCanvasToolbar(data: ActionWorkflowWorkspaceData, group: WorkflowStateGroup, options: ActionWorkflowWorkspaceOptions): string {
	const editable = options.behaviorEditable ?? false;
	const tabs = data.viewModel.stateGroups.map((state) => {
		const active = state.id === group.id;
		return `<button type="button" class="pet-action-workflow__state-tab${active ? ' is-active' : ''}" role="tab" aria-selected="${active}" data-action-workflow-state-option="${state.id}" tabindex="${active ? '0' : '-1'}"><span class="pet-action-workflow__state-tab-label">${escapeHtml(state.navLabel)}</span></button>`;
	}).join('');
	return `<div class="pet-action-workflow__canvas-toolbar" data-action-workflow-canvas-toolbar>
		<nav class="pet-action-workflow__state-tabs" role="tablist" aria-label="蓝图状态组" data-action-workflow-state-navigation>
			${tabs}
		</nav>
		<div class="pet-action-workflow__canvas-toolbar-end">
			${renderActivitySettingsButton(group, options.showActivitySettings ?? editable)}
			${renderWorkspaceToolbar(group, editable)}
		</div>
		<select data-action-workflow-state-select aria-label="状态组" hidden>
			${data.viewModel.stateGroups.map((state) => `<option value="${state.id}"${state.id === group.id ? ' selected' : ''}>${escapeHtml(state.navLabel)}</option>`).join('')}
		</select>
	</div>`;
}

function renderCanvasNotices(group: WorkflowStateGroup): string {
	const unbound = group.chains.filter((chain) => !chain.trigger.bound);
	const actionWarnings = group.actions.filter((action) => action.tone === 'warning' || action.tone === 'danger');
	const count = unbound.length + actionWarnings.length;
	return `<div class="pet-action-workflow__notices" data-action-workflow-notices${count ? '' : ' hidden'}>
		<button type="button" class="pet-ui-icon-button pet-action-workflow__notices-trigger" aria-label="查看 ${count} 项待处理事项" title="待处理事项 · ${count}" aria-expanded="false" aria-controls="action-workflow-notices-panel" data-action-workflow-notices-trigger>
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
			<span class="pet-action-workflow__notices-count" data-action-workflow-notices-count aria-hidden="true">${count > 99 ? '99+' : count}</span>
		</button>
		<section class="pet-action-workflow__notices-panel" id="action-workflow-notices-panel" aria-labelledby="action-workflow-notices-title" data-action-workflow-notices-panel hidden>
			<header class="pet-action-workflow__notices-header"><h2 id="action-workflow-notices-title">待处理事项</h2><span>${escapeHtml(group.navLabel)} · ${count} 项</span></header>
			<div class="pet-action-workflow__notices-list">
				${unbound.length ? `<section class="pet-action-workflow__notices-group" aria-label="未绑定触发"><h3>未绑定触发 · ${unbound.length}</h3><ul>${unbound.map((chain) => `<li><button type="button" class="pet-ui-button pet-ui-button--ghost pet-action-workflow__notice-item" data-action-workflow-edge-unavailable="${escapeHtml(chain.id)}" data-action-workflow-edge-trigger="${escapeHtml(chain.trigger.id)}" aria-label="处理未绑定触发：${escapeHtml(chain.trigger.name)}"><span class="pet-action-workflow__notice-item-copy"><strong>${escapeHtml(chain.trigger.name)}</strong><span>尚未绑定动作组</span></span><span class="pet-action-workflow__notice-item-arrow" aria-hidden="true">›</span></button></li>`).join('')}</ul></section>` : ''}
				${actionWarnings.length ? `<section class="pet-action-workflow__notices-group" aria-label="动作提醒"><h3>动作提醒 · ${actionWarnings.length}</h3><ul>${actionWarnings.map((action) => {
					const detail = action.statusLabel === '无素材'
						? action.materialCount > 0 ? '没有启用素材' : '尚未配置素材'
						: action.templateFailureReason || action.statusLabel;
					return `<li><button type="button" class="pet-ui-button pet-ui-button--ghost pet-action-workflow__notice-item" data-action-workflow-notice-action="${escapeHtml(action.id)}" data-tone="${action.tone}" aria-label="查看${escapeHtml(action.name)}：${escapeHtml(action.statusLabel)}"><span class="pet-action-workflow__notice-item-copy"><strong>${escapeHtml(action.name)}</strong><span class="pet-action-workflow__notice-item-detail">${escapeHtml(detail)}</span></span><span class="pet-action-workflow__notice-item-arrow" aria-hidden="true">›</span></button></li>`;
				}).join('')}</ul></section>` : ''}
			</div>
		</section>
	</div>`;
}

function renderCanvasTools(zoom: number): string {
	return `<div class="pet-action-workflow__canvas-tools" role="toolbar" aria-label="画布工具" title="滚动平移 · Shift＋滚动横向平移 · Ctrl/⌘＋滚动或双指捏合缩放">
		<button type="button" class="pet-ui-icon-button" title="缩小画布" aria-label="缩小画布" data-action-workflow-zoom-out>−</button>
		<span data-action-workflow-zoom>${Math.round(zoom * 100)}%</span>
		<button type="button" class="pet-ui-icon-button" title="放大画布" aria-label="放大画布" data-action-workflow-zoom-in>+</button>
		<button type="button" class="pet-ui-button pet-ui-button--ghost" title="重置画布" aria-label="重置画布" data-action-workflow-zoom-reset>重置</button>
	</div>`;
}

function renderEdgeContextMenu(): string {
	return `<div class="pet-ui-menu pet-action-workflow__edge-context-menu" id="action-workflow-edge-menu" role="menu" aria-label="触发线路操作" data-action-workflow-edge-menu hidden>
		<div class="pet-action-workflow__edge-context-menu-label" data-action-workflow-edge-menu-label></div>
		<button class="pet-ui-menu__item pet-ui-menu__item--danger" type="button" role="menuitem" data-action-workflow-unbind-edge>解除触发绑定</button>
	</div>`;
}

function renderPoolNode(layout: ReturnType<typeof createGraphLayout>, current: boolean): string {
	if (layout.poolTop === null) return '';
	return `<div class="pet-action-workflow__graph-node pet-action-workflow__graph-node--action pet-action-workflow__graph-node--pool${current ? ' is-active' : ''}" style="left: ${ACTION_NODE.x}px; top: ${layout.poolTop}px; width: ${ACTION_NODE.width}px; --pool-node-height: ${POOL_NODE_HEIGHT}px">
		<button class="pet-action-workflow__node pet-action-workflow__node--pool" type="button" aria-expanded="false" aria-current="${current}" data-action-workflow-pool-toggle>
			<strong class="pet-action-workflow__node-title">随机自由活动 · ${layout.poolChains.length} 个动作</strong>
			<span class="pet-action-workflow__node-note">展开动作</span><span class="pet-action-workflow__pool-chevron" aria-hidden="true">⌄</span>
		</button>
	</div>`;
}

function renderGraphCanvas(data: ActionWorkflowWorkspaceData, group: WorkflowStateGroup, selectedNodeId: string, activeChainIndex: number, phase: WorkflowPhase, zoom: number, settledActionId: string | null = null, editable = false, layout = createGraphLayout(group)): string {
	const graphHeight = layout.height;
	const activeChain = group.chains[activeChainIndex];
	const activePool = activeChain !== undefined && layout.poolChains.includes(activeChain);
	const poolCurrent = phase !== 'error' && settledActionId !== null
		&& !layout.positions.has(settledActionId) && layout.poolChains.some((chain) => chain.action.id === settledActionId);
	return `
		<div class="pet-action-workflow__canvas" data-action-workflow-canvas>

			<div class="pet-action-workflow__graph-viewport" data-action-workflow-graph-viewport>
				<div class="pet-action-workflow__graph-size" style="width: ${GRAPH_WIDTH * zoom}px; height: ${graphHeight * zoom}px">
				<div class="pet-action-workflow__graph" data-action-workflow-graph style="width: ${GRAPH_WIDTH}px; height: ${graphHeight}px; transform: scale(${zoom});">
					<svg class="pet-action-workflow__graph-edges" viewBox="0 0 ${GRAPH_WIDTH} ${graphHeight}" style="width: ${GRAPH_WIDTH}px; height: ${graphHeight}px" aria-label="触发线路">
						<defs>
							<marker id="pet-action-workflow-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 z" /></marker>
							<marker id="pet-action-workflow-arrow-accent" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path class="pet-action-workflow__graph-arrow-accent" d="M 0 0 L 7 3.5 L 0 7 z" /></marker>
						</defs>
						${layout.chains.map((chain) => {
							if (!chain.trigger.bound) return '';
							const active = chain === activeChain;
							const top = layout.positions.get(chain.action.id) ?? 0;
							return `<g data-action-workflow-chain="${chain.id}" data-action-workflow-phase="${active ? phase : 'idle'}">${renderTriggerEdge(data, chain, top, layout.connectedHeight, active, phase, triggerOffset(layout.chains, chain), editable)}</g>`;
						}).join('')}
						${layout.poolTop === null ? '' : `<path class="pet-action-workflow__graph-edge${activePool && phase !== 'idle' && phase !== 'fallback' ? ' is-active' : ''}" data-action-workflow-pool-edge d="${triggerEdgePath(triggerEdgeGeometry(layout.poolTop, layout.connectedHeight, 0, POOL_NODE_HEIGHT / 2))}" />`}
						${renderActiveTraveler(layout, activeChain, phase)}
					</svg>
					${renderTriggerEdgeLabels(data, layout, editable)}
					${renderHubNode(layout.connectedHeight, phase !== 'error' && settledActionId === null)}
					${renderPoolNode(layout, poolCurrent)}
					${layout.disconnectedTop === null ? '' : `<div class="pet-action-workflow__disconnected-label" style="left: ${ACTION_NODE.x}px; top: ${layout.disconnectedTop}px" data-action-workflow-disconnected-label>未连接</div>`}
					${layout.nodes.map((action) => {
						const current = phase !== 'error' && action.id === settledActionId;
						return `<div class="pet-action-workflow__graph-node pet-action-workflow__graph-node--action${current ? ' is-active' : ''}${action.connected ? '' : ' is-disconnected'}" style="left: ${ACTION_NODE.x}px; top: ${layout.positions.get(action.id)}px; width: ${ACTION_NODE.width}px">${renderActionNode(action, selectedNodeId, current)}</div>`;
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
					<button type="button" class="pet-ui-icon-button" title="播放当前节点线路" aria-label="播放当前节点线路" data-action-workflow-replay disabled><span aria-hidden="true">▶</span></button>
					<button type="button" class="pet-ui-icon-button" title="停止试演" aria-label="停止试演" data-action-workflow-stop disabled><span aria-hidden="true">■</span></button>
				</div>
				<button type="button" class="pet-ui-icon-button pet-action-workflow__preview-toggle" aria-label="折叠实时预览" title="折叠实时预览" aria-expanded="true" data-action-workflow-preview-toggle><span aria-hidden="true">⌃</span></button>
			</header>
			<div class="pet-action-workflow__live-stage" data-action-workflow-preview-stage>
				<div class="pet-action-workflow__live-pet" data-action-workflow-runtime-pet></div>
				<div class="pet-action-workflow__live-status" role="status" aria-live="polite">
					<span class="pet-action-workflow__live-phase" data-action-workflow-live-phase>静息</span>
					<strong data-action-workflow-runtime-action>静息状态</strong>
					<span data-action-workflow-live-detail>待命</span>
				</div>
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
						<span class="pet-action-workflow__route-actions">${state.actions.slice(0, 3).map((action) => `<em>${escapeHtml(action.name)}</em>`).join('')}${state.actions.length > 3 ? `<small>+${state.actions.length - 3}</small>` : ''}</span>
						<span class="pet-action-workflow__route-fallback"><b aria-hidden="true">↘</b>${state.chains[0]?.fallback ?? '—'}</span>
					</button>
				`).join('')}
			</div>
		</section>
	`;
}

function renderWorkspace(data: ActionWorkflowWorkspaceData, group: WorkflowStateGroup, selectedNodeId: string, options: ActionWorkflowWorkspaceOptions): string {
	const editable = options.behaviorEditable ?? false;
	const action = inspectorAction(group, selectedNodeId);
	const zoom = 1;
	return `
		<div class="pet-action-workflow__window" data-action-workflow-state="${group.id}">
			<main class="pet-action-workflow__main">
				<div class="pet-ui-status-strip pet-action-workflow__status" data-action-workflow-status-strip>
					<span class="pet-ui-status-strip__label">链路</span>
					<span class="pet-ui-status-strip__meta">${group.chains.length} 条 · ${group.navLabel}</span>
				</div>
				${renderRouteOverview(data, group.id)}
				<div class="pet-action-workflow__workspace" data-action-workflow-workspace>
					<div class="pet-action-workflow__canvas-host" data-action-workflow-canvas-host>${renderGraphCanvas(data, group, selectedNodeId, -1, 'idle', zoom, null, editable)}</div>
					${renderCanvasToolbar(data, group, options)}
					${renderCanvasNotices(group)}
					${renderCanvasTools(zoom)}
					<button type="button" class="pet-ui-button pet-ui-button--ghost pet-action-workflow__pool-collapse" aria-expanded="true" data-action-workflow-pool-collapse hidden>收起随机自由活动</button>
					${editable ? renderCreateActionAffordance(group) : ''}
					${renderRuntimePreview()}
					<div class="pet-action-workflow__inspector-host" data-action-workflow-inspector-host${action ? '' : ' hidden'}>${action ? renderInspector(data, group, action, editable, options.showClipTimeline) : ''}</div>
					${editable ? renderEdgeContextMenu() : ''}
				</div>
			</main>
		</div>
		${renderMaterialPreviewOverlay()}
	`;
}

type WorkflowChain = PetActionWorkflowChain;
type WorkflowStateGroup = PetActionWorkflowStateGroup;

function setupActionWorkflowInteraction(
	root: HTMLElement,
	data: ActionWorkflowWorkspaceData,
	workspaceState: ActionWorkflowWorkspaceState,
	options: ActionWorkflowWorkspaceOptions = {},
): () => void {
	const host = root.querySelector<HTMLElement>('[data-action-workflow-demo-root], [data-action-workflow-blueprint-root]');
	if (!host) {
		return () => {};
	}

	const editable = options.behaviorEditable ?? false;
	const initialSelection = resolveWorkspaceSelection(data, workspaceState);
	let stateGroupId = initialSelection.stateGroupId;
	let playback: WorkflowPreviewState = { phase: 'idle', chain: null, lastChain: null, message: null };
	let settledActionId: string | null = null;
	let selectedPlaybackPending = true;
	let zoom = workspaceState.zoom;
	let autoFitZoom = workspaceState.autoFitZoom;
	let panX = workspaceState.canvasPanX;
	let panY = workspaceState.canvasPanY;
	let autoCenterPan = workspaceState.autoCenterPan ?? true;
	let selectedNodeId = initialSelection.selectedActionGroupId;
	const currentGroup = (): WorkflowStateGroup => data.viewModel.stateGroups.find((group) => group.id === stateGroupId)!;
	host.innerHTML = renderWorkspace(data, currentGroup(), selectedNodeId, options);
	const canvasToolbar = host.querySelector<HTMLElement>('[data-action-workflow-canvas-toolbar]')!;
	const generalSettingsButton = canvasToolbar.querySelector<HTMLButtonElement>('[data-action-workflow-general-settings]');
	const menuContainer = host.querySelector<HTMLElement>('[data-action-workflow-menu-container]')!;
	const workspaceMenu = mountActionWorkflowDropdown(menuContainer);
	const canvasHost = host.querySelector<HTMLElement>('[data-action-workflow-canvas-host]')!;
	const poolCollapseButton = host.querySelector<HTMLButtonElement>('[data-action-workflow-pool-collapse]')!;
	const createActionAnchor = host.querySelector<HTMLElement>('[data-action-workflow-create-action-anchor]');
	const canvasTools = host.querySelector<HTMLElement>('.pet-action-workflow__canvas-tools')!;
	const inspectorHost = host.querySelector<HTMLElement>('[data-action-workflow-inspector-host]')!;
	const workspace = host.querySelector<HTMLElement>('[data-action-workflow-workspace]')!;
	const edgeContextMenu = host.querySelector<HTMLElement>('[data-action-workflow-edge-menu]');
	const edgeContextMenuLabel = edgeContextMenu?.querySelector<HTMLElement>('[data-action-workflow-edge-menu-label]') ?? null;
	const edgeContextMenuAction = edgeContextMenu?.querySelector<HTMLButtonElement>('[data-action-workflow-unbind-edge]') ?? null;
	const previewHost = host.querySelector<HTMLElement>('[data-action-workflow-runtime-pet]')!;
	const previewPanel = host.querySelector<HTMLElement>('[data-action-workflow-runtime]')!;
	let edgeContextChainId: string | null = null;
	const closeEdgeContextMenu = (restoreFocus = false): void => {
		if (!edgeContextMenu) return;
		const chainId = edgeContextChainId;
		edgeContextChainId = null;
		edgeContextMenu.hidden = true;
		if (restoreFocus && chainId) {
			canvasHost.querySelector<HTMLButtonElement>(`button[data-action-workflow-edge-context-chain="${chainId}"]`)?.focus({ preventScroll: true });
		}
	};
	const openEdgeContextMenu = (chain: WorkflowChain, clientX: number, clientY: number, event?: Event): boolean => {
		if (!edgeContextMenu || !canOpenEdgeContextMenu(chain)) return false;
		event?.preventDefault();
		event?.stopPropagation();
		workspaceMenu.close();

		edgeContextChainId = chain.id;
		if (edgeContextMenuLabel) edgeContextMenuLabel.textContent = `${chain.trigger.name} · ${chain.action.name}`;
		edgeContextMenu.hidden = false;
		const workspaceBounds = workspace.getBoundingClientRect();
		const menuBounds = edgeContextMenu.getBoundingClientRect();
		const padding = 8;
		const left = Math.max(padding, Math.min(clientX - workspaceBounds.left, workspaceBounds.width - menuBounds.width - padding));
		const top = Math.max(padding, Math.min(clientY - workspaceBounds.top, workspaceBounds.height - menuBounds.height - padding));
		edgeContextMenu.style.left = `${left}px`;
		edgeContextMenu.style.top = `${top}px`;
		edgeContextMenuAction?.focus({ preventScroll: true });
		return true;
	};
	const syncFloatingPanels = (): void => {
		const compact = (canvasHost.clientWidth > 0 && canvasHost.clientWidth < 900)
			|| (canvasHost.clientHeight > 0 && canvasHost.clientHeight < 500);
		const collapsed = workspaceState.previewCollapsed ?? compact;
		if (collapsed && playback.chain) preview.dismissLines();
		previewPanel.querySelector<HTMLElement>('[data-action-workflow-preview-stage]')!.hidden = collapsed;
		const toggle = previewPanel.querySelector<HTMLButtonElement>('[data-action-workflow-preview-toggle]')!;
		toggle.setAttribute('aria-expanded', String(!collapsed));
		toggle.ariaLabel = collapsed ? '展开实时预览' : '折叠实时预览';
		toggle.title = toggle.ariaLabel;
		toggle.querySelector('span')!.textContent = collapsed ? '⌄' : '⌃';
		menuContainer.querySelector<HTMLElement>('[data-action-workflow-preview-visibility]')!.textContent = collapsed ? '展开实时预览' : '收起实时预览';
	};
	inspectorHost.scrollTop = workspaceState.inspectorScrollTop;

	const canvasViewport = (): HTMLElement =>
		canvasHost.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
	const resolveFittedZoom = (): number => {
		// The preview docks over the canvas instead of claiming a column, so the fitted view spans
		// the full viewport width.
		const available = canvasViewport().clientWidth - GRAPH_FIT_PADDING;
		if (!available || available <= 0) {
			return zoom;
		}
		return Math.min(1, Math.max(GRAPH_MIN_ZOOM, Math.floor((available / GRAPH_WIDTH) * 20) / 20));
	};
	const resolveEffectiveZoom = (): number => autoFitZoom ? resolveFittedZoom() : zoom;
	const resolvePoolCollapsed = (): boolean => {
		const group = currentGroup();
		if (!canCollapseFreeActivityPool(group)) return false;
		if (workspaceState.freeActivityPoolExpanded !== undefined) return !workspaceState.freeActivityPoolExpanded;
		const height = canvasViewport().clientHeight;
		return height > 0 && shouldCollapseFreeActivityPool(group, height, resolveFittedZoom());
	};
	let poolCollapsed = false;
	// 内容居中：左右与上下留白按内容包围盒等分；内容大于视口时退回左上角，让顶部先入镜。
	const resolveCenteredPan = (viewport: HTMLElement): { x: number; y: number } => {
		const scale = resolveEffectiveZoom();
		const bounds = graphContentBounds(currentGroup(), poolCollapsed);
		const width = (bounds.right - bounds.left) * scale;
		const height = (bounds.bottom - bounds.top) * scale;
		return {
			x: Math.max(0, (viewport.clientWidth - width) / 2 - GRAPH_CONTENT_ORIGIN.x - bounds.left * scale),
			y: Math.max(0, (viewport.clientHeight - height) / 2 - GRAPH_CONTENT_ORIGIN.y - bounds.top * scale),
		};
	};
	const resolveCanvasPan = (viewport: HTMLElement): { x: number; y: number } =>
		autoCenterPan ? resolveCenteredPan(viewport) : { x: panX, y: panY };
	/** 手动平移或缩放前，把推导出来的居中平移落成显式值，之后的增量从它继续。 */
	const materializeCanvasPan = (viewport: HTMLElement): void => {
		if (!autoCenterPan) return;
		const pan = resolveCenteredPan(viewport);
		panX = pan.x;
		panY = pan.y;
		autoCenterPan = false;
	};
	const persistWorkspaceState = (): void => {
		workspaceState.stateGroupId = stateGroupId;
		workspaceState.selectedActionGroupId = selectedNodeId || null;
		workspaceState.zoom = zoom;
		workspaceState.autoFitZoom = autoFitZoom;
		const viewport = host.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]');
		const pan = viewport ? resolveCanvasPan(viewport) : { x: panX, y: panY };
		workspaceState.canvasPanX = pan.x;
		workspaceState.canvasPanY = pan.y;
		workspaceState.autoCenterPan = autoCenterPan;
		workspaceState.inspectorScrollTop = inspectorHost.scrollTop;
	};
	persistWorkspaceState();

	// An expanded pool can extend under the centered add button after the inspector nudges
	// the column left. Prefer the gap beside the zoom tools, then the card's right edge.
	let expandedRowTops: number[] = [];
	const resolveCreateActionLeft = (createActionAnchor: HTMLElement, x: number, y: number, scale: number): number | null => {
		if (!expandedRowTops.length) return null;
		const center = workspace.clientWidth / 2;
		const width = createActionAnchor.offsetWidth;
		const left = x + ACTION_NODE.x * scale;
		const right = left + ACTION_NODE.width * scale;
		if (left >= center + width / 2 || right <= center - width / 2) return null;
		const top = createActionAnchor.offsetTop;
		const bottom = top + createActionAnchor.offsetHeight;
		const overlaps = expandedRowTops.some((row) => y + row * scale < bottom && y + (row + ACTION_NODE.height) * scale > top);
		if (!overlaps) return null;
		const toolsRight = canvasTools.offsetLeft + canvasTools.offsetWidth;
		const requiredGap = width + 2 * CREATE_ACTION_CLEARANCE;
		if (left - toolsRight >= requiredGap) return (toolsRight + left) / 2;
		const notices = workspace.querySelector<HTMLElement>('[data-action-workflow-notices]');
		const limit = notices && !notices.hidden ? notices.offsetLeft : workspace.clientWidth;
		return limit - right >= requiredGap ? right + requiredGap / 2 : null;
	};
	const syncCanvasTransform = (): void => {
		const viewport = canvasViewport();
		const graph = viewport.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		const size = graph.parentElement!;
		const scale = resolveEffectiveZoom();
		const pan = resolveCanvasPan(viewport);
		size.style.width = `${GRAPH_WIDTH * scale}px`;
		size.style.height = `${Number.parseFloat(graph.style.height) * scale}px`;
		size.style.transform = `translate(${pan.x}px, ${pan.y}px)`;
		graph.style.transform = `scale(${scale})`;
		viewport.style.backgroundSize = `${16 * scale}px ${16 * scale}px`;
		const x = size.offsetLeft + pan.x;
		const y = size.offsetTop + pan.y;
		viewport.style.backgroundPosition = `${x}px ${y}px`;
		if (createActionAnchor) {
			const addLeft = resolveCreateActionLeft(createActionAnchor, x, y, scale);
			createActionAnchor.style.left = addLeft === null ? '' : `${addLeft}px`;
			// Translate below the inspector without changing offsetTop used for collision checks.
			const underInspector = addLeft !== null && !inspectorHost.hidden
				&& addLeft + createActionAnchor.offsetWidth / 2 > inspectorHost.offsetLeft;
			const shift = underInspector ? inspectorHost.offsetTop + inspectorHost.offsetHeight - createActionAnchor.offsetTop : 0;
			createActionAnchor.style.translate = shift > 0 ? `0 ${shift}px` : '';
		}
		host.querySelector<HTMLElement>('[data-action-workflow-zoom]')!.textContent = `${Math.round(scale * 100)}%`;
		host.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-in]')!.disabled = scale >= GRAPH_MAX_ZOOM;
		host.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-out]')!.disabled = scale <= GRAPH_MIN_ZOOM;
	};
	const setCanvasZoom = (nextZoom: number, clientX?: number, clientY?: number): void => {
		const viewport = canvasViewport();
		materializeCanvasPan(viewport);
		const graphRect = viewport.querySelector<HTMLElement>('[data-action-workflow-graph]')!.getBoundingClientRect();
		const viewportRect = viewport.getBoundingClientRect();
		const previousZoom = resolveEffectiveZoom();
		zoom = Math.min(GRAPH_MAX_ZOOM, Math.max(GRAPH_MIN_ZOOM, nextZoom));
		autoFitZoom = false;
		// Keep the graph point under the pointer (or viewport center) stationary.
		panX += ((clientX ?? viewportRect.left + viewport.clientWidth / 2) - graphRect.left) * (1 - zoom / previousZoom);
		panY += ((clientY ?? viewportRect.top + viewport.clientHeight / 2) - graphRect.top) * (1 - zoom / previousZoom);
		syncCanvasTransform();
		persistWorkspaceState();
	};
	const resolveSelectedPreviewChain = (): WorkflowChain | null =>
		currentGroup().chains.find((chain) => chain.action.id === selectedNodeId && canPreviewChain(data, chain)) ?? null;
	const syncPlaybackControl = (): void => {
		const button = host.querySelector<HTMLButtonElement>('[data-action-workflow-replay]');
		if (!button) return;
		const selectedChain = selectedPlaybackPending ? resolveSelectedPreviewChain() : null;
		button.disabled = selectedPlaybackPending ? selectedChain === null : playback.lastChain === null;
		button.title = selectedPlaybackPending ? '播放当前节点线路' : '重播上次试演';
		button.ariaLabel = button.title;
		button.querySelector('span')!.textContent = selectedPlaybackPending ? '▶' : '↻';
	};

	let travelerFrame: number | null = null;
	const cancelTraveler = (): void => {
		if (travelerFrame !== null) {
			cancelAnimationFrame(travelerFrame);
			travelerFrame = null;
		}
	};
	// 光点随 renderCanvas 重建而重新生成；每次重建取消上一段飞行，只对当前阶段的光点
	// 启动一段与翻牌时长一致的 rAF 插值。重建（选择、阶段切换）会中断飞行并从新阶段重播。
	const syncTraveler = (): void => {
		cancelTraveler();
		const traveler = canvasHost.querySelector<SVGGElement>('[data-action-workflow-traveler]');
		if (!traveler) return;
		const points = ([0, 1, 2, 3] as const).map((index) => {
			const [x = 0, y = 0] = (traveler.dataset[`travelerP${index}`] ?? '').split(' ').map(Number);
			return { x, y };
		}) as [WorkflowEdgePoint, WorkflowEdgePoint, WorkflowEdgePoint, WorkflowEdgePoint];
		const [p0, p1, p2, p3] = points;
		let start: number | null = null;
		const step = (now: number): void => {
			if (!traveler.isConnected) {
				travelerFrame = null;
				return;
			}
			if (start === null) start = now;
			const t = Math.min(1, (now - start) / PET_FLIP_TRANSITION_MS);
			const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
			const m = 1 - eased;
			const x = m ** 3 * p0.x + 3 * m ** 2 * eased * p1.x + 3 * m * eased ** 2 * p2.x + eased ** 3 * p3.x;
			const y = m ** 3 * p0.y + 3 * m ** 2 * eased * p1.y + 3 * m * eased ** 2 * p2.y + eased ** 3 * p3.y;
			traveler.setAttribute('transform', `translate(${Math.round(x * 100) / 100} ${Math.round(y * 100) / 100})`);
			travelerFrame = t < 1 ? requestAnimationFrame(step) : null;
		};
		travelerFrame = requestAnimationFrame(step);
	};

	const inspector = createBlueprintInspectorControls(host, inspectorHost, data, editable, currentGroup, options.showClipTimeline);
	const { dispatchTriggerUpdate, dispatchSpeechPoseUpdate } = inspector;
	let restoringCanvasFocus = false;
	const renderCanvas = (): void => {
		const focused = document.activeElement instanceof HTMLElement && canvasHost.contains(document.activeElement)
			? document.activeElement : null;
		const focusedChain = focused?.dataset.actionWorkflowEdgeTriggerChain;
		const focusedNode = focused?.dataset.actionWorkflowNode;
		const focusedPool = focused?.hasAttribute('data-action-workflow-pool-toggle');
		const group = currentGroup();
		const activeIndex = group.chains.findIndex((chain) => chain.id === playback.chain?.id);
		const layout = createGraphLayout(group, poolCollapsed);
		canvasHost.innerHTML = renderGraphCanvas(data, group, selectedNodeId, activeIndex, playback.phase, resolveEffectiveZoom(), settledActionId, editable, layout);
		poolCollapseButton.hidden = poolCollapsed || !canCollapseFreeActivityPool(group);
		expandedRowTops = poolCollapseButton.hidden ? [] : [...layout.positions.values()];
		syncCanvasTransform();
		if (focusedChain || focusedNode || focusedPool) {
			restoringCanvasFocus = true;
			const target = Array.from(canvasHost.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
				focusedChain ? button.dataset.actionWorkflowEdgeTriggerChain === focusedChain
					: focusedNode ? button.dataset.actionWorkflowNode === focusedNode
						: button.hasAttribute('data-action-workflow-pool-toggle'),
			) ?? canvasHost.querySelector<HTMLButtonElement>('[data-action-workflow-pool-toggle]');
			(target ?? (focusedPool && !poolCollapseButton.hidden ? poolCollapseButton : null))?.focus({ preventScroll: true });
			restoringCanvasFocus = false;
		}
		syncTraveler();
	};
	const renderInspectorSelection = (): void => {
		const group = currentGroup();
		const action = inspectorAction(group, selectedNodeId);
		if (action) selectedNodeId = action.id;
		inspector.renderSelection(group, action);
	};
	const revealCanvasTarget = (target: HTMLElement): void => {
		const viewport = canvasViewport();
		const bounds = viewport.getBoundingClientRect();
		if (!bounds.width || !bounds.height) return;
		const rect = target.getBoundingClientRect();
		const offset = (start: number, end: number, min: number, max: number): number =>
			start < min ? min - start : end > max ? Math.max(min - start, max - end) : 0;
		const bottomInset = poolCollapseButton.hidden ? 48 : GRAPH_VERTICAL_UI_ALLOWANCE;
		let dy = offset(rect.top, rect.bottom, bounds.top + 12, bounds.bottom - bottomInset);
		let right = bounds.right - 12;
		let left = bounds.left + 12;
		for (const panel of [previewPanel, inspectorHost]) {
			if (panel.hidden) continue;
			const overlay = panel.getBoundingClientRect();
			if (rect.bottom + dy <= overlay.top || rect.top + dy >= overlay.bottom) continue;
			// The preview docks on the left and the inspector on the right; push the target out of
			// whichever card covers it, towards the opposite edge.
			if (overlay.left - bounds.left < bounds.right - overlay.right) {
				if (rect.left < overlay.right + 12) left = Math.max(left, overlay.right + 12);
			} else if (rect.right > overlay.left - 12) {
				right = Math.min(right, overlay.left - 12);
			}
		}
		const dx = offset(rect.left, rect.right, left, right);
		const pool = target.hasAttribute('data-action-workflow-node') && canvasHost.querySelector<HTMLElement>('[data-action-workflow-pool-toggle]');
		if (pool) {
			// A second route can leave an action selectable beside the collapsed pool. A nudge
			// for its inspector must leave the pool usable after the preview is opened.
			const poolRect = pool.getBoundingClientRect();
			const previewRect = previewPanel.getBoundingClientRect();
			if (poolRect.left + dx < previewRect.right && poolRect.right + dx > previewRect.left
				&& poolRect.top + dy < previewRect.bottom && poolRect.bottom + dy > previewRect.top) {
				const belowPreview = previewRect.bottom + 3 - poolRect.top;
				if (rect.bottom + belowPreview <= bounds.bottom - 56) dy = belowPreview;
			}
		}
		materializeCanvasPan(viewport);
		panX += dx;
		panY += dy;
		syncCanvasTransform();
		persistWorkspaceState();
	};
	const revealSelectedNode = (): void => {
		const node = Array.from(canvasHost.querySelectorAll<HTMLElement>('[data-action-workflow-node]'))
			.find((candidate) => candidate.dataset.actionWorkflowNode === selectedNodeId);
		if (node) revealCanvasTarget(node);
	};
	const setPoolExpanded = (expanded: boolean): void => {
		const group = currentGroup();
		workspaceState.freeActivityPoolExpanded = expanded;
		poolCollapsed = !expanded;
		autoCenterPan = true;
		renderCanvas();
		const poolChains = getFreeActivityPoolChains(group);
		const focusId = poolChains.find((chain) => chain.action.id === selectedNodeId)?.action.id ?? poolChains[0]?.action.id;
		const target = expanded
			? Array.from(canvasHost.querySelectorAll<HTMLButtonElement>('[data-action-workflow-node]'))
				.find((node) => node.dataset.actionWorkflowNode === focusId)
			: canvasHost.querySelector<HTMLButtonElement>('[data-action-workflow-pool-toggle]');
		target?.focus({ preventScroll: true });
		if (target) revealCanvasTarget(target);
		persistWorkspaceState();
	};
	// The preview card floats over the canvas' top-left, where short graphs keep their state anchor.
	// Nudge only the pan so that anchor stays readable; the fitted zoom never changes.
	const clearStateAnchorFromPreview = (): void => {
		const hub = canvasHost.querySelector<HTMLElement>('[data-action-workflow-node-kind="hub"]');
		if (!hub) return;
		const card = previewPanel.getBoundingClientRect();
		const hubRect = hub.getBoundingClientRect();
		if (!card.width || !hubRect.width || hubRect.right <= card.left || hubRect.left >= card.right) return;
		const nudge = card.bottom + 12 - hubRect.top;
		if (nudge <= 0) return;
		materializeCanvasPan(canvasViewport());
		panY += nudge;
		syncCanvasTransform();
		persistWorkspaceState();
	};
	const clearSelection = (restoreFocus = false): void => {
		closeEdgeContextMenu();
		const previousId = selectedNodeId;
		selectedNodeId = '';
		selectedPlaybackPending = false;
		renderInspectorSelection();
		syncPlaybackControl();
		renderCanvas();
		persistWorkspaceState();
		if (restoreFocus) {
			const previous = Array.from(canvasHost.querySelectorAll<HTMLButtonElement>('[data-action-workflow-node]'))
				.find((node) => node.dataset.actionWorkflowNode === previousId);
			(previous ?? canvasHost.querySelector<HTMLButtonElement>('[data-action-workflow-pool-toggle]')
				?? canvasToolbar.querySelector<HTMLButtonElement>('[data-action-workflow-state-option][aria-selected="true"]'))?.focus({ preventScroll: true });
		}
	};
	syncFloatingPanels();
	const preview = mountActionWorkflowPreview(previewHost, data, (state) => {
		playback = state;
		// Keep the last landed node highlighted until the next visual transition completes.
		if (state.phase === 'idle' || state.phase === 'error') settledActionId = null;
		else if (state.phase === 'action' || state.phase === 'hold') settledActionId = state.chain?.action.id ?? null;
		const panel = host.querySelector<HTMLElement>('[data-action-workflow-runtime]')!;
		panel.dataset.actionWorkflowRuntimePhase = state.phase;
		panel.querySelector<HTMLElement>('[data-action-workflow-live-phase]')!.textContent = WORKFLOW_PREVIEW_PHASE_LABELS[state.phase];
		panel.querySelector<HTMLElement>('[data-action-workflow-runtime-action]')!.textContent = state.chain?.action.name ?? '静息状态';
		const duration = state.clipDurationMs !== undefined ? formatDurationLabel(state.clipDurationMs)
			: state.chain?.fallback === '跟随工作信号' ? '持续至停止' : state.chain?.action.duration;
		panel.querySelector<HTMLElement>('[data-action-workflow-live-detail]')!.textContent = state.message
			?? (state.chain ? `${state.chain.trigger.name} · ${duration}` : '待命');
		syncPlaybackControl();
		panel.querySelector<HTMLButtonElement>('[data-action-workflow-stop]')!.disabled = !state.chain;
		renderCanvas();
	});
	const expandPreview = (): void => {
		if (previewPanel.querySelector<HTMLElement>('[data-action-workflow-preview-stage]')!.hidden) {
			workspaceState.previewCollapsed = false;
			syncFloatingPanels();
		}
		selectedPlaybackPending = false;
	};
	const handleLineTrial = (event: Event): void => {
		const detail = (event as CustomEvent<ActionWorkflowLineTrialDetail>).detail;
		if (!detail) return;
		const action = currentGroup().actions.find(candidate => candidate.id === detail.actionGroupId);
		if (!action || action.id !== selectedNodeId) return;
		expandPreview();
		preview.playLine(action, detail.line, detail.cueIndex);
	};
	host.addEventListener(ACTION_WORKFLOW_LINE_TRIAL_EVENT, handleLineTrial);

	const selectStateGroup = (nextStateGroupId: PetActionEditorStateGroupId): void => {
		canvasGestures.cancelPinch();
		closeEdgeContextMenu();
		preview.stop();
		stateGroupId = nextStateGroupId;
		poolCollapsed = resolvePoolCollapsed();
		selectedNodeId = '';
		if (generalSettingsButton) generalSettingsButton.hidden = stateGroupId !== 'free-activity';
		workspaceMenu.close();

		if (createActionAnchor) {
			menuContainer.querySelector<HTMLButtonElement>('[data-action-workflow-create-action]')!.hidden = stateGroupId === 'idle';
			menuContainer.querySelector<HTMLElement>('[data-action-workflow-create-context]')!.textContent = currentGroup().navLabel;
			menuContainer.querySelector<HTMLElement>('[role="separator"]')!.hidden = stateGroupId === 'idle';
			const createActionFloat = createActionAnchor.querySelector<HTMLButtonElement>('[data-action-workflow-create-action-float]')!;
			const label = actionGroupCreateLabel(currentGroup());
			createActionAnchor.hidden = stateGroupId === 'idle';
			createActionFloat.ariaLabel = label;
			createActionFloat.removeAttribute('title');
		}
		// 切换状态组按该组内容重新取景：居中推导重新生效，普通视图也回到它的初始位置。
		autoCenterPan = true;
		panX = 0;
		panY = 0;
		workspaceState.inspectorScrollTop = 0;
		inspectorHost.scrollTop = 0;
		host.querySelector<HTMLElement>('[data-action-workflow-state]')!.dataset.actionWorkflowState = stateGroupId;
		const currentStateSelect = canvasToolbar.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]');
		if (currentStateSelect) currentStateSelect.value = stateGroupId;
		for (const tab of canvasToolbar.querySelectorAll<HTMLElement>('[data-action-workflow-state-option]')) {
			const active = tab.dataset.actionWorkflowStateOption === stateGroupId;
			tab.setAttribute('aria-selected', String(active));
			tab.classList.toggle('is-active', active);
			tab.tabIndex = active ? 0 : -1;
		}
		host.querySelector<HTMLElement>('[data-action-workflow-notices]')!.outerHTML = renderCanvasNotices(currentGroup());
		for (const route of host.querySelectorAll<HTMLElement>('[data-action-workflow-route-state]')) {
			route.classList.toggle('is-current', route.dataset.actionWorkflowRouteState === stateGroupId);
		}
		renderInspectorSelection();
		selectedPlaybackPending = true;
		syncPlaybackControl();
	};

	const handleStateSelect = (event: Event): void => {
		const select = event.target instanceof HTMLSelectElement && event.target.matches('[data-action-workflow-state-select]')
			? event.target
			: null;
		if (select?.value) {
			selectStateGroup(select.value as PetActionEditorStateGroupId);
			renderCanvas();
			clearStateAnchorFromPreview();
			persistWorkspaceState();
		}
	};

	const closeCanvasNotices = (restoreFocus = false): void => {
		const container = host.querySelector<HTMLElement>('[data-action-workflow-notices]');
		const trigger = container?.querySelector<HTMLButtonElement>('[data-action-workflow-notices-trigger]');
		const panel = container?.querySelector<HTMLElement>('[data-action-workflow-notices-panel]');
		if (!trigger || !panel || panel.hidden) return;
		panel.hidden = true;
		trigger.setAttribute('aria-expanded', 'false');
		if (restoreFocus) trigger.focus({ preventScroll: true });
	};
	const focusNoticeDestination = (): void => {
		const target = inspectorHost.querySelector<HTMLElement>('[data-action-workflow-bind-target-menu] [data-select-menu-trigger]')
			?? inspectorHost.querySelector<HTMLElement>('[data-action-workflow-bind-pool]')
			?? inspectorHost.querySelector<HTMLElement>('[data-action-workflow-inspector-close]');
		target?.focus({ preventScroll: true });
	};
	const handleCanvasNoticesOutside = (event: Event): void => {
		const container = host.querySelector<HTMLElement>('[data-action-workflow-notices]');
		if (container && event.target instanceof Node && !container.contains(event.target)) closeCanvasNotices();
	};

	const handleClick = (event: Event): void => {
		const menu = inspectorHost.querySelector<HTMLDetailsElement>('[data-action-workflow-action-menu]');
		if (menu && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
		const button = event.target instanceof Element
			? event.target.closest<HTMLElement>('[data-action-workflow-inspector-close], [data-action-workflow-preview-toggle], [data-action-workflow-preview-visibility], [data-action-workflow-state-option], [data-action-workflow-route-state], [data-action-workflow-node], [data-action-workflow-edge-trigger-chain], [data-action-workflow-edge-unavailable], [data-action-workflow-pool-toggle], [data-action-workflow-pool-collapse], [data-action-workflow-notices-trigger], [data-action-workflow-notice-action], [data-action-workflow-zoom-in], [data-action-workflow-zoom-out], [data-action-workflow-zoom-reset], [data-action-workflow-replay], [data-action-workflow-stop], [data-action-workflow-edit-assets], [data-action-workflow-preview-action], [data-action-workflow-view-template], [data-action-workflow-preview-material], [data-action-workflow-material-preview-close], [data-action-workflow-create-action], [data-action-workflow-create-action-float], [data-action-workflow-delete], [data-action-workflow-bind-trigger], [data-action-workflow-bind-pool], [data-action-workflow-unbind-edge], [data-action-workflow-speech-pool]')
			: null;
		if (!button) {
			if (event.target instanceof Element && graphViewportFor(event.target)
				&& !event.target.closest('button, input, select, label, a')) clearSelection();
			return;
		}
		if (!host.contains(button)) return;
		if ('actionWorkflowPoolToggle' in button.dataset || 'actionWorkflowPoolCollapse' in button.dataset) {
			setPoolExpanded('actionWorkflowPoolToggle' in button.dataset);
			return;
		}
		if ('actionWorkflowNoticesTrigger' in button.dataset) {
			const panel = host.querySelector<HTMLElement>('[data-action-workflow-notices-panel]');
			if (!panel) return;
			if (!panel.hidden) {
				closeCanvasNotices(true);
				return;
			}
			workspaceMenu.close();
			closeEdgeContextMenu();
			panel.hidden = false;
			button.setAttribute('aria-expanded', 'true');
			return;
		}
		if (button.dataset.actionWorkflowUnbindEdge !== undefined) {
			const chain = edgeContextChainId
				? currentGroup().chains.find((candidate) => candidate.id === edgeContextChainId)
				: undefined;
			// 说话池线路的「解除」是退出套组 speechPose，不改 triggerBindings；其他绑定与素材保留。
			if (chain && isSpeechPoolChain(chain)) {
				closeEdgeContextMenu(true);
				if (editable) {
					dispatchSpeechPoseUpdate({ actionGroupId: chain.action.id, member: false });
				}
				return;
			}
			const previousToken = chain ? resolveUnbindableEdgeToken(chain) : null;
			if (chain && previousToken) {
				closeEdgeContextMenu(true);
				dispatchTriggerUpdate({
					actionGroupId: chain.action.id,
					previousToken,
					nextToken: null,
					nextActionGroupId: null,
					label: chain.action.name,
					operation: 'unbind',
				});
			}
			return;
		}
		if (button.dataset.actionWorkflowSpeechPool !== undefined) {
			// 加入 / 退出说话池只改套组 speechPose 成员；控制台保存后重投影，线路与按钮随之更新。
			if (!editable) return;
			const actionGroupId = button.dataset.actionWorkflowSpeechPool;
			if (!actionGroupId) return;
			dispatchSpeechPoseUpdate({ actionGroupId, member: button.dataset.member !== 'true' });
			return;
		}
		if (button.dataset.actionWorkflowStateOption) {
			if (button.dataset.actionWorkflowStateOption === stateGroupId) return;
			const select = canvasToolbar.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
			select.value = button.dataset.actionWorkflowStateOption;
			select.dispatchEvent(new Event('change', { bubbles: true }));
			return;
		}
		if ('actionWorkflowInspectorClose' in button.dataset) {
			clearSelection(true);
			return;
		}
		if ('actionWorkflowPreviewToggle' in button.dataset || 'actionWorkflowPreviewVisibility' in button.dataset) {
			workspaceState.previewCollapsed = previewPanel.querySelector('[data-action-workflow-preview-toggle]')!.getAttribute('aria-expanded') === 'true';
			syncFloatingPanels();
			if (poolCollapsed) {
				if (selectedNodeId) revealSelectedNode();
				else clearStateAnchorFromPreview();
			}
			return;
		}
		if (button.dataset.actionWorkflowMaterialPreviewClose !== undefined) {
			const preview = host.querySelector<HTMLElement>('[data-action-workflow-material-preview]');
			if (preview) preview.hidden = true;
			return;
		}
		if (button.dataset.actionWorkflowPreviewMaterial !== undefined) {
			const preview = host.querySelector<HTMLElement>('[data-action-workflow-material-preview]');
			const image = preview?.querySelector<HTMLImageElement>('[data-action-workflow-material-preview-image]');
			const label = preview?.querySelector<HTMLElement>('[data-action-workflow-material-preview-label]');
			if (preview && image && button.dataset.actionWorkflowPreviewMaterial) {
				image.src = button.dataset.actionWorkflowPreviewMaterial;
				image.alt = button.dataset.actionWorkflowPreviewMaterialLabel ?? '';
				if (label) label.textContent = button.dataset.actionWorkflowPreviewMaterialLabel ?? '';
				preview.hidden = false;
			}
			return;
		}
		if (button.dataset.actionWorkflowPreviewAction) {
			const action = currentGroup().actions.find((candidate) => candidate.id === button.dataset.actionWorkflowPreviewAction);
			if (action && action.enabledCount > 0) {
				expandPreview();
				preview.playAction(action);
			}
			return;
		}
		if (button.dataset.actionWorkflowViewTemplate) {
			const action = currentGroup().actions.find((candidate) => candidate.id === button.dataset.actionWorkflowViewTemplate);
			if (!action) return;
			persistWorkspaceState();
			host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
				bubbles: true,
				detail: {
					section: 'action-templates',
					actionGroupId: action.id,
					templateId: action.selectedAppliedActionId,
					stateGroupId,
				},
			}));
			return;
		}
		if (button.dataset.actionWorkflowDelete) {
			const action = currentGroup().actions.find((candidate) => candidate.id === button.dataset.actionWorkflowDelete);
			if (!editable || !action?.canDelete) return;
			persistWorkspaceState();
			host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_DELETE_EVENT, {
				bubbles: true,
				detail: { actionGroupId: action.id },
			}));
			return;
		} else if (editable && ('actionWorkflowCreateAction' in button.dataset || 'actionWorkflowCreateActionFloat' in button.dataset) && stateGroupId !== 'idle') {
			persistWorkspaceState();
			host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
				bubbles: true,
				detail: { section: 'action-create', stateGroupId },
			}));
			return;
		} else if (editable && button.dataset.actionWorkflowEditAssets) {
			persistWorkspaceState();
			host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
				bubbles: true,
				detail: {
					section: 'assets',
					actionGroupId: button.dataset.actionWorkflowEditAssets,
					stateGroupId,
				},
			}));
			return;
		} else if (button.dataset.actionWorkflowBindPool) {
			if (!editable) return;
			dispatchTriggerUpdate({
				actionGroupId: null,
				previousToken: null,
				nextToken: button.dataset.actionWorkflowBindPool as PetTriggerToken,
				nextActionGroupId: SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
				label: '随机自由活动池',
			});
			return;
		} else if (button.dataset.actionWorkflowBindTrigger) {
			if (!editable) return;
			const select = inspectorHost.querySelector<HTMLSelectElement>('[data-action-workflow-bind-target]');
			const nextActionGroupId = select?.value ?? '';
			if (!nextActionGroupId) return;
			dispatchTriggerUpdate({
				actionGroupId: nextActionGroupId,
				previousToken: null,
				nextToken: button.dataset.actionWorkflowBindTrigger as PetTriggerToken,
				nextActionGroupId,
				label: select?.selectedOptions[0]?.textContent?.trim() ?? nextActionGroupId,
			});
			return;
		} else if (button.dataset.actionWorkflowNoticeAction) {
			const action = currentGroup().actions.find((candidate) => candidate.id === button.dataset.actionWorkflowNoticeAction);
			if (!action) return;
			closeCanvasNotices();
			if (selectedNodeId !== action.id) inspectorHost.scrollTop = 0;
			selectedNodeId = action.id;
			renderInspectorSelection();
			selectedPlaybackPending = true;
			syncPlaybackControl();
			renderCanvas();
			revealSelectedNode();
			persistWorkspaceState();
			focusNoticeDestination();
			return;
		} else if (button.dataset.actionWorkflowEdgeUnavailable) {
			const chain = currentGroup().chains.find((candidate) => candidate.id === button.dataset.actionWorkflowEdgeUnavailable);
			if (!chain) return;
			const fromNotices = button.closest('[data-action-workflow-notices]') !== null;
			if (fromNotices) closeCanvasNotices();
			selectedNodeId = chain.action.id;
			renderInspectorSelection();
			selectedPlaybackPending = true;
			syncPlaybackControl();
			renderCanvas();
			persistWorkspaceState();
			if (fromNotices) focusNoticeDestination();
			return;
		} else if (button.dataset.actionWorkflowRouteState) {
			selectStateGroup(button.dataset.actionWorkflowRouteState as PetActionEditorStateGroupId);
		} else if (button.dataset.actionWorkflowEdgeTriggerChain) {
			const chain = currentGroup().chains.find((candidate) => candidate.id === button.dataset.actionWorkflowEdgeTriggerChain);
			if (chain && canPreviewChain(data, chain)) {
				expandPreview();
				preview.play(chain);
			}
			return;
		} else if ('actionWorkflowReplay' in button.dataset) {
			const chain = selectedPlaybackPending ? resolveSelectedPreviewChain() : null;
			if (chain) {
				expandPreview();
				preview.play(chain);
			} else if (!selectedPlaybackPending) {
				expandPreview();
				preview.replay();
			}
			return;
		} else if ('actionWorkflowStop' in button.dataset) {
			preview.stop();
			return;
		} else if (button.dataset.actionWorkflowNode && button.dataset.actionWorkflowNodeKind === 'action') {
			if (selectedNodeId !== button.dataset.actionWorkflowNode) inspectorHost.scrollTop = 0;
			selectedNodeId = button.dataset.actionWorkflowNode;
			renderInspectorSelection();
			selectedPlaybackPending = true;
			syncPlaybackControl();
		} else if ('actionWorkflowZoomIn' in button.dataset) {
			canvasGestures.cancelPinch();
			setCanvasZoom(Math.round((resolveEffectiveZoom() + 0.1) * 100) / 100);
			return;
		} else if ('actionWorkflowZoomOut' in button.dataset) {
			canvasGestures.cancelPinch();
			setCanvasZoom(Math.round((resolveEffectiveZoom() - 0.1) * 100) / 100);
			return;
		} else if ('actionWorkflowZoomReset' in button.dataset) {
			canvasGestures.cancelPinch();
			zoom = 1;
			autoFitZoom = true;
			autoCenterPan = true;
			panX = 0;
			panY = 0;
			const nextPoolCollapsed = resolvePoolCollapsed();
			if (nextPoolCollapsed !== poolCollapsed) {
				poolCollapsed = nextPoolCollapsed;
				renderCanvas();
			} else {
				syncCanvasTransform();
			}
			clearStateAnchorFromPreview();
			persistWorkspaceState();
			return;
		}
		renderCanvas();
		if (button.dataset.actionWorkflowNode) revealSelectedNode();
		persistWorkspaceState();
	};

	const handleResize = (): void => {
		syncFloatingPanels();
		const nextPoolCollapsed = resolvePoolCollapsed();
		if (nextPoolCollapsed !== poolCollapsed && autoFitZoom) {
			poolCollapsed = nextPoolCollapsed;
			autoCenterPan = true;
			renderCanvas();
		}
		if (autoFitZoom || expandedRowTops.length) syncCanvasTransform();
		if (autoFitZoom) clearStateAnchorFromPreview();
		if (selectedNodeId) revealSelectedNode();
	};
	const handleEdgeContextMenu = (event: MouseEvent): void => {
		if (!edgeContextMenu || !(event.target instanceof Element)) return;
		const target = event.target.closest<HTMLElement>('[data-action-workflow-edge-context-chain]');
		if (!target) return;
		const chainId = target.dataset.actionWorkflowEdgeContextChain;
		const chain = chainId ? currentGroup().chains.find((candidate) => candidate.id === chainId) : undefined;
		if (chain) openEdgeContextMenu(chain, event.clientX, event.clientY, event);
	};
	const handleEdgeKeyboardContextMenu = (event: KeyboardEvent): void => {
		if (!edgeContextMenu || (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey))) return;
		const target = event.target instanceof Element
			? event.target.closest<HTMLElement>('[data-action-workflow-edge-context-chain]')
			: null;
		const chainId = target?.dataset.actionWorkflowEdgeContextChain;
		const chain = chainId ? currentGroup().chains.find((candidate) => candidate.id === chainId) : undefined;
		if (!target || !chain) return;
		const bounds = target.getBoundingClientRect();
		openEdgeContextMenu(chain, bounds.left + bounds.width / 2, bounds.bottom, event);
	};
	const handleEdgeContextOutside = (event: Event): void => {
		if (edgeContextMenu && !edgeContextMenu.hidden && event.target instanceof Node && !edgeContextMenu.contains(event.target)) {
			closeEdgeContextMenu();
		}
	};
	const handleKeydown = (event: KeyboardEvent): void => {
		handleEdgeKeyboardContextMenu(event);
		if (event.defaultPrevented) return;
		if (event.key === 'Tab' && edgeContextMenu && !edgeContextMenu.hidden) {
			closeEdgeContextMenu(true);
			return;
		}
		// Tablist arrow-key roving: ArrowLeft/Right move between state-group tabs.
		if (event.target instanceof Element && event.target.closest('[data-action-workflow-state-navigation]')) {
			const tabs = Array.from(canvasToolbar.querySelectorAll<HTMLButtonElement>('[data-action-workflow-state-option]'));
			const idx = tabs.findIndex((t) => t === document.activeElement);
			if (idx !== -1) {
				let next = -1;
				if (event.key === 'ArrowRight') next = (idx + 1) % tabs.length;
				else if (event.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
				else if (event.key === 'Home') next = 0;
				else if (event.key === 'End') next = tabs.length - 1;
				if (next !== -1) {
					event.preventDefault();
					tabs[next].focus();
					tabs[next].click();
					return;
				}
			}
		}
		if (event.key !== 'Escape' || event.defaultPrevented) return;
		if (edgeContextMenu && !edgeContextMenu.hidden) {
			closeEdgeContextMenu(true);
			event.preventDefault();
			return;
		}
		const noticesPanel = host.querySelector<HTMLElement>('[data-action-workflow-notices-panel]');
		if (noticesPanel && !noticesPanel.hidden) {
			closeCanvasNotices(true);
			event.preventDefault();
			return;
		}
		const material = host.querySelector<HTMLElement>('[data-action-workflow-material-preview]');
		if (material && !material.hidden) {
			material.hidden = true;
			event.preventDefault();
			return;
		}
		const menu = inspectorHost.querySelector<HTMLDetailsElement>('[data-action-workflow-action-menu][open]');
		if (menu) {
			menu.open = false;
			menu.querySelector<HTMLElement>('summary')?.focus();
			event.preventDefault();
			return;
		}
		if (selectedNodeId) {
			event.preventDefault();
			clearSelection(true);
		}
	};

	host.addEventListener('click', handleClick);
	host.addEventListener('contextmenu', handleEdgeContextMenu);
	host.addEventListener('input', inspector.handleInput);
	host.addEventListener('change', inspector.handleChange);
	host.addEventListener('click', inspector.handleDisplayClick);
	host.addEventListener('keydown', handleKeydown);
	document.addEventListener('pointerdown', handleEdgeContextOutside, true);
	document.addEventListener('pointerdown', handleCanvasNoticesOutside, true);
	document.addEventListener('focusin', handleCanvasNoticesOutside);
	const canvasGestures = mountWorkflowCanvasGestures(canvasHost, {
		onDragStart: () => materializeCanvasPan(canvasViewport()),
		onPan(dx, dy, viewport) {
			if (viewport) materializeCanvasPan(viewport);
			panX += dx;
			panY += dy;
			syncCanvasTransform();
			persistWorkspaceState();
		},
		onZoom: (update, clientX, clientY) => setCanvasZoom(update(resolveEffectiveZoom()), clientX, clientY),
		onKeyboardFocus(target) {
			if (!restoringCanvasFocus) revealCanvasTarget(target);
		},
	});
	host.addEventListener('change', handleStateSelect);
	const openGeneralSettings = (): void => {
		host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
			bubbles: true,
			detail: { section: 'general' },
		}));
	};
	generalSettingsButton?.addEventListener('click', openGeneralSettings);
	window.addEventListener('resize', handleResize);
	const canvasResizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(handleResize);
	canvasResizeObserver?.observe(canvasHost);
	if (canCollapseFreeActivityPool(currentGroup())) {
		poolCollapsed = resolvePoolCollapsed();
		renderCanvas();
		clearStateAnchorFromPreview();
	}
	if (workspaceState.revealSelectedAction) {
		if (poolCollapsed && !createGraphLayout(currentGroup(), true).positions.has(selectedNodeId)
			&& getFreeActivityPoolChains(currentGroup()).some((chain) => chain.action.id === selectedNodeId)) {
			workspaceState.freeActivityPoolExpanded = true;
			poolCollapsed = false;
			renderCanvas();
		}
		const viewport = canvasHost.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]');
		const top = createGraphLayout(currentGroup(), poolCollapsed).positions.get(selectedNodeId);
		if (viewport && top !== undefined) {
			// 显式取景：落到具体平移值后，居中推导不再覆盖它。
			autoCenterPan = false;
			panY = viewport.clientHeight / 3 - top * resolveEffectiveZoom();
			panX = viewport.clientWidth / 2 - (ACTION_NODE.x + ACTION_NODE.width / 2) * resolveEffectiveZoom();
			syncCanvasTransform();
		}
		workspaceState.revealSelectedAction = false;
		revealSelectedNode();
		persistWorkspaceState();
	}

	return () => {
		workspaceMenu.destroy();
		inspector.dispose();
		generalSettingsButton?.removeEventListener('click', openGeneralSettings);
		canvasGestures.destroy();
		cancelTraveler();
		persistWorkspaceState();
		preview.destroy();
		host.removeEventListener(ACTION_WORKFLOW_LINE_TRIAL_EVENT, handleLineTrial);
		host.removeEventListener('click', handleClick);
		host.removeEventListener('contextmenu', handleEdgeContextMenu);
		host.removeEventListener('input', inspector.handleInput);
		host.removeEventListener('change', inspector.handleChange);
		host.removeEventListener('click', inspector.handleDisplayClick);
		host.removeEventListener('keydown', handleKeydown);
		document.removeEventListener('pointerdown', handleEdgeContextOutside, true);
		document.removeEventListener('pointerdown', handleCanvasNoticesOutside, true);
		document.removeEventListener('focusin', handleCanvasNoticesOutside);
		host.removeEventListener('change', handleStateSelect);
		window.removeEventListener('resize', handleResize);
		canvasResizeObserver?.disconnect();
	};
}

export function renderActionWorkflowWorkspace(
	data: ActionWorkflowWorkspaceData,
	workspaceState: ActionWorkflowWorkspaceState = createDefaultActionWorkflowWorkspaceState(),
	options: ActionWorkflowWorkspaceOptions = {},
): string {
	const selection = resolveWorkspaceSelection(data, workspaceState);
	const defaultGroup = data.viewModel.stateGroups.find(
		(group) => group.id === selection.stateGroupId,
	) ?? data.viewModel.stateGroups[0];

	return `
		<section class="pet-playground-demo pet-action-workflow" data-action-workflow-demo-root data-action-workflow-blueprint-root>
				${defaultGroup ? renderWorkspace(data, defaultGroup, selection.selectedActionGroupId, options) : ''}
		</section>
	`.trim();
}

export function mountActionWorkflowWorkspace(
	root: HTMLElement,
	data: ActionWorkflowWorkspaceData,
	workspaceState: ActionWorkflowWorkspaceState = createDefaultActionWorkflowWorkspaceState(),
	options: ActionWorkflowWorkspaceOptions = {},
): () => void {
	return setupActionWorkflowInteraction(root, data, workspaceState, options);
}
