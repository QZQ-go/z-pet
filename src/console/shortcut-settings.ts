import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createDefaultGlobalShortcuts } from "../state/pet-preferences";
import type { PetGlobalShortcuts, PetPreferences } from "../state/pet-preferences-types";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

type ShortcutAction = keyof PetGlobalShortcuts;
type ShortcutSnapshot = Record<ShortcutAction, { shortcut: string | null; registered: boolean; error: string | null }>;

const actions = {
	quickInput: "呼出快捷输入",
	togglePet: "显示 / 隐藏桌宠",
} satisfies Record<ShortcutAction, string>;
const actionIds = Object.keys(actions) as ShortcutAction[];

function shortcutKeycaps(shortcut: string): { keys: string[]; label: string } {
	const mac = /mac/i.test(`${globalThis.navigator?.platform ?? ""} ${globalThis.navigator?.userAgent ?? ""}`);
	const modifiers: Record<string, [string, string]> = {
		commandorcontrol: mac ? ["⌘", "Command"] : ["Ctrl", "Ctrl"],
		super: mac ? ["⌘", "Command"] : ["Win", "Windows"],
		command: ["⌘", "Command"],
		control: ["Ctrl", "Ctrl"],
		ctrl: ["Ctrl", "Ctrl"],
		alt: mac ? ["⌥", "Option"] : ["Alt", "Alt"],
		shift: mac ? ["⇧", "Shift"] : ["Shift", "Shift"],
	};
	const parts = shortcut.split("+").map((part) => {
		const key = part.replace(/^(Key|Digit)(?=[A-Z0-9]$)/, "");
		return modifiers[part.toLowerCase()] ?? [key, key];
	});
	return { keys: parts.map(([key]) => key), label: parts.map(([, label]) => label).join(" + ") };
}

function renderKeycaps(shortcut: string): string {
	return shortcutKeycaps(shortcut).keys.map((key) => `<kbd aria-hidden="true">${escapeHtml(key)}</kbd>`).join("");
}

export function renderShortcutSettingsRows(shortcuts: PetGlobalShortcuts): string {
	return actionIds.map((id) => {
		const label = actions[id];
		return `<div class="pet-ui-settings-row pet-console-general-row" data-shortcut-row="${id}">
			<div class="pet-ui-settings-row__copy"><strong>${label}</strong><span data-shortcut-status role="status"></span></div>
			<div class="pet-ui-settings-row__actions pet-console-general-row__actions pet-console-shortcut-actions">
				<div class="pet-console-shortcut-key" role="group" aria-label="${escapeHtml(shortcutKeycaps(shortcuts[id]).label)}" data-shortcut-keys>${renderKeycaps(shortcuts[id])}</div>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-shortcut-record aria-label="录入${label}快捷键">录入</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-shortcut-reset aria-label="恢复${label}默认快捷键">恢复默认</button>
			</div>
		</div>`;
	}).join("");
}

function captureShortcut(event: KeyboardEvent): string | undefined {
	const modifiers = [
		event.ctrlKey && "Ctrl",
		event.altKey && "Alt",
		event.shiftKey && "Shift",
		event.metaKey && "Super",
	].filter(Boolean);
	const key = event.code || (event.key === " " ? "Space" : event.key);
	if (!(modifiers.length && /^[A-Za-z0-9]+$/.test(key))) return undefined;
	return [...modifiers, key].join("+");
}

function describeError(error: string | null): string {
	if (error?.includes("conflict-with-each-other")) return "这个组合已用于另一项快捷键。";
	if (error?.includes("system-conflict")) return "这个组合已被系统或其他应用占用。";
	if (error?.includes("preferences-save-failed")) return "保存失败，原有组合保留。";
	if (error?.includes("invalid-shortcut") || error?.includes("requires-modifier")) return "无法注册这个组合，请重新录入。";
	return "无法更改快捷键，请重试。";
}

