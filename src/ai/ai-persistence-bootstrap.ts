import {
	createMemoryAiCredentialStore,
	createIntentAiCredentialStore,
	type AiCredentialStore,
} from "./ai-credential-store";
import {
	type AiSettingsStore,
	createStorageAiSettingsStore,
} from "./ai-settings-store";
import { createTauriAppScopedAiSettingsStore, type AiSettingsLoadStage } from "./ai-settings-persistence";
import { listenForAiSettingsReloadRequests } from "./ai-settings-reload-signal";
import { createTauriLocalFileAiCredentialIntentDriver } from "./ai-tauri-credential-persistence";
import { isTauriRuntime } from "../shell/runtime-environment";

/**
 * AI 配置持久化统一 bootstrap（ZP-2026-0084）。
 *
 * 控制台与聊天窗口通过同一状态机解析 settings / credential store：
 * - Tauri 桌面 → `<profile>/data/settings/ai-settings.json` 与本机凭据文件（路径由原生
 *   按用户 profile 解析，ZP-2026-0181），
 *   加载失败或超时进入 degraded，不允许静默回退 localStorage / 内存实现；
 * - 纯浏览器（npm run dev demo）→ 显式 browser-local（localStorage 设置 +
 *   内存凭据，标记 volatile），它不是桌面事实源；
 * - 超时后底层加载继续执行，晚到的成功结果会恢复 ready 并通知订阅者；
 *   degraded 状态提供 retry 重新加载 canonical。
 */

export const AI_PERSISTENCE_BOOTSTRAP_TIMEOUT_MS = 1500;

/** 历史 origin 标签表示桌面持久化；具体目录由 settings / credential store 决定。 */
export type AiPersistenceOrigin = "app-local-data" | "browser-local";

/** degraded 原因：timeout = 加载窗口内未完成（晚到结果仍可能恢复）；load-failed = canonical 读取失败。 */
export type AiPersistenceFailureReason = "timeout" | "load-failed";

export interface AiPersistenceReady {
	status: "ready";
	origin: AiPersistenceOrigin;
	aiSettingsStore: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	/** browser-local 凭据只存在于当前页面会话（显式浏览器沙箱），不写桌面事实源。 */
	volatileCredentials: boolean;
}

export interface AiPersistenceDegraded {
	status: "degraded";
	origin: "app-local-data";
	reason: AiPersistenceFailureReason;
	/** First failed canonical read boundary. Raw errors are intentionally discarded. */
	failureSource?: AiPersistenceFailureSource;
	failureStage?: AiPersistenceFailureStage;
}

export type AiPersistenceFailureSource = "settings" | "credentials";
export type AiPersistenceFailureStage = AiSettingsLoadStage
	| "credential-ref-list"
	| "unknown";

export type AiPersistenceOutcome = AiPersistenceReady | AiPersistenceDegraded;

export interface AiPersistenceBootstrapHandle {
	getOutcome(): AiPersistenceOutcome | undefined;
	/** 首个 outcome（超时窗口结束或底层确定失败/成功）；不会 reject。 */
	whenSettled(): Promise<AiPersistenceOutcome>;
	/** 任一 ready（含晚到结果与重试）；不会 reject。 */
	whenReady(): Promise<AiPersistenceReady>;
	subscribe(listener: (outcome: AiPersistenceOutcome) => void): () => void;
	/** degraded 时重新加载 canonical；ready 状态下是 no-op。 */
	retry(): Promise<AiPersistenceOutcome>;
}

export interface BootstrapAiPersistenceOptions {
	timeoutMs?: number;
	isTauri?: () => boolean;
	/** 测试注入的 canonical 构造器；默认走 Tauri AppData store 与本机凭据文件。 */
	createCanonicalStores?: () => {
		settings: Promise<AiSettingsStore>;
		credentials: Promise<AiCredentialStore>;
	};
	/** browser-local 的设置存储；默认 window.localStorage。 */
	browserSettingsStorage?: Pick<Storage, "getItem" | "setItem">;
}

/**
 * 显式 browser-local 持久化（ZP-2026-0084）：注入 storage 的浏览器 demo /
 * 测试通道。localStorage 承载设置、内存实现承载凭据（易失），都不是桌面
 * 事实源；调用方必须以注入 storage 声明浏览器/测试语义，生产桌面路径
 * 不得调用。
 */
