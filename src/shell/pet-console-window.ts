import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { isTauriRuntime } from './runtime-environment';
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import {
	PET_CONSOLE_NAVIGATE_EVENT,
	type PetConsoleNavigateEventPayload,
} from "./pet-console-navigation";
import { HTML5_DRAG_DROP_WEBVIEW_OPTIONS, resolveNativeToolWindowChrome } from "./window-chrome-policy";

export const PET_CONSOLE_WINDOW_LABEL = 'pet-console';

const PET_CONSOLE_WINDOW_MIN_WIDTH = 960;
const PET_CONSOLE_WINDOW_MIN_HEIGHT = 600;
const PET_CONSOLE_WINDOW_DEFAULT_WIDTH = 1180;
const PET_CONSOLE_WINDOW_DEFAULT_HEIGHT = 720;
const PET_CONSOLE_WINDOW_MAX_WIDTH = 1280;
const PET_CONSOLE_WINDOW_MAX_HEIGHT = 860;
const PET_CONSOLE_WINDOW_SMALL_SCREEN_WIDTH_RATIO = 0.92;
const PET_CONSOLE_WINDOW_TARGET_ASPECT_RATIO = 1.6389;
const PET_CONSOLE_WINDOW_AVAILABLE_HEIGHT_RATIO = 0.9;

export interface OpenPetConsoleWindowOptions {
  section?: 'overview' | 'general' | 'suite' | 'traits' | 'ai' | 'assistant-skills' | 'assets' | 'blueprint' | 'action-editor' | 'action-create' | 'action-templates' | 'gallery' | 'divider' | 'advanced' | 'app-update';
  /** ZP-2026-0086：AI 面板以首启配置向导形态打开（面向无配置用户）。 */
  aiSetup?: 'first-run' | 'add-model' | 'edit-service';
  aiConfigurationId?: string;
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

  if (availableWidth === null) {
    return {
      width: PET_CONSOLE_WINDOW_DEFAULT_WIDTH,
      height: PET_CONSOLE_WINDOW_DEFAULT_HEIGHT,
    };
  }

  const targetWidth = Math.min(
    PET_CONSOLE_WINDOW_DEFAULT_WIDTH,
    Math.round(availableWidth * PET_CONSOLE_WINDOW_SMALL_SCREEN_WIDTH_RATIO),
  );
  const width = clampWindowDimension(
    targetWidth,
    PET_CONSOLE_WINDOW_MIN_WIDTH,
    PET_CONSOLE_WINDOW_MAX_WIDTH,
  );
  const maxHeightForScreen =
    availableHeight === null
      ? PET_CONSOLE_WINDOW_MAX_HEIGHT
      : clampWindowDimension(
          Math.round(availableHeight * PET_CONSOLE_WINDOW_AVAILABLE_HEIGHT_RATIO),
          PET_CONSOLE_WINDOW_MIN_HEIGHT,
          PET_CONSOLE_WINDOW_MAX_HEIGHT,
        );

  return {
    width,
    height: clampWindowDimension(
      Math.round(width / PET_CONSOLE_WINDOW_TARGET_ASPECT_RATIO),
      PET_CONSOLE_WINDOW_MIN_HEIGHT,
      maxHeightForScreen,
    ),
  };
}

export async function openPetConsoleWindow(options: OpenPetConsoleWindowOptions = {}): Promise<void> {
  const applyNavigation = (url: URL): void => {
    url.searchParams.set('view', 'console');
    url.searchParams.set('section', options.section ?? 'general');
    for (const key of ['aiSetup', 'aiConfigurationId'] as const) {
      const value = options[key];
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
  };
  try {
    if (options.section === 'app-update' && isTauriRuntime()) {
      // Reuse the tray route, including native unminimize and cold-start navigation.
      await emit('pet-console:open-app-update');
      return;
    }
    const existingWindow = await WebviewWindow.getByLabel(PET_CONSOLE_WINDOW_LABEL);

    if (existingWindow) {
      if (options.section) {
        await existingWindow.emit<PetConsoleNavigateEventPayload>(
          PET_CONSOLE_NAVIGATE_EVENT,
          { section: options.section, ...(options.aiSetup ? { aiSetup: options.aiSetup } : {}),
            ...(options.aiConfigurationId ? { aiConfigurationId: options.aiConfigurationId } : {}) },
        );
      }
      await existingWindow.show();
      await existingWindow.setFocus();
      await refreshSystemPresenceMenu();
      return;
    }

    const consoleUrl = new URL(window.location.href);
    applyNavigation(consoleUrl);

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
      ...resolveNativeToolWindowChrome(),
      ...HTML5_DRAG_DROP_WEBVIEW_OPTIONS,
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
    applyNavigation(fallbackUrl);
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
