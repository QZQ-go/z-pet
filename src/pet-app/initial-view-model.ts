import {
	createPetStageVisualSnapshot,
	type PetAppearanceConfig,
	type PetVisualSlot,
} from "../asset-store/pet-appearance";
import {
	createAppearancePreviewSources,
	createCustomizedSlots,
} from "../state/pet-appearance-preferences";
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG, type PetRuntimeRestConfig, type PetSchedulerConfig } from "../runtime/pet-runtime-contract";
import type { PetPerformancePowerMode } from "../runtime/pet-performance-profile";
import type { RenderPetStageOptions } from "../runtime/pet-stage";
import type { PetMode } from "../runtime/pet-state";
import { getPetContextMenuGroups } from "./pet-context-menu-actions";

export interface CreateInitialPetAppStageViewModelOptions {
	mode: PetMode;
	frontAssetSrc: string;
	backAssetSrc: string;
	petScale: number;
	schedulerConfig?: PetSchedulerConfig;
	restConfig?: PetRuntimeRestConfig;
	performancePowerMode?: PetPerformancePowerMode;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
}

export function createInitialPetAppStageViewModel({
	mode,
	frontAssetSrc,
	backAssetSrc,
	petScale,
	schedulerConfig,
	restConfig,
	performancePowerMode = "default",
	appearance,
	appearanceSources,
}: CreateInitialPetAppStageViewModelOptions): RenderPetStageOptions {
	const effectiveSchedulerConfig = schedulerConfig ?? {
		freeActivityDelayMs: restConfig?.idleRestDelayMs ?? DEFAULT_PET_SCHEDULER_CONFIG.freeActivityDelayMs,
		freeActivityDelayJitterMs: restConfig?.idleRestDelayJitterMs ?? DEFAULT_PET_SCHEDULER_CONFIG.freeActivityDelayJitterMs,
	};

	return {
		visualSnapshot: createPetStageVisualSnapshot({
			mode,
			frontAssetSrc,
			backAssetSrc,
		}),
		petScale,
		contextMenuGroups: getPetContextMenuGroups("desktop", {
			mode,
			performancePowerMode,
		}),
		settingsUi: {
			isOpen: false,
			idleRestDelayMs: effectiveSchedulerConfig.freeActivityDelayMs,
			restDurationMs: restConfig?.restDurationMs ?? DEFAULT_PET_REST_CONFIG.restDurationMs,
			performancePowerMode,
			appearancePreviewSources: createAppearancePreviewSources(appearance),
			customizedSlots: createCustomizedSlots(appearanceSources),
		},
		resizeUi: {
			isMenuOpen: false,
			menuX: 0,
			menuY: 0,
			isEditing: false,
			scaleLabel: "100%",
		},
	};
}
