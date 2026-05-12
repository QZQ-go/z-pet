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
	type PetPreferences,
} from "../state/pet-preferences";
import type {
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeClickFeedbackMode,
	PetRuntimeRestConfig,
} from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";

export interface PetRuntimeProjection {
	freeActivityActionGroups: PetActionEditorActionGroup[];
	availableActionGroupModes: PetRuntimeAvailableActionGroupMode[];
	selectedAppliedActionIds: Partial<Record<PetVisualSlot, string | null>>;
}

export function createPetRuntimeProjection({
	appearanceSources,
	actionEditorActionGroupSettings,
	actionGroups,
	createdActionGroups = [],
	removedActionEditorActionGroupIds = [],
}: {
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<
		Record<PetVisualSlot, PetActionGroupSetting>
	>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
	removedActionEditorActionGroupIds?: string[];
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
	};
}

export function createPetRuntimeProjectionFromPreferences(
	preferences: Pick<
		PetPreferences,
		| "appearanceSources"
		| "actionEditorActionGroupSettings"
		| "actionGroups"
		| "createdActionGroups"
		| "removedActionEditorActionGroupIds"
	>,
): PetRuntimeProjection {
	return createPetRuntimeProjection({
		appearanceSources: preferences.appearanceSources,
		actionEditorActionGroupSettings:
			preferences.actionEditorActionGroupSettings,
		actionGroups: preferences.actionGroups,
		createdActionGroups: preferences.createdActionGroups,
		removedActionEditorActionGroupIds:
			preferences.removedActionEditorActionGroupIds ?? [],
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
