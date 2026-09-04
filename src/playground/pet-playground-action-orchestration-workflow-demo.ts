import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from '../state/pet-system-suite-template';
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

function renderTriggerNode(chain: WorkflowChain): string {
	return `
		<button
			class="pet-action-workflow__node pet-action-workflow__node--trigger"
			type="button"
			data-action-workflow-node="${chain.trigger.id}"
			data-action-workflow-node-kind="trigger"
			aria-pressed="false"
		>
			<span class="pet-action-workflow__node-kicker">触发入口 · ${chain.trigger.source}</span>
			<strong class="pet-action-workflow__node-title">${chain.trigger.name}</strong>
			${chain.trigger.bound ? renderWorkflowChip('已绑定', 'success') : renderWorkflowChip('未绑定', 'neutral')}
		</button>
	`;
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
				${renderWorkflowChip(action.statusLabel, action.tone)}
			</span>
		</button>
	`;
}

function renderFallbackNode(chain: WorkflowChain): string {
	return `
		<div
			class="pet-action-workflow__node pet-action-workflow__node--fallback"
			data-action-workflow-node="${chain.id}-fallback"
			data-action-workflow-node-kind="fallback"
		>
			<span class="pet-action-workflow__node-kicker">回落目标</span>
			<strong class="pet-action-workflow__node-title">${chain.fallback}</strong>
		</div>
	`;
}

function renderChain(chain: WorkflowChain, selectedNodeId: string): string {
	return `
		<li class="pet-action-workflow__chain" data-action-workflow-chain="${chain.id}">
			${renderTriggerNode(chain)}
			<span class="pet-action-workflow__edge" aria-hidden="true"></span>
			${renderActionNode(chain, selectedNodeId)}
			<span class="pet-action-workflow__edge" aria-hidden="true"></span>
			${renderFallbackNode(chain)}
		</li>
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

function renderWorkspace(group: WorkflowStateGroup, selectedNodeId: string): string {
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
					<span class="pet-ui-status-strip__meta">${group.chains.length} 条 · ${group.navLabel}</span>
				</div>
				<div class="pet-action-workflow__workspace">
					<div class="pet-action-workflow__canvas" data-action-workflow-canvas>
						<ol class="pet-action-workflow__chain-list">
							${group.chains.map((chain) => renderChain(chain, selectedNodeId)).join('')}
						</ol>
					</div>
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
	let selectedNodeId =
		ACTION_WORKFLOW_VIEW_MODEL.stateGroups.find((group) => group.id === stateGroupId)?.chains[0]?.action.id ??
		ACTION_WORKFLOW_VIEW_MODEL.stateGroups[0]?.chains[0]?.action.id ??
		'';

	const render = (): void => {
		const group = ACTION_WORKFLOW_VIEW_MODEL.stateGroups.find((state) => state.id === stateGroupId) ??
			ACTION_WORKFLOW_VIEW_MODEL.stateGroups[0];
		if (!group) {
			return;
		}
		if (!group.chains.some((chain) => chain.action.id === selectedNodeId)) {
			selectedNodeId = group.chains[0].action.id;
		}
		host.innerHTML = renderWorkspace(group, selectedNodeId);
		for (const button of host.querySelectorAll<HTMLButtonElement>('[data-action-workflow-state-nav], [data-action-workflow-node]')) {
			button.addEventListener('click', handleClick);
		}
	};

	const handleClick = (event: Event): void => {
		const button = event.currentTarget as HTMLButtonElement;
		if (button.dataset.actionWorkflowStateNav) {
			stateGroupId = button.dataset.actionWorkflowStateNav as PetActionEditorStateGroupId;
		} else if (button.dataset.actionWorkflowNode && button.dataset.actionWorkflowNodeKind === 'action') {
			selectedNodeId = button.dataset.actionWorkflowNode;
		}
		render();
	};

	render();

	return () => {
		for (const button of host.querySelectorAll<HTMLButtonElement>('[data-action-workflow-state-nav], [data-action-workflow-node]')) {
			button.removeEventListener('click', handleClick);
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
