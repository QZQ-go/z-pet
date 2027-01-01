import {
  createDefaultPetAiPersona,
  sanitizePetAiPersona,
  type PetAiPersona,
} from '../ai/pet-ai-persona';
import {
  clonePetKnowledgeSkill,
  sanitizeOptionalPetKnowledgeSkill,
  type PetKnowledgeSkill,
} from '../ai/pet-knowledge-skill';
import type { PetPreferences, PetSuite } from './pet-preferences-types';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { isBuiltinPetSuite } from './pet-suite-policy';
import { resolveSuiteAvatarSrc } from './resolve-suite-avatar-src';

export interface PetSuiteCompanionIdentity {
  name: string;
  avatarSrc: string;
  aiPersona?: PetAiPersona;
  knowledgeSkill?: PetKnowledgeSkill;
  suiteId?: string;
}

export function resolveActiveSuiteCompanionIdentity(
  preferences: PetPreferences,
  installedAssetRegistry: InstalledAssetRegistry = {},
): PetSuiteCompanionIdentity {
  const fallbackPersona = createDefaultPetAiPersona();
  const activeSuite = resolveActiveSuite(preferences);
  const knowledgeSkill = sanitizeOptionalPetKnowledgeSkill(activeSuite?.knowledgeSkill);

  if (!activeSuite) {
    return {
      name: fallbackPersona.identity.name,
      avatarSrc: '',
      aiPersona: fallbackPersona,
    };
  }

  const knowledgeSkillPatch = knowledgeSkill
    ? { knowledgeSkill: clonePetKnowledgeSkill(knowledgeSkill) }
    : {};
  const avatarSrc = resolveSuiteAvatarSrc(activeSuite, installedAssetRegistry);

  const explicitPersona = resolveExplicitSuitePersona(activeSuite);
  if (explicitPersona) {
    return {
      name: explicitPersona.identity.name || activeSuite.name || fallbackPersona.identity.name,
      avatarSrc,
      aiPersona: explicitPersona,
      ...knowledgeSkillPatch,
      suiteId: activeSuite.id,
    };
  }

  if (isBuiltinPetSuite(activeSuite)) {
    return {
      name: fallbackPersona.identity.name,
      avatarSrc,
      aiPersona: fallbackPersona,
      ...knowledgeSkillPatch,
      suiteId: activeSuite.id,
    };
  }

  const suiteName = activeSuite.name.trim() || fallbackPersona.identity.name;

  return {
    name: suiteName,
    avatarSrc,
    ...knowledgeSkillPatch,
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
    sanitizedPersona.soul.personality === defaultPersona.soul.personality
    && sanitizedPersona.speechStyle.tone === defaultPersona.speechStyle.tone
    && !sanitizedPersona.memorySummary;

  if (!suite.ownsIdentity && !isBuiltinPetSuite(suite) && hasDefaultIdentity && hasDefaultPrompt) {
    return undefined;
  }

  return sanitizedPersona;
}
