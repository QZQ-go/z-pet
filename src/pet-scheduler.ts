import { DEFAULT_PET_REST_CONFIG, type PetRuntimeRestConfig } from './pet-runtime-contract';
import { isRestMode, type PetMode } from './pet-state';

export type PetSchedulerIntent =
  | { type: 'request-enter-rest'; target: 'rest-phone' | 'rest-tiptoe' | 'rest-popsicle' | 'rest-looking' }
  | { type: 'request-return' };

interface CreatePetSchedulerOptions {
  getMode: () => PetMode;
  isEligibleForRest: () => boolean;
  onIntent: (intent: PetSchedulerIntent) => void;
  random?: () => number;
  restConfig?: PetRuntimeRestConfig;
}

type TimerHandle = ReturnType<typeof setTimeout> | null;

export function createPetScheduler({
  getMode,
  isEligibleForRest,
  onIntent,
  random = Math.random,
  restConfig: initialRestConfig = DEFAULT_PET_REST_CONFIG,
}: CreatePetSchedulerOptions) {
  let restConfig = { ...initialRestConfig };
  let idleRestTimeoutId: TimerHandle = null;
  let restReturnTimeoutId: TimerHandle = null;

  function clampRandomUnit(value: number): number {
    if (!Number.isFinite(value)) {
      return 0.5;
    }

    return Math.min(1, Math.max(0, value));
  }

  function getJitteredDelay(baseMs: number, jitterMs: number): number {
    const randomUnit = clampRandomUnit(random());
    return Math.round(baseMs + ((randomUnit * 2 * jitterMs) - jitterMs));
  }

  function chooseRestTarget(): 'rest-phone' | 'rest-tiptoe' | 'rest-popsicle' | 'rest-looking' {
    const randomUnit = clampRandomUnit(random());

    if (randomUnit < 1 / 4) {
      return 'rest-phone';
    }

    if (randomUnit < 2 / 4) {
      return 'rest-tiptoe';
    }

    if (randomUnit < 3 / 4) {
      return 'rest-popsicle';
    }

    return 'rest-looking';
  }

  function clearIdleRestTimeout(): void {
    if (idleRestTimeoutId === null) {
      return;
    }

    clearTimeout(idleRestTimeoutId);
    idleRestTimeoutId = null;
  }

  function clearRestReturnTimeout(): void {
    if (restReturnTimeoutId === null) {
      return;
    }

    clearTimeout(restReturnTimeoutId);
    restReturnTimeoutId = null;
  }

  function clearAll(): void {
    clearIdleRestTimeout();
    clearRestReturnTimeout();
  }

  function scheduleIdleRest(): void {
    idleRestTimeoutId = setTimeout(() => {
      idleRestTimeoutId = null;

      if (getMode() !== 'idle' || !isEligibleForRest()) {
        return;
      }

      onIntent({ type: 'request-enter-rest', target: chooseRestTarget() });
    }, getJitteredDelay(restConfig.idleRestDelayMs, restConfig.idleRestDelayJitterMs));
  }

  function scheduleRestReturn(): void {
    restReturnTimeoutId = setTimeout(() => {
      restReturnTimeoutId = null;

      if (!isRestMode(getMode())) {
        return;
      }

      onIntent({ type: 'request-return' });
    }, getJitteredDelay(restConfig.restDurationMs, restConfig.restDurationJitterMs));
  }

  function refresh(): void {
    clearAll();

    const mode = getMode();

    if (mode === 'idle' && isEligibleForRest()) {
      scheduleIdleRest();
      return;
    }

    if (isRestMode(mode)) {
      scheduleRestReturn();
    }
  }

  function interrupt(): void {
    clearAll();
  }

  function interruptAndReturn(): void {
    const shouldReturn = isRestMode(getMode());

    clearAll();

    if (shouldReturn) {
      onIntent({ type: 'request-return' });
    }
  }

  function updateConfig(nextConfig: PetRuntimeRestConfig): void {
    restConfig = { ...nextConfig };
    refresh();
  }

  return {
    refresh,
    interrupt,
    interruptAndReturn,
    updateConfig,
  };
}
