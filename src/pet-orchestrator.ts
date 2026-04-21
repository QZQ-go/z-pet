import {
	getAppliedPetActionsForMode,
	type PetAppliedPetAction,
} from './pet-applied-actions';
import { getMainlineMode, type PetMainlineMode, type PetMode } from './pet-state';

export type PetOrchestratorIntent =
  | { type: 'toggle-working' }
  | { type: 'scheduler-enter-rest'; target: 'rest-phone' | 'rest-tiptoe' | 'rest-popsicle' | 'rest-looking' }
  | { type: 'user-feedback'; target: 'feedback-head-pat' | 'feedback-shy' | 'feedback-phone-call' }
  | { type: 'scheduler-return' };

export interface PetTransitionPlan {
  from: PetMode;
  to: PetMode;
  visualSlot: PetMode;
  animateFlip: boolean;
  returnTo: PetMode | null;
	appliedAction: PetAppliedPetAction | null;
}

export function createPetOrchestrator({ initialMode }: { initialMode: PetMode }) {
  let mode = initialMode;
  let mainlineMode: PetMainlineMode = getMainlineMode(initialMode);
  let currentAppliedAction: PetAppliedPetAction | null = null;
  const modeActionIndexes = new Map<PetMode, number>();

	const initialAppliedActions = getAppliedPetActionsForMode(initialMode);

	if (initialAppliedActions.length > 0) {
		currentAppliedAction = initialAppliedActions[0] ?? null;
		modeActionIndexes.set(initialMode, 1);
	}

	function getNextAppliedAction(nextMode: PetMode): PetAppliedPetAction | null {
		const candidates = getAppliedPetActionsForMode(nextMode);

		if (candidates.length === 0) {
			return null;
		}

		const nextIndex = modeActionIndexes.get(nextMode) ?? 0;
		modeActionIndexes.set(nextMode, nextIndex + 1);
		return candidates[nextIndex % candidates.length] ?? null;
	}

  function buildPlan(nextMode: PetMode, returnTo: PetMode | null): PetTransitionPlan {
	  const appliedAction = getNextAppliedAction(nextMode);
    const plan: PetTransitionPlan = {
      from: mode,
      to: nextMode,
      visualSlot: nextMode,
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

    handleIntent(intent: PetOrchestratorIntent): PetTransitionPlan {
      if (intent.type === 'toggle-working') {
        return buildPlan(mode === 'working' ? 'idle' : 'working', null);
      }

      if (intent.type === 'scheduler-enter-rest') {
        return buildPlan(intent.target, mainlineMode);
      }

      if (intent.type === 'user-feedback') {
        return buildPlan(intent.target, mainlineMode);
      }

      return buildPlan(mainlineMode, null);
    },
  };
}
