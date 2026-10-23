import { describe, expect, it, vi } from "vitest";
import {
	AI_FIRST_RUN_SETUP_APP_STORE_PATH,
	AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY,
	AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY,
	createBrowserLocalAiFirstRunSetupRecordStore,
	createDefaultAiFirstRunSetupRecordStore,
	createMemoryAiFirstRunSetupRecordStore,
	createTauriAppScopedAiFirstRunSetupRecordStore,
} from "./ai-first-run-setup-persistence";

function createStorageStub(): Storage {
	const map = new Map<string, string>();

	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

function createAppStoreHarness(seed?: unknown) {
	const saved = new Map<string, unknown>();
	const state = new Map<string, unknown>();
	if (seed !== undefined) {
		state.set(AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY, seed);
	}
	const loadStore = vi.fn(async (path: string) => {
		expect(path).toBe(AI_FIRST_RUN_SETUP_APP_STORE_PATH);
		return {
			get: async <T>(key: string): Promise<T | undefined> => state.get(key) as T | undefined,
			set: async (key: string, value: unknown) => {
				state.set(key, value);
			},
			save: async () => {
				saved.set("count", ((saved.get("count") as number | undefined) ?? 0) + 1);
			},
		};
	});
	return { loadStore, state, saved };
}

describe("createTauriAppScopedAiFirstRunSetupRecordStore", () => {
	it("loads the record from the ai-settings app store file and persists deferral", async () => {
		const harness = createAppStoreHarness({ status: "deferred", deferredAt: "2026-09-27T08:00:00Z" });
		const store = await createTauriAppScopedAiFirstRunSetupRecordStore({ loadStore: harness.loadStore });

		expect(store.getRecord()).toEqual({ status: "deferred", deferredAt: "2026-09-27T08:00:00.000Z" });

		const next = store.defer();
		expect(next.status).toBe("deferred");
		await vi.waitFor(() => expect(harness.saved.get("count")).toBe(1));
		expect(harness.state.get(AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY)).toMatchObject({ status: "deferred" });

		store.reset();
		expect(store.getRecord()).toEqual({ status: "pending" });
		await vi.waitFor(() => expect(harness.saved.get("count")).toBe(2));
	});

	it("treats a missing stored record as pending", async () => {
		const harness = createAppStoreHarness();
		const store = await createTauriAppScopedAiFirstRunSetupRecordStore({ loadStore: harness.loadStore });
		expect(store.getRecord()).toEqual({ status: "pending" });
	});
});

describe("createBrowserLocalAiFirstRunSetupRecordStore", () => {
	it("persists the deferral record under an explicit browser-local key", () => {
		const storage = createStorageStub();
		const store = createBrowserLocalAiFirstRunSetupRecordStore(storage);

		expect(store.getRecord()).toEqual({ status: "pending" });
		store.defer();
		expect(JSON.parse(storage.getItem(AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY) ?? "{}"))
			.toMatchObject({ status: "deferred" });
		expect(store.getRecord().status).toBe("deferred");

		store.reset();
		expect(store.getRecord()).toEqual({ status: "pending" });
	});

	it("keeps defer usable when storage writes fail (record stays fail-open)", () => {
		const store = createBrowserLocalAiFirstRunSetupRecordStore({
			getItem: () => null,
			setItem: () => {
				throw new Error("quota exceeded");
			},
		});
		// defer 本身不抛错；写入失败时记录按 fail-open 读回 pending，
		// 最坏情况只是向导重新提供一次。
		expect(store.defer().status).toBe("deferred");
		expect(store.getRecord()).toEqual({ status: "pending" });
	});
});

describe("createMemoryAiFirstRunSetupRecordStore", () => {
	it("round-trips records in memory", () => {
		const store = createMemoryAiFirstRunSetupRecordStore({ status: "deferred", deferredAt: "2026-09-27T08:00:00Z" });
		expect(store.getRecord().status).toBe("deferred");
		store.reset();
		expect(store.getRecord()).toEqual({ status: "pending" });
	});
});

describe("createDefaultAiFirstRunSetupRecordStore", () => {
	it("resolves the browser-local store in a non-Tauri environment", async () => {
		const storage = createStorageStub();
		const store = await createDefaultAiFirstRunSetupRecordStore({
			isTauri: () => false,
			browserStorage: storage,
		});
		store.defer();
		expect(storage.getItem(AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY)).toContain("deferred");
	});

	it("falls back to an in-memory store when storage is unavailable", async () => {
		const store = await createDefaultAiFirstRunSetupRecordStore({
			isTauri: () => false,
			browserStorage: undefined,
		});
		expect(store.getRecord()).toEqual({ status: "pending" });
	});

	it("fails open to memory when the desktop app store cannot load", async () => {
		const store = await createDefaultAiFirstRunSetupRecordStore({
			isTauri: () => true,
			loadStore: async () => {
				throw new Error("app store unavailable");
			},
		});
		expect(store.getRecord()).toEqual({ status: "pending" });
		expect(store.defer().status).toBe("deferred");
	});
});

/**
 * ZP-2026-0139：模拟 plugin-store 的整文件缓存语义——`save()` 用整个内存缓存覆盖文件、
 * `reload()` 用文件替换缓存、文件只在创建 store 时读过一次。首启记录的写入必须先重读，
 * 否则会把外部（Agent / 其它进程）写入的 `state` 整块抹掉。
 */
function createPluginStoreHarness(seed: Record<string, unknown> = {}) {
	let file: Record<string, unknown> = structuredClone(seed);
	let cache: Record<string, unknown> = structuredClone(seed);
	const loadStore = vi.fn(async (path: string) => {
		expect(path).toBe(AI_FIRST_RUN_SETUP_APP_STORE_PATH);
		return {
			async get<T>(key: string): Promise<T | undefined> {
				return structuredClone(cache[key]) as T | undefined;
			},
			async set(key: string, value: unknown): Promise<void> {
				cache[key] = structuredClone(value);
			},
			async save(): Promise<void> {
				file = structuredClone(cache);
			},
			async reload(): Promise<void> {
				cache = structuredClone(file);
			},
		};
	});

	return {
		loadStore,
		get file() {
			return file;
		},
		/** 模拟外部写入：文件被改，应用内存无感知。 */
		writeExternally(values: Record<string, unknown>) {
			file = structuredClone(values);
		},
	};
}

describe("AI 首启记录不覆盖外部写入的 AI 设置（ZP-2026-0139）", () => {
	it("keeps an externally written state key when it records a deferral", async () => {
		const harness = createPluginStoreHarness();
		const store = await createTauriAppScopedAiFirstRunSetupRecordStore({ loadStore: harness.loadStore });
		harness.writeExternally({ state: { configurations: [{ id: "agent-connection" }] } });

		store.defer();

		await vi.waitFor(() => {
			expect(harness.file[AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY]).toMatchObject({ status: "deferred" });
		});
		expect(harness.file.state).toMatchObject({ configurations: [{ id: "agent-connection" }] });
	});
});
