import {
  createDefaultPetAiPersona,
  sanitizePetAiPersona,
  type PetAiPersona,
} from '../ai/pet-ai-persona';
import type { PetPreferences, PetSuite } from './pet-preferences-types';
import { isTemplateSeededSuite } from './pet-suite-policy';

export interface PetSuiteCompanionIdentity {
  name: string;
  avatarSrc: string;
  aiPersona?: PetAiPersona;
  suiteId?: string;
}

export function resolveActiveSuiteCompanionIdentity(
  preferences: PetPreferences,
): PetSuiteCompanionIdentity {
  const fallbackPersona = createDefaultPetAiPersona();
  const activeSuite = resolveActiveSuite(preferences);

  if (!activeSuite) {
    return {
      name: fallbackPersona.identity.name,
      avatarSrc: fallbackPersona.identity.avatarSrc ?? '',
      aiPersona: fallbackPersona,
    };
  }

  const explicitPersona = resolveExplicitSuitePersona(activeSuite);
  if (explicitPersona) {
    return {
      name: explicitPersona.identity.name || activeSuite.name || fallbackPersona.identity.name,
      avatarSrc: explicitPersona.identity.avatarSrc ?? '',
      aiPersona: explicitPersona,
      suiteId: activeSuite.id,
    };
  }

  if (isTemplateSeededSuite(activeSuite)) {
    return {
      name: fallbackPersona.identity.name,
      avatarSrc: fallbackPersona.identity.avatarSrc ?? '',
      aiPersona: fallbackPersona,
      suiteId: activeSuite.id,
    };
  }

  const suiteName = activeSuite.name.trim() || fallbackPersona.identity.name;
  const suitePersona = createSuiteNameOnlyPersona(suiteName);

  return {
    name: suiteName,
    avatarSrc: '',
    aiPersona: suitePersona,
    suiteId: activeSuite.id,
  };
}

function resolveActiveSuite(preferences: PetPreferences): PetSuite | undefined {
  return preferences.suiteLibrary.suites.find(
    (suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
  ) ?? preferences.suiteLibrary.suites[0];
}

function resolveExplicitSuitePersona(suite: PetSuite): PetAiPersona | undefined {
  if (!suite.aiPersona) {
    return undefined;
  }

  const sanitizedPersona = sanitizePetAiPersona(suite.aiPersona);
  const defaultPersona = createDefaultPetAiPersona();
  const hasDefaultIdentity =
    sanitizedPersona.identity.name === defaultPersona.identity.name
    && sanitizedPersona.identity.avatarSrc === defaultPersona.identity.avatarSrc
    && sanitizedPersona.identity.shortDescription === defaultPersona.identity.shortDescription;
  const hasDefaultPrompt =
    sanitizedPersona.soul.coreTraits.join('\n') === defaultPersona.soul.coreTraits.join('\n')
    && sanitizedPersona.speechStyle.tone === defaultPersona.speechStyle.tone
    && !sanitizedPersona.memorySummary;

  if (!isTemplateSeededSuite(suite) && hasDefaultIdentity && hasDefaultPrompt) {
    return undefined;
  }

  return sanitizedPersona;
}

function createSuiteNameOnlyPersona(name: string): PetAiPersona {
  return sanitizePetAiPersona({
    schemaVersion: 1,
    identity: {
      name,
    },
    soul: {
      coreTraits: [],
    },
    speechStyle: {
      tone: '',
    },
  });
}
