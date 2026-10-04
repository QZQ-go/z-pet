import { describe, expect, it, vi } from 'vitest';
import type { PetAppliedPetAction } from './pet-applied-actions';
import { createPetMotionLifecycle, resolveAppliedActionMotionDurationMs } from './pet-motion-lifecycle';
import { adaptAppliedPetActionForMode } from './pet-applied-actions';

function createAction(overrides: Partial<PetAppliedPetAction> = {}): PetAppliedPetAction {
	return {
		reviewActionId: 'stretch-pop',
		mode: 'rest-tiptoe',
		triggerType: 'automatic',
		label: '跳一跳',
		effectPresets: ['overshoot-bounce', 'scale-pulse'],
		playbackMode: 'once',
		definition: {
			id: 'stretch-pop',
			group: 'healing',
			label: '跳一跳',
			englishName: 'stretch pop',
			description: 'test action',
			baseSlot: 'rest-tiptoe',
			baseAssetSrc: '/rest-tiptoe.webp',
			effectPresets: ['overshoot-bounce', 'scale-pulse'],
			durationMs: 1600,
			playbackType: 'once',
			requiresNewArt: true,
			notes: 'test notes',
		},
		...overrides,
	};
}

describe('pet motion lifecycle', () => {
	it('keeps a custom working action active for its authored cycle before handing motion back', () => {
		vi.useFakeTimers();
		try {
			const action = adaptAppliedPetActionForMode('user/slow-tilt', 'working', [{
				schemaVersion: 1, id: 'user/slow-tilt', display: { label: 'Slow tilt' }, baseSlot: 'idle',
				motion: { effectPresets: ['micro-tilt'], playbackType: 'once', motionCycleMs: 3_400 },
			}])!;
			const completed = vi.fn();
			const lifecycle = createPetMotionLifecycle({ onAppliedActionComplete: completed });
			expect(resolveAppliedActionMotionDurationMs(action)).toBe(3_400);
			lifecycle.syncAppliedAction(action);
			vi.advanceTimersByTime(3_399);
			expect(completed).not.toHaveBeenCalled();
			vi.advanceTimersByTime(1);
			expect(completed).toHaveBeenCalledExactlyOnceWith(action);
		} finally {
			vi.useRealTimers();
		}
	});

	it.each([
		['stumble-bounce', 980],
		['expression-confused-pop', 1200],
	] as const)('hands working %s to base motion as soon as its longest preset finishes', (id, durationMs) => {
		vi.useFakeTimers();
		try {
			const action = adaptAppliedPetActionForMode(id, 'working')!;
			const completed = vi.fn();
			const lifecycle = createPetMotionLifecycle({ onAppliedActionComplete: completed });
			expect(resolveAppliedActionMotionDurationMs(action)).toBe(durationMs);
			lifecycle.syncAppliedAction(action);
			vi.advanceTimersByTime(durationMs - 1);
			expect(completed).not.toHaveBeenCalled();
			vi.advanceTimersByTime(1);
			expect(completed).toHaveBeenCalledExactlyOnceWith(action);
			vi.advanceTimersByTime(action.definition.durationMs);
			expect(completed).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it('completes once actions after their definition duration', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});

		lifecycle.syncAppliedAction(createAction());
		vi.advanceTimersByTime(1599);
		expect(completed).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(completed).toEqual(['stretch-pop']);
		vi.useRealTimers();
	});

	it('does not restart the timer when the same once action is synced twice', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});
		const action = createAction();

		lifecycle.syncAppliedAction(action);
		vi.advanceTimersByTime(800);
		lifecycle.syncAppliedAction(action);
		vi.advanceTimersByTime(800);

		expect(completed).toEqual(['stretch-pop']);
		vi.useRealTimers();
	});

	it('ignores stale completion after a newer action replaces the old one', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});

		lifecycle.syncAppliedAction(createAction({ reviewActionId: 'stretch-pop' }));
		vi.advanceTimersByTime(800);
		lifecycle.syncAppliedAction(createAction({ reviewActionId: 'paw-tap' }));
		vi.advanceTimersByTime(800);
		expect(completed).toEqual([]);
		vi.advanceTimersByTime(800);
		expect(completed).toEqual(['paw-tap']);
		vi.useRealTimers();
	});

	it('treats manual head-pat once actions as live loop playback', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});

		lifecycle.syncAppliedAction(createAction({
			reviewActionId: 'peek-out',
			mode: 'feedback-head-pat',
			triggerType: 'manual',
			playbackMode: 'once',
		}));
		vi.advanceTimersByTime(5000);
		expect(completed).toEqual([]);
		expect(lifecycle.resolveLivePlaybackMode()).toBe('loop');
		vi.useRealTimers();
	});
});