export function mountConsoleShortcutSettings({
	root,
	signal,
	native,
	getPreferences,
	duringLocalPreferenceWrite,
	refreshPreferences,
	savePreviewShortcuts,
}: {
	root: HTMLElement;
	signal: AbortSignal;
	native: boolean;
	getPreferences: () => PetPreferences;
	duringLocalPreferenceWrite: <T>(update: () => Promise<T>) => Promise<T>;
	refreshPreferences: () => Promise<PetPreferences>;
	savePreviewShortcuts: (shortcuts: PetGlobalShortcuts) => Promise<PetPreferencesSubmitOutcome>;
}): void {
	const rows = actionIds.map((id) => {
		const row = root.querySelector<HTMLElement>(`[data-shortcut-row="${id}"]`)!;
		return {
			id,
			record: row.querySelector<HTMLButtonElement>("[data-shortcut-record]")!,
			reset: row.querySelector<HTMLButtonElement>("[data-shortcut-reset]")!,
			keys: row.querySelector<HTMLElement>("[data-shortcut-keys]")!,
			status: row.querySelector<HTMLElement>("[data-shortcut-status]")!,
			registrationMessage: "",
		};
	});
	type ShortcutRow = (typeof rows)[number];
	let recording: ShortcutRow | undefined;
	let pending = false;
	let captureRequest = Promise.resolve();

	function setNativeCapture(enabled: boolean): void {
		if (!native) return;
		captureRequest = captureRequest.then(async () => {
			if (enabled && (signal.aborted || !recording)) return;
			await invoke("set_global_shortcut_capture", { enabled });
		}).catch(() => {
			// The focused recorder can still process ordinary WebView key events.
		});
	}

	function showSnapshot(snapshot: ShortcutSnapshot): void {
		for (const row of rows) {
			const entry = snapshot[row.id];
			const shortcut = entry.shortcut ?? getPreferences().globalShortcuts[row.id];
			row.keys.innerHTML = renderKeycaps(shortcut);
			row.keys.setAttribute("aria-label", shortcutKeycaps(shortcut).label);
			row.registrationMessage = entry.registered
				? ""
				: entry.error ? `快捷键未注册。${describeError(entry.error)}` : "快捷键未注册。请重新录入。";
			row.status.textContent = row.registrationMessage;
		}
	}

	function setPending(value: boolean): void {
		pending = value;
		for (const row of rows) {
			row.record.disabled = value;
			row.reset.disabled = value;
		}
	}

	function stopRecording(): void {
		if (!recording) return;
		recording.record.textContent = "录入";
		recording.record.removeAttribute("aria-pressed");
		recording.status.textContent = recording.registrationMessage;
		recording = undefined;
		setNativeCapture(false);
	}

	async function changeShortcut(row: ShortcutRow, shortcut: string): Promise<void> {
		if (pending) return;
		const focus = root.ownerDocument.activeElement;
		stopRecording();
		setPending(true);
		try {
			if (native) {
				const result = await duringLocalPreferenceWrite(async () => {
					const outcome = await invoke<{ success: boolean; current: ShortcutSnapshot; error: string | null }>(
						"rebind_global_shortcuts", { action: row.id, shortcut },
					);
					if (outcome.success) await refreshPreferences();
					return outcome;
				});
				if (signal.aborted) return;
				showSnapshot(result.current);
				if (!result.success) row.status.textContent = describeError(result.error);
			} else {
				const next = { ...getPreferences().globalShortcuts, [row.id]: shortcut };
				if (shortcutKeycaps(next.quickInput).label === shortcutKeycaps(next.togglePet).label) {
					row.status.textContent = describeError("shortcuts-conflict-with-each-other");
					return;
				}
				const result = await savePreviewShortcuts(next);
				if (signal.aborted) return;
				if (result.status === "committed" || result.status === "unchanged") {
					row.keys.innerHTML = renderKeycaps(shortcut);
					row.keys.setAttribute("aria-label", shortcutKeycaps(shortcut).label);
					row.status.textContent = "";
				} else {
					row.status.textContent = describeError("shortcut-preferences-save-failed");
				}
			}
		} catch {
			if (!signal.aborted) row.status.textContent = describeError(null);
		} finally {
			if (!signal.aborted) {
				setPending(false);
				if (focus instanceof HTMLButtonElement && (focus === row.record || focus === row.reset)) focus.focus();
			}
		}
	}

	const defaults = createDefaultGlobalShortcuts();
	for (const row of rows) {
		row.record.addEventListener("click", () => {
			const wasRecording = recording === row;
			stopRecording();
			if (wasRecording) return;
			recording = row;
			row.record.focus();
			row.record.textContent = "取消";
			row.record.setAttribute("aria-pressed", "true");
			row.status.textContent = "按下组合键，Esc 取消。";
			setNativeCapture(true);
		}, { signal });
		row.record.addEventListener("blur", () => {
			if (recording !== row) return;
			stopRecording();
		}, { signal });
		row.record.addEventListener("keydown", (event) => {
			if (recording !== row || event.key === "Tab" || event.isComposing || event.getModifierState("AltGraph")) return;
			if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) return;
			event.preventDefault();
			if (event.key === "Escape") {
				stopRecording();
				return;
			}
			if (event.repeat) return;
			const shortcut = captureShortcut(event);
			if (!shortcut) {
				row.status.textContent = "请同时按下修饰键和其他键。";
				return;
			}
			void changeShortcut(row, shortcut);
		}, { signal });
		row.reset.addEventListener("click", () => void changeShortcut(row, defaults[row.id]), { signal });
	}

	if (native) {
		setPending(true);
		void Promise.all([
			invoke<ShortcutSnapshot>("read_global_shortcuts"),
			listen<{ shortcut: string }>("global-shortcut-captured", ({ payload }) => {
				if (!signal.aborted && recording && root.ownerDocument.activeElement === recording.record) {
					void changeShortcut(recording, payload.shortcut);
				}
			}, { target: "pet-console" }).then((unlisten) => {
				if (signal.aborted) unlisten();
				else signal.addEventListener("abort", unlisten, { once: true });
			}),
		]).then(([snapshot]) => {
			if (!signal.aborted) showSnapshot(snapshot);
		}).catch(() => {
			if (!signal.aborted) rows.forEach((row) => { row.status.textContent = "无法读取快捷键状态。"; });
		}).finally(() => {
			if (!signal.aborted) setPending(false);
		});
	}
	root.ownerDocument.defaultView?.addEventListener("blur", stopRecording, { signal });
	signal.addEventListener("abort", stopRecording, { once: true });
}
