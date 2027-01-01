import {
	mountActionWorkflowWorkspace,
	renderActionWorkflowWorkspace,
} from '../action-authoring/action-workflow-workspace';
import { createActionWorkflowPreviewData } from '../action-authoring/pet-action-workflow-preview';
import { petPlaygroundMotionReelDemo } from './pet-playground-motion-reel-demo';
import { petPlaygroundTouchBounceDemo } from './pet-playground-touch-bounce-demo';
import { petPlaygroundUiGovernanceDemo } from './pet-playground-ui-governance-demo';

export interface PetPlaygroundDemoDefinition {
	id: string;
	label: string;
	description: string;
	render(): string;
	setup(container: HTMLElement): () => void;
}

export const PET_PLAYGROUND_DEFAULT_DEMO_ID = 'action-orchestration-workflow';

const ACTION_WORKFLOW_DATA = createActionWorkflowPreviewData();

export const petPlaygroundActionOrchestrationWorkflowDemo: PetPlaygroundDemoDefinition = {
	id: 'action-orchestration-workflow',
	label: '交互蓝图',
	description: '查看并试演当前桌宠的触发入口、动作组与回落线路',
	render: () => renderActionWorkflowWorkspace(ACTION_WORKFLOW_DATA),
	setup: (root) => mountActionWorkflowWorkspace(root, ACTION_WORKFLOW_DATA),
};

export const PET_PLAYGROUND_DEMOS: PetPlaygroundDemoDefinition[] = [
	petPlaygroundUiGovernanceDemo,
	petPlaygroundActionOrchestrationWorkflowDemo,
	petPlaygroundMotionReelDemo,
	...(import.meta.env.DEV ? [petPlaygroundTouchBounceDemo] : []),
];

export function getPetPlaygroundDemoById(id: string | null): PetPlaygroundDemoDefinition | undefined {
	if (!id) {
		return undefined;
	}

	return PET_PLAYGROUND_DEMOS.find((demo) => demo.id === id);
}
