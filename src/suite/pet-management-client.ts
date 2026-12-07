import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { PetManagementCommand, PetManagementWorkspaceBinding } from './pet-management-contract';

/**
 * 外部管理通道的 main 执行器 IPC 客户端（ZP-2026-0155）。
 *
 * 原生窄管理通道只允许 `main` 窗口扫描、认领与回写；查询结果写 responses、
 * 写操作终态写 receipts，均由原生侧落盘。与安装 job 客户端同构：invoke 与
 * 事件监听可注入，便于测试与不同运行时装配。
 */

export const MANAGEMENT_PENDING_EVENT = 'management-pending';

export interface PetManagementInfo {
	schemaVersion: number;
	protocolVersion: number;
	instanceId: string;
	runEpoch: number;
	commands: PetManagementCommand[];
}

export interface PetManagementClaimedRequest {
	requestId: string;
	kind: 'query' | 'write';
	command: PetManagementCommand;
	operationId?: string;
	suiteId?: string;
	expectedRevision?: number;
	executionEpoch: number;
}

export interface PetManagementExecutorRegistration {
	executorId: string;
	epoch: number;
}

/** canonical 提交证据三态；confirmed 附带原提交 revision。 */
export interface PetManagementOperationEvidence {
	status: 'confirmed' | 'absent' | 'unknown';
	committedRevision?: number;
}

/** 助理工作区只读探测；不创建目录、不读 state.json 正文。 */
export interface PetManagementSpaceProbeResult {
	status: 'exists' | 'absent' | 'unknown';
	/** 该 suite 当时绑定的工作区类型（ZP-2026-0181）。 */
	binding?: PetManagementWorkspaceBinding;
	spaceId?: string;
	archived?: {
		schemaVersion?: number | null;
		originalSuiteId?: string;
		lastKnownName?: string | null;
		registeredAt?: string | null;
	} | null;
}

export interface PetManagementClient {
	info(): Promise<PetManagementInfo>;
	scan(): Promise<{ accepted: number; hasPending: boolean; inboxScanDeferred: boolean }>;
	registerExecutor(executorId: string): Promise<PetManagementExecutorRegistration>;
	claim(executorId: string): Promise<PetManagementClaimedRequest | null>;
	writeResponse(requestId: string, executorId: string, response: unknown): Promise<void>;
	complete(operationId: string, executorId: string, receipt: unknown): Promise<void>;
	onPending(listener: () => void): Promise<UnlistenFn>;
	operationEvidence(operationId: string): Promise<PetManagementOperationEvidence>;
	spaceProbe(suiteId: string): Promise<PetManagementSpaceProbeResult>;
}

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
type Listen = <T>(
	event: string,
	handler: (event: { payload: T }) => void,
) => Promise<UnlistenFn>;

export function createTauriPetManagementClient(
	call: Invoke = invoke,
	listenEvent: Listen = listen,
): PetManagementClient {
	return {
		async info() {
			return await call('management_info') as PetManagementInfo;
		},
		async scan() {
			return await call('management_scan') as Awaited<ReturnType<PetManagementClient['scan']>>;
		},
		async registerExecutor(executorId) {
			return await call('management_register_executor', { executorId }) as PetManagementExecutorRegistration;
		},
		async claim(executorId) {
			try {
				return await call('management_claim', { executorId }) as PetManagementClaimedRequest | null;
			} catch (error) {
				if (String(error).includes('no-pending-request')) {
					return null;
				}
				throw error;
			}
		},
		async writeResponse(requestId, executorId, response) {
			await call('management_write_response', { requestId, executorId, response });
		},
		async complete(operationId, executorId, receipt) {
			await call('management_complete', { operationId, executorId, receipt });
		},
		async onPending(listener) {
			return await listenEvent<unknown>(MANAGEMENT_PENDING_EVENT, () => listener());
		},
		async operationEvidence(operationId) {
			return await call('preferences_operation_evidence', { operationId }) as PetManagementOperationEvidence;
		},
		async spaceProbe(suiteId) {
			return await call('management_space_probe', { suiteId }) as PetManagementSpaceProbeResult;
		},
	};
}
