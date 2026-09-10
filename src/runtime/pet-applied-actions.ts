import {
	checkRuntimeActionMotionContract,
	validateRuntimeActionMotionContract,
	type RuntimeActionMotionContractCheckResult,
	type RuntimeActionMotionContractFailureReason,
} from './pet-motion-contract';
import {
	getPetActionReviewDefinitionById,
	PET_ACTION_REVIEW_CANONICAL_ITEMS,
	type PetActionEffectPreset,
	type PetActionReviewCanonicalItem,
	type PetActionReviewDefinition,
} from './pet-action-template-catalog';
import type { PetMode } from './pet-state';

export type PetAppliedActionTriggerType = 'automatic' | 'manual';

export interface PetAppliedPetAction {
	reviewActionId: string;
	mode: PetMode;
	triggerType: PetAppliedActionTriggerType;
	label: string;
	effectPresets: readonly PetActionEffectPreset[];
	playbackMode: 'once' | 'loop';
	/** Preview-only override that keeps authoring playback separate from runtime feedback semantics. */
	livePlaybackModeOverride?: 'once' | 'loop';
	definition: PetActionReviewDefinition;
}

export interface PetRuntimeActionTemplateCatalogEntry {
	id: string;
	label: string;
	baseSlot: PetMode;
	playbackMode: 'once' | 'loop';
	effectPresets: readonly PetActionEffectPreset[];
	compatibility: RuntimeActionMotionContractCheckResult;
}

export type AdaptAppliedPetActionFailureReason =
	| 'missing-template'
	| RuntimeActionMotionContractFailureReason;

export type AdaptAppliedPetActionResult =
	| {
			ok: true;
			adaptedAction: PetAppliedPetAction;
			template: PetRuntimeActionTemplateCatalogEntry;
	  }
	| {
			ok: false;
			reasonCode: AdaptAppliedPetActionFailureReason;
			message: string;
			template?: PetRuntimeActionTemplateCatalogEntry;
	  };

const DEFAULT_APPLIED_ACTION_ID_BY_MODE: Record<PetMode, string | null> = {
	idle: 'soft-breath',
	working: 'stumble-bounce',
	'rest-looking': 'drowsy-drop',
	'rest-phone': 'paw-tap',
	'rest-tiptoe': 'stretch-pop',
	'rest-popsicle': 'sleepy-float',
	'feedback-head-pat': 'peek-out',
	'feedback-shy': 'smug-tilt',
	'feedback-phone-call': 'double-take',
	'feedback-thinking': 'thinking-tilt',
	expression: 'expression-pop',
	'expression-singing': 'expression-singing-pop',
	'expression-crying': 'expression-crying-pop',
	'expression-angry': 'expression-angry-pop',
	'expression-happy': 'expression-happy-pop',
	'expression-sleepy': 'expression-sleepy-pop',
	'expression-smug': 'expression-smug-pop',
	'expression-confused': 'expression-confused-pop',
};

function isRuntimeRegisteredActionTemplate(item: PetActionReviewCanonicalItem): boolean {
	return item.role === 'action-template' && item.runtimeRegistered;
}

interface PetAppliedPetActionInput {
	reviewActionId: string;
	mode: PetMode;
	triggerType: PetAppliedActionTriggerType;
	runtimeLabelOverride?: string;
}

function inferAppliedActionTriggerType(mode: PetMode): PetAppliedActionTriggerType {
	return mode.startsWith('feedback-') ? 'manual' : 'automatic';
}

function createAppliedActionInput(item: PetActionReviewCanonicalItem): PetAppliedPetActionInput {
	const mode = item.baseSlot as PetMode;

	return {
		reviewActionId: item.id,
		mode,
		triggerType: inferAppliedActionTriggerType(mode),
		runtimeLabelOverride: item.id === 'soft-breath' ? '静息' : undefined,
	};
}

const PET_APPLIED_PET_ACTION_INPUTS = PET_ACTION_REVIEW_CANONICAL_ITEMS
	.filter(isRuntimeRegisteredActionTemplate)
	.map(createAppliedActionInput) as readonly PetAppliedPetActionInput[];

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

	validateRuntimeActionMotionContract({
		actionId: definition.id,
		effectPresets: definition.effectPresets,
		playbackType: definition.playbackType,
		durationMs: definition.durationMs,
	});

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

