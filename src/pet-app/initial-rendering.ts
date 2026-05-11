import {
	createPetStageVisualSnapshot,
	type PetAppearanceConfig,
	type PetVisualSlot,
} from "../pet-appearance";
import {
	createAppearancePreviewSources,
	createCustomizedSlots,
} from "../state/pet-appearance-preferences";
import type { PetRuntimeRestConfig } from "../runtime/pet-runtime-contract";
import { renderPetStage } from "../runtime/pet-stage";
import type { PetMode } from "../runtime/pet-state";

interface RenderInitialPetAppStageOptions {
	mode: PetMode;
	frontAssetSrc: string;
	backAssetSrc: string;
	petScale: number;
	restConfig: PetRuntimeRestConfig;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
}

export function renderInitialPetAppStage({
	mode,
	frontAssetSrc,
	backAssetSrc,
	petScale,
	restConfig,
	appearance,
	appearanceSources,
}: RenderInitialPetAppStageOptions): string {
	return renderPetStage({
		visualSnapshot: createPetStageVisualSnapshot({
			mode,
			frontAssetSrc,
			backAssetSrc,
		}),
		petScale,
		settingsUi: {
			isOpen: false,
			idleRestDelayMs: restConfig.idleRestDelayMs,
			restDurationMs: restConfig.restDurationMs,
			appearancePreviewSources:
				createAppearancePreviewSources(appearance),
			customizedSlots: createCustomizedSlots(appearanceSources),
		},
		resizeUi: {
			isMenuOpen: false,
			menuX: 0,
			menuY: 0,
			isEditing: false,
			scaleLabel: "100%",
		},
	});
}
