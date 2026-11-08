import type { BackupPreview, BackupService } from "../backup/backup-service";
import type { PetConsoleToastController } from "./pet-console-toast";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

export function renderBackupSettingsGroup(): string {
	return `
		<section class="pet-ui-settings-group pet-console-advanced-group" data-backup-workspace>
			<div class="pet-ui-settings-group__header pet-console-advanced-group__header"><h2>备份</h2></div>
			<div class="pet-ui-settings-block pet-console-advanced-block">
				<div class="pet-ui-settings-row pet-console-advanced-row">
					<div class="pet-ui-settings-row__copy pet-console-advanced-row__copy"><strong>导出备份</strong><span>打包桌宠套组、私人记忆、AI 连接与应用偏好</span></div>
					<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions"><button class="${ui.buttonGhostCompact}" type="button" data-backup-export>导出备份</button></div>
				</div>
				<div class="pet-ui-settings-row pet-console-advanced-row">
					<div class="pet-ui-settings-row__copy pet-console-advanced-row__copy"><strong>导入备份</strong><span>从备份包恢复，保留已有套组与连接</span></div>
					<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions"><button class="${ui.buttonGhostCompact}" type="button" data-backup-import>导入备份</button></div>
				</div>
			</div>
		</section>
	`.trim();
}

function passwordField(label: string, name: string, autocomplete: string): string {
	return `<label class="pet-backup-field"><span>${label}</span><input class="${ui.textInput}" type="password" name="${name}" data-backup-${name} autocomplete="${autocomplete}" spellcheck="false" maxlength="1024"></label>`;
}

