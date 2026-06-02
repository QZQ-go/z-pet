import { describe, expect, test, vi } from "vitest";

import {
	AI_SETTINGS_APP_STORE_PATH,
	type AiSettingsAppStoreLike,
	createTauriAppScopedAiSettingsStore,
} from "./ai-settings-persistence";
import { AI_SETTINGS_KEY } from "./ai-settings-store";

function createStorageStub(): Pick<Storage, "getItem" | "setItem"> {
	const map = new Map<string, string>();

	return {
		getItem(key) {
			return map.get(key) ?? null;
		},
		setItem(key, value) {
			map.set(key, value);
		},
	};
}

function createAppStoreStub(seed: Record<string, unknown> = {}): AiSettingsAppStoreLike & {
	state: Record<string, unknown>;
} {
	const state = { ...seed };

	return {
		state,
		async get<T>(key: string): Promise<T | undefined> {
			return state[key] as T | undefined;
		},
		async set(key: string, value: unknown): Promise<void> {
			state[key] = value;
		},
		save: vi.fn(async () => undefined),
	};
}

describe("AI settings app-scoped persistence", () => {
	test("migrates legacy WebView-local AI settings into the Tauri app store", async () => {
		const legacyStorage = createStorageStub();
		const appStore = createAppStoreStub();
		const loadStore = vi.fn(async () => appStore);
		legacyStorage.setItem(AI_SETTINGS_KEY, JSON.stringify({
			activeConfigurationId: "legacy-icu",
			configurations: [
				{
					id: "legacy-icu",
					providerId: "openai-compatible",
					serviceName: "ICU",
					modelId: "gpt-5.5",
					apiFormat: "openai-responses",
					baseURL: "https://rehdasu.cn/v1",
					credentialRef: "ai-connection:icu-stable",
					apiKey: "secret-key-that-must-not-persist",
				},
			],
		}));

		const store = await createTauriAppScopedAiSettingsStore({
			legacyStorage,
			loadStore,
		});

		expect(loadStore).toHaveBeenCalledWith(AI_SETTINGS_APP_STORE_PATH, {
			defaults: {},
			autoSave: false,
		});
		expect(store.getSnapshot()).toMatchObject({
			providerId: "openai-compatible",
			modelId: "gpt-5.5",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
			credentialRef: "ai-connection:icu-stable",
		});
		expect(JSON.stringify(appStore.state)).not.toContain("secret-key-that-must-not-persist");
		expect(appStore.save).toHaveBeenCalledTimes(1);
	});

	test("prefers existing app-scoped settings over legacy WebView-local settings", async () => {
		const legacyStorage = createStorageStub();
		const appStore = createAppStoreStub({
			state: {
				activeConfigurationId: "existing",
				configurations: [
					{
						id: "existing",
						providerId: "anthropic",
						serviceName: "Anthropic",
						modelId: "claude-sonnet-4-5",
						modelIds: ["claude-sonnet-4-5"],
						models: [
							{
								id: "claude-sonnet-4-5",
								enabled: true,
								source: "legacy",
							},
						],
						credentialRef: "ai-connection:anthropic",
					},
				],
			},
		});
		legacyStorage.setItem(AI_SETTINGS_KEY, JSON.stringify({
			providerId: "openai-compatible",
			modelId: "local-model",
			baseURL: "http://localhost:11434/v1",
		}));

		const store = await createTauriAppScopedAiSettingsStore({
			legacyStorage,
			loadStore: async () => appStore,
		});

		expect(store.getSnapshot()).toMatchObject({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
			credentialRef: "ai-connection:anthropic",
		});
		expect(appStore.save).not.toHaveBeenCalled();
	});

	test("persists app-scoped updates through the Tauri store", async () => {
		const appStore = createAppStoreStub();
		const store = await createTauriAppScopedAiSettingsStore({
			loadStore: async () => appStore,
		});

		store.saveConfiguration({
			providerId: "gemini",
			serviceName: "Google Gemini",
			modelId: "gemini-2.5-flash",
			apiFormat: "gemini-generate-content",
			apiKey: "secret-key-that-must-not-persist",
		});

		await vi.waitFor(() => {
			expect(appStore.save).toHaveBeenCalledTimes(1);
		});
		expect(JSON.stringify(appStore.state)).toContain("gemini-2.5-flash");
		expect(JSON.stringify(appStore.state)).not.toContain("secret-key-that-must-not-persist");
	});

	test("persists title task model references without provider raw payload or credentials", async () => {
		const appStore = createAppStoreStub();
		const store = await createTauriAppScopedAiSettingsStore({
			loadStore: async () => appStore,
		});
		const configuration = store.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "ICU",
			modelId: "gpt-5.5",
			models: [
				{ id: "gpt-5.5", enabled: true, source: "manual" },
				{ id: "gpt-5.4-mini", enabled: true, source: "manual" },
			],
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
			apiKey: "secret-key-that-must-not-persist",
		});

		store.setTitleTaskModel({
			configurationId: configuration.id,
			modelId: "gpt-5.4-mini",
			baseURL: "https://should-not-persist.example/v1",
			providerPayload: { authorization: "Bearer secret" },
		});

		await vi.waitFor(() => {
			expect(appStore.save).toHaveBeenCalledTimes(2);
		});
		expect(appStore.state.state).toMatchObject({
			titleTaskModel: {
				configurationId: configuration.id,
				modelId: "gpt-5.4-mini",
			},
		});
		const serialized = JSON.stringify(appStore.state);
		expect(serialized).not.toContain("secret-key-that-must-not-persist");
		expect(serialized).not.toContain("should-not-persist");
		expect(serialized).not.toContain("Bearer secret");
	});
});
