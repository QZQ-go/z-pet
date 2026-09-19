import { getCurrentWindow } from '@tauri-apps/api/window';
import { LogicalPosition } from '@tauri-apps/api/dpi';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';

export const PET_STORY_WINDOW_LABEL = 'pet-story';

export function buildPetStoryUrl(): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('view', 'story');
  return url.toString();
}

let opening: Promise<void> | undefined;

/** Story is an independent singleton; daily chat and work keep running. */
export function openPetStoryWindow(): Promise<void> {
  if (opening) return opening;
  opening = (async () => {
    if (!('__TAURI_INTERNALS__' in window)) {
      window.open(buildPetStoryUrl(), 'z-pet-story', 'noopener,noreferrer');
      return;
    }
    const existing = await WebviewWindow.getByLabel(PET_STORY_WINDOW_LABEL);
    if (existing) {
      await existing.show();
      await existing.setFocus();
      return;
    }
    const storyWindow = new WebviewWindow(PET_STORY_WINDOW_LABEL, {
      url: buildPetStoryUrl(), title: '小Z的异闻簿',
      width: 1180, height: 760, minWidth: 760, minHeight: 560,
      center: true, resizable: true, decorations: true,
      titleBarStyle: 'overlay', hiddenTitle: true,
      trafficLightPosition: new LogicalPosition(16, 18),
      transparent: false, visible: false, focus: false,
    });
    await new Promise<void>((resolve, reject) => {
      void storyWindow.once('tauri://created', () => resolve());
      void storyWindow.once('tauri://error', () => reject(new Error('story-window-create-failed')));
    });
  })().finally(() => { opening = undefined; });
  return opening;
}

export async function activatePetStoryWindow(): Promise<void> {
  if ('__TAURI_INTERNALS__' in window) {
    await getCurrentWindow().show();
    await getCurrentWindow().setFocus();
  }
}
