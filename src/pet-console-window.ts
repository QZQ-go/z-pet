import { WebviewWindow } from '@tauri-apps/api/webviewWindow';

export const PET_CONSOLE_WINDOW_LABEL = 'pet-console';

export interface OpenPetConsoleWindowOptions {
  section?: 'overview' | 'assets' | 'gallery' | 'parameters' | 'divider';
}

export async function openPetConsoleWindow(options: OpenPetConsoleWindowOptions = {}): Promise<void> {
  try {
    const existingWindow = await WebviewWindow.getByLabel(PET_CONSOLE_WINDOW_LABEL);

    if (existingWindow) {
      await existingWindow.show();
      await existingWindow.setFocus();
      return;
    }

    const consoleUrl = new URL(window.location.href);
    consoleUrl.searchParams.set('view', 'console');
    if (options.section) {
      consoleUrl.searchParams.set('section', options.section);
    }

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
    const fallbackUrl = new URL(window.location.href);
    fallbackUrl.searchParams.set('view', 'console');
    if (options.section) {
      fallbackUrl.searchParams.set('section', options.section);
    }
    window.open(fallbackUrl.toString(), '_blank', 'noopener,noreferrer');
  }
}
