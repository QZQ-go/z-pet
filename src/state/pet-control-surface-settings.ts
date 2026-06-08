import type { PetVisualSlot } from '../asset-store/pet-appearance';
import { DEFAULT_PET_REST_CONFIG, type PetRuntimeRestConfig } from '../runtime/pet-runtime-contract';
import type { PetPreferencesService } from './pet-preferences-service';

interface CreatePetControlSurfaceSettingsOptions {
	preferencesService: PetPreferencesService;
	resolveAppearancePreviewSources: () => Partial<Record<PetVisualSlot, string>>;
}

export function createPetControlSurfaceSettings({
	preferencesService,
	resolveAppearancePreviewSources,
}: CreatePetControlSurfaceSettingsOptions) {
	function getSnapshot() {
		return preferencesService.getSnapshot();
	}

	function saveConfiguredScale(petScale: number): void {
		preferencesService.setConfiguredPetScale(petScale);
	}

	return {
		getRestConfig(): PetRuntimeRestConfig {
			const { restConfig, schedulerConfig } = getSnapshot();
			return {
				...(restConfig ?? DEFAULT_PET_REST_CONFIG),
				idleRestDelayMs: schedulerConfig?.freeActivityDelayMs ?? DEFAULT_PET_REST_CONFIG.idleRestDelayMs,
				idleRestDelayJitterMs: schedulerConfig?.freeActivityDelayJitterMs ?? DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
			};
		},
		getAppearanceSources(): Partial<Record<PetVisualSlot, string>> {
			return { ...getSnapshot().appearanceSources };
		},
		getAppearancePreviewSources(): Partial<Record<PetVisualSlot, string>> {
			return {
				...resolveAppearancePreviewSources(),
				...getSnapshot().appearanceSources,
			};
		},
		saveConfiguredScale(petScale: number): void {
			saveConfiguredScale(petScale);
		},
		updateRestConfig(restConfig: PetRuntimeRestConfig): void {
			preferencesService.setRestConfig(restConfig);
		},
		setAppearanceSource(slot: PetVisualSlot, source: string): void {
			preferencesService.setAppearanceSource(slot, source);
		},
		resetAppearanceSource(slot: PetVisualSlot): void {
			preferencesService.resetAppearanceSource(slot);
		},
		reset(): void {
			preferencesService.resetSurfaceEditablePreferences();
		},
	};
}
