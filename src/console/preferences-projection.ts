import { createEmptyPetAiPersona } from "../ai/pet-ai-persona";
import { resolveSuiteAvatarSrc } from "../state/resolve-suite-avatar-src";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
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
	installedAssetRegistry,
}: {
	appearance: PetAppearanceConfig;
	preferences: PetPreferences;
	installedAssetRegistry?: InstalledAssetRegistry;
}): ConsolePreferencesProjection {
	const traitsDraft = createPetTraitsDraftFromPersona(
		preferences.aiPersona ?? createEmptyPetAiPersona(),
	);
	const activeSuite = preferences.suiteLibrary.suites.find(
		(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
	) ?? preferences.suiteLibrary.suites[0];
	traitsDraft.avatarSrc = resolveSuiteAvatarSrc(activeSuite, installedAssetRegistry);

	return {
		appearanceConfig: applySavedAppearanceSources(
			appearance,
			createSuiteScopedAppearanceSources({
				appearanceSources: preferences.appearanceSources,
				suiteLibrary: preferences.suiteLibrary,
			}),
		),
		traitsDraft,
	};
}
