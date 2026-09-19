import { describe, expect, it } from 'vitest';
import { createEmptyPetAiPersona, createDefaultPetAiPersona } from '../ai/pet-ai-persona';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import type { PetPreferences, PetSuite } from '../state/pet-preferences-types';
import { resolveActivePetStorySuite } from './pet-story-availability';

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

describe('resolveActivePetStorySuite', () => {
  it('accepts a legacy built-in Xiao Z suite with an old display name and empty persona', () => {
    const preferences = replaceActiveSuite(createDefaultPetPreferences(), (suite) => ({
      ...suite,
      name: 'Default Pet',
      provenance: {
        type: 'template-seeded',
        templateId: 'default-pet',
        templateVersion: 1,
      },
      aiPersona: createEmptyPetAiPersona(),
    }));

    expect(resolveActivePetStorySuite(preferences)?.id).toBe('default-suite');
  });

  it('keeps the built-in Xiao Z story available after the suite or persona is renamed', () => {
    const preferences = replaceActiveSuite(createDefaultPetPreferences(), (suite) => ({
      ...suite,
      name: '我的桌宠',
      aiPersona: {
        ...createDefaultPetAiPersona(),
        identity: {
          ...createDefaultPetAiPersona().identity,
          name: '阿银',
        },
      },
    }));

    expect(resolveActivePetStorySuite(preferences)?.id).toBe('default-suite');
  });

  it('does not grant the Xiao Z story to a custom suite with a matching display name', () => {
    const preferences = replaceActiveSuite(createDefaultPetPreferences(), (suite) => ({
      ...suite,
      name: '猫娘小Z',
      provenance: { type: 'user' },
      aiPersona: createDefaultPetAiPersona(),
    }));

    expect(resolveActivePetStorySuite(preferences)).toBeUndefined();
  });
});
