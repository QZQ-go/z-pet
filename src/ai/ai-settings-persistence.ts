import {
	AI_SETTINGS_KEY,
	type AiSettingsConfiguration,
	type AiSettingsStore,
	type AiSettingsStorage,
	createMemoryAiSettingsStore,
} from "./ai-settings-store";
import { withAiSettingsFileLock } from "./ai-settings-file-lock";
import { isTauriRuntime } from "../shell/runtime-environment";
import { loadUserProfilePaths } from "./user-profile-paths";
import { withAtomicSettingsWrite } from "./ai-settings-store-loader";

/**
 * 设置文件名。桌面运行时的实际位置由原生按用户 profile 解析
 * （`<profile>/data/settings/ai-settings.json`，ZP-2026-0181）；只有非桌面运行时
 * （纯浏览器预览、单元测试的 fake store）沿用这个相对名。
 */
export const AI_SETTINGS_APP_STORE_PATH = "ai-settings.json";
const AI_SETTINGS_APP_STORE_STATE_KEY = "state";

export type AiSettingsAppStoreLike = {
	get<T>(key: string): Promise<T | undefined>;
	set(key: string, value: unknown): Promise<void>;
	save(): Promise<void>;
	/**
	 * ZP-2026-0139：plugin-store 2.4 的磁盘重读。缺失时按"无外部写入接纳能力"
	 * 处理（行为与改动前一致：内存为准），不允许调用方假装重读过。
	 */
	reload?(options?: { ignoreDefaults?: boolean }): Promise<void>;
	onKeyChange?<T>(key: string, cb: (value: T | undefined) => void): Promise<() => void>;
};

export type AiSettingsAppStoreLoader = (
	path: string,
	options?: { defaults: Record<string, unknown>; autoSave?: boolean | number },
) => Promise<AiSettingsAppStoreLike>;

export type CreateTauriAppScopedAiSettingsStoreOptions = {
	legacyStorage?: Pick<AiSettingsStorage, "getItem" | "setItem">;
	loadStore?: AiSettingsAppStoreLoader;
	/** ZP-2026-0181：设置文件路径由原生按用户 profile 解析；测试可注入。 */
	resolveStorePath?: () => Promise<string>;
};

/**
 * 解析设置文件的绝对路径。原生解析失败时向上抛出，让 AI 持久化进入显式
 * degraded 状态；不回退到旧的 AppData 位置，避免两处设置各写一份。
 */
export async function resolveAiSettingsStorePath(): Promise<string> {
	if (!isTauriRuntime()) return AI_SETTINGS_APP_STORE_PATH;
	return (await loadUserProfilePaths()).settingsStorePath;
}

export function createStoredAiSettingsState(store: AiSettingsStore) {
	return {
		lastUsedModel: store.getLastUsedModel(),
		defaultChatModel: store.getDefaultChatModel(),
		modelSelectionInitialized: store.hasExplicitModelSelection(),
		titleTaskModel: store.getTitleTaskModel(),
		imageUnderstandingModel: store.getImageUnderstandingModel(),
		configurations: store.getConfigurations(),
	};
}

const createStoredState = createStoredAiSettingsState;

type StoredAiSettingsState = ReturnType<typeof createStoredState>;

function statesEqual(left: unknown, right: unknown): boolean {
	return JSON.stringify(left) === JSON.stringify(right);
}

function normalizeStoredState(value: unknown): StoredAiSettingsState {
	return createStoredState(createMemoryAiSettingsStore(value));
}

function isCatalogReasoningRefresh(
	previous: AiSettingsConfiguration,
	pending: AiSettingsConfiguration,
): boolean {
	const catalogProfiles = ({ models }: AiSettingsConfiguration) => models.map((model) =>
		model.reasoningProfile?.source === "catalog" ? model.reasoningProfile : undefined);
	if (statesEqual(catalogProfiles(previous), catalogProfiles(pending))) return false;

	const withoutCatalogProfiles = (configuration: AiSettingsConfiguration) => ({
		...configuration,
		models: configuration.models.map((model) => model.reasoningProfile?.source === "catalog"
			? { ...model, reasoningProfile: undefined }
			: model),
	});
	return statesEqual(withoutCatalogProfiles(previous), withoutCatalogProfiles(pending));
}

/**
 * ZP-2026-0139：写入前的三方合并。`baseline` 是上次从磁盘读到或写回磁盘的版本，
 * `pending` 是本次内存版本，`disk` 是刚重读到的磁盘版本。规则：
 * - 本次改动过的连接（新增 / 编辑 / 删除）以内存为准，外部改动不会静默回退它；
 * - 本次没碰过的连接以磁盘为准，于是外部新增被保留、外部删除被采纳；
 * - 只刷新目录思考能力的连接在磁盘仍等于基线时写回，发生并发修改时采用磁盘版本。
 * - 磁盘上已消失、但本次正在编辑的连接会按内存版本写回（保住用户正在做的事）。
 *
 * 这不是"覆盖"：外部对其它连接与选择类字段的改动在同一份写回里同时保留。
 * 结果再过一遍 sanitize，选择类字段指向已被移除的连接时会按既有规则清理。
 */
