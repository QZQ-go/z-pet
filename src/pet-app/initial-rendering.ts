import type { PetAppearanceConfig, PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetPerformancePowerMode } from "../runtime/pet-performance-profile";
import type { PetSchedulerConfig } from "../runtime/pet-runtime-contract";
import { renderPetStage } from "../runtime/pet-stage";
import type { PetMode } from "../runtime/pet-state";
import { createInitialPetAppStageViewModel } from "./initial-view-model";

interface RenderInitialPetAppStageOptions {
	mode: PetMode;
	frontAssetSrc: string;
	backAssetSrc: string;
	petScale: number;
	schedulerConfig: PetSchedulerConfig;
	performancePowerMode: PetPerformancePowerMode;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
}

export function renderInitialPetAppStage({
	mode,
	frontAssetSrc,
	backAssetSrc,
	petScale,
	schedulerConfig,
	performancePowerMode,
	appearance,
	appearanceSources,
}: RenderInitialPetAppStageOptions): string {
	return renderPetStage(createInitialPetAppStageViewModel({
		mode,
		frontAssetSrc,
		backAssetSrc,
		petScale,
		schedulerConfig,
		performancePowerMode,
		appearance,
		appearanceSources,
	}));
}
