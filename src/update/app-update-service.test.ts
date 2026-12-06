import { describe, expect, it, vi } from "vitest";
import {
	createAppUpdateService,
	createBrowserAppUpdateAdapter,
	type AppUpdateAdapter,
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

	it("does not schedule automatic checks while disabled and can be stopped", () => {
		const setTimeout = vi.fn(() => 1);
		const setInterval = vi.fn(() => 2);
		const clearTimeout = vi.fn();
		const clearInterval = vi.fn();
		const service = createAppUpdateService({
			currentVersion: "0.1.0",
			adapter: adapter(),
			autoCheckEnabled: false,
			setTimeout,
			setInterval,
			clearTimeout,
			clearInterval,
		});

		service.start();
		expect(setTimeout).not.toHaveBeenCalled();
		expect(setInterval).not.toHaveBeenCalled();
		service.setAutoCheckEnabled(true);
		expect(setTimeout).toHaveBeenCalledTimes(1);
		expect(setInterval).toHaveBeenCalledTimes(1);
		service.stop();
		expect(clearTimeout).toHaveBeenCalledWith(1);
		expect(clearInterval).toHaveBeenCalledWith(2);
	});

	it("uses the native manager's persisted auto-check preference", async () => {
		const setTimeout = vi.fn(() => 1);
		const setInterval = vi.fn(() => 2);
		const service = createAppUpdateService({
			currentVersion: "0.1.0",
			adapter: adapter({ loadSnapshot: vi.fn(async () => ({ autoCheckEnabled: false })) }),
			setTimeout,
			setInterval,
		});

		service.start();
		await Promise.resolve();
		expect(service.getSnapshot().autoCheckEnabled).toBe(false);
		expect(setTimeout).not.toHaveBeenCalled();
		expect(setInterval).not.toHaveBeenCalled();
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
