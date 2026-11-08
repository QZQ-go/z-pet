import { describe, expect, it } from 'vitest';
import {
  createPetState,
  getHitTestTargetMode,
  getMainlineMode,
  getPetModeClass,
  isMainlineMode,
  isFreeActivityMode,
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

  it('maps free activity mode to its stable CSS class', () => {
    expect(getPetModeClass({ mode: 'free-activity' })).toBe('pet--free-activity');
  });

  it('maps the user-feedback modes to stable CSS classes', () => {
    expect(getPetModeClass({ mode: 'feedback-head-pat' })).toBe('pet--feedback-head-pat');
    expect(getPetModeClass({ mode: 'feedback-shy' })).toBe('pet--feedback-shy');
  });

  it('identifies free activity as the shared temporary mode', () => {
    expect(isFreeActivityMode('free-activity')).toBe(true);
    expect(isFreeActivityMode('idle')).toBe(false);
    expect(isFreeActivityMode('working')).toBe(false);
    expect(isFreeActivityMode('feedback-head-pat')).toBe(false);
  });

  it('identifies the current mainline mode', () => {
    expect(isMainlineMode('idle')).toBe(true);
    expect(isMainlineMode('working')).toBe(false);
    expect(isMainlineMode('free-activity')).toBe(false);
    expect(isMainlineMode('feedback-head-pat')).toBe(false);
    expect(isMainlineMode('feedback-shy')).toBe(false);
  });

  it('identifies temporary modes that should always fall back to the mainline state', () => {
    expect(isTemporaryMode('idle')).toBe(false);
    expect(isTemporaryMode('working')).toBe(false);
    expect(isTemporaryMode('free-activity')).toBe(true);
    expect(isTemporaryMode('feedback-head-pat')).toBe(true);
    expect(isTemporaryMode('feedback-shy')).toBe(true);
  });

  it('resolves any mode back to the current mainline state', () => {
    expect(getMainlineMode('idle')).toBe('idle');
    expect(getMainlineMode('working')).toBe('idle');
    expect(getMainlineMode('free-activity')).toBe('idle');
    expect(getMainlineMode('feedback-head-pat')).toBe('idle');
    expect(getMainlineMode('feedback-shy')).toBe('idle');
  });

  it('keeps hit-testing aligned with the target pose mode', () => {
    expect(getHitTestTargetMode('idle')).toBe('idle');
    expect(getHitTestTargetMode('working')).toBe('working');
    expect(getHitTestTargetMode('free-activity')).toBe('free-activity');
    expect(getHitTestTargetMode('feedback-head-pat')).toBe('feedback-head-pat');
    expect(getHitTestTargetMode('feedback-shy')).toBe('feedback-shy');
  });
});
