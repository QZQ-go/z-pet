import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetRuntime } from "../runtime/pet-runtime";
import { DEFAULT_PET_SCHEDULER_CONFIG } from "../runtime/pet-runtime-contract";
import type {
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeActionGroups,
	PetRuntimeFreeActivityActionGroups,
	PetRuntimeTriggerBindings,
	PetRuntimeSnapshot,
} from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";
import type { PetActionTemplateDefinitionV1 } from "../runtime/pet-action-template-registry";
import type { PetPreferences } from "../state/pet-preferences";
import { getActiveSuite } from "../state/pet-preferences-service-state";
import type { PetActionCapabilityRouteDiagnostic } from "../suite/pet-action-capability-registry";
import {
	resolveClickFeedbackDurationOverrides,
	resolveRestDurationOverrides,
} from "./runtime-projection";

interface PetRuntimePreferenceProjection {
	selectedAppliedActionIds: Partial<Record<PetMode, string | null>>;
	actionTemplates?: readonly PetActionTemplateDefinitionV1[];
	triggerBindings: PetRuntimeTriggerBindings;
	actionCapabilityRegistry: ReadonlyMap<string, PetActionCapabilityRouteDiagnostic>;
	runtimeActionGroups: PetRuntimeActionGroups;
	runtimeFreeActivityActionGroups: PetRuntimeFreeActivityActionGroups;
	availableActionGroupModes: readonly PetRuntimeAvailableActionGroupMode[];
	availableActionCapabilities: readonly string[];
}

interface SyncPetRuntimePreferencesOptions {
	runtime: PetRuntime;
	nextPreferences: PetPreferences;
	nextAppearance: PetAppearanceConfig;
	runtimeProjection: PetRuntimePreferenceProjection;
	generation: number;
}

export function syncPetRuntimePreferences({
	runtime,
	nextPreferences,
	nextAppearance,
	 runtimeProjection,
	generation,
}: SyncPetRuntimePreferencesOptions): void {
	const nextSchedulerConfig = nextPreferences.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG;
	const snapshot: PetRuntimeSnapshot = {
		generation,
		idleMotionStyle: getActiveSuite(nextPreferences).idleMotionStyle,
		schedulerConfig: nextSchedulerConfig,
		restDurationOverrides: resolveRestDurationOverrides(
			nextPreferences.actionEditorActionGroupSettings,
		),
		feedbackDurationOverrides: resolveClickFeedbackDurationOverrides(
			nextPreferences.actionEditorActionGroupSettings,
		),
		selectedAppliedActionIds: runtimeProjection.selectedAppliedActionIds,
		templateDefinitions: runtimeProjection.actionTemplates ?? [],
		triggerBindings: runtimeProjection.triggerBindings,
		capabilityDiagnostics: Array.from(runtimeProjection.actionCapabilityRegistry.values()),
		actionGroups: runtimeProjection.runtimeActionGroups,
		freeActivityActionGroups: runtimeProjection.runtimeFreeActivityActionGroups,
		availableActionGroupModes: runtimeProjection.availableActionGroupModes,
		availableActionCapabilities: runtimeProjection.availableActionCapabilities,
		dividerPercent: nextPreferences.dividerPercent,
		appearance: nextAppearance,
	};
	void runtime.dispatch({ type: "commit-snapshot", snapshot });
}
