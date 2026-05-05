import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';
import { createPetScheduler } from './pet-scheduler';

describe('createPetScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('requests rest after the jittered idle delay and preserves the random rest target selection', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'idle',
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn()
        .mockReturnValueOnce(0)
        .mockReturnValueOnce(0.7),
    });

    scheduler.refresh();

    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.idleRestDelayMs - DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs - 1);
    expect(onIntent).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(onIntent).toHaveBeenCalledWith({ type: 'request-enter-rest', target: 'rest-popsicle' });
  });

  it('does not request rest when explicit empty rest target candidates are provided', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'idle',
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn(() => 0),
      restTargetCandidates: [],
    });

    scheduler.refresh();

    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.idleRestDelayMs + DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs);

    expect(onIntent).not.toHaveBeenCalled();
  });

  it('can choose the new looking rest target from the idle rest cycle', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'idle',
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn()
        .mockReturnValueOnce(0)
        .mockReturnValueOnce(0.95),
    });

    scheduler.refresh();

    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.idleRestDelayMs - DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs);

    expect(onIntent).toHaveBeenCalledWith({ type: 'request-enter-rest', target: 'rest-looking' });
  });

  it('does not choose the same rest target twice in a row', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'idle',
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn()
        .mockReturnValueOnce(0)
        .mockReturnValueOnce(0)
        .mockReturnValueOnce(0)
        .mockReturnValueOnce(0),
    });

    scheduler.refresh();
    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.idleRestDelayMs - DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs);

    scheduler.refresh();
    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.idleRestDelayMs - DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs);

    expect(onIntent).toHaveBeenNthCalledWith(1, { type: 'request-enter-rest', target: 'rest-phone' });
    expect(onIntent).toHaveBeenNthCalledWith(2, { type: 'request-enter-rest', target: 'rest-tiptoe' });
  });

  it('requests return after the jittered rest duration when a rest mode is active', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'rest-phone',
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn(() => 1),
    });

    scheduler.refresh();

    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.restDurationMs + DEFAULT_PET_REST_CONFIG.restDurationJitterMs - 1);
    expect(onIntent).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(onIntent).toHaveBeenCalledWith({ type: 'request-return' });
  });

  it('uses a rest-mode duration override when one is provided', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'rest-phone',
      getRestDurationOverrideMs: (mode) => (mode === 'rest-phone' ? 2_500 : undefined),
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn(() => 0.5),
    });

    scheduler.refresh();

    vi.advanceTimersByTime(2_499);
    expect(onIntent).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(onIntent).toHaveBeenCalledWith({ type: 'request-return' });
  });

  it('interrupts and requests return when a rest mode is active', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'rest-phone',
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn(() => 0),
    });

    scheduler.refresh();
    scheduler.interruptAndReturn();

    expect(onIntent).toHaveBeenCalledWith({ type: 'request-return' });

    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.restDurationMs + DEFAULT_PET_REST_CONFIG.restDurationJitterMs);

    expect(onIntent).toHaveBeenCalledTimes(1);
  });

  it('ignores a stale rest-return callback after mode changes out of rest', () => {
    const onIntent = vi.fn();
    let mode: 'idle' | 'working' | 'rest-phone' | 'rest-tiptoe' | 'rest-popsicle' | 'rest-looking' = 'rest-phone';
    const scheduler = createPetScheduler({
      getMode: () => mode,
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn(() => 1),
    });

    scheduler.refresh();
    mode = 'idle';

    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.restDurationMs + DEFAULT_PET_REST_CONFIG.restDurationJitterMs);

    expect(onIntent).not.toHaveBeenCalled();
  });

  it('does not request rest while idle when the scheduler is interrupted before the timer fires', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'idle',
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn(() => 0),
    });

    scheduler.refresh();
    scheduler.interrupt();

    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.idleRestDelayMs + DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs);

    expect(onIntent).not.toHaveBeenCalled();
  });

  it('keeps an updated empty rest target candidate list from falling back to defaults', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'idle',
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn(() => 0),
    });

    scheduler.refresh();
    scheduler.updateRestTargetCandidates([]);

    vi.advanceTimersByTime(DEFAULT_PET_REST_CONFIG.idleRestDelayMs + DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs);

    expect(onIntent).not.toHaveBeenCalled();
  });

  it('rebuilds the idle timer when the rest config changes', () => {
    const onIntent = vi.fn();
    const scheduler = createPetScheduler({
      getMode: () => 'idle',
      isEligibleForRest: () => true,
      onIntent,
      random: vi.fn(() => 0),
    });

    scheduler.refresh();
    scheduler.updateConfig({
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 5_000,
      idleRestDelayJitterMs: 0,
      restDurationMs: 3_000,
      restDurationJitterMs: 0,
    });

    vi.advanceTimersByTime(4_999);
    expect(onIntent).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(onIntent).toHaveBeenCalledWith({ type: 'request-enter-rest', target: 'rest-phone' });
  });
});
