import {
	DEFAULT_PET_SCHEDULER_CONFIG,
	PET_REST_DURATION_JITTER_MS,
	PET_REST_DURATION_MS,
	type PetRuntimeFreeActivityMode,
	type PetSchedulerConfig,
} from './pet-runtime-contract';
import { isFreeActivityMode, type PetMode } from './pet-state';

export interface PetSchedulerFreeActivityCandidate {
	actionGroupId: string;
}

/** @deprecated use PetSchedulerFreeActivityCandidate */
export type PetSchedulerRestTargetCandidate = PetSchedulerFreeActivityCandidate;

const DEFAULT_PET_SCHEDULER_FREE_ACTIVITY_CANDIDATES: PetSchedulerFreeActivityCandidate[] = [];
const MIN_BLOCKED_FREE_ACTIVITY_RETRY_DELAY_MS = 1_000;

export type PetSchedulerIntent =
	| { type: 'request-enter-free-activity'; actionGroupId: string; source: 'automatic' | 'immediate' }
	| { type: 'request-return' };

interface CreatePetSchedulerOptions {
	getMode: () => PetMode;
	getFreeActivityDurationOverrideMs?: (mode: PetRuntimeFreeActivityMode) => number | undefined;
	isEligibleForFreeActivity: () => boolean;
	/**
	 * ZP-2026-0229: a long-lived owner such as a speaking quick reply pauses the
	 * cycle as a whole. While suppressed no idle wait is armed, so nothing polls,
	 * and both automatic and immediate requests are refused. The owner refreshes
	 * the scheduler on release, which waits a full interval before the next draw.
	 */
	isFreeActivitySuppressed?: () => boolean;
	/** An automatic interlude owns its completion. Leave the ordinary bag untouched. */
	tryStartClip?: () => boolean;
	onIntent: (intent: PetSchedulerIntent) => void;
	random?: () => number;
	schedulerConfig?: PetSchedulerConfig;
	freeActivityCandidates?: PetSchedulerFreeActivityCandidate[];
	/** @deprecated compatibility alias; runtime callers should use isEligibleForFreeActivity */
	isEligibleForRest?: () => boolean;
	/** @deprecated compatibility alias */
	getRestDurationOverrideMs?: (mode: PetRuntimeFreeActivityMode) => number | undefined;
	/** @deprecated compatibility alias */
	restTargetCandidates?: PetSchedulerFreeActivityCandidate[];
}

type TimerHandle = ReturnType<typeof setTimeout> | null;
interface ActiveFreeActivityReturnTimer {
	startedAtMs: number;
	jitterOffsetMs: number;
}

