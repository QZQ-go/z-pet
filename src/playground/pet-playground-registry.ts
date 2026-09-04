import { petPlaygroundActionOrchestrationWorkflowDemo } from './pet-playground-action-orchestration-workflow-demo';
import { petPlaygroundActionReviewDemo } from './pet-playground-action-review-demo';
import { petPlaygroundConsoleBlueprintDemo } from './pet-playground-console-blueprint-demo';
import { petPlaygroundGalleryImageDetailWindowDemo } from './pet-playground-gallery-image-detail-window-demo';
import { petPlaygroundLabBlueprintDemo } from './pet-playground-lab-blueprint-demo';
import { petPlaygroundUiGovernanceDemo } from './pet-playground-ui-governance-demo';
import {
	petPlaygroundConversationWorkspaceBlueprintDemo,
	petPlaygroundSettingsWorkspaceBlueprintDemo,
} from './pet-playground-workspace-blueprint-demo';

export interface PetPlaygroundDemoDefinition {
	id: string;
	label: string;
	description: string;
	render(): string;
	setup(container: HTMLElement): () => void;
}

export const PET_PLAYGROUND_DEFAULT_DEMO_ID = 'gallery-image-detail-window';

export const PET_PLAYGROUND_DEMOS: PetPlaygroundDemoDefinition[] = [
	petPlaygroundUiGovernanceDemo,
	petPlaygroundConsoleBlueprintDemo,
	petPlaygroundLabBlueprintDemo,
	petPlaygroundConversationWorkspaceBlueprintDemo,
	petPlaygroundSettingsWorkspaceBlueprintDemo,
	petPlaygroundGalleryImageDetailWindowDemo,
	petPlaygroundActionReviewDemo,
	petPlaygroundActionOrchestrationWorkflowDemo,
];

export function getPetPlaygroundDemoById(id: string | null): PetPlaygroundDemoDefinition | undefined {
	if (!id) {
		return undefined;
	}

	return PET_PLAYGROUND_DEMOS.find((demo) => demo.id === id);
}
