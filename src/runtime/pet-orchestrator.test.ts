import { describe, expect, it } from 'vitest';
import { createPetOrchestrator } from './pet-orchestrator';

const USER_TEMPLATE = {
	schemaVersion: 1 as const,
	id: 'user/tiny-cheer',
	display: { label: '小小欢呼' },
	baseSlot: 'working' as const,
	motion: {
		effectPresets: ['scale-pulse'] as const,
		playbackType: 'once' as const,
		motionCycleMs: 900,
	},
};

describe('createPetOrchestrator', () => {
	it('uses a concrete group selection for one transition without replacing slot preferences', () => {
		const orchestrator = createPetOrchestrator({ initialMode: 'idle', selectedAppliedActionIds: { 'free-activity': 'smug-tilt' } });
		expect(orchestrator.handleIntent({ type: 'play-action-group', target: 'free-activity', appliedActionId: 'expression-angry-pop' }).appliedAction?.reviewActionId).toBe('expression-angry-pop');
		orchestrator.handleIntent({ type: 'scheduler-return' });
		expect(orchestrator.handleIntent({ type: 'play-action-group', target: 'free-activity' }).appliedAction?.reviewActionId).toBe('smug-tilt');
	});

	it('exposes the current applied action when booting directly into an applied mode', () => {
		const orchestrator = createPetOrchestrator({ initialMode: 'feedback-head-pat' });

		expect(orchestrator.getCurrentAppliedAction()).toEqual(
			expect.objectContaining({ reviewActionId: 'happy-sway', label: '快乐摇摆', playbackMode: 'loop' }),
		);
	});

	it('keeps live idle on the base motion without an applied action override', () => {
		const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

		expect(orchestrator.getCurrentAppliedAction()).toBeNull();
	});

	it.each(['expression-singing-pop', 'expression-pop'])('keeps an explicitly selected head-pat %s as a once action', (id) => {
		const orchestrator = createPetOrchestrator({
			initialMode: 'idle',
			selectedAppliedActionIds: { 'feedback-head-pat': id },
		});

		expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-head-pat' }).appliedAction).toMatchObject({
			reviewActionId: id,
			mode: 'feedback-head-pat',
			playbackMode: 'once',
		});
	});

	it.each([
		['double-take', 'feedback-phone-call'],
		['notice-pop', 'feedback-head-pat'],
	] as const)('does not apply retired builtin %s when explicitly selected for %s', (id, target) => {
		const orchestrator = createPetOrchestrator({
			initialMode: 'idle',
			selectedAppliedActionIds: { [target]: id },
		});

		expect(orchestrator.handleIntent({ type: 'user-feedback', target }).appliedAction).toBeNull();
	});

	it('uses a suite-owned template for a selected target mode', () => {
		const orchestrator = createPetOrchestrator({
			initialMode: 'idle',
			selectedAppliedActionIds: { working: 'user/tiny-cheer' },
			templateDefinitions: [USER_TEMPLATE],
		});

		expect(orchestrator.handleIntent({ type: 'toggle-working' }).appliedAction).toMatchObject({
			reviewActionId: 'user/tiny-cheer',
			mode: 'working',
		});
	});

  it('toggles idle to working on user toggle intent', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

		expect(orchestrator.handleIntent({ type: 'toggle-working' })).toEqual({
			from: 'idle',
			to: 'working',
			visualSlot: 'working',
			animateFlip: true,
			returnTo: null,
			appliedAction: expect.objectContaining({
				reviewActionId: 'expression-angry-pop',
				label: '强力回弹',
			}),
		});
    expect(orchestrator.getMode()).toBe('working');
  });

  it('toggles free activity mode to working on user toggle intent', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'free-activity' });

		expect(orchestrator.handleIntent({ type: 'toggle-working' })).toEqual({
			from: 'free-activity',
			to: 'working',
			visualSlot: 'working',
			animateFlip: true,
			returnTo: null,
			appliedAction: expect.objectContaining({
				reviewActionId: 'expression-angry-pop',
				label: '强力回弹',
			}),
		});
    expect(orchestrator.getMode()).toBe('working');
  });

  it('enters free activity and remembers idle return', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

    expect(orchestrator.handleIntent({ type: 'scheduler-enter-free-activity' })).toEqual({
      from: 'idle',
      to: 'free-activity',
      visualSlot: 'free-activity',
      animateFlip: true,
      returnTo: 'idle',
      appliedAction: expect.objectContaining({
			reviewActionId: 'expression-angry-pop',
				label: '强力回弹',
		}),
    });
    expect(orchestrator.getMode()).toBe('free-activity');
  });

  it('uses the selected free activity template for a scheduler cycle', () => {
    const orchestrator = createPetOrchestrator({
      initialMode: 'idle',
      selectedAppliedActionIds: { 'free-activity': 'sleepy-float' },
    });

		expect(orchestrator.handleIntent({ type: 'scheduler-enter-free-activity' })).toEqual({
			from: 'idle',
			to: 'free-activity',
			visualSlot: 'free-activity',
			animateFlip: true,
			returnTo: 'idle',
			appliedAction: expect.objectContaining({
				reviewActionId: 'sleepy-float',
				label: '昏昏漂浮',
			}),
		});
    expect(orchestrator.getMode()).toBe('free-activity');
  });

  it('anchors temporary free activity behavior to the idle mainline state', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'working' });

		expect(orchestrator.handleIntent({ type: 'scheduler-enter-free-activity' })).toEqual({
			from: 'working',
			to: 'free-activity',
			visualSlot: 'free-activity',
			animateFlip: true,
			returnTo: 'idle',
			appliedAction: expect.objectContaining({
				reviewActionId: 'expression-angry-pop',
				label: '强力回弹',
			}),
		});
    expect(orchestrator.getMode()).toBe('free-activity');
  });

  it('returns to idle when the scheduler requests return from free activity', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'working' });

    orchestrator.handleIntent({ type: 'scheduler-enter-free-activity' });

			expect(orchestrator.handleIntent({ type: 'scheduler-return' })).toEqual({
				from: 'free-activity',
				to: 'idle',
				visualSlot: 'idle',
				animateFlip: true,
				returnTo: null,
				appliedAction: null,
		});
    expect(orchestrator.getMode()).toBe('idle');
  });

  it('returns to idle when no remembered return target exists', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'free-activity' });

		expect(orchestrator.handleIntent({ type: 'scheduler-return' })).toEqual({
			from: 'free-activity',
			to: 'idle',
			visualSlot: 'idle',
			animateFlip: true,
			returnTo: null,
			appliedAction: null,
		});
    expect(orchestrator.getMode()).toBe('idle');
  });

  it('enters a head-pat feedback pose and remembers the idle mainline state', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'free-activity' });

    expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-head-pat' })).toEqual({
      from: 'free-activity',
      to: 'feedback-head-pat',
      visualSlot: 'feedback-head-pat',
      animateFlip: true,
      returnTo: 'idle',
		  appliedAction: expect.objectContaining({
			  reviewActionId: 'happy-sway',
			  label: '快乐摇摆',
		  }),
    });
    expect(orchestrator.getMode()).toBe('feedback-head-pat');
  });

	it('cycles through multiple applied actions that share the same landed mode', () => {
		const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

		expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-shy' })).toEqual({
			from: 'idle',
			to: 'feedback-shy',
			visualSlot: 'feedback-shy',
			animateFlip: true,
			returnTo: 'idle',
			appliedAction: expect.objectContaining({
				reviewActionId: 'smug-tilt',
				label: '轻轻歪头',
			}),
		});

		expect(orchestrator.handleIntent({ type: 'scheduler-return' })).toEqual({
			from: 'feedback-shy',
			to: 'idle',
			visualSlot: 'idle',
			animateFlip: true,
			returnTo: null,
			appliedAction: null,
		});

		expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-shy' })).toEqual({
			from: 'idle',
			to: 'feedback-shy',
			visualSlot: 'feedback-shy',
			animateFlip: true,
			returnTo: 'idle',
			appliedAction: expect.objectContaining({
				reviewActionId: 'slow-blink',
				label: '慢眨眼',
			}),
		});

		expect(orchestrator.handleIntent({ type: 'scheduler-return' }).appliedAction).toBeNull();

		expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-shy' })).toEqual({
			from: 'idle',
			to: 'feedback-shy',
			visualSlot: 'feedback-shy',
			animateFlip: true,
			returnTo: 'idle',
			appliedAction: expect.objectContaining({
				reviewActionId: 'expression-angry-pop',
				label: '强力回弹',
			}),
		});
	});

	it('keeps non-idle auto-rotation local to that mode and lets idle fall back to base motion', () => {
		const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

		expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-head-pat' }).appliedAction?.reviewActionId).toBe('happy-sway');
		expect(orchestrator.handleIntent({ type: 'scheduler-return' }).appliedAction).toBeNull();
		expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-head-pat' }).appliedAction?.reviewActionId).toBe('notice-loop');
		expect(orchestrator.handleIntent({ type: 'scheduler-return' }).appliedAction).toBeNull();
		expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-head-pat' }).appliedAction?.reviewActionId).toBe('happy-sway');
		expect(orchestrator.handleIntent({ type: 'scheduler-return' }).appliedAction).toBeNull();
		expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-head-pat' }).appliedAction?.reviewActionId).toBe('notice-loop');
	});

	it('does not replace the current applied action when selected bindings update mid-state', () => {
		const orchestrator = createPetOrchestrator({ initialMode: 'feedback-shy' });
		const before = orchestrator.getCurrentAppliedAction()?.reviewActionId;

		orchestrator.updateSelectedAppliedActionIds({ 'feedback-shy': 'expression-angry-pop' });

		expect(orchestrator.getCurrentAppliedAction()?.reviewActionId).toBe(before);
		expect(orchestrator.handleIntent({ type: 'scheduler-return' }).appliedAction).toBeNull();
		expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-shy' }).appliedAction?.reviewActionId).toBe('expression-angry-pop');
	});

	it('uses soft-breath for the next entered group without changing that group semantics', () => {
		const orchestrator = createPetOrchestrator({
			initialMode: 'idle',
			selectedAppliedActionIds: { working: 'soft-breath' },
		});

		expect(orchestrator.handleIntent({ type: 'toggle-working' })).toEqual({
			from: 'idle',
			to: 'working',
			visualSlot: 'working',
			animateFlip: true,
			returnTo: null,
			appliedAction: expect.objectContaining({
				reviewActionId: 'soft-breath',
				label: '静息',
			}),
		});
		expect(orchestrator.getMode()).toBe('working');
	});

	it('adapts a selected cross-slot template when entering a free-activity mode', () => {
		const orchestrator = createPetOrchestrator({
			initialMode: 'idle',
			selectedAppliedActionIds: { 'free-activity': 'expression-angry-pop' },
		});

		expect(orchestrator.handleIntent({ type: 'scheduler-enter-free-activity' })).toEqual({
			from: 'idle',
			to: 'free-activity',
			visualSlot: 'free-activity',
			animateFlip: true,
			returnTo: 'idle',
			appliedAction: expect.objectContaining({
				reviewActionId: 'expression-angry-pop',
				mode: 'free-activity',
				label: '强力回弹',
			}),
		});
		expect(orchestrator.getMode()).toBe('free-activity');
	});

	it('adapts non-rest selected templates through the runtime template adapter', () => {
		const orchestrator = createPetOrchestrator({
			initialMode: 'idle',
			selectedAppliedActionIds: { working: 'expression-angry-pop' },
		});

		expect(orchestrator.handleIntent({ type: 'toggle-working' })).toEqual({
			from: 'idle',
			to: 'working',
			visualSlot: 'working',
			animateFlip: true,
			returnTo: null,
			appliedAction: expect.objectContaining({
				reviewActionId: 'expression-angry-pop',
				mode: 'working',
				label: '强力回弹',
			}),
		});
	});

  it('returns from a feedback pose back to the idle mainline state', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'working' });

    orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-shy' });

		expect(orchestrator.handleIntent({ type: 'scheduler-return' })).toEqual({
			from: 'feedback-shy',
			to: 'idle',
			visualSlot: 'idle',
			animateFlip: true,
			returnTo: null,
			appliedAction: null,
		});
    expect(orchestrator.getMode()).toBe('idle');
  });

  it('keeps feedback return anchored to idle when one temporary feedback interrupts another', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

    expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-head-pat' })).toEqual({
      from: 'idle',
      to: 'feedback-head-pat',
      visualSlot: 'feedback-head-pat',
      animateFlip: true,
      returnTo: 'idle',
		appliedAction: expect.objectContaining({
			reviewActionId: 'happy-sway',
			label: '快乐摇摆',
		}),
    });

    expect(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-shy' })).toEqual({
      from: 'feedback-head-pat',
      to: 'feedback-shy',
      visualSlot: 'feedback-shy',
      animateFlip: true,
      returnTo: 'idle',
		appliedAction: expect.objectContaining({
			reviewActionId: 'smug-tilt',
			label: '轻轻歪头',
		}),
    });

		expect(orchestrator.handleIntent({ type: 'scheduler-return' })).toEqual({
			from: 'feedback-shy',
			to: 'idle',
			visualSlot: 'idle',
			animateFlip: true,
			returnTo: null,
			appliedAction: null,
		});
    expect(orchestrator.getMode()).toBe('idle');
  });

  it('honors a route completion contract that returns to the previous mainline', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'working' });

    orchestrator.handleIntent({
      type: 'user-feedback',
      target: 'feedback-shy',
      completion: 'previous',
    });

    expect(orchestrator.handleIntent({ type: 'scheduler-return' }).to).toBe('idle');
    expect(orchestrator.getMode()).toBe('idle');
  });

  it('honors a route completion contract that always returns to idle', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'working' });

    orchestrator.handleIntent({
      type: 'play-action-group',
      target: 'expression-happy',
      completion: 'idle',
    });

    expect(orchestrator.handleIntent({ type: 'scheduler-return' }).to).toBe('idle');
    expect(orchestrator.getMode()).toBe('idle');
  });

  it('uses the representative expression pop when no explicit action is selected', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

    expect(orchestrator.handleIntent({ type: 'play-action-group', target: 'expression-happy' }).appliedAction).toMatchObject({
      reviewActionId: 'expression-pop',
      mode: 'expression-happy',
    });
  });

  it('clears the completion contract after returning', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

    orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-shy', completion: 'idle' });
    expect(orchestrator.handleIntent({ type: 'scheduler-return' }).to).toBe('idle');

    orchestrator.handleIntent({ type: 'toggle-working' });

    // Without an active route-driven action the return falls back to the
    // current mainline mode instead of a stale completion contract.
    expect(orchestrator.handleIntent({ type: 'scheduler-return' }).to).toBe('idle');
    expect(orchestrator.getMode()).toBe('idle');
  });
});
