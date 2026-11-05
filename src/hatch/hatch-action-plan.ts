import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetTriggerToken } from "../state/pet-trigger-bindings";

/** Authoring input; only the native task persists prompts, never its snapshot. */
export interface HatchActionPlan {
	format: "z-pet-action-plan";
	version: 1;
	groups: HatchActionPlanGroup[];
	routes?: HatchActionPlanRoute[];
}

export interface HatchActionPlanGroup {
	id: string;
	display?: { name?: string; description?: string };
	behavior: {
		stateGroupId: "idle" | "free-activity" | "working" | "user-feedback" | "expression";
		trigger?: { triggerRef?: PetTriggerToken | null };
		motion?: { selectedAppliedActionId?: string | null };
		duration?: { type?: "fixed"; durationMs?: number };
		returnTarget?: { type?: "idle" | "previous" };
	};
	visual: {
		slotRef?: PetVisualSlot;
		materials: { id: string; promptTitle?: string; prompt: string; required?: boolean }[];
	};
}

export interface HatchActionPlanRoute {
	id?: string;
	trigger: { token: PetTriggerToken };
	selection:
		| { type: "single"; actionGroupId: string }
		| { type: "pool"; actionGroupIds: string[]; policy?: "shuffle-bag"; avoidImmediateRepeat?: true };
	completion?: { type?: "return"; target?: "idle" | "previous" };
}
