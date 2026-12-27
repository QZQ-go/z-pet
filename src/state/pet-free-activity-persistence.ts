import { resolveFreeActivityIntervalSeconds } from './pet-preferences-migration';
import { createPreferencesMutationIdentity, type PetPreferencesRepository } from './pet-preferences-repository';
import type { PetPreferencesRepositoryService, PetPreferencesSubmitOutcome } from './pet-preferences-repository-service';

export type FreeActivitySetting =
  | { key: 'freeActivityIntervalSeconds'; value: number }
  | { key: 'freeActivityClipsEnabled'; value: boolean };

/** Patch one canonical field without rewriting suite projections. At startup only migrate the interval. */
export async function persistFreeActivitySetting(
  repository: PetPreferencesRepository,
  service: PetPreferencesRepositoryService,
  setting?: FreeActivitySetting,
): Promise<PetPreferencesSubmitOutcome> {
  const initial = service.getSnapshot();
  if (!initial) return { status: 'not-ready', snapshot: null };
  const nonce = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const operationId = `free-activity-${nonce}`;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const loaded = await repository.load();
    if (loaded.status !== 'ready') return { status: 'storage-failure', snapshot: initial };
    const { preferences, revision } = loaded.snapshot;
    const { key, value } = setting ?? {
      key: 'freeActivityIntervalSeconds',
      value: resolveFreeActivityIntervalSeconds(preferences),
    };
    if (preferences[key] === value) {
      if (revision !== service.getRevision()) await service.reload();
      return { status: 'unchanged', snapshot: service.getSnapshot() ?? initial };
    }

    const request = {
      expectedRevision: revision,
      operationId,
      mutation: createPreferencesMutationIdentity('app-field', { fingerprintSource: { key, value } }),
      nextPreferences: { ...preferences, [key]: value },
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
