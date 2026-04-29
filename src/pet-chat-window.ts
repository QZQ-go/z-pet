import { WebviewWindow } from '@tauri-apps/api/webviewWindow';

export const PET_CHAT_WINDOW_LABEL = 'pet-chat';

const PET_CHAT_WINDOW_WIDTH = 520;
const PET_CHAT_WINDOW_HEIGHT = 720;
const PET_CHAT_WINDOW_MIN_WIDTH = 420;
const PET_CHAT_WINDOW_MIN_HEIGHT = 560;

function buildPetChatUrl(): string {
  const chatUrl = new URL(window.location.href);
  chatUrl.searchParams.set('view', 'chat');
  return chatUrl.toString();
}

export async function openPetChatWindow(): Promise<void> {
  try {
    const existingWindow = await WebviewWindow.getByLabel(PET_CHAT_WINDOW_LABEL);

    if (existingWindow) {
      await existingWindow.show();
      await existingWindow.setFocus();
      return;
    }

    const chatWindow = new WebviewWindow(PET_CHAT_WINDOW_LABEL, {
      url: buildPetChatUrl(),
      title: 'z-pet Chat',
      width: PET_CHAT_WINDOW_WIDTH,
      height: PET_CHAT_WINDOW_HEIGHT,
      minWidth: PET_CHAT_WINDOW_MIN_WIDTH,
      minHeight: PET_CHAT_WINDOW_MIN_HEIGHT,
      center: true,
      resizable: true,
      decorations: true,
      transparent: false,
      focus: true,
    });

    chatWindow.once('tauri://created', () => {});
    chatWindow.once('tauri://error', () => {});
  } catch {
    window.open(buildPetChatUrl(), '_blank', 'noopener,noreferrer');
  }
}
