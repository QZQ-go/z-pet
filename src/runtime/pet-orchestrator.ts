import {
	adaptAppliedPetActionForMode,
	getAppliedPetActionForMode,
	getAppliedPetActionsForMode,
	getSlotLocalAppliedPetActionsForMode,
	type PetAppliedPetAction,
} from './pet-applied-actions';
import type { PetRuntimeActionGroupMode } from './pet-runtime-contract';
import { getMainlineMode, type PetMainlineMode, type PetMode } from './pet-state';
import type { PetActionTemplateDefinitionV1 } from './pet-action-template-registry';
import type { PetVisualSlot } from '../asset-store/pet-visual-slots';

export type PetOrchestratorCompletionTarget = 'idle' | 'previous';

export type PetOrchestratorIntent =
  | { type: 'toggle-working' }
  | { type: 'scheduler-enter-free-activity'; completion?: PetOrchestratorCompletionTarget; appliedActionId?: string | null }
  | { type: 'user-feedback'; target: 'feedback-head-pat' | 'feedback-shy' | 'feedback-phone-call'; completion?: PetOrchestratorCompletionTarget; appliedActionId?: string | null }
  | { type: 'play-action-group'; target: PetRuntimeActionGroupMode; completion?: PetOrchestratorCompletionTarget; appliedActionId?: string | null }
  | { type: 'scheduler-return' };

export interface PetTransitionPlan {
  from: PetMode;
  to: PetMode;
  visualSlot: PetVisualSlot;
  animateFlip: boolean;
  returnTo: PetMode | null;
	appliedAction: PetAppliedPetAction | null;
}

export function createPetOrchestrator({
	initialMode,
	selectedAppliedActionIds = {},
	templateDefinitions: initialTemplateDefinitions = [],
}: {
	initialMode: PetMode;
	selectedAppliedActionIds?: Partial<Record<PetMode, string | null>>;
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[];
}) {
	let templateDefinitions = [...initialTemplateDefinitions];
  let mode = initialMode;
  let mainlineMode: PetMainlineMode = getMainlineMode(initialMode);
  let currentAppliedAction: PetAppliedPetAction | null = null;
  let preferredAppliedActionIds = { ...selectedAppliedActionIds };
  const modeActionIndexes = new Map<PetMode, number>();
  // Compiled route completion contract of the currently active temporary
  // action: 'previous' returns to the mainline captured at entry, 'idle'
  // always falls back to idle. Null while no route-driven action is active.
  let activeCompletionTarget: PetOrchestratorCompletionTarget | null = null;

	const initialAppliedActions = getAppliedPetActionsForMode(initialMode, templateDefinitions);

	if (initialAppliedActions.length > 0) {
		currentAppliedAction = initialMode === 'idle'
			? null
			: getAppliedPetActionForMode(initialMode, preferredAppliedActionIds[initialMode], templateDefinitions);
		modeActionIndexes.set(initialMode, 1);
	}

	function getNextAppliedAction(nextMode: PetMode, appliedActionId?: string | null): PetAppliedPetAction | null {
		if (nextMode === 'idle') {
			return null;
		}

		const preferredAppliedActionId = appliedActionId === undefined
			? preferredAppliedActionIds[nextMode] ?? null
			: appliedActionId;

		if (preferredAppliedActionId !== null) {
			return (
				adaptAppliedPetActionForMode(preferredAppliedActionId, nextMode, templateDefinitions)
			);
		}

		// Unconfigured head feedback keeps its continuous response candidates;
		// explicit selections above always retain the template's own playback.
		const candidates = getSlotLocalAppliedPetActionsForMode(nextMode, templateDefinitions)
			.filter((action) => nextMode !== 'feedback-head-pat' || action.playbackMode === 'loop');

		if (candidates.length === 0) {
			return null;
		}

		const nextIndex = modeActionIndexes.get(nextMode) ?? 0;
		modeActionIndexes.set(nextMode, nextIndex + 1);
		return candidates[nextIndex % candidates.length] ?? null;
	}

  function buildPlan(nextMode: PetMode, returnTo: PetMode | null, appliedActionId?: string | null): PetTransitionPlan {
	  const appliedAction = getNextAppliedAction(nextMode, appliedActionId);
    const plan: PetTransitionPlan = {
      from: mode,
      to: nextMode,
      visualSlot: nextMode as PetVisualSlot,
      animateFlip: true,
      returnTo,
		  appliedAction,
    };

    mode = nextMode;
    currentAppliedAction = appliedAction;

    mainlineMode = getMainlineMode(nextMode);

    return plan;
  }

  return {
    getMode(): PetMode {
      return mode;
    },

		getCurrentAppliedAction(): PetAppliedPetAction | null {
			return currentAppliedAction;
		},

		updateSelectedAppliedActionIds(nextSelectedAppliedActionIds: Partial<Record<PetMode, string | null>>): void {
			preferredAppliedActionIds = {
				...preferredAppliedActionIds,
				...nextSelectedAppliedActionIds,
			};
		},

		updateTemplateDefinitions(nextTemplateDefinitions: readonly PetActionTemplateDefinitionV1[]): void {
			templateDefinitions = [...nextTemplateDefinitions];
		},

    handleIntent(intent: PetOrchestratorIntent): PetTransitionPlan {
      if (intent.type === 'toggle-working') {
        activeCompletionTarget = null;
        return buildPlan(mode === 'working' ? 'idle' : 'working', null);
      }

      if (intent.type === 'scheduler-enter-free-activity') {
        activeCompletionTarget = intent.completion ?? 'previous';
        return buildPlan('free-activity', mainlineMode, intent.appliedActionId);
      }

      if (intent.type === 'user-feedback') {
        activeCompletionTarget = intent.completion ?? 'previous';
        return buildPlan(intent.target, mainlineMode, intent.appliedActionId);
      }

      if (intent.type === 'play-action-group') {
        activeCompletionTarget = intent.completion ?? 'previous';
        return buildPlan(intent.target, mainlineMode, intent.appliedActionId);
      }

      const returnMode = activeCompletionTarget === 'idle' ? 'idle' : mainlineMode;
      activeCompletionTarget = null;
      return buildPlan(returnMode, null);
    },
  };
}
