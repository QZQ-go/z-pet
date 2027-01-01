import { emitTo, listen } from '@tauri-apps/api/event';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createStoredPetPreferencesValue } from '../state/pet-preferences-storage';
import { DEFAULT_PET_SUITE_ID, type PetPreferences } from '../state/pet-preferences-types';
import { isTauriRuntime } from './runtime-environment';

export const FIRST_MEETING_REPLAY_EVENT = 'z-pet://first-meeting/replay';
const FIRST_MEETING_REPLAY_CHANNEL = 'z-pet:first-meeting-replay';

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

export async function listenFirstMeetingReplay(
  listener: () => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    const handler = () => listener();
    const handleMessage = ({ data }: MessageEvent<unknown>) => {
      if (data === FIRST_MEETING_REPLAY_EVENT) listener();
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
  return listen(FIRST_MEETING_REPLAY_EVENT, () => listener(), { target: 'main' });
}

export async function requestFirstMeetingReplay(): Promise<void> {
  if (!isTauriRuntime()) {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(FIRST_MEETING_REPLAY_CHANNEL);
      channel.postMessage(FIRST_MEETING_REPLAY_EVENT);
      channel.close();
    } else {
      window.dispatchEvent(new Event(FIRST_MEETING_REPLAY_EVENT));
    }
    return;
  }
  await emitTo('main', FIRST_MEETING_REPLAY_EVENT);
}
