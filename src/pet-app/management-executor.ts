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
	petManagementWorkspaceBinding,
} from '../suite/pet-management-contract';
import type { PetSuiteManagementFacade } from '../state/pet-suite-management';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { isTauriRuntime } from './runtime-environment';

/**
 * main WebView 的外部管理执行器（ZP-2026-0155）。
 *
 * 生命周期：注册（epoch 抢注）→ 订阅目录事件并扫描 inbox → 认领
 * pending → 查询经套组管理 façade 计算 → 响应 / 回执由原生侧落盘。聊天与
 * 控制台窗口的存活不影响执行；webview 重载后重新注册并复位 running 记录。
 *
 * 启动、`management-pending` 与低频补扫共用同一个串行循环。扫描时若有可领
 * 请求才进入认领；忙时收到的通知在当前批次结束后触发补扫。
 */

export interface PetManagementExecutorOptions {
	client: PetManagementClient;
	facade: PetSuiteManagementFacade;
	/** 测试注入；缺省 `mgmt-main-<random hex>`。 */
	createExecutorId?: () => string;
	/** 漏通知补扫间隔；默认 20 秒。 */
	scanIntervalMs?: number;
	onDiagnostic?: (message: string, detail?: Record<string, string | number | boolean | null>) => void;
}

export interface PetManagementExecutorHandle {
	executorId: string;
	stop(): void;
}

const DEFAULT_SCAN_INTERVAL_MS = 20_000;

/**
 * 管理 operationId 到 native canonical 的确定性命名空间映射（阶段 A 契约）：
 * `mgmt-<sha256(raw)[0..40]>`，总长 45 ≤ native 128 上限；同一原始 ID 跨通道、
 * 跨重试映射一致，不与安装（`op-*` / `install-*`）或 UI 自动生成 ID 冲突。
 */
