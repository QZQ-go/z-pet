import { describe, expect, it, vi } from 'vitest';
import type { PetAppliedPetAction } from './pet-applied-actions';
import { createPetMotionLifecycle } from './pet-motion-lifecycle';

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
