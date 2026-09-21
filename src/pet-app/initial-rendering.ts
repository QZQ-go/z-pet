import { renderPetStage } from "../runtime/pet-stage";
import type { PetMode } from "../runtime/pet-state";
import { createInitialPetAppStageViewModel } from "./initial-view-model";

interface RenderInitialPetAppStageOptions {
	mode: PetMode;
	frontAssetSrc: string;
	backAssetSrc: string;
	petScale: number;
}

export function renderInitialPetAppStage({
	mode,
	frontAssetSrc,
	backAssetSrc,
	petScale,
}: RenderInitialPetAppStageOptions): string {
	return renderPetStage(createInitialPetAppStageViewModel({
		mode,
		frontAssetSrc,
		backAssetSrc,
		petScale,
	}));
}
