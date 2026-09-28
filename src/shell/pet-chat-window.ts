import { invoke } from '@tauri-apps/api/core';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import {
	DEFAULT_PET_CHAT_LAYOUT_VARIANT,
	PET_CHAT_LAYOUT_QUERY_PARAM,
} from "../chat/pet-chat-layout-variant";
import {
	defaultPetChatHandoffController,
	type PetChatHandoffController,
	type PetChatHandoffChatWindow,
} from "./pet-chat-handoff";
import { resolveNativeToolWindowChrome } from "./window-chrome-policy";

export const PET_CHAT_WINDOW_LABEL = 'pet-chat';
/** Emitted by the Rust host shell when the quick input shortcut should focus the chat composer. */
export const PET_CHAT_FOCUS_COMPOSER_EVENT = 'z-pet://chat/focus-composer';
/** Broadcast when an already-open chat window should locate a session / message (ZP-2026-0076). */
export const PET_CHAT_LOCATE_MESSAGE_EVENT = 'z-pet://chat/locate-message';

const PET_CHAT_WINDOW_DEFAULT_WIDTH = 1040;
const PET_CHAT_WINDOW_DEFAULT_HEIGHT = 640;
const PET_CHAT_WINDOW_MIN_WIDTH = 760;
const PET_CHAT_WINDOW_MIN_HEIGHT = 560;
const PET_CHAT_WINDOW_MAX_WIDTH = 1080;
const PET_CHAT_WINDOW_MAX_HEIGHT = 780;
const PET_CHAT_WINDOW_SMALL_SCREEN_WIDTH_RATIO = 0.92;
const PET_CHAT_WINDOW_TARGET_ASPECT_RATIO = 1.625;
const PET_CHAT_WINDOW_AVAILABLE_HEIGHT_RATIO = 0.9;

export interface PetChatFocusTarget {
	sessionId: string;
	messageId?: string;
}

export interface OpenPetChatWindowOptions {
	handoffController?: Pick<PetChatHandoffController, "beginHandoff">;
	createHandoffId?: () => string;
	/** Locate this session / message after the chat window opens (ZP-2026-0076). */
	focusTarget?: PetChatFocusTarget;
	/** ZP-2026-0086：以离线演示模式打开聊天窗口；已配置用户自动忽略。 */
	demoMode?: boolean;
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

function buildPetChatUrl(
	handoffId?: string,
	focusTarget?: PetChatFocusTarget,
	demoMode?: boolean,
): string {
  const chatUrl = new URL(window.location.href);
  chatUrl.searchParams.set('view', 'chat');
	chatUrl.searchParams.set(PET_CHAT_LAYOUT_QUERY_PARAM, DEFAULT_PET_CHAT_LAYOUT_VARIANT);
	if (handoffId) {
		chatUrl.searchParams.set('handoffId', handoffId);
	}
	if (focusTarget?.sessionId) {
		chatUrl.searchParams.set('focusSessionId', focusTarget.sessionId);
		if (focusTarget.messageId) {
			chatUrl.searchParams.set('focusMessageId', focusTarget.messageId);
		}
	}
	if (demoMode) {
		chatUrl.searchParams.set('demo', '1');
	}
  return chatUrl.toString();
}

function resolvePetChatWindowSize(): { width: number; height: number } {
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
      width: PET_CHAT_WINDOW_DEFAULT_WIDTH,
      height: PET_CHAT_WINDOW_DEFAULT_HEIGHT,
    };
  }

  const targetWidth = Math.min(
    PET_CHAT_WINDOW_DEFAULT_WIDTH,
    Math.round(availableWidth * PET_CHAT_WINDOW_SMALL_SCREEN_WIDTH_RATIO),
  );
  const width = clampWindowDimension(
    targetWidth,
    PET_CHAT_WINDOW_MIN_WIDTH,
    PET_CHAT_WINDOW_MAX_WIDTH,
  );
  const maxHeightForScreen =
    availableHeight === null
      ? PET_CHAT_WINDOW_MAX_HEIGHT
      : clampWindowDimension(
          Math.round(availableHeight * PET_CHAT_WINDOW_AVAILABLE_HEIGHT_RATIO),
          PET_CHAT_WINDOW_MIN_HEIGHT,
          PET_CHAT_WINDOW_MAX_HEIGHT,
        );

  return {
    width,
    height: clampWindowDimension(
      Math.round(width / PET_CHAT_WINDOW_TARGET_ASPECT_RATIO),
      PET_CHAT_WINDOW_MIN_HEIGHT,
      maxHeightForScreen,
    ),
  };
}