export function createBrowserLocalAiPersistenceOutcome(
	browserSettingsStorage: Pick<Storage, "getItem" | "setItem">,
): AiPersistenceReady {
	return {
		status: "ready",
		origin: "browser-local",
		aiSettingsStore: createStorageAiSettingsStore(browserSettingsStorage),
		aiCredentialStore: createMemoryAiCredentialStore(),
		volatileCredentials: true,
	};
}

interface Deferred<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
}

function createDeferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((resolvePromise) => {
		resolve = resolvePromise;
	});
	return { promise, resolve };
}

function sameOutcome(
	previous: AiPersistenceOutcome | undefined,
	next: AiPersistenceOutcome,
): boolean {
	if (!previous || previous.status !== next.status) {
		return false;
	}
	return previous.status === "degraded" && next.status === "degraded"
		? previous.reason === next.reason
			&& previous.failureSource === next.failureSource
			&& previous.failureStage === next.failureStage
		: true;
}

function failureStageFor(
	error: unknown,
	failureSource: AiPersistenceFailureSource,
): AiPersistenceFailureStage {
	if (failureSource === "credentials") return "credential-ref-list";
	if (typeof error !== "object" || error === null) return "unknown";
	const stage = (error as { failureStage?: unknown }).failureStage;
	return stage === "settings-file-reload"
		|| stage === "settings-initial-migration"
		? stage
		: "unknown";
}

function resolveBrowserSettingsStorage(
	options: BootstrapAiPersistenceOptions,
): Pick<Storage, "getItem" | "setItem"> {
	if (options.browserSettingsStorage) {
		return options.browserSettingsStorage;
	}

	const storage = (globalThis as { localStorage?: Storage }).localStorage;
	if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
		// 无 localStorage 的环境（部分测试运行时）退化为内存实现；这是
		// browser-local 沙箱内部的读取载体，不影响桌面 canonical 语义。
		const map = new Map<string, string>();
		return {
			getItem: (key: string) => map.get(key) ?? null,
			setItem: (key: string, value: string) => void map.set(key, value),
		};
	}
	return storage;
}

function resolveLegacyStorage(): Pick<Storage, "getItem" | "setItem"> | undefined {
	const storage = (globalThis as { localStorage?: Storage }).localStorage;
	if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
		return undefined;
	}
	return storage;
}

/**
 * 生产 canonical store 工厂（ZP-2026-0084）。
 *
 * 导出供隔离 E2E 的故障注入层复用它构造 **真实** store，再在同一 seam 上
 * 注入延迟 / 挂起（`src/bootstrap/e2e-ai-persistence-fault.ts`）。导出本身
 * 不改变默认行为：`bootstrapAiPersistence` 的缺省实现仍是本函数。
 */
export function createDefaultAiPersistenceStores(): {
	settings: Promise<AiSettingsStore>;
	credentials: Promise<AiCredentialStore>;
} {
	let settingsLoadStage: AiSettingsLoadStage = "settings-file-reload";
	const settings = createTauriAppScopedAiSettingsStore({
		legacyStorage: resolveLegacyStorage(),
		onLoadStage: (stage) => { settingsLoadStage = stage; },
	}).catch(() => {
		throw { failureStage: settingsLoadStage };
	});
	return {
		settings: settings.then((store) => {
			// ZP-2026-0139：`--reload-ai-settings` 信号到达时重读设置文件；
			// best-effort，监听失败不影响窗口的其它 AI 能力。
			void listenForAiSettingsReloadRequests(store).catch(() => undefined);
			return store;
		}),
		// ZP-2026-0085：桌面凭据走 intent store——只持有已配置 ref 集合，
		// 明文只在发起 provider 请求前按单个 ref 原生解析。
		credentials: createIntentAiCredentialStore(
			createTauriLocalFileAiCredentialIntentDriver(),
		),
	};
}

/**
 * 窗口级共享 bootstrap（ZP-2026-0084）：同一 WebView 内的所有 AI 消费者
 * （控制台 / 聊天 / 快速输入 / 故事 / responder 兜底）复用同一 handle，
 * 避免各自创建第二份持久化实例或隐式 fallback。晚到恢复与重试由各表面
 * 订阅同一状态机；测试用 `bootstrapAiPersistence` 显式构造隔离实例。
 */
