import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();
const listenMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...(args as [])),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => listenMock(...(args as [])),
}));

import { createDefaultPetPreferences } from './pet-preferences-defaults';
import { createTauriAppDataPreferencesRepository } from './pet-preferences-tauri-repository';
import { createPreferencesMutationIdentity, type PreferencesCommitRequest } from './pet-preferences-repository';
import { bootstrapPetPreferences } from './pet-preferences-bootstrap';
import { createStoredPetPreferencesValue } from './pet-preferences-storage';
import type { PetPreferences } from './pet-preferences-types';

function baseCommitRequest() {
  const preferences = createDefaultPetPreferences();

  return {
    expectedRevision: 0,
    operationId: 'op-1',
    mutation: createPreferencesMutationIdentity('app-field', {
      fingerprintSource: { field: 'dividerPercent', value: 60 },
    }),
    nextPreferences: { ...preferences, dividerPercent: 60 },
  };
}

describe('createTauriAppDataPreferencesRepository', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    listenMock.mockReset();
  });

  it('maps load outcomes from the native command', async () => {
    invokeMock.mockResolvedValueOnce({
      status: 'ready',
      revision: 7,
      preferences: { petScale: 1 },
    });

    const repository = createTauriAppDataPreferencesRepository();
    const result = await repository.load();

    expect(invokeMock).toHaveBeenCalledWith('preferences_load');
    expect(result).toEqual({
      status: 'ready',
      snapshot: { revision: 7, preferences: { petScale: 1 } },
    });

    invokeMock.mockResolvedValueOnce({ status: 'not-initialized' });
    expect(await repository.load()).toEqual({ status: 'not-initialized', snapshot: null });
  });

  it('maps commit outcomes and composes the snapshot from nextPreferences', async () => {
    invokeMock.mockResolvedValueOnce({
      status: 'committed',
      revision: 1,
      receipt: {
        operationId: 'op-1',
        mutation: { kind: 'app-field', fingerprint: 'fnv1a64:abc' },
        committedRevision: 1,
        committedAt: '2026-09-22T00:00:00Z',
      },
    });

    const repository = createTauriAppDataPreferencesRepository();
    const request = baseCommitRequest();
    const result = await repository.commit(request);

    expect(invokeMock).toHaveBeenCalledWith('preferences_commit', {
      input: {
        expectedRevision: 0,
        operationId: 'op-1',
        mutation: request.mutation,
        nextPreferences: request.nextPreferences,
      },
    });

    expect(result.status).toBe('committed');
    if (result.status !== 'committed') return;

    expect(result.receipt.operationId).toBe('op-1');
    expect(result.snapshot.revision).toBe(1);
    expect(result.snapshot.preferences).toBe(request.nextPreferences);
  });

  it('commits global touch bounce for the active bundled suite and reloads the canonical values', async () => {
    const initial = JSON.parse(JSON.stringify(createStoredPetPreferencesValue(createDefaultPetPreferences()))) as PetPreferences;
    const initialSuite = initial.suiteLibrary.suites[0];
    let canonical = initial;
    let revision = 3;
    listenMock.mockResolvedValue(() => undefined);
    invokeMock.mockImplementation(async (command: string, args?: { input: PreferencesCommitRequest }) => {
      if (command === 'preferences_load') return { status: 'ready', preferences: canonical, revision };
      if (command !== 'preferences_commit' || !args) throw new Error(command);
      const { nextPreferences, expectedRevision, mutation, operationId } = args.input;
      if (revision !== expectedRevision) return { status: 'revision-conflict', currentRevision: revision };
      const candidate = JSON.parse(JSON.stringify(nextPreferences)) as PetPreferences;
      // Native ordinary app-field commits compare the bundled JSON record in
      // the candidate against the locked canonical revision.
      if (mutation.kind === 'app-field' && JSON.stringify(candidate.suiteLibrary.suites[0]) !== JSON.stringify(initialSuite)) {
        return { status: 'invalid-request', reason: 'suite-protected' };
      }
      canonical = candidate;
      revision += 1;
      return { status: 'committed', revision, receipt: {
        operationId, mutation, committedRevision: revision, committedAt: '2027-01-02T00:00:00Z',
      } };
    });

    const options = {
      repository: createTauriAppDataPreferencesRepository(),
      installedAssetRegistry: {},
      assetStoreDriver: null,
      convergeSuiteGalleryOnLoad: false,
    } as const;
    const opened = await bootstrapPetPreferences(options);
    if (opened.status !== 'ready') throw new Error(opened.status);
    // The registry projection reconstitutes restConfig in memory. Persistence
    // of application settings must retain its absence in the canonical suite.
    expect(opened.service.getSnapshot()?.suiteLibrary.suites[0].restConfig).toBeDefined();
    expect(initialSuite.restConfig).toBeUndefined();

    const patch = { touchBounceStrengthPercent: 200, touchBounceDurationMs: 140 };
    expect(await opened.operations.setTouchBouncePreferences(patch)).toMatchObject({ status: 'committed', committedRevision: 4 });
    expect(canonical).toEqual({ ...initial, ...patch });
    opened.service.unmount();

    const reopened = await bootstrapPetPreferences(options);
    if (reopened.status !== 'ready') throw new Error(reopened.status);
    expect(reopened.service.getSnapshot()).toMatchObject({ ...patch, suiteLibrary: { activeSuiteId: initialSuite.id } });
    expect(reopened.service.getRevision()).toBe(4);
    reopened.service.unmount();
  });

  it('reloads the canonical snapshot when a commit was already committed', async () => {
    invokeMock
      .mockResolvedValueOnce({
        status: 'already-committed',
        revision: 3,
        receipt: {
          operationId: 'op-1',
          mutation: { kind: 'app-field', fingerprint: 'fnv1a64:abc' },
          committedRevision: 1,
          committedAt: '2026-09-22T00:00:00Z',
        },
      })
      .mockResolvedValueOnce({
        status: 'ready',
        revision: 3,
        preferences: { petScale: 0.5 },
      });

    const repository = createTauriAppDataPreferencesRepository();
    const result = await repository.commit(baseCommitRequest());

    expect(result.status).toBe('already-committed');
    if (result.status !== 'already-committed') return;
    expect(result.snapshot.revision).toBe(3);
    expect(result.snapshot.preferences).toEqual({ petScale: 0.5 });
  });

  it('initializes defaults with codec-provided install preferences', async () => {
    invokeMock
      .mockResolvedValueOnce({ status: 'ready', revision: 0 })
      .mockResolvedValueOnce({
        status: 'ready',
        revision: 0,
        preferences: createDefaultPetPreferences(),
      });

    const repository = createTauriAppDataPreferencesRepository();
    const result = await repository.initializeDefault();

    const initializeCall = invokeMock.mock.calls.find(
      (call) => call[0] === 'preferences_initialize_default',
    );
    expect(initializeCall?.[1]).toMatchObject({
      input: {
        installPreferences: expect.objectContaining({ petScale: 1, firstMeetingPending: true }),
      },
    });

    expect(result.status).toBe('ready');
  });

  it('maps initialize storage failure', async () => {
    invokeMock.mockResolvedValueOnce({ status: 'storage-failure' });

    const repository = createTauriAppDataPreferencesRepository();
    const result = await repository.initializeDefault();

    expect(result).toEqual({ status: 'storage-failure' });
  });

  it('wires revision events through loadAndSubscribe', async () => {
    const registeredHandlers: Array<(event: { payload: { revision: number } }) => void> = [];
    listenMock.mockImplementationOnce(
      async (_event: string, handler: (event: { payload: { revision: number } }) => void) => {
        registeredHandlers.push(handler);
        return () => {};
      },
    );
    invokeMock
      .mockResolvedValueOnce({ status: 'ready', revision: 4, preferences: {} })
      .mockResolvedValueOnce({ status: 'ready', revision: 4, preferences: {} });

    const repository = createTauriAppDataPreferencesRepository();
    const events: number[] = [];
    const subscription = await repository.loadAndSubscribe((event) => {
      events.push(event.revision);
    });

    expect(subscription.status).toBe('ready');
    if (subscription.status === 'ready') {
      expect(subscription.snapshot.revision).toBe(4);
    }

    const handler = registeredHandlers[0];
    handler?.({ payload: { revision: 5 } });
    handler?.({ payload: { revision: 5 } });
    handler?.({ payload: { revision: 4 } });

    expect(events).toEqual([5]);
  });
});
