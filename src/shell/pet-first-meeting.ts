import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createStoredPetPreferencesValue } from '../state/pet-preferences-storage';
import { DEFAULT_PET_SUITE_ID, type PetPreferences } from '../state/pet-preferences-types';
import { PET_CONSOLE_WINDOW_LABEL } from './pet-console-window';
import { isTauriRuntime } from './runtime-environment';
import { createWindowHandoffId } from './window-handoff-id';

export const FIRST_MEETING_REPLAY_EVENT = 'z-pet://first-meeting/replay';
export const FIRST_MEETING_REPLAY_RESULT_EVENT = 'z-pet://first-meeting/replay-result';
const FIRST_MEETING_REPLAY_CHANNEL = 'z-pet:first-meeting-replay';
const FIRST_MEETING_REPLAY_TIMEOUT_MS = 5_000;

interface FirstMeetingReplayResult {
  requestId: string;
  started: boolean;
}

export function isFirstMeetingPet(snapshot: PetPreferences): boolean {
  return snapshot.suiteLibrary.activeSuiteId === DEFAULT_PET_SUITE_ID
    && snapshot.suiteLibrary.suites.some((suite) => suite.id === DEFAULT_PET_SUITE_ID);
}

export async function consumeFirstMeeting(
  service: PetPreferencesRepositoryService,
): Promise<boolean> {
  if (service.getSnapshot()?.firstMeetingPending !== true) return false;

  const outcome = await service.submit({
    kind: 'app-field',
    fingerprintSource: { operation: 'consume-first-meeting' },
    recompute(current) {
      return current.firstMeetingPending === true
        ? createStoredPetPreferencesValue({ ...current, firstMeetingPending: false })
        : current;
    },
  }).catch(() => null);

  return outcome?.status === 'committed' && outcome.snapshot.firstMeetingPending !== true;
}

export async function waitForFirstMeetingVisibility(reason: 'startup' | 'replay'): Promise<void> {
  if (!document.hidden) return;
  // A fully covered WKWebView can be hidden even while the host window is
  // visible. Only a user-requested replay may bring the pet to the front.
  if (reason === 'replay') {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().setFocus();
    if (!document.hidden) return;
  }
  await new Promise<void>(resolve => {
    const finish = () => {
      document.removeEventListener('visibilitychange', finish);
      clearTimeout(timeout);
      resolve();
    };
    const timeout = setTimeout(finish, 2_000);
    document.addEventListener('visibilitychange', finish);
  });
}

export async function listenFirstMeetingReplay(
  listener: (expiresAt?: number) => Promise<boolean>,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    const handler = () => { void listener().catch(() => {}); };
    const handleMessage = ({ data }: MessageEvent<unknown>) => {
      if (data === FIRST_MEETING_REPLAY_EVENT) handler();
    };
    const channel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(FIRST_MEETING_REPLAY_CHANNEL)
      : null;
    channel?.addEventListener('message', handleMessage);
    window.addEventListener(FIRST_MEETING_REPLAY_EVENT, handler);
    return () => {
      window.removeEventListener(FIRST_MEETING_REPLAY_EVENT, handler);
      channel?.close();
    };
  }
  return listen<{ requestId: string; expiresAt: number }>(FIRST_MEETING_REPLAY_EVENT, async ({ payload }) => {
    const started = await listener(payload?.expiresAt).catch(() => false);
    const requestId = payload?.requestId;
    if (typeof requestId === 'string' && requestId) {
      await emitTo(PET_CONSOLE_WINDOW_LABEL, FIRST_MEETING_REPLAY_RESULT_EVENT, { requestId, started }).catch(() => {});
    }
  }, { target: 'main' });
}

export async function requestFirstMeetingReplay(signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false;
  if (!isTauriRuntime()) {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(FIRST_MEETING_REPLAY_CHANNEL);
      channel.postMessage(FIRST_MEETING_REPLAY_EVENT);
      channel.close();
    } else {
      window.dispatchEvent(new Event(FIRST_MEETING_REPLAY_EVENT));
    }
    return true;
  }

  const requestId = createWindowHandoffId();
  const expiresAt = Date.now() + FIRST_MEETING_REPLAY_TIMEOUT_MS;
  let settled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let unlisten: UnlistenFn | undefined;
  let abort: (() => void) | undefined;
  try {
    return await new Promise<boolean>((resolve, reject) => {
      abort = () => resolve(false);
      signal?.addEventListener('abort', abort, { once: true });
      timeout = setTimeout(() => reject(new Error('First meeting replay timed out')), FIRST_MEETING_REPLAY_TIMEOUT_MS);
      void listen<FirstMeetingReplayResult>(FIRST_MEETING_REPLAY_RESULT_EVENT, ({ payload }) => {
        if (payload?.requestId === requestId && typeof payload.started === 'boolean') {
          resolve(payload.started);
        }
      }, { target: PET_CONSOLE_WINDOW_LABEL }).then((stop) => {
        if (settled || signal?.aborted) return stop();
        unlisten = stop;
        return emitTo('main', FIRST_MEETING_REPLAY_EVENT, { requestId, expiresAt });
      }).catch(reject);
    });
  } finally {
    settled = true;
    clearTimeout(timeout);
    if (abort) signal?.removeEventListener('abort', abort);
    void Promise.resolve(unlisten?.()).catch(() => {});
  }
}
