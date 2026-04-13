import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

export interface PhysicalPoint {
  x: number;
  y: number;
}

export interface PetWindowController {
  setInteractive(interactive: boolean): Promise<void>;
  focusWindow(): Promise<void>;
  startDragging(): Promise<void>;
  closeWindow(): Promise<void>;
  getCursorPosition(): Promise<PhysicalPoint | null>;
  getWindowOuterPosition(): Promise<PhysicalPoint | null>;
  getScaleFactor(): Promise<number>;
  onFocusChanged(handler: (focused: boolean) => void | Promise<void>): Promise<() => void>;
}

export function createPetWindowController(): PetWindowController {
  let currentWindow: ReturnType<typeof getCurrentWindow> | null = null;

  function logWindowControllerError(action: string, error: unknown): void {
    if (import.meta.env.DEV) {
      console.debug(`[pet-window] ${action} failed`, error);
    }
  }

  try {
    currentWindow = getCurrentWindow();
  } catch (error) {
    logWindowControllerError('get current window', error);
    currentWindow = null;
  }

  return {
    async setInteractive(interactive: boolean): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.setIgnoreCursorEvents(!interactive);
      } catch (error) {
        logWindowControllerError('set interactive state', error);
      }
    },
    async focusWindow(): Promise<void> {
      if (!currentWindow) {
        window.focus();
        return;
      }

      try {
        await currentWindow.setFocus();
      } catch (error) {
        logWindowControllerError('focus window', error);
      }
    },
    async startDragging(): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.startDragging();
      } catch (error) {
        logWindowControllerError('start dragging', error);
      }
    },
    async closeWindow(): Promise<void> {
      if (!currentWindow) {
        window.close();
        return;
      }

      try {
        await currentWindow.close();
      } catch (error) {
        logWindowControllerError('close window', error);
      }
    },
    async getCursorPosition(): Promise<PhysicalPoint | null> {
      try {
        return await invoke<PhysicalPoint>('cursor_position');
      } catch (error) {
        logWindowControllerError('get cursor position', error);
        return null;
      }
    },
    async getWindowOuterPosition(): Promise<PhysicalPoint | null> {
      if (!currentWindow) {
        return null;
      }

      try {
        return await currentWindow.outerPosition();
      } catch (error) {
        logWindowControllerError('get window outer position', error);
        return null;
      }
    },
    async getScaleFactor(): Promise<number> {
      if (!currentWindow) {
        return window.devicePixelRatio || 1;
      }

      try {
        return await currentWindow.scaleFactor();
      } catch (error) {
        logWindowControllerError('get scale factor', error);
        return window.devicePixelRatio || 1;
      }
    },
    async onFocusChanged(handler: (focused: boolean) => void | Promise<void>): Promise<() => void> {
      if (!currentWindow) {
        const handleWindowBlur = () => {
          void handler(false);
        };
        const handleWindowFocus = () => {
          void handler(true);
        };

        window.addEventListener('blur', handleWindowBlur);
        window.addEventListener('focus', handleWindowFocus);

        return () => {
          window.removeEventListener('blur', handleWindowBlur);
          window.removeEventListener('focus', handleWindowFocus);
        };
      }

      try {
        return await currentWindow.onFocusChanged(({ payload: focused }) => handler(focused));
      } catch (error) {
        logWindowControllerError('listen for focus changes', error);
        return () => {};
      }
    },
  };
}
