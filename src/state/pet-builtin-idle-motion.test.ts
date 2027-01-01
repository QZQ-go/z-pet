import { describe, expect, it } from 'vitest';
import type { PetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import { createEditablePetPreferences } from './editable-pet-test-fixture';
import { sanitizeBuiltinIdleMotionOverride, resolveSuiteIdleMotionStyle } from './pet-builtin-idle-motion';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import { sanitizePetPreferences } from './pet-preferences-migration';
import { parseStoredPetPreferencesCandidate } from './pet-preferences-storage';
import { getActiveSuite } from './pet-preferences-service-state';
import { projectPetSuitePolicy } from './pet-suite-policy';

describe('bundled pet idle motion choice', () => {
  it('keeps only explicit known values as the profile-local override', () => {
    expect(sanitizeBuiltinIdleMotionOverride('vertical')).toBe('vertical');
    expect(sanitizeBuiltinIdleMotionOverride('sway')).toBe('sway');
    for (const value of [undefined, null, '', 'future-style', true, 1, {}]) {
      expect(sanitizeBuiltinIdleMotionOverride(value)).toBeUndefined();
    }
  });

  it('resolves the bundled pet from the profile override and falls back to its official record', () => {
    const preferences = createDefaultPetPreferences();
    const builtin = getActiveSuite(preferences);
    expect(builtin.id).toBe('default-suite');
    expect(resolveSuiteIdleMotionStyle(builtin, preferences)).toBe('vertical');
    expect(resolveSuiteIdleMotionStyle(builtin, { builtinIdleMotionOverride: 'sway' })).toBe('sway');
    expect(resolveSuiteIdleMotionStyle(builtin, { builtinIdleMotionOverride: 'vertical' })).toBe('vertical');
    // A stale official record without the field still reads as the sway default.
    expect(resolveSuiteIdleMotionStyle({ id: builtin.id }, {})).toBe('sway');
  });

  it('never lets the profile override leak into user suites, which own their field', () => {
    const user = getActiveSuite(createEditablePetPreferences({ idleMotionStyle: 'vertical' }));
    expect(user.id).not.toBe('default-suite');
    expect(resolveSuiteIdleMotionStyle(user, { builtinIdleMotionOverride: 'sway' })).toBe('vertical');
    expect(resolveSuiteIdleMotionStyle({ id: user.id }, { builtinIdleMotionOverride: 'sway' })).toBe('sway');
    expect(resolveSuiteIdleMotionStyle({ id: user.id, idleMotionStyle: 'future' as unknown as PetIdleMotionStyle }, {})).toBe('sway');
    expect(resolveSuiteIdleMotionStyle(undefined, { builtinIdleMotionOverride: 'vertical' })).toBe('sway');
  });

  it('allows every existing card to choose idle motion while only user suites stay editable', () => {
    const preferences = createDefaultPetPreferences();
    const builtin = getActiveSuite(preferences);
    expect(projectPetSuitePolicy(builtin, preferences.suiteLibrary)).toMatchObject({
      canEdit: false, canChooseIdleMotion: true, canExport: true,
    });
    expect(projectPetSuitePolicy(undefined, preferences.suiteLibrary).canChooseIdleMotion).toBe(false);
    const user = getActiveSuite(createEditablePetPreferences());
    expect(projectPetSuitePolicy(user, { suites: [user] })).toMatchObject({
      canEdit: true, canChooseIdleMotion: true,
    });
  });

  it('round-trips a valid override through load sanitization and drops unknown values', () => {
    const kept = sanitizePetPreferences({
      suiteLibrary: { activeSuiteId: 'default-suite', suites: [] },
      builtinIdleMotionOverride: 'sway',
    });
    expect(kept.builtinIdleMotionOverride).toBe('sway');
    expect(resolveSuiteIdleMotionStyle(getActiveSuite(kept), kept)).toBe('sway');

    const dropped = sanitizePetPreferences({
      suiteLibrary: { activeSuiteId: 'default-suite', suites: [] },
      builtinIdleMotionOverride: 'future-style',
    });
    expect(dropped).not.toHaveProperty('builtinIdleMotionOverride');

    const parsed = parseStoredPetPreferencesCandidate(
      JSON.stringify({ builtinIdleMotionOverride: 'sway' }),
    );
    expect(parsed?.builtinIdleMotionOverride).toBe('sway');
  });

  it('keeps an explicit suite sway through load sanitization without inventing a choice', () => {
    const kept = sanitizePetPreferences(createEditablePetPreferences({ idleMotionStyle: 'sway' }));
    expect(getActiveSuite(kept).idleMotionStyle).toBe('sway');
    expect(resolveSuiteIdleMotionStyle(getActiveSuite(kept), kept)).toBe('sway');

    for (const idleMotionStyle of [undefined, 'future-style']) {
      const preferences = sanitizePetPreferences(createEditablePetPreferences({
        idleMotionStyle: idleMotionStyle as PetIdleMotionStyle,
      }));
      expect(getActiveSuite(preferences)).not.toHaveProperty('idleMotionStyle');
      expect(resolveSuiteIdleMotionStyle(getActiveSuite(preferences), preferences)).toBe('sway');
    }
  });
});
