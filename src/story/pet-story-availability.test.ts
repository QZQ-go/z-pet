import { describe, expect, it } from 'vitest';
import { createDefaultPetAiPersona } from '../ai/pet-ai-persona';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import type { PetPreferences, PetSuite } from '../state/pet-preferences-types';
import { loadPetStoryCompanion, rememberPetStoryCompanion, resolvePetStoryCompanion } from './pet-story-availability';

function replaceActiveSuite(
  preferences: PetPreferences,
  update: (suite: PetSuite) => PetSuite,
): PetPreferences {
  return {
    ...preferences,
    suiteLibrary: {
      ...preferences.suiteLibrary,
      suites: preferences.suiteLibrary.suites.map((suite) => (
        suite.id === preferences.suiteLibrary.activeSuiteId ? update(suite) : suite
      )),
    },
  };
}

describe('resolvePetStoryCompanion', () => {
  it('uses the reserved identity even when the stored source is forged', () => {
    const preferences = replaceActiveSuite(createDefaultPetPreferences(), (suite) => ({
      ...suite, provenance: { type: 'imported' },
    }));
    expect(resolvePetStoryCompanion(preferences).suiteId).toBe('default-suite');
  });

  it('supplies the story companion instead of adopting an unrelated pet with the same name', () => {
    const preferences = replaceActiveSuite(createDefaultPetPreferences(), (suite) => ({
      ...suite,
      id: 'other', name: '猫娘小Z',
      provenance: { type: 'user' },
      aiPersona: createDefaultPetAiPersona(),
    }));

    expect(resolvePetStoryCompanion(preferences)).toMatchObject({
      saveSuiteId: 'default-suite', aiPersona: createDefaultPetAiPersona(),
    });
    expect(resolvePetStoryCompanion(preferences).suiteId).toBeUndefined();
  });

  it('finds Xiao Z elsewhere in the library without changing the active desktop pet', () => {
    const preferences = createDefaultPetPreferences();
    const other: PetSuite = { ...preferences.suiteLibrary.suites[0], id: 'other', name: '另一只宠物', provenance: { type: 'imported' } };
    preferences.suiteLibrary.suites.push(other);
    preferences.suiteLibrary.activeSuiteId = other.id;
    expect(resolvePetStoryCompanion(preferences).suiteId).toBe('default-suite');
    expect(preferences.suiteLibrary.activeSuiteId).toBe('other');
  });

  it('ignores a copied source marker and respects a saved participant when the desktop switches', () => {
    const preferences = createDefaultPetPreferences();
    const customized = { ...preferences.suiteLibrary.suites[0], id: 'restored-xiao-z', name: '定制小Z' };
    preferences.suiteLibrary.suites.push(customized);
    preferences.suiteLibrary.activeSuiteId = customized.id;
    expect(resolvePetStoryCompanion(preferences).suiteId).toBe('default-suite');
    const companion = { suiteId: customized.id, saveSuiteId: customized.id };
    preferences.suiteLibrary.activeSuiteId = 'default-suite';
    expect(resolvePetStoryCompanion(preferences, companion).suiteId).toBe(customized.id);
  });

  it('keeps the save namespace with a default companion when the participant is deleted', () => {
    const preferences = createDefaultPetPreferences();
    preferences.suiteLibrary.suites[0].id = 'custom-xiao-z';
    preferences.suiteLibrary.activeSuiteId = 'custom-xiao-z';
    const companion = { suiteId: 'custom-xiao-z', saveSuiteId: 'custom-xiao-z' };
    preferences.suiteLibrary.suites = [];
    const fallback = resolvePetStoryCompanion(preferences, companion);
    expect(fallback.suiteId).toBeUndefined();
    expect(fallback.saveSuiteId).toBe('custom-xiao-z');
    expect(fallback.notice).toContain('默认小Z会陪你继续');
    expect(resolvePetStoryCompanion(preferences, fallback)).toEqual(fallback);
  });

  it('makes the built-in stories available even with an empty library', () => {
    const preferences = createDefaultPetPreferences();
    preferences.suiteLibrary.suites = [];
    expect(resolvePetStoryCompanion(preferences)).toMatchObject({
      saveSuiteId: 'default-suite', aiPersona: createDefaultPetAiPersona(),
    });
  });

  it.each(['broken-json', JSON.stringify({ version: 7 }), JSON.stringify({ version: 1, suiteId: 'other', saveSuiteId: 'wrong' })])(
    'ignores an unusable last-companion hint: %s', (value) => {
      const preferences = createDefaultPetPreferences();
      preferences.suiteLibrary.activeSuiteId = 'missing';
      expect(loadPetStoryCompanion(preferences, { getItem: () => value }).suiteId).toBe('default-suite');
    },
  );

  it('keeps story discovery available when optional companion storage fails', () => {
    const preferences = createDefaultPetPreferences(); preferences.suiteLibrary.activeSuiteId = 'missing';
    const storage = { getItem: () => { throw new Error('unavailable'); }, setItem: () => { throw new Error('unavailable'); } };
    const companion = loadPetStoryCompanion(preferences, storage);
    expect(companion.suiteId).toBe('default-suite');
    expect(() => rememberPetStoryCompanion(storage, companion)).not.toThrow();
  });
});
