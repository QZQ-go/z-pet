import {
  DEFAULT_FREE_ACTIVITY_LINE_CHANCE_PERCENT,
  FREE_ACTIVITY_LINE_CHANCE_PERCENTS,
  type FreeActivityLineChancePercent,
  type PetInteractionSettings,
  type PetPreferences,
  type PetSuite,
} from './pet-preferences-types';

function readSettings(value: unknown): PetInteractionSettings {
  const settings = value as Partial<PetInteractionSettings> | undefined;
  return {
    touchAi: settings?.touchAi === true,
    activityContext: settings?.activityContext === true,
  };
}

/** Only IDs already installed on this profile can carry an opt-in. */
export function sanitizePetInteractions(
  value: unknown,
  suites: readonly Pick<PetSuite, 'id'>[],
): Record<string, PetInteractionSettings> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const installed = new Set(suites.map(suite => suite.id));
  return Object.fromEntries(Object.entries(value)
    .filter(([id]) => installed.has(id))
    .map(([id, settings]) => [id, readSettings(settings)]));
}

export function sanitizeFreeActivityLineChancePercent(value: unknown): FreeActivityLineChancePercent {
  return FREE_ACTIVITY_LINE_CHANCE_PERCENTS.find(chance => chance === value) ?? DEFAULT_FREE_ACTIVITY_LINE_CHANCE_PERCENT;
}

export function desktopPetSettings(preferences: Pick<PetPreferences,
  'suiteLibrary' | 'actionLinesEnabled' | 'freeActivityLineChancePercent' | 'petInteractions'>) {
  const suiteId = preferences.suiteLibrary.activeSuiteId;
  return {
    suiteId,
    actionLinesEnabled: preferences.actionLinesEnabled !== false,
    freeActivityLineChancePercent: sanitizeFreeActivityLineChancePercent(preferences.freeActivityLineChancePercent),
    ...readSettings(preferences.petInteractions?.[suiteId]),
  };
}
