import { getCurrentWindow } from '@tauri-apps/api/window';
import { emitTo } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { invokeTauriCommand } from './tauri-command-policy';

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

export function openPetQuickInputSurface(): Promise<void> {
	return invokeTauriCommand('open_pet_quick_input_surface');
}

/** Hiding keeps the WebView alive so a submitted turn keeps running. */
export async function hidePetQuickInputWindow(): Promise<void> {
	try {
		await getCurrentWindow().hide();
		// A retained window receives no native destruction event on hide.
		await emitTo('main', 'z-pet://interaction/interrupt').catch(() => {});
	} catch (error) {
		recordRendererDiagnostic({
			surface: 'quick-input',
			category: 'quick-input-window-hide',
			severity: 'warn',
			message: 'quick input window hide failed',
			error,
			payload: { label: PET_QUICK_INPUT_WINDOW_LABEL },
		});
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
