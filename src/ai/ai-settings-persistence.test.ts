import { describe, expect, test, it, vi } from "vitest";

import {
	type AiSettingsAppStoreLike,
	createTauriAppScopedAiSettingsStore,
	createStoredAiSettingsState,
	mergeAiSettingsStates,
} from "./ai-settings-persistence";
import { AI_SETTINGS_FILE_MISSING, createNativeAiSettingsStore } from "./ai-settings-store-loader";
import { AI_SETTINGS_KEY, createMemoryAiSettingsStore } from "./ai-settings-store";
import { createIntentAiCredentialStore, createMemoryAiCredentialStore, type AiCredentialIntentDriver } from "./ai-credential-store";
import { bootstrapAiPersistence } from "./ai-persistence-bootstrap";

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

describe("strict canonical settings reads", () => {
	const missingFile = AI_SETTINGS_FILE_MISSING;

	test.each([
		"Permission denied (os error 13)",
		"Access is denied. (os error 5)",
		"Is a directory (os error 21)",
		"Failed to deserialize store. expected value at line 1 column 1",
		"Failed to deserialize store. bad value (os error 2)",
		"store.reload not allowed",
		"file not found",
		"No such file or directory (os error 2) trailing text",
		"The system cannot find the path specified. (os error 3)",
		{ code: "ENOENT", message: "No such file or directory (os error 2)" },
	])("rejects an unreadable canonical instead of accepting plugin-load's empty cache: %j", async (failure) => {
		const appStore = createAppStoreStub();
		appStore.reload = vi.fn().mockRejectedValue(failure);
		const legacyStorage = { getItem: vi.fn(() => JSON.stringify({ providerId: "openai", modelId: "legacy" })), setItem: vi.fn() };
		const onLoadStage = vi.fn();
		await expect(createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore, legacyStorage, onLoadStage }))
			.rejects.toBe(failure);
		expect(onLoadStage).toHaveBeenLastCalledWith("settings-file-reload");
		expect(legacyStorage.getItem).not.toHaveBeenCalled();
		expect(appStore.save).not.toHaveBeenCalled();
	});

	test("accepts a genuinely missing first file and persists the first save", async () => {
		const appStore = createAppStoreStub();
		let file: Record<string, unknown> | undefined;
		appStore.reload = vi.fn(async () => { if (!file) throw missingFile; });
		appStore.save = vi.fn(async () => { file = structuredClone(appStore.state); });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
		expect(store.getConfigurations()).toEqual([]);
		expect(appStore.save).not.toHaveBeenCalled();
		await store.refresh!();
		const saved = store.saveConfiguration({ providerId: "openai", modelId: "first-model" });
		await expect(store.flush!()).resolves.toBeUndefined();
		expect(readStoredState(file?.state).configurations[0]).toMatchObject({ id: saved.id, modelId: "first-model" });
		expect(appStore.save).toHaveBeenCalledTimes(1);
		appStore.reload = vi.fn().mockRejectedValue(missingFile);
		await expect(store.refresh!()).rejects.toBe(missingFile);
	});

	test("rejects a missing file when plugin-load returned an older cached configuration", async () => {
		const appStore = createAppStoreStub({ state: { providerId: "openai", modelId: "cached-model" } });
		appStore.reload = vi.fn().mockRejectedValue(missingFile);
		await expect(createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore })).rejects.toBe(missingFile);
		expect(appStore.save).not.toHaveBeenCalled();
	});

	test.each(["Permission denied (os error 13)", "Is a directory (os error 21)", "Failed to deserialize store. expected value at line 1 column 1"])(
		"bootstrap degrades on native read failure and retries after repair: %s", async (failure) => {
			const appStore = createAppStoreStub();
			appStore.reload = vi.fn().mockRejectedValue(failure);
			const bootstrap = bootstrapAiPersistence({
				isTauri: () => true,
				createCanonicalStores: () => ({
					settings: createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore }),
					credentials: Promise.resolve(createMemoryAiCredentialStore()),
				}),
			});
			await expect(bootstrap.whenSettled()).resolves.toMatchObject({ status: "degraded", reason: "load-failed" });
			appStore.reload = vi.fn(async () => { appStore.state.state = createConnectionState([connectionSeed("repaired")]); });
			bootstrap.retry();
			const ready = await bootstrap.whenReady();
			expect(ready.aiSettingsStore.getConfigurations()[0].id).toBe("repaired");
			expect(appStore.save).not.toHaveBeenCalled();
		},
	);

	test("retries a failed first save without treating the dirty plugin cache as persisted", async () => {
		const appStore = createAppStoreStub();
		appStore.reload = vi.fn().mockRejectedValue(missingFile);
		appStore.save = vi.fn().mockRejectedValueOnce("Permission denied (os error 13)").mockResolvedValue(undefined);
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
		const saved = store.saveConfiguration({ providerId: "openai", modelId: "first-attempt" });
		await expect(store.flush!()).rejects.toBe("Permission denied (os error 13)");
		store.saveConfiguration({ ...saved, modelId: "retry-model" });
		await expect(store.flush!()).resolves.toBeUndefined();
		expect(readStoredState(appStore.state.state).configurations[0].modelId).toBe("retry-model");
		expect(appStore.save).toHaveBeenCalledTimes(2);
	});

	test("reads current disk data before accepting a stale plugin cache", async () => {
		const harness = createPluginStoreStub({ state: createConnectionState([connectionSeed("cached")]) });
		harness.writeExternally({ state: createConnectionState([connectionSeed("current")]) });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		expect(store.getConfigurations().map((configuration) => configuration.id)).toEqual(["current"]);
		expect(harness.saveCount).toBe(0);
	});

	test("does not overwrite settings after a failed refresh or prewrite read, then retries", async () => {
		const harness = createPluginStoreStub({ state: createConnectionState([connectionSeed("existing")]) });
		const reload = harness.store.reload!;
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		const initial = structuredClone(harness.file);
		const failure = "Permission denied (os error 13)";
		harness.store.reload = vi.fn().mockRejectedValue(failure);
		await expect(store.refresh!()).rejects.toBe(failure);
		expect(store.getConfigurations()[0].modelId).toBe("original-model");
		const draft = { ...store.getConfigurations()[0], modelId: "retry-model" };
		store.saveConfiguration(draft);
		await expect(store.flush!()).rejects.toBe(failure);
		expect(harness.file).toEqual(initial);
		expect(harness.saveCount).toBe(0);
		harness.store.reload = reload;
		store.saveConfiguration(draft);
		await expect(store.flush!()).resolves.toBeUndefined();
		expect(readStoredState(harness.file.state).configurations[0].modelId).toBe("retry-model");
	});
});

