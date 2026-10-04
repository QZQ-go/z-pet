import type { RuntimeActionMotionContractCheckResult } from './pet-motion-contract';
import {
	getPetActionReviewDefinitionById,
	PET_ACTION_REVIEW_BASE_SLOTS,
	type PetActionEffectPreset,
	type PetActionReviewDefinition,
} from './pet-action-template-catalog';
import {
	createPetActionTemplateRegistry,
	type PetActionTemplateAdaptationFailureReason,
	type PetActionTemplateDefinitionV1,
	type PetActionTemplateRegistry,
	type PetActionTemplateRegistryEntry,
	type PetActionTemplateValidationIssue,
} from './pet-action-template-registry';
import type { PetMode } from './pet-state';

export type PetAppliedActionTriggerType = 'automatic' | 'manual';

export interface PetAppliedPetAction {
	reviewActionId: string;
	mode: PetMode;
	triggerType: PetAppliedActionTriggerType;
	label: string;
	effectPresets: readonly PetActionEffectPreset[];
	playbackMode: 'once' | 'loop';
	/** Uniform cycle applied to every preset layer; omitted for preset timing. */
	motionCycleMs?: number;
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

export type AdaptAppliedPetActionFailureReason = PetActionTemplateAdaptationFailureReason;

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
			issues: readonly PetActionTemplateValidationIssue[];
			template?: PetRuntimeActionTemplateCatalogEntry;
	  };

const DEFAULT_APPLIED_ACTION_ID_BY_MODE: Record<PetMode, string | null> = {
	idle: 'soft-breath',
	working: 'expression-angry-pop',
	'rest-looking': 'drowsy-drop',
	'rest-phone': 'expression-angry-pop',
	'rest-tiptoe': 'expression-pop',
	'rest-popsicle': 'sleepy-float',
	'feedback-head-pat': 'peek-out',
	'feedback-shy': 'smug-tilt',
	'feedback-phone-call': 'double-take',
	'feedback-thinking': 'thinking-tilt',
	expression: 'expression-pop',
	'expression-singing': 'expression-singing-pop',
	'expression-crying': 'expression-crying-pop',
	'expression-angry': 'expression-angry-pop',
	'expression-happy': 'expression-pop',
	'expression-sleepy': 'expression-crying-pop',
	'expression-smug': 'expression-singing-pop',
	'expression-confused': 'expression-crying-pop',
};

/** A representative template may be shared by slots with the same motion semantics. */
const SHARED_APPLIED_ACTION_IDS_BY_MODE: Partial<Record<PetMode, readonly string[]>> = {
	working: ['expression-angry-pop'],
	'rest-phone': ['expression-angry-pop'],
	'rest-tiptoe': ['expression-pop'],
	'rest-looking': ['peek-out'],
	'feedback-shy': ['expression-angry-pop'],
};

const BUILT_IN_TEMPLATE_REGISTRY = createPetActionTemplateRegistry();
const GLOBAL_IDLE_FALLBACK_APPLIED_ACTION_ID = 'soft-breath';

function inferAppliedActionTriggerType(mode: PetMode): PetAppliedActionTriggerType {
	return mode.startsWith('feedback-') ? 'manual' : 'automatic';
}

