import {
	bootstrapAiPersistence,
	createDefaultAiPersistenceStores,
	type AiPersistenceBootstrapHandle,
	type AiPersistenceOutcome,
	type AiPersistenceReady,
} from '../ai/ai-persistence-bootstrap';
import type { AiCredentialStore } from '../ai/ai-credential-store';
import type { AiSettingsStore } from '../ai/ai-settings-store';

/**
 * ZP-2026-0084 / ZP-2026-0093：隔离 E2E 的 AI 持久化故障注入 seam。
 *
 * 读权限 / 写权限失败由编排脚本在隔离 profile 上做**真实文件系统注入**
 * （`ops/e2e-ai-fault-injection.mjs`：chmod / icacls / attrib），这条路径不需要
 * 任何前端开关——真实 store 会拿到真实的 EACCES 并走 0084 的降级语义。
 *
 * 只有"加载超时"没有对应的文件系统手段（POSIX 权限只会立刻失败，不会变慢），
 * 所以超时/挂起在这里注入：仍然用生产的 `createDefaultAiPersistenceStores`
 * 构造真实 store，只把**首个 attempt 的 promise 解析**推迟到 bootstrap 超时
 * 窗口之外（`load-delay`）或一直挂起（`load-hang`）。被验证的降级判定、晚到
 * 恢复、retry 与窗口级共享语义全部是生产代码。
 *
 * 该模块只被 `?view=e2e-ai-persistence` 的验收视图引用；生产入口不导入它。
 */

export type AiPersistenceE2eFault =
	| { kind: 'none' }
	/** 首个 attempt 延迟解析：bootstrap 先判 timeout，之后晚到 ready。 */
	| { kind: 'load-delay'; delayMs: number }
	/** 首个 attempt 一直挂起：只能靠 retry 恢复。 */
	| { kind: 'load-hang' };

/** `fault` query 参数的最大延迟，避免误配成分钟级挂起。 */
const MAX_FAULT_DELAY_MS = 60_000;

/**
 * 解析 `fault` query 参数。空值 = 无故障；未知值直接抛错，避免拼写错误被
 * 当成"没有注入"而让 E2E 假装通过。
 */
export function parseAiPersistenceE2eFault(raw: string | null | undefined): AiPersistenceE2eFault {
	const value = (raw ?? '').trim();
	if (!value) return { kind: 'none' };
	if (value === 'load-hang') return { kind: 'load-hang' };
	const delay = /^load-timeout:(\d+)$/.exec(value);
	if (delay) {
		const delayMs = Number(delay[1]);
		if (!Number.isFinite(delayMs) || delayMs <= 0 || delayMs > MAX_FAULT_DELAY_MS) {
			throw new Error(`invalid AI persistence fault delay: ${value}`);
		}
		return { kind: 'load-delay', delayMs };
	}
	throw new Error(`unknown AI persistence fault: ${value}`);
}

export type AiPersistenceE2eBootstrap = {
	handle: AiPersistenceBootstrapHandle;
	/** 状态迁移日志（`ready` / `degraded:<reason>`），只记录真正的状态变化。 */
	transitions: string[];
	/** 每次 ready 发布的 outcome；用于断言晚到结果没有覆盖已就绪实例。 */
	readyOutcomes: AiPersistenceReady[];
	/** 构造 canonical store 的次数（含被降级的 attempt）。 */
	attempts: () => number;
	/** 释放 `load-hang` 的挂起（模拟"故障恢复后底层最后返回"）。 */
	releaseHangingLoad: () => void;
};

export type CreateFaultedAiPersistenceBootstrapOptions = {
	timeoutMs?: number;
	isTauri?: () => boolean;
	/** 测试注入：替代真实 Tauri canonical store。 */
	createStores?: () => { settings: Promise<AiSettingsStore>; credentials: Promise<AiCredentialStore> };
	delay?: (milliseconds: number) => Promise<void>;
};

/**
 * 构造带故障注入的 bootstrap handle。
 *
 * 首个 attempt 按 fault 处理，之后（retry / 晚到恢复）一律使用真实 store，
 * 于是"degraded → 重试 / 晚到 → ready"的每一次迁移都由生产状态机产生。
 */
export function createFaultedAiPersistenceBootstrap(
	fault: AiPersistenceE2eFault,
	options: CreateFaultedAiPersistenceBootstrapOptions = {},
): AiPersistenceE2eBootstrap {
	const createStores = options.createStores ?? createDefaultAiPersistenceStores;
	const delay = options.delay ?? ((milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
	let attempts = 0;
	let releaseHangingLoad: () => void = () => undefined;

	const handle = bootstrapAiPersistence({
		...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
		...(options.isTauri ? { isTauri: options.isTauri } : {}),
		createCanonicalStores: () => {
			attempts += 1;
			const stores = createStores();
			if (attempts > 1 || fault.kind === 'none') return stores;
			if (fault.kind === 'load-delay') {
				const deferred = <T>(value: Promise<T>): Promise<T> => delay(fault.delayMs).then(() => value);
				return { settings: deferred(stores.settings), credentials: deferred(stores.credentials) };
			}
			let release!: () => void;
			const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
			releaseHangingLoad = release;
			return {
				settings: gate.then(() => stores.settings),
				credentials: gate.then(() => stores.credentials),
			};
		},
	});

	const transitions: string[] = [];
	const readyOutcomes: AiPersistenceReady[] = [];
	handle.subscribe((outcome: AiPersistenceOutcome) => {
		transitions.push(outcome.status === 'ready' ? 'ready' : `degraded:${outcome.reason}`);
		if (outcome.status === 'ready') readyOutcomes.push(outcome);
	});

	return {
		handle,
		transitions,
		readyOutcomes,
		attempts: () => attempts,
		releaseHangingLoad: () => releaseHangingLoad(),
	};
}
