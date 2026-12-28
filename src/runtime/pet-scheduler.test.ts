import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PET_SCHEDULER_CONFIG, PET_REST_DURATION_MS } from './pet-runtime-contract';
import { createPetScheduler } from './pet-scheduler';

const candidates = ['group-a', 'group-b', 'group-c', 'group-d', 'group-e']
	.map((actionGroupId) => ({ actionGroupId }));

describe('createPetScheduler free-activity cycle', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('safely does nothing when there are no runnable candidates', () => {
		const onIntent = vi.fn();
		const scheduler = createPetScheduler({
			getMode: () => 'idle',
			isEligibleForFreeActivity: () => true,
			freeActivityCandidates: [],
			onIntent,
		});

		scheduler.refresh();
		vi.advanceTimersByTime(DEFAULT_PET_SCHEDULER_CONFIG.freeActivityDelayMs + 100);

		expect(scheduler.requestFreeActivity()).toBe(false);
		expect(onIntent).not.toHaveBeenCalled();
	});

	it('shares one shuffle bag between direct AI requests and automatic scheduling', () => {
		const onIntent = vi.fn();
		let mode: 'idle' | 'free-activity' = 'idle';
		const scheduler = createPetScheduler({
			getMode: () => mode,
			isEligibleForFreeActivity: () => true,
			freeActivityCandidates: candidates,
			schedulerConfig: { freeActivityDelayMs: 0, freeActivityDelayJitterMs: 0 },
			onIntent: (intent) => {
				onIntent(intent);
				mode = intent.type === 'request-enter-free-activity' ? 'free-activity' : 'idle';
			},
			random: () => 0,
		});

		const selected: string[] = [];
		for (let index = 0; index < 5; index += 1) {
			if (index % 2 === 0) {
				expect(scheduler.requestFreeActivity()).toBe(true);
			} else {
				scheduler.refresh();
				vi.advanceTimersByTime(0);
			}
			const lastCall = onIntent.mock.calls[onIntent.mock.calls.length - 1];
			const lastIntent = lastCall?.[0];
			expect(lastIntent?.type).toBe('request-enter-free-activity');
			expect(lastIntent?.source).toBe(index % 2 === 0 ? 'immediate' : 'automatic');
			if (lastIntent?.type === 'request-enter-free-activity') selected.push(lastIntent.actionGroupId);
			mode = 'idle';
		}

		expect(new Set(selected.slice(0, 5))).toEqual(new Set(['group-a', 'group-b', 'group-c', 'group-d', 'group-e']));
		expect(selected[0]).not.toBe(selected[1]);
		expect(selected[4]).not.toBe(selected[3]);
	});

	it('does not consume a bag item when an immediate request is ineligible', () => {
		const onIntent = vi.fn();
		let eligible = false;
		const scheduler = createPetScheduler({
			getMode: () => 'idle',
			isEligibleForFreeActivity: () => eligible,
			freeActivityCandidates: candidates,
			onIntent,
			random: () => 0,
		});

		expect(scheduler.requestFreeActivity()).toBe(false);
		eligible = true;
		expect(scheduler.requestFreeActivity()).toBe(true);
		expect(onIntent).toHaveBeenCalledWith({ type: 'request-enter-free-activity', source: 'immediate', actionGroupId: 'group-a' });
	});

	it('starts the updated idle countdown while a gesture is still active', () => {
		const onIntent = vi.fn();
		let pointerHeld = true;
		const scheduler = createPetScheduler({
			getMode: () => 'idle',
			isEligibleForFreeActivity: () => !pointerHeld,
			freeActivityCandidates: candidates,
			onIntent,
			random: () => 0.5,
		});

		scheduler.updateSchedulerConfig({ freeActivityDelayMs: 5_000, freeActivityDelayJitterMs: 2_000 });
		vi.advanceTimersByTime(4_999);
		expect(onIntent).not.toHaveBeenCalled();
		pointerHeld = false;
		vi.advanceTimersByTime(1);
		expect(onIntent).toHaveBeenCalledTimes(1);
	});

	it('limits retries when jitter reaches zero delay and cancels them on interrupt', () => {
		const onIntent = vi.fn();
		let eligible = false;
		const checkEligibility = vi.fn(() => eligible);
		const scheduler = createPetScheduler({
			getMode: () => 'idle',
			isEligibleForFreeActivity: checkEligibility,
			freeActivityCandidates: candidates,
			schedulerConfig: { freeActivityDelayMs: 5_000, freeActivityDelayJitterMs: 5_000 },
			random: () => 0,
			onIntent,
		});

		scheduler.refresh();
		vi.advanceTimersByTime(999);
		expect(checkEligibility).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(1);
		expect(checkEligibility).toHaveBeenCalledTimes(2);

		scheduler.interrupt();
		eligible = true;
		vi.advanceTimersByTime(5_000);
		expect(onIntent).not.toHaveBeenCalled();
	});

	it('uses the shared free-activity duration override and ignores stale returns', () => {
		const onIntent = vi.fn();
		let mode: 'idle' | 'free-activity' = 'free-activity';
		const scheduler = createPetScheduler({
			getMode: () => mode,
			isEligibleForFreeActivity: () => true,
			getFreeActivityDurationOverrideMs: () => 2_500,
			onIntent,
			random: () => 0.5,
		});

		scheduler.refresh();
		vi.advanceTimersByTime(2_499);
		expect(onIntent).not.toHaveBeenCalled();
		mode = 'idle';
		vi.advanceTimersByTime(10_000);
		expect(onIntent).not.toHaveBeenCalled();
	});

	it('requests return after the default free-activity duration', () => {
		const onIntent = vi.fn();
		const scheduler = createPetScheduler({
			getMode: () => 'free-activity',
			isEligibleForFreeActivity: () => true,
			onIntent,
			random: () => 0.5,
		});

		scheduler.refresh();
		vi.advanceTimersByTime(PET_REST_DURATION_MS - 1);
		expect(onIntent).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(onIntent).toHaveBeenCalledWith({ type: 'request-return' });
	});

	it('retains the original return deadline and applies a new interval to the next idle wait', () => {
		const onIntent = vi.fn();
		let mode: 'idle' | 'free-activity' = 'free-activity';
		const random = vi.fn(() => 0.5);
		const scheduler = createPetScheduler({
			getMode: () => mode,
			isEligibleForFreeActivity: () => true,
			getFreeActivityDurationOverrideMs: () => 2_500,
			freeActivityCandidates: [{ actionGroupId: 'group-a' }],
			onIntent,
			random,
		});

		scheduler.refresh();
		vi.advanceTimersByTime(1_000);
		scheduler.updateSchedulerConfig({ freeActivityDelayMs: 60_000, freeActivityDelayJitterMs: 0 });
		expect(random).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(1_499);
		expect(onIntent).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(onIntent).toHaveBeenCalledWith({ type: 'request-return' });

		mode = 'idle';
		onIntent.mockClear();
		scheduler.refresh();
		vi.advanceTimersByTime(59_999);
		expect(onIntent).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(onIntent).toHaveBeenCalledWith({ type: 'request-enter-free-activity', source: 'automatic', actionGroupId: 'group-a' });
	});

	it('does not schedule a return for a speaking pose that uses a free-activity template', () => {
		const onIntent = vi.fn();
		const scheduler = createPetScheduler({
			getMode: () => 'free-activity',
			isEligibleForFreeActivity: () => false,
			isFreeActivitySuppressed: () => true,
			onIntent,
		});
		scheduler.refresh();
		expect(vi.getTimerCount()).toBe(0);
		vi.advanceTimersByTime(125_000);
		expect(onIntent).not.toHaveBeenCalled();
	});

	it('ZP-2026-0229: arms no idle wait and refuses immediate requests while a speech playback holds the cycle', () => {
		const onIntent = vi.fn();
		let mode: 'idle' | 'free-activity' = 'idle';
		let suppressed = false;
		const random = vi.fn(() => 0);
		const scheduler = createPetScheduler({
			getMode: () => mode,
			isEligibleForFreeActivity: () => true,
			isFreeActivitySuppressed: () => suppressed,
			freeActivityCandidates: candidates,
			schedulerConfig: { freeActivityDelayMs: 0, freeActivityDelayJitterMs: 0 },
			onIntent: (intent) => {
				onIntent(intent);
				mode = intent.type === 'request-enter-free-activity' ? 'free-activity' : 'idle';
			},
			random,
		});

		suppressed = true;
		scheduler.refresh();
		vi.advanceTimersByTime(120_000);
		expect(onIntent).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
		expect(scheduler.requestFreeActivity()).toBe(false);
		scheduler.updateSchedulerConfig({ freeActivityDelayMs: 10, freeActivityDelayJitterMs: 0 });
		vi.advanceTimersByTime(120_000);
		expect(onIntent).not.toHaveBeenCalled();
		expect(random).not.toHaveBeenCalled();

		// Release: the owner refreshes and a whole interval passes before the next draw.
		suppressed = false;
		scheduler.updateSchedulerConfig({ freeActivityDelayMs: 5_000, freeActivityDelayJitterMs: 0 });
		vi.advanceTimersByTime(4_999);
		expect(onIntent).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(onIntent).toHaveBeenCalledTimes(1);
		expect(onIntent).toHaveBeenCalledWith({ type: 'request-enter-free-activity', source: 'automatic', actionGroupId: 'group-a' });

		// A hold that begins mid-activity returns immediately and nothing is drawn afterwards.
		mode = 'idle';
		scheduler.refresh();
		vi.advanceTimersByTime(5_000);
		expect(onIntent).toHaveBeenCalledTimes(2);
		expect(random).toHaveBeenCalledTimes(4);
		suppressed = true;
		scheduler.interruptAndReturn();
		expect(onIntent).toHaveBeenLastCalledWith({ type: 'request-return' });
		mode = 'idle';
		scheduler.refresh();
		vi.advanceTimersByTime(120_000);
		expect(onIntent).toHaveBeenCalledTimes(3);
		expect(random).toHaveBeenCalledTimes(4);
		expect(vi.getTimerCount()).toBe(0);
	});
});
