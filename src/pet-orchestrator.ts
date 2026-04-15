import type { PetMode } from './pet-state';

export type PetOrchestratorIntent =
  | { type: 'toggle-working' }
  | { type: 'scheduler-enter-rest'; target: 'rest-phone' | 'rest-tiptoe' }
  | { type: 'scheduler-return' };

export interface PetTransitionPlan {
  from: PetMode;
  to: PetMode;
  visualSlot: PetMode;
  animateFlip: boolean;
  returnTo: PetMode | null;
}

export function createPetOrchestrator({ initialMode }: { initialMode: PetMode }) {
  let mode = initialMode;
  let returnMode: PetMode | null = null;

  function buildPlan(nextMode: PetMode, returnTo: PetMode | null): PetTransitionPlan {
    const plan: PetTransitionPlan = {
      from: mode,
      to: nextMode,
      visualSlot: nextMode,
      animateFlip: true,
      returnTo,
    };

    mode = nextMode;
    returnMode = returnTo;
    return plan;
  }

  return {
    getMode(): PetMode {
      return mode;
    },

    handleIntent(intent: PetOrchestratorIntent): PetTransitionPlan {
      if (intent.type === 'toggle-working') {
        return buildPlan(mode === 'working' ? 'idle' : 'working', null);
      }

      if (intent.type === 'scheduler-enter-rest') {
        return buildPlan(intent.target, mode);
      }

      return buildPlan(returnMode ?? 'idle', null);
    },
  };
}
