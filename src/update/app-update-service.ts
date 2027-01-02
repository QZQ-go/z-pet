/**
 * Renderer-facing update lifecycle. The desktop host owns the concrete
 * updater; this contract keeps windows independent from Tauri updater details.
 */
import { createPreviewUpdateAdapter, isAppUpdatePreview } from "./app-update-preview";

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
	autoCheckError?: string;
}

type AppUpdateCheckResult = Pick<AppUpdateSnapshot, "status" | "available" | "error">;
type AppUpdateInitialState = Pick<AppUpdateSnapshot, "autoCheckEnabled"> & Partial<AppUpdateSnapshot>;

export interface AppUpdateAdapter {
	readonly supported: boolean;
	check(): Promise<AppUpdateCheckResult | null>;
	download(update: AppUpdateInfo, onProgress: (progress: AppUpdateProgress) => void): Promise<void>;
	install(update: AppUpdateInfo): Promise<void>;
	listen?(onSnapshot: (snapshot: AppUpdateSnapshot) => void): Promise<() => void>;
	loadSnapshot?(): Promise<AppUpdateInitialState>;
	setAutoCheck?(enabled: boolean): Promise<void>;
}

export interface AppUpdateServiceOptions {
	currentVersion: string;
	adapter?: AppUpdateAdapter;
	autoCheckEnabled?: boolean;
	checkIntervalMs?: number;
	now?: () => number;
}

export interface AppUpdateService {
	getSnapshot(): AppUpdateSnapshot;
	subscribe(listener: (snapshot: AppUpdateSnapshot) => void): () => void;
	start(): void;
	whenReady?(): Promise<void>;
	stop(): void;
	setAutoCheckEnabled(enabled: boolean): void;
	checkForUpdates(options?: { force?: boolean }): Promise<AppUpdateSnapshot>;
	downloadUpdate(): Promise<AppUpdateSnapshot>;
	installUpdate(): Promise<AppUpdateSnapshot>;
	dispose(): void;
}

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

interface NativeSnapshot {
	status: AppUpdateStatus;
	currentVersion: string;
	available: { version: string; date: string | null; notes: string | null } | null;
	error: AppUpdateError | null;
	progress: { downloadedBytes: number; totalBytes: number | null } | null;
	lastCheckedAt: number | null;
	autoCheckEnabled: boolean;
}

function fromNativeSnapshot(value: NativeSnapshot): AppUpdateSnapshot {
	const { available, progress } = value;
	return {
		currentVersion: value.currentVersion,
		status: value.status,
		available: available ? {
			version: available.version,
			date: available.date ?? undefined,
			notes: available.notes ?? undefined,
		} : undefined,
		error: value.error ?? undefined,
		progress: progress ? {
			downloaded: progress.downloadedBytes,
			total: progress.totalBytes ?? undefined,
		} : undefined,
		lastCheckedAt: value.lastCheckedAt == null ? undefined : value.lastCheckedAt * 1000,
		autoCheckEnabled: value.autoCheckEnabled,
	};
}

/** The renderer talks to the Rust app-managed updater, never to plugin state. */
export function createTauriAppUpdateAdapter(): AppUpdateAdapter {
	if (import.meta.env.DEV && isAppUpdatePreview()) return createPreviewUpdateAdapter();
	if (!isInstalledTauriDesktop()) return createBrowserAppUpdateAdapter();
	const request = async (command: string, args?: Record<string, unknown>) => {
		const { invoke } = await import("@tauri-apps/api/core");
		return fromNativeSnapshot(await invoke<NativeSnapshot>(command, args));
	};
	return {
		supported: true,
		async listen(onSnapshot) {
			const { listen } = await import("@tauri-apps/api/event");
			return listen<NativeSnapshot>("app-update-snapshot", ({ payload }) => {
				onSnapshot(fromNativeSnapshot(payload));
			});
		},
		loadSnapshot: () => request("app_update_snapshot"),
		check: () => request("app_update_check"),
		async download(update) {
			if (!update.version) throw { code: "update-resource-missing", message: "更新资源已失效，请重新检查。", retryable: true };
			await request("app_update_download");
		},
		async install(update) {
			if (!update.version) throw { code: "update-resource-missing", message: "更新资源已失效，请重新检查。", retryable: true };
			await request("app_update_install");
		},
		async setAutoCheck(enabled) {
			await request("app_update_set_auto_check", { enabled });
		},
	};
}

