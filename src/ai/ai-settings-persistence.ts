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
	onKeyChange?<T>(key: string, cb: (value: T | undefined) => void): Promise<() => void>;
};

export type AiSettingsAppStoreLoader = (
	path: string,
	options?: { defaults: Record<string, unknown>; autoSave?: boolean | number },
) => Promise<AiSettingsAppStoreLike>;

export type CreateTauriAppScopedAiSettingsStoreOptions = {
	legacyStorage?: Pick<AiSettingsStorage, "getItem" | "setItem">;
	loadStore?: AiSettingsAppStoreLoader;
};

export function createStoredAiSettingsState(store: AiSettingsStore) {
	return {
		lastUsedModel: store.getLastUsedModel(),
		defaultChatModel: store.getDefaultChatModel(),
		modelSelectionInitialized: store.hasExplicitModelSelection(),
		titleTaskModel: store.getTitleTaskModel(),
		configurations: store.getConfigurations(),
	};
}

const createStoredState = createStoredAiSettingsState;

function hasConfigurations(store: AiSettingsStore): boolean {
	return store.getConfigurations().length > 0 || store.hasExplicitModelSelection();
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
	let memoryStore = createMemoryAiSettingsStore(storedState);

	if (storedState === undefined) {
		const legacySettings = loadLegacyAiSettings(legacyStorage);
		const legacyStore = createMemoryAiSettingsStore(legacySettings);

		if (hasConfigurations(legacyStore)) {
			memoryStore = legacyStore;
			await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, createStoredState(memoryStore));
			await appStore.save();
		}
	}

	const listeners = new Set<() => void>();
	let pendingPersist = Promise.resolve();
	let pendingWrites = 0;
	let lastPersistError: unknown;
	function acceptState(value: unknown): void {
		const nextStore = createMemoryAiSettingsStore(value);
		if (JSON.stringify(createStoredState(nextStore)) === JSON.stringify(createStoredState(memoryStore))) return;
		memoryStore = nextStore;
		listeners.forEach((listener) => listener());
	}
	// Ignore echoes of queued local writes; refresh reads the latest state after saving.
	function persistBestEffort(): void {
		const state = createStoredState(memoryStore);
		pendingWrites += 1;
		pendingPersist = pendingPersist.then(async () => {
			await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, state);
			await appStore.save();
			lastPersistError = undefined;
		}).catch((error) => {
			lastPersistError = error ?? new Error("AI settings could not be saved");
		}).finally(() => { pendingWrites -= 1; });
		listeners.forEach((listener) => listener());
	}

	return {
		async replaceState(nextState, expectedState) {
			await pendingPersist;
			const previous = await appStore.get<unknown>(AI_SETTINGS_APP_STORE_STATE_KEY);
			const current = createStoredState(createMemoryAiSettingsStore(previous));
			if (expectedState !== undefined && JSON.stringify(current) !== JSON.stringify(createStoredState(createMemoryAiSettingsStore(expectedState)))) {
				throw new Error("AI settings changed during backup import");
			}
			const next = createStoredState(createMemoryAiSettingsStore(nextState));
			pendingWrites += 1;
			try {
				await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, next);
				await appStore.save();
			} catch {
				try {
					await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, current);
					await appStore.save();
				} catch {
					throw new Error("AI settings rollback failed");
				}
				throw new Error("AI settings could not be saved");
			} finally {
				pendingWrites -= 1;
			}
			acceptState(next);
		},
		getSnapshot: () => memoryStore.getSnapshot(),
		subscribe(listener) {
			listeners.add(listener);
			let disposed = false;
			let unlisten: (() => void) | undefined;
			void appStore.onKeyChange?.(AI_SETTINGS_APP_STORE_STATE_KEY, (value) => {
				if (!pendingWrites) acceptState(value);
			}).then((stop) => {
				if (disposed) stop();
				else unlisten = stop;
			}).catch(() => undefined);
			return () => { disposed = true; listeners.delete(listener); unlisten?.(); };
		},
		async refresh() {
			await pendingPersist;
			acceptState(await appStore.get(AI_SETTINGS_APP_STORE_STATE_KEY));
		},
		async flush() {
			await pendingPersist;
			if (lastPersistError !== undefined) {
				throw lastPersistError;
			}
		},
		setSnapshot(snapshot: unknown): void {
			memoryStore.setSnapshot(snapshot);
			persistBestEffort();
		},
		getConfigurations: () => memoryStore.getConfigurations(),
		getLastUsedModel: () => memoryStore.getLastUsedModel(),
		setLastUsedModel(selection) {
			memoryStore.setLastUsedModel(selection);
			persistBestEffort();
		},
		getDefaultChatModel: () => memoryStore.getDefaultChatModel(),
		setDefaultChatModel(selection) {
			memoryStore.setDefaultChatModel(selection);
			persistBestEffort();
		},
		hasExplicitModelSelection: () => memoryStore.hasExplicitModelSelection(),
		recordConnectionTest(configurationId, result, expectedRevision) {
			const accepted = memoryStore.recordConnectionTest(configurationId, result, expectedRevision);
			if (accepted) persistBestEffort();
			return accepted;
		},
		getActiveConfigurationId: () => memoryStore.getActiveConfigurationId(),
		getTitleTaskModel: () => memoryStore.getTitleTaskModel(),
		setTitleTaskModel(config: unknown): void {
			memoryStore.setTitleTaskModel(config);
			persistBestEffort();
		},
		saveConfiguration(snapshot: unknown, options?: { invalidateTests?: boolean }): AiSettingsConfiguration {
			const configuration = memoryStore.saveConfiguration(snapshot, options);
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
