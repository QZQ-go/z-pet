import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetRuntime } from "../runtime/pet-runtime";
import { DEFAULT_PET_SCHEDULER_CONFIG } from "../runtime/pet-runtime-contract";
import type {
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeActionGroups,
	PetRuntimeFreeActivityActionGroups,
	PetRuntimeTriggerBindings,
	PetSchedulerConfig,
} from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";
import type { PetActionTemplateDefinitionV1 } from "../runtime/pet-action-template-registry";
import type { PetPreferences } from "../state/pet-preferences";
import {
	areSchedulerConfigsEqual,
	resolveClickFeedbackDurationOverrides,
	resolveRestDurationOverrides,
} from "./runtime-projection";

interface PetRuntimePreferenceProjection {
	selectedAppliedActionIds: Partial<Record<PetMode, string | null>>;
	actionTemplates?: readonly PetActionTemplateDefinitionV1[];
	triggerBindings: PetRuntimeTriggerBindings;
	actionGroups: PetRuntimeActionGroups;
	freeActivityActionGroups: PetRuntimeFreeActivityActionGroups;
	availableActionGroupModes: readonly PetRuntimeAvailableActionGroupMode[];
}

interface SyncPetRuntimePreferencesOptions {
	runtime: PetRuntime;
	previousSchedulerConfig: PetSchedulerConfig;
	nextPreferences: PetPreferences;
	nextAppearance: PetAppearanceConfig;
	runtimeProjection: PetRuntimePreferenceProjection;
}

export function syncPetRuntimePreferences({
	runtime,
	previousSchedulerConfig,
	nextPreferences,
	nextAppearance,
	runtimeProjection,
}: SyncPetRuntimePreferencesOptions): void {
	const nextSchedulerConfig = nextPreferences.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG;

	if (!areSchedulerConfigsEqual(previousSchedulerConfig, nextSchedulerConfig)) {
		void runtime.dispatch({
			type: "update-scheduler-config",
			schedulerConfig: nextSchedulerConfig,
		});
	}
	void runtime.dispatch({
		type: "update-rest-duration-overrides",
		restDurationOverrides: resolveRestDurationOverrides(
			nextPreferences.actionEditorActionGroupSettings,
		),
	});
	void runtime.dispatch({
		type: "update-feedback-duration-overrides",
		feedbackDurationOverrides: resolveClickFeedbackDurationOverrides(
			nextPreferences.actionEditorActionGroupSettings,
		),
	});
	void runtime.dispatch({
		type: "update-selected-applied-actions",
		selectedAppliedActionIds: runtimeProjection.selectedAppliedActionIds,
	});
	void runtime.dispatch({
		type: "update-trigger-bindings",
		triggerBindings: runtimeProjection.triggerBindings,
	});
	void runtime.dispatch({
		type: "update-action-groups",
		actionGroups: runtimeProjection.actionGroups,
		templateDefinitions: runtimeProjection.actionTemplates ?? [],
	});
	void runtime.dispatch({
		type: "update-free-activity-action-groups",
		freeActivityActionGroups: runtimeProjection.freeActivityActionGroups,
	});
	void runtime.dispatch({
		type: "update-available-action-group-modes",
		availableActionGroupModes: runtimeProjection.availableActionGroupModes,
	});
	void runtime.dispatch({
		type: "update-divider-percent",
		dividerPercent: nextPreferences.dividerPercent,
	});
	void runtime.dispatch({
		type: "update-appearance",
		appearance: nextAppearance,
	});
}
