// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import type { BackupPreview, BackupService } from "../backup/backup-service";
import { mountBackupPanelInteractions, renderBackupSettingsGroup } from "./backup-panel";

const preview = { suiteCount: 3, connectionCount: 2, hasCredentials: false } as BackupPreview;
const cleanups: (() => void)[] = [];

function setup(overrides: Partial<BackupService> = {}) {
	const root = document.createElement("div");
	root.innerHTML = `<main>${renderBackupSettingsGroup()}</main>`;
	document.body.append(root);
	const service: BackupService = {
		credentialsSupported: true,
		getSummary: vi.fn(async () => ({ suiteCount: 3, connectionCount: 2 })),
		exportBackup: vi.fn(async () => "saved" as const),
		openBackup: vi.fn(async () => preview),
		importBackup: vi.fn(async () => {}),
		...overrides,
	};
	const show = vi.fn(() => "toast");
	const onImported = vi.fn();
	const cleanup = mountBackupPanelInteractions({ root, service, toastController: { show }, onImported });
	cleanups.push(() => { cleanup(); root.remove(); });
	const get = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
	const click = (selector: string) => get<HTMLButtonElement>(selector).click();
	const input = (selector: string, value: string) => { get<HTMLInputElement>(selector).value = value; };
	return { root, service, show, onImported, get, click, input, cleanup };
}

afterEach(() => { cleanups.splice(0).forEach((cleanup) => cleanup()); });

