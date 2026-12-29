import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type {
	PetActionCapabilityRouteDiagnostic,
	PetActionCapabilityToken,
} from "../suite/pet-action-capability-registry";
import type {
	PetActionEditorActionGroup,
} from "../suite/pet-action-editor-model";
import type { PetActionRouteDiagnostic } from "../suite/pet-action-routes";
import type {
	PetRuntimeClipSource,
	PetRuntimeActionGroup,
	PetRuntimeActionGroupMode,
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeTriggerBindings,
} from "./pet-runtime-contract";
import type { PetActionTemplateDefinitionV1 } from "./pet-action-template-registry";
import type { PetSpeechPoseFrequency } from "../suite/pet-speech-pose";

/** One action group the desktop may speak from, with the materials it may pin. */
export interface PetRuntimeSpeechPoseCandidate {
	actionToken: PetRuntimeActionGroupMode;
	actionGroupId: string;
	/** Enabled materials that have a source; empty for a legacy single-material group. */
	materialIds: readonly string[];
}

/** ZP-2026-0229: speaking poses compiled from the active suite for quick replies. */
export interface PetRuntimeSpeechPoseConfig {
	candidates: readonly PetRuntimeSpeechPoseCandidate[];
	frequency: PetSpeechPoseFrequency;
}

/** Runtime-facing suite projection assembled by the pet-app application layer. */
export interface PetRuntimeProjection {
	clipSource?: PetRuntimeClipSource;
	actionGroups: PetActionEditorActionGroup[];
	freeActivityActionGroups: PetActionEditorActionGroup[];
	runtimeActionGroups: PetRuntimeActionGroup[];
	runtimeFreeActivityActionGroups: PetRuntimeActionGroup[];
	availableActionGroupModes: PetRuntimeAvailableActionGroupMode[];
	availableActionCapabilities: PetActionCapabilityToken[];
	selectedAppliedActionIds: Partial<Record<PetVisualSlot, string | null>>;
	actionTemplates: readonly PetActionTemplateDefinitionV1[];
	triggerBindings: PetRuntimeTriggerBindings;
	/** Always present; an empty candidate list means the pet speaks from its idle. */
	quickReplySpeechPose: PetRuntimeSpeechPoseConfig;
	actionRouteDiagnostics: PetActionRouteDiagnostic[];
	actionCapabilityRegistry: ReadonlyMap<
		PetActionCapabilityToken,
		PetActionCapabilityRouteDiagnostic
	>;
}