export function createAppUpdateService({
	currentVersion,
	adapter = createTauriAppUpdateAdapter(),
	autoCheckEnabled = true,
	checkIntervalMs = DEFAULT_CHECK_INTERVAL_MS,
	now = Date.now,
}: AppUpdateServiceOptions): AppUpdateService {
	let snapshot = initialSnapshot(currentVersion, autoCheckEnabled);
	const listeners = new Set<(next: AppUpdateSnapshot) => void>();
	let checkPromise: Promise<AppUpdateSnapshot> | undefined;
	let downloadPromise: Promise<AppUpdateSnapshot> | undefined;
	let installPromise: Promise<AppUpdateSnapshot> | undefined;
	let started: Promise<void> | undefined;
	let unlisten: (() => void) | undefined;
	let generation = 0;

	const publish = (next: AppUpdateSnapshot): void => {
		snapshot = next;
		for (const listener of listeners) listener(snapshot);
	};
	const publishError = (cause: unknown): AppUpdateSnapshot => {
		const error = normalizeError(cause);
		publish({ ...snapshot, status: "error", progress: undefined, error });
		return snapshot;
	};

	// Only the host schedules checks. A newly opened console can already have
	// an available version, a download in flight, or a deferred installation.
	async function connect(session: number): Promise<void> {
		if (!adapter.supported) {
			publish({ ...snapshot, status: "unsupported" });
			return;
		}
		if (adapter.listen) {
			const stop = await adapter.listen(next => {
				if (session === generation) publish(next);
			});
			if (session !== generation) return stop();
			unlisten = stop;
		}
		if (adapter.loadSnapshot) {
			const beforeRead = snapshot;
			const initial = await adapter.loadSnapshot();
			// A broadcast or a local action can overtake the initial IPC reply.
			if (session === generation && snapshot === beforeRead) publish({ ...snapshot, ...initial });
		}
	}

	const service: AppUpdateService = {
		getSnapshot: () => snapshot,
		subscribe(listener) {
			listeners.add(listener);
			listener(snapshot);
			return () => listeners.delete(listener);
		},
		start() {
			if (started) return;
			const session = ++generation;
			started = connect(session).catch(cause => {
				if (session === generation) publishError(cause);
			});
		},
		whenReady: () => started ?? Promise.resolve(),
		stop() {
			generation++;
			started = undefined;
			unlisten?.();
			unlisten = undefined;
		},
		setAutoCheckEnabled(enabled) {
			const previous = snapshot.autoCheckEnabled;
			publish({ ...snapshot, autoCheckEnabled: enabled, autoCheckError: undefined });
			void adapter.setAutoCheck?.(enabled).catch(() => {
				if (snapshot.autoCheckEnabled !== enabled) return;
				publish({ ...snapshot, autoCheckEnabled: previous, autoCheckError: "保存失败，请重试" });
			});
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
			publish({ ...snapshot, status: "checking", available: undefined, error: undefined, progress: undefined });
			checkPromise = adapter.check()
				.then((result) => {
					// A simultaneous host check can return its in-flight status. Its
					// final broadcast may have reached this window before the reply.
					if (snapshot.status !== "checking") return snapshot;
					if (result && adapter.listen) {
						publish({ ...snapshot, ...result });
						return snapshot;
					}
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
				.catch((cause) => snapshot.status === "checking" ? publishError(cause) : snapshot)
				.finally(() => {
					checkPromise = undefined;
				});
			return checkPromise;
		},
		downloadUpdate() {
			if (downloadPromise) return downloadPromise;
			if (!adapter.supported) return Promise.resolve(publishError({ code: "unsupported", message: "浏览器预览不提供应用内更新。", retryable: false }));
			if (["checking", "downloading", "ready", "installing"].includes(snapshot.status)) return Promise.resolve(snapshot);
			if (!snapshot.available) return Promise.resolve(publishError({ code: "no-update", message: "当前没有可下载的更新。", retryable: false }));
			const update = snapshot.available;
			publish({ ...snapshot, status: "downloading", progress: { downloaded: 0 }, error: undefined });
			downloadPromise = (async () => {
				try {
					await adapter.download(update, (progress) => publish({ ...snapshot, status: "downloading", progress }));
					if (snapshot.status === "downloading") publish({ ...snapshot, status: "ready", progress: undefined });
				} catch (cause) {
					if (snapshot.status === "downloading") publishError(cause);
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
				} catch (cause) {
					if (snapshot.status !== "installing") return snapshot;
					const error = normalizeError(cause);
					if (error.retryable) {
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
			listeners.clear();
		},
	};

	return service;
}
