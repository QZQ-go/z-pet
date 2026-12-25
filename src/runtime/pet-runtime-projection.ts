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
	PetRuntimeActionGroup,
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeTriggerBindingTarget,
	PetRuntimeTriggerBindings,
} from "./pet-runtime-contract";
import type { PetActionTemplateDefinitionV1 } from "./pet-action-template-registry";

/** Runtime-facing suite projection assembled by the pet-app application layer. */
export interface PetRuntimeProjection {
	actionGroups: PetActionEditorActionGroup[];
	freeActivityActionGroups: PetActionEditorActionGroup[];
	runtimeActionGroups: PetRuntimeActionGroup[];
	runtimeFreeActivityActionGroups: PetRuntimeActionGroup[];
	availableActionGroupModes: PetRuntimeAvailableActionGroupMode[];
	availableActionCapabilities: PetActionCapabilityToken[];
	selectedAppliedActionIds: Partial<Record<PetVisualSlot, string | null>>;
	actionTemplates: readonly PetActionTemplateDefinitionV1[];
	triggerBindings: PetRuntimeTriggerBindings;
	quickReplyNarration?: PetRuntimeTriggerBindingTarget;
	actionRouteDiagnostics: PetActionRouteDiagnostic[];
	actionCapabilityRegistry: ReadonlyMap<
		PetActionCapabilityToken,
		PetActionCapabilityRouteDiagnostic
	>;
}
