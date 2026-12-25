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
import { HTML5_DRAG_DROP_WEBVIEW_OPTIONS, resolveNativeToolWindowChrome } from "./window-chrome-policy";
import { createWindowHandoffId } from "./window-handoff-id";
export {
	PET_CHAT_WINDOW_HIDDEN_EVENT,
	PET_CHAT_WINDOW_SHOWN_EVENT,
	isPetChatWindowVisibilityPayload,
} from './pet-chat-window-visibility';
import {
	PET_CHAT_CONNECTION_INTENT_EVENT,
	PET_CHAT_CONNECTION_READY_EVENT,
	PET_CHAT_CONNECTION_RECEIVED_EVENT,
	PET_CHAT_CONNECTION_CONFIGURATION_ID_QUERY_PARAM,
	PET_CHAT_CONNECTION_INTENT_ID_QUERY_PARAM,
	PET_CHAT_CONNECTION_MODEL_ID_QUERY_PARAM,
	createPetChatConnectionIntent,
	parsePetChatConnectionIntent,
	type PetChatConnectionIntent,
} from "../chat/pet-chat-connection-intent";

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
	suiteId?: string;
	sessionId: string;
	messageId?: string;
}

export interface OpenPetChatWindowOptions {
	handoffController?: Pick<PetChatHandoffController, "beginHandoff">;
	createHandoffId?: () => string;
	/** Locate this session / message after the chat window opens (ZP-2026-0076). */
	focusTarget?: PetChatFocusTarget;
	selectCompanionModel?: boolean;
	/** ZP-2026-0086：以离线演示模式打开聊天窗口；已配置用户自动忽略。 */
	demoMode?: boolean;
	/** Explicitly start a chat from this saved connection. */
	configurationId?: string;
	/** Select this enabled model in the saved connection without a picker. */
	modelId?: string;
	/** Stable intent used when delivering an explicit connection handoff. */
	connectionIntent?: PetChatConnectionIntent;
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
	connectionIntent?: PetChatConnectionIntent,
	selectCompanionModel?: boolean,
): string {
  const chatUrl = new URL(window.location.href);
  chatUrl.searchParams.set('view', 'chat');
	chatUrl.searchParams.set(PET_CHAT_LAYOUT_QUERY_PARAM, DEFAULT_PET_CHAT_LAYOUT_VARIANT);
	for (const parameter of [
		'handoffId',
		'focusSessionId',
		'focusSuiteId',
		'selectCompanionModel',
		'focusMessageId',
		'demo',
		PET_CHAT_CONNECTION_INTENT_ID_QUERY_PARAM,
		PET_CHAT_CONNECTION_CONFIGURATION_ID_QUERY_PARAM,
		PET_CHAT_CONNECTION_MODEL_ID_QUERY_PARAM,
	]) {
		chatUrl.searchParams.delete(parameter);
	}
	if (handoffId) {
		chatUrl.searchParams.set('handoffId', handoffId);
	}
	if (selectCompanionModel) chatUrl.searchParams.set('selectCompanionModel', '1');
	if (focusTarget?.sessionId) {
		if (focusTarget.suiteId) chatUrl.searchParams.set('focusSuiteId', focusTarget.suiteId);
		chatUrl.searchParams.set('focusSessionId', focusTarget.sessionId);
		if (focusTarget.messageId) {
			chatUrl.searchParams.set('focusMessageId', focusTarget.messageId);
		}
	}
	if (demoMode) {
		chatUrl.searchParams.set('demo', '1');
	}
	if (connectionIntent) {
		chatUrl.searchParams.set(
			PET_CHAT_CONNECTION_INTENT_ID_QUERY_PARAM,
			connectionIntent.intentId,
		);
		chatUrl.searchParams.set(
			PET_CHAT_CONNECTION_CONFIGURATION_ID_QUERY_PARAM,
			connectionIntent.configurationId,
		);
		if (connectionIntent.modelId !== undefined) {
			chatUrl.searchParams.set(PET_CHAT_CONNECTION_MODEL_ID_QUERY_PARAM, connectionIntent.modelId);
		}
	}
  return chatUrl.toString();
}

type ConnectionIntentWindow = {
	emit?: (eventName: string, payload: unknown) => Promise<void>;
};

