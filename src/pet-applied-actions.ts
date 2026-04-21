import type { PetMode } from './pet-state';
import {
	getPetActionReviewDefinitionById,
	type PetActionEffectPreset,
	type PetActionReviewDefinition,
} from './pet-playground-action-review-model';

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
}

export interface PetAppliedPetActionGroup {
	id: PetAppliedActionTriggerType;
	label: string;
	description: string;
	entries: readonly PetAppliedPetAction[];
}

const PET_APPLIED_PET_ACTION_INPUTS = [
	{ reviewActionId: 'stretch-pop', mode: 'rest-tiptoe', triggerType: 'automatic' },
	{ reviewActionId: 'peek-out', mode: 'feedback-head-pat', triggerType: 'manual' },
	{ reviewActionId: 'double-take', mode: 'feedback-phone-call', triggerType: 'manual' },
	{ reviewActionId: 'smug-tilt', mode: 'feedback-shy', triggerType: 'manual' },
	{ reviewActionId: 'panic-shake', mode: 'feedback-shy', triggerType: 'manual' },
] as const satisfies readonly PetAppliedPetActionInput[];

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
		label: definition.label,
		effectPresets: definition.effectPresets,
		playbackMode: definition.loopMode,
		definition,
	};
}

export const PET_APPLIED_PET_ACTIONS: readonly PetAppliedPetAction[] =
	PET_APPLIED_PET_ACTION_INPUTS.map(createAppliedPetAction);

export function getAppliedPetActionsForMode(mode: PetMode): PetAppliedPetAction[] {
	return PET_APPLIED_PET_ACTIONS.filter((action) => action.mode === mode);
}

export function getAppliedPetActionGroups(): readonly PetAppliedPetActionGroup[] {
	return [
		{
			id: 'automatic',
			label: '自动切换动作',
			description: '保留原来的自动休息触发，只替换成已落地的动作表现。',
			entries: PET_APPLIED_PET_ACTIONS.filter((action) => action.triggerType === 'automatic'),
		},
		{
			id: 'manual',
			label: '手动触发动作',
			description: '保留原来的手动反馈入口，只替换成已落地的动作表现。',
			entries: PET_APPLIED_PET_ACTIONS.filter((action) => action.triggerType === 'manual'),
		},
	] as const;
}
