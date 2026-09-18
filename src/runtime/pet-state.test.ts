import { describe, expect, it } from 'vitest';
import {
  createPetState,
  getHitTestTargetMode,
  getMainlineMode,
  getPetModeClass,
  isMainlineMode,
  isRestMode,
  isTemporaryMode,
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
    expect(getPetModeClass({ mode: 'rest-popsicle' })).toBe('pet--rest-popsicle');
  });

  it('maps the user-feedback modes to stable CSS classes', () => {
    expect(getPetModeClass({ mode: 'feedback-head-pat' })).toBe('pet--feedback-head-pat');
    expect(getPetModeClass({ mode: 'feedback-shy' })).toBe('pet--feedback-shy');
  });

  it('identifies the three rest modes', () => {
    expect(isRestMode('rest-phone')).toBe(true);
    expect(isRestMode('rest-tiptoe')).toBe(true);
    expect(isRestMode('rest-popsicle')).toBe(true);
    expect(isRestMode('idle')).toBe(false);
    expect(isRestMode('working')).toBe(false);
    expect(isRestMode('feedback-head-pat')).toBe(false);
    expect(isRestMode('feedback-shy')).toBe(false);
  });

  it('identifies the current mainline mode', () => {
    expect(isMainlineMode('idle')).toBe(true);
    expect(isMainlineMode('working')).toBe(false);
    expect(isMainlineMode('rest-phone')).toBe(false);
    expect(isMainlineMode('rest-tiptoe')).toBe(false);
    expect(isMainlineMode('rest-popsicle')).toBe(false);
    expect(isMainlineMode('feedback-head-pat')).toBe(false);
    expect(isMainlineMode('feedback-shy')).toBe(false);
  });

  it('identifies temporary modes that should always fall back to the mainline state', () => {
    expect(isTemporaryMode('idle')).toBe(false);
    expect(isTemporaryMode('working')).toBe(false);
    expect(isTemporaryMode('rest-phone')).toBe(true);
    expect(isTemporaryMode('rest-tiptoe')).toBe(true);
    expect(isTemporaryMode('rest-popsicle')).toBe(true);
    expect(isTemporaryMode('feedback-head-pat')).toBe(true);
    expect(isTemporaryMode('feedback-shy')).toBe(true);
  });

  it('resolves any mode back to the current mainline state', () => {
    expect(getMainlineMode('idle')).toBe('idle');
    expect(getMainlineMode('working')).toBe('idle');
    expect(getMainlineMode('rest-phone')).toBe('idle');
    expect(getMainlineMode('rest-tiptoe')).toBe('idle');
    expect(getMainlineMode('rest-popsicle')).toBe('idle');
    expect(getMainlineMode('feedback-head-pat')).toBe('idle');
    expect(getMainlineMode('feedback-shy')).toBe('idle');
  });

  it('keeps hit-testing aligned with the target pose mode', () => {
    expect(getHitTestTargetMode('idle')).toBe('idle');
    expect(getHitTestTargetMode('working')).toBe('working');
    expect(getHitTestTargetMode('rest-phone')).toBe('rest-phone');
    expect(getHitTestTargetMode('rest-tiptoe')).toBe('rest-tiptoe');
    expect(getHitTestTargetMode('rest-popsicle')).toBe('rest-popsicle');
    expect(getHitTestTargetMode('feedback-head-pat')).toBe('feedback-head-pat');
    expect(getHitTestTargetMode('feedback-shy')).toBe('feedback-shy');
  });
});
