import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetPreferences } from "../state/pet-preferences";
import { createConsolePreferencesProjection } from "./preferences-projection";
import type { PetTraitsDraft } from "./persona";

export interface ConsolePreferencesStateSnapshot {
	preferences: PetPreferences;
	appearanceConfig: PetAppearanceConfig;
	traitsDraft: PetTraitsDraft;
}

export interface ConsolePreferencesStateController {
	getPreferences(): PetPreferences;
	getAppearanceConfig(): PetAppearanceConfig;
	getTraitsDraft(): PetTraitsDraft;
	setTraitsDraft(traitsDraft: PetTraitsDraft): void;
	isApplyingLocalPreferenceWrite(): boolean;
	syncSnapshot(nextPreferences: PetPreferences): void;
	applyLocalPreferenceUpdate(
		update: () => PetPreferences,
	): PetPreferences;
}

export function createConsolePreferencesState({
	appearance,
	preferences,
}: {
	appearance: PetAppearanceConfig;
	preferences: PetPreferences;
}): ConsolePreferencesStateController {
	let currentPreferences = preferences;
	let { appearanceConfig, traitsDraft } = createConsolePreferencesProjection({
		appearance,
		preferences: currentPreferences,
	});
	let isApplyingLocalPreferenceWrite = false;

	function syncSnapshot(nextPreferences: PetPreferences): void {
		currentPreferences = nextPreferences;
		const projection = createConsolePreferencesProjection({
			appearance,
			preferences: currentPreferences,
		});

		appearanceConfig = projection.appearanceConfig;
		traitsDraft = projection.traitsDraft;
	}

	function applyLocalPreferenceUpdate(
		update: () => PetPreferences,
	): PetPreferences {
		isApplyingLocalPreferenceWrite = true;
		try {
			const nextPreferences = update();
			syncSnapshot(nextPreferences);
			return nextPreferences;
		} finally {
			isApplyingLocalPreferenceWrite = false;
		}
	}

	return {
		getPreferences() {
			return currentPreferences;
		},
		getAppearanceConfig() {
			return appearanceConfig;
		},
		getTraitsDraft() {
			return traitsDraft;
		},
		setTraitsDraft(nextTraitsDraft) {
			traitsDraft = nextTraitsDraft;
		},
		isApplyingLocalPreferenceWrite() {
			return isApplyingLocalPreferenceWrite;
		},
		syncSnapshot,
		applyLocalPreferenceUpdate,
	};
}
