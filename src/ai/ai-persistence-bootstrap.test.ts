import { describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "./ai-credential-store";
import { createMemoryAiSettingsStore } from "./ai-settings-store";
import {
	AI_PERSISTENCE_BOOTSTRAP_TIMEOUT_MS,
	bootstrapAiPersistence,
	type AiPersistenceBootstrapHandle,
	type AiPersistenceOutcome,
} from "./ai-persistence-bootstrap";

function createDeferredStores() {
	let resolveSettings!: (value: ReturnType<typeof createMemoryAiSettingsStore>) => void;
	let resolveCredentials!: (value: ReturnType<typeof createMemoryAiCredentialStore>) => void;
	let rejectSettings!: (reason?: unknown) => void;
	let rejectCredentials!: (reason?: unknown) => void;
	const settings = new Promise<ReturnType<typeof createMemoryAiSettingsStore>>((resolve, reject) => {
		resolveSettings = resolve;
		rejectSettings = reject;
	});
	const credentials = new Promise<ReturnType<typeof createMemoryAiCredentialStore>>((resolve, reject) => {
		resolveCredentials = resolve;
		rejectCredentials = reject;
	});
	return {
		promise: { settings, credentials },
		resolveSettings,
		resolveCredentials,
		rejectSettings,
		rejectCredentials,
	};
}

function bootstrapTauri(options?: { timeoutMs?: number }) {
	const stores = createDeferredStores();
	const handle = bootstrapAiPersistence({
		isTauri: () => true,
		createCanonicalStores: () => stores.promise,
		...options,
	});
	return { handle, stores };
}

async function flushMicrotasks(times = 4): Promise<void> {
	for (let index = 0; index < times; index += 1) {
		await Promise.resolve();
	}
}

describe("bootstrapAiPersistence", () => {
	it("resolves app-local-data canonical stores when both loads finish", async () => {
		const { handle, stores } = bootstrapTauri();
		const settingsStore = createMemoryAiSettingsStore();
		const credentialStore = createMemoryAiCredentialStore();
		stores.resolveSettings(settingsStore);
		stores.resolveCredentials(credentialStore);
		await expect(handle.whenSettled()).resolves.toMatchObject({
			status: "ready",
			origin: "app-local-data",
			volatileCredentials: false,
		});
		expect(handle.getOutcome()).toMatchObject({
			status: "ready",
			aiSettingsStore: settingsStore,
			aiCredentialStore: credentialStore,
		});
	});

	it("degrades to timeout and recovers when the late result arrives", async () => {
		vi.useFakeTimers();
		try {
			const { handle, stores } = bootstrapTauri();
			await vi.advanceTimersByTimeAsync(AI_PERSISTENCE_BOOTSTRAP_TIMEOUT_MS);
			await expect(handle.whenSettled()).resolves.toEqual({
				status: "degraded",
				origin: "app-local-data",
				reason: "timeout",
			});

			const outcomes: AiPersistenceOutcome[] = [];
			handle.subscribe((outcome) => outcomes.push(outcome));

			// 晚到的成功结果不被丢弃：状态恢复 ready 并通知订阅者。
			stores.resolveSettings(createMemoryAiSettingsStore());
			stores.resolveCredentials(createMemoryAiCredentialStore());
			await flushMicrotasks();

			expect(handle.getOutcome()?.status).toBe("ready");
			expect(outcomes[outcomes.length - 1]).toMatchObject({ status: "ready" });
			await expect(handle.whenReady()).resolves.toMatchObject({ status: "ready" });
		} finally {
			vi.useRealTimers();
		}
	});

	it("reports load-failed when a canonical store rejects before timeout", async () => {
		const { handle, stores } = bootstrapTauri();
		stores.rejectSettings(new Error("permission denied"));
		await expect(handle.whenSettled()).resolves.toEqual({
			status: "degraded",
			origin: "app-local-data",
			reason: "load-failed",
			failureSource: "settings",
			failureStage: "unknown",
		});
	});

	it("discards raw read errors while identifying the failed settings stage", async () => {
		const { handle, stores } = bootstrapTauri();
		stores.rejectSettings({ failureStage: "settings-file-reload", path: "/private/profile/ai-settings.json" });
		stores.rejectCredentials(new Error("credential contents must not be exposed"));
		await expect(handle.whenSettled()).resolves.toEqual({
			status: "degraded",
			origin: "app-local-data",
			reason: "load-failed",
			failureSource: "settings",
			failureStage: "settings-file-reload",
		});
	});

	it("identifies a credential index read failure", async () => {
		const { handle, stores } = bootstrapTauri();
		stores.rejectCredentials(new Error("credential contents must not be exposed"));
		await expect(handle.whenSettled()).resolves.toEqual({
			status: "degraded",
			origin: "app-local-data",
			reason: "load-failed",
			failureSource: "credentials",
			failureStage: "credential-ref-list",
		});
	});

	it("keeps the timeout degradation when a late load then fails", async () => {
		vi.useFakeTimers();
		try {
			const { handle, stores } = bootstrapTauri();
			await vi.advanceTimersByTimeAsync(AI_PERSISTENCE_BOOTSTRAP_TIMEOUT_MS);
			stores.rejectCredentials(new Error("late failure"));
			await flushMicrotasks();
			expect(handle.getOutcome()).toEqual({
				status: "degraded",
				origin: "app-local-data",
				reason: "timeout",
			});
		} finally {
			vi.useRealTimers();
		}
	});

	it("retries the canonical load after a degraded state", async () => {
		const { handle, stores } = bootstrapTauri();
		stores.rejectSettings(new Error("read failed"));
		await expect(handle.whenSettled()).resolves.toMatchObject({ reason: "load-failed" });

		const first = createDeferredStores();
		const createCanonicalStores = vi.fn(() => first.promise);
		const retryHandle: AiPersistenceBootstrapHandle = bootstrapAiPersistence({
			isTauri: () => true,
			createCanonicalStores,
			// 长超时窗口：第一次失败由 reject 显式触发，避免 timer 抢跑。
			timeoutMs: 60_000,
		});
		first.rejectSettings(new Error("first attempt fails"));
		await flushMicrotasks();
		expect(retryHandle.getOutcome()).toMatchObject({ reason: "load-failed" });

		const second = createDeferredStores();
		createCanonicalStores.mockImplementation(() => second.promise);
		retryHandle.retry();
		// retry 之后，第一次尝试的晚到成功必须作废。
		first.resolveSettings(createMemoryAiSettingsStore());
		first.resolveCredentials(createMemoryAiCredentialStore());
		second.resolveSettings(createMemoryAiSettingsStore());
		second.resolveCredentials(createMemoryAiCredentialStore());
		await flushMicrotasks();
		expect(retryHandle.getOutcome()?.status).toBe("ready");
		// handle（第一个实例）不受 retry 影响
		expect(handle.getOutcome()?.status).toBe("degraded");
	});

	it("returns an explicit volatile browser-local outcome outside Tauri", async () => {
		const browserSettingsStorage = {
			getItem: vi.fn(() => null),
			setItem: vi.fn(),
		};
		const handle = bootstrapAiPersistence({
			isTauri: () => false,
			browserSettingsStorage,
		});
		await expect(handle.whenSettled()).resolves.toMatchObject({
			status: "ready",
			origin: "browser-local",
			volatileCredentials: true,
		});
		const outcome = await handle.whenReady();
		outcome.aiSettingsStore.setLastUsedModel({ configurationId: "c", modelId: "m" });
		expect(browserSettingsStorage.setItem).toHaveBeenCalled();
		// browser-local 没有重试语义：retry 是 no-op，不破坏 ready。
		handle.retry();
		expect(handle.getOutcome()?.status).toBe("ready");
	});

	it("does not notify duplicate degraded outcomes", async () => {
		vi.useFakeTimers();
		try {
			const stores = createDeferredStores();
			const handle = bootstrapAiPersistence({
				isTauri: () => true,
				createCanonicalStores: () => stores.promise,
			});
			const outcomes: AiPersistenceOutcome[] = [];
			handle.subscribe((outcome) => outcomes.push(outcome));
			await vi.advanceTimersByTimeAsync(AI_PERSISTENCE_BOOTSTRAP_TIMEOUT_MS * 2);
			expect(outcomes.filter((outcome) => outcome.status === "degraded")).toHaveLength(1);
		} finally {
			vi.useRealTimers();
		}
	});
});
