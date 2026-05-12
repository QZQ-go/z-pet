import type { PetAppearanceConfig, PetVisualSlot } from "../asset-store/pet-appearance";
import {
	applySavedAppearanceSources,
	createSuiteScopedAppearanceSources,
} from "../state/pet-appearance-preferences";
import type { PetPreferences } from "../state/pet-preferences";

export interface PetAppAppearanceSnapshot {
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
}

export function createPetAppAppearanceSnapshotFromPreferences({
	baseAppearance,
	preferences,
}: {
	baseAppearance: PetAppearanceConfig;
	preferences: Pick<PetPreferences, "appearanceSources" | "suiteLibrary">;
}): PetAppAppearanceSnapshot {
	const appearanceSources = createSuiteScopedAppearanceSources({
		appearanceSources: preferences.appearanceSources,
		suiteLibrary: preferences.suiteLibrary,
	});
	const appearance = applySavedAppearanceSources(
		baseAppearance,
		appearanceSources,
	);

	return {
		appearance,
		appearanceSources,
	};
}
