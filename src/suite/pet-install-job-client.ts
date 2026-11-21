import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

/**
 * Online package install jobs (ZP-2026-0153).
 *
 * The running app owns the job: any entry point submits an immutable payload
 * snapshot and queries the persisted result, while only the `main` webview
 * claims and executes. No caller has to keep a chat turn, a window or an
 * in-memory preview alive for an accepted install to finish.
 */

export type InstallJobStatus =
	| 'received'
	| 'validating'
	| 'queued'
	| 'installing'
	| 'committed'
	| 'failed';

export type InstallJobOrigin = 'console' | 'assistant' | 'hatch' | 'external';

export interface InstallJobResult {
	suiteId: string;
	suiteName: string;
	assetCount: number;
	committedRevision: number;
	contentSummary?: string;
}

export interface InstallJobSummary {
	operationId: string;
	requestId: string;
	instanceId: string;
	origin: string;
	sourceKind: 'zpet' | 'zip' | 'directory' | 'recovery';
	payloadSha256: string;
	payloadBytes: number;
	contentPolicyVersion: number;
	plannedSuiteId: string;
	packageInstanceId: string;
	operationKind?: 'install' | 'upgrade' | 'restore';
	expectedRevision?: number;
	expectedPayloadSha256?: string;
	status: InstallJobStatus;
	attempt: number;
	result?: InstallJobResult;
	errorCode?: string;
	createdAt: number;
	updatedAt: number;
}

export interface InstallJobSnapshot extends InstallJobSummary {
	/** Absolute path of the immutable payload snapshot owned by the job. */
	payloadPath: string;
	executionEpoch: number;
}

export interface InstallJobSubmitInput {
	path?: string;
	hatchTaskId?: string;
	operationId: string;
	plannedSuiteId: string;
	packageInstanceId: string;
	operationKind?: 'install' | 'upgrade' | 'restore';
	expectedRevision?: number;
	expectedPayloadSha256?: string;
	origin: InstallJobOrigin;
}

export interface InstallJobCompleteInput {
	operationId: string;
	executorId: string;
	status: 'committed' | 'failed';
	suiteId?: string;
	suiteName?: string;
	assetCount?: number;
	committedRevision?: number;
	contentSummary?: string;
	errorCode?: string;
}

export interface InstallExecutorRegistration {
	executorId: string;
	epoch: number;
}

export interface InstallJobEvent {
	operationId: string;
	status: InstallJobStatus;
	suiteId?: string | null;
}

export const INSTALL_JOB_WAKE_EVENT = 'install-job-wake';
export const INSTALL_JOB_CHANGED_EVENT = 'install-job-changed';

export interface InstallJobClient {
	submit(input: InstallJobSubmitInput): Promise<InstallJobSummary>;
	status(operationId: string): Promise<InstallJobSummary>;
	list(): Promise<InstallJobSummary[]>;
	registerExecutor(executorId: string): Promise<InstallExecutorRegistration>;
	claim(executorId: string): Promise<InstallJobSnapshot | null>;
	markInstalling(operationId: string, executorId: string): Promise<InstallJobSummary>;
	complete(input: InstallJobCompleteInput): Promise<InstallJobSummary>;
	onChanged(listener: (event: InstallJobEvent) => void): Promise<UnlistenFn>;
	onWake(listener: () => void): Promise<UnlistenFn>;
}

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
type Listen = <T>(event: string, handler: (event: { payload: T }) => void) => Promise<UnlistenFn>;

export function createTauriInstallJobClient(
	call: Invoke = invoke,
	listenEvent: Listen = listen,
): InstallJobClient {
	return {
		async submit(input) {
			return await call('install_job_submit', { input }) as InstallJobSummary;
		},
		async status(operationId) {
			return await call('install_job_status', { operationId }) as InstallJobSummary;
		},
		async list() {
			return await call('install_job_list') as InstallJobSummary[];
		},
		async registerExecutor(executorId) {
			return await call('install_job_register_executor', { executorId }) as InstallExecutorRegistration;
		},
		async claim(executorId) {
			return await call('install_job_claim', { executorId }) as InstallJobSnapshot | null;
		},
		async markInstalling(operationId, executorId) {
			return await call('install_job_mark_installing', { operationId, executorId }) as InstallJobSummary;
		},
		async complete(input) {
			return await call('install_job_complete', { input }) as InstallJobSummary;
		},
		async onChanged(listener) {
			return await listenEvent<InstallJobEvent>(INSTALL_JOB_CHANGED_EVENT, (event) => listener(event.payload));
		},
		async onWake(listener) {
			return await listenEvent<unknown>(INSTALL_JOB_WAKE_EVENT, () => listener());
		},
	};
}

export function isInstallJobTerminal(status: InstallJobStatus): boolean {
	return status === 'committed' || status === 'failed';
}