describe("AI settings app-scoped persistence", () => {
	test("keeps the image-understanding route when chat switches its last-used model", async () => {
		const initialStore = createMemoryAiSettingsStore();
		const text = initialStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "Text",
			modelId: "text-model",
			apiFormat: "openai-chat-completions",
			models: [{ id: "text-model", enabled: true, source: "manual", supportsVision: false }],
		});
		const vision = initialStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "Vision",
			modelId: "vision-model",
			apiFormat: "openai-chat-completions",
			models: [{ id: "vision-model", enabled: true, source: "manual", supportsVision: true }],
		});
		const imageRoute = { configurationId: vision.id, modelId: "vision-model" };
		initialStore.setImageUnderstandingModel(imageRoute);
		initialStore.setLastUsedModel(imageRoute);
		const appStore = createAppStoreStub({ state: createStoredAiSettingsState(initialStore) });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });

		store.setLastUsedModel({ configurationId: text.id, modelId: "text-model" });
		await store.flush!();

		expect(store.getImageUnderstandingModel()).toEqual(imageRoute);
		expect(readStoredState(appStore.state.state).imageUnderstandingModel).toEqual(imageRoute);
		const reopened = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
		expect(reopened.getImageUnderstandingModel()).toEqual(imageRoute);
	});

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
		expect(appStore.save).toHaveBeenCalledTimes(1);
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

		expect(loadStore).toHaveBeenCalledOnce();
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

	test("a successful refresh adopts canonical state and clears the previous save error", async () => {
		const harness = createPluginStoreStub({ state: createConnectionState([connectionSeed("existing")]) });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		const save = harness.store.save.bind(harness.store);
		harness.store.save = vi.fn().mockRejectedValueOnce("settings-write-commit-permission-denied").mockImplementation(save);

		store.saveConfiguration({ ...store.getConfigurations()[0], modelId: "unsaved-model" });
		await expect(store.flush!()).rejects.toBe("settings-write-commit-permission-denied");
		expect(store.getConfigurations()[0].modelId).toBe("unsaved-model");

		await store.refresh!();
		expect(store.getConfigurations()[0].modelId).toBe("original-model");
		await expect(store.flush!()).resolves.toBeUndefined();
		expect(harness.saveCount).toBe(0);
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
    let changed: (() => void) | undefined;
    const stop = vi.fn();
    const appStore = createAppStoreStub();
    appStore.onFileChange = async (listener) => { changed = listener; return stop; };
    const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
    const listener = vi.fn();
    const unsubscribe = store.subscribe!(listener);
    appStore.state.state = { providerId: 'openai', modelId: 'new-model' };
    changed?.();
    await vi.waitFor(() => expect(store.getSnapshot().modelId).toBe('new-model'));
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

  it("lets a chat credential store refresh only ref presence, never the plaintext", async () => {
    // ZP-2026-0165：intent 语义——控制台单项保存后，聊天窗口 refresh 只同步
    // ref 存在性；需要凭据的请求由原生侧读取，renderer 没有解析明文的入口。
    const refs: import("./ai-credential-store").AiCredentialStoreRef[] = [];
    const driver: AiCredentialIntentDriver = {
      async listRefs() {
        return [...refs];
      },
      async saveCredential(credentialRef) {
        refs.push(credentialRef);
      },
      async deleteCredential(credentialRef) {
        const index = refs.indexOf(credentialRef);
        if (index >= 0) refs.splice(index, 1);
      },
    };
    const consoleCredentialStore = await createIntentAiCredentialStore(driver);
    // 聊天窗口 bootstrap 早于控制台保存：初始 refs 为空。
    const chatRefs: import("./ai-credential-store").AiCredentialStoreRef[] = [];
    const chatCredentialStore = await createIntentAiCredentialStore({
      ...driver,
      listRefs: async () => [...chatRefs],
    });

    await consoleCredentialStore.setCredential("ai-connection:work", "work-key");
    chatRefs.push("ai-connection:work");
    await chatCredentialStore.refresh?.();

    expect(chatCredentialStore.getCredentialStatus("ai-connection:work").status).toBe("configured");
    expect(chatCredentialStore.getCredential("ai-connection:work")).toBeUndefined();
    expect("resolveCredential" in chatCredentialStore).toBe(false);
  });
});

