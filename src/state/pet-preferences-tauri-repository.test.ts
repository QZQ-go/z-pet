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
import {
  collectTauriLegacyPreferencesCandidate,
  createTauriAppDataPreferencesRepository,
} from './pet-preferences-tauri-repository';
import { createPreferencesMutationIdentity } from './pet-preferences-repository';
import { PREFERENCES_KEY } from './pet-preferences-types';

function createStorageStub(values: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(values));

  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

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

  it('initializes from absent candidate with codec defaults', async () => {
    invokeMock
      .mockResolvedValueOnce({ status: 'ready', revision: 0 })
      .mockResolvedValueOnce({
        status: 'ready',
        revision: 0,
        preferences: createDefaultPetPreferences(),
      });

    const repository = createTauriAppDataPreferencesRepository();
    const result = await repository.initializeFromLegacy(null);

    const initializeCall = invokeMock.mock.calls.find(
      (call) => call[0] === 'preferences_initialize_from_legacy',
    );
    expect(initializeCall?.[1]).toMatchObject({
      input: { candidate: { status: 'absent' } },
    });
    expect(
      (initializeCall?.[1] as { input: { installPreferences: unknown } }).input
        .installPreferences,
    ).toMatchObject({ petScale: 1 });

    expect(result.status).toBe('ready');
  });

  it('sanitizes present legacy raw into install preferences', async () => {
    const legacyRaw = JSON.stringify({
      petScale: 0.75,
      suiteLibrary: { activeSuiteId: 's', suites: [] },
    });

    invokeMock
      .mockResolvedValueOnce({ status: 'ready', revision: 0 })
      .mockResolvedValueOnce({
        status: 'ready',
        revision: 0,
        preferences: createDefaultPetPreferences(),
      });

    const repository = createTauriAppDataPreferencesRepository();
    await repository.initializeFromLegacy({
      status: 'present',
      raw: legacyRaw,
      sourceCategory: 'tauri-dev-origin',
    });

    const initializeCall = invokeMock.mock.calls.find(
      (call) => call[0] === 'preferences_initialize_from_legacy',
    );
    expect(initializeCall?.[1]).toMatchObject({
      input: { candidate: { status: 'present', raw: legacyRaw } },
    });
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

describe('collectTauriLegacyPreferencesCandidate', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports absent when the legacy key is missing', () => {
    vi.stubGlobal('window', { localStorage: createStorageStub() });

    expect(collectTauriLegacyPreferencesCandidate()).toEqual({ status: 'absent' });
  });

  it('reports present with the raw current-origin value', () => {
    vi.stubGlobal('window', {
      localStorage: createStorageStub({ [PREFERENCES_KEY]: '{"petScale":0.75}' }),
    });

    expect(collectTauriLegacyPreferencesCandidate()).toEqual({
      status: 'present',
      raw: '{"petScale":0.75}',
      sourceCategory: 'tauri-dev-origin',
    });
  });

  it('blocks oversized raw payloads before IPC transport', () => {
    vi.stubGlobal('window', {
      localStorage: createStorageStub({ [PREFERENCES_KEY]: 'x'.repeat(8 * 1024 * 1024 + 1) }),
    });

    const candidate = collectTauriLegacyPreferencesCandidate();

    expect(candidate?.status).toBe('oversized');
    if (candidate?.status === 'oversized') {
      expect(candidate.byteLength).toBeGreaterThan(8 * 1024 * 1024);
    }
  });
});
