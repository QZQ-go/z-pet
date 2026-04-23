import type { PetActionEffectPreset, PetActionReviewDefinition } from './pet-playground-action-review-model';
import { getPetActionReviewDefinitionById } from './pet-playground-action-review-model';
import type { PetMode } from './pet-state';

export type PetAppliedActionTriggerType = 'automatic' | 'manual';

export interface PetAppliedPetAction {
	reviewActionId: string;
	mode: PetMode;
	triggerType: PetAppliedActionTriggerType;
	label: string;
	effectPresets: readonly PetActionEffectPreset[];
	playbackMode: 'once' | 'loop';
	definition: PetActionReviewDefinition;
}

interface PetAppliedPetActionInput {
	reviewActionId: string;
	mode: PetMode;
	triggerType: PetAppliedActionTriggerType;
	runtimeLabelOverride?: string;
}

const PET_APPLIED_PET_ACTION_INPUTS = [
	{
		reviewActionId: 'soft-breath',
		mode: 'idle',
		triggerType: 'automatic',
		runtimeLabelOverride: '静息',
	},
	{ reviewActionId: 'paw-tap', mode: 'rest-phone', triggerType: 'automatic' },
	{ reviewActionId: 'stretch-pop', mode: 'rest-tiptoe', triggerType: 'automatic' },
	{ reviewActionId: 'sleepy-float', mode: 'rest-popsicle', triggerType: 'automatic' },
	{ reviewActionId: 'drowsy-drop', mode: 'rest-looking', triggerType: 'automatic' },
	{ reviewActionId: 'follow-look', mode: 'rest-looking', triggerType: 'automatic' },
	{ reviewActionId: 'edge-peek', mode: 'rest-looking', triggerType: 'automatic' },
	{ reviewActionId: 'peek-out', mode: 'feedback-head-pat', triggerType: 'manual' },
	{ reviewActionId: 'notice-pop', mode: 'feedback-head-pat', triggerType: 'manual' },
	{ reviewActionId: 'double-take', mode: 'feedback-phone-call', triggerType: 'manual' },
	{ reviewActionId: 'smug-tilt', mode: 'feedback-shy', triggerType: 'manual' },
	{ reviewActionId: 'panic-shake', mode: 'feedback-shy', triggerType: 'manual' },
	{ reviewActionId: 'stumble-bounce', mode: 'working', triggerType: 'automatic' },
	{ reviewActionId: 'thinking-tilt', mode: 'working', triggerType: 'automatic' },
] as const satisfies readonly PetAppliedPetActionInput[];

const GLOBAL_IDLE_FALLBACK_APPLIED_ACTION_ID = 'soft-breath';

function createAppliedPetAction(action: PetAppliedPetActionInput): PetAppliedPetAction {
	const definition = getPetActionReviewDefinitionById(action.reviewActionId);

	if (!definition) {
		throw new Error(`Applied pet action ${action.reviewActionId} is missing a review definition.`);
	}

	if (definition.baseSlot !== action.mode) {
		throw new Error(
			`Applied pet action ${action.reviewActionId} must match runtime mode ${action.mode}.`,
		);
	}

	return {
		...action,
		label: action.runtimeLabelOverride ?? definition.label,
		effectPresets: definition.effectPresets,
		playbackMode: definition.playbackType,
		definition,
	};
}

export const PET_APPLIED_PET_ACTIONS: readonly PetAppliedPetAction[] =
	PET_APPLIED_PET_ACTION_INPUTS.map(createAppliedPetAction);

export function getSlotLocalAppliedPetActionsForMode(mode: PetMode): PetAppliedPetAction[] {
	return PET_APPLIED_PET_ACTIONS.filter((action) => action.mode === mode);
}

function getGlobalIdleFallbackAppliedAction(mode: PetMode): PetAppliedPetAction | null {
	if (mode === 'idle') {
		return null;
	}

	const globalIdleFallback = PET_APPLIED_PET_ACTIONS.find(
		(action) => action.reviewActionId === GLOBAL_IDLE_FALLBACK_APPLIED_ACTION_ID,
	);

	if (!globalIdleFallback) {
		return null;
	}

	return {
		...globalIdleFallback,
		mode,
	};
}

export function getAppliedPetActionsForMode(mode: PetMode): PetAppliedPetAction[] {
	const slotLocalActions = getSlotLocalAppliedPetActionsForMode(mode);
	const globalIdleFallback = getGlobalIdleFallbackAppliedAction(mode);

	if (
		globalIdleFallback === null
		|| slotLocalActions.some((action) => action.reviewActionId === globalIdleFallback.reviewActionId)
	) {
		return slotLocalActions;
	}

	return [...slotLocalActions, globalIdleFallback];
}

export function getAppliedPetActionForMode(
	mode: PetMode,
	selectedAppliedActionId?: string | null,
): PetAppliedPetAction | null {
	const actions = getAppliedPetActionsForMode(mode);

	if (actions.length === 0) {
		return null;
	}

	if (selectedAppliedActionId) {
		return actions.find((action) => action.reviewActionId === selectedAppliedActionId) ?? actions[0] ?? null;
	}

	return actions[0] ?? null;
}