/**
 * ZP-2026-0139：模拟 @tauri-apps/plugin-store 的真实语义——cache 是权威内存快照、
 * `save()` 用整个 cache 覆盖写文件、`reload()` 用文件内容替换 cache、文件只在
 * 创建 store 时读过一次。生产事故正是"外部写文件 + 应用 cache 里没有该 key +
 * 一次 save"三者叠加。
 */
function createPluginStoreStub(seed: Record<string, unknown> = {}) {
	let file: Record<string, unknown> = structuredClone(seed);
	let cache: Record<string, unknown> = structuredClone(seed);
	let saveCount = 0;
	const store: AiSettingsAppStoreLike = {
		async get<T>(key: string): Promise<T | undefined> {
			return structuredClone(cache[key]) as T | undefined;
		},
		async set(key: string, value: unknown): Promise<void> {
			cache[key] = structuredClone(value);
		},
		async save(): Promise<void> {
			saveCount += 1;
			file = structuredClone(cache);
		},
		async reload(): Promise<void> {
			cache = structuredClone(file);
		},
	};

	return {
		store,
		get file() {
			return file;
		},
		get saveCount() {
			return saveCount;
		},
		/** 模拟 Agent / 运维脚本在应用运行时直接写文件（应用内存无感知）。 */
		writeExternally(values: Record<string, unknown>) {
			file = structuredClone(values);
		},
	};
}

function createConnectionState(configurations: Array<Record<string, unknown>>) {
	return createStoredAiSettingsState(createMemoryAiSettingsStore({ configurations }));
}

/**
 * 现代连接靠 credentialRef 保持身份；没有它时 sanitize 会按服务参数重算 id，
 * 测试里要的是稳定的 id，所以 seed 一律带上 `ai-connection:<id>`。
 */
