/**
 * Renderer-facing update lifecycle. The desktop host owns the concrete
 * updater; this contract keeps windows independent from Tauri updater details.
 */

export type AppUpdateStatus =
	| "idle"
	| "checking"
	| "available"
	| "downloading"
	| "ready"
	| "installing"
	| "up-to-date"
	| "error"
	| "unsupported";

export interface AppUpdateInfo {
	version: string;
	date?: string;
	notes?: string;
}

export interface AppUpdateProgress {
	downloaded: number;
	total?: number;
}

export interface AppUpdateError {
	code: string;
	message: string;
	retryable: boolean;
}

export interface AppUpdateSnapshot {
	status: AppUpdateStatus;
	currentVersion: string;
	available?: AppUpdateInfo;
	progress?: AppUpdateProgress;
	error?: AppUpdateError;
	lastCheckedAt?: number;
	autoCheckEnabled: boolean;
}

type AppUpdateCheckResult = {
	status: AppUpdateStatus;
	available?: AppUpdateInfo | null;
	error?: AppUpdateError | null;
};
type AppUpdateInitialState = Pick<AppUpdateSnapshot, "autoCheckEnabled"> & Partial<AppUpdateCheckResult>;

export interface AppUpdateAdapter {
	readonly supported: boolean;
	check(): Promise<AppUpdateCheckResult | null>;
	download(update: AppUpdateInfo, onProgress: (progress: AppUpdateProgress) => void): Promise<void>;
	install(update: AppUpdateInfo): Promise<void>;
	loadSnapshot?(): Promise<AppUpdateInitialState>;
	setAutoCheck?(enabled: boolean): Promise<void>;
	release?(): Promise<void>;
}

export interface AppUpdateServiceOptions {
	currentVersion: string;
	adapter?: AppUpdateAdapter;
	autoCheckEnabled?: boolean;
	initialCheckDelayMs?: number;
	checkIntervalMs?: number;
	now?: () => number;
	setTimeout?: (callback: () => void, delayMs: number) => unknown;
	clearTimeout?: (handle: unknown) => void;
	setInterval?: (callback: () => void, delayMs: number) => unknown;
	clearInterval?: (handle: unknown) => void;
}

export interface AppUpdateService {
	getSnapshot(): AppUpdateSnapshot;
	subscribe(listener: (snapshot: AppUpdateSnapshot) => void): () => void;
	start(): void;
	stop(): void;
	setAutoCheckEnabled(enabled: boolean): void;
	checkForUpdates(options?: { force?: boolean }): Promise<AppUpdateSnapshot>;
	downloadUpdate(): Promise<AppUpdateSnapshot>;
	installUpdate(): Promise<AppUpdateSnapshot>;
	dispose(): void;
}

const DEFAULT_INITIAL_CHECK_DELAY_MS = 30_000;
const DEFAULT_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1_000;

