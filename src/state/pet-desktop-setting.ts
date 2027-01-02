import { refreshBuiltinPet } from './pet-preferences-builtin';
import { resolveFreeActivityIntervalSeconds } from './pet-preferences-migration';
import { createPreferencesMutationIdentity, type PetPreferencesRepository } from './pet-preferences-repository';
import type { PetPreferencesRepositoryService, PetPreferencesSubmitOutcome } from './pet-preferences-repository-service';
import type { FreeActivityLineChancePercent, PetInteractionSettings, PetPreferences } from './pet-preferences-types';
import { desktopPetSettings, sanitizePetInteractions } from './pet-interaction-settings';
import { sanitizeStoredPetTouchBouncePreferences, type PetTouchBounceSettingsPatch } from './pet-touch-bounce-preferences';

export type DesktopPetSetting =
  | { key: 'freeActivityIntervalSeconds'; value: number }
  | { key: 'freeActivityLineChancePercent'; value: FreeActivityLineChancePercent }
  | { key: 'actionLinesEnabled'; value: boolean }
  | { key: 'touchBounce'; value: PetTouchBounceSettingsPatch }
  | { key: keyof PetInteractionSettings; suiteId: string; value: boolean };

export function patchDesktopPetSetting(preferences: PetPreferences, setting: DesktopPetSetting): PetPreferences | null {
  if (setting.key === 'touchBounce') {
    const normalized = sanitizeStoredPetTouchBouncePreferences({ ...preferences, ...setting.value });
    return preferences.touchBounceStrengthPercent === normalized.touchBounceStrengthPercent
      && preferences.touchBounceDurationMs === normalized.touchBounceDurationMs
      ? preferences
      : { ...preferences, ...normalized };
  }
  const { key, value } = setting;
  if (!('suiteId' in setting)) {
    return preferences[setting.key] === value ? preferences : { ...preferences, [key]: value };
  }
  const { suiteId, touchAi, activityContext } = desktopPetSettings(preferences);
  if (suiteId !== setting.suiteId || !preferences.suiteLibrary.suites.some(suite => suite.id === suiteId)) return null;
  const current = { touchAi, activityContext };
  if (current[setting.key] === value) return preferences;
  const petInteractions = sanitizePetInteractions(preferences.petInteractions, preferences.suiteLibrary.suites);
  return { ...preferences, petInteractions: { ...petInteractions, [suiteId]: { ...current, [key]: value } } };
}

/** Patch canonical app settings without rewriting suite projections. At startup also refresh the native cache of the bundled pet. */
export async function persistDesktopPetSetting(
  repository: PetPreferencesRepository,
  service: PetPreferencesRepositoryService,
  setting?: DesktopPetSetting,
): Promise<PetPreferencesSubmitOutcome> {
  const initial = service.getSnapshot();
  if (!initial) return { status: 'not-ready', snapshot: null };
  const nonce = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const operationId = `desktop-setting-${nonce}`;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const loaded = await repository.load();
    if (loaded.status !== 'ready') return { status: 'storage-failure', snapshot: initial };
    const { preferences, revision } = loaded.snapshot;
    const change = setting ?? {
      key: 'freeActivityIntervalSeconds',
      value: resolveFreeActivityIntervalSeconds(preferences),
    };
    const refreshed = setting ? preferences : refreshBuiltinPet(preferences);
    const nextPreferences = patchDesktopPetSetting(refreshed, change);
    if (!nextPreferences) {
      await service.reload();
      return { status: 'conflict', snapshot: service.getSnapshot() ?? initial, reason: 'active-suite-changed' };
    }
    if (preferences === nextPreferences) {
      if (revision !== service.getRevision()) await service.reload();
      return { status: 'unchanged', snapshot: service.getSnapshot() ?? initial };
    }

    const request = {
      expectedRevision: revision,
      operationId,
      mutation: createPreferencesMutationIdentity(refreshed === preferences ? 'app-field' : 'builtin-refresh', { fingerprintSource: change }),
      nextPreferences,
    };
    let result = await repository.commit(request);
    if (result.status === 'commit-outcome-unknown') result = await repository.commit(request);
    if (result.status === 'revision-conflict') continue;
    if (result.status === 'commit-outcome-unknown') {
      return { status: 'commit-outcome-unknown', snapshot: service.getSnapshot() ?? initial };
    }
    if (result.status === 'committed' || result.status === 'already-committed') {
      await service.reload();
      return {
        status: 'committed',
        snapshot: service.getSnapshot() ?? initial,
        committedRevision: result.receipt.committedRevision,
      };
    }

    return { status: 'storage-failure', snapshot: service.getSnapshot() ?? initial };
  }

  return { status: 'conflict', snapshot: service.getSnapshot() ?? initial, reason: 'revision-conflict' };
}