function connectionSeed(id: string, overrides: Record<string, unknown> = {}) {
	return {
		id,
		providerId: "openai",
		serviceName: "OpenAI",
		modelId: "original-model",
		...overrides,
		credentialRef: `ai-connection:${id}`,
	};
}

function readStoredState(value: unknown) {
	return createStoredAiSettingsState(createMemoryAiSettingsStore(value));
}

describe("AI settings external write acceptance (ZP-2026-0139)", () => {
	test("migrates a ready recent model ahead of an enabled legacy default with a missing key", async () => {
		const settings = {
			configurations: [
				connectionSeed("original", { modelId: "original" }),
				connectionSeed("fixed", { modelId: "fixed" }),
				connectionSeed("recent", { modelId: "recent" }),
			],
			defaultChatModel: { configurationId: "fixed", modelId: "fixed" },
			lastUsedModel: { configurationId: "recent", modelId: "recent" },
		};
		const appStore = createAppStoreStub({ state: settings });
		const readCredentialStatus = vi.fn(async ({ modelId }: { modelId: string }) =>
			modelId === "fixed" ? "missing" as const : "available" as const);
		const options = { loadStore: async () => appStore, readCredentialStatus };
		const migrated = await createTauriAppScopedAiSettingsStore(options);
		expect(migrated.getModelPoolOrder().map(({ modelId }) => modelId)).toEqual(["recent", "original", "fixed"]);
		expect(readCredentialStatus.mock.calls.map(([route]) => route.modelId)).toEqual(["fixed", "recent"]);
		const reopened = await createTauriAppScopedAiSettingsStore(options);
		expect(reopened.getModelPoolOrder()).toEqual(migrated.getModelPoolOrder());
		expect(readCredentialStatus).toHaveBeenCalledTimes(2);
	});

	test("merges a local pool reorder with external model additions and deletions", () => {
		const baseline = createMemoryAiSettingsStore({ configurations: [
			connectionSeed("one", { modelId: "one-a", modelIds: ["one-a", "one-b"] }),
			connectionSeed("two", { modelId: "two-a" }),
		] });
		const pendingStore = createMemoryAiSettingsStore(createStoredAiSettingsState(baseline));
		const initialOrder = pendingStore.getModelPoolOrder();
		pendingStore.setModelPoolOrder([initialOrder[2], initialOrder[0], initialOrder[1]]);
		const diskStore = createMemoryAiSettingsStore({ configurations: [
			connectionSeed("one", { modelId: "one-a", modelIds: ["one-a"] }),
			connectionSeed("two", { modelId: "two-a" }),
			connectionSeed("external", { modelId: "external-a" }),
		] });
		const merged = mergeAiSettingsStates(
			createStoredAiSettingsState(baseline),
			createStoredAiSettingsState(pendingStore),
			createStoredAiSettingsState(diskStore),
		);
		expect(merged.modelPoolOrder).toEqual([
			initialOrder[2], initialOrder[0],
			{ configurationId: "external", modelId: "external-a" },
		]);
		expect(merged.configurations.map(({ id }) => id)).toEqual(["one", "two", "external"]);
	});

	function pauseFirstSave(appStore: AiSettingsAppStoreLike) {
		const save = appStore.save.bind(appStore);
		let release!: () => void;
		let entered!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const started = new Promise<void>((resolve) => { entered = resolve; });
		let first = true;
		appStore.save = async () => {
			if (first) {
				first = false;
				entered();
				await gate;
			}
			await save();
		};
		return { started, release };
	}

	test("does not resurrect a queued deletion when an earlier asynchronous save completes", async () => {
		const harness = createPluginStoreStub({ state: createConnectionState([
			connectionSeed("first"), connectionSeed("second"), connectionSeed("third"),
		]) });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		const gate = pauseFirstSave(harness.store);
		store.deleteConfiguration("first");
		await gate.started;
		const firstWrite = store.flush!();
		store.deleteConfiguration("second");
		gate.release();
		await firstWrite;
		const afterEarlierWrite = store.getConfigurations().map((configuration) => configuration.id);
		store.deleteConfiguration("third");
		await store.flush!();
		expect(afterEarlierWrite).toEqual(["third"]);
		expect(store.getConfigurations()).toEqual([]);
		expect(readStoredState(harness.file.state).configurations).toEqual([]);
		const reopened = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		expect(reopened.getConfigurations()).toEqual([]);
	});

	test("keeps queued local additions edits deletions and selections while accepting an external addition", async () => {
		const initial = [connectionSeed("edited"), connectionSeed("deleted")];
		const harness = createPluginStoreStub({ state: createConnectionState(initial) });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		harness.writeExternally({ state: createConnectionState([...initial, connectionSeed("external")]), firstRunSetup: { status: "deferred" } });
		const gate = pauseFirstSave(harness.store);
		store.saveConfiguration({ ...store.getConfigurations()[0], modelId: "first-edit" });
		await gate.started;
		store.saveConfiguration({ ...store.getConfigurations()[0], modelId: "latest-edit" });
		const added = store.saveConfiguration(connectionSeed("added", { modelId: "added-model" }));
		store.deleteConfiguration("deleted");
		store.setDefaultChatModel({ configurationId: added.id, modelId: "added-model" });
		store.setLastUsedModel({ configurationId: added.id, modelId: "added-model" });
		gate.release();
		await store.flush!();
		const written = readStoredState(harness.file.state);
		expect(written.configurations.map((configuration) => configuration.id).sort()).toEqual(["added", "edited", "external"]);
		expect(written.configurations.find((configuration) => configuration.id === "edited")?.modelId).toBe("latest-edit");
		expect(written.defaultChatModel).toEqual({ configurationId: added.id, modelId: "added-model" });
		expect(written.lastUsedModel).toEqual(written.defaultChatModel);
		expect(createStoredAiSettingsState(store)).toEqual(written);
		expect(harness.file.firstRunSetup).toEqual({ status: "deferred" });
	});

	test("keeps an externally written connection when the app saves an unrelated one", async () => {
		const harness = createPluginStoreStub({ firstRunSetup: { status: "deferred" } });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		// 事故复现：应用启动时文件里没有 state，外部（Agent）随后写入连接。
		const external = createConnectionState([connectionSeed("agent-connection", {
			providerId: "openai-compatible",
			serviceName: "DeepSeek",
			modelId: "deepseek-flash",
			apiFormat: "openai-chat-completions",
			baseURL: "https://api.deepseek.com",
		})]);
		harness.writeExternally({ firstRunSetup: { status: "deferred" }, state: external });

		const local = store.saveConfiguration({ providerId: "gemini", modelId: "gemini-2.5-flash" });
		await store.flush!();

		const written = readStoredState(harness.file.state);
		expect(written.configurations.map((configuration) => configuration.id).sort())
			.toEqual([local.id, "agent-connection"].sort());
		expect(harness.file.firstRunSetup).toEqual({ status: "deferred" });
		expect(store.getConfigurations().map((configuration) => configuration.id))
			.toContain("agent-connection");
	});

	test("merges an external connection into the same write as a local edit", async () => {
		const initial = createConnectionState([connectionSeed("existing")]);
		const harness = createPluginStoreStub({ state: initial });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		harness.writeExternally({
			state: createConnectionState([
				connectionSeed("existing"),
				connectionSeed("agent-connection", {
					providerId: "anthropic",
					serviceName: "Anthropic",
					modelId: "claude-sonnet-4-5",
				}),
			]),
		});

		store.saveConfiguration({ id: "existing", providerId: "openai", serviceName: "OpenAI", modelId: "edited-model" });
		await store.flush!();

		const written = readStoredState(harness.file.state);
		expect(written.configurations.map((configuration) => configuration.id).sort())
			.toEqual(["agent-connection", "existing"]);
		expect(written.configurations.find((configuration) => configuration.id === "existing")?.modelId)
			.toBe("edited-model");
	});

	test.each(["rename", "manual profile", "delete", "unrelated connection"] as const)(
		"merges a catalog reasoning refresh with an external %s",
		async (externalChange) => {
			const existing = connectionSeed("existing", { servicePresetId: "openai" });
			const harness = createPluginStoreStub({ state: createConnectionState([existing]) });
			const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
			const catalogProfile = {
				source: "catalog", capability: "supported", control: "effort", modelId: "original-model",
				servicePresetId: "openai", endpointProfile: "openai-api", apiFormat: "openai-responses",
				baseURL: "https://api.openai.com/v1", thinkingLevelMap: { high: "high" },
			} as const;
			const manualProfile = {
				...catalogProfile, source: "manual",
				requestMapping: { intensity: { path: "reasoning.effort", values: { high: "advanced" } } },
			};
			const diskConnections = {
				rename: [{ ...existing, serviceName: "External service name" }],
				"manual profile": [{ ...existing, models: [
					{ id: "original-model", enabled: true, source: "manual", reasoningProfile: manualProfile },
				] }],
				delete: [],
				"unrelated connection": [existing, connectionSeed("external")],
			}[externalChange];
			harness.writeExternally({ state: createConnectionState(diskConnections) });

			const local = store.getConfigurations()[0];
			expect(store.refreshCatalogReasoningProfiles!(local, new Map([["original-model", catalogProfile]]))).toBe(true);
			expect(store.getConfigurations()[0].testRevision).toBe(local.testRevision);
			await store.flush!();

			const persisted = readStoredState(harness.file.state);
			if (externalChange === "unrelated connection") {
				expect(persisted.configurations.map((configuration) => configuration.id)).toEqual(["existing", "external"]);
				expect(persisted.configurations[0].models[0].reasoningProfile).toEqual(catalogProfile);
				expect(persisted.lastUsedModel).toBeNull();
				expect(persisted.modelSelectionInitialized).toBe(false);
			} else {
				expect(persisted).toEqual(createConnectionState(diskConnections));
			}
			expect(createStoredAiSettingsState(store)).toEqual(persisted);
		},
	);

	test("adopts an external deletion of a connection the app did not touch", async () => {
		const initial = createConnectionState([
			connectionSeed("kept"),
			connectionSeed("removed-externally", { providerId: "anthropic", serviceName: "Anthropic" }),
		]);
		const harness = createPluginStoreStub({ state: initial });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		harness.writeExternally({ state: createConnectionState([connectionSeed("kept")]) });

		const added = store.saveConfiguration({ providerId: "gemini", modelId: "gemini-2.5-flash" });
		await store.flush!();

		const ids = readStoredState(harness.file.state).configurations.map((configuration) => configuration.id);
		expect(ids).toContain(added.id);
		expect(ids).toContain("kept");
		expect(ids).not.toContain("removed-externally");
	});

	test("keeps a connection the app is editing even when an external writer removed it", async () => {
		const initial = createConnectionState([connectionSeed("existing")]);
		const harness = createPluginStoreStub({ state: initial });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		harness.writeExternally({ state: createConnectionState([]) });

		store.saveConfiguration({ id: "existing", providerId: "openai", serviceName: "OpenAI", modelId: "edited-model" });
		await store.flush!();

		const written = readStoredState(harness.file.state);
		expect(written.configurations.map((configuration) => configuration.id)).toEqual(["existing"]);
		expect(written.configurations[0]?.modelId).toBe("edited-model");
	});

	test("refresh accepts an external write without restarting the app", async () => {
		const harness = createPluginStoreStub();
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		harness.writeExternally({
			state: createConnectionState([connectionSeed("agent-connection", {
				providerId: "openai-compatible",
				serviceName: "DeepSeek",
				modelId: "deepseek-flash",
				apiFormat: "openai-chat-completions",
				baseURL: "https://api.deepseek.com",
			})]),
		});

		await store.refresh!();

		expect(store.getConfigurations().map((configuration) => configuration.id)).toEqual(["agent-connection"]);
	});
});

