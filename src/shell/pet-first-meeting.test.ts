// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { encodePreferencesEnvelope } from '../state/pet-preferences-envelope';
import { createFakePreferencesRepository } from '../state/pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createPetPreferencesOperations } from '../state/pet-preferences-service-operations';
import {
  consumeFirstMeeting,
  FIRST_MEETING_REPLAY_EVENT,
  FIRST_MEETING_REPLAY_RESULT_EVENT,
  isFirstMeetingPet,
  listenFirstMeetingReplay,
  requestFirstMeetingReplay,
  waitForFirstMeetingVisibility,
} from './pet-first-meeting';

const { emitTo, listen } = vi.hoisted(() => ({
  emitTo: vi.fn<(target: string, event: string, payload: { requestId: string; started?: boolean }) => Promise<void>>(),
  listen: vi.fn<(
    event: string,
    callback: (event: { payload: unknown }) => void | Promise<void>,
    options: { target: string },
  ) => Promise<() => void>>(),
}));

vi.mock('@tauri-apps/api/event', () => ({ emitTo, listen }));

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
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    emitTo.mockReset();
    listen.mockReset();
  });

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

  it('brings a covered native pet forward for replay and waits for its WebView to become visible', async () => {
    vi.useFakeTimers();
    const invoke = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke, metadata: { currentWindow: { label: 'main' } } });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const ready = vi.fn();
    const pending = waitForFirstMeetingVisibility('replay').then(ready);
    await vi.advanceTimersByTimeAsync(0);
    expect(invoke).toHaveBeenCalledWith('plugin:window|set_focus', { label: 'main' }, undefined);
    expect(ready).not.toHaveBeenCalled();

    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await pending;
    expect(ready).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    await waitForFirstMeetingVisibility('replay');
    expect(invoke).toHaveBeenCalledOnce();
  });

  it('bounds startup visibility waiting without taking focus', async () => {
    vi.useFakeTimers();
    const invoke = vi.fn();
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke, metadata: { currentWindow: { label: 'main' } } });
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const pending = waitForFirstMeetingVisibility('startup');
    await vi.runAllTimersAsync();
    await pending;
    expect(invoke).not.toHaveBeenCalled();
  });

  it('broadcasts between browser pages and also accepts a local event', async () => {
    const listener = vi.fn(async () => true);
    const unlisten = await listenFirstMeetingReplay(listener);
    await expect(requestFirstMeetingReplay()).resolves.toBe(true);
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new Event(FIRST_MEETING_REPLAY_EVENT));
    expect(listener).toHaveBeenCalledTimes(2);
    unlisten();
    window.dispatchEvent(new Event(FIRST_MEETING_REPLAY_EVENT));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])('returns the main window decision %s to the console', async (started) => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    listen.mockResolvedValue(vi.fn());
    emitTo.mockResolvedValue(undefined);
    let completeReplay!: (value: boolean) => void;
    const replay = vi.fn(() => new Promise<boolean>(resolve => { completeReplay = resolve; }));
    await listenFirstMeetingReplay(replay);

    const [event, receive, options] = listen.mock.calls[0];
    expect(event).toBe(FIRST_MEETING_REPLAY_EVENT);
    expect(options).toEqual({ target: 'main' });
    const expiresAt = Date.now() + 5_000;
    const pending = receive({ payload: { requestId: 'meeting-request', expiresAt } });
    expect(replay).toHaveBeenCalledWith(expiresAt);
    expect(emitTo).not.toHaveBeenCalled();
    completeReplay(started);
    await pending;
    expect(emitTo).toHaveBeenCalledWith('pet-console', FIRST_MEETING_REPLAY_RESULT_EVENT, {
      requestId: 'meeting-request', started,
    });
  });

  it('uses the matching result and removes the response listener', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    const unlisten = vi.fn();
    listen.mockResolvedValue(unlisten);
    emitTo.mockResolvedValue(undefined);

    const pending = requestFirstMeetingReplay();
    await vi.waitFor(() => expect(emitTo).toHaveBeenCalledWith('main', FIRST_MEETING_REPLAY_EVENT, {
      requestId: expect.any(String), expiresAt: expect.any(Number),
    }));
    const [event, receive, options] = listen.mock.calls[0];
    expect(event).toBe(FIRST_MEETING_REPLAY_RESULT_EVENT);
    expect(options).toEqual({ target: 'pet-console' });
    const { requestId } = emitTo.mock.calls[0][2];

    receive({ payload: { requestId: 'stale', started: true } });
    receive({ payload: { requestId } });
    receive({ payload: { requestId, started: false } });
    await expect(pending).resolves.toBe(false);
    expect(unlisten).toHaveBeenCalledOnce();
  });

  it('times out and releases a response listener that registers late', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    const unlisten = vi.fn();
    let completeRegistration!: (stop: () => void) => void;
    listen.mockImplementation(() => new Promise(resolve => { completeRegistration = resolve; }));

    const pending = expect(requestFirstMeetingReplay()).rejects.toThrow('First meeting replay timed out');
    await vi.runAllTimersAsync();
    await pending;
    completeRegistration(unlisten);
    await vi.runAllTimersAsync();
    expect(unlisten).toHaveBeenCalledOnce();
    expect(emitTo).not.toHaveBeenCalled();
  });

  it('releases the response listener when the request is aborted', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    const unlisten = vi.fn();
    listen.mockResolvedValue(unlisten);
    emitTo.mockResolvedValue(undefined);
    const controller = new AbortController();

    const pending = requestFirstMeetingReplay(controller.signal);
    await vi.waitFor(() => expect(emitTo).toHaveBeenCalledOnce());
    controller.abort();
    await expect(pending).resolves.toBe(false);
    expect(unlisten).toHaveBeenCalledOnce();
  });
});
