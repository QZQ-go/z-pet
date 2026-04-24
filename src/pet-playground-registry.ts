import { petPlaygroundActionGroupCardRefactorDemo } from './pet-playground-action-group-card-refactor-demo';
import { petPlaygroundActionReviewDemo } from './pet-playground-action-review-demo';
import { petPlaygroundConsoleToastDemo } from './pet-playground-console-toast-demo';
import { petPlaygroundGalleryImageDetailWindowDemo } from './pet-playground-gallery-image-detail-window-demo';

export interface PetPlaygroundDemoDefinition {
	id: string;
	label: string;
	description: string;
	render(): string;
	setup(container: HTMLElement): () => void;
}

export const PET_PLAYGROUND_DEFAULT_DEMO_ID = 'gallery-image-detail-window';

export const PET_PLAYGROUND_DEMOS: PetPlaygroundDemoDefinition[] = [
	petPlaygroundGalleryImageDetailWindowDemo,
	petPlaygroundActionReviewDemo,
	petPlaygroundConsoleToastDemo,
	petPlaygroundActionGroupCardRefactorDemo,
];

export function getPetPlaygroundDemoById(id: string | null): PetPlaygroundDemoDefinition | undefined {
	if (!id) {
		return undefined;
	}

	return PET_PLAYGROUND_DEMOS.find((demo) => demo.id === id);
}
