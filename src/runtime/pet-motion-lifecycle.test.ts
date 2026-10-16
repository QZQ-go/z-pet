import { describe, expect, it, vi } from 'vitest';
import type { PetAppliedPetAction } from './pet-applied-actions';
import { createPetMotionLifecycle, resolveAppliedActionMotionDurationMs } from './pet-motion-lifecycle';
import { adaptAppliedPetActionForMode } from './pet-applied-actions';
import { copyPetActionTemplateDefinition, getBuiltInPetActionTemplateDefinitions } from './pet-action-template-registry';

function createAction(overrides: Partial<PetAppliedPetAction> = {}): PetAppliedPetAction {
	return {
		reviewActionId: 'expression-pop',
		mode: 'rest-tiptoe',
		triggerType: 'automatic',
		label: '弹起回落',
		effectPresets: ['alert-pop', 'scale-pulse'],
		playbackMode: 'once',
		definition: {
			schemaVersion: 1,
			id: 'expression-pop',
			display: {
				label: '弹起回落',
				englishName: 'pop and settle',
				description: 'test action',
			},
			baseSlot: 'rest-tiptoe',
			motion: {
				effectPresets: ['alert-pop', 'scale-pulse'],
				motionCycleMs: 1200,
				playbackType: 'once',
			},
			notes: 'test notes',
		},
		...overrides,
	};
}

describe('pet motion lifecycle', () => {
	it.each([
		['expression-angry-pop', 'working', 900],
		['expression-angry-pop', 'rest-phone', 1200],
		['expression-crying-pop', 'working', 1200],
		['expression-singing-pop', 'feedback-head-pat', 1200],
		['expression-singing-pop', 'expression-crying', 1200],
		['expression-singing-pop', 'rest-looking', 1200],
		['expression-singing-pop', 'working', 900],
		['expression-pop', 'feedback-head-pat', 1200],
		['expression-pop', 'expression-crying', 1200],
	] as const)('completes %s and its preset copy together in %s', (id, mode, durationMs) => {
		vi.useFakeTimers();
		try {
			const source = getBuiltInPetActionTemplateDefinitions().find((definition) => definition.id === id)!;
			const copied = copyPetActionTemplateDefinition(source, { id: `user/${id}-copy` })!;
			const original = adaptAppliedPetActionForMode(id, mode)!;
			const copy = adaptAppliedPetActionForMode(copied.id, mode, [copied])!;
			const completed = vi.fn();
			const originalLifecycle = createPetMotionLifecycle({ onAppliedActionComplete: completed });
			const copyLifecycle = createPetMotionLifecycle({ onAppliedActionComplete: completed });
			originalLifecycle.syncAppliedAction(original);
			copyLifecycle.syncAppliedAction(copy);
			expect(originalLifecycle.resolveLivePlaybackMode()).toBe('once');
			expect(copyLifecycle.resolveLivePlaybackMode()).toBe('once');
			vi.advanceTimersByTime(durationMs - 1);
			expect(completed).not.toHaveBeenCalled();
			vi.advanceTimersByTime(1);
			expect(completed.mock.calls.map(([action]) => action.reviewActionId)).toEqual([id, copied.id]);
			originalLifecycle.clear();
			copyLifecycle.clear();
		} finally {
			vi.useRealTimers();
		}
	});

	it.each(['happy-sway', 'notice-loop', 'soft-breath'])('keeps looping builtin %s and its preset copy active across slots', (id) => {
		vi.useFakeTimers();
		try {
			const source = getBuiltInPetActionTemplateDefinitions().find((definition) => definition.id === id)!;
			const copied = copyPetActionTemplateDefinition(source, { id: `user/${id}-copy` })!;
			const completed = vi.fn();
			const lifecycles = (['feedback-head-pat', 'expression-crying', 'rest-looking', 'working'] as const)
				.flatMap((mode) => [
					adaptAppliedPetActionForMode(id, mode)!,
					adaptAppliedPetActionForMode(copied.id, mode, [copied])!,
				]).map((action) => {
				const lifecycle = createPetMotionLifecycle({ onAppliedActionComplete: completed });
				lifecycle.syncAppliedAction(action);
				expect(lifecycle.resolveLivePlaybackMode()).toBe('loop');
				return lifecycle;
			});
			vi.advanceTimersByTime(60_000);
			expect(completed).not.toHaveBeenCalled();
			lifecycles.forEach((lifecycle) => lifecycle.clear());
		} finally {
			vi.useRealTimers();
		}
	});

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
		['expression-angry-pop', 900],
		['expression-crying-pop', 1200],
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
			vi.advanceTimersByTime(action.definition.motion.motionCycleMs);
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
		vi.advanceTimersByTime(1199);
		expect(completed).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(completed).toEqual(['expression-pop']);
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
		vi.advanceTimersByTime(400);
		lifecycle.syncAppliedAction(action);
		vi.advanceTimersByTime(800);

		expect(completed).toEqual(['expression-pop']);
		vi.useRealTimers();
	});

	it('ignores stale completion after a newer action replaces the old one', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});

		lifecycle.syncAppliedAction(createAction({ reviewActionId: 'expression-pop' }));
		vi.advanceTimersByTime(800);
		lifecycle.syncAppliedAction(createAction({ reviewActionId: 'expression-angry-pop' }));
		vi.advanceTimersByTime(800);
		expect(completed).toEqual([]);
		vi.advanceTimersByTime(800);
		expect(completed).toEqual(['expression-angry-pop']);
		vi.useRealTimers();
	});

	it('completes manual head-pat once actions without changing their playback type', () => {
		vi.useFakeTimers();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete: (action) => completed.push(action.reviewActionId),
		});

		lifecycle.syncAppliedAction(createAction({
			reviewActionId: 'expression-singing-pop',
			mode: 'feedback-head-pat',
			triggerType: 'manual',
			playbackMode: 'once',
		}));
		expect(lifecycle.resolveLivePlaybackMode()).toBe('once');
		vi.advanceTimersByTime(1199);
		expect(completed).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(completed).toEqual(['expression-singing-pop']);
		vi.advanceTimersByTime(5000);
		expect(completed).toEqual(['expression-singing-pop']);
		vi.useRealTimers();
	});
});
