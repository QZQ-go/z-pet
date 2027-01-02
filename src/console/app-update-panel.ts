import { ChevronRight, CircleArrowUp, createElement as createIcon } from "lucide";
import appIcon from "../../src-tauri/icons/128x128.png";
import { markAppUpdateNotice } from "../update/app-update-notice";
import type { AppUpdateService, AppUpdateSnapshot } from "../update/app-update-service";
import {
	describeAppUpdateSettings,
	readAppUpdateActionKind,
	syncAppUpdateSettingsMarkup,
	type AppUpdateActionKind,
} from "./app-update-settings";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

function entryLabel(snapshot: AppUpdateSnapshot): string {
	switch (snapshot.status) {
		case "available": return "有新版本";
		case "downloading": return describeAppUpdateSettings(snapshot).statusLabel;
		case "ready": return "待重启";
		case "installing": return "正在安装";
		case "error": return snapshot.available ? "更新失败" : "";
		default: return "";
	}
}

function createUpdateDialog(): HTMLDialogElement {
	const dialog = document.createElement("dialog");
	dialog.className = `${ui.secondaryWindowCompact} pet-ui-standard-actions pet-console-update-dialog`;
	dialog.dataset.appUpdateDialog = "";
	dialog.setAttribute("role", "dialog");
	dialog.setAttribute("aria-modal", "true");
	dialog.setAttribute("aria-labelledby", "pet-update-title");
	dialog.innerHTML = `
		<header class="${ui.secondaryWindowHeader}">
			<h2 class="${ui.secondaryWindowTitle}" id="pet-update-title">应用更新</h2>
			<button type="button" class="${ui.secondaryWindowClose}" data-app-update-close aria-label="关闭更新详情" autofocus>×</button>
		</header>
		<div class="pet-console-update-release">
			<img src="${appIcon}" width="36" height="36" alt="" draggable="false">
			<div>
				<strong data-app-update-version></strong>
				<span data-app-update-current></span>
			</div>
		</div>
		<div class="${ui.secondaryWindowBody}" data-app-update-notes tabindex="0" role="region" aria-label="版本说明"></div>
		<div class="pet-console-update-state" role="status"></div>
		<footer class="${ui.secondaryWindowFooter}">
			<button type="button" class="${ui.buttonGhost}" data-app-update-later>稍后</button>
			<button type="button" class="${ui.buttonPrimary}" data-app-update-primary></button>
		</footer>`;
	return dialog;
}

