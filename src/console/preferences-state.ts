import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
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
		update: () => Promise<PetPreferencesSubmitOutcome>,
	): Promise<PetPreferencesSubmitOutcome>;
}

export function createConsolePreferencesState({
	appearance,
	preferences,
	installedAssetRegistry,
}: {
	appearance: PetAppearanceConfig;
	preferences: PetPreferences;
	installedAssetRegistry?: InstalledAssetRegistry;
}): ConsolePreferencesStateController {
	let currentPreferences = preferences;
	let { appearanceConfig, traitsDraft } = createConsolePreferencesProjection({
		appearance,
		preferences: currentPreferences,
		installedAssetRegistry,
	});
	let isApplyingLocalPreferenceWrite = false;

	function syncSnapshot(nextPreferences: PetPreferences): void {
		currentPreferences = nextPreferences;
		const projection = createConsolePreferencesProjection({
			appearance,
			preferences: currentPreferences,
			installedAssetRegistry,
		});

		appearanceConfig = projection.appearanceConfig;
		traitsDraft = projection.traitsDraft;
	}

	/**
	 * 提交结果只在 repository 确认（committed / unchanged）后同步进本地快照；
	 * 冲突或存储失败保留最后一次成功状态，由调用方按 outcome 反应。
	 * 本地写标志覆盖整个提交窗口（含 repository publish 时刻），
	 * 使订阅回调能区分本窗口提交与外部（另一窗口）变更。
	 */
	async function applyLocalPreferenceUpdate(
		update: () => Promise<PetPreferencesSubmitOutcome>,
	): Promise<PetPreferencesSubmitOutcome> {
		isApplyingLocalPreferenceWrite = true;
		try {
			const outcome = await update();

			if (outcome.status === "committed" || outcome.status === "unchanged") {
				syncSnapshot(outcome.snapshot);
			}

			return outcome;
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
