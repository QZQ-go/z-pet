import { petPlaygroundActionReviewDemo } from './pet-playground-action-review-demo';
import { petPlaygroundControlPanelImagePickerDrillInDemo } from './pet-playground-control-panel-image-picker-drill-in-demo';
import { petPlaygroundControlPanelImagePickerSideSlideDemo } from './pet-playground-control-panel-image-picker-side-slide-demo';
import { petPlaygroundDesignDraftsDemo } from './pet-playground-design-drafts-demo';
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
	petPlaygroundDesignDraftsDemo,
	petPlaygroundControlPanelImagePickerDrillInDemo,
	petPlaygroundControlPanelImagePickerSideSlideDemo,
];

export function getPetPlaygroundDemoById(id: string | null): PetPlaygroundDemoDefinition | undefined {
	if (!id) {
		return undefined;
	}

	return PET_PLAYGROUND_DEMOS.find((demo) => demo.id === id);
}