export function mergeAiSettingsStates(
	baseline: unknown,
	pending: unknown,
	disk: unknown,
): StoredAiSettingsState {
	const baselineState = normalizeStoredState(baseline);
	const pendingState = normalizeStoredState(pending);
	const diskState = normalizeStoredState(disk);
	const baselineById = new Map(
		baselineState.configurations.map((configuration) => [configuration.id, configuration]),
	);
	const diskById = new Map(
		diskState.configurations.map((configuration) => [configuration.id, configuration]),
	);
	const merged: StoredAiSettingsState["configurations"] = [];
	const handledIds = new Set<string>();

	for (const configuration of pendingState.configurations) {
		handledIds.add(configuration.id);
		const previous = baselineById.get(configuration.id);
		const onDisk = diskById.get(configuration.id);
		if (previous && (statesEqual(previous, configuration)
			|| (!statesEqual(previous, onDisk) && isCatalogReasoningRefresh(previous, configuration)))) {
			if (onDisk) merged.push(onDisk);
			continue;
		}
		merged.push(configuration);
	}

	for (const configuration of diskState.configurations) {
		// 外部新增保留；本次新增过的与本次删除过的都不在这里重复处理。
		if (handledIds.has(configuration.id) || baselineById.has(configuration.id)) continue;
		merged.push(configuration);
	}

	const preferred = <T>(pendingValue: T, baselineValue: T, diskValue: T): T => (
		statesEqual(pendingValue, baselineValue) ? diskValue : pendingValue
	);

	return normalizeStoredState({
		configurations: merged,
		lastUsedModel: preferred(pendingState.lastUsedModel, baselineState.lastUsedModel, diskState.lastUsedModel),
		defaultChatModel: preferred(pendingState.defaultChatModel, baselineState.defaultChatModel, diskState.defaultChatModel),
		modelSelectionInitialized: preferred(
			pendingState.modelSelectionInitialized,
			baselineState.modelSelectionInitialized,
			diskState.modelSelectionInitialized,
		),
		titleTaskModel: preferred(pendingState.titleTaskModel, baselineState.titleTaskModel, diskState.titleTaskModel),
		imageUnderstandingModel: preferred(
			pendingState.imageUnderstandingModel,
			baselineState.imageUnderstandingModel,
			diskState.imageUnderstandingModel,
		),
	});
}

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

	// plugin-store 的 save() 整文件覆盖且不原子；读取、缓存与跨窗口通知照旧，
	// 落盘交给宿主原子提交（ZP-2026-0181）。
	return withAtomicSettingsWrite(await load(path, options));
}

/** plugin-store 2.4 serializes native IO errors as strings, not error objects. */
function isMissingNativeStoreFile(error: unknown): boolean {
	// Accept only the complete Rust ENOENT / ERROR_FILE_NOT_FOUND shape. In
	// particular, JSON parse errors and ACL denials must never become fresh data.
	return typeof error === "string"
		&& !/^Failed to (?:deserialize|serialize) store\./.test(error)
		&& /^[^\r\n]+ \(os error 2\)$/.test(error);
}