export function createPetScheduler({
	getMode,
	getFreeActivityDurationOverrideMs,
	isEligibleForFreeActivity: providedEligibility,
	isFreeActivitySuppressed = () => false,
	tryStartClip,
	onIntent,
	random = Math.random,
	schedulerConfig: initialSchedulerConfig = DEFAULT_PET_SCHEDULER_CONFIG,
	freeActivityCandidates: initialFreeActivityCandidates,
	isEligibleForRest,
	getRestDurationOverrideMs,
	restTargetCandidates,
}: CreatePetSchedulerOptions) {
	const isEligibleForFreeActivity = providedEligibility ?? isEligibleForRest ?? (() => false);
	const effectiveDurationOverride = getFreeActivityDurationOverrideMs ?? getRestDurationOverrideMs;
	let schedulerConfig = { ...initialSchedulerConfig };
	let freeActivityCandidates = normalizeFreeActivityCandidates(initialFreeActivityCandidates ?? restTargetCandidates);
	let idleFreeActivityTimeoutId: TimerHandle = null;
	let freeActivityReturnTimeoutId: TimerHandle = null;
	let activeFreeActivityReturnTimer: ActiveFreeActivityReturnTimer | null = null;
	let previousFreeActivityGroupId: string | null = null;
	let shuffleBag: number[] = [];
	let shuffleBagSignature = '';

	function normalizeFreeActivityCandidates(
		candidates: PetSchedulerFreeActivityCandidate[] | undefined,
	): PetSchedulerFreeActivityCandidate[] {
		return (candidates ?? DEFAULT_PET_SCHEDULER_FREE_ACTIVITY_CANDIDATES)
			.filter((candidate) => candidate.actionGroupId.length > 0)
			.map((candidate) => ({ ...candidate }));
	}

	function clampRandomUnit(value: number): number {
		if (!Number.isFinite(value)) return 0.5;
		return Math.min(1, Math.max(0, value));
	}

	function getJitterOffset(jitterMs: number): number {
		return Math.round((clampRandomUnit(random()) * 2 * jitterMs) - jitterMs);
	}

	function getJitteredDelay(baseMs: number, jitterMs: number): number {
		return Math.round(baseMs + getJitterOffset(jitterMs));
	}

	function getFreeActivityCandidatesSignature(): string {
		return freeActivityCandidates.map((candidate) => candidate.actionGroupId).join('\u0000');
	}

	// One shared bag serves both automatic and immediate AI requests.
	function chooseFreeActivityCandidate(): PetSchedulerFreeActivityCandidate | null {
		const signature = getFreeActivityCandidatesSignature();
		if (shuffleBag.length === 0 || shuffleBagSignature !== signature) {
			shuffleBagSignature = signature;
			shuffleBag = freeActivityCandidates.map((_, index) => index);
		}
		if (shuffleBag.length === 0) return null;

		const candidateIndex = Math.min(
			shuffleBag.length - 1,
			Math.floor(clampRandomUnit(random()) * shuffleBag.length),
		);
		const currentCandidate = freeActivityCandidates[shuffleBag[candidateIndex] ?? 0];
		const selectedBagIndex = currentCandidate?.actionGroupId === previousFreeActivityGroupId && shuffleBag.length > 1
			? (candidateIndex + 1) % shuffleBag.length
			: candidateIndex;
		const selectedCandidateIndex = shuffleBag.splice(selectedBagIndex, 1)[0];
		const candidate = selectedCandidateIndex === undefined
			? null
			: freeActivityCandidates[selectedCandidateIndex] ?? null;
		if (candidate) previousFreeActivityGroupId = candidate.actionGroupId;
		return candidate;
	}

	function clearIdleFreeActivityTimeout(): void {
		if (idleFreeActivityTimeoutId === null) return;
		clearTimeout(idleFreeActivityTimeoutId);
		idleFreeActivityTimeoutId = null;
	}

	function clearFreeActivityReturnTimeout({ preserveActiveTimer = false }: { preserveActiveTimer?: boolean } = {}): void {
		if (freeActivityReturnTimeoutId !== null) {
			clearTimeout(freeActivityReturnTimeoutId);
			freeActivityReturnTimeoutId = null;
		}
		if (!preserveActiveTimer) activeFreeActivityReturnTimer = null;
	}

	function clearAll(): void {
		clearIdleFreeActivityTimeout();
		clearFreeActivityReturnTimeout();
	}

	function requestFreeActivity(automatic = false): boolean {
		if (getMode() !== 'idle' || !isEligibleForFreeActivity() || isFreeActivitySuppressed()) return false;
		if (automatic && freeActivityCandidates.length && tryStartClip?.()) return true;
		const candidate = chooseFreeActivityCandidate();
		if (!candidate) return false;
		clearIdleFreeActivityTimeout();
		onIntent({
			type: 'request-enter-free-activity',
			actionGroupId: candidate.actionGroupId,
			source: automatic ? 'automatic' : 'immediate',
		});
		return true;
	}

	function scheduleIdleFreeActivity(minimumDelayMs = 0): void {
		const delayMs = getJitteredDelay(schedulerConfig.freeActivityDelayMs, schedulerConfig.freeActivityDelayJitterMs);
		idleFreeActivityTimeoutId = setTimeout(() => {
			idleFreeActivityTimeoutId = null;
			// A short pointer gesture can outlast this deadline without dispatching a runtime command on release.
			if (!requestFreeActivity(true) && !isFreeActivitySuppressed() && getMode() === 'idle' && freeActivityCandidates.length > 0) {
				scheduleIdleFreeActivity(MIN_BLOCKED_FREE_ACTIVITY_RETRY_DELAY_MS);
			}
		}, Math.max(minimumDelayMs, delayMs));
	}

	function scheduleFreeActivityReturn(timerState?: ActiveFreeActivityReturnTimer): void {
		if (!isFreeActivityMode(getMode())) return;

		const activeTimer = timerState ?? {
			startedAtMs: Date.now(),
			jitterOffsetMs: getJitterOffset(PET_REST_DURATION_JITTER_MS),
		};
		const durationMs = effectiveDurationOverride?.('free-activity') ?? PET_REST_DURATION_MS;
		const targetDurationMs = Math.max(0, Math.round(durationMs + activeTimer.jitterOffsetMs));
		const elapsedMs = Math.max(0, Date.now() - activeTimer.startedAtMs);
		const remainingMs = Math.max(0, targetDurationMs - elapsedMs);
		activeFreeActivityReturnTimer = activeTimer;

		freeActivityReturnTimeoutId = setTimeout(() => {
			freeActivityReturnTimeoutId = null;
			activeFreeActivityReturnTimer = null;
			if (isFreeActivityMode(getMode())) onIntent({ type: 'request-return' });
		}, remainingMs);
	}

	function refresh(): void {
		clearAll();
		// A leased speaking group can itself use the free-activity template.
		// Its owner controls the return even if editing bindings forces a refresh.
		if (isFreeActivitySuppressed()) return;
		const mode = getMode();
		if (mode === 'idle') {
			scheduleIdleFreeActivity();
			return;
		}
		if (isFreeActivityMode(mode)) scheduleFreeActivityReturn();
	}

	function interrupt(): void {
		clearAll();
	}

	function interruptAndReturn(): void {
		const shouldReturn = isFreeActivityMode(getMode());
		clearAll();
		if (shouldReturn) onIntent({ type: 'request-return' });
	}

	function updateSchedulerConfig(nextConfig: PetSchedulerConfig): void {
		schedulerConfig = { ...nextConfig };
		clearIdleFreeActivityTimeout();
		if (getMode() === 'idle' && !isFreeActivitySuppressed()) scheduleIdleFreeActivity();
	}

	function updateFreeActivityCandidates(nextCandidates: PetSchedulerFreeActivityCandidate[]): void {
		freeActivityCandidates = normalizeFreeActivityCandidates(nextCandidates);
	}

	function rescheduleActiveFreeActivityReturn(): void {
		if (activeFreeActivityReturnTimer === null || !isFreeActivityMode(getMode())) return;
		clearFreeActivityReturnTimeout({ preserveActiveTimer: true });
		scheduleFreeActivityReturn(activeFreeActivityReturnTimer);
	}

	return {
		refresh,
		interrupt,
		clear: clearAll,
		interruptAndReturn,
		updateSchedulerConfig,
		updateFreeActivityCandidates,
		rescheduleActiveFreeActivityReturn,
		requestFreeActivity,
	};
}
