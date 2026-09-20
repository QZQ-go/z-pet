import { createDefaultPetAiPersona, type PetAiPersona } from '../ai/pet-ai-persona';
import { resolveActiveSuiteCompanionIdentity } from '../state/pet-suite-companion-identity';
import { sanitizePetSuiteProvenance } from '../state/pet-suite-policy';
import {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  type PetPreferences,
  type PetSuite,
} from '../state/pet-preferences-types';

export interface PetStoryCompanion {
  /** Keep the existing v1/v2 save namespace even if the participant is removed. */
  saveSuiteId: string;
  /** Absent when the story supplies its own default Xiao Z. */
  suiteId?: string;
  aiPersona: PetAiPersona;
  notice: string;
}

const COMPANION_KEY = 'z-pet.story.companion.v1';
type StoryCompanionBinding = Pick<PetStoryCompanion, 'saveSuiteId' | 'suiteId'>;

/** Remember the last story participant without putting story state in pet preferences. */
export function loadPetStoryCompanion(
  preferences: PetPreferences,
  storage: Pick<Storage, 'getItem'>,
): PetStoryCompanion {
  const active = preferences.suiteLibrary.suites.find((suite) => suite.id === preferences.suiteLibrary.activeSuiteId);
  // Selecting another Xiao Z before opening still gives access to her existing saves.
  if (active && isXiaoZSuite(active)) return resolvePetStoryCompanion(preferences);
  try {
    const saved = JSON.parse(storage.getItem(COMPANION_KEY) ?? 'null');
    const validId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 256;
    if (saved?.version === 1 && validId(saved.saveSuiteId)
      && (saved.suiteId === undefined || (validId(saved.suiteId) && saved.suiteId === saved.saveSuiteId))) {
      return resolvePetStoryCompanion(preferences, saved);
    }
  } catch { /* An optional discovery hint must never block the built-in stories. */ }
  return resolvePetStoryCompanion(preferences);
}

export function rememberPetStoryCompanion(storage: Pick<Storage, 'getItem' | 'setItem'>, companion: PetStoryCompanion): void {
  try {
    const saved = JSON.stringify({ version: 1, saveSuiteId: companion.saveSuiteId, suiteId: companion.suiteId });
    if (storage.getItem(COMPANION_KEY) !== saved) storage.setItem(COMPANION_KEY, saved);
  } catch { /* Actual journey writes report storage failures through their controllers. */ }
}

function isXiaoZSuite(suite: PetSuite): boolean {
  const source = sanitizePetSuiteProvenance(suite.provenance, suite.id);
  return source.type === 'template-seeded' && source.templateId === DEFAULT_SYSTEM_SUITE_TEMPLATE_ID;
}

/** The built-in stories find their companion; the active desktop pet is only a
 * discovery preference. Once opened, the window keeps its participant and saves. */
export function resolvePetStoryCompanion(
  preferences: PetPreferences,
  previous?: StoryCompanionBinding,
): PetStoryCompanion {
  const { suites, activeSuiteId } = preferences.suiteLibrary;
  const suite = previous
    ? suites.find((candidate) => candidate.id === previous.suiteId)
    : suites.find((candidate) => candidate.id === activeSuiteId && isXiaoZSuite(candidate))
      ?? suites.find((candidate) => candidate.id === DEFAULT_PET_SUITE_ID && isXiaoZSuite(candidate))
      ?? suites.find(isXiaoZSuite);

  if (suite) {
    const identity = resolveActiveSuiteCompanionIdentity({
      ...preferences,
      suiteLibrary: { ...preferences.suiteLibrary, activeSuiteId: suite.id },
    });
    return {
      saveSuiteId: previous?.saveSuiteId ?? suite.id,
      suiteId: suite.id,
      aiPersona: identity.aiPersona ?? createDefaultPetAiPersona(),
      notice: `本篇由「${suite.name}」与你同行。`,
    };
  }

  return {
    saveSuiteId: previous?.saveSuiteId ?? DEFAULT_PET_SUITE_ID,
    aiPersona: createDefaultPetAiPersona(),
    notice: previous?.suiteId || (previous && previous.saveSuiteId !== DEFAULT_PET_SUITE_ID)
      ? '原来的同行桌宠已不可用，默认小Z会陪你继续这段旅途。'
      : '本篇由默认小Z与你同行，无需安装或切换桌宠。',
  };
}
