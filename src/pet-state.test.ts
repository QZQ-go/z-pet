import { describe, expect, it } from 'vitest';
import { createPetState, getPetModeClass, togglePetMode } from './pet-state';

describe('pet-state', () => {
  it('creates the default idle pet state', () => {
    expect(createPetState()).toEqual({ mode: 'idle' });
  });

  it('maps idle mode to a stable CSS class', () => {
    expect(getPetModeClass({ mode: 'idle' })).toBe('pet--idle');
  });

  it('maps working mode to a stable CSS class', () => {
    expect(getPetModeClass({ mode: 'working' })).toBe('pet--working');
  });

  it('toggles between idle and working modes', () => {
    expect(togglePetMode({ mode: 'idle' })).toEqual({ mode: 'working' });
    expect(togglePetMode({ mode: 'working' })).toEqual({ mode: 'idle' });
  });
});
