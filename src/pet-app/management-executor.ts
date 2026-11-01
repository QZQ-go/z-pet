import type {
	PetManagementClaimedRequest,
	PetManagementClient,
} from '../suite/pet-management-client';
import {
	createTauriPetManagementClient,
} from '../suite/pet-management-client';
import {
	PET_MANAGEMENT_PROTOCOL_VERSION,
	PET_MANAGEMENT_SCHEMA_VERSION,
	type PetManagementCommand,
	type PetManagementErrorCode,
} from '../suite/pet-management-contract';
import type { PetSuiteManagementFacade } from '../state/pet-suite-management';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { isTauriRuntime } from './runtime-environment';

/**
 * main WebView 的外部管理执行器（ZP-2026-0155）。
 *
 * 与安装执行器同构的生命周期：注册（epoch 抢注）→ 周期扫描 inbox → 认领
 * pending → 查询经套组管理 façade 计算 → 响应 / 回执由原生侧落盘。聊天与
 * 控制台窗口的存活不影响执行；webview 重载后重新注册并复位 running 记录。
 *
 * 扫描节奏：固定间隔（默认 2s）+ `management-pending` 事件触发；inbox 为空时
 * 单次 readdir 即返回，不做忙轮询。管理通道不做 spawn 唤醒，避免实例退出后
 * 意外冷启动。
 */

export interface PetManagementExecutorOptions {
	client: PetManagementClient;
	facade: PetSuiteManagementFacade;
	/** 测试注入；缺省 `mgmt-main-<random hex>`。 */
	createExecutorId?: () => string;
	/** 扫描间隔；默认 2000ms。 */
	scanIntervalMs?: number;
	onDiagnostic?: (message: string, detail?: Record<string, string | number | boolean | null>) => void;
}

export interface PetManagementExecutorHandle {
	executorId: string;
	stop(): void;
}

const DEFAULT_SCAN_INTERVAL_MS = 2000;

