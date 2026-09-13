import { petPlaygroundActionOrchestrationWorkflowDemo } from './pet-playground-action-orchestration-workflow-demo';
import { petPlaygroundLabBlueprintDemo } from './pet-playground-lab-blueprint-demo';
import { petPlaygroundUiGovernanceDemo } from './pet-playground-ui-governance-demo';

export interface PetPlaygroundDemoDefinition {
	id: string;
	label: string;
	description: string;
	render(): string;
	setup(container: HTMLElement): () => void;
}

export const PET_PLAYGROUND_DEFAULT_DEMO_ID = 'action-orchestration-workflow';

export const PET_PLAYGROUND_DEMOS: PetPlaygroundDemoDefinition[] = [
	petPlaygroundUiGovernanceDemo,
	petPlaygroundLabBlueprintDemo,
	petPlaygroundActionOrchestrationWorkflowDemo,
];

export function getPetPlaygroundDemoById(id: string | null): PetPlaygroundDemoDefinition | undefined {
	if (!id) {
		return undefined;
	}

	return PET_PLAYGROUND_DEMOS.find((demo) => demo.id === id);
}
