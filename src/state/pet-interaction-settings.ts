import type { PetInteractionSettings, PetPreferences, PetSuite } from './pet-preferences-types';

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

export function desktopPetSettings(preferences: Pick<PetPreferences, 'suiteLibrary' | 'actionLinesEnabled' | 'petInteractions'>) {
  const suiteId = preferences.suiteLibrary.activeSuiteId;
  return {
    suiteId,
    actionLinesEnabled: preferences.actionLinesEnabled !== false,
    ...readSettings(preferences.petInteractions?.[suiteId]),
  };
}
