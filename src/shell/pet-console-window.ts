import { LogicalPosition } from '@tauri-apps/api/dpi';
import { invoke } from '@tauri-apps/api/core';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import {
	PET_CONSOLE_NAVIGATE_EVENT,
	type PetConsoleNavigateEventPayload,
} from "./pet-console-navigation";

export const PET_CONSOLE_WINDOW_LABEL = 'pet-console';

const PET_CONSOLE_WINDOW_MIN_WIDTH = 1080;
const PET_CONSOLE_WINDOW_MIN_HEIGHT = 640;
const PET_CONSOLE_WINDOW_DEFAULT_WIDTH = 1120;
const PET_CONSOLE_WINDOW_DEFAULT_HEIGHT = 760;
const PET_CONSOLE_WINDOW_MAX_WIDTH = 1480;
const PET_CONSOLE_WINDOW_MAX_HEIGHT = 1040;
const PET_CONSOLE_WINDOW_WIDTH_RATIO = 0.88;
const PET_CONSOLE_WINDOW_HEIGHT_RATIO = 0.9;

export interface OpenPetConsoleWindowOptions {
  section?: 'overview' | 'suite' | 'traits' | 'ai' | 'assets' | 'gallery' | 'divider' | 'lab';
}

async function refreshSystemPresenceMenu(): Promise<void> {
  try {
    await invoke("refresh_system_presence_menu");
  } catch (error) {
    recordRendererDiagnostic({
      surface: "main",
      category: "system-presence-menu-refresh",
      severity: "warn",
      message: "failed to refresh system presence menu",
      error,
      payload: {
        label: PET_CONSOLE_WINDOW_LABEL,
        view: "console",
      },
    });
  }
}

function clampWindowDimension(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveAvailableWindowDimension(...values: Array<number | undefined>): number | null {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return value;
    }
  }

  return null;
}

function resolvePetConsoleWindowSize(): { width: number; height: number } {
  const availableWidth = resolveAvailableWindowDimension(
    window.screen?.availWidth,
    window.innerWidth,
  );
  const availableHeight = resolveAvailableWindowDimension(
    window.screen?.availHeight,
    window.innerHeight,
  );

  return {
    width:
      availableWidth === null
        ? PET_CONSOLE_WINDOW_DEFAULT_WIDTH
        : clampWindowDimension(
            Math.round(availableWidth * PET_CONSOLE_WINDOW_WIDTH_RATIO),
            PET_CONSOLE_WINDOW_MIN_WIDTH,
            PET_CONSOLE_WINDOW_MAX_WIDTH,
          ),
    height:
      availableHeight === null
        ? PET_CONSOLE_WINDOW_DEFAULT_HEIGHT
        : clampWindowDimension(
            Math.round(availableHeight * PET_CONSOLE_WINDOW_HEIGHT_RATIO),
            PET_CONSOLE_WINDOW_MIN_HEIGHT,
            PET_CONSOLE_WINDOW_MAX_HEIGHT,
          ),
  };
}

export async function openPetConsoleWindow(options: OpenPetConsoleWindowOptions = {}): Promise<void> {
  try {
    const existingWindow = await WebviewWindow.getByLabel(PET_CONSOLE_WINDOW_LABEL);

    if (existingWindow) {
      if (options.section) {
        await existingWindow.emit<PetConsoleNavigateEventPayload>(
          PET_CONSOLE_NAVIGATE_EVENT,
          { section: options.section },
        );
      }
      await existingWindow.show();
      await existingWindow.setFocus();
      await refreshSystemPresenceMenu();
      return;
    }

    const consoleUrl = new URL(window.location.href);
    consoleUrl.searchParams.set('view', 'console');
    if (options.section) {
      consoleUrl.searchParams.set('section', options.section);
    }

    const initialSize = resolvePetConsoleWindowSize();

    const consoleWindow = new WebviewWindow(PET_CONSOLE_WINDOW_LABEL, {
      url: consoleUrl.toString(),
      title: 'z-pet Control Console',
      width: initialSize.width,
      height: initialSize.height,
      minWidth: PET_CONSOLE_WINDOW_MIN_WIDTH,
      minHeight: PET_CONSOLE_WINDOW_MIN_HEIGHT,
      center: true,
      resizable: true,
      decorations: true,
      titleBarStyle: 'overlay',
      hiddenTitle: true,
      trafficLightPosition: new LogicalPosition(16, 18),
      transparent: false,
      focus: true,
    });

    consoleWindow.once('tauri://created', () => {});
    consoleWindow.once('tauri://error', (error) => {
      recordRendererDiagnostic({
        surface: 'main',
        category: 'window-create-error',
        severity: 'warn',
        message: 'console window creation failed',
        error,
        payload: {
          label: PET_CONSOLE_WINDOW_LABEL,
          view: 'console',
          section: options.section ?? null,
        },
      });
    });
    await refreshSystemPresenceMenu();
  } catch (error) {
    recordRendererDiagnostic({
      surface: 'main',
      category: 'window-open-fallback',
      severity: 'warn',
      message: 'falling back to browser console window',
      error,
      payload: {
        label: PET_CONSOLE_WINDOW_LABEL,
        view: 'console',
        section: options.section ?? null,
      },
    });
    const fallbackUrl = new URL(window.location.href);
    fallbackUrl.searchParams.set('view', 'console');
    if (options.section) {
      fallbackUrl.searchParams.set('section', options.section);
    }
    window.open(fallbackUrl.toString(), '_blank', 'noopener,noreferrer');
  }
}

export async function isPetConsoleWindowOpen(): Promise<boolean> {
  try {
    return (await WebviewWindow.getByLabel(PET_CONSOLE_WINDOW_LABEL)) !== null;
  } catch {
    return false;
  }
}

export async function closePetConsoleWindow(): Promise<void> {
  try {
    const existingWindow = await WebviewWindow.getByLabel(PET_CONSOLE_WINDOW_LABEL);

    if (!existingWindow) {
      await refreshSystemPresenceMenu();
      return;
    }

    await existingWindow.close();
    await refreshSystemPresenceMenu();
  } catch (error) {
    recordRendererDiagnostic({
      surface: 'main',
      category: 'window-close-fallback',
      severity: 'warn',
      message: 'console window close failed',
      error,
      payload: {
        label: PET_CONSOLE_WINDOW_LABEL,
        view: 'console',
      },
    });
  }
}
