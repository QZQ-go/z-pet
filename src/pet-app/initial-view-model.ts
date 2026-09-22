import {
	createPetStageVisualSnapshot,
} from "../asset-store/pet-appearance";
import type { RenderPetStageOptions } from "../runtime/pet-stage";
import type { PetMode } from "../runtime/pet-state";
import { getPetContextMenuGroups } from "./pet-context-menu-actions";

export interface CreateInitialPetAppStageViewModelOptions {
	mode: PetMode;
	frontAssetSrc: string;
	backAssetSrc: string;
	petScale: number;
}

export function createInitialPetAppStageViewModel({
	mode,
	frontAssetSrc,
	backAssetSrc,
	petScale,
}: CreateInitialPetAppStageViewModelOptions): RenderPetStageOptions {
	return {
		visualSnapshot: createPetStageVisualSnapshot({
			mode,
			frontAssetSrc,
			backAssetSrc,
		}),
		petScale,
		contextMenuGroups: getPetContextMenuGroups("desktop"),
		resizeUi: {
			isMenuOpen: false,
			menuX: 0,
			menuY: 0,
			isEditing: false,
			scaleLabel: "100%",
		},
	};
}
