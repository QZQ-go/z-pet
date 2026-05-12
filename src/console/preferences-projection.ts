import { createDefaultPetAiPersona } from "../ai/pet-ai-persona";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import {
	applySavedAppearanceSources,
	createSuiteScopedAppearanceSources,
} from "../state/pet-appearance-preferences";
import type { PetPreferences } from "../state/pet-preferences";
import {
	createPetTraitsDraftFromPersona,
	type PetTraitsDraft,
} from "./persona";

export interface ConsolePreferencesProjection {
	appearanceConfig: PetAppearanceConfig;
	traitsDraft: PetTraitsDraft;
}

export function createConsolePreferencesProjection({
	appearance,
	preferences,
}: {
	appearance: PetAppearanceConfig;
	preferences: PetPreferences;
}): ConsolePreferencesProjection {
	return {
		appearanceConfig: applySavedAppearanceSources(
			appearance,
			createSuiteScopedAppearanceSources({
				appearanceSources: preferences.appearanceSources,
				suiteLibrary: preferences.suiteLibrary,
			}),
		),
		traitsDraft: createPetTraitsDraftFromPersona(
			preferences.aiPersona ?? createDefaultPetAiPersona(),
		),
	};
}