export async function createTauriAppScopedAiSettingsStore({
	legacyStorage,
	loadStore = loadDefaultTauriStore,
	resolveStorePath = resolveAiSettingsStorePath,
}: CreateTauriAppScopedAiSettingsStoreOptions = {}): Promise<AiSettingsStore> {
	const appStore = await loadStore(await resolveStorePath(), {
		defaults: {},
		autoSave: false,
	});
	let canonicalFileObserved = false;
	let initiallyAbsent = false;
	async function reloadCanonical(allowInitialMissing = false): Promise<boolean> {
		if (!appStore.reload) return true; // Explicit legacy/test adapters lack disk reload.
		try {
			await appStore.reload({ ignoreDefaults: true });
			canonicalFileObserved = true;
			return true;
		} catch (error) {
			if (!canonicalFileObserved && isMissingNativeStoreFile(error)
				&& (initiallyAbsent || (allowInitialMissing
					&& await appStore.get<unknown>(AI_SETTINGS_APP_STORE_STATE_KEY) === undefined))) {
				initiallyAbsent = true;
				return false;
			}
			throw error;
		}
	}
	// StoreBuilder::load ignores its first IO/JSON error. A successful load/get
	// alone therefore cannot prove that the canonical file was readable.
	const storedState = await withAiSettingsFileLock(async () => {
		const present = await reloadCanonical(true);
		return present ? appStore.get<unknown>(AI_SETTINGS_APP_STORE_STATE_KEY) : undefined;
	});
	let memoryStore = createMemoryAiSettingsStore(storedState);

	if (storedState === undefined) {
		const legacySettings = loadLegacyAiSettings(legacyStorage);
		const legacyStore = createMemoryAiSettingsStore(legacySettings);

		if (hasConfigurations(legacyStore)) {
			memoryStore = legacyStore;
			await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, createStoredState(memoryStore));
			await appStore.save();
			canonicalFileObserved = true;
		}
	}

	const listeners = new Set<() => void>();
	let pendingPersist = Promise.resolve();
	let pendingWrites = 0;
	let lastPersistError: unknown;
	/** ZP-2026-0139：上次从磁盘读到或写回磁盘的版本，作为三方合并的基线。 */
	let diskBaseline = normalizeStoredState(storedState);
	function acceptState(value: unknown): void {
		const nextStore = createMemoryAiSettingsStore(value);
		if (JSON.stringify(createStoredState(nextStore)) === JSON.stringify(createStoredState(memoryStore))) return;
		memoryStore = nextStore;
		listeners.forEach((listener) => listener());
	}
	/** 重读磁盘；底层无 reload 能力时返回当前缓存（等于没有接纳外部写入）。 */
	async function readDiskState(): Promise<StoredAiSettingsState> {
		const present = await reloadCanonical();
		return normalizeStoredState(present ? await appStore.get<unknown>(AI_SETTINGS_APP_STORE_STATE_KEY) : undefined);
	}
	/**
	 * ZP-2026-0139：写入前把磁盘重读一遍。没有外部改动时原样返回内存版本；
	 * 磁盘被外部改过时做三方合并，避免整块覆盖掉 Agent / 其它进程的写入。
	 */
	async function reconcileBeforeWrite(pendingState: StoredAiSettingsState): Promise<StoredAiSettingsState> {
		const diskState = await readDiskState();
		if (statesEqual(diskState, diskBaseline)) return pendingState;
		return mergeAiSettingsStates(diskBaseline, pendingState, diskState);
	}
	// Ignore echoes of queued local writes; refresh reads the latest state after saving.
	function persistBestEffort(): void {
		pendingWrites += 1;
		pendingPersist = pendingPersist.then(() => withAiSettingsFileLock(async () => {
			// Earlier writes may have accepted external changes while this task was
			// queued. Capture the current state only once this write can execute.
			const state = createStoredState(memoryStore);
			const merged = await reconcileBeforeWrite(state);
			await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, merged);
			await appStore.save();
			canonicalFileObserved = true;
			diskBaseline = merged;
			// Native IO yields to later local edits. Rebase those changes onto the
			// committed state rather than publishing an older snapshot over them.
			acceptState(mergeAiSettingsStates(state, createStoredState(memoryStore), merged));
			lastPersistError = undefined;
		})).catch((error) => {
			lastPersistError = error ?? new Error("AI settings could not be saved");
		}).finally(() => { pendingWrites -= 1; });
		listeners.forEach((listener) => listener());
	}

	return {
		async replaceState(nextState, expectedState) {
			await pendingPersist;
			const next = createStoredState(createMemoryAiSettingsStore(nextState));
			pendingWrites += 1;
			try {
				await withAiSettingsFileLock(async () => {
					// 重读到比较与写回都在同一段写序列里，避免外部写入落在两者之间。
					const current = await readDiskState();
					if (expectedState !== undefined && JSON.stringify(current) !== JSON.stringify(createStoredState(createMemoryAiSettingsStore(expectedState)))) {
						throw new Error("AI settings changed during backup import");
					}
					try {
						await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, next);
						await appStore.save();
						canonicalFileObserved = true;
					} catch {
						try {
							await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, current);
							await appStore.save();
							canonicalFileObserved = true;
						} catch {
							throw new Error("AI settings rollback failed");
						}
						throw new Error("AI settings could not be saved");
					}
				});
			} finally {
				pendingWrites -= 1;
			}
			diskBaseline = next;
			acceptState(next);
		},
		getSnapshot: () => memoryStore.getSnapshot(),
		subscribe(listener) {
			listeners.add(listener);
			let disposed = false;
			let unlisten: (() => void) | undefined;
			void appStore.onKeyChange?.(AI_SETTINGS_APP_STORE_STATE_KEY, (value) => {
				if (pendingWrites) return;
				// 同进程内其它窗口的写入（store://change）也是新的磁盘基线。
				diskBaseline = normalizeStoredState(value);
				acceptState(value);
			}).then((stop) => {
				if (disposed) stop();
				else unlisten = stop;
			}).catch(() => undefined);
			return () => { disposed = true; listeners.delete(listener); unlisten?.(); };
		},
		async refresh() {
			await pendingPersist;
			const diskState = await readDiskState();
			diskBaseline = diskState;
			acceptState(diskState);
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
		refreshCatalogReasoningProfiles(expected, updates) {
			const refreshed = memoryStore.refreshCatalogReasoningProfiles?.(expected, updates) ?? false;
			if (refreshed) persistBestEffort();
			return refreshed;
		},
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
		getImageUnderstandingModel: () => memoryStore.getImageUnderstandingModel(),
		setImageUnderstandingModel(selection): void {
			memoryStore.setImageUnderstandingModel(selection);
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
