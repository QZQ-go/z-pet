import {
  DEFAULT_PET_SCHEDULER_CONFIG,
  PET_REST_DURATION_JITTER_MS,
  PET_REST_DURATION_MS,
  type PetRuntimeRestMode,
  type PetSchedulerConfig,
} from './pet-runtime-contract';
import { isRestMode, type PetMode } from './pet-state';

export type PetSchedulerRestTarget = 'rest-phone' | 'rest-tiptoe' | 'rest-popsicle' | 'rest-looking';

export interface PetSchedulerRestTargetCandidate {
  target: PetSchedulerRestTarget;
  actionGroupId?: string;
}

const PET_SCHEDULER_REST_TARGETS: PetSchedulerRestTarget[] = [
  'rest-phone',
  'rest-tiptoe',
  'rest-popsicle',
  'rest-looking',
];

const DEFAULT_PET_SCHEDULER_REST_TARGET_CANDIDATES: PetSchedulerRestTargetCandidate[] =
  PET_SCHEDULER_REST_TARGETS.map((target) => ({ target }));

export type PetSchedulerIntent =
  | { type: 'request-enter-rest'; target: PetSchedulerRestTarget; actionGroupId?: string }
  | { type: 'request-return' };

interface CreatePetSchedulerOptions {
  getMode: () => PetMode;
  getRestDurationOverrideMs?: (mode: PetRuntimeRestMode) => number | undefined;
  isEligibleForRest: () => boolean;
  onIntent: (intent: PetSchedulerIntent) => void;
  random?: () => number;
  schedulerConfig?: PetSchedulerConfig;
  restTargetCandidates?: PetSchedulerRestTargetCandidate[];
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
  schedulerConfig: initialSchedulerConfig = DEFAULT_PET_SCHEDULER_CONFIG,
  restTargetCandidates: initialRestTargetCandidates,
}: CreatePetSchedulerOptions) {
  let schedulerConfig = { ...initialSchedulerConfig };
  let restTargetCandidates = normalizeRestTargetCandidates(initialRestTargetCandidates);
  let idleRestTimeoutId: TimerHandle = null;
  let restReturnTimeoutId: TimerHandle = null;
  let activeRestReturnTimer: ActiveRestReturnTimer | null = null;
  let previousRestTargetKey: string | null = null;
  let shuffleBag: number[] = [];
  let shuffleBagSignature = '';

  function normalizeRestTargetCandidates(
    candidates: PetSchedulerRestTargetCandidate[] | undefined,
  ): PetSchedulerRestTargetCandidate[] {
    return candidates === undefined
      ? DEFAULT_PET_SCHEDULER_REST_TARGET_CANDIDATES.map((candidate) => ({ ...candidate }))
      : candidates.map((candidate) => ({ ...candidate }));
  }

  function getRestTargetCandidateKey(candidate: PetSchedulerRestTargetCandidate): string {
    return candidate.actionGroupId ?? candidate.target;
  }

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

  // Pool-route selection policy (shuffle bag): draw one uniformly random
  // candidate per pick, remove it from the bag, refill only after every
  // candidate has been drawn once, and never repeat the previous target
  // across a refill boundary.
  function getRestTargetCandidatesSignature(): string {
    return restTargetCandidates.map(getRestTargetCandidateKey).join('\u0000');
  }

  function chooseRestTarget(): PetSchedulerRestTargetCandidate {
    if (
      shuffleBag.length === 0 ||
      shuffleBagSignature !== getRestTargetCandidatesSignature()
    ) {
      shuffleBagSignature = getRestTargetCandidatesSignature();
      shuffleBag = restTargetCandidates.map((_, index) => index);
    }

    const randomUnit = clampRandomUnit(random());
    const candidateIndex = Math.min(
      shuffleBag.length - 1,
      Math.floor(randomUnit * shuffleBag.length),
    );
    const nextBagIndex = getRestTargetCandidateKey(
      restTargetCandidates[shuffleBag[candidateIndex] ?? 0]!,
    ) === previousRestTargetKey && shuffleBag.length > 1
      ? (candidateIndex + 1) % shuffleBag.length
      : candidateIndex;
    const selectedCandidateIndex = shuffleBag.splice(nextBagIndex, 1)[0] ?? 0;
    const nextTarget = restTargetCandidates[selectedCandidateIndex]!;

    previousRestTargetKey = getRestTargetCandidateKey(nextTarget);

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

      if (restTargetCandidates.length === 0) {
        return;
      }

      const restTarget = chooseRestTarget();

      onIntent(
        restTarget.actionGroupId
          ? { type: 'request-enter-rest', target: restTarget.target, actionGroupId: restTarget.actionGroupId }
          : { type: 'request-enter-rest', target: restTarget.target },
      );
    }, getJitteredDelay(schedulerConfig.freeActivityDelayMs, schedulerConfig.freeActivityDelayJitterMs));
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
      jitterOffsetMs: getJitterOffset(PET_REST_DURATION_JITTER_MS),
    };
    const restDurationMs = getRestDurationOverrideMs?.(activeRestMode) ?? PET_REST_DURATION_MS;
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

  function updateSchedulerConfig(nextConfig: PetSchedulerConfig): void {
    schedulerConfig = { ...nextConfig };
    refresh();
  }

  function updateRestTargetCandidates(nextCandidates: PetSchedulerRestTargetCandidate[]): void {
    restTargetCandidates = normalizeRestTargetCandidates(nextCandidates);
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
    clear: clearAll,
    interruptAndReturn,
    updateSchedulerConfig,
    updateRestTargetCandidates,
    rescheduleActiveRestReturn,
  };
}
