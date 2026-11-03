import { describe, expect, it, vi } from 'vitest';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import type { PetPreferences } from '../state/pet-preferences-types';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { preparePiResponsesSuiteSwitchFixture, validatePiResponsesFixture } from './e2e-pi-responses-view';

const profile = '/Library/Application Support/com.qzq.zpet.pi-responses-1792484509986/';
describe('Pi Responses acceptance isolation', () => {
  it('accepts only the dedicated profile and explicit IPv4 loopback origin', () => {
    expect(validatePiResponsesFixture(profile, 'http://127.0.0.1:43210')).toBe('http://127.0.0.1:43210');
  });
  it.each(['/Library/Application Support/com.qzq.zpet/', '/tmp/comXqzqXzpetXpi-responses-1', '/tmp/com.qzq.zpet.pi-responses-1/child'])('rejects non-isolated profile %s', value => {
    expect(() => validatePiResponsesFixture(value, 'http://127.0.0.1:43210')).toThrow('isolated profile');
  });
  it.each(['https://api.openai.com', 'http://localhost:43210', 'http://127.0.0.1', 'http://127.0.0.1:43210/v1', 'http://key@127.0.0.1:43210', 'http://127.0.0.1:43210?target=remote'])('rejects non-fixture destination %s', value => {
    expect(() => validatePiResponsesFixture(profile, value)).toThrow('loopback origin');
  });

  it('creates a named companion suite in the scoped preferences service and restores the source suite', async () => {
    const initial = createDefaultPetPreferences();
    const sourceSuiteId = initial.suiteLibrary.activeSuiteId;
    const priorFixtureSuite = {
      ...initial.suiteLibrary.suites[0]!,
      id: 'suite-fixture-prior',
      name: 'Pi Responses E2E Companion 1',
      provenance: { type: 'user' as const },
      aiPersona: undefined,
    };
    let snapshot: PetPreferences = {
      ...initial,
      suiteLibrary: { ...initial.suiteLibrary, suites: [...initial.suiteLibrary.suites, priorFixtureSuite] },
    };
    const createSuite = vi.fn(async (name: string) => {
      const id = 'suite-fixture-target';
      const suite = { ...priorFixtureSuite, id, name };
      snapshot = { ...snapshot, suiteLibrary: {
        ...snapshot.suiteLibrary,
        activeSuiteId: id,
        suites: [...snapshot.suiteLibrary.suites, suite],
      } };
      return { status: 'committed' as const, snapshot, committedRevision: 2 };
    });
    const setActiveSuiteId = vi.fn(async (suiteId: string) => {
      snapshot = { ...snapshot, suiteLibrary: { ...snapshot.suiteLibrary, activeSuiteId: suiteId } };
      return { status: 'committed' as const, snapshot, committedRevision: 3 };
    });
    const service = { getSnapshot: () => snapshot } as unknown as PetPreferencesRepositoryService;
    const operations = { createSuite, setActiveSuiteId } as unknown as PetPreferencesOperations;

    const fixture = await preparePiResponsesSuiteSwitchFixture(service, operations);

    expect(fixture).toEqual({
      sourceSuiteId,
      targetSuiteId: 'suite-fixture-target',
      targetSuiteName: 'Pi Responses E2E Companion 2',
    });
    expect(createSuite).toHaveBeenCalledOnce();
    expect(createSuite).toHaveBeenCalledWith(fixture.targetSuiteName);
    expect(setActiveSuiteId).toHaveBeenCalledWith(sourceSuiteId);
    expect(snapshot.suiteLibrary.activeSuiteId).toBe(sourceSuiteId);
  });
});
