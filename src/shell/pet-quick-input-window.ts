import { getCurrentWindow } from '@tauri-apps/api/window';
import { emitTo, listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { invokeTauriCommand } from './tauri-command-policy';
import { listenAuthenticatedChatEvent } from './pet-chat-event-relay';
import { isTauriRuntime } from './runtime-environment';

/**
 * ZP-2026-0076 Wave 2: lightweight quick companion input surface.
 *
 * The window itself is created by the Rust host shell (global shortcut or
 * main-window request), so this helper owns its shared label / view contract
 * and the in-window hide / focus helpers. It must stay in sync with
 * `ToolWindowKind::QuickInput` in `src-tauri/src/platform/windowing.rs` and
 * never runs the chat companion handoff.
 */
export const PET_QUICK_INPUT_WINDOW_LABEL = 'pet-quick-input';
export const PET_QUICK_INPUT_VIEW = 'quick-input';

export function buildPetQuickInputUrl(): string {
	const url = new URL(window.location.href);
	url.searchParams.set('view', PET_QUICK_INPUT_VIEW);
	return url.toString();
}

export interface FirstMeetingRequest {
	requestId: string;
	suiteId: string;
	/** Stable IPC key for the reply unlocked after seeing the full head-pat line. */
	ribbon: boolean;
}

export interface FirstMeetingResult {
	requestId: string;
	suiteId: string;
	choice: 'hello' | 'together' | 'ribbon' | null;
}

export interface QuickInputIntent {
	revision: number;
	request: FirstMeetingRequest | null;
	closed: boolean;
}

export interface QuickInputHost {
	read(): Promise<QuickInputIntent>;
	listen(invalidate: () => void): Promise<() => void>;
	close(revision: number, choice: FirstMeetingResult['choice']): Promise<boolean>;
}

export const quickInputHost: QuickInputHost = {
	read: () => invokeTauriCommand('read_quick_input_intent'),
	listen: invalidate => listen('z-pet://quick-input/intent-changed', invalidate, { target: PET_QUICK_INPUT_WINDOW_LABEL }),
	close: (revision, choice) => invokeTauriCommand('close_quick_input_intent', { revision, choice }),
};

const opening = new Map<string, Promise<void>>();

export async function openPetQuickInputSurface(request?: FirstMeetingRequest): Promise<void> {
	if (!request) return invokeTauriCommand('open_pet_quick_input_surface');
	const pending = invokeTauriCommand<void>('open_pet_quick_input_surface', { request });
	opening.set(request.requestId, pending);
	try {
		await pending;
	} finally {
		opening.delete(request.requestId);
	}
}

export async function cancelFirstMeetingInput(request: FirstMeetingRequest): Promise<void> {
	// A quick skip can beat the asynchronous WebView2 creation command.
	await opening.get(request.requestId)?.catch(() => {});
	return invokeTauriCommand('cancel_first_meeting_input', { request });
}

export async function listenFirstMeetingInput(listener: (result: FirstMeetingResult) => void): Promise<() => void> {
	if (!isTauriRuntime()) return () => {};
	return listenAuthenticatedChatEvent('z-pet://quick-input/first-meeting-result', ({ payload }) => {
		listener(payload as FirstMeetingResult);
	});
}

/** Hiding keeps the WebView alive so a submitted turn keeps running. */
export async function hidePetQuickInputWindow(): Promise<boolean> {
	try {
		await getCurrentWindow().hide();
		// A retained window receives no native destruction event on hide.
		await emitTo('main', 'z-pet://interaction/interrupt').catch(() => {});
		return true;
	} catch (error) {
		recordRendererDiagnostic({
			surface: 'quick-input',
			category: 'quick-input-window-hide',
			severity: 'warn',
			message: 'quick input window hide failed',
			error,
			payload: { label: PET_QUICK_INPUT_WINDOW_LABEL },
		});
		return false;
	}
}

export async function focusPetQuickInputWindow(): Promise<void> {
	try {
		const existing = await WebviewWindow.getByLabel(PET_QUICK_INPUT_WINDOW_LABEL);
		if (existing) {
			await existing.show();
			await existing.setFocus();
		} else {
			await getCurrentWindow().setFocus();
		}
	} catch (error) {
		recordRendererDiagnostic({
			surface: 'quick-input',
			category: 'quick-input-window-focus',
			severity: 'warn',
			message: 'quick input window focus failed',
			error,
			payload: { label: PET_QUICK_INPUT_WINDOW_LABEL },
		});
	}
}