export function mountBackupPanelInteractions({
	root,
	service,
	toastController,
	onImported,
}: {
	root: HTMLElement;
	service: BackupService;
	toastController: Pick<PetConsoleToastController, "show">;
	onImported: () => void;
}): () => void {
	const controller = new AbortController();
	let modal: HTMLElement | null = null;
	let busy = false;
	let disposed = false;
	let returnFocus: HTMLElement | null = null;
	let restoreBackground: (() => void) | null = null;
	let preview: BackupPreview | null = null;
	let mode: "export" | "import" = "export";
	let ready = false;

	const close = (restoreFocus = true): void => {
		modal?.remove();
		modal = null;
		preview = null;
		restoreBackground?.();
		restoreBackground = null;
		if (restoreFocus && returnFocus?.isConnected) returnFocus.focus();
		returnFocus = null;
	};
	const query = <T extends HTMLElement>(selector: string): T | null =>
		modal?.querySelector<T>(selector) ?? null;
	const setError = (message: string): void => {
		const error = query<HTMLElement>("[data-backup-error]");
		if (error) {
			error.textContent = message;
			error.hidden = !message;
		}
	};
	const setBusy = (next: boolean, label?: string): void => {
		busy = next;
		query<HTMLElement>("[role=dialog]")?.setAttribute("aria-busy", String(next));
		modal?.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input").forEach((control) => {
			control.disabled = next || (control.hasAttribute("data-backup-credentials") && !service.credentialsSupported);
		});
		const submit = query<HTMLButtonElement>("[data-backup-submit]");
		if (submit) submit.textContent = label ?? (ready ? (mode === "export" ? "导出备份" : "确认导入") : "重试");
	};
	const showSummary = (summary: { suiteCount: number; connectionCount: number }, hasCredentials: boolean): void => {
		const body = query<HTMLElement>("[data-backup-body]");
		if (!body) return;
		body.innerHTML = `
			<dl class="pet-backup-summary">
				<div><dt>桌宠套组（含人格）</dt><dd>${summary.suiteCount} 个</dd></div>
				<div><dt>AI 连接</dt><dd>${summary.connectionCount} 条</dd></div>
				<div><dt>应用偏好</dt><dd>包含</dd></div>
				${mode === "import" ? `<div><dt>AI 凭据</dt><dd>${hasCredentials ? "已加密" : "不包含"}</dd></div>` : ""}
			</dl>
			<p class="pet-backup-note">未修改且没有私人记忆的内置桌宠无需备份。私人记忆随备份保存，正文不加密。</p>
			${mode === "export" ? `
				<label class="pet-backup-credentials"><input type="checkbox" data-backup-credentials ${service.credentialsSupported ? "" : "disabled"}><span>包含 AI 凭据</span></label>
				${service.credentialsSupported ? "" : '<p class="pet-backup-note">含凭据的备份请在桌面应用中操作。</p>'}
				<div class="pet-backup-passwords" data-backup-passwords hidden>
					<p class="pet-backup-note">仅加密 AI 凭据，套组、私人记忆与配置不加密。接收者可使用你的订阅，请只分享给可信对象。</p>
					${passwordField("备份密码", "password", "new-password")}
					${passwordField("确认密码", "confirmation", "new-password")}
					<p class="pet-backup-note">至少 4 个字符，导入时需要此密码。</p>
				</div>
			` : `
				<p class="pet-backup-note">新增套组与连接，原有内容会保留。仅空白安装恢复默认选择与应用偏好。</p>
				${hasCredentials ? `${passwordField("备份密码", "password", "current-password")}<p class="pet-backup-note">仅导入可信来源的备份。导入后不会自动调用 AI 服务。</p>` : '<p class="pet-backup-note">此备份不含 AI 凭据，导入后可在 AI 设置中补充。</p>'}
			`}
		`;
	};
	const prepare = async (): Promise<void> => {
		setError("");
		setBusy(true, mode === "export" ? "正在读取…" : "正在打开…");
		try {
			if (mode === "export") {
				const summary = await service.getSummary();
				if (disposed || !modal) return;
				showSummary(summary, false);
			} else {
				const opened = await service.openBackup();
				if (disposed || !modal) return;
				if (!opened) {
					close();
					return;
				}
				preview = opened;
				if (preview.hasCredentials && !service.credentialsSupported) {
					throw new Error("含凭据的备份请在桌面应用中导入。");
				}
				showSummary(preview, preview.hasCredentials);
			}
			ready = true;
		} catch (error) {
			if (!disposed && modal) {
				const body = query<HTMLElement>("[data-backup-body]");
				if (body) body.textContent = "请检查备份文件或稍后重试。";
				setError(error instanceof Error ? error.message : "无法读取备份，请重试。");
			}
		} finally {
			setBusy(false);
			const password = query<HTMLInputElement>("[data-backup-password]");
			(password && !password.closest("[hidden]") ? password : query<HTMLButtonElement>("[data-backup-submit]"))?.focus();
		}
	};
	const submit = async (): Promise<void> => {
		if (busy || !modal) return;
		if (!ready) { await prepare(); return; }
		setError("");
		const includeCredentials = mode === "export"
			? query<HTMLInputElement>("[data-backup-credentials]")?.checked === true
			: preview?.hasCredentials === true;
		const password = includeCredentials ? query<HTMLInputElement>("[data-backup-password]")?.value ?? "" : undefined;
		if (includeCredentials) {
			if (!password || (mode === "export" && [...password].length < 4) || new TextEncoder().encode(password).length > 1024) {
				setError(mode === "export" ? "密码至少需要 4 个字符，且不能超过 1024 字节。" : "请输入备份密码（不超过 1024 字节）。");
				query<HTMLInputElement>("[data-backup-password]")?.focus();
				return;
			}
			if (mode === "export" && password !== query<HTMLInputElement>("[data-backup-confirmation]")?.value) {
				setError("两次输入的密码不一致。");
				query<HTMLInputElement>("[data-backup-confirmation]")?.focus();
				return;
			}
		}
		setBusy(true, mode === "export" ? "正在导出…" : "正在导入…");
		try {
			if (mode === "export") {
				const result = await service.exportBackup({ includeCredentials, ...(password === undefined ? {} : { password }) });
				if (disposed) return;
				if (result === "cancelled") return;
				close();
				toastController.show({ title: "备份已导出", tone: "success" });
			} else if (preview) {
				await service.importBackup(preview, password);
				close();
				onImported();
				toastController.show({ title: "备份已导入", message: "新增套组与连接，原有内容已保留。", tone: "success" });
			}
		} catch (error) {
			if (!disposed) setError(error instanceof Error ? error.message : "操作失败，请重试。");
		} finally {
			setBusy(false);
		}
	};
	const open = (nextMode: "export" | "import", trigger: HTMLElement): void => {
		if (modal) return;
		mode = nextMode;
		ready = false;
		returnFocus = trigger;
		modal = document.createElement("div");
		modal.className = `${ui.secondaryWindowModal} pet-backup-modal`;
		modal.dataset.backupModal = nextMode;
		modal.innerHTML = `
			<div class="${ui.secondaryWindowScrim}" data-backup-close></div>
			<form class="${ui.secondaryWindowCompact} ${ui.compactControls} pet-ui-standard-actions pet-backup-dialog" role="dialog" aria-modal="true" aria-labelledby="pet-backup-title" tabindex="-1" novalidate>
				<header class="${ui.secondaryWindowHeader}">
					<h2 id="pet-backup-title" class="${ui.secondaryWindowTitle}">${nextMode === "export" ? "导出备份" : "导入备份"}</h2>
					<button class="${ui.secondaryWindowClose}" type="button" data-backup-close aria-label="关闭备份窗口">×</button>
				</header>
				<div class="${ui.secondaryWindowBody}">
					<div class="pet-backup-body" data-backup-body><p class="pet-backup-note" role="status">正在读取…</p></div>
				</div>
				<p class="pet-backup-error" data-backup-error role="alert" hidden></p>
				<footer class="${ui.secondaryWindowFooter}">
					<button class="${ui.buttonGhost}" type="button" data-backup-close>取消</button>
					<button class="${ui.buttonPrimary}" type="submit" data-backup-submit>正在读取…</button>
				</footer>
			</form>`;
		const background = [...root.children].filter((child): child is HTMLElement => child instanceof HTMLElement);
		const previousInert = background.map((child) => child.hasAttribute("inert"));
		background.forEach((child) => child.setAttribute("inert", ""));
		restoreBackground = () => background.forEach((child, index) => { if (!previousInert[index]) child.removeAttribute("inert"); });
		root.append(modal);
		query<HTMLElement>("[role=dialog]")?.focus();
		modal.addEventListener("click", (event) => {
			if (!busy && event.target instanceof Element && event.target.closest("[data-backup-close]")) close();
		});
		modal.addEventListener("submit", (event) => { event.preventDefault(); void submit(); });
		modal.addEventListener("change", (event) => {
			if (!(event.target instanceof HTMLInputElement) || !event.target.matches("[data-backup-credentials]")) return;
			const passwords = query<HTMLElement>("[data-backup-passwords]");
			if (passwords) passwords.hidden = !event.target.checked;
			setError("");
			if (event.target.checked) query<HTMLInputElement>("[data-backup-password]")?.focus();
			else modal?.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach((input) => { input.value = ""; });
		});
		void prepare();
	};
	root.querySelector<HTMLElement>("[data-backup-export]")?.addEventListener("click", (event) => open("export", event.currentTarget as HTMLElement), { signal: controller.signal });
	root.querySelector<HTMLElement>("[data-backup-import]")?.addEventListener("click", (event) => open("import", event.currentTarget as HTMLElement), { signal: controller.signal });
	window.addEventListener("keydown", (event) => {
		if (!modal) return;
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopImmediatePropagation();
			if (!busy) close();
			return;
		}
		if (event.key !== "Tab") return;
		const controls = [...modal.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')].filter((control) => !control.closest("[hidden]"));
		const first = controls[0];
		const last = controls[controls.length - 1];
		if (!first) { event.preventDefault(); query<HTMLElement>("[role=dialog]")?.focus(); }
		else if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement as HTMLElement))) { event.preventDefault(); last.focus(); }
		else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement as HTMLElement))) { event.preventDefault(); first.focus(); }
	}, { capture: true, signal: controller.signal });
	return () => { disposed = true; controller.abort(); close(false); };
}
