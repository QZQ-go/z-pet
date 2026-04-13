import { describe, expect, it } from 'vitest';
import {
  createPetState,
  getHitTestTargetMode,
  getPetModeClass,
  getToggleAxisMode,
  isRestMode,
  togglePetMode,
} from './pet-state';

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

  it('maps the rest modes to stable CSS classes', () => {
    expect(getPetModeClass({ mode: 'rest-phone' })).toBe('pet--rest-phone');
    expect(getPetModeClass({ mode: 'rest-tiptoe' })).toBe('pet--rest-tiptoe');
  });

  it('identifies the two rest modes', () => {
    expect(isRestMode('rest-phone')).toBe(true);
    expect(isRestMode('rest-tiptoe')).toBe(true);
    expect(isRestMode('idle')).toBe(false);
    expect(isRestMode('working')).toBe(false);
  });

  it('maps all modes onto the idle/working click-toggle axis', () => {
    expect(getToggleAxisMode('idle')).toBe('idle');
    expect(getToggleAxisMode('working')).toBe('working');
    expect(getToggleAxisMode('rest-phone')).toBe('idle');
    expect(getToggleAxisMode('rest-tiptoe')).toBe('idle');
  });

  it('keeps hit-testing aligned with the target pose mode', () => {
    expect(getHitTestTargetMode('idle')).toBe('idle');
    expect(getHitTestTargetMode('working')).toBe('working');
    expect(getHitTestTargetMode('rest-phone')).toBe('rest-phone');
    expect(getHitTestTargetMode('rest-tiptoe')).toBe('rest-tiptoe');
  });

  it('keeps click toggling on the idle and working axis', () => {
    expect(togglePetMode({ mode: 'idle' })).toEqual({ mode: 'working' });
    expect(togglePetMode({ mode: 'working' })).toEqual({ mode: 'idle' });
    expect(togglePetMode({ mode: 'rest-phone' })).toEqual({ mode: 'working' });
    expect(togglePetMode({ mode: 'rest-tiptoe' })).toEqual({ mode: 'working' });
  });
});
