import type { PetVisualSlot } from './pet-appearance';
import {
	DEFAULT_PET_REST_CONFIG,
	type PetRuntimeRestConfig,
} from './pet-runtime-contract';
import {
	loadPetPreferences,
	savePetPreferences,
} from './pet-preferences';

interface CreatePetControlSurfaceSettingsOptions {
	preferencesStorage: Pick<Storage, 'getItem' | 'setItem'>;
	initialRestConfig: PetRuntimeRestConfig;
	initialAppearanceSources: Partial<Record<PetVisualSlot, string>>;
	initialAppearancePreviewSources: Partial<Record<PetVisualSlot, string>>;
}

export function createPetControlSurfaceSettings({
	preferencesStorage,
	initialRestConfig,
	initialAppearanceSources,
	initialAppearancePreviewSources,
}: CreatePetControlSurfaceSettingsOptions) {
	let activeRestConfig: PetRuntimeRestConfig = { ...initialRestConfig };
	let activeAppearanceSources: Partial<Record<PetVisualSlot, string>> = { ...initialAppearanceSources };
	let currentAppearancePreviewSources: Partial<Record<PetVisualSlot, string>> = { ...initialAppearancePreviewSources };

	function persist(petScale?: number): void {
		const persistedPreferences = loadPetPreferences(preferencesStorage);

		savePetPreferences(preferencesStorage, {
			petScale: petScale ?? persistedPreferences.petScale,
			restConfig: activeRestConfig,
			appearanceSources: activeAppearanceSources,
			terminalActionGroupSettings: persistedPreferences.terminalActionGroupSettings,
			galleryItems: persistedPreferences.galleryItems,
			dividerPercent: persistedPreferences.dividerPercent,
		});
	}

	return {
		getRestConfig(): PetRuntimeRestConfig {
			return { ...activeRestConfig };
		},
		getAppearanceSources(): Partial<Record<PetVisualSlot, string>> {
			return { ...activeAppearanceSources };
		},
		getAppearancePreviewSources(): Partial<Record<PetVisualSlot, string>> {
			return { ...currentAppearancePreviewSources };
		},
		persistScale(petScale: number): void {
			persist(petScale);
		},
		updateRestConfig(restConfig: PetRuntimeRestConfig): void {
			activeRestConfig = { ...restConfig };
			persist();
		},
		setAppearanceSource(slot: PetVisualSlot, source: string): void {
			activeAppearanceSources = {
				...activeAppearanceSources,
				[slot]: source,
			};
			currentAppearancePreviewSources = {
				...currentAppearancePreviewSources,
				[slot]: source,
			};
			persist();
		},
		resetAppearanceSource(slot: PetVisualSlot): void {
			activeAppearanceSources = Object.fromEntries(
				Object.entries(activeAppearanceSources).filter(
					([currentSlot]) => currentSlot !== slot,
				),
			) as Partial<Record<PetVisualSlot, string>>;
			currentAppearancePreviewSources = {
				...currentAppearancePreviewSources,
				[slot]: initialAppearancePreviewSources[slot] ?? '',
			};
			persist();
		},
		reset(): void {
			activeRestConfig = { ...DEFAULT_PET_REST_CONFIG };
			activeAppearanceSources = {};
			currentAppearancePreviewSources = { ...initialAppearancePreviewSources };
			persist();
		},
	};
}
