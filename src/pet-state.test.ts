import { describe, expect, it } from 'vitest';
import { createPetState, getPetModeClass } from './pet-state';

describe('pet-state', () => {
  it('creates the default idle pet state', () => {
    expect(createPetState()).toEqual({ mode: 'idle' });
  });

  it('maps idle mode to a stable CSS class', () => {
    expect(getPetModeClass({ mode: 'idle' })).toBe('pet--idle');
  });
});
