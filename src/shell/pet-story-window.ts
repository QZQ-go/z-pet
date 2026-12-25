import { getCurrentWindow } from '@tauri-apps/api/window';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { PET_STORY_FEATURE_ENABLED } from '../story/pet-story-feature';
import { HTML5_DRAG_DROP_WEBVIEW_OPTIONS, resolveNativeToolWindowChrome } from './window-chrome-policy';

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
  // ZP-2026-0099：异闻簿产品线冻结，窗口创建通道关闭；直接调用不再产生窗口。
  if (!PET_STORY_FEATURE_ENABLED) return Promise.resolve();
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
      center: true, resizable: true,
      ...resolveNativeToolWindowChrome(),
      ...HTML5_DRAG_DROP_WEBVIEW_OPTIONS,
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