function parseVersion(value: string): readonly [number, number, number] | undefined {
	const match = value.trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
	if (!match) return undefined;
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(left: string, right: string): number {
	const parsedLeft = parseVersion(left);
	const parsedRight = parseVersion(right);
	if (!parsedLeft || !parsedRight) return left.localeCompare(right, undefined, { numeric: true });
	for (let index = 0; index < parsedLeft.length; index += 1) {
		if (parsedLeft[index] !== parsedRight[index]) return parsedLeft[index] > parsedRight[index] ? 1 : -1;
	}
	return 0;
}

function normalizeError(cause: unknown): AppUpdateError {
	if (typeof cause === "string") {
		try {
			return normalizeError(JSON.parse(cause) as unknown);
		} catch {
			return { code: "update-failed", message: cause, retryable: true };
		}
	}
	if (cause && typeof cause === "object") {
		const candidate = cause as Partial<AppUpdateError>;
		if (typeof candidate.message === "string") {
			return {
				code: typeof candidate.code === "string" ? candidate.code : "update-failed",
				message: candidate.message,
				retryable: candidate.retryable !== false,
			};
		}
	}
	return { code: "update-failed", message: String(cause || "更新失败"), retryable: true };
}

function initialSnapshot(currentVersion: string, autoCheckEnabled: boolean): AppUpdateSnapshot {
	return { status: "idle", currentVersion, autoCheckEnabled };
}

/** Browser/dev fallback. It deliberately never contacts an update endpoint. */
export function createBrowserAppUpdateAdapter(): AppUpdateAdapter {
	return {
		supported: false,
		check: async () => null,
		download: async () => {
			throw { code: "unsupported", message: "浏览器预览不提供应用内更新。", retryable: false };
		},
		install: async () => {
			throw { code: "unsupported", message: "浏览器预览不提供应用内更新。", retryable: false };
		},
	};
}

function isInstalledTauriDesktop(): boolean {
	if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return false;
	return import.meta.env.PROD && /Macintosh|Windows/i.test(navigator.userAgent);
}

/** The renderer talks to the Rust app-managed updater, never to plugin state. */
export function createTauriAppUpdateAdapter(): AppUpdateAdapter {
	if (!isInstalledTauriDesktop()) return createBrowserAppUpdateAdapter();
	type NativeSnapshot = AppUpdateCheckResult & {
		autoCheckEnabled: boolean;
		progress?: { downloadedBytes: number; totalBytes?: number | null };
	};
	type Unlisten = () => void;
	let unlisten: Unlisten | undefined;
	let listenerPromise: Promise<Unlisten> | undefined;
	let progressListener: ((progress: AppUpdateProgress) => void) | undefined;
	const invoke = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
		const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
		return tauriInvoke<T>(command, args);
	};
	const ensureListener = async (): Promise<void> => {
		if (listenerPromise) return listenerPromise.then(() => undefined);
		listenerPromise = import("@tauri-apps/api/event").then(({ listen }) =>
			listen<NativeSnapshot>("app-update-snapshot", (event) => {
				const progress = event.payload.progress;
				if (!progress || !progressListener) return;
				progressListener({
					downloaded: progress.downloadedBytes,
					...(typeof progress.totalBytes === "number" ? { total: progress.totalBytes } : {}),
				});
			}),
		);
		unlisten = await listenerPromise;
	};
	return {
		supported: true,
		loadSnapshot: () => invoke<NativeSnapshot>("app_update_snapshot"),
		check: () => invoke<NativeSnapshot>("app_update_check"),
		async download(update, onProgress) {
			if (!update.version) throw { code: "update-resource-missing", message: "更新资源已失效，请重新检查。", retryable: true };
			progressListener = onProgress;
			await ensureListener();
			try {
				const snapshot = await invoke<NativeSnapshot>("app_update_download");
				if (snapshot.progress) {
					onProgress({
						downloaded: snapshot.progress.downloadedBytes,
						...(typeof snapshot.progress.totalBytes === "number" ? { total: snapshot.progress.totalBytes } : {}),
					});
				}
			} finally {
				progressListener = undefined;
			}
		},
		async install(update) {
			if (!update.version) throw { code: "update-resource-missing", message: "更新资源已失效，请重新检查。", retryable: true };
			await invoke<NativeSnapshot>("app_update_install");
		},
		setAutoCheck: async (enabled) => {
			await invoke<NativeSnapshot>("app_update_set_auto_check", { enabled });
		},
		release: async () => {
			progressListener = undefined;
			unlisten?.();
			unlisten = undefined;
			listenerPromise = undefined;
		},
	};
}