export function resolveDefaultAppliedActionIdForMode(mode: PetMode): string | null {
	return DEFAULT_APPLIED_ACTION_ID_BY_MODE[mode] ?? null;
}

function resolveDefaultAppliedActionForMode(mode: PetMode, actions: readonly PetAppliedPetAction[]): PetAppliedPetAction | null {
	const defaultAppliedActionId = resolveDefaultAppliedActionIdForMode(mode);

	if (!defaultAppliedActionId) {
		return actions[0] ?? null;
	}

	return actions.find((action) => action.reviewActionId === defaultAppliedActionId) ?? actions[0] ?? null;
}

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

export function getRuntimeActionTemplateCatalog(): PetAppliedPetAction[] {
	return [...PET_APPLIED_PET_ACTIONS];
}

export function getRuntimeActionTemplateCatalogEntries(): PetRuntimeActionTemplateCatalogEntry[] {
	return getRuntimeActionTemplateCatalog().map((action) => ({
		id: action.reviewActionId,
		label: action.label,
		baseSlot: action.definition.baseSlot as PetMode,
		playbackMode: action.playbackMode,
		effectPresets: action.effectPresets,
		compatibility: checkRuntimeActionMotionContract({
			actionId: action.reviewActionId,
			effectPresets: action.effectPresets,
			playbackType: action.playbackMode,
			durationMs: action.definition.durationMs,
		}),
	}));
}

export function getFreeActivityActionTemplateCatalog(): PetAppliedPetAction[] {
	return getRuntimeActionTemplateCatalog();
}

export function adaptAppliedPetActionForMode(
	reviewActionId: string,
	mode: PetMode,
): PetAppliedPetAction | null {
	const result = adaptAppliedPetActionForModeResult(reviewActionId, mode);

	return result.ok ? result.adaptedAction : null;
}

export function adaptAppliedPetActionForModeResult(
	reviewActionId: string,
	mode: PetMode,
): AdaptAppliedPetActionResult {
	const actionTemplate = getRuntimeActionTemplateCatalog().find(
		(action) => action.reviewActionId === reviewActionId,
	);

	if (!actionTemplate) {
		return {
			ok: false,
			reasonCode: 'missing-template',
			message: `Action template ${reviewActionId} is not registered in the runtime template catalog.`,
		};
	}

	const template = getRuntimeActionTemplateCatalogEntries().find(
		(entry) => entry.id === actionTemplate.reviewActionId,
	);
	const compatibility = template?.compatibility ?? checkRuntimeActionMotionContract({
		actionId: actionTemplate.reviewActionId,
		effectPresets: actionTemplate.effectPresets,
		playbackType: actionTemplate.playbackMode,
		durationMs: actionTemplate.definition.durationMs,
	});

	if (!compatibility.ok) {
		return {
			ok: false,
			reasonCode: compatibility.reasonCode,
			message: compatibility.message,
			...(template ? { template } : {}),
		};
	}

	const adaptedAction = {
		...actionTemplate,
		mode,
		triggerType: inferAppliedActionTriggerType(mode),
	};

	return {
		ok: true,
		adaptedAction,
		template: template ?? {
			id: actionTemplate.reviewActionId,
			label: actionTemplate.label,
			baseSlot: actionTemplate.definition.baseSlot as PetMode,
			playbackMode: actionTemplate.playbackMode,
			effectPresets: actionTemplate.effectPresets,
			compatibility,
		},
	};
}

export function getAppliedPetActionForMode(
	mode: PetMode,
	selectedAppliedActionId?: string | null,
): PetAppliedPetAction | null {
	const actions = getAppliedPetActionsForMode(mode);
	const defaultAppliedAction = resolveDefaultAppliedActionForMode(mode, actions);

	if (actions.length === 0) {
		return null;
	}

	if (selectedAppliedActionId) {
		return actions.find((action) => action.reviewActionId === selectedAppliedActionId) ?? defaultAppliedAction ?? actions[0] ?? null;
	}

	return defaultAppliedAction ?? actions[0] ?? null;
}