const CONNECTION_INTENT_RESEND_COUNT = 5;
const CONNECTION_INTENT_RESEND_DELAY_MS = 80;
const CONNECTION_INTENT_READY_TIMEOUT_MS = 8_000;
let latestConnectionIntentId: string | undefined;
let latestConnectionIntent: PetChatConnectionIntent | undefined;
interface PendingChatWindowCreation {
	whenCreated: Promise<WebviewWindow>;
}
let latestOpenRequest: string | undefined;
let pendingChatWindowCreation: PendingChatWindowCreation | undefined;

async function waitForPendingChatWindowCreation(creation: PendingChatWindowCreation): Promise<WebviewWindow> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			creation.whenCreated,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error("The chat window could not finish creating")), CONNECTION_INTENT_READY_TIMEOUT_MS);
			}),
		]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

async function deliverConnectionIntent(
	chatWindow: ConnectionIntentWindow | null | undefined,
	intent: PetChatConnectionIntent | undefined,
): Promise<void> {
	if (!chatWindow?.emit || !intent) {
		return;
	}
	const { listen } = await import("@tauri-apps/api/event");
	let settled = false;
	const unlisteners: Array<() => void> = [];
	let resolveReceipt!: () => void;
	let rejectReceipt!: (error: Error) => void;
	const received = new Promise<void>((resolve, reject) => {
		resolveReceipt = resolve;
		rejectReceipt = reject;
	});
	void received.catch(() => {});
	const cleanup = (): void => {
		if (settled) return;
		settled = true;
		clearTimeout(timer);
		unlisteners.forEach((unlisten) => unlisten());
	};
	const timer = setTimeout(() => {
		cleanup();
		if (latestConnectionIntentId !== intent.intentId) {
			resolveReceipt();
		} else {
			rejectReceipt(new Error("The chat window did not receive the connection request"));
		}
	}, CONNECTION_INTENT_READY_TIMEOUT_MS);
	const register = async (registration: Promise<() => void>): Promise<void> => {
		const unlisten = await registration;
		if (settled) unlisten();
		else unlisteners.push(unlisten);
	};
	try {
		await register(listen<{ intentId?: string }>(PET_CHAT_CONNECTION_RECEIVED_EVENT, (event) => {
			if (event.payload?.intentId !== intent.intentId) return;
			cleanup();
			resolveReceipt();
		}));
		await register(listen<{ windowLabel?: string }>(PET_CHAT_CONNECTION_READY_EVENT, (event) => {
			if (event.payload?.windowLabel !== PET_CHAT_WINDOW_LABEL || settled) return;
			if (latestConnectionIntentId === intent.intentId) {
				void chatWindow.emit?.(PET_CHAT_CONNECTION_INTENT_EVENT, intent).catch(() => {});
			}
		}));
		for (let attempt = 0; !settled && attempt < CONNECTION_INTENT_RESEND_COUNT; attempt += 1) {
			if (latestConnectionIntentId !== intent.intentId) {
				cleanup();
				resolveReceipt();
				break;
			}
			try {
				await chatWindow.emit(PET_CHAT_CONNECTION_INTENT_EVENT, intent);
			} catch {
				// A window may exist before its event transport is ready. Retry with
				// the same identity; receipt or timeout decides the final outcome.
			}
			if (!settled && attempt + 1 < CONNECTION_INTENT_RESEND_COUNT) {
				await new Promise<void>((resolve) => setTimeout(resolve, CONNECTION_INTENT_RESEND_DELAY_MS));
			}
		}
		await received;
	} catch (error) {
		cleanup();
		throw error;
	}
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
	return createWindowHandoffId();
}

