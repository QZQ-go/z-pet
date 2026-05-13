import {
	createDesktopPetActionEditorModel,
	type PetActionEditorActionGroup,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorSuiteActionGroupInput,
	type PetActionGroupSetting,
} from "../suite/pet-action-editor-model";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import {
	clampRestDurationMs,
	type PetTriggerBindings,
	type PetTriggerToken,
	type PetPreferences,
} from "../state/pet-preferences";
import type {
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeActionGroupMode,
	PetRuntimeClickFeedbackMode,
	PetRuntimeRestConfig,
	PetRuntimeTriggerBindings,
} from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";

export interface PetRuntimeProjection {
	freeActivityActionGroups: PetActionEditorActionGroup[];
	availableActionGroupModes: PetRuntimeAvailableActionGroupMode[];
	selectedAppliedActionIds: Partial<Record<PetVisualSlot, string | null>>;
	triggerBindings: PetRuntimeTriggerBindings;
}

export function createPetRuntimeProjection({
	appearanceSources,
	actionEditorActionGroupSettings,
	actionGroups,
	createdActionGroups = [],
	removedActionEditorActionGroupIds = [],
	triggerBindings,
}: {
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<
		Record<PetVisualSlot, PetActionGroupSetting>
	>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
	removedActionEditorActionGroupIds?: string[];
	triggerBindings?: PetTriggerBindings;
}): PetRuntimeProjection {
	const actionEditorModel = createDesktopPetActionEditorModel({
		appearanceSources,
		actionGroupSettings: actionEditorActionGroupSettings,
		actionGroups,
		createdActionGroups,
		removedActionEditorActionGroupIds,
	});

	const availableActionGroupModes = Array.from(
		new Set(
			actionEditorModel.actionGroups.map(
				(actionGroup) => actionGroup.slot,
			),
		),
	);
	const availableActionGroupIds = new Set(
		actionEditorModel.actionGroups.map((actionGroup) => actionGroup.id),
	);

	return {
		freeActivityActionGroups: actionEditorModel.actionGroups.filter(
			(actionGroup) => actionGroup.summary.stateGroupId === "free-activity",
		),
		availableActionGroupModes,
		selectedAppliedActionIds: actionEditorModel.actionGroups.reduce<
			Partial<Record<PetVisualSlot, string | null>>
		>((selectedAppliedActionIds, actionGroup) => {
			selectedAppliedActionIds[actionGroup.slot] =
				actionGroup.summary.runtimeSelectedAppliedActionId;
			return selectedAppliedActionIds;
		}, {}),
		triggerBindings: resolveRuntimeTriggerBindings(
			triggerBindings,
			availableActionGroupIds,
		),
	};
}

function resolveRuntimeTriggerBindings(
	triggerBindings: PetTriggerBindings | undefined,
	availableActionGroupIds: ReadonlySet<string>,
): PetRuntimeTriggerBindings {
	const fallbackBindings = {
		"pet-click.head": "feedback-head-pat",
		"pet-click.body": "feedback-shy",
		"context-menu.feedback": "feedback-phone-call",
	} satisfies Partial<Record<PetTriggerToken, PetRuntimeAvailableActionGroupMode>>;
	const bindings = triggerBindings ?? (fallbackBindings as PetTriggerBindings);

	return {
		"pet-click.head": resolveRuntimeTriggerBinding(
			bindings["pet-click.head"],
			availableActionGroupIds,
		),
		"pet-click.body": resolveRuntimeTriggerBinding(
			bindings["pet-click.body"],
			availableActionGroupIds,
		),
		"context-menu.feedback": resolveRuntimeTriggerBinding(
			bindings["context-menu.feedback"],
			availableActionGroupIds,
		),
	};
}

function resolveRuntimeTriggerBinding(
	actionGroupId: string | null | undefined,
	availableActionGroupIds: ReadonlySet<string>,
): PetRuntimeActionGroupMode | null {
	if (!actionGroupId || !availableActionGroupIds.has(actionGroupId)) {
		return null;
	}

	return actionGroupId as PetRuntimeActionGroupMode;
}

export function createPetRuntimeProjectionFromPreferences(
	preferences: Pick<
		PetPreferences,
		| "appearanceSources"
		| "actionEditorActionGroupSettings"
		| "actionGroups"
		| "createdActionGroups"
		| "removedActionEditorActionGroupIds"
	> & { triggerBindings?: PetPreferences["triggerBindings"] },
): PetRuntimeProjection {
	return createPetRuntimeProjection({
		appearanceSources: preferences.appearanceSources,
		actionEditorActionGroupSettings:
			preferences.actionEditorActionGroupSettings,
		actionGroups: preferences.actionGroups,
		createdActionGroups: preferences.createdActionGroups,
		removedActionEditorActionGroupIds:
			preferences.removedActionEditorActionGroupIds ?? [],
		triggerBindings: preferences.triggerBindings,
	});
}

const REST_DURATION_OVERRIDE_SLOTS = [
	"rest-phone",
	"rest-tiptoe",
	"rest-popsicle",
	"rest-looking",
] as const satisfies readonly PetMode[];

const CLICK_FEEDBACK_DURATION_OVERRIDE_SLOTS = [
	"feedback-head-pat",
	"feedback-shy",
] as const satisfies readonly PetMode[];

export function resolveRestDurationOverrides(
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetMode, number>> {
	return REST_DURATION_OVERRIDE_SLOTS.reduce<Partial<Record<PetMode, number>>>(
		(overrides, slot) => {
			const durationMs = actionGroupSettings[slot]?.durationMs;

			if (typeof durationMs === "number" && Number.isFinite(durationMs)) {
				overrides[slot] = clampRestDurationMs(durationMs);
			}

			return overrides;
		},
		{},
	);
}

export function resolveClickFeedbackDurationOverrides(
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetRuntimeClickFeedbackMode, number>> {
	return CLICK_FEEDBACK_DURATION_OVERRIDE_SLOTS.reduce<
		Partial<Record<PetRuntimeClickFeedbackMode, number>>
	>((overrides, slot) => {
		const durationMs = actionGroupSettings[slot]?.durationMs;

		if (typeof durationMs === "number" && Number.isFinite(durationMs)) {
			overrides[slot] = clampRestDurationMs(durationMs);
		}

		return overrides;
	}, {});
}

export function areRestConfigsEqual(
	left: PetRuntimeRestConfig,
	right: PetRuntimeRestConfig,
): boolean {
	return (
		left.idleRestDelayMs === right.idleRestDelayMs &&
		left.idleRestDelayJitterMs === right.idleRestDelayJitterMs &&
		left.restDurationMs === right.restDurationMs &&
		left.restDurationJitterMs === right.restDurationJitterMs
	);
}
