import {
	AI_SETTINGS_KEY,
	resolveAiModelSelection,
	type AiSettingsConfiguration,
	type AiSettingsStore,
	type AiSettingsStorage,
	createMemoryAiSettingsStore,
} from "./ai-settings-store";
import { readAiCredentialStatus, resolveAiChatReadiness, type AiCredentialStatusReader } from "./ai-chat-readiness";
import { withAiSettingsFileLock } from "./ai-settings-file-lock";
import {
	AI_SETTINGS_FILE_MISSING,
	createNativeAiSettingsStore,
	type AiSettingsAppStoreLike,
} from "./ai-settings-store-loader";

export type { AiSettingsAppStoreLike } from "./ai-settings-store-loader";

export type CreateTauriAppScopedAiSettingsStoreOptions = {
	legacyStorage?: Pick<AiSettingsStorage, "getItem" | "setItem">;
	loadStore?: () => Promise<AiSettingsAppStoreLike>;
	onLoadStage?: (stage: AiSettingsLoadStage) => void;
	readCredentialStatus?: AiCredentialStatusReader;
};

export type AiSettingsLoadStage = "settings-file-reload" | "settings-initial-migration";
const AI_SETTINGS_APP_STORE_STATE_KEY = "state";

export function createStoredAiSettingsState(store: AiSettingsStore) {
	return {
		modelPoolOrder: store.getModelPoolOrder(),
		lastUsedModel: store.getLastUsedModel(),
		defaultChatModel: store.getDefaultChatModel(),
		modelSelectionInitialized: store.hasExplicitModelSelection(),
		titleTaskModel: store.getTitleTaskModel(),
		imageUnderstandingModel: store.getImageUnderstandingModel(),
		configurations: store.getConfigurations(),
	};
}

