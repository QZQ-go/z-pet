import {
	createDefaultPetAiPersona,
	createEmptyPetAiPersona,
} from "../ai/pet-ai-persona";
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
	const traitsDraft = createPetTraitsDraftFromPersona(
		preferences.aiPersona ?? createEmptyPetAiPersona(),
	);

	return {
		appearanceConfig: applySavedAppearanceSources(
			appearance,
			createSuiteScopedAppearanceSources({
				appearanceSources: preferences.appearanceSources,
				suiteLibrary: preferences.suiteLibrary,
			}),
		),
		traitsDraft: normalizeTraitsDraftAvatarFallback(traitsDraft),
	};
}

function normalizeTraitsDraftAvatarFallback(
	traitsDraft: PetTraitsDraft,
): PetTraitsDraft {
	const defaultAvatarSrc = createDefaultPetAiPersona().identity.avatarSrc?.trim();
	const normalizedAvatarSrc = traitsDraft.avatarSrc.trim();

	if (defaultAvatarSrc && normalizedAvatarSrc === defaultAvatarSrc) {
		return {
			...traitsDraft,
			avatarSrc: "",
		};
	}

	return traitsDraft;
}
