import { WebviewWindow } from '@tauri-apps/api/webviewWindow';

export const PET_CONSOLE_WINDOW_LABEL = 'pet-console';

export async function openPetConsoleWindow(): Promise<void> {
  try {
    const existingWindow = await WebviewWindow.getByLabel(PET_CONSOLE_WINDOW_LABEL);

    if (existingWindow) {
      await existingWindow.show();
      await existingWindow.setFocus();
      return;
    }

    const consoleUrl = new URL(window.location.href);
    consoleUrl.searchParams.set('view', 'console');

    const consoleWindow = new WebviewWindow(PET_CONSOLE_WINDOW_LABEL, {
      url: consoleUrl.toString(),
      title: 'z-pet Control Console',
      width: 1120,
      height: 760,
      minWidth: 920,
      minHeight: 640,
      center: true,
      resizable: true,
      decorations: true,
      transparent: false,
      focus: true,
    });

    consoleWindow.once('tauri://created', () => {});
    consoleWindow.once('tauri://error', () => {});
  } catch {
    window.open(new URL('?view=console', window.location.href).toString(), '_blank', 'noopener,noreferrer');
  }
}