function createMainManagementExecutorId(): string {
	const cryptoRef = (globalThis as { crypto?: Crypto }).crypto;
	const random = cryptoRef?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
	return `mgmt-main-${random.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
}

/** 非阻塞启动：注册失败记诊断并返回 undefined，不阻断主窗口装配。 */
export async function startMainPetManagementExecutor(
	options: PetManagementExecutorOptions,
): Promise<PetManagementExecutorHandle | undefined> {
	const client = options.client;
	const facade = options.facade;
	const scanIntervalMs = options.scanIntervalMs ?? DEFAULT_SCAN_INTERVAL_MS;
	const createExecutorId = options.createExecutorId ?? createMainManagementExecutorId;

	function notifyDiagnostic(message: string, detail?: Record<string, string | number | boolean | null>): void {
		try {
			options.onDiagnostic?.(message, detail);
		} catch {
			// 诊断回调异常不得影响执行器。
		}
	}

	const info = await client.info();
	if (info.protocolVersion !== PET_MANAGEMENT_PROTOCOL_VERSION) {
		notifyDiagnostic('management protocol mismatch', {
			expected: PET_MANAGEMENT_PROTOCOL_VERSION,
			observed: info.protocolVersion,
		});
		return undefined;
	}

	const executorId = createExecutorId();
	await client.registerExecutor(executorId);

	let stopped = false;
	let drainInFlight = false;
	const timer = setInterval(() => {
		void drain();
	}, scanIntervalMs);
	const unlisten = await client.onPending(() => {
		void drain();
	});

	async function drain(): Promise<void> {
		if (stopped || drainInFlight) {
			return;
		}
		drainInFlight = true;
		try {
			// 认领直至清空 pending；再扫描一次 inbox，让本轮到达的投递立即入队。
			for (let index = 0; index < 64; index += 1) {
				const claimed = await client.claim(executorId);
				if (!claimed) {
					break;
				}
				await handleClaimed(claimed);
			}
			await client.scan();
		} catch (error) {
			notifyDiagnostic('management executor drain failed', {
				message: error instanceof Error ? error.message : String(error),
			});
		} finally {
			drainInFlight = false;
		}
	}

	function responseEnvelope(
		command: PetManagementCommand,
		status: 'ok' | 'failed',
		code: PetManagementErrorCode | 'ok',
		result?: unknown,
	): Record<string, unknown> {
		return {
			schemaVersion: PET_MANAGEMENT_SCHEMA_VERSION,
			instanceId: info.instanceId,
			command,
			status,
			code,
			...(result !== undefined ? { result } : {}),
		};
	}

	async function handleClaimed(claimed: PetManagementClaimedRequest): Promise<void> {
		try {
			if (claimed.kind === 'query') {
				await handleQuery(claimed);
				return;
			}
			// 写命令尚未开放受理（原生侧已拒绝）；防御性回执，不执行任何变更。
			await client.complete(claimed.requestId, executorId, {
				schemaVersion: PET_MANAGEMENT_SCHEMA_VERSION,
				instanceId: info.instanceId,
				command: claimed.command,
				operationId: claimed.requestId,
				request: {
					suiteId: claimed.suiteId ?? '',
				},
				status: 'failed',
				code: 'unsupported-command',
				receivedAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			});
		} catch (error) {
			notifyDiagnostic('management request handling failed', {
				requestId: claimed.requestId,
				command: claimed.command,
				message: error instanceof Error ? error.message : String(error),
			});
		}
	}

	async function handleQuery(claimed: PetManagementClaimedRequest): Promise<void> {
		const command = claimed.command;
		let response: Record<string, unknown>;

		switch (command) {
			case 'suite-list': {
				const outcome = facade.listSuites();
				response = outcome.status === 'ready'
					? responseEnvelope(command, 'ok', 'ok', outcome)
					: responseEnvelope(command, 'failed', 'preferences-unavailable');
				break;
			}
			case 'suite-show': {
				const outcome = facade.showSuite(claimed.suiteId ?? '');
				if (outcome.status === 'ready') {
					response = responseEnvelope(command, 'ok', 'ok', outcome);
				} else if (outcome.status === 'suite-not-found') {
					response = responseEnvelope(command, 'failed', 'suite-not-found', {
						revision: outcome.revision,
					});
				} else {
					response = responseEnvelope(command, 'failed', 'preferences-unavailable');
				}
				break;
			}
			case 'suite-delete-preview': {
				const outcome = await facade.previewDeleteSuite(claimed.suiteId ?? '');
				if (outcome.status === 'ready') {
					response = responseEnvelope(command, 'ok', 'ok', outcome);
				} else if (outcome.status === 'suite-not-found') {
					response = responseEnvelope(command, 'failed', 'suite-not-found', {
						revision: outcome.revision,
					});
				} else {
					response = responseEnvelope(command, 'failed', 'preferences-unavailable');
				}
				break;
			}
			default:
				response = responseEnvelope(command, 'failed', 'unsupported-command');
		}

		await client.writeResponse(claimed.requestId, executorId, response);
	}

	// 启动即扫描一次：处理应用离线期间可能积压的投递。
	void drain();

	return {
		executorId,
		stop() {
			stopped = true;
			clearInterval(timer);
			void unlisten();
		},
	};
}

/** main 窗口装配入口：非 Tauri 运行时返回 undefined。 */
export function startDefaultPetManagementExecutor(
	facade: PetSuiteManagementFacade,
): PetManagementExecutorHandle | undefined {
	if (!isTauriRuntime()) {
		return undefined;
	}

	let handle: PetManagementExecutorHandle | undefined;
	void startMainPetManagementExecutor({
		client: createTauriPetManagementClient(),
		facade,
		onDiagnostic: (message, detail) => {
			recordRendererDiagnostic({
				surface: 'main',
				category: 'management-executor',
				severity: 'warn',
				message,
				payload: detail,
			});
		},
	}).then((started) => {
		handle = started;
	}).catch((error: unknown) => {
		recordRendererDiagnostic({
			surface: 'main',
			category: 'management-executor-failed',
			severity: 'warn',
			message: 'management executor could not start',
			error,
		});
	});

	// 同步返回占位 handle：stop 幂等，等待启动完成后再生效。
	return {
		executorId: 'pending',
		stop() {
			handle?.stop();
		},
	};
}
