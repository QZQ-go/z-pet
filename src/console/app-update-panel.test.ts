// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { flushMicrotasks } from "../pet-app/test-helpers";
import { PET_CONSOLE_NAVIGATE_EVENT, type PetConsoleNavigateEventPayload } from "../shell/pet-console-navigation";
import { markAppUpdateNotice } from "../update/app-update-notice";
import { createAppUpdateService, type AppUpdateAdapter, type AppUpdateProgress } from "../update/app-update-service";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance, openAiSettingsFormForPreset } from "./test-helpers";

type Navigate = (event: { payload: PetConsoleNavigateEventPayload }) => void;
const listen = vi.hoisted(() => vi.fn(async (_event: string, _navigate: Navigate) => () => {}));
const emit = vi.hoisted(() => vi.fn(async () => {}));
vi.mock(import("@tauri-apps/api/event"), async (original) => ({ ...await original(), emit }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({ WebviewWindow: { getCurrent: () => ({ listen }) } }));
vi.mock("../update/app-update-notice", () => ({ markAppUpdateNotice: vi.fn(async () => {}) }));

const available = { version: "0.3.1", notes: "<b>新版</b>\n" + "改进交互。\n".repeat(80) + "最后一行" };
const root = document.createElement("div");
const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
let cleanup: (() => void) | undefined;

async function mount(section: string, overrides: Partial<AppUpdateAdapter> = {}) {
	window.history.replaceState({}, "", "/?view=console&section=" + section);
	document.body.append(root);
	const adapter = {
		supported: true,
		check: vi.fn<AppUpdateAdapter["check"]>(async () => ({ status: "available", available })),
		download: vi.fn<AppUpdateAdapter["download"]>(),
		install: vi.fn<AppUpdateAdapter["install"]>(),
		...overrides,
	};
	const service = createAppUpdateService({ currentVersion: "0.3.0", adapter, autoCheckEnabled: false });
	cleanup = await mountPetConsoleApp(root, {
		appearance: createTestAppearance(), storage: createStorageStub(), appUpdateService: service,
	});
	await flushMicrotasks(8);
	return { adapter, service };
}

function press(key: string, shiftKey = false): void {
	document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
}

afterEach(() => {
	cleanup?.();
	cleanup = undefined;
	root.remove();
	window.history.replaceState({}, "", "/");
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("console update discovery", () => {
	it("keeps progress, scroll and focus in place across navigation and waits for an explicit restart", async () => {
		vi.stubGlobal("innerWidth", 560);
		let progress!: (next: AppUpdateProgress) => void;
		let finish!: () => void;
		const { adapter, service } = await mount("general", {
			download: (_update, onProgress) => new Promise<void>((resolve) => {
				progress = onProgress;
				finish = resolve;
			}),
		});
		expect(adapter.check).not.toHaveBeenCalled();
		expect(button("[data-app-update-entry]")).toBeNull();
		await service.checkForUpdates({ force: true });
		const toggle = button("[data-console-sidebar-toggle]");
		const entry = button("[data-app-update-entry]");
		expect(toggle.getAttribute("aria-describedby")).toBe(entry.id);
		expect(entry.textContent).toBe("有新版本");
		expect(markAppUpdateNotice).not.toHaveBeenCalled();
		toggle.click();
		entry.click();
		const dialog = root.querySelector<HTMLDialogElement>("[data-app-update-dialog]")!;
		const notes = dialog.querySelector<HTMLElement>("[data-app-update-notes]")!;
		const primary = button("[data-app-update-primary]");
		const close = button("[data-app-update-close]");
		expect(dialog.textContent).toContain("当前版本 0.3.0");
		expect(dialog.textContent).toContain("z-pet 0.3.1");
		expect(notes.textContent).toBe(available.notes);
		expect(notes.children).toHaveLength(0);
		expect(document.activeElement).toBe(close);
		press("Tab", true);
		expect(document.activeElement).toBe(primary);
		notes.scrollTop = 160;
		primary.click();
		progress({ downloaded: 1, total: 2 });
		expect(primary.disabled).toBe(true);
		expect(dialog.contains(document.activeElement)).toBe(true);
		expect(notes.scrollTop).toBe(160);
		expect(entry.textContent).toContain("50%");
		expect(dialog.textContent).toContain("50%");
		press("Escape");
		expect(document.activeElement).toBe(entry);
		expect(toggle.getAttribute("aria-expanded")).toBe("true");
		button('[data-console-nav="advanced"]').click();
		expect(button("[data-app-update-entry]").textContent).toContain("50%");
		button("[data-console-sidebar-toggle]").click();
		button("[data-app-update-entry]").click();
		finish();
		await flushMicrotasks();
		expect(dialog.contains(document.activeElement)).toBe(true);
		expect(primary.textContent).toBe("重启更新");
		expect(button("[data-app-update-entry]").textContent).toBe("待重启");
		expect(markAppUpdateNotice).toHaveBeenCalledExactlyOnceWith("viewed", available.version);
		expect(adapter.install).not.toHaveBeenCalled();
		primary.click();
		expect(adapter.install).toHaveBeenCalledOnce();
	});

	it("waits for the existing host download before deciding whether to check manually", async () => {
		let loaded!: () => void;
		const { adapter } = await mount("app-update", {
			loadSnapshot: () => new Promise((resolve) => {
				loaded = () => resolve({ status: "ready", available, autoCheckEnabled: false });
			}),
		});
		expect(adapter.check).not.toHaveBeenCalled();
		loaded();
		await flushMicrotasks(8);
		expect(adapter.check).not.toHaveBeenCalled();
		expect(button("[data-app-update-primary]").textContent).toBe("重启更新");
		button("[data-app-update-later]").click();
		expect(adapter.install).not.toHaveBeenCalled();
		expect(root.querySelector("[data-app-update-dialog]")).toBeNull();
	});

	it("checks even with automatic checks off, then shows failures and retry in the same panel", async () => {
		const check = vi.fn<AppUpdateAdapter["check"]>()
			.mockRejectedValueOnce({ message: "网络不可达" })
			.mockResolvedValueOnce({ status: "available", available });
		await mount("app-update", { check });
		expect(check).toHaveBeenCalledOnce();
		expect(root.querySelector("[data-app-update-dialog]")?.textContent).toContain("网络不可达");
		expect(markAppUpdateNotice).not.toHaveBeenCalled();
		const primary = button("[data-app-update-primary]");
		expect(primary.textContent).toBe("重试");
		primary.click();
		await flushMicrotasks(8);
		expect(primary.textContent).toBe("下载更新");
		expect(markAppUpdateNotice).toHaveBeenCalledExactlyOnceWith("viewed", available.version);
	});

	it("checks again from a current-version snapshot and leaves a late result unread after closing", async () => {
		let finish!: () => void;
		const check = vi.fn<AppUpdateAdapter["check"]>(() => new Promise((resolve) => {
			finish = () => resolve({ status: "available", available });
		}));
		await mount("app-update", {
			loadSnapshot: async () => ({ status: "up-to-date", autoCheckEnabled: true, lastCheckedAt: Date.now() }),
			check,
		});
		expect(check).toHaveBeenCalledOnce();
		button("[data-app-update-close]").click();
		finish();
		await flushMicrotasks();
		expect(markAppUpdateNotice).not.toHaveBeenCalled();
		expect(root.querySelector("[data-app-update-dialog]")).toBeNull();
		expect(button("[data-app-update-entry]").textContent).toBe("有新版本");
	});

	it("reports a failed automatic check preference next to the switch without changing the restart action", async () => {
		const setAutoCheck = vi.fn(async () => {}).mockRejectedValueOnce(new Error("write failed"));
		await mount("advanced", {
			loadSnapshot: async () => ({ status: "ready", available, autoCheckEnabled: false }),
			setAutoCheck,
		});
		const toggle = button("[data-app-update-auto-check]");
		const hint = root.querySelector<HTMLElement>("[data-app-update-auto-check-hint]")!;
		const main = root.querySelector<HTMLElement>("[data-console-main-scroll]")!;
		main.scrollTop = 440;
		toggle.focus();
		toggle.click();
		await flushMicrotasks();
		expect(toggle.getAttribute("aria-checked")).toBe("false");
		expect(hint.textContent).toContain("保存失败");
		expect(button("[data-app-update-install]").textContent).toBe("重启更新");
		expect(document.activeElement).toBe(toggle);
		expect(main.scrollTop).toBe(440);
		toggle.click();
		await flushMicrotasks();
		expect(toggle.getAttribute("aria-checked")).toBe("true");
		expect(hint.textContent).not.toContain("保存失败");
	});

	it("opens over an existing editor on a navigation event and restores its unsaved draft", async () => {
		vi.stubGlobal("__TAURI__", {});
		const { adapter, service } = await mount("ai");
		const form = openAiSettingsFormForPreset(root, "custom-openai-compatible");
		const input = form.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')!;
		input.value = "草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.focus();
		const main = root.querySelector<HTMLElement>("[data-console-main-scroll]")!;
		main.scrollTop = 140;
		await service.checkForUpdates({ force: true });
		await vi.waitFor(() => expect(listen).toHaveBeenCalledWith(PET_CONSOLE_NAVIGATE_EVENT, expect.any(Function)));
		await vi.waitFor(() => expect(emit).toHaveBeenCalledWith("pet-console:navigation-ready"));
		const navigate = listen.mock.calls.find(([event]) => event === PET_CONSOLE_NAVIGATE_EVENT)![1];
		navigate({ payload: { section: "app-update" } });
		await flushMicrotasks();
		expect(adapter.check).toHaveBeenCalledOnce();
		expect(button("[data-app-update-primary]").textContent).toBe("下载更新");
		press("Escape");
		expect(root.querySelector("[data-ai-settings-form]")).toBe(form);
		expect(document.activeElement).toBe(input);
		expect(input.value).toBe("草稿");
		expect(main.scrollTop).toBe(140);
	});
});