/** 详情窗与工作区并列。跨窗口请求和进度通知都不经过页面导航或重绘。 */
export function mountConsoleAppUpdates(root: HTMLElement, service: AppUpdateService) {
	const controller = new AbortController();
	const { signal } = controller;
	const entry = document.createElement("button");
	entry.type = "button";
	entry.id = "pet-console-update-entry";
	entry.dataset.appUpdateEntry = "";
	entry.className = "pet-console-nav__action pet-console-update-entry";
	entry.setAttribute("aria-haspopup", "dialog");
	const label = document.createElement("span");
	entry.append(
		createIcon(CircleArrowUp, { class: "pet-console-nav__icon", "aria-hidden": "true" }),
		label,
		createIcon(ChevronRight, { class: "pet-console-sidebar__chevron", "aria-hidden": "true" }),
	);
	const dialog = createUpdateDialog();
	const closeButton = dialog.querySelector<HTMLButtonElement>("[data-app-update-close]")!;
	const later = dialog.querySelector<HTMLButtonElement>("[data-app-update-later]")!;
	const primary = dialog.querySelector<HTMLButtonElement>("[data-app-update-primary]")!;
	const version = dialog.querySelector<HTMLElement>("[data-app-update-version]")!;
	const current = dialog.querySelector<HTMLElement>("[data-app-update-current]")!;
	const notes = dialog.querySelector<HTMLElement>("[data-app-update-notes]")!;
	const status = dialog.querySelector<HTMLElement>("[role=status]")!;
	let returnFocus: HTMLElement | null = null;
	let viewedVersion: string | undefined;
	let retryNoticeOnOpen = false;

	function syncEntry(): void {
		const sidebar = root.querySelector<HTMLElement>("#pet-console-sidebar");
		const toggle = root.querySelector<HTMLElement>("[data-console-sidebar-toggle]");
		if (!sidebar || !toggle) return;
		const text = entryLabel(service.getSnapshot());
		if (!text) {
			if (document.activeElement === entry) toggle.focus();
			entry.remove();
			toggle.removeAttribute("aria-describedby");
			return;
		}
		if (label.textContent !== text) label.textContent = text;
		if (entry.parentElement !== sidebar) {
			sidebar.append(entry);
			toggle.setAttribute("aria-describedby", entry.id);
		}
	}

	function syncDialog(): void {
		if (!dialog.open) return;
		const snapshot = service.getSnapshot();
		const model = describeAppUpdateSettings(snapshot);
		const target = snapshot.available;
		version.textContent = `z-pet ${target?.version ?? snapshot.currentVersion}`;
		current.textContent = target ? `当前版本 ${snapshot.currentVersion}` : "";
		const releaseNotes = target?.notes ?? "";
		if (notes.textContent !== releaseNotes) {
			notes.textContent = releaseNotes;
			notes.scrollTop = 0;
		}
		notes.hidden = !releaseNotes.trim();
		const complete = snapshot.status === "up-to-date" || snapshot.status === "unsupported";
		const pending = !complete && !model.actionKind;
		let message = model.statusLabel;
		if (snapshot.status === "available" && !snapshot.error) message = "";
		if (snapshot.status === "ready" && !snapshot.error) message = "已下载并验证";
		if (status.textContent !== message) status.textContent = message;
		// 下载后需再次明确选择重启，避免连续按 Enter 作用到下一步。
		if (
			(pending && primary === document.activeElement) ||
			(complete && later === document.activeElement) ||
			(notes.hidden && notes === document.activeElement)
		) {
			closeButton.focus();
		}
		later.hidden = complete;
		primary.disabled = pending;
		const busyLabel = snapshot.status === "downloading" ? "下载中…" : "请稍候…";
		primary.textContent = complete ? "完成" : model.actionLabel || busyLabel;
		primary.onclick = complete ? close : () => runAction(model.actionKind);
		if (target && viewedVersion !== target.version && dialog.isConnected && !document.hidden) {
			viewedVersion = target.version;
			retryNoticeOnOpen = false;
			void markAppUpdateNotice("viewed", target.version).catch(() => {
				if (viewedVersion === target.version) retryNoticeOnOpen = true;
			});
		}
	}

	function open(trigger: HTMLElement | null): void {
		if (!dialog.open) {
			returnFocus = trigger;
			if (retryNoticeOnOpen) viewedVersion = undefined;
			root.append(dialog);
			if (typeof dialog.showModal === "function") dialog.showModal();
			else dialog.open = true;
			notes.scrollTop = 0;
			closeButton.focus();
		}
		syncDialog();
	}

	function close(): void {
		if (typeof dialog.close === "function") dialog.close();
		else dialog.open = false;
		dialog.remove();
		const target = returnFocus ?? entry;
		if (target.isConnected && !target.closest("[inert]") && !target.matches(":disabled")) {
			target.focus({ preventScroll: true });
		} else {
			root.querySelector<HTMLElement>("[data-console-sidebar-toggle]")?.focus({ preventScroll: true });
		}
		returnFocus = null;
	}

	function runAction(action?: AppUpdateActionKind): void {
		switch (action) {
			case "check": void service.checkForUpdates({ force: true }); break;
			case "download": void service.downloadUpdate(); break;
			case "install": void service.installUpdate(); break;
		}
	}

	entry.onclick = () => open(entry);
	closeButton.onclick = later.onclick = close;
	dialog.oncancel = (event) => { event.preventDefault(); close(); };
	root.addEventListener("click", (event) => {
		if (!(event.target instanceof Element)) return;
		const button = event.target.closest<HTMLButtonElement>("button");
		if (button?.hasAttribute("data-app-update-auto-check")) {
			service.setAutoCheckEnabled(button.getAttribute("aria-checked") !== "true");
		} else if (button?.closest("[data-app-update-actions]")) {
			runAction(readAppUpdateActionKind(button));
		}
	}, { signal });
	// 先于各工作区注册，避免关闭顶层窗口时同时退出下层的编辑框或临时导航。
	window.addEventListener("keydown", (event) => {
		if (!dialog.open) return;
		event.stopImmediatePropagation();
		if (event.key === "Escape") {
			event.preventDefault();
			close();
		} else if (event.key === "Tab") {
			const last = primary.disabled ? later : primary;
			if (event.shiftKey && document.activeElement === closeButton) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				closeButton.focus();
			}
		}
	}, { capture: true, signal });
	document.addEventListener("visibilitychange", syncDialog, { signal });
	const unsubscribe = service.subscribe((snapshot) => {
		syncEntry();
		syncDialog();
		syncAppUpdateSettingsMarkup(root, snapshot);
	});
	service.start();
	return {
		syncEntry,
		async openFromNavigation() {
			await service.whenReady?.();
			if (signal.aborted) return;
			const active = document.activeElement;
			open(active instanceof HTMLElement && root.contains(active) ? active : null);
			const { status } = service.getSnapshot();
			if (status === "idle" || status === "up-to-date") runAction("check");
		},
		destroy() {
			controller.abort();
			unsubscribe();
			dialog.remove();
			entry.remove();
			service.dispose();
		},
	};
}
