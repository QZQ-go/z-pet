import { describe, expect, test, it, vi } from "vitest";

import {
	AI_SETTINGS_APP_STORE_PATH,
	type AiSettingsAppStoreLike,
	createTauriAppScopedAiSettingsStore,
	createStoredAiSettingsState,
} from "./ai-settings-persistence";
import { AI_SETTINGS_KEY, createMemoryAiSettingsStore } from "./ai-settings-store";
import { createIntentAiCredentialStore, type AiCredentialIntentDriver } from "./ai-credential-store";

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
	test("rolls back a failed backup replacement without publishing imported settings", async () => {
		const previous = createStoredAiSettingsState(createMemoryAiSettingsStore({
			configurations: [{ id: "existing", providerId: "openai", modelId: "original-model" }],
		}));
		const replacement = createStoredAiSettingsState(createMemoryAiSettingsStore({
			configurations: [...previous.configurations, { id: "imported", providerId: "anthropic", modelId: "imported-model" }],
		}));
		const appStore = createAppStoreStub({ state: previous });
		let persisted = previous;
		appStore.save = vi.fn()
			.mockRejectedValueOnce(new Error("disk full"))
			.mockImplementation(async () => { persisted = structuredClone(appStore.state.state) as typeof previous; });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
		const listener = vi.fn();
		const unsubscribe = store.subscribe!(listener);

		await expect(store.replaceState!(replacement, previous)).rejects.toThrow("could not be saved");

		expect(createStoredAiSettingsState(store)).toEqual(previous);
		expect(appStore.state.state).toEqual(previous);
		expect(persisted).toEqual(previous);
		expect(listener).not.toHaveBeenCalled();
		expect(appStore.save).toHaveBeenCalledTimes(2);
		await store.replaceState!(replacement, previous);
		expect(createStoredAiSettingsState(store)).toEqual(replacement);
		expect(persisted).toEqual(replacement);
		expect(listener).toHaveBeenCalledTimes(1);
		unsubscribe();
	});

	test("rejects a stale expected state and preserves another window's connection changes", async () => {
		const initial = createStoredAiSettingsState(createMemoryAiSettingsStore({
			configurations: [{ id: "existing", providerId: "openai", modelId: "original-model" }],
		}));
		const appStore = createAppStoreStub({ state: initial });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
		const expected = createStoredAiSettingsState(store);
		const external = createStoredAiSettingsState(createMemoryAiSettingsStore({
			...initial,
			configurations: [...initial.configurations, { id: "other-window", providerId: "anthropic", modelId: "remote-model" }],
		}));
		appStore.state.state = external;
		const replacement = createStoredAiSettingsState(createMemoryAiSettingsStore({
			...initial,
			configurations: [...initial.configurations, { id: "imported", providerId: "gemini", modelId: "import-model" }],
		}));

		await expect(store.replaceState!(replacement, expected)).rejects.toThrow("changed during backup import");

		expect(appStore.state.state).toEqual(external);
		expect(appStore.save).not.toHaveBeenCalled();
		await store.refresh!();
		expect(createStoredAiSettingsState(store)).toEqual(external);
	});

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

	test("flush awaits queued writes and reports the latest disk failure", async () => {
		const appStore = createAppStoreStub();
		appStore.save = vi.fn()
			.mockRejectedValueOnce(new Error("disk full"))
			.mockImplementation(async () => undefined);
		const store = await createTauriAppScopedAiSettingsStore({
			loadStore: async () => appStore,
		});

		await expect(store.flush!()).resolves.toBeUndefined();

		store.saveConfiguration({ providerId: "openai", modelId: "flush-model" });
		await expect(store.flush!()).rejects.toThrow("disk full");

		store.saveConfiguration({ providerId: "openai", modelId: "flush-model-retry" });
		await expect(store.flush!()).resolves.toBeUndefined();
		expect(appStore.save).toHaveBeenCalledTimes(2);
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

describe('chat configuration lifecycle persistence', () => {
  it('does not resurrect deleted app settings from legacy defaults', async () => {
    const legacyStorage = createStorageStub();
    legacyStorage.setItem(AI_SETTINGS_KEY, JSON.stringify({ providerId: 'openai', modelId: 'legacy-model' }));
    const store = await createTauriAppScopedAiSettingsStore({
      legacyStorage,
      loadStore: async () => createAppStoreStub({ state: { activeConfigurationId: null, configurations: [] } }),
    });
    expect(store.getActiveConfigurationId()).toBeNull();
    expect(store.getConfigurations()).toEqual([]);
  });

  it('preserves deactivation when migrating a legacy configuration', async () => {
    const legacyStorage = createStorageStub();
    legacyStorage.setItem(AI_SETTINGS_KEY, JSON.stringify({ activeConfigurationId: null, configurations: [{ providerId: 'openai', modelId: 'saved' }] }));
    const store = await createTauriAppScopedAiSettingsStore({ legacyStorage, loadStore: async () => createAppStoreStub() });
    expect(store.getActiveConfigurationId()).toBeNull();
    expect(store.getConfigurations()).toHaveLength(1);
  });

  it('refreshes another window’s settings and releases its subscription', async () => {
    let changed: ((value: unknown) => void) | undefined;
    const stop = vi.fn();
    const appStore = createAppStoreStub();
    appStore.onKeyChange = async <T>(_key: string, listener: (value: T | undefined) => void) => { changed = (value) => listener(value as T); return stop; };
    const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
    const listener = vi.fn();
    const unsubscribe = store.subscribe!(listener);
    changed?.({ providerId: 'openai', modelId: 'new-model' });
    expect(store.getSnapshot().modelId).toBe('new-model');
    appStore.state.state = { activeConfigurationId: null, configurations: [] };
    await store.refresh!();
    expect(store.getActiveConfigurationId()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

describe("independent model choices and historical connection tests", () => {
  test("keeps empty and disabled model pools consistent across windows and cold starts", async () => {
    const appStore = createAppStoreStub();
    const firstWindow = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
    const original = firstWindow.saveConfiguration({ providerId: "openai", modelId: "only" });
    await firstWindow.flush!();
    const secondWindow = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
    firstWindow.saveConfiguration({ ...original, models: original.models.map((model) => ({ ...model, enabled: false })) });
    await firstWindow.flush!();
    await secondWindow.refresh!();
    expect(secondWindow.getConfigurations()[0].models).toMatchObject([{ id: "only", added: true, enabled: false }]);
    expect(secondWindow.getLastUsedModel()).toBeNull();
    secondWindow.saveConfiguration({ ...secondWindow.getConfigurations()[0], models: [] });
    await secondWindow.flush!();
    await firstWindow.refresh!();
    expect(firstWindow.getConfigurations()[0]).toMatchObject({ id: original.id, credentialRef: original.credentialRef, models: [], modelIds: [] });
    const restarted = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
    expect(restarted.getConfigurations()[0].models).toEqual([]);
    expect(restarted.getLastUsedModel()).toBeNull();
    expect(restarted.hasExplicitModelSelection()).toBe(true);
  });

  test("round trips default, last-used and sanitized test results without activation", async () => {
    const appStore = createAppStoreStub();
    const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
    const first = store.saveConfiguration({ providerId: "openai", modelId: "first" });
    const second = store.saveConfiguration({ providerId: "anthropic", modelId: "second" });
    store.setDefaultChatModel({ configurationId: first.id, modelId: "first" });
    store.setLastUsedModel({ configurationId: second.id, modelId: "second" });
    expect(store.recordConnectionTest(first.id, {
      modelId: "first", ok: true, testedAt: "2026-09-16T06:00:00Z",
    }, first.testRevision)).toBe(true);
    await store.refresh!();
    const reloaded = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
    expect(reloaded.getDefaultChatModel()).toEqual({ configurationId: first.id, modelId: "first" });
    expect(reloaded.getLastUsedModel()).toEqual({ configurationId: second.id, modelId: "second" });
    expect(reloaded.getConfigurations()[0].connectionTest).toEqual({ modelId: "first", ok: true, testedAt: "2026-09-16T06:00:00.000Z" });
    expect(appStore.state.state).not.toHaveProperty("activeConfigurationId");
    const saved = reloaded.saveConfiguration(reloaded.getConfigurations()[0], { invalidateTests: true });
    expect(reloaded.recordConnectionTest(first.id, { modelId: "first", ok: true, testedAt: "2026-09-16T06:01:00Z" }, first.testRevision)).toBe(false);
    expect(saved.testRevision).toBeGreaterThan(first.testRevision);
    await reloaded.refresh!();
    expect(reloaded.getConfigurations()[0].connectionTest).toBeUndefined();
    expect(reloaded.getLastUsedModel()).toEqual({ configurationId: second.id, modelId: "second" });
  });
});

describe("console-to-chat cross-window consistency (ZP-2026-0084)", () => {
  it("lets a chat window read the exact connection, credentialRef and model the console saved", async () => {
    // 控制台窗口：保存连接 → 写凭据 → flush 落盘（与 ai-settings-configuration-save-flow 同序）。
    const appStore = createAppStoreStub();
    const consoleStore = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
    const saved = consoleStore.saveConfiguration({
      providerId: "openai",
      serviceName: "Work endpoint",
      modelId: "gpt-4o-mini",
      modelIds: ["gpt-4o-mini"],
      baseURL: "https://api.example.com/v1",
    });
    await consoleStore.flush?.();

    // 聊天窗口：稍后打开，从同一 canonical 文件解析出同一条连接。
    const chatStore = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
    const chatConfiguration = chatStore
      .getConfigurations()
      .find((configuration) => configuration.id === saved.id);
    expect(chatConfiguration).toBeDefined();
    expect(chatConfiguration?.credentialRef).toBe(saved.credentialRef);
    expect(chatConfiguration?.providerId).toBe("openai");
    expect(chatConfiguration?.modelIds).toEqual(["gpt-4o-mini"]);
  });

  it("lets a chat credential store refresh read the key the console window persisted", async () => {
    // ZP-2026-0085：intent 语义——控制台单项保存后，聊天窗口 refresh 只同步
    // ref 存在性；发起请求前经 resolveCredential 按需取单个明文。
    const refs: import("./ai-credential-store").AiCredentialStoreRef[] = [];
    const resolvedValues: Record<string, string | undefined> = {};
    const driver: AiCredentialIntentDriver = {
      async listRefs() {
        return [...refs];
      },
      async resolveCredential(query) {
        return query.credentialRef ? resolvedValues[query.credentialRef] : undefined;
      },
      async saveCredential(credentialRef, key) {
        refs.push(credentialRef);
        resolvedValues[credentialRef] = key;
      },
      async deleteCredential(credentialRef) {
        const index = refs.indexOf(credentialRef);
        if (index >= 0) refs.splice(index, 1);
        delete resolvedValues[credentialRef];
      },
    };
    const consoleCredentialStore = await createIntentAiCredentialStore(driver);
    // 聊天窗口 bootstrap 早于控制台保存：初始 refs 为空。
    const chatRefs: import("./ai-credential-store").AiCredentialStoreRef[] = [];
    const chatCredentialStore = await createIntentAiCredentialStore({
      ...driver,
      listRefs: async () => [...chatRefs],
      resolveCredential: async (query) => (query.credentialRef ? resolvedValues[query.credentialRef] : undefined),
    });

    await consoleCredentialStore.setCredential("ai-connection:work", "work-key");
    chatRefs.push("ai-connection:work");
    await chatCredentialStore.refresh?.();

    expect(chatCredentialStore.getCredentialStatus("ai-connection:work").status).toBe("configured");
    await expect(chatCredentialStore.resolveCredential?.({
      providerId: "openai",
      credentialRef: "ai-connection:work",
    })).resolves.toBe("work-key");
  });
});