async function beginCompanionStageHandoff(
	chatWindow: PetChatHandoffChatWindow | null,
	handoffId: string,
	options: Required<Pick<OpenPetChatWindowOptions, 'handoffController' | 'createHandoffId'>>,
	revealRetainedWindow?: () => Promise<void>,
): Promise<void> {
	await options.handoffController.beginHandoff({
		handoffId,
		chatWindow,
		...(revealRetainedWindow && { revealRetainedWindow }),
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
	latestOpenRequest = handoffId;
	const connectionIntent = options.connectionIntent
		? parsePetChatConnectionIntent(options.connectionIntent)
		: options.configurationId?.trim()
			? createPetChatConnectionIntent(options.configurationId.trim(), undefined, options.modelId)
			: undefined;
	if (connectionIntent) {
		latestConnectionIntentId = connectionIntent.intentId;
		latestConnectionIntent = connectionIntent;
	}
	let connectionDeliveryFailed = false;

  try {
    const inspectedWindow = await WebviewWindow.getByLabel(PET_CHAT_WINDOW_LABEL);
		const inFlightCreation = pendingChatWindowCreation;
		const existingWindow = inFlightCreation
			? await waitForPendingChatWindowCreation(inFlightCreation)
			: inspectedWindow;

    if (existingWindow) {
			const showAndFocus = async () => {
				await existingWindow.show();
				await existingWindow.setFocus();
			};
			const isRetainedWindow = !inFlightCreation && typeof existingWindow.isVisible === 'function'
				&& !await existingWindow.isVisible();
			if (!isRetainedWindow) await showAndFocus();
			// Deliver before stage handoff work: the chat domain must pause an old
			// composer as soon as the explicit connection entry is received.
			const connectionDelivery = deliverConnectionIntent(existingWindow as ConnectionIntentWindow, connectionIntent);
			void connectionDelivery.catch(() => {});
			if (latestOpenRequest === handoffId && !connectionIntent && !options.demoMode) {
				if (options.focusTarget?.sessionId) {
					await existingWindow.emit(PET_CHAT_LOCATE_MESSAGE_EVENT, { ...options.focusTarget, requestId: handoffId });
				} else {
					await existingWindow.emit?.(PET_CHAT_FOCUS_COMPOSER_EVENT, {
						requestId: handoffId, focus: false, selectModel: options.selectCompanionModel === true,
					});
				}
			}
			await beginCompanionStageHandoff(existingWindow, handoffId, handoffOptions, isRetainedWindow ? showAndFocus : undefined);
      await refreshSystemPresenceMenu();
			try {
				await connectionDelivery;
			} catch (error) {
				connectionDeliveryFailed = true;
				throw error;
			}
      return;
    }

    const initialSize = resolvePetChatWindowSize();
		const initialWindowIntent = connectionIntent && connectionIntent.intentId !== latestConnectionIntentId
			? latestConnectionIntent
			: connectionIntent;

    const chatWindow = new WebviewWindow(PET_CHAT_WINDOW_LABEL, {
	      url: buildPetChatUrl(handoffId, options.focusTarget, options.demoMode, initialWindowIntent, options.selectCompanionModel),
      title: 'z-pet Chat',
      width: initialSize.width,
      height: initialSize.height,
      minWidth: PET_CHAT_WINDOW_MIN_WIDTH,
      minHeight: PET_CHAT_WINDOW_MIN_HEIGHT,
      center: true,
      resizable: true,
      ...resolveNativeToolWindowChrome(),
      ...HTML5_DRAG_DROP_WEBVIEW_OPTIONS,
      transparent: false,
      focus: true,
      backgroundThrottling: 'disabled' as import('@tauri-apps/api/window').BackgroundThrottlingPolicy,
    });

		let resolveCreated!: (createdWindow: WebviewWindow) => void;
		let rejectCreated!: (error: unknown) => void;
		const whenCreated = new Promise<WebviewWindow>((resolve, reject) => {
			resolveCreated = resolve;
			rejectCreated = reject;
		});
		const creation = { whenCreated };
		pendingChatWindowCreation = creation;
		const creationTimeout = setTimeout(() => rejectCreated(new Error("The chat window could not finish creating")), CONNECTION_INTENT_READY_TIMEOUT_MS);
		const completeCreation = (): void => {
			clearTimeout(creationTimeout);
			if (pendingChatWindowCreation === creation) pendingChatWindowCreation = undefined;
		};
		void whenCreated.then(completeCreation, completeCreation);
    chatWindow.once('tauri://created', () => resolveCreated(chatWindow));
    chatWindow.once('tauri://error', (error) => {
			rejectCreated(error);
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
		if (connectionIntent && latestConnectionIntentId !== connectionIntent.intentId) {
			return;
		}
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
	window.open(
		buildPetChatUrl(undefined, options.focusTarget, options.demoMode, connectionIntent, options.selectCompanionModel),
		'_blank',
		'noopener,noreferrer',
	);
	if (connectionDeliveryFailed) {
		throw new Error("The chat window could not receive the connection request");
	}
  }
}

export async function closePetChatWindow(): Promise<void> {
	try {
		const existingWindow = await WebviewWindow.getByLabel(PET_CHAT_WINDOW_LABEL);
		if (!existingWindow) {
			return;
		}

		// The host handles CloseRequested for both the in-app menu and the titlebar.
		await existingWindow.close();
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