let defaultBootstrapHandle: AiPersistenceBootstrapHandle | undefined;

export function getDefaultAiPersistenceBootstrap(): AiPersistenceBootstrapHandle {
	defaultBootstrapHandle ??= bootstrapAiPersistence();
	return defaultBootstrapHandle;
}

/** 测试隔离：重置窗口级共享单例。 */
export function resetDefaultAiPersistenceBootstrapForTests(): void {
	defaultBootstrapHandle = undefined;
}

export function bootstrapAiPersistence(
	options: BootstrapAiPersistenceOptions = {},
): AiPersistenceBootstrapHandle {
	const isTauri = options.isTauri ?? isTauriRuntime;

	// 纯浏览器 demo：显式 browser-local，永不触碰桌面事实源。
	if (!isTauri()) {
		const ready = createBrowserLocalAiPersistenceOutcome(
			resolveBrowserSettingsStorage(options),
		);
		return {
			getOutcome: () => ready,
			whenSettled: () => Promise.resolve(ready),
			whenReady: () => Promise.resolve(ready),
			subscribe: () => () => undefined,
			retry: () => Promise.resolve(ready),
		};
	}

	const listeners = new Set<(outcome: AiPersistenceOutcome) => void>();
	const settled = createDeferred<AiPersistenceOutcome>();
	const ready = createDeferred<AiPersistenceReady>();
	const createCanonicalStores = options.createCanonicalStores ?? createDefaultAiPersistenceStores;
	const timeoutMs = options.timeoutMs ?? AI_PERSISTENCE_BOOTSTRAP_TIMEOUT_MS;
	let outcome: AiPersistenceOutcome | undefined;
	let attempt = 0;
	let manualAttempt: Promise<AiPersistenceOutcome> | undefined;

	function publish(next: AiPersistenceOutcome): void {
		if (sameOutcome(outcome, next)) {
			return;
		}
		outcome = next;
		settled.resolve(next);
		if (next.status === "ready") {
			ready.resolve(next);
		}
		for (const listener of [...listeners]) {
			listener(next);
		}
	}

	function loadCanonical(): Promise<AiPersistenceOutcome> {
		const currentAttempt = ++attempt;
		const isStale = (): boolean => currentAttempt !== attempt;
		const result = createDeferred<AiPersistenceOutcome>();
		let timedOut = false;
		let rejected = false;

		function finish(next: AiPersistenceOutcome): void {
			result.resolve(next);
			if (!isStale()) publish(next);
		}

		const timer = setTimeout(() => {
			timedOut = true;
			finish({ status: "degraded", origin: "app-local-data", reason: "timeout" });
		}, timeoutMs);

		const rejectLoad = (failureSource?: AiPersistenceFailureSource, error?: unknown): void => {
			clearTimeout(timer);
			if (timedOut || rejected) return;
			rejected = true;
			finish({
				status: "degraded",
				origin: "app-local-data",
				reason: "load-failed",
				...(failureSource ? { failureSource, failureStage: failureStageFor(error, failureSource) } : {}),
			});
		};

		try {
			const stores = createCanonicalStores();
			const settings = stores.settings.catch((error) => {
				rejectLoad("settings", error);
				throw error;
			});
			const credentials = stores.credentials.catch((error) => {
				rejectLoad("credentials", error);
				throw error;
			});
			void Promise.all([settings, credentials]).then(
				([aiSettingsStore, aiCredentialStore]) => {
					clearTimeout(timer);
					finish({
						status: "ready",
						origin: "app-local-data",
						aiSettingsStore,
						aiCredentialStore,
						volatileCredentials: false,
					});
				},
				() => undefined,
			);
		} catch {
			rejectLoad();
		}
		return result.promise;
	}

	void loadCanonical();

	return {
		getOutcome: () => outcome,
		whenSettled: () => settled.promise,
		whenReady: () => ready.promise,
		subscribe(listener) {
			listeners.add(listener);
			if (outcome) {
				listener(outcome);
			}
			return () => {
				listeners.delete(listener);
			};
		},
		retry() {
			if (outcome?.status === "ready") return Promise.resolve(outcome);
			manualAttempt ??= loadCanonical().finally(() => { manualAttempt = undefined; });
			return manualAttempt;
		},
	};
}