function defaultCreateHandoffId(): string {
	const randomId = globalThis.crypto?.randomUUID?.();

	if (randomId) {
		return randomId;
	}

	return `chat-handoff-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function beginCompanionStageHandoff(
	chatWindow: PetChatHandoffChatWindow | null,
	handoffId: string,
	options: Required<Pick<OpenPetChatWindowOptions, 'handoffController' | 'createHandoffId'>>,
): Promise<void> {
	await options.handoffController.beginHandoff({
		handoffId,
		chatWindow,
	});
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
				label: PET_CHAT_WINDOW_LABEL,
				view: "chat",
			},
		});
	}
}

export async function openPetChatWindow(options: OpenPetChatWindowOptions = {}): Promise<void> {
	const handoffOptions: Required<Pick<OpenPetChatWindowOptions, 'handoffController' | 'createHandoffId'>> = {
		handoffController: options.handoffController ?? defaultPetChatHandoffController,
		createHandoffId: options.createHandoffId ?? defaultCreateHandoffId,
	};
	const handoffId = handoffOptions.createHandoffId();

  try {
    const existingWindow = await WebviewWindow.getByLabel(PET_CHAT_WINDOW_LABEL);

    if (existingWindow) {
      await existingWindow.show();
      await existingWindow.setFocus();
      if (options.focusTarget?.sessionId) {
        await existingWindow.emit(PET_CHAT_LOCATE_MESSAGE_EVENT, {
          sessionId: options.focusTarget.sessionId,
          messageId: options.focusTarget.messageId,
        });
      }
      await beginCompanionStageHandoff(existingWindow, handoffId, handoffOptions);
      await refreshSystemPresenceMenu();
      return;
    }

    const initialSize = resolvePetChatWindowSize();

    const chatWindow = new WebviewWindow(PET_CHAT_WINDOW_LABEL, {
      url: buildPetChatUrl(handoffId, options.focusTarget, options.demoMode),
      title: 'z-pet Chat',
      width: initialSize.width,
      height: initialSize.height,
      minWidth: PET_CHAT_WINDOW_MIN_WIDTH,
      minHeight: PET_CHAT_WINDOW_MIN_HEIGHT,
      center: true,
      resizable: true,
      ...resolveNativeToolWindowChrome(),
      transparent: false,
      focus: true,
    });

    chatWindow.once('tauri://created', () => {});
    chatWindow.once('tauri://error', (error) => {
      recordRendererDiagnostic({
        surface: 'main',
        category: 'window-create-error',
        severity: 'warn',
        message: 'chat window creation failed',
        error,
        payload: {
          label: PET_CHAT_WINDOW_LABEL,
          view: 'chat',
        },
      });
    });
    await beginCompanionStageHandoff(chatWindow, handoffId, handoffOptions);
    await refreshSystemPresenceMenu();
  } catch (error) {
    recordRendererDiagnostic({
      surface: 'main',
      category: 'window-open-fallback',
      severity: 'warn',
      message: 'falling back to browser chat window',
      error,
      payload: {
        label: PET_CHAT_WINDOW_LABEL,
        view: 'chat',
      },
    });
    window.open(buildPetChatUrl(undefined, options.focusTarget, options.demoMode), '_blank', 'noopener,noreferrer');
  }
}

export async function closePetChatWindow(): Promise<void> {
	try {
		const existingWindow = await WebviewWindow.getByLabel(PET_CHAT_WINDOW_LABEL);
		if (!existingWindow) {
			await refreshSystemPresenceMenu();
			return;
		}

		await existingWindow.close();
		await refreshSystemPresenceMenu();
	} catch (error) {
		recordRendererDiagnostic({
			surface: "chat",
			category: "window-close-fallback",
			severity: "warn",
			message: "chat window close failed",
			error,
			payload: {
				label: PET_CHAT_WINDOW_LABEL,
				view: "chat",
			},
		});
	}
}