function resolveTemplateRegistry(
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetActionTemplateRegistry {
	return templateDefinitions?.length
		? createPetActionTemplateRegistry({ userTemplates: templateDefinitions })
		: BUILT_IN_TEMPLATE_REGISTRY;
}

function createReviewDefinitionFromTemplate(
	entry: PetActionTemplateRegistryEntry,
): PetActionReviewDefinition {
	const template = entry.definition;
	const legacyDefinition = entry.source === 'builtin'
		? getPetActionReviewDefinitionById(template.id)
		: undefined;
	return {
		id: template.id,
		group: legacyDefinition?.group ?? 'interaction',
		label: template.display.label,
		englishName: template.display.englishName ?? template.id,
		description: template.display.description ?? '',
		baseSlot: template.baseSlot,
		baseAssetSrc: legacyDefinition?.baseAssetSrc ?? PET_ACTION_REVIEW_BASE_SLOTS[template.baseSlot].assetSrc,
		effectPresets: [...template.motion.effectPresets],
		durationMs: template.motion.motionCycleMs,
		playbackType: template.motion.playbackType,
		requiresNewArt: legacyDefinition?.requiresNewArt ?? false,
		notes: template.notes ?? '',
	};
}

function createAppliedPetAction(
	entry: PetActionTemplateRegistryEntry,
	mode: PetMode,
): PetAppliedPetAction {
	const definition = createReviewDefinitionFromTemplate(entry);
	return {
		reviewActionId: definition.id,
		mode,
		triggerType: inferAppliedActionTriggerType(mode),
		label: entry.source === 'builtin' && definition.id === 'soft-breath' ? '静息' : definition.label,
		effectPresets: definition.effectPresets,
		playbackMode: definition.playbackType,
		...(entry.definition.motion.timingPolicy === 'preset' ? {} : { motionCycleMs: entry.definition.motion.motionCycleMs }),
		definition,
	};
}

function createRuntimeCatalogEntry(
	action: PetAppliedPetAction,
	compatibility: RuntimeActionMotionContractCheckResult,
): PetRuntimeActionTemplateCatalogEntry {
	return {
		id: action.reviewActionId,
		label: action.label,
		baseSlot: action.definition.baseSlot,
		playbackMode: action.playbackMode,
		effectPresets: action.effectPresets,
		compatibility,
	};
}

function adaptRegistryAction(
	registry: PetActionTemplateRegistry,
	reviewActionId: string,
	mode: PetMode,
): AdaptAppliedPetActionResult {
	const result = registry.adapt(reviewActionId, mode);
	if (!result.ok) {
		return {
			ok: false,
			reasonCode: result.reasonCode,
			message: result.issues.map((issue) => issue.message).join(' '),
			issues: result.issues,
		};
	}
	const adaptedAction = createAppliedPetAction(result.template, mode);
	return {
		ok: true,
		adaptedAction,
		template: createRuntimeCatalogEntry(adaptedAction, result.compatibility),
	};
}

function getRegistryCatalog(
	registry: PetActionTemplateRegistry,
): Array<Extract<AdaptAppliedPetActionResult, { ok: true }>> {
	return registry.entries.flatMap((entry) => {
		const result = adaptRegistryAction(registry, entry.definition.id, entry.definition.baseSlot);
		return result.ok ? [result] : [];
	});
}

export const PET_APPLIED_PET_ACTIONS: readonly PetAppliedPetAction[] =
	getRegistryCatalog(BUILT_IN_TEMPLATE_REGISTRY).map((entry) => entry.adaptedAction);

export function resolveDefaultAppliedActionIdForMode(mode: PetMode): string | null {
	return DEFAULT_APPLIED_ACTION_ID_BY_MODE[mode] ?? null;
}

function resolveDefaultAppliedActionForMode(mode: PetMode, actions: readonly PetAppliedPetAction[]): PetAppliedPetAction | null {
	const defaultAppliedActionId = resolveDefaultAppliedActionIdForMode(mode);
	return actions.find((action) => action.reviewActionId === defaultAppliedActionId) ?? actions[0] ?? null;
}

/** Default rotation stays local except for representative templates explicitly shared by a target slot. */
export function getSlotLocalAppliedPetActionsForMode(
	mode: PetMode,
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetAppliedPetAction[] {
	return getAppliedPetActionsForMode(mode, templateDefinitions, { includeGlobalFallback: false });
}

export function getAppliedPetActionsForMode(
	mode: PetMode,
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
	options: { includeGlobalFallback?: boolean } = {},
): PetAppliedPetAction[] {
	const registry = resolveTemplateRegistry(templateDefinitions);
	const isExpressionMode = mode.startsWith('expression');
	const defaultAppliedActionId = resolveDefaultAppliedActionIdForMode(mode);
	const sharedAppliedActionIds = SHARED_APPLIED_ACTION_IDS_BY_MODE[mode] ?? [];
	const slotLocalActions = registry.entries
		.filter((entry) =>
			entry.definition.baseSlot === mode ||
			sharedAppliedActionIds.includes(entry.definition.id) ||
			(isExpressionMode && entry.definition.id === defaultAppliedActionId),
		)
		.flatMap((entry) => {
			const result = adaptRegistryAction(registry, entry.definition.id, mode);
			return result.ok ? [result.adaptedAction] : [];
		});
	if (defaultAppliedActionId) {
		const defaultActionIndex = slotLocalActions.findIndex(
			(action) => action.reviewActionId === defaultAppliedActionId,
		);
		if (defaultActionIndex > 0) {
			const [defaultAction] = slotLocalActions.splice(defaultActionIndex, 1);
			if (defaultAction) slotLocalActions.unshift(defaultAction);
		}
	}
	if (mode === 'idle' || options.includeGlobalFallback === false) return slotLocalActions;
	const fallback = adaptRegistryAction(registry, GLOBAL_IDLE_FALLBACK_APPLIED_ACTION_ID, mode);
	return fallback.ok && !slotLocalActions.some((action) => action.reviewActionId === GLOBAL_IDLE_FALLBACK_APPLIED_ACTION_ID)
		? [...slotLocalActions, fallback.adaptedAction]
		: slotLocalActions;
}

export function getRuntimeActionTemplateCatalog(
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetAppliedPetAction[] {
	return getRegistryCatalog(resolveTemplateRegistry(templateDefinitions)).map((entry) => entry.adaptedAction);
}

export function getRuntimeActionTemplateCatalogEntries(
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetRuntimeActionTemplateCatalogEntry[] {
	return getRegistryCatalog(resolveTemplateRegistry(templateDefinitions)).map((entry) => entry.template);
}

export function getFreeActivityActionTemplateCatalog(
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetAppliedPetAction[] {
	return getRuntimeActionTemplateCatalog(templateDefinitions);
}

export function adaptAppliedPetActionForMode(
	reviewActionId: string,
	mode: PetMode,
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetAppliedPetAction | null {
	const result = adaptAppliedPetActionForModeResult(reviewActionId, mode, templateDefinitions);
	return result.ok ? result.adaptedAction : null;
}

export function adaptAppliedPetActionForModeResult(
	reviewActionId: string,
	mode: PetMode,
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): AdaptAppliedPetActionResult {
	return adaptRegistryAction(resolveTemplateRegistry(templateDefinitions), reviewActionId, mode);
}

export function getAppliedPetActionForMode(
	mode: PetMode,
	selectedAppliedActionId?: string | null,
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetAppliedPetAction | null {
	if (selectedAppliedActionId !== undefined && selectedAppliedActionId !== null) {
		return adaptAppliedPetActionForMode(selectedAppliedActionId, mode, templateDefinitions);
	}
	return resolveDefaultAppliedActionForMode(mode, getAppliedPetActionsForMode(mode, templateDefinitions));
}