describe("backup settings", () => {
	it("exports without credentials by default and restores focus after success", async () => {
		const { root, service, show, get, click } = setup();
		const trigger = get<HTMLButtonElement>("[data-backup-export]");
		click("[data-backup-export]");
		await vi.waitFor(() => expect(get<HTMLInputElement>("[data-backup-credentials]").checked).toBe(false));
		// 窗口消费共享紧凑二级窗口与紧凑控件密度；焦点 / Escape 行为不受迁移影响。
		const dialog = get<HTMLElement>("[role=dialog]");
		expect(dialog.classList.contains("pet-ui-secondary-window--compact")).toBe(true);
		expect(dialog.classList.contains("pet-ui-compact-controls")).toBe(true);
		// ZP-2026-0097.3：按钮 32px / 0 12px / 13px 密度由共享 standard-actions 上下文承接。
		expect(dialog.classList.contains("pet-ui-standard-actions")).toBe(true);
		expect(get<HTMLElement>("main").hasAttribute("inert")).toBe(true);
		expect(get<HTMLElement>("[data-backup-body]").textContent).toContain("3 个");
		click("[data-backup-submit]");
		await vi.waitFor(() => expect(show).toHaveBeenCalledWith(expect.objectContaining({ title: "备份已导出" })));
		expect(service.exportBackup).toHaveBeenCalledWith({ includeCredentials: false });
		expect(root.querySelector("[data-backup-modal]")).toBeNull();
		expect(get<HTMLElement>("main").hasAttribute("inert")).toBe(false);
		expect(document.activeElement).toBe(trigger);
	});

	it("requires matching passwords of at least four characters when including credentials", async () => {
		const { root, service, get, click, input } = setup();
		click("[data-backup-export]");
		await vi.waitFor(() => expect(root.querySelector("[data-backup-credentials]")).not.toBeNull());
		click("[data-backup-credentials]");
		expect(get<HTMLElement>("[data-backup-passwords]").hidden).toBe(false);
		input("[data-backup-password]", "123");
		input("[data-backup-confirmation]", "123");
		click("[data-backup-submit]");
		expect(service.exportBackup).not.toHaveBeenCalled();
		expect(get<HTMLElement>("[data-backup-error]").textContent).toContain("4 个字符");
		input("[data-backup-password]", "1234");
		click("[data-backup-submit]");
		expect(get<HTMLElement>("[data-backup-error]").textContent).toContain("不一致");
		input("[data-backup-confirmation]", "1234");
		expect(root.innerHTML).not.toContain("1234");
		click("[data-backup-submit]");
		await vi.waitFor(() => expect(service.exportBackup).toHaveBeenCalledWith({ includeCredentials: true, password: "1234" }));
	});

	it("rejects an overlong UTF-8 password and clears password inputs when credentials are deselected", async () => {
		const { root, service, get, click, input } = setup();
		click("[data-backup-export]");
		await vi.waitFor(() => expect(root.querySelector("[data-backup-credentials]")).not.toBeNull());
		click("[data-backup-credentials]");
		input("[data-backup-password]", "中".repeat(400));
		input("[data-backup-confirmation]", "中".repeat(400));
		click("[data-backup-submit]");
		expect(service.exportBackup).not.toHaveBeenCalled();
		expect(get<HTMLElement>("[data-backup-error]").textContent).toContain("1024");
		click("[data-backup-credentials]");
		expect(get<HTMLInputElement>("[data-backup-password]").value).toBe("");
		expect(get<HTMLInputElement>("[data-backup-confirmation]").value).toBe("");
	});

	it("keeps a failed import open for password correction and prevents duplicate imports", async () => {
		let finishImport: (() => void) | undefined;
		const importBackup = vi.fn().mockRejectedValueOnce(new Error("密码错误，请重试。"))
			.mockImplementationOnce(() => new Promise<void>((resolve) => { finishImport = resolve; }));
		const encrypted = { ...preview, hasCredentials: true };
		const { root, get, click, input, onImported, show } = setup({ openBackup: vi.fn(async () => encrypted), importBackup });
		click("[data-backup-import]");
		await vi.waitFor(() => expect(root.querySelector("[data-backup-password]")).not.toBeNull());
		expect(importBackup).not.toHaveBeenCalled();
		expect(document.activeElement).toBe(get("[data-backup-password]"));
		input("[data-backup-password]", "wrong-password");
		click("[data-backup-submit]");
		await vi.waitFor(() => expect(get<HTMLElement>("[data-backup-error]").textContent).toContain("密码错误"));
		expect(onImported).not.toHaveBeenCalled();
		input("[data-backup-password]", "correct-password");
		click("[data-backup-submit]");
		click("[data-backup-submit]");
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(root.querySelector("[data-backup-modal]")).not.toBeNull();
		expect(get<HTMLButtonElement>("[data-backup-submit]").disabled).toBe(true);
		expect(importBackup).toHaveBeenCalledTimes(2);
		finishImport?.();
		await vi.waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
		expect(show).toHaveBeenCalledWith(expect.objectContaining({ title: "备份已导入" }));
	});

	it("traps Tab, closes on Escape and restores focus without importing", async () => {
		const { root, service, get, click } = setup();
		const trigger = get<HTMLButtonElement>("[data-backup-import]");
		click("[data-backup-import]");
		await vi.waitFor(() => expect(get<HTMLButtonElement>("[data-backup-submit]").textContent).toBe("确认导入"));
		const submit = get<HTMLButtonElement>("[data-backup-submit]");
		submit.focus();
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", cancelable: true }));
		expect(document.activeElement).toBe(get("button[data-backup-close]"));
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, cancelable: true }));
		expect(document.activeElement).toBe(submit);
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(root.querySelector("[data-backup-modal]")).toBeNull();
		expect(document.activeElement).toBe(trigger);
		expect(service.importBackup).not.toHaveBeenCalled();
	});

	it("renders the backup settings group on the shared settings composition", () => {
		// ZP-2026-0097.2/.3：备份分组与高级页共用 pet-ui-settings-* 组合；业务 class 保留语义钩子。
		const markup = renderBackupSettingsGroup();
		expect(markup).toContain('class="pet-ui-settings-group pet-console-advanced-group"');
		expect(markup).toContain('class="pet-ui-settings-group__header pet-console-advanced-group__header"');
		expect(markup).toContain('class="pet-ui-settings-block pet-console-advanced-block"');
		expect(markup).toContain('class="pet-ui-settings-row pet-console-advanced-row"');
		expect(markup).toContain('class="pet-ui-settings-row__copy pet-console-advanced-row__copy"');
		expect(markup).toContain('class="pet-ui-settings-row__actions pet-console-advanced-row__actions"');
	});

	it("disables credential export in browser preview", async () => {
		const { root, get, click } = setup({ credentialsSupported: false });
		click("[data-backup-export]");
		await vi.waitFor(() => expect(root.querySelector("[data-backup-credentials]")).not.toBeNull());
		expect(get<HTMLInputElement>("[data-backup-credentials]").disabled).toBe(true);
	});

	it("treats file picker cancellation quietly and allows retry after read failure", async () => {
		const openBackup = vi.fn().mockRejectedValueOnce(new Error("备份文件无法读取。")).mockResolvedValueOnce(null);
		const { root, get, click, show } = setup({ openBackup });
		click("[data-backup-import]");
		await vi.waitFor(() => expect(get<HTMLElement>("[data-backup-error]").textContent).toContain("无法读取"));
		expect(get<HTMLButtonElement>("[data-backup-submit]").textContent).toBe("重试");
		click("[data-backup-submit]");
		await vi.waitFor(() => expect(root.querySelector("[data-backup-modal]")).toBeNull());
		expect(show).not.toHaveBeenCalled();
	});
});
