import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { PetRuntimeRestConfig } from '../runtime/pet-runtime-contract';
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

	function persistScale(petScale: number): void {
		preferencesService.setPetScale(petScale);
	}

	return {
		getRestConfig(): PetRuntimeRestConfig {
			return { ...getSnapshot().restConfig };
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
		persistScale(petScale: number): void {
			persistScale(petScale);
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