const createStoredState = createStoredAiSettingsState;
const MAX_SETTINGS_CONFLICT_RETRIES = 3;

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
	const poolKeys = (order: readonly { configurationId: string; modelId: string }[]) => order
		.map((selection) => `${selection.configurationId}\u0000${selection.modelId}`);
	const baselinePool = poolKeys(baselineState.modelPoolOrder);
	const pendingPool = poolKeys(pendingState.modelPoolOrder);
	const diskPool = poolKeys(diskState.modelPoolOrder);
	const baselineSet = new Set(baselinePool);
	const orderChanged = (order: readonly string[]) => {
		const currentBaselineMembers = new Set(order.filter((key) => baselineSet.has(key)));
		const expected = baselinePool.filter((key) => currentBaselineMembers.has(key));
		return !statesEqual(order.filter((key) => baselineSet.has(key)), expected);
	};
	const pendingReordered = orderChanged(pendingPool);
	const diskReordered = orderChanged(diskPool);
	const preferredPool = pendingReordered || !diskReordered
		? pendingState.modelPoolOrder
		: diskState.modelPoolOrder;
	const otherPool = preferredPool === pendingState.modelPoolOrder
		? diskState.modelPoolOrder
		: pendingState.modelPoolOrder;
	const modelPoolOrder = [...preferredPool, ...otherPool.filter((selection) => !preferredPool.some((item) =>
		item.configurationId === selection.configurationId && item.modelId === selection.modelId))];

	return normalizeStoredState({
		configurations: merged,
		modelPoolOrder,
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

export async function createTauriAppScopedAiSettingsStore({
	legacyStorage,
	loadStore,
	onLoadStage,
	readCredentialStatus = loadStore ? undefined : readAiCredentialStatus,
}: CreateTauriAppScopedAiSettingsStoreOptions = {}): Promise<AiSettingsStore> {
	onLoadStage?.("settings-file-reload");
	const appStore = loadStore ? await loadStore() : createNativeAiSettingsStore();
	let canonicalFileObserved = false;
	let initiallyAbsent = false;
	async function reloadCanonical(allowInitialMissing = false): Promise<boolean> {
		if (!appStore.reload) return true; // Explicit legacy/test adapters lack disk reload.
		try {
			await appStore.reload();
			canonicalFileObserved = true;
			return true;
		} catch (error) {
			if (!canonicalFileObserved && error === AI_SETTINGS_FILE_MISSING
				&& (initiallyAbsent || (allowInitialMissing
					&& await appStore.get<unknown>(AI_SETTINGS_APP_STORE_STATE_KEY) === undefined))) {
				initiallyAbsent = true;
				return false;
			}
			throw error;
		}
	}
	const storedState = await withAiSettingsFileLock(async () => {
		for (let attempt = 0; ; attempt += 1) {
			onLoadStage?.("settings-file-reload");
			const present = await reloadCanonical(true);
			const state = present ? await appStore.get<unknown>(AI_SETTINGS_APP_STORE_STATE_KEY) : undefined;
			const input = state === undefined ? loadLegacyAiSettings(legacyStorage) : state;
			const legacyStore = createMemoryAiSettingsStore(input);
			const hasOrder = typeof input === "object" && input !== null
				&& "modelPoolOrder" in input && Array.isArray(input.modelPoolOrder);
			if (state !== undefined && (hasOrder || !readCredentialStatus || !legacyStore.getModelPoolOrder().length)) return state;
			if (!hasConfigurations(legacyStore)) return undefined;

			onLoadStage?.("settings-initial-migration");
			if (readCredentialStatus && !hasOrder) {
				const ordered = legacyStore.getConfigurations().flatMap((connection) => connection.models
					.filter((model) => model.added ?? model.enabled)
					.map((model) => ({ configurationId: connection.id, modelId: model.id })));
				for (const selection of [legacyStore.getDefaultChatModel(), legacyStore.getLastUsedModel()]) {
					if (!selection) continue;
					const configuration = resolveAiModelSelection(legacyStore, selection);
					if (!configuration) continue;
					let readiness = resolveAiChatReadiness(configuration, "checking");
					if (readiness.status === "checking") {
						readiness = resolveAiChatReadiness(configuration, await readCredentialStatus(configuration).catch(() => "unavailable"));
					}
					if (readiness.retryable && state !== undefined) return state;
					if (readiness.status !== "ready") continue;
					ordered.unshift(selection);
					break;
				}
				legacyStore.setModelPoolOrder(ordered);
			}
			const migrated = createStoredState(legacyStore);
			await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, migrated);
			try {
				await appStore.save();
				canonicalFileObserved = true;
				return migrated;
			} catch (error) {
				if (error !== "settings-write-conflict" || attempt >= MAX_SETTINGS_CONFLICT_RETRIES) throw error;
			}
		}
	});
	let memoryStore = createMemoryAiSettingsStore(storedState);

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
			const baseline = diskBaseline;
			let merged = await reconcileBeforeWrite(state);
			for (let attempt = 0; ; attempt += 1) {
				try {
					await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, merged);
					await appStore.save();
					break;
				} catch (error) {
					if (error !== "settings-write-conflict" || attempt >= MAX_SETTINGS_CONFLICT_RETRIES) throw error;
					const disk = await readDiskState();
					merged = mergeAiSettingsStates(baseline, state, disk);
				}
			}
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
						await appStore.set(AI_SETTINGS_APP_STORE_STATE_KEY, current);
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
			void appStore.onFileChange?.(() => {
				if (pendingWrites || disposed) return;
				void withAiSettingsFileLock(async () => {
					if (pendingWrites || disposed) return;
					const state = await readDiskState();
					if (pendingWrites || disposed) return;
					diskBaseline = state;
					acceptState(state);
				}).catch(() => undefined);
			}).then((stop) => {
				if (disposed) stop();
				else unlisten = stop;
			}).catch(() => undefined);
			return () => { disposed = true; listeners.delete(listener); unlisten?.(); };
		},
		async refresh() {
			await pendingPersist;
			await withAiSettingsFileLock(async () => {
				if (pendingWrites) return;
				const diskState = await readDiskState();
				if (pendingWrites) return;
				diskBaseline = diskState;
				acceptState(diskState);
				lastPersistError = undefined;
			});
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
		getModelPoolOrder: () => memoryStore.getModelPoolOrder(),
		setModelPoolOrder(order) {
			memoryStore.setModelPoolOrder(order);
			persistBestEffort();
		},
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
