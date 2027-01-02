import { describe, expect, it, vi } from "vitest";
import {
	createAppUpdateService,
	createBrowserAppUpdateAdapter,
	type AppUpdateAdapter,
	type AppUpdateSnapshot,
} from "./app-update-service";

function adapter(overrides: Partial<AppUpdateAdapter> = {}): AppUpdateAdapter {
	return {
		supported: true,
		check: vi.fn(async () => ({
			status: "available" as const,
			available: { version: "0.2.0", date: "2026-10-09", notes: "修复问题" },
		})),
		download: vi.fn(async (_update, onProgress) => onProgress({ downloaded: 100, total: 100 })),
		install: vi.fn(async () => undefined),
		...overrides,
	};
}

describe("AppUpdateService", () => {
	it("hydrates the installed release and follows Rust snapshots with native byte and timestamp fields", async () => {
		const initial = {
			currentVersion: "0.3.0", status: "available", autoCheckEnabled: true,
			available: { version: "0.3.1", date: null, notes: "修复更新提醒" },
			progress: null, error: null, lastCheckedAt: 1_800_000_000,
		};
		const invoke = vi.fn(async () => initial);
		const stop = vi.fn();
		let push!: (event: { payload: unknown }) => void;
		const listen = vi.fn(async (_name: string, listener: typeof push) => { push = listener; return stop; });
		vi.stubGlobal("window", globalThis);
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		vi.stubGlobal("navigator", { userAgent: "Macintosh" });
		vi.stubEnv("PROD", true);
		vi.doMock("@tauri-apps/api/core", () => ({ invoke }));
		vi.doMock("@tauri-apps/api/event", () => ({ listen }));
		const service = createAppUpdateService({ currentVersion: "0.3.0" });
		try {
			service.start();
			await service.whenReady?.();
			expect(listen).toHaveBeenCalledWith("app-update-snapshot", expect.any(Function));
			expect(invoke).toHaveBeenCalledWith("app_update_snapshot", undefined);
			expect(service.getSnapshot()).toMatchObject({
				status: "available", available: { version: "0.3.1", date: undefined },
				lastCheckedAt: 1_800_000_000_000, error: undefined,
			});
			push({ payload: { ...initial, status: "downloading", progress: { downloadedBytes: 72, totalBytes: 100 } } });
			expect(service.getSnapshot().progress).toEqual({ downloaded: 72, total: 100 });
			push({ payload: { ...initial, status: "ready" } });
			expect(service.getSnapshot()).toMatchObject({ status: "ready", progress: undefined });
			expect(invoke).toHaveBeenCalledOnce();
		} finally {
			service.dispose();
			vi.doUnmock("@tauri-apps/api/core");
			vi.doUnmock("@tauri-apps/api/event");
			vi.unstubAllGlobals();
			vi.unstubAllEnvs();
		}
		expect(stop).toHaveBeenCalledOnce();
	});

	it("reports unsupported without contacting an adapter in browser preview", async () => {
		const browser = createBrowserAppUpdateAdapter();
		const check = vi.spyOn(browser, "check");
		const service = createAppUpdateService({ currentVersion: "0.1.0", adapter: browser });

		service.start();
		await service.checkForUpdates({ force: true });

		expect(service.getSnapshot().status).toBe("unsupported");
		expect(check).not.toHaveBeenCalled();
	});

	it("deduplicates checks and transitions through available, ready, and installing", async () => {
		let resolveCheck: ((value: Awaited<ReturnType<AppUpdateAdapter["check"]>>) => void) | undefined;
		const check = vi.fn(() => new Promise<Awaited<ReturnType<AppUpdateAdapter["check"]>>>((resolve) => { resolveCheck = resolve; }));
		const install = vi.fn(async () => undefined);
		const service = createAppUpdateService({ currentVersion: "0.1.0", adapter: adapter({ check, install }) });
		const first = service.checkForUpdates({ force: true });
		const second = service.checkForUpdates({ force: true });

		expect(first).toBe(second);
		expect(check).toHaveBeenCalledTimes(1);
		resolveCheck?.({ status: "available", available: { version: "0.2.0" } });
		await first;
		expect(service.getSnapshot().status).toBe("available");

		await service.downloadUpdate();
		expect(service.getSnapshot().status).toBe("ready");
		await service.installUpdate();
		expect(service.getSnapshot().status).toBe("installing");
		expect(install).toHaveBeenCalledWith({ version: "0.2.0" });
	});

	it("leaves scheduling to the host even after toggling automatic checks", async () => {
		vi.useFakeTimers();
		const native = adapter({
			loadSnapshot: async () => ({ autoCheckEnabled: false }),
			setAutoCheck: vi.fn(async () => {}),
		});
		const service = createAppUpdateService({ currentVersion: "0.1.0", adapter: native });
		try {
			service.start();
			await service.whenReady?.();
			expect(service.getSnapshot().autoCheckEnabled).toBe(false);
			service.setAutoCheckEnabled(true);
			await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
			expect(native.setAutoCheck).toHaveBeenCalledWith(true);
			expect(native.check).not.toHaveBeenCalled();
			await service.checkForUpdates({ force: true });
			expect(native.check).toHaveBeenCalledOnce();
		} finally {
			service.dispose();
			vi.useRealTimers();
		}
	});

	it("does not replace a live broadcast with a late snapshot or a late check result", async () => {
		let push!: (value: AppUpdateSnapshot) => void;
		let load!: (value: AppUpdateSnapshot) => void;
		let finish!: (value: AppUpdateSnapshot) => void;
		const unlisten = vi.fn();
		const native = adapter({
			listen: async listener => { push = listener; return unlisten; },
			loadSnapshot: () => new Promise(resolve => { load = resolve; }),
			check: () => new Promise(resolve => { finish = resolve; }),
		});
		const service = createAppUpdateService({ currentVersion: "0.1.0", adapter: native });
		const idle = service.getSnapshot();
		const available = { ...idle, status: "available" as const, available: { version: "0.1.1" } };
		service.start();
		await Promise.resolve();
		push(available);
		load(idle);
		await service.whenReady?.();
		expect(service.getSnapshot()).toEqual(available);
		const pending = service.checkForUpdates({ force: true });
		push({ ...available, status: "ready" });
		finish({ ...idle, status: "checking" });
		await pending;
		expect(service.getSnapshot().status).toBe("ready");
		service.dispose();
		push(idle);
		expect(unlisten).toHaveBeenCalledOnce();
		expect(service.getSnapshot().status).toBe("ready");
	});

	it("releases a late subscription if the console closed while opening", async () => {
		const stop = vi.fn();
		const native = adapter({ listen: async () => stop, loadSnapshot: vi.fn() });
		const service = createAppUpdateService({ currentVersion: "0.1.0", adapter: native });
		service.start();
		const ready = service.whenReady?.();
		service.dispose();
		await ready;
		expect(stop).toHaveBeenCalledOnce();
		expect(native.loadSnapshot).not.toHaveBeenCalled();
	});

	it("classifies adapter failures and allows a later retry", async () => {
		const check = vi.fn()
			.mockRejectedValueOnce({ code: "network", message: "源不可达", retryable: true })
			.mockResolvedValueOnce(null);
		const service = createAppUpdateService({ currentVersion: "0.1.0", adapter: adapter({ check }) });

		await service.checkForUpdates({ force: true });
		expect(service.getSnapshot()).toMatchObject({ status: "error", error: { code: "network", retryable: true } });
		await service.checkForUpdates({ force: true });
		expect(service.getSnapshot().status).toBe("up-to-date");
	});

	it("does not repeat a recent successful check unless forced", async () => {
		let now = 10_000;
		const check = vi.fn(async () => ({ status: "available" as const, available: { version: "0.2.0" } }));
		const service = createAppUpdateService({
			currentVersion: "0.1.0",
			adapter: adapter({ check }),
			now: () => now,
			checkIntervalMs: 1_000,
		});

		await service.checkForUpdates({ force: true });
		await service.checkForUpdates();
		expect(check).toHaveBeenCalledTimes(1);
		now += 1_001;
		await service.checkForUpdates();
		expect(check).toHaveBeenCalledTimes(2);
	});

	it("keeps a downloaded update ready until the user explicitly installs it", async () => {
		let resolveDownload: (() => void) | undefined;
		const download = vi.fn(() => new Promise<void>((resolve) => { resolveDownload = resolve; }));
		const install = vi.fn(async () => undefined);
		const service = createAppUpdateService({ currentVersion: "0.1.0", adapter: adapter({ download, install }) });
		await service.checkForUpdates({ force: true });
		const first = service.downloadUpdate();
		const second = service.downloadUpdate();
		expect(first).toBe(second);
		expect(service.getSnapshot().status).toBe("downloading");
		resolveDownload?.();
		await first;
		expect(service.getSnapshot().status).toBe("ready");
		expect(install).not.toHaveBeenCalled();
		await service.installUpdate();
		expect(install).toHaveBeenCalledTimes(1);
	});

	it.each(["snapshot", "check"] as const)("recovers a pending install through the native %s", async (source) => {
		const ready = {
			status: "ready" as const,
			available: { version: "0.2.0" },
			error: { code: "update-busy", message: "Chat is still running", retryable: true },
		};
		const native = adapter({
			loadSnapshot: async () => source === "snapshot" ? { autoCheckEnabled: false, ...ready } : { autoCheckEnabled: false },
			check: vi.fn(async () => ready),
		});
		const service = createAppUpdateService({ currentVersion: "0.1.0", adapter: native });
		service.start();
		await Promise.resolve();
		if (source === "check") await service.checkForUpdates({ force: true });

		expect(service.getSnapshot()).toMatchObject(ready);
		await service.checkForUpdates();
		expect(native.check).toHaveBeenCalledTimes(source === "check" ? 1 : 0);
		await service.installUpdate();
		expect(native.install).toHaveBeenCalledWith(ready.available);
		expect(native.download).not.toHaveBeenCalled();
		service.dispose();
	});
});
