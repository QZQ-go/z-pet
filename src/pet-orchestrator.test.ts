import { describe, expect, it } from 'vitest';
import { createPetOrchestrator } from './pet-orchestrator';

describe('createPetOrchestrator', () => {
  it('toggles idle to working on user toggle intent', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

    expect(orchestrator.handleIntent({ type: 'toggle-working' })).toEqual({
      from: 'idle',
      to: 'working',
      visualSlot: 'working',
      animateFlip: true,
      returnTo: null,
    });
    expect(orchestrator.getMode()).toBe('working');
  });

  it('toggles rest modes to working on user toggle intent', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'rest-phone' });

    expect(orchestrator.handleIntent({ type: 'toggle-working' })).toEqual({
      from: 'rest-phone',
      to: 'working',
      visualSlot: 'working',
      animateFlip: true,
      returnTo: null,
    });
    expect(orchestrator.getMode()).toBe('working');
  });

  it('enters the requested rest mode and remembers idle return', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'idle' });

    expect(orchestrator.handleIntent({ type: 'scheduler-enter-rest', target: 'rest-tiptoe' })).toEqual({
      from: 'idle',
      to: 'rest-tiptoe',
      visualSlot: 'rest-tiptoe',
      animateFlip: true,
      returnTo: 'idle',
    });
    expect(orchestrator.getMode()).toBe('rest-tiptoe');
  });

  it('remembers the current mode as the return target for temporary behavior', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'working' });

    expect(orchestrator.handleIntent({ type: 'scheduler-enter-rest', target: 'rest-phone' })).toEqual({
      from: 'working',
      to: 'rest-phone',
      visualSlot: 'rest-phone',
      animateFlip: true,
      returnTo: 'working',
    });
    expect(orchestrator.getMode()).toBe('rest-phone');
  });

  it('returns to the remembered mode when the scheduler requests return', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'working' });

    orchestrator.handleIntent({ type: 'scheduler-enter-rest', target: 'rest-phone' });

    expect(orchestrator.handleIntent({ type: 'scheduler-return' })).toEqual({
      from: 'rest-phone',
      to: 'working',
      visualSlot: 'working',
      animateFlip: true,
      returnTo: null,
    });
    expect(orchestrator.getMode()).toBe('working');
  });

  it('returns to idle when no remembered return target exists', () => {
    const orchestrator = createPetOrchestrator({ initialMode: 'rest-phone' });

    expect(orchestrator.handleIntent({ type: 'scheduler-return' })).toEqual({
      from: 'rest-phone',
      to: 'idle',
      visualSlot: 'idle',
      animateFlip: true,
      returnTo: null,
    });
    expect(orchestrator.getMode()).toBe('idle');
  });
});