describe("AI settings save queue rebasing (ZP-2026-0151 A1)", () => {
	/**
	 * 定向交错控制：前 count 次 `save()` 各自停在独立闸门上，测试得以在精确的
	 * 写入间隙观察内存与磁盘，不靠任意 sleep 碰概率。
	 */
	function deferSaves(appStore: AiSettingsAppStoreLike, count: number) {
		const save = appStore.save.bind(appStore);
		const gates = Array.from({ length: count }, () => {
			let release!: () => void;
			let entered!: () => void;
			return {
				started: new Promise<void>((resolve) => { entered = resolve; }),
				gate: new Promise<void>((resolve) => { release = resolve; }),
				release: () => { release(); },
				enter: () => { entered(); },
			};
		});
		let calls = 0;
		appStore.save = async () => {
			const gate = gates[calls];
			calls += 1;
			gate?.enter();
			await gate?.gate;
			await save();
		};
		return gates;
	}

	test("keeps an externally added connection through back-to-back saves and a title model change", async () => {
		const harness = createPluginStoreStub({ state: createConnectionState([connectionSeed("existing")]) });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		// 外部磁盘（Agent / 其它窗口）在应用启动后新增连接 B。
		harness.writeExternally({
			state: createConnectionState([connectionSeed("existing"), connectionSeed("external-b")]),
		});

		// 同一 tick 连续两个持久化动作：保存连接 A、修改标题模型。
		const local = store.saveConfiguration(connectionSeed("local-a", {
			modelId: "local-a-model",
			models: [{ id: "local-a-model", enabled: true, source: "manual" }],
		}));
		store.setTitleTaskModel({ configurationId: local.id, modelId: "local-a-model" });
		await store.flush!();

		const written = readStoredState(harness.file.state);
		expect(written.configurations.map((configuration) => configuration.id).sort())
			.toEqual(["existing", "external-b", "local-a"]);
		expect(written.titleTaskModel).toEqual({ configurationId: local.id, modelId: "local-a-model" });
		expect(createStoredAiSettingsState(store)).toEqual(written);
	});

	test("a parked earlier save cannot erase a later local addition from memory or the following disk write", async () => {
		const harness = createPluginStoreStub({ state: createConnectionState([connectionSeed("existing")]) });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		const [saveA, saveB] = deferSaves(harness.store, 2);

		const local = store.saveConfiguration(connectionSeed("local-a", {
			modelId: "a-model",
			models: [{ id: "a-model", enabled: true, source: "manual" }],
		}));
		await saveA.started;
		// 保存 A 挂起期间本地新增 B，其写入排在 A 之后。
		store.saveConfiguration(connectionSeed("local-b", {
			modelId: "b-model",
			models: [{ id: "b-model", enabled: true, source: "manual" }],
		}));
		saveA.release();
		await saveB.started;
		// 旧保存完成只能确认对应版本：B 不能从内存消失。
		const memoryAfterEarlierSave = store.getConfigurations().map((configuration) => configuration.id);
		// 挂起中的下一项写盘期间再执行本地 setter，随后排空队列。
		store.setTitleTaskModel({ configurationId: local.id, modelId: "a-model" });
		saveB.release();
		await store.flush!();

		expect(memoryAfterEarlierSave).toEqual(["existing", local.id, "local-b"]);
		const written = readStoredState(harness.file.state);
		expect(written.configurations.map((configuration) => configuration.id).sort())
			.toEqual(["existing", "local-a", "local-b"]);
		expect(written.titleTaskModel).toEqual({ configurationId: local.id, modelId: "a-model" });
		expect(createStoredAiSettingsState(store)).toEqual(written);
	});

	test("a parked earlier save honors an explicit deletion while merging an external addition", async () => {
		const harness = createPluginStoreStub({ state: createConnectionState([
			connectionSeed("keep"), connectionSeed("doomed"),
		]) });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		// 外部磁盘新增连接（在本次保存的磁盘重读之前，合并必须接纳它）。
		harness.writeExternally({ state: createConnectionState([
			connectionSeed("keep"), connectionSeed("doomed"), connectionSeed("external"),
		]) });
		const [saveEdit, saveDelete] = deferSaves(harness.store, 2);

		store.saveConfiguration({ ...store.getConfigurations()[0], modelId: "edited-model" });
		await saveEdit.started;
		// 保存挂起期间本地显式删除 doomed。
		store.deleteConfiguration("doomed");
		saveEdit.release();
		await saveDelete.started;
		// 不能为了保留外部新增而把真实删除复活进内存。
		const memoryAfterEarlierSave = store.getConfigurations().map((configuration) => configuration.id);
		saveDelete.release();
		await store.flush!();

		expect(memoryAfterEarlierSave).toEqual(["keep", "external"]);
		const written = readStoredState(harness.file.state);
		expect(written.configurations.map((configuration) => configuration.id)).toEqual(["keep", "external"]);
		expect(written.configurations.find((configuration) => configuration.id === "keep")?.modelId)
			.toBe("edited-model");
		expect(createStoredAiSettingsState(store)).toEqual(written);
	});

	test("a failed save is not recorded as persisted and its retry still accepts external additions", async () => {
		const harness = createPluginStoreStub({ state: createConnectionState([connectionSeed("existing")]) });
		const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => harness.store });
		harness.writeExternally({
			state: createConnectionState([connectionSeed("existing"), connectionSeed("external")]),
		});
		const failure = "Permission denied (os error 13)";
		const save = harness.store.save.bind(harness.store);
		harness.store.save = vi.fn().mockRejectedValueOnce(failure).mockImplementation(save);

		const local = store.saveConfiguration(connectionSeed("local", {
			modelId: "local-model",
			models: [{ id: "local-model", enabled: true, source: "manual" }],
		}));
		// 失败必须暴露给调用方，且不能被当作已保存推进磁盘基线。
		await expect(store.flush!()).rejects.toBe(failure);
		expect(readStoredState(harness.file.state).configurations.map((configuration) => configuration.id))
			.toEqual(["existing", "external"]);

		store.setTitleTaskModel({ configurationId: local.id, modelId: "local-model" });
		await expect(store.flush!()).resolves.toBeUndefined();

		const written = readStoredState(harness.file.state);
		expect(written.configurations.map((configuration) => configuration.id).sort())
			.toEqual(["existing", "external", "local"]);
		expect(written.titleTaskModel).toEqual({ configurationId: local.id, modelId: "local-model" });
		expect(createStoredAiSettingsState(store)).toEqual(written);
	});

	test("retries a cross-window write conflict while preserving both model reasoning edits", async () => {
		const initial = createConnectionState([
			connectionSeed("deepseek", {
				providerId: "openai-compatible", servicePresetId: "deepseek", serviceName: "DeepSeek",
				baseURL: "https://api.deepseek.com", apiFormat: "openai-chat-completions",
				models: [{ id: "deepseek-flash", enabled: true, source: "recommended", thinkingIntensity: "off" }],
			}),
			connectionSeed("glm", {
				providerId: "openai-compatible", servicePresetId: "zhipu-glm-coding", serviceName: "GLM",
				baseURL: "https://open.bigmodel.cn/api/coding/paas/v4", apiFormat: "openai-chat-completions",
				models: [{ id: "glm-5.3-flash", enabled: true, source: "recommended", thinkingIntensity: "auto" }],
			}),
		]);
		let file: Record<string, unknown> = { state: structuredClone(initial) };
		let interleaveNextWrite: (() => void) | undefined;

		const writeFile = vi.fn(async (content: Record<string, unknown>, expectedContent: Record<string, unknown> | null) => {
			interleaveNextWrite?.();
			interleaveNextWrite = undefined;
			if (JSON.stringify(file) !== JSON.stringify(expectedContent)) throw "settings-write-conflict";
			file = structuredClone(content);
		});
		const createStore = async () => createTauriAppScopedAiSettingsStore({
			loadStore: async () => createNativeAiSettingsStore(async () => structuredClone(file), writeFile),
		});
		const glmWindow = await createStore();
		const glmConfiguration = glmWindow.getConfigurations().find((item) => item.id === "glm")!;

		interleaveNextWrite = () => {
			const current = createMemoryAiSettingsStore(file.state);
			current.saveConfiguration({
				...current.getConfigurations().find((item) => item.id === "deepseek")!,
				models: current.getConfigurations().find((item) => item.id === "deepseek")!.models
					.map((model) => ({ ...model, thinkingIntensity: "max" })),
			});
			file = { ...file, state: createStoredAiSettingsState(current) };
		};
		glmWindow.saveConfiguration({
			...glmConfiguration,
			models: glmConfiguration.models.map((model) => ({ ...model, thinkingIntensity: "high" })),
		});
		await glmWindow.flush!();

		const persisted = createMemoryAiSettingsStore(file.state).getConfigurations();
		expect(persisted.find((item) => item.id === "deepseek")?.models[0].thinkingIntensity).toBe("max");
		expect(persisted.find((item) => item.id === "glm")?.models[0].thinkingIntensity).toBe("high");
		expect(writeFile).toHaveBeenCalledTimes(2);
		expect(JSON.stringify(writeFile.mock.calls[1][1])).toContain('"thinkingIntensity":"max"');
	});
});
