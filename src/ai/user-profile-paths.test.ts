import { describe, expect, it, vi } from "vitest";

// ZP-2026-0181：设置文件的绝对路径由原生按用户 profile 解析；前端不再从
// Tauri 的 AppData 推导，也不在原生失败时回退到旧的相对路径。
const runtimeState = vi.hoisted(() => ({ tauri: false }));
const invokeMock = vi.hoisted(() => vi.fn());

vi.mock("../pet-app/runtime-environment", () => ({
	isTauriRuntime: () => runtimeState.tauri,
}));
vi.mock("@tauri-apps/api/core", () => ({
	invoke: invokeMock,
}));

const SETTINGS_PATH = "/users/example/.zpet/data/settings/ai-settings.json";

function createStoreStub() {
	const state: Record<string, unknown> = {};
	return {
		state,
		async get<T>(key: string): Promise<T | undefined> {
			return state[key] as T | undefined;
		},
		async set(key: string, value: unknown): Promise<void> {
			state[key] = value;
		},
		async save(): Promise<void> {},
		async reload(): Promise<void> {},
	};
}

async function loadFresh() {
	vi.resetModules();
	return {
		...(await import("./user-profile-paths")),
		...(await import("./ai-settings-persistence")),
		...(await import("./ai-first-run-setup-persistence")),
	};
}

describe("user profile paths from native", () => {
	it("rejects outside the desktop runtime instead of inventing a location", async () => {
		runtimeState.tauri = false;
		invokeMock.mockReset();
		const { loadUserProfilePaths } = await loadFresh();

		await expect(loadUserProfilePaths()).rejects.toThrow(/desktop runtime/);
		expect(invokeMock).not.toHaveBeenCalled();
	});

	it("asks native once per WebView and reuses the resolved paths", async () => {
		runtimeState.tauri = true;
		invokeMock.mockReset().mockResolvedValue({ settingsStorePath: SETTINGS_PATH });
		const { loadUserProfilePaths } = await loadFresh();

		const [first, second] = await Promise.all([loadUserProfilePaths(), loadUserProfilePaths()]);

		expect(first).toEqual({ settingsStorePath: SETTINGS_PATH });
		expect(second).toBe(first);
		expect(invokeMock).toHaveBeenCalledTimes(1);
		expect(invokeMock).toHaveBeenCalledWith("user_profile_paths");
	});
});

describe("AI settings store location", () => {
	it("keeps the relative file name only for non-desktop fake stores", async () => {
		runtimeState.tauri = false;
		const { resolveAiSettingsStorePath } = await loadFresh();

		expect(await resolveAiSettingsStorePath()).toBe("ai-settings.json");
	});

	it("opens the store at the profile settings path resolved by native", async () => {
		runtimeState.tauri = true;
		invokeMock.mockReset().mockResolvedValue({ settingsStorePath: SETTINGS_PATH });
		const { createTauriAppScopedAiSettingsStore } = await loadFresh();
		const opened: string[] = [];

		await createTauriAppScopedAiSettingsStore({
			loadStore: async (path) => {
				opened.push(path);
				return createStoreStub();
			},
		});

		expect(opened).toEqual([SETTINGS_PATH]);
	});

	it("shares the same native-resolved file with the first-run setup record", async () => {
		runtimeState.tauri = true;
		invokeMock.mockReset().mockResolvedValue({ settingsStorePath: SETTINGS_PATH });
		const { createTauriAppScopedAiFirstRunSetupRecordStore } = await loadFresh();
		const opened: string[] = [];

		await createTauriAppScopedAiFirstRunSetupRecordStore({
			loadStore: async (path) => {
				opened.push(path);
				return createStoreStub();
			},
		});

		expect(opened).toEqual([SETTINGS_PATH]);
	});

	it("fails loudly when native cannot resolve the profile instead of falling back to AppData", async () => {
		runtimeState.tauri = true;
		invokeMock.mockReset().mockRejectedValue({ code: "caller-window-not-allowed" });
		const { createTauriAppScopedAiSettingsStore } = await loadFresh();
		const loadStore = vi.fn(async () => createStoreStub());

		await expect(
			createTauriAppScopedAiSettingsStore({ loadStore: loadStore as never }),
		).rejects.toEqual({ code: "caller-window-not-allowed" });
		expect(loadStore).not.toHaveBeenCalled();
	});
});
