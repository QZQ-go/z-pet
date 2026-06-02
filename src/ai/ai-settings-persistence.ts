import {
	AI_SETTINGS_KEY,
	type AiSettingsConfiguration,
	type AiSettingsStore,
	type AiSettingsStorage,
	createMemoryAiSettingsStore,
} from "./ai-settings-store";

export const AI_SETTINGS_APP_STORE_PATH = "ai-settings.json";
const AI_SETTINGS_APP_STORE_STATE_KEY = "state";

export type AiSettingsAppStoreLike = {
	get<T>(key: string): Promise<T | undefined>;
	set(key: string, value: unknown): Promise<void>;
	save(): Promise<void>;
};

export type AiSettingsAppStoreLoader = (
	path: string,
	options?: { defaults: Record<string, unknown>; autoSave?: boolean | number },
) => Promise<AiSettingsAppStoreLike>;

export type CreateTauriAppScopedAiSettingsStoreOptions = {
	legacyStorage?: Pick<AiSettingsStorage, "getItem" | "setItem">;
	loadStore?: AiSettingsAppStoreLoader;
};

function createStoredState(store: AiSettingsStore): unknown {
	return {
		activeConfigurationId: store.getActiveConfigurationId(),
		titleTaskModel: store.getTitleTaskModel(),
		configurations: store.getConfigurations(),
	};
}

function hasConfigurations(store: AiSettingsStore): boolean {
	return store.getConfigurations().length > 0 || store.getActiveConfigurationId() !== null;
}

function loadLegacyAiSettings(legacyStorage: Pick<AiSettingsStorage, "getItem"> | undefined): unknown {
	if (!legacyStorage) {
		return undefined;
	}

	const stored = legacyStorage.getItem(AI_SETTINGS_KEY);
	if (!stored) {
		return undefined;
	}

	try {
		return JSON.parse(stored);
	} catch {
		return undefined;
	}
}

async function loadDefaultTauriStore(
	path: string,
	options?: { defaults: Record<string, unknown>; autoSave?: boolean | number },
): Promise<AiSettingsAppStoreLike> {
	const { load } = await import("@tauri-apps/plugin-store");

	return load(path, options);
}

export async function createTauriAppScopedAiSettingsStore({
	legacyStorage,
	loadStore = loadDefaultTauriStore,
}: CreateTauriAppScopedAiSettingsStoreOptions = {}): Promise<AiSettingsStore> {
	const appStore = await loadStore(AI_SETTINGS_APP_STORE_PATH, {
		defaults: {},
		autoSave: false,
	});
	const storedState = await appStore.get<unknown>(AI_SETTINGS_APP_STORE_STATE_KEY);
	const memoryStore = createMemoryAiSettingsStore(storedState);

	if (!hasConfigurations(memoryStore)) {
		const legacySettings = loadLegacyAiSettings(legacyStorage);
		const legacyStore = createMemoryAiSettingsStore(legacySettings);

		if (hasConfigurations(legacyStore)) {
			memoryStore.setSnapshot(legacyStore.getSnapshot());
			for (const configuration of legacyStore.getConfigurations()) {
				memoryStore.saveConfiguration(configuration);
			}
			const activeConfigurationId = legacyStore.getActiveConfigurationId();
			if (activeConfigurationId) {
				memoryStore.activateConfiguration(activeConfigurationId);
			}
			await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, createStoredState(memoryStore));
			await appStore.save();
		}
	}

	async function persist(): Promise<void> {
		await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, createStoredState(memoryStore));
		await appStore.save();
	}

	function persistBestEffort(): void {
		void persist().catch(() => undefined);
	}

	return {
		getSnapshot: memoryStore.getSnapshot,
		setSnapshot(snapshot: unknown): void {
			memoryStore.setSnapshot(snapshot);
			persistBestEffort();
		},
		getConfigurations: memoryStore.getConfigurations,
		getActiveConfigurationId: memoryStore.getActiveConfigurationId,
		getTitleTaskModel: memoryStore.getTitleTaskModel,
		setTitleTaskModel(config: unknown): void {
			memoryStore.setTitleTaskModel(config);
			persistBestEffort();
		},
		saveConfiguration(snapshot: unknown): AiSettingsConfiguration {
			const configuration = memoryStore.saveConfiguration(snapshot);
			persistBestEffort();
			return configuration;
		},
		activateConfiguration(configurationId: string): void {
			memoryStore.activateConfiguration(configurationId);
			persistBestEffort();
		},
		deactivateConfiguration(configurationId: string): void {
			memoryStore.deactivateConfiguration(configurationId);
			persistBestEffort();
		},
		deleteConfiguration(configurationId: string): void {
			memoryStore.deleteConfiguration(configurationId);
			persistBestEffort();
		},
	};
}