export async function managementNativeOperationId(rawOperationId: string): Promise<string> {
	const cryptoRef = (globalThis as { crypto?: Crypto }).crypto;
	const digest = await cryptoRef!.subtle.digest('SHA-256', new TextEncoder().encode(rawOperationId));
	const hex = Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('');
	return `mgmt-${hex.slice(0, 40)}`;
}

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
	let scanRequested = false;
	let unlisten: (() => void) | undefined;
	try {
		unlisten = await client.onPending(requestDrain);
	} catch (error) {
		notifyDiagnostic('management executor subscription failed', {
			message: error instanceof Error ? error.message : String(error),
		});
	}
	const timer = setInterval(requestDrain, scanIntervalMs);

	function requestDrain(): void {
		if (stopped) return;
		scanRequested = true;
		if (!drainInFlight) {
			void drain();
		}
	}

	async function drain(): Promise<void> {
		drainInFlight = true;
		try {
			while (!stopped && scanRequested) {
				scanRequested = false;
				try {
					const { hasPending, inboxScanDeferred } = await client.scan();
					if (!hasPending) continue;
					while (!stopped) {
						const claimed = await client.claim(executorId);
						if (!claimed) break;
						await handleClaimed(claimed);
					}
					scanRequested ||= inboxScanDeferred;
				} catch (error) {
					notifyDiagnostic('management executor drain failed', {
						message: error instanceof Error ? error.message : String(error),
					});
				}
			}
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
			await handleWrite(claimed);
		} catch (error) {
			notifyDiagnostic('management request handling failed', {
				requestId: claimed.requestId,
				command: claimed.command,
				message: error instanceof Error ? error.message : String(error),
			});
		}
	}

	function failureCodeOf(code: string): PetManagementErrorCode {
		if (code.includes('mutation-identity-mismatch')) {
			return 'operation-identity-mismatch';
		}
		switch (code) {
			case 'suite-not-found':
			case 'suite-protected':
			case 'last-suite':
			case 'revision-conflict':
			case 'recovery-slot-unavailable':
			case 'recovery-slot-corrupt':
			case 'preferences-unavailable':
			case 'storage-failure':
			case 'internal-error':
				return code;
			default:
				return 'invalid-request';
		}
	}

	async function handleWrite(claimed: PetManagementClaimedRequest): Promise<void> {
		const rawOperationId = claimed.requestId;
		const nativeOperationId = await managementNativeOperationId(rawOperationId);
		const now = () => new Date().toISOString();
		const baseReceipt = {
			schemaVersion: PET_MANAGEMENT_SCHEMA_VERSION,
			instanceId: info.instanceId,
			command: claimed.command,
			operationId: rawOperationId,
			request: {
				suiteId: claimed.suiteId ?? '',
				...(claimed.expectedRevision !== undefined && claimed.expectedRevision !== null
					? { expectedRevision: claimed.expectedRevision }
					: {}),
			},
		};

		// 恢复门控：已受理但无回执的请求先查 canonical 提交证据。confirmed 用
		// 原提交恢复回执；unknown 停止重放（outcome-unknown），不得重算新切换。
		const evidence = await client.operationEvidence(nativeOperationId);
		if (evidence.status === 'confirmed') {
			await client.complete(rawOperationId, executorId, {
				...baseReceipt,
				status: 'committed',
				result: {
					committedRevision: evidence.committedRevision ?? null,
					// 从提交证据恢复的回执缺少当次状态变换的历史字段，如实留空并标注来源。
					previousSuiteId: null,
					fallbackSuiteId: null,
					activeSuiteId: null,
					evidence: 'canonical-receipt',
				},
				receivedAt: now(),
				updatedAt: now(),
				completedAt: now(),
			});
			return;
		}
		if (evidence.status === 'unknown') {
			await client.complete(rawOperationId, executorId, {
				...baseReceipt,
				status: 'outcome-unknown',
				code: 'storage-failure',
				receivedAt: now(),
				updatedAt: now(),
				completedAt: now(),
			});
			return;
		}

		if (claimed.command === 'suite-activate') {
			const outcome = await facade.activateSuite({
				suiteId: claimed.suiteId ?? '',
				operationId: nativeOperationId,
			});

			if (outcome.status === 'committed') {
				await client.complete(rawOperationId, executorId, {
					...baseReceipt,
					status: 'committed',
					result: {
						committedRevision: outcome.committedRevision,
						previousSuiteId: outcome.previousSuiteId ?? null,
						activeSuiteId: outcome.activeSuiteId,
					},
					receivedAt: now(),
					updatedAt: now(),
					completedAt: now(),
				});
				return;
			}

			if (outcome.status === 'unchanged') {
				// no-op 终态同样持久化：之后当前宠改变，旧请求重试只返回原回执。
				await client.complete(rawOperationId, executorId, {
					...baseReceipt,
					status: 'unchanged',
					result: {
						reason: outcome.reason,
						observedRevision: outcome.observedRevision,
						activeSuiteId: outcome.activeSuiteId,
					},
					receivedAt: now(),
					updatedAt: now(),
					completedAt: now(),
				});
				return;
			}

			await client.complete(rawOperationId, executorId, {
				...baseReceipt,
				status: 'failed',
				code: failureCodeOf(outcome.code),
				result: { retryable: outcome.retryable },
				receivedAt: now(),
				updatedAt: now(),
				completedAt: now(),
			});
			return;
		}

		if (claimed.command === 'suite-delete') {
			const outcome = await facade.deleteSuite({
				suiteId: claimed.suiteId ?? '',
				operationId: nativeOperationId,
				expectedRevision: claimed.expectedRevision ?? 0,
			});

			if (outcome.status === 'committed') {
				// 提交后再探测空间事实，保留范围只报告真实结果；探测失败记 unknown。
				const probe = await client.spaceProbe(claimed.suiteId ?? '');
				await client.complete(rawOperationId, executorId, {
					...baseReceipt,
					status: 'committed',
					result: {
						committedRevision: outcome.committedRevision,
						fallbackSuiteId: outcome.fallbackSuiteId ?? null,
						activeSuiteId: outcome.activeSuiteId,
						retention: {
							assets: 'preserved',
							chats: 'preserved',
							assistantSpace: probe.status,
							...(petManagementWorkspaceBinding(probe)
								? { assistantWorkspace: petManagementWorkspaceBinding(probe) }
								: {}),
						},
					},
					receivedAt: now(),
					updatedAt: now(),
					completedAt: now(),
				});
				return;
			}

			if (outcome.status === 'unchanged') {
				// 删除没有合法的 unchanged：目标缺失 / 最后一只已在 façade 转成
				// 类型化冲突；兜底 internal-error，不包装成删除成功。
				await client.complete(rawOperationId, executorId, {
					...baseReceipt,
					status: 'failed',
					code: 'internal-error',
					result: { retryable: false },
					receivedAt: now(),
					updatedAt: now(),
					completedAt: now(),
				});
				return;
			}

			await client.complete(rawOperationId, executorId, {
				...baseReceipt,
				status: 'failed',
				code: failureCodeOf(outcome.code),
				result: { retryable: outcome.retryable },
				receivedAt: now(),
				updatedAt: now(),
				completedAt: now(),
			});
			return;
		}

		if (claimed.command === 'suite-restore') {
			const outcome = await facade.restoreSuite({
				suiteId: claimed.suiteId ?? '',
				operationId: nativeOperationId,
				expectedRevision: claimed.expectedRevision ?? 0,
			});
			if (outcome.status === 'committed') {
				await client.complete(rawOperationId, executorId, {
					...baseReceipt,
					status: 'committed',
					result: {
						committedRevision: outcome.committedRevision,
						activeSuiteId: outcome.activeSuiteId,
						restoredName: outcome.restoredName ?? null,
						restoredVersion: outcome.restoredVersion ?? null,
						retainedName: outcome.retainedName ?? null,
						retainedVersion: outcome.retainedVersion ?? null,
					},
					receivedAt: now(),
					updatedAt: now(),
					completedAt: now(),
				});
				return;
			}
			if (outcome.status === 'unchanged') {
				await client.complete(rawOperationId, executorId, {
					...baseReceipt,
					status: 'failed',
					code: 'internal-error',
					receivedAt: now(),
					updatedAt: now(),
					completedAt: now(),
				});
				return;
			}
			await client.complete(rawOperationId, executorId, {
				...baseReceipt,
				status: 'failed',
				code: failureCodeOf(outcome.code),
				result: { retryable: outcome.retryable },
				receivedAt: now(),
				updatedAt: now(),
				completedAt: now(),
			});
			return;
		}

		await client.complete(rawOperationId, executorId, {
			...baseReceipt,
			status: 'failed',
			code: 'unsupported-command',
			receivedAt: now(),
			updatedAt: now(),
			completedAt: now(),
		});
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
	requestDrain();

	return {
		executorId,
		stop() {
			stopped = true;
			clearInterval(timer);
			unlisten?.();
			unlisten = undefined;
		},
	};
}

/** main 窗口装配入口：非 Tauri 运行时返回 undefined。 */
export function startDefaultPetManagementExecutor(
	facade: PetSuiteManagementFacade,
	client: PetManagementClient = createTauriPetManagementClient(),
): PetManagementExecutorHandle | undefined {
	if (!isTauriRuntime()) {
		return undefined;
	}

	let handle: PetManagementExecutorHandle | undefined;
	let stopped = false;
	void startMainPetManagementExecutor({
		client,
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
		if (stopped) started?.stop();
		else handle = started;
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
			stopped = true;
			handle?.stop();
		},
	};
}