export function createAppUpdateService({
	currentVersion,
	adapter = createTauriAppUpdateAdapter(),
	autoCheckEnabled = true,
	initialCheckDelayMs = DEFAULT_INITIAL_CHECK_DELAY_MS,
	checkIntervalMs = DEFAULT_CHECK_INTERVAL_MS,
	now = Date.now,
	setTimeout: scheduleTimeout = globalThis.setTimeout,
	clearTimeout: cancelTimeout = (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
	setInterval: scheduleInterval = globalThis.setInterval,
	clearInterval: cancelInterval = (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
}: AppUpdateServiceOptions): AppUpdateService {
	let snapshot = initialSnapshot(currentVersion, autoCheckEnabled);
	const listeners = new Set<(next: AppUpdateSnapshot) => void>();
	let checkPromise: Promise<AppUpdateSnapshot> | undefined;
	let downloadPromise: Promise<AppUpdateSnapshot> | undefined;
	let installPromise: Promise<AppUpdateSnapshot> | undefined;
	let initialTimer: unknown;
	let intervalTimer: unknown;
	let stopped = false;

	const publish = (next: AppUpdateSnapshot): void => {
		snapshot = next;
		for (const listener of listeners) listener(snapshot);
	};
	const publishError = (cause: unknown): AppUpdateSnapshot => {
		const error = normalizeError(cause);
		publish({ ...snapshot, status: "error", progress: undefined, error });
		return snapshot;
	};
	const clearTimers = (): void => {
		if (initialTimer !== undefined) cancelTimeout(initialTimer);
		if (intervalTimer !== undefined) cancelInterval(intervalTimer);
		initialTimer = undefined;
		intervalTimer = undefined;
	};
	const scheduleChecks = (): void => {
		clearTimers();
		if (stopped || !snapshot.autoCheckEnabled || !adapter.supported) return;
		initialTimer = scheduleTimeout(() => {
			initialTimer = undefined;
			void service.checkForUpdates();
		}, initialCheckDelayMs);
		intervalTimer = scheduleInterval(() => {
			void service.checkForUpdates();
		}, checkIntervalMs);
	};

	const service: AppUpdateService = {
		getSnapshot: () => snapshot,
		subscribe(listener) {
			listeners.add(listener);
			listener(snapshot);
			return () => listeners.delete(listener);
		},
		start() {
			stopped = false;
			if (!adapter.supported) {
				publish({ ...snapshot, status: "unsupported" });
				return;
			}
			if (adapter.loadSnapshot) {
				void adapter.loadSnapshot()
					.then(({ autoCheckEnabled, status, available, error }) => {
						if (stopped) return;
						const readyUpdate = snapshot.status === "idle" && status === "ready" && available
							? { status, available, error: error ?? undefined }
							: undefined;
						publish({ ...snapshot, ...readyUpdate, autoCheckEnabled });
						scheduleChecks();
					})
					.catch((cause) => publishError(cause));
			} else {
				scheduleChecks();
			}
		},
		stop() {
			stopped = true;
			clearTimers();
		},
		setAutoCheckEnabled(enabled) {
			publish({ ...snapshot, autoCheckEnabled: enabled });
			void adapter.setAutoCheck?.(enabled).catch((cause) => publishError(cause));
			if (enabled) scheduleChecks();
			else clearTimers();
		},
		checkForUpdates({ force = false } = {}) {
			if (!adapter.supported) {
				publish({ ...snapshot, status: "unsupported", lastCheckedAt: now() });
				return Promise.resolve(snapshot);
			}
			if (checkPromise) return checkPromise;
			if (["checking", "downloading", "installing", "ready"].includes(snapshot.status)) {
				return Promise.resolve(snapshot);
			}
			if (!force && ["available", "up-to-date"].includes(snapshot.status)
				&& snapshot.lastCheckedAt !== undefined && now() - snapshot.lastCheckedAt < checkIntervalMs) {
				return Promise.resolve(snapshot);
			}
			publish({ ...snapshot, status: "checking", error: undefined, progress: undefined });
			checkPromise = adapter.check()
				.then((result) => {
					const lastCheckedAt = now();
					const available = result?.available;
					if (!available || compareVersions(available.version, currentVersion) <= 0) {
						publish({ ...snapshot, status: "up-to-date", available: undefined, lastCheckedAt });
					} else if (result?.status === "ready") {
						publish({ ...snapshot, status: "ready", available, error: result.error ?? undefined, lastCheckedAt });
					} else {
						publish({ ...snapshot, status: "available", available, lastCheckedAt });
					}
					return snapshot;
				})
				.catch((cause) => publishError(cause))
				.finally(() => {
					checkPromise = undefined;
				});
			return checkPromise;
		},
		downloadUpdate() {
			if (downloadPromise) return downloadPromise;
			if (!adapter.supported) return Promise.resolve(publishError({ code: "unsupported", message: "浏览器预览不提供应用内更新。", retryable: false }));
			if (!snapshot.available) return Promise.resolve(publishError({ code: "no-update", message: "当前没有可下载的更新。", retryable: false }));
			const update = snapshot.available;
			publish({ ...snapshot, status: "downloading", progress: { downloaded: 0 }, error: undefined });
			downloadPromise = (async () => {
				try {
					await adapter.download(update, (progress) => publish({ ...snapshot, status: "downloading", progress }));
					publish({ ...snapshot, status: "ready", progress: undefined });
				} catch (cause) {
					publishError(cause);
				}
				return snapshot;
			})().finally(() => { downloadPromise = undefined; });
			return downloadPromise;
		},
		installUpdate() {
			if (installPromise) return installPromise;
			if (!adapter.supported) return Promise.resolve(publishError({ code: "unsupported", message: "浏览器预览不提供应用内更新。", retryable: false }));
			if (!snapshot.available || snapshot.status !== "ready") return Promise.resolve(publishError({ code: "not-ready", message: "请先下载更新。", retryable: false }));
			const update = snapshot.available;
			publish({ ...snapshot, status: "installing", error: undefined });
			installPromise = (async () => {
				try {
					await adapter.install(update);
					publish({ ...snapshot, status: "installing" });
				} catch (cause) {
					const error = normalizeError(cause);
					if (error.code === "update-busy" && error.retryable) {
						publish({ ...snapshot, status: "ready", error });
					} else {
						publishError(error);
					}
				}
				return snapshot;
			})().finally(() => { installPromise = undefined; });
			return installPromise;
		},
		dispose() {
			service.stop();
			void adapter.release?.();
			listeners.clear();
		},
	};

	return service;
}
