import { DEFAULT_PET_REST_CONFIG, type PetRuntimeRestConfig, type PetRuntimeRestMode } from './pet-runtime-contract';
import { isRestMode, type PetMode } from './pet-state';

type PetSchedulerRestTarget = 'rest-phone' | 'rest-tiptoe' | 'rest-popsicle' | 'rest-looking';

const PET_SCHEDULER_REST_TARGETS: PetSchedulerRestTarget[] = [
  'rest-phone',
  'rest-tiptoe',
  'rest-popsicle',
  'rest-looking',
];

export type PetSchedulerIntent =
  | { type: 'request-enter-rest'; target: PetSchedulerRestTarget }
  | { type: 'request-return' };

interface CreatePetSchedulerOptions {
  getMode: () => PetMode;
  getRestDurationOverrideMs?: (mode: PetRuntimeRestMode) => number | undefined;
  isEligibleForRest: () => boolean;
  onIntent: (intent: PetSchedulerIntent) => void;
  random?: () => number;
  restConfig?: PetRuntimeRestConfig;
}

type TimerHandle = ReturnType<typeof setTimeout> | null;
interface ActiveRestReturnTimer {
  mode: PetRuntimeRestMode;
  startedAtMs: number;
  jitterOffsetMs: number;
}

export function createPetScheduler({
  getMode,
  getRestDurationOverrideMs,
  isEligibleForRest,
  onIntent,
  random = Math.random,
  restConfig: initialRestConfig = DEFAULT_PET_REST_CONFIG,
}: CreatePetSchedulerOptions) {
  let restConfig = { ...initialRestConfig };
  let idleRestTimeoutId: TimerHandle = null;
  let restReturnTimeoutId: TimerHandle = null;
  let activeRestReturnTimer: ActiveRestReturnTimer | null = null;
  let previousRestTarget: PetSchedulerRestTarget | null = null;

  function clampRandomUnit(value: number): number {
    if (!Number.isFinite(value)) {
      return 0.5;
    }

    return Math.min(1, Math.max(0, value));
  }

  function getJitterOffset(jitterMs: number): number {
    const randomUnit = clampRandomUnit(random());
    return Math.round((randomUnit * 2 * jitterMs) - jitterMs);
  }

  function getJitteredDelay(baseMs: number, jitterMs: number): number {
    return Math.round(baseMs + getJitterOffset(jitterMs));
  }

  function chooseRestTarget(): PetSchedulerRestTarget {
    const randomUnit = clampRandomUnit(random());
    const targetIndex = Math.min(
      PET_SCHEDULER_REST_TARGETS.length - 1,
      Math.floor(randomUnit * PET_SCHEDULER_REST_TARGETS.length),
    );
    const rawTarget = PET_SCHEDULER_REST_TARGETS[targetIndex] ?? PET_SCHEDULER_REST_TARGETS[0];
    const nextTarget = rawTarget === previousRestTarget
      ? PET_SCHEDULER_REST_TARGETS[(targetIndex + 1) % PET_SCHEDULER_REST_TARGETS.length]
      : rawTarget;

    previousRestTarget = nextTarget;

    return nextTarget;
  }

  function clearIdleRestTimeout(): void {
    if (idleRestTimeoutId === null) {
      return;
    }

    clearTimeout(idleRestTimeoutId);
    idleRestTimeoutId = null;
  }

  function clearRestReturnTimeout({ preserveActiveTimer = false }: { preserveActiveTimer?: boolean } = {}): void {
    if (restReturnTimeoutId === null) {
      if (!preserveActiveTimer) {
        activeRestReturnTimer = null;
      }
      return;
    }

    clearTimeout(restReturnTimeoutId);
    restReturnTimeoutId = null;

    if (!preserveActiveTimer) {
      activeRestReturnTimer = null;
    }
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

  function scheduleRestReturn(timerState?: ActiveRestReturnTimer): void {
    const activeMode = getMode();

    if (!isRestMode(activeMode)) {
      return;
    }

    const activeRestMode = activeMode as PetRuntimeRestMode;

    const activeTimer = timerState ?? {
      mode: activeRestMode,
      startedAtMs: Date.now(),
      jitterOffsetMs: getJitterOffset(restConfig.restDurationJitterMs),
    };
    const restDurationMs = getRestDurationOverrideMs?.(activeRestMode) ?? restConfig.restDurationMs;
    const targetDurationMs = Math.max(0, Math.round(restDurationMs + activeTimer.jitterOffsetMs));
    const elapsedMs = Math.max(0, Date.now() - activeTimer.startedAtMs);
    const remainingMs = Math.max(0, targetDurationMs - elapsedMs);

    activeRestReturnTimer = activeTimer;

    restReturnTimeoutId = setTimeout(() => {
      restReturnTimeoutId = null;
      activeRestReturnTimer = null;

      if (!isRestMode(getMode())) {
        return;
      }

      onIntent({ type: 'request-return' });
    }, remainingMs);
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

  function rescheduleActiveRestReturn(): void {
    if (activeRestReturnTimer === null || !isRestMode(getMode())) {
      return;
    }

    clearRestReturnTimeout({ preserveActiveTimer: true });
    scheduleRestReturn(activeRestReturnTimer);
  }

  return {
    refresh,
    interrupt,
    interruptAndReturn,
    updateConfig,
    rescheduleActiveRestReturn,
  };
}
