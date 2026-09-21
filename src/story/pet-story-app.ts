import type { AiChatReadiness } from '../ai/ai-chat-readiness';
import { createPetStoryHubController } from './pet-story-hub';
import type { AdventureResponderFactory } from './adventure/types';

export interface PetStoryAppOptions {
  suiteId: string;
  companionNotice?: string;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  createResponder: AdventureResponderFactory;
  getReadiness: () => AiChatReadiness;
  prepareSubmission: () => Promise<boolean>;
  onConfigure: () => void;
}

/** The demo focuses on reading, conversation and story actions. The OS owns closing. */
export function mountPetStoryApp(root: HTMLElement, options: PetStoryAppOptions) {
  root.innerHTML = `<main class="pet-story-window" data-story-window>
    <div class="pet-story-window__titlebar" data-tauri-drag-region aria-hidden="true"></div>
    <p class="pet-story-window__companion" data-story-companion role="status"></p>
    <section class="pet-story-window__workspace" data-story-workspace aria-label="异闻簿"></section>
  </main>`;
  const workspace = root.querySelector<HTMLElement>('[data-story-workspace]')!;
  const companionNotice = root.querySelector<HTMLElement>('[data-story-companion]')!;
  function setCompanionNotice(message: string) {
    companionNotice.textContent = message;
  }
  setCompanionNotice(options.companionNotice ?? '');
  let disposed = false;
  const hub = createPetStoryHubController({
    ...options,
    onModeChange() { if (!disposed) hub.bind(workspace); },
    // Story events never control the desktop pet or the daily chat stage.
    onFeedback() {}, onInterrupt() {}, onAuthoredEmotion() {},
  });
  hub.bind(workspace);
  hub.open();
  return {
    isBusy: () => hub.isBusy(),
    hasUnsavedChanges: () => hub.hasUnsavedChanges(),
    setCompanionNotice,
    refresh() { if (!disposed) hub.bind(workspace); },
    dispose() {
      if (disposed) return;
      disposed = true;
      hub.dispose();
    },
  };
}
