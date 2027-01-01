// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { encodePreferencesEnvelope } from '../state/pet-preferences-envelope';
import { createFakePreferencesRepository } from '../state/pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createPetPreferencesOperations } from '../state/pet-preferences-service-operations';
import { consumeFirstMeeting, isFirstMeetingPet, listenFirstMeetingReplay, requestFirstMeetingReplay } from './pet-first-meeting';

async function createRepositoryWithPendingMarker() {
  const repository = createFakePreferencesRepository();
  await repository.initializeDefault();
  const envelope = repository.readDecodedEnvelope()!;
  repository.writeCanonicalRaw(encodePreferencesEnvelope({
    ...envelope,
    preferences: { ...envelope.preferences, firstMeetingPending: true },
  }));
  return repository;
}

describe('pet first meeting', () => {
  it('recognizes only the active official bundled pet', () => {
    const preferences = createDefaultPetPreferences();
    expect(isFirstMeetingPet(preferences)).toBe(true);
    expect(isFirstMeetingPet({
      ...preferences,
      suiteLibrary: { ...preferences.suiteLibrary, activeSuiteId: 'user-suite' },
    })).toBe(false);
  });

  it('confirms at most one consumption when two mounted services see the same marker', async () => {
    const repository = await createRepositoryWithPendingMarker();
    const services = [
      createPetPreferencesRepositoryService({ repository, createOperationId: () => 'first-window' }),
      createPetPreferencesRepositoryService({ repository, createOperationId: () => 'second-window' }),
    ];
    await Promise.all(services.map((service) => service.mount()));
    const outcomes = await Promise.all(services.map(consumeFirstMeeting));
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(repository.readDecodedEnvelope()).toMatchObject({
      revision: 1,
      preferences: { firstMeetingPending: false },
    });
    repository.writeCanonicalRaw('corrupt');
    const restored = repository.restoreLastGoodBackup();
    expect(restored.status).toBe('ready');
    expect(restored.snapshot?.preferences.firstMeetingPending).toBeUndefined();
  });

  it('skips ordinary defaults and an unconfirmed write', async () => {
    const legacyRepository = createFakePreferencesRepository();
    const legacy = createPetPreferencesRepositoryService({ repository: legacyRepository });
    await legacy.mount();
    expect(await consumeFirstMeeting(legacy)).toBe(false);
    expect(legacy.getRevision()).toBe(0);

    const repository = await createRepositoryWithPendingMarker();
    const service = createPetPreferencesRepositoryService({ repository });
    await service.mount();
    repository.setNextCommitFault('storage-failure');
    expect(await consumeFirstMeeting(service)).toBe(false);
    expect(service.getSnapshot()?.firstMeetingPending).toBe(true);
  });

  it('preserves the marker through ordinary preference edits and clears it on library restore', async () => {
    const repository = await createRepositoryWithPendingMarker();
    const service = createPetPreferencesRepositoryService({ repository });
    await service.mount();
    const operations = createPetPreferencesOperations(service);
    expect((await operations.setThemePreference('dark')).status).toBe('committed');
    expect(service.getSnapshot()?.firstMeetingPending).toBe(true);

    const base = service.readSnapshot()!;
    const restored = await operations.replacePreferences(base.preferences, { expectedRevision: base.revision });
    expect(restored.status).toBe('committed');
    expect(service.getSnapshot()?.firstMeetingPending).toBeUndefined();
  });

  it('broadcasts between browser pages and also accepts a local event', async () => {
    const listener = vi.fn();
    const unlisten = await listenFirstMeetingReplay(listener);
    await requestFirstMeetingReplay();
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new Event('z-pet://first-meeting/replay'));
    expect(listener).toHaveBeenCalledTimes(2);
    unlisten();
    window.dispatchEvent(new Event('z-pet://first-meeting/replay'));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
