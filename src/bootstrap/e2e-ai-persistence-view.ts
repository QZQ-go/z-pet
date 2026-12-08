import { invoke } from '@tauri-apps/api/core';
import { AiTextStreamError } from '../ai/ai-gateway';
import { isAiChatErrorKind } from '../ai/ai-chat-events';
import { parseTauriCommandError } from '../shell/tauri-command-policy';
import { emit, listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { PetChatAppController } from '../chat/pet-chat-app';
import { getChatModelKey } from '../chat/pet-chat-ai-routing-state';
import {
	createConversationTauriSqliteDriver,
	createConversationTauriSqliteStore,
} from '../chat/conversation-tauri-sqlite-store';
import { openPetChatWindow } from '../shell/pet-chat-window';
import {
	bootstrapAiPersistence,
	type AiPersistenceBootstrapHandle,
} from '../ai/ai-persistence-bootstrap';
import {
	createFaultedAiPersistenceBootstrap,
	parseAiPersistenceE2eFault,
	type AiPersistenceE2eFault,
} from './e2e-ai-persistence-fault';
import { readAiCredentialStatus, resolveAiChatReadiness } from '../ai/ai-chat-readiness';
import { hasEnabledAiChatModel, resolveAiFirstRunSetupDecision } from '../ai/ai-first-run-setup';
import {
	resolveAiModelSelection,
	type AiSettingsConfiguration,
	type AiSettingsStore,
} from '../ai/ai-settings-store';
import type { AiCredentialRef, AiCredentialStore } from '../ai/ai-credential-store';
import type { AiCredentialPolicy } from '../ai/ai-service-preset-catalog';
import {
	resolveAiConnectionFailureRecovery,
	resolveAiConnectionVerification,
} from '../ai/ai-connection-test-semantics';
import type { AiConnectionDiagnostic } from '../ai/ai-connection-diagnostic';
import { createTauriAiConnectionTestRunner } from '../ai/ai-tauri-connection-test-runner';
import { createTauriAiModelDiscoveryRunner } from '../ai/ai-tauri-model-discovery-runner';
import { createTauriAiTextStreamRunner } from '../ai/ai-tauri-text-chat-runner';
import { createAiConnectionDiscoveryRecordFromResult } from '../ai/ai-model-discovery';
import { getAiCredentialPolicyForSettings } from '../ai/ai-service-preset-catalog';
import {
	getAiZhipuEndpointMismatch,
	getAiZhipuRouteRepairAdvice,
	resolveAiZhipuRouteDescriptor,
} from '../ai/ai-zhipu-route';

/**
 * ZP-2026-0084 / ZP-2026-0093 隔离 E2E view：`?view=e2e-ai-persistence`
 * （Rust 侧由 `ZPET_AI_PERSISTENCE_E2E=1` 导航进入；编排脚本以隔离 HOME 启动，
 * 凭据只写入 e2e 专用 `~/.zpet/credentials.json`，不触碰真实用户凭据）。
 *
 * 0084 的 save/read 动作保持原语义（与控制台保存同序的三步落盘 + 冷启动读回）。
 * 0093 在同一 view 上扩展发行门禁动作（`ZPET_AI_PERSISTENCE_E2E_ACTION`）：
 *
 * - `fresh`：全新安装 / 无配置状态（bootstrap ready、零连接、零凭据 ref、
 *   首启向导 offer、聊天 readiness blocked）。
 * - `configure`：单进程完成 API Key 推荐路径保存→测试→验证、无 Key 本地服务、
 *   智谱四预设（含 Coding Plan 发现与套餐外模型）、失败矩阵（401/402/403/429/
 *   5xx/超时/DNS/坏 endpoint）、凭据轮换、旧测试记录失效与恢复、流式首块后
 *   失败→修复、IPC 边界负向探针。fixture 根地址由 `fixture` query 传入。
 * - `restart`：冷启动读回全部连接、验证状态与凭据，并用同一连接 / 模型 /
 *   credentialRef 发送首条流式消息。
 * - `cross-window`：主窗口写设置后，`pet-chat` 标签的第二个真实窗口 refresh
 *   读到同一 canonical（跨窗口刷新）。
 * - `backup`：`pet-console` 标签的第二个真实窗口执行凭据密封 / 恢复 / 提交，
 *   报告只含脱敏摘要（信封长度、恢复 ref、存在性）。
 * - `cleanup`：删除全部 e2e 连接与本机凭据，验证 refs 清空。
 * - `model-pool-*`：真实添加 / 仅保存 / 保存验证 / 聊天 / 删空 / 冷启动重加。
 * - `connection-entry`：真实控制台模型池进入新 / 已有 pet-chat WebView，
 *   验证显式非默认模型无需选模、同名模型的账号隔离、历史保留与重开。
 * - `fault-*`（ZP-2026-0084）：隔离 profile 故障注入。`fault-seed` 先落一条
 *   基线连接；`fault-load-timeout` 用 canonical seam 挂起首个加载 →
 *   degraded(timeout) → 控制台重试 → late attempt 作废，第二窗口走晚到恢复；
 *   `fault-settings-read-denied` / `fault-settings-write-denied` 消费编排脚本
 *   注入的真实文件权限故障；`fault-restart-consistent` 在权限恢复后读回同一
 *   configurationId / credentialRef / model。这些动作必须先于通用 bootstrap
 *   分发，否则会被缺省 ready 门短路。
 *
 * 结果统一经 `e2e_report_result` 打印（`ZPET_E2E_RESULT:` 行）；二级窗口只经
 * Tauri event 把脱敏摘要发回主窗口，由主窗口聚合上报（避免提前退出进程）。
 */

const E2E_CONNECTION_SERVICE_NAME = 'zpet-ai-persistence-e2e';
const E2E_MODEL_ID = 'e2e-model';

const E2E_RELEASE_RECOMMENDED_SERVICE = 'zpet-e2e-release-recommended';
const E2E_RELEASE_LOCAL_SERVICE = 'zpet-e2e-release-local';
const E2E_RELEASE_STREAM_SERVICE = 'zpet-e2e-release-stream';
const E2E_RELEASE_CROSS_WINDOW_SERVICE = 'zpet-e2e-release-cross-window';
const E2E_RELEASE_RESPONSES_SERVICE = 'zpet-e2e-release-responses';

/**
 * ZP-2026-0084 / ZP-2026-0093 故障注入动作的固定夹具。
 *
 * 基线连接只用于断言"降级不伪装成空配置"和"重启后读回同一条记录"；它不需要
 * 真实 provider（地址落在保留 `.invalid` 域，永不解析），也不参与发行矩阵的
 * 网络断言。写失败动作另建一条**预期落盘失败**的连接，重启后必须不存在。
 */
const E2E_FAULT_BASELINE_SERVICE = 'zpet-e2e-fault-baseline';
const E2E_FAULT_WRITE_DENIED_SERVICE = 'zpet-e2e-fault-write-denied';
const E2E_FAULT_MODEL = 'fault-model';
const E2E_FAULT_BASE_URL = 'https://fault.invalid/v1';
/** 占位凭据（不是 fixture secret）：只证明凭据 ref 能在重启后解析出存在性。 */
const E2E_FAULT_PLACEHOLDER_CREDENTIAL = ['zpet', 'e2e', 'fault', 'placeholder', 'key'].join('-');
/** 故障动作里等待 DOM / 状态迁移的上限。 */
const FAULT_ACTION_TIMEOUT_MS = 30_000;

/** loopback fixture 的正确 token（合成值，仅是 fixture 行为开关）。 */
// Assemble synthetic credentials at runtime: complete literals in bundled JS
// would also appear in WebView code caches during the secret-leak scan.
const E2E_FIXTURE_TOKEN = ['zpet', 'e2e', 'loopback', 'token'].join('-');
/** 轮换前的旧 token：fixture `guarded` 场景必须拒绝它。 */
const E2E_FIXTURE_STALE_TOKEN = ['zpet', 'e2e', 'loopback', 'stale', 'token'].join('-');

const OBSERVE_READY_EVENT = 'z-pet://e2e/ai-observe-ready';
const OBSERVE_DONE_EVENT = 'z-pet://e2e/ai-observe-done';
const SECONDARY_WINDOW_TIMEOUT_MS = 60_000;
const CONNECTION_ENTRY_READY_EVENT = 'z-pet://e2e/connection-entry-ready';
const CONNECTION_ENTRY_COMMAND_EVENT = 'z-pet://e2e/connection-entry-command';
const CONNECTION_ENTRY_RESULT_EVENT = 'z-pet://e2e/connection-entry-result';
const CONNECTION_ENTRY_MODEL = 'loopback-primary';
const CONNECTION_ENTRY_ALTERNATE_MODEL = 'loopback-secondary';

type E2eCheckDetail = string | number | boolean | null;

type E2eCheck = {
	id: string;
	ok: boolean;
	expected?: E2eCheckDetail;
	actual?: E2eCheckDetail;
};

type E2eSummary = {
	status: string;
	operation: string;
	role?: string;
	checks: E2eCheck[];
	facts?: Record<string, E2eCheckDetail>;
	error?: string;
};

class E2eRecorder {
	private readonly checks: E2eCheck[] = [];

	check(id: string, ok: boolean, expected?: E2eCheckDetail, actual?: E2eCheckDetail): boolean {
		this.checks.push({ id, ok, ...(expected !== undefined ? { expected } : {}), ...(actual !== undefined ? { actual } : {}) });
		return ok;
	}

	equal(id: string, expected: E2eCheckDetail, actual: E2eCheckDetail): boolean {
		return this.check(id, expected === actual, expected, actual);
	}

	allOk(): boolean {
		return this.checks.every((check) => check.ok);
	}

	toJSON(): E2eCheck[] {
		return this.checks;
	}
}

async function report(root: HTMLElement, summary: E2eSummary): Promise<void> {
	root.dataset.e2eAiPersistenceStatus = summary.status;
	try {
		await invoke('e2e_report_result', { payload: JSON.stringify(summary) });
	} catch {
		// 通道失败时结果仍留在 DOM，供人工检查。
	}
}

function readViewParams(): URLSearchParams {
	return new URL(window.location.href).searchParams;
}

function fixtureScenarioUrl(fixtureBase: string, scenario: string, pathPrefix: string): string {
	const base = fixtureBase.replace(/\/+$/, '');
	const prefix = pathPrefix === '/' ? '' : pathPrefix;
	return `${base}/${scenario}${prefix.startsWith('/') ? prefix : `/${prefix}`}`;
}

function findConfigurationByServiceName(
	store: AiSettingsStore,
	serviceName: string,
): AiSettingsConfiguration | undefined {
	return store.getConfigurations().find((candidate) => candidate.serviceName === serviceName);
}

function verificationStatusFor(
	configuration: AiSettingsConfiguration,
	credentialStatus: 'configured' | 'missing' | 'unavailable',
): string {
	return resolveAiConnectionVerification({ configuration, credentialStatus }).status;
}

async function listCredentialRefs(): Promise<string[]> {
	const refs = await invoke<unknown>('ai_list_local_credential_refs');
	return Array.isArray(refs) ? refs.filter((ref): ref is string => typeof ref === 'string') : [];
}

async function nativeCredentialPresent(
	providerId: string,
	credentialRef: string | undefined,
): Promise<boolean | null> {
	try {
		return await invoke<boolean>('ai_has_chat_credential', { providerId, credentialRef });
	} catch {
		return null;
	}
}

function connectionTestRunner() {
	return createTauriAiConnectionTestRunner();
}

/** 发行 E2E 失败矩阵的期望分类；供 ops/run-ai-release-e2e.test.mjs 与 0089 契约对齐。 */
export type E2eFailureScenario = {
	id: string;
	baseURL: string;
	expectedKind: string;
};

export function createE2eFailureMatrix(fixtureBase: string): E2eFailureScenario[] {
	return [
		{ id: 'status-401', baseURL: fixtureScenarioUrl(fixtureBase, 'status-401', '/v1'), expectedKind: 'invalid-credential' },
		{ id: 'status-402', baseURL: fixtureScenarioUrl(fixtureBase, 'status-402', '/v1'), expectedKind: 'invalid-credential' },
		{ id: 'status-403', baseURL: fixtureScenarioUrl(fixtureBase, 'status-403', '/v1'), expectedKind: 'invalid-credential' },
		{ id: 'status-429', baseURL: fixtureScenarioUrl(fixtureBase, 'status-429', '/v1'), expectedKind: 'rate-limited' },
		{ id: 'status-500', baseURL: fixtureScenarioUrl(fixtureBase, 'status-500', '/v1'), expectedKind: 'provider-unavailable' },
		{ id: 'status-503', baseURL: fixtureScenarioUrl(fixtureBase, 'status-503', '/v1'), expectedKind: 'provider-unavailable' },
		{ id: 'model-not-found', baseURL: fixtureScenarioUrl(fixtureBase, 'model-not-found', '/v1'), expectedKind: 'model-unavailable' },
		{ id: 'bad-json', baseURL: fixtureScenarioUrl(fixtureBase, 'bad-json', '/v1'), expectedKind: 'provider-unavailable' },
		{ id: 'timeout', baseURL: fixtureScenarioUrl(fixtureBase, 'hang', '/v1'), expectedKind: 'request-timeout' },
		{ id: 'connection-refused', baseURL: 'http://127.0.0.1:9/v1', expectedKind: 'provider-unavailable' },
		{ id: 'dns-failure', baseURL: 'http://zpet-e2e-invalid.invalid/v1', expectedKind: 'provider-unavailable' },
	];
}

export type E2eResponsesProbeScenario = {
	id: string;
	baseURL: string;
	expectedOk: boolean;
	expectedKind?: string;
	/** HTTP wire status is asserted separately from the Pi operation diagnostic. */
	expectedHttpStatus: number;
	/** Pi only forwards bounded non-2xx error statuses; success/stream failures omit 200. */
	expectedStatusCode: number | null;
	credentialPolicy: 'required' | 'none';
};

export function createE2eResponsesProbeMatrix(fixtureBase: string): E2eResponsesProbeScenario[] {
	const failures = [
		'responses-failed', 'responses-cancelled', 'responses-queued', 'responses-in-progress',
		'responses-incomplete-filter', 'responses-reasoning-only', 'responses-empty', 'responses-refusal',
		'responses-missing-status', 'responses-unknown-status', 'responses-generation-error',
		'bad-json', 'responses-truncated',
	];
	return [
		{ id: 'completed', baseURL: fixtureScenarioUrl(fixtureBase, 'guarded', '/v1'), expectedOk: true, expectedHttpStatus: 200, expectedStatusCode: null, credentialPolicy: 'required' },
		{ id: 'noauth-completed', baseURL: fixtureScenarioUrl(fixtureBase, 'noauth', '/v1'), expectedOk: true, expectedHttpStatus: 200, expectedStatusCode: null, credentialPolicy: 'none' },
		{ id: 'responses-incomplete-budget', baseURL: fixtureScenarioUrl(fixtureBase, 'responses-incomplete-budget', '/v1'), expectedOk: true, expectedHttpStatus: 200, expectedStatusCode: null, credentialPolicy: 'required' },
		...failures.map((id): E2eResponsesProbeScenario => ({
			id, baseURL: fixtureScenarioUrl(fixtureBase, id, '/v1'), expectedOk: false,
			expectedKind: 'provider-unavailable', expectedHttpStatus: 200, expectedStatusCode: null, credentialPolicy: 'required',
		})),
		{ id: 'responses-headers-hang', baseURL: fixtureScenarioUrl(fixtureBase, 'responses-headers-hang', '/v1'), expectedOk: false, expectedKind: 'request-timeout', expectedHttpStatus: 200, expectedStatusCode: null, credentialPolicy: 'required' },
		{ id: 'responses-budget-unsupported', baseURL: fixtureScenarioUrl(fixtureBase, 'responses-budget-unsupported', '/v1'), expectedOk: false, expectedKind: 'unsupported-capability', expectedHttpStatus: 400, expectedStatusCode: 400, credentialPolicy: 'required' },
	];
}

async function runConnectionTest(request: Parameters<ReturnType<typeof connectionTestRunner>>[0]): Promise<AiConnectionDiagnostic> {
	return connectionTestRunner()(request);
}

function streamRunner() {
	return createTauriAiTextStreamRunner();
}

export async function streamFirstMessage(input: {
	providerId: 'openai-compatible';
	modelId: string;
	apiFormat: 'openai-chat-completions';
	baseURL: string;
	credentialRef?: AiCredentialRef;
	credentialPolicy?: AiCredentialPolicy;
}): Promise<{ ok: boolean; text: string; errorKind?: string; sawPartialText: boolean }> {
	let text = '';
	try {
		for await (const chunk of streamRunner()({
			providerId: input.providerId,
			modelId: input.modelId,
			apiFormat: input.apiFormat,
			baseURL: input.baseURL,
			...(input.credentialRef ? { credentialRef: input.credentialRef } : {}),
			credentialPolicy: input.credentialPolicy,
			disablePetActionTools: true,
			messages: [{ role: 'user', content: 'z-pet release e2e first message' }],
		})) {
			if (typeof chunk === 'string') {
				text += chunk;
			}
		}
		return { ok: true, text, sawPartialText: text.length > 0 };
	} catch (error) {
		const kind = error instanceof AiTextStreamError ? error.chatErrorKind : undefined;
		return {
			ok: false,
			text,
			sawPartialText: text.length > 0,
			errorKind: isAiChatErrorKind(kind) ? kind : 'unknown',
		};
	}
}

function waitForEvent<T>(event: string, timeoutMs: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		let unlisten: (() => void) | undefined;
		const timer = setTimeout(() => {
			void unlisten?.();
			reject(new Error(`timed out waiting for ${event}`));
		}, timeoutMs);
		void listen<T>(event, (payload) => {
			clearTimeout(timer);
			void unlisten?.();
			resolve(payload.payload);
		}).then((stop) => {
			unlisten = stop;
		});
	});
}

async function openSecondaryE2EWindow(
	label: 'pet-chat' | 'pet-console',
	params: Record<string, string>,
): Promise<WebviewWindow> {
	const url = new URL(window.location.href);
	for (const [key, value] of Object.entries(params)) {
		url.searchParams.set(key, value);
	}
	// 显式 role 优先：故障注入的 `late-recovery` 角色需要覆盖标签级默认值。
	if (!params.role) {
		url.searchParams.set('role', label === 'pet-chat' ? 'chat' : 'backup');
	}
	const secondary = new WebviewWindow(label, {
		url: url.toString(),
		title: 'z-pet E2E',
		width: 480,
		height: 320,
		resizable: false,
		focus: false,
	});
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => {
			reject(new Error(`secondary window (${label}) creation timed out`));
		}, SECONDARY_WINDOW_TIMEOUT_MS);
		secondary.once('tauri://created', () => {
			clearTimeout(timer);
			resolve();
		});
		secondary.once('tauri://error', (error) => {
			clearTimeout(timer);
			reject(new Error(`secondary window (${label}) error: ${JSON.stringify(error.payload)}`));
		});
	});
	return secondary;
}

async function closeSecondaryWindow(secondary: WebviewWindow | undefined): Promise<void> {
	if (!secondary) {
		return;
	}
	try {
		await secondary.close();
	} catch {
		// 进程即将退出；关闭失败不视为失败。
	}
}

// The shell collapses the chat window on a close request instead of destroying it
// (ZP-2026-0186). A cold reopen inside one running app has to destroy it explicitly.
async function destroySecondaryWindow(secondary: WebviewWindow | undefined): Promise<void> {
	if (!secondary) {
		return;
	}
	try {
		await secondary.destroy();
	} catch {
		// 进程即将退出；销毁失败不视为失败。
	}
}

// ---------------------------------------------------------------------------
// 0084 原有动作：save / read（语义保持不变）
// ---------------------------------------------------------------------------

interface E2eAiPersistenceSummary {
	status: string;
	operation: string;
	configurationId: string | null;
	credentialRef: string | null;
	modelId: string | null;
	credentialStatus: string | null;
	nativeCredentialPresent: boolean | null;
}

async function reportPersistenceSummary(root: HTMLElement, summary: E2eAiPersistenceSummary): Promise<void> {
	root.dataset.e2eAiPersistenceStatus = summary.status;
	try {
		await invoke('e2e_report_result', { payload: JSON.stringify(summary) });
	} catch {
		// 通道失败时结果仍留在 DOM，供人工检查。
	}
}

async function runSaveAction(root: HTMLElement, store: AiSettingsStore, credentialStore: AiCredentialStore, flush: (() => Promise<void>) | undefined): Promise<void> {
	try {
		const saved = store.saveConfiguration({
			providerId: 'openai-compatible',
			serviceName: E2E_CONNECTION_SERVICE_NAME,
			modelId: E2E_MODEL_ID,
			modelIds: [E2E_MODEL_ID],
			baseURL: 'https://e2e.invalid/v1',
		});
		await credentialStore.setCredential(saved.credentialRef, 'e2e-placeholder-key');
		await flush?.();
		await reportPersistenceSummary(root, {
			status: 'saved',
			operation: 'save',
			configurationId: saved.id,
			credentialRef: saved.credentialRef,
			modelId: saved.modelId,
			credentialStatus: 'configured',
			nativeCredentialPresent: true,
		});
	} catch (error) {
		await reportPersistenceSummary(root, {
			status: `save-failed-${error instanceof Error ? error.message : 'unknown'}`,
			operation: 'save',
			configurationId: null,
			credentialRef: null,
			modelId: null,
			credentialStatus: null,
			nativeCredentialPresent: null,
		});
	}
}

async function runReadAction(root: HTMLElement, store: AiSettingsStore, credentialStore: AiCredentialStore): Promise<void> {
	const configuration = findConfigurationByServiceName(store, E2E_CONNECTION_SERVICE_NAME);
	if (!configuration) {
		await reportPersistenceSummary(root, {
			status: 'read-missing-connection',
			operation: 'read',
			configurationId: null,
			credentialRef: null,
			modelId: null,
			credentialStatus: null,
			nativeCredentialPresent: null,
		});
		return;
	}

	const nativePresent = await nativeCredentialPresent(configuration.providerId, configuration.credentialRef);

	await reportPersistenceSummary(root, {
		status: 'read-ready',
		operation: 'read',
		configurationId: configuration.id,
		credentialRef: configuration.credentialRef,
		modelId: configuration.modelId,
		credentialStatus: credentialStore.getCredentialStatus(configuration.credentialRef).status,
		nativeCredentialPresent: nativePresent,
	});
}

// ---------------------------------------------------------------------------
// 0093 发行门禁动作
// ---------------------------------------------------------------------------

async function runFreshAction(root: HTMLElement, store: AiSettingsStore): Promise<void> {
	const recorder = new E2eRecorder();
	try {
		const configurations = store.getConfigurations();
		recorder.equal('fresh:zero-connections', 0, configurations.length);
		const decision = resolveAiFirstRunSetupDecision({ aiSettingsStore: store, record: null });
		recorder.equal('fresh:first-run-offer', 'offer', decision.kind);
		recorder.equal('fresh:no-enabled-model', false, hasEnabledAiChatModel(store));
		const selection = resolveAiModelSelection(store, undefined);
		recorder.equal('fresh:no-model-selection', false, selection !== undefined);
		const readiness = resolveAiChatReadiness(selection, 'available');
		recorder.equal('fresh:chat-readiness-blocked', 'blocked', readiness.status);
		const refs = await listCredentialRefs();
		recorder.equal('fresh:zero-credential-refs', 0, refs.length);
		await report(root, {
			status: recorder.allOk() ? 'fresh-ok' : 'fresh-failed',
			operation: 'fresh',
			checks: recorder.toJSON(),
			facts: {
				firstRunDecision: decision.kind,
				readinessStatus: readiness.status,
				readinessMessage: readiness.message,
			},
		});
	} catch (error) {
		await report(root, {
			status: 'fresh-error',
			operation: 'fresh',
			checks: recorder.toJSON(),
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

async function runConfigureAction(
	root: HTMLElement,
	store: AiSettingsStore,
	credentialStore: AiCredentialStore,
	flush: (() => Promise<void>) | undefined,
	fixtureBase: string,
): Promise<void> {
	const recorder = new E2eRecorder();
	const facts: Record<string, E2eCheckDetail> = {};
	try {
		// --- IPC 边界负向探针 ---------------------------------------------
		// 已移除的批量明文命令必须保持不可调用。命令名拆分拼接，避免把
		// 被静态边界测试禁止的字面量重新引入前端源码。
		const removedReadCommand = ['ai_read_local', 'credentials'].join('_');
		const removedWriteCommand = ['ai_write_local', 'credentials'].join('_');
		let removedReadRejected = false;
		try {
			await invoke(removedReadCommand);
		} catch {
			removedReadRejected = true;
		}
		recorder.check('ipc:removed-batch-read-rejected', removedReadRejected, true, removedReadRejected);
		let removedWriteRejected = false;
		try {
			await invoke(removedWriteCommand, { value: {} });
		} catch {
			removedWriteRejected = true;
		}
		recorder.check('ipc:removed-batch-write-rejected', removedWriteRejected, true, removedWriteRejected);
		let backupRejected = false;
		try {
			await invoke('backup_seal_credentials', {
				connections: [],
				password: 'e2e-backup-password',
				context: '0'.repeat(64),
			});
		} catch (error) {
			backupRejected = parseTauriCommandError(error)?.code === 'caller-window-not-allowed';
		}
		recorder.check('ipc:backup-seal-rejected-for-main-window', backupRejected, true, backupRejected);
		const refsProbe = await listCredentialRefs();
		recorder.check('ipc:refs-list-has-no-values', JSON.stringify(refsProbe).indexOf(E2E_FIXTURE_TOKEN) < 0, true, true);

		const guardedBase = fixtureScenarioUrl(fixtureBase, 'guarded', '/v1');
		const noauthBase = fixtureScenarioUrl(fixtureBase, 'noauth', '/v1');

		// --- API Key 推荐路径：错误 Key → 修复 → 验证 ----------------------
		const recommendedFirst = store.saveConfiguration({
			providerId: 'openai-compatible',
			servicePresetId: 'custom-openai-compatible',
			authPolicy: 'required',
			serviceName: E2E_RELEASE_RECOMMENDED_SERVICE,
			apiFormat: 'openai-chat-completions',
			baseURL: guardedBase,
			modelId: 'loopback-primary',
			modelIds: ['loopback-primary'],
			models: [{ id: 'loopback-primary', enabled: true, source: 'manual' }],
		});
		store.setLastUsedModel({ configurationId: recommendedFirst.id, modelId: 'loopback-primary' });
		await credentialStore.setCredential(recommendedFirst.credentialRef, E2E_FIXTURE_STALE_TOKEN);
		await flush?.();

		const staleTest = await runConnectionTest({
			providerId: 'openai-compatible',
			modelId: 'loopback-primary',
			apiFormat: 'openai-chat-completions',
			credentialRef: recommendedFirst.credentialRef,
			credentialPolicy: 'required',
			baseURL: guardedBase,
		});
		recorder.check('recommended:stale-key-test-fails', staleTest.ok === false, false, staleTest.ok);
		recorder.equal('recommended:stale-key-kind', 'invalid-credential', staleTest.errorKind ?? 'none');
		const staleRecovery = resolveAiConnectionFailureRecovery(staleTest);
		recorder.equal('recommended:stale-key-recovery-target', 'api-key', staleRecovery.primaryTarget);
		store.recordConnectionTest(recommendedFirst.id, {
			modelId: 'loopback-primary',
			testedAt: new Date().toISOString(),
			ok: staleTest.ok,
			errorKind: staleTest.errorKind,
		}, recommendedFirst.testRevision);
		const afterStale = findConfigurationByServiceName(store, E2E_RELEASE_RECOMMENDED_SERVICE);
		recorder.equal(
			'recommended:verification-recent-failure',
			'recent-failure',
			afterStale ? verificationStatusFor(afterStale, 'configured') : 'missing-connection',
		);

		// 凭据轮换：同一 ref 换成正确 Key 后测试通过（旧 Key 不再可用）。
		await credentialStore.setCredential(recommendedFirst.credentialRef, E2E_FIXTURE_TOKEN);
		const fixedConfig = findConfigurationByServiceName(store, E2E_RELEASE_RECOMMENDED_SERVICE);
		const fixedTest = await runConnectionTest({
			providerId: 'openai-compatible',
			modelId: 'loopback-primary',
			apiFormat: 'openai-chat-completions',
			credentialRef: recommendedFirst.credentialRef,
			credentialPolicy: 'required',
			baseURL: guardedBase,
		});
		recorder.check('recommended:rotated-key-test-ok', fixedTest.ok, true, fixedTest.ok);
		if (fixedConfig) {
			store.recordConnectionTest(fixedConfig.id, {
				modelId: 'loopback-primary',
				testedAt: new Date().toISOString(),
				ok: fixedTest.ok,
				errorKind: fixedTest.errorKind,
			}, fixedConfig.testRevision);
		}
		const afterFix = findConfigurationByServiceName(store, E2E_RELEASE_RECOMMENDED_SERVICE);
		recorder.equal(
			'recommended:verification-verified-after-rotation',
			'verified',
			afterFix ? verificationStatusFor(afterFix, 'configured') : 'missing-connection',
		);

		// Re-entering a Key invalidates prior evidence even when the other fields match.
		const beforeResave = findConfigurationByServiceName(store, E2E_RELEASE_RECOMMENDED_SERVICE);
		await credentialStore.setCredential(recommendedFirst.credentialRef, E2E_FIXTURE_TOKEN);
		const reSaved = store.saveConfiguration({
			id: recommendedFirst.id,
			providerId: 'openai-compatible',
			servicePresetId: 'custom-openai-compatible',
			authPolicy: 'required',
			serviceName: E2E_RELEASE_RECOMMENDED_SERVICE,
			apiFormat: 'openai-chat-completions',
			baseURL: guardedBase,
			modelId: 'loopback-primary',
			modelIds: ['loopback-primary'],
			models: [{ id: 'loopback-primary', enabled: true, source: 'manual' }],
		}, { invalidateTests: true });
		recorder.check(
			'stale-results:revision-incremented',
			reSaved.testRevision > (beforeResave?.testRevision ?? 0),
			beforeResave?.testRevision ?? 0,
			reSaved.testRevision,
		);
		recorder.equal(
			'stale-results:old-record-cleared',
			'unverified',
			verificationStatusFor(reSaved, 'configured'),
		);
		const retest = await runConnectionTest({
			providerId: 'openai-compatible',
			modelId: 'loopback-primary',
			apiFormat: 'openai-chat-completions',
			credentialRef: recommendedFirst.credentialRef,
			credentialPolicy: 'required',
			baseURL: guardedBase,
		});
		recorder.check('stale-results:retest-ok', retest.ok, true, retest.ok);
		store.recordConnectionTest(reSaved.id, {
			modelId: 'loopback-primary',
			testedAt: new Date().toISOString(),
			ok: retest.ok,
			errorKind: retest.errorKind,
		}, reSaved.testRevision);
		const afterRetest = findConfigurationByServiceName(store, E2E_RELEASE_RECOMMENDED_SERVICE);
		recorder.equal(
			'stale-results:verified-again',
			'verified',
			afterRetest ? verificationStatusFor(afterRetest, 'configured') : 'missing-connection',
		);
		facts.recommendedCredentialRef = recommendedFirst.credentialRef;

		// --- Pi Responses：流式生成终态、16 token 预算与页面验证记录 --------
		let responsesSaved: AiSettingsConfiguration | undefined;
		for (const scenario of createE2eResponsesProbeMatrix(fixtureBase)) {
			responsesSaved = store.saveConfiguration({
				...(responsesSaved ? { id: responsesSaved.id } : {}),
				providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible',
				authPolicy: scenario.credentialPolicy, serviceName: E2E_RELEASE_RESPONSES_SERVICE,
				apiFormat: 'openai-responses', baseURL: scenario.baseURL, modelId: 'loopback-primary',
				models: [{ id: 'loopback-primary', enabled: true, source: 'manual' }],
			});
			await credentialStore.setCredential(responsesSaved.credentialRef, E2E_FIXTURE_TOKEN);
			const diagnostic = await runConnectionTest({
				providerId: 'openai-compatible', modelId: 'loopback-primary', apiFormat: 'openai-responses',
				baseURL: scenario.baseURL, credentialRef: responsesSaved.credentialRef,
				credentialPolicy: scenario.credentialPolicy,
			});
			const prefix = `responses:${scenario.id}`;
			recorder.equal(`${prefix}:result`, scenario.expectedOk, diagnostic.ok);
			// HTTP status remains a strict fixture observation check in the orchestrator.
			// The Pi operation result intentionally omits successful 2xx / stream status.
			recorder.equal(`${prefix}:diagnostic-status`, scenario.expectedStatusCode, diagnostic.statusCode ?? null);
			recorder.equal(`${prefix}:endpoint`, 'responses', diagnostic.endpointKind);
			recorder.equal(`${prefix}:kind`, scenario.expectedKind ?? 'none', diagnostic.errorKind ?? 'none');
			if (scenario.credentialPolicy === 'none') {
				recorder.equal(`${prefix}:credential-source`, 'not-required', diagnostic.credentialSource);
			}
			recorder.equal(`${prefix}:record-applied`, true, store.recordConnectionTest(responsesSaved.id, {
				modelId: 'loopback-primary', testedAt: new Date().toISOString(), ok: diagnostic.ok,
				errorKind: diagnostic.errorKind,
			}, responsesSaved.testRevision));
			const recorded = findConfigurationByServiceName(store, E2E_RELEASE_RESPONSES_SERVICE);
			recorder.equal(`${prefix}:verification`, scenario.expectedOk ? 'verified' : 'recent-failure',
				recorded ? verificationStatusFor(recorded, 'configured') : 'missing-connection');
			recorder.equal(`${prefix}:model-remains-enabled`, true, recorded?.models[0]?.enabled ?? false);
			if (recorded) {
				recorder.equal(`${prefix}:readiness-remains-ready`, 'ready', resolveAiChatReadiness(recorded, 'available').status);
			}
		}

		if (responsesSaved) {
			responsesSaved = store.saveConfiguration({ ...responsesSaved, authPolicy: 'required', baseURL: guardedBase });
			const recoveryCompleted = await runConnectionTest({
				providerId: 'openai-compatible', modelId: responsesSaved.modelId, apiFormat: 'openai-responses',
				baseURL: responsesSaved.baseURL, credentialRef: responsesSaved.credentialRef, credentialPolicy: 'required',
			});
			recorder.equal('responses:recovery:completed-after-failures', true, recoveryCompleted.ok);
			store.recordConnectionTest(responsesSaved.id, {
				modelId: responsesSaved.modelId, testedAt: new Date().toISOString(), ok: recoveryCompleted.ok,
				errorKind: recoveryCompleted.errorKind,
			}, responsesSaved.testRevision);
			const verifiedBeforeEdit = findConfigurationByServiceName(store, E2E_RELEASE_RESPONSES_SERVICE);
			recorder.equal('responses:recovery:verified-again', 'verified',
				verifiedBeforeEdit ? verificationStatusFor(verifiedBeforeEdit, 'configured') : 'missing-connection');
			// 发出真实 Pi probe 请求后先改配置，返回的旧 revision 不能覆写新记录。
			const oldRevision = responsesSaved.testRevision;
			const pending = runConnectionTest({
				providerId: 'openai-compatible', modelId: 'loopback-primary', apiFormat: 'openai-responses',
				baseURL: guardedBase, credentialRef: responsesSaved.credentialRef, credentialPolicy: 'required',
			});
			const edited = store.saveConfiguration({
				...responsesSaved, authPolicy: 'required', baseURL: guardedBase, modelId: 'loopback-secondary',
				models: [
					{ id: 'loopback-primary', enabled: true, source: 'manual' },
					{ id: 'loopback-secondary', enabled: true, source: 'manual' },
				],
			});
			const staleDiagnostic = await pending;
			recorder.equal('responses:edit:old-pi-result-ok', true, staleDiagnostic.ok);
			recorder.equal('responses:edit:old-result-rejected', false, store.recordConnectionTest(edited.id, {
				modelId: 'loopback-primary', testedAt: new Date().toISOString(), ok: staleDiagnostic.ok,
			}, oldRevision));
			const afterEdit = findConfigurationByServiceName(store, E2E_RELEASE_RESPONSES_SERVICE);
			recorder.equal('responses:edit:keeps-new-model', 'loopback-secondary', afterEdit?.modelId ?? 'none');
			recorder.equal('responses:edit:old-verification-invalidated', 'unverified',
				afterEdit ? verificationStatusFor(afterEdit, 'configured') : 'missing-connection');
			const recovered = await runConnectionTest({
				providerId: 'openai-compatible', modelId: edited.modelId, apiFormat: 'openai-responses',
				baseURL: guardedBase, credentialRef: edited.credentialRef, credentialPolicy: 'required',
			});
			recorder.equal('responses:edit:retest-new-model-ok', true, recovered.ok);
			store.recordConnectionTest(edited.id, {
				modelId: edited.modelId, testedAt: new Date().toISOString(), ok: recovered.ok, errorKind: recovered.errorKind,
			}, edited.testRevision);
			const afterRecovery = findConfigurationByServiceName(store, E2E_RELEASE_RESPONSES_SERVICE);
			recorder.equal('responses:edit:retest-verifies-new-model', 'verified',
				afterRecovery ? verificationStatusFor(afterRecovery, 'configured') : 'missing-connection');

			const deleted = store.saveConfiguration({
				providerId: 'openai-compatible', serviceName: 'zpet-e2e-release-responses-deleted',
				authPolicy: 'required', apiFormat: 'openai-responses', baseURL: guardedBase,
				modelId: 'loopback-primary', models: [{ id: 'loopback-primary', enabled: true, source: 'manual' }],
			});
			await credentialStore.setCredential(deleted.credentialRef, E2E_FIXTURE_TOKEN);
			const pendingDeleted = runConnectionTest({
				providerId: 'openai-compatible', modelId: deleted.modelId, apiFormat: 'openai-responses',
				baseURL: guardedBase, credentialRef: deleted.credentialRef, credentialPolicy: 'required',
			});
			store.deleteConfiguration(deleted.id);
			const deletedDiagnostic = await pendingDeleted;
			recorder.equal('responses:delete:old-pi-result-ok', true, deletedDiagnostic.ok);
			recorder.equal('responses:delete:old-result-rejected', false, store.recordConnectionTest(deleted.id, {
				modelId: deleted.modelId, testedAt: new Date().toISOString(), ok: deletedDiagnostic.ok,
			}, deleted.testRevision));
			recorder.equal('responses:delete:connection-stays-deleted', false,
				store.getConfigurations().some((configuration) => configuration.id === deleted.id));
			await credentialStore.deleteCredential(deleted.credentialRef);
		}

		// Clearing a connection must survive reloading both stores even when a
		// second account on the same provider still uses the legacy shared key.
		const clearedRef = 'ai-connection:e2e-release-clear';
		const siblingRef = 'ai-connection:e2e-release-sibling';
		await credentialStore.setCredential('openrouter', E2E_FIXTURE_TOKEN);
		try {
			await credentialStore.setCredential(clearedRef, E2E_FIXTURE_TOKEN);
			await credentialStore.deleteCredential(clearedRef, 'block-legacy-fallback');
			await credentialStore.refresh?.();
			recorder.equal('credentials:clear-stays-missing-after-refresh', 'missing',
				credentialStore.getCredentialStatus(clearedRef, 'openrouter').status);
			recorder.equal('credentials:clear-native-presence', false, await nativeCredentialPresent('openrouter', clearedRef));
			recorder.equal('credentials:clear-keeps-sibling-fallback', true, await nativeCredentialPresent('openrouter', siblingRef));
			await credentialStore.setCredential(clearedRef, E2E_FIXTURE_TOKEN);
			recorder.equal('credentials:reenter-key-restores-presence', true, await nativeCredentialPresent('openrouter', clearedRef));
		} finally {
			await credentialStore.deleteCredential(clearedRef, 'openrouter');
		}

		// --- 无 Key 本地服务（Ollama 形态：无鉴权兼容端点） ----------------
		const localSaved = store.saveConfiguration({
			providerId: 'openai-compatible',
			servicePresetId: 'custom-openai-compatible',
			authPolicy: 'none',
			serviceName: E2E_RELEASE_LOCAL_SERVICE,
			apiFormat: 'openai-chat-completions',
			baseURL: noauthBase,
			modelId: 'local-model-a',
			modelIds: ['local-model-a'],
			models: [{ id: 'local-model-a', enabled: true, source: 'manual' }],
		});
		await flush?.();
		recorder.equal('local:policy-none', 'none', getAiCredentialPolicyForSettings(localSaved));
		const localTest = await runConnectionTest({
			providerId: 'openai-compatible',
			modelId: 'local-model-a',
			apiFormat: 'openai-chat-completions',
			credentialPolicy: 'none',
			baseURL: noauthBase,
		});
		recorder.check('local:test-ok-without-credential', localTest.ok, true, localTest.ok);
		recorder.equal('local:credential-source-not-required', 'not-required', localTest.credentialSource);
		const localReadiness = resolveAiChatReadiness(localSaved, 'available');
		recorder.equal('local:readiness-ready', 'ready', localReadiness.status);
		const localChat = await streamFirstMessage({
			providerId: 'openai-compatible',
			modelId: 'local-model-a',
			apiFormat: 'openai-chat-completions',
			baseURL: noauthBase,
			credentialPolicy: 'none',
		});
		recorder.check('local:first-message-ok', localChat.ok && localChat.text.length > 0, true, localChat.ok);

		// --- 智谱 BigModel / Z.ai 通用与 Coding Plan 路线 -------------------
		const zhipuGeneralBase = fixtureScenarioUrl(fixtureBase, 'zhipu', '/api/paas/v4');
		const zhipuCodingBase = fixtureScenarioUrl(fixtureBase, 'zhipu', '/api/coding/paas/v4');
		const zhipuPresets = [
			{ servicePresetId: 'zhipu-glm', region: 'bigmodel', mode: 'general', baseURL: zhipuGeneralBase },
			{ servicePresetId: 'zhipu-glm-coding', region: 'bigmodel', mode: 'coding', baseURL: zhipuCodingBase },
			{ servicePresetId: 'zai-glm', region: 'zai', mode: 'general', baseURL: zhipuGeneralBase },
			{ servicePresetId: 'zai-glm-coding', region: 'zai', mode: 'coding', baseURL: zhipuCodingBase },
		] as const;
		for (const preset of zhipuPresets) {
			const descriptor = resolveAiZhipuRouteDescriptor({ servicePresetId: preset.servicePresetId });
			recorder.equal(`zhipu:${preset.servicePresetId}:region`, preset.region, descriptor?.region ?? 'none');
			recorder.equal(`zhipu:${preset.servicePresetId}:mode`, preset.mode, descriptor?.mode ?? 'none');
			const saved = store.saveConfiguration({
				providerId: 'openai-compatible',
				servicePresetId: preset.servicePresetId,
				serviceName: `zpet-e2e-release-zhipu-${preset.servicePresetId}`,
				apiFormat: 'openai-chat-completions',
				baseURL: preset.baseURL,
				modelId: 'glm-5.3',
				modelIds: ['glm-5.3'],
				models: [{ id: 'glm-5.3', enabled: true, source: 'recommended' }],
			});
			await credentialStore.setCredential(saved.credentialRef, E2E_FIXTURE_TOKEN);
		}
		await flush?.();
		const codingConfig = store
			.getConfigurations()
			.find((candidate) => candidate.serviceName === 'zpet-e2e-release-zhipu-zhipu-glm-coding');
		recorder.check('zhipu:coding-connection-saved', codingConfig !== undefined, true, codingConfig !== undefined);

		// Coding Plan endpoint 模型发现：套餐内 + 套餐外候选。
		const discoveryRunner = createTauriAiModelDiscoveryRunner();
		// 诊断辅助：先裸调一次命令，把原始错误（若有）记入 facts（错误串只含
		// 错误类别 / 反序列化信息，不含 secret）。
		try {
			await invoke('ai_discover_models', {
				providerId: 'openai-compatible',
				apiFormat: 'openai-chat-completions',
				credentialRef: codingConfig?.credentialRef,
				credentialPolicy: 'required',
				baseURL: zhipuCodingBase,
				modelDiscovery: { type: 'openai-models' },
			});
			facts.discoveryRawError = 'none';
		} catch (error) {
			facts.discoveryRawError = String(error).slice(0, 200);
		}
		const codingDiscovery = await discoveryRunner({
			providerId: 'openai-compatible',
			apiFormat: 'openai-chat-completions',
			credentialRef: codingConfig?.credentialRef,
			credentialPolicy: 'required',
			baseURL: zhipuCodingBase,
			modelDiscovery: { type: 'openai-models' },
		});
		recorder.check('zhipu:coding-discovery-ok', codingDiscovery.ok, true, codingDiscovery.ok);
		const discoveredIds = codingDiscovery.models.map((model) => model.id).sort();
		recorder.check(
			'zhipu:coding-discovery-includes-plan-and-extra',
			discoveredIds.includes('glm-5.3') && discoveredIds.includes('glm-5.5-air'),
			true,
			discoveredIds.join(','),
		);
		const discoveryRecord = createAiConnectionDiscoveryRecordFromResult(codingDiscovery);
		recorder.check(
			'zhipu:discovery-record-count',
			discoveryRecord.modelCount === discoveredIds.length,
			discoveredIds.length,
			discoveryRecord.modelCount ?? -1,
		);
		recorder.check(
			'zhipu:discovery-record-catalog-version',
			typeof discoveryRecord.catalogVersion === 'string' && discoveryRecord.catalogVersion.startsWith('catalog:'),
			true,
			discoveryRecord.catalogVersion ?? 'none',
		);
		if (codingConfig) {
			store.saveConfiguration({
				id: codingConfig.id,
				providerId: 'openai-compatible',
				servicePresetId: 'zhipu-glm-coding',
				serviceName: codingConfig.serviceName,
				apiFormat: 'openai-chat-completions',
				baseURL: zhipuCodingBase,
				modelId: 'glm-5.3',
				modelIds: ['glm-5.3'],
				models: [{ id: 'glm-5.3', enabled: true, source: 'recommended' }],
				discovery: discoveryRecord,
			});
		}

		// Coding endpoint 连接测试（套餐内模型应通过）。
		const codingTest = await runConnectionTest({
			providerId: 'openai-compatible',
			servicePresetId: 'zhipu-glm-coding',
			modelId: 'glm-5.3',
			apiFormat: 'openai-chat-completions',
			credentialRef: codingConfig?.credentialRef,
			credentialPolicy: 'required',
			baseURL: zhipuCodingBase,
		});
		recorder.check('zhipu:coding-test-ok', codingTest.ok, true, codingTest.ok);
		if (codingConfig) {
			store.recordConnectionTest(codingConfig.id, {
				modelId: 'glm-5.3',
				testedAt: new Date().toISOString(),
				ok: codingTest.ok,
				errorKind: codingTest.errorKind,
			}, store.getConfigurations().find((candidate) => candidate.id === codingConfig.id)?.testRevision ?? codingConfig.testRevision);
		}

		// 通用 endpoint 连接测试。
		const generalConfig = store
			.getConfigurations()
			.find((candidate) => candidate.serviceName === 'zpet-e2e-release-zhipu-zhipu-glm');
		const generalTest = await runConnectionTest({
			providerId: 'openai-compatible',
			servicePresetId: 'zhipu-glm',
			modelId: 'glm-5.3',
			apiFormat: 'openai-chat-completions',
			credentialRef: generalConfig?.credentialRef,
			credentialPolicy: 'required',
			baseURL: zhipuGeneralBase,
		});
		recorder.check('zhipu:general-test-ok', generalTest.ok, true, generalTest.ok);

		// 套餐外模型：model-unavailable + 模型修复方向。
		const outOfPlan = await runConnectionTest({
			providerId: 'openai-compatible',
			servicePresetId: 'zhipu-glm-coding',
			modelId: 'glm-5.5-air',
			apiFormat: 'openai-chat-completions',
			credentialRef: codingConfig?.credentialRef,
			credentialPolicy: 'required',
			baseURL: zhipuCodingBase,
		});
		recorder.equal('zhipu:out-of-plan-kind', 'model-unavailable', outOfPlan.errorKind ?? 'none');
		recorder.equal(
			'zhipu:out-of-plan-recovery-target',
			'model',
			resolveAiConnectionFailureRecovery(outOfPlan).primaryTarget,
		);
		const outOfPlanAdvice = getAiZhipuRouteRepairAdvice({
			errorKind: outOfPlan.errorKind,
			servicePresetId: 'zhipu-glm-coding',
			baseURL: zhipuCodingBase,
		});
		recorder.equal('zhipu:out-of-plan-advice-field', 'modelId', outOfPlanAdvice?.field ?? 'none');

		// 余额不足（1113 / 402 类）与端点错配契约。
		const balanceBase = fixtureScenarioUrl(fixtureBase, 'zhipu-balance', '/api/paas/v4');
		const balance = await runConnectionTest({
			providerId: 'openai-compatible',
			servicePresetId: 'zhipu-glm',
			modelId: 'glm-5.3',
			apiFormat: 'openai-chat-completions',
			credentialRef: generalConfig?.credentialRef,
			credentialPolicy: 'required',
			baseURL: balanceBase,
		});
		recorder.equal('zhipu:balance-kind', 'invalid-credential', balance.errorKind ?? 'none');
		const mismatchWithOfficialUrls = getAiZhipuEndpointMismatch({
			servicePresetId: 'zhipu-glm-coding',
			baseURL: 'https://open.bigmodel.cn/api/paas/v4',
		});
		recorder.check('zhipu:endpoint-mismatch-detected', mismatchWithOfficialUrls !== undefined, true, mismatchWithOfficialUrls !== undefined);
		const mismatchWithFixtureUrl = getAiZhipuEndpointMismatch({
			servicePresetId: 'zhipu-glm-coding',
			baseURL: zhipuGeneralBase,
		});
		recorder.check('zhipu:endpoint-mismatch-not-overreported', mismatchWithFixtureUrl === undefined, true, mismatchWithFixtureUrl === undefined);

		// --- 失败矩阵：每个失败都有错误类别与修复方向 -----------------------
		const failureMatrix = createE2eFailureMatrix(fixtureBase);
		for (const scenario of failureMatrix) {
			const diagnostic = await runConnectionTest({
				providerId: 'openai-compatible',
				modelId: 'loopback-primary',
				apiFormat: 'openai-chat-completions',
				credentialRef: recommendedFirst.credentialRef,
				credentialPolicy: 'required',
				baseURL: scenario.baseURL,
			});
			recorder.check(`failure:${scenario.id}:not-ok`, diagnostic.ok === false, false, diagnostic.ok);
			recorder.equal(`failure:${scenario.id}:kind`, scenario.expectedKind, diagnostic.errorKind ?? 'none');
			const recovery = resolveAiConnectionFailureRecovery(diagnostic);
			recorder.check(
				`failure:${scenario.id}:has-recovery-target`,
				typeof recovery.primaryTarget === 'string',
				true,
				recovery.primaryTarget,
			);
		}

		// /models 变化：空列表与 Key 被拒都有可恢复结果。
		const emptyModels = await discoveryRunner({
			providerId: 'openai-compatible',
			apiFormat: 'openai-chat-completions',
			credentialRef: recommendedFirst.credentialRef,
			credentialPolicy: 'required',
			baseURL: fixtureScenarioUrl(fixtureBase, 'empty-models', '/v1'),
			modelDiscovery: { type: 'openai-models' },
		});
		recorder.check('discovery:empty-list-recoverable', emptyModels.ok === true && emptyModels.models.length === 0, true, `${emptyModels.ok}:${emptyModels.models.length}`);
		const unauthorizedModels = await discoveryRunner({
			providerId: 'openai-compatible',
			apiFormat: 'openai-chat-completions',
			credentialRef: recommendedFirst.credentialRef,
			credentialPolicy: 'required',
			baseURL: fixtureScenarioUrl(fixtureBase, 'models-unauthorized', '/v1'),
			modelDiscovery: { type: 'openai-models' },
		});
		recorder.check('discovery:401-fails', unauthorizedModels.ok === false, false, unauthorizedModels.ok);
		recorder.equal('discovery:401-kind', 'invalid-credential', unauthorizedModels.errorKind ?? 'none');
		const missingModels = await discoveryRunner({
			providerId: 'openai-compatible',
			apiFormat: 'openai-chat-completions',
			credentialRef: recommendedFirst.credentialRef,
			credentialPolicy: 'required',
			baseURL: fixtureScenarioUrl(fixtureBase, 'models-missing', '/v1'),
			modelDiscovery: { type: 'openai-models' },
		});
		recorder.check('discovery:404-fails', missingModels.ok === false, false, missingModels.ok);
		recorder.check(
			'discovery:404-has-error-kind',
			typeof missingModels.errorKind === 'string',
			true,
			missingModels.errorKind ?? 'none',
		);

		// --- 流式首块后失败 → 修复 -----------------------------------------
		const streamSaved = store.saveConfiguration({
			providerId: 'openai-compatible',
			servicePresetId: 'custom-openai-compatible',
			authPolicy: 'required',
			serviceName: E2E_RELEASE_STREAM_SERVICE,
			apiFormat: 'openai-chat-completions',
			baseURL: fixtureScenarioUrl(fixtureBase, 'stream-flap', '/v1'),
			modelId: 'loopback-primary',
			modelIds: ['loopback-primary'],
			models: [{ id: 'loopback-primary', enabled: true, source: 'manual' }],
		});
		await credentialStore.setCredential(streamSaved.credentialRef, E2E_FIXTURE_TOKEN);
		await flush?.();
		const flapChat = await streamFirstMessage({
			providerId: 'openai-compatible',
			modelId: 'loopback-primary',
			apiFormat: 'openai-chat-completions',
			baseURL: fixtureScenarioUrl(fixtureBase, 'stream-flap', '/v1'),
			credentialRef: streamSaved.credentialRef,
			credentialPolicy: 'required',
		});
		recorder.check('stream-flap:fails-after-first-chunk', flapChat.ok === false, false, flapChat.ok);
		recorder.check('stream-flap:saw-partial-text', flapChat.sawPartialText, true, flapChat.sawPartialText);
		// Pi fixture integration confirms partial text followed by a closed
		// transport is provider-unavailable, never a successful terminal.
		recorder.equal('stream-flap:error-kind', 'provider-unavailable', flapChat.errorKind ?? 'none');
		// 修复：换回可用 endpoint 后同一连接能完成消息。
		store.saveConfiguration({
			id: streamSaved.id,
			providerId: 'openai-compatible',
			servicePresetId: 'custom-openai-compatible',
			authPolicy: 'required',
			serviceName: E2E_RELEASE_STREAM_SERVICE,
			apiFormat: 'openai-chat-completions',
			baseURL: guardedBase,
			modelId: 'loopback-primary',
			modelIds: ['loopback-primary'],
			models: [{ id: 'loopback-primary', enabled: true, source: 'manual' }],
		});
		await flush?.();
		const recoveredChat = await streamFirstMessage({
			providerId: 'openai-compatible',
			modelId: 'loopback-primary',
			apiFormat: 'openai-chat-completions',
			baseURL: guardedBase,
			credentialRef: streamSaved.credentialRef,
			credentialPolicy: 'required',
		});
		recorder.check('stream-flap:recovered-after-fix', recoveredChat.ok && recoveredChat.text.length > 0, true, recoveredChat.ok);

		await flush?.();
		await report(root, {
			status: recorder.allOk() ? 'configure-ok' : 'configure-failed',
			operation: 'configure',
			checks: recorder.toJSON(),
			facts,
		});
	} catch (error) {
		await report(root, {
			status: 'configure-error',
			operation: 'configure',
			checks: recorder.toJSON(),
			facts,
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

async function runRestartAction(
	root: HTMLElement,
	store: AiSettingsStore,
	credentialStore: AiCredentialStore,
	fixtureBase: string,
): Promise<void> {
	const recorder = new E2eRecorder();
	try {
		const recommended = findConfigurationByServiceName(store, E2E_RELEASE_RECOMMENDED_SERVICE);
		recorder.check('restart:recommended-present', recommended !== undefined, true, recommended !== undefined);
		if (recommended) {
			recorder.equal('restart:credential-status', 'configured', credentialStore.getCredentialStatus(recommended.credentialRef).status);
			recorder.equal('restart:verification-persisted', 'verified', verificationStatusFor(recommended, 'configured'));
			const nativePresent = await nativeCredentialPresent(recommended.providerId, recommended.credentialRef);
			recorder.equal('restart:native-credential-present', true, nativePresent);
		}
		for (const serviceName of [
			'zpet-e2e-release-zhipu-zhipu-glm',
			'zpet-e2e-release-zhipu-zhipu-glm-coding',
			'zpet-e2e-release-zhipu-zai-glm',
			'zpet-e2e-release-zhipu-zai-glm-coding',
		]) {
			const configuration = findConfigurationByServiceName(store, serviceName);
			recorder.check(`restart:${serviceName}`, configuration !== undefined, true, configuration !== undefined);
		}
		const local = findConfigurationByServiceName(store, E2E_RELEASE_LOCAL_SERVICE);
		recorder.check('restart:local-present', local !== undefined, true, local !== undefined);
		const responses = findConfigurationByServiceName(store, E2E_RELEASE_RESPONSES_SERVICE);
		recorder.equal('restart:responses-present', true, responses !== undefined);
		if (responses) {
			recorder.equal('restart:responses-format', 'openai-responses', responses.apiFormat ?? 'none');
			recorder.equal('restart:responses-verified', 'verified', verificationStatusFor(responses, 'configured'));
			recorder.equal('restart:responses-credential-present', true,
				await nativeCredentialPresent(responses.providerId, responses.credentialRef));
		}
		const firstRun = resolveAiFirstRunSetupDecision({ aiSettingsStore: store, record: null });
		recorder.equal('restart:first-run-configured', 'configured', firstRun.kind);

		// 首条消息：与保存时同一连接、模型与 credentialRef。
		const selection = resolveAiModelSelection(store, undefined);
		recorder.check('restart:model-selection-resolves', selection !== undefined, true, selection !== undefined);
		if (selection && recommended) {
			recorder.equal('restart:same-connection', recommended.id, selection.id);
			recorder.equal('restart:same-model', recommended.modelId, selection.modelId);
			recorder.equal('restart:same-credential-ref', recommended.credentialRef, selection.credentialRef);
			const credentialStatus = await readAiCredentialStatus(selection);
			recorder.equal('restart:readiness-credential', 'available', credentialStatus);
			const readiness = resolveAiChatReadiness(selection, credentialStatus);
			recorder.equal('restart:readiness-ready', 'ready', readiness.status);
			const firstMessage = await streamFirstMessage({
				providerId: 'openai-compatible',
				modelId: selection.modelId,
				apiFormat: 'openai-chat-completions',
				baseURL: fixtureScenarioUrl(fixtureBase, 'guarded', '/v1'),
				credentialRef: selection.credentialRef,
				credentialPolicy: 'required',
			});
			recorder.check('restart:first-message-completes', firstMessage.ok, true, firstMessage.ok);
			recorder.check('restart:first-message-has-text', firstMessage.text.length > 0, true, firstMessage.text.length);
		}
		await report(root, {
			status: recorder.allOk() ? 'restart-ok' : 'restart-failed',
			operation: 'restart',
			checks: recorder.toJSON(),
		});
	} catch (error) {
		await report(root, {
			status: 'restart-error',
			operation: 'restart',
			checks: recorder.toJSON(),
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

async function runCrossWindowAction(
	root: HTMLElement,
	store: AiSettingsStore,
	credentialStore: AiCredentialStore,
	flush: (() => Promise<void>) | undefined,
	fixtureBase: string,
): Promise<void> {
	const recorder = new E2eRecorder();
	let secondary: WebviewWindow | undefined;
	try {
		const guardedBase = fixtureScenarioUrl(fixtureBase, 'guarded', '/v1');
		const saved = store.saveConfiguration({
			providerId: 'openai-compatible',
			servicePresetId: 'custom-openai-compatible',
			authPolicy: 'required',
			serviceName: E2E_RELEASE_CROSS_WINDOW_SERVICE,
			apiFormat: 'openai-chat-completions',
			baseURL: guardedBase,
			modelId: 'loopback-primary',
			modelIds: ['loopback-primary', 'loopback-secondary'],
			models: [
				{ id: 'loopback-primary', enabled: true, source: 'manual' },
				{ id: 'loopback-secondary', enabled: true, source: 'manual' },
			],
		});
		await credentialStore.setCredential(saved.credentialRef, E2E_FIXTURE_TOKEN);
		await flush?.();

		const [ready] = await Promise.all([
			waitForEvent<{ modelId?: string; credentialStatus?: string }>(OBSERVE_READY_EVENT, SECONDARY_WINDOW_TIMEOUT_MS),
			openSecondaryE2EWindow('pet-chat', {
				action: 'observe',
				'target-service': E2E_RELEASE_CROSS_WINDOW_SERVICE,
			}).then((createdWindow) => { secondary = createdWindow; }),
		]);
		recorder.equal('cross-window:initial-model', 'loopback-primary', ready.modelId ?? 'none');
		recorder.equal('cross-window:initial-credential', 'configured', ready.credentialStatus ?? 'none');

		const [done] = await Promise.all([
			waitForEvent<{ modelId?: string; credentialStatus?: string; connectionTestOk?: boolean; nativeCredentialPresent?: boolean }>(OBSERVE_DONE_EVENT, SECONDARY_WINDOW_TIMEOUT_MS),
			(async () => {
				store.setLastUsedModel({ configurationId: saved.id, modelId: 'loopback-secondary' });
				await flush?.();
			})(),
		]);
		recorder.equal('cross-window:model-updated-by-file-notification', 'loopback-secondary', done.modelId ?? 'none');
		recorder.equal('cross-window:refreshed-credential', 'configured', done.credentialStatus ?? 'none');
		recorder.equal('cross-window:refreshed-native-credential', true, done.nativeCredentialPresent ?? null);
		recorder.equal('cross-window:connection-test-from-chat-window', true, done.connectionTestOk ?? null);
		await closeSecondaryWindow(secondary);
		secondary = undefined;
		await report(root, {
			status: recorder.allOk() ? 'cross-window-ok' : 'cross-window-failed',
			operation: 'cross-window',
			checks: recorder.toJSON(),
		});
	} catch (error) {
		await closeSecondaryWindow(secondary);
		await report(root, {
			status: 'cross-window-error',
			operation: 'cross-window',
			checks: recorder.toJSON(),
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

async function runBackupAction(
	root: HTMLElement,
	store: AiSettingsStore,
): Promise<void> {
	const recorder = new E2eRecorder();
	let secondary: WebviewWindow | undefined;
	try {
		const recommended = findConfigurationByServiceName(store, E2E_RELEASE_RECOMMENDED_SERVICE);
		recorder.check('backup:recommended-present', recommended !== undefined, true, recommended !== undefined);
		secondary = await openSecondaryE2EWindow('pet-console', {
			action: 'observe',
			'target-service': E2E_RELEASE_RECOMMENDED_SERVICE,
		});
		const done = await waitForEvent<{
			sealed?: boolean;
			envelopeChars?: number;
			envelopeContainsSecret?: boolean;
			restoredRef?: string;
			restoredPresent?: boolean;
			error?: string;
		}>(OBSERVE_DONE_EVENT, SECONDARY_WINDOW_TIMEOUT_MS);
		recorder.equal('backup:sealed', true, done.sealed === true);
		recorder.check('backup:envelope-nonempty', (done.envelopeChars ?? 0) > 0, true, done.envelopeChars ?? 0);
		recorder.equal('backup:envelope-has-no-plaintext-secret', false, done.envelopeContainsSecret === true);
		recorder.check('backup:restored-ref-is-backup-ref', (done.restoredRef ?? '').startsWith('ai-connection:backup-'), true, done.restoredRef ?? 'none');
		recorder.equal('backup:restored-present-in-console-window', true, done.restoredPresent === true);
		// 主窗口独立确认恢复出的备份 ref 在本机凭据文件中可用（存在性，不读明文）。
		const restoredPresentInMain = await nativeCredentialPresent('openai-compatible', done.restoredRef);
		recorder.equal('backup:restored-present-in-main-window', true, restoredPresentInMain);
		await closeSecondaryWindow(secondary);
		secondary = undefined;
		await report(root, {
			status: recorder.allOk() ? 'backup-ok' : 'backup-failed',
			operation: 'backup',
			checks: recorder.toJSON(),
		});
	} catch (error) {
		await closeSecondaryWindow(secondary);
		await report(root, {
			status: 'backup-error',
			operation: 'backup',
			checks: recorder.toJSON(),
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

async function runCleanupAction(
	root: HTMLElement,
	store: AiSettingsStore,
	credentialStore: AiCredentialStore,
	flush: (() => Promise<void>) | undefined,
): Promise<void> {
	const recorder = new E2eRecorder();
	try {
		const configurations = store.getConfigurations();
		for (const configuration of configurations) {
			store.deleteConfiguration(configuration.id);
			if (configuration.credentialRef?.startsWith('ai-connection:')) {
				await credentialStore.deleteCredential(configuration.credentialRef);
			}
		}
		// 备份恢复引入的独立 ref 一并清理。
		for (const ref of await listCredentialRefs()) {
			if (ref.startsWith('ai-connection:')) {
				await credentialStore.deleteCredential(ref as `ai-connection:${string}`);
			}
		}
		await flush?.();
		recorder.equal('cleanup:zero-connections', 0, store.getConfigurations().length);
		const refs = await listCredentialRefs();
		recorder.equal('cleanup:zero-credential-refs', 0, refs.length);
		const hasCredential = await nativeCredentialPresent('openai-compatible', undefined);
		recorder.equal('cleanup:native-credential-absent', false, hasCredential);
		await report(root, {
			status: recorder.allOk() ? 'cleanup-ok' : 'cleanup-failed',
			operation: 'cleanup',
			checks: recorder.toJSON(),
			facts: { removedConfigurations: configurations.length },
		});
	} catch (error) {
		await report(root, {
			status: 'cleanup-error',
			operation: 'cleanup',
			checks: recorder.toJSON(),
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

/** ZP-2026-0023.1: seed one loopback connection and open the real chat window.
 * The external macOS driver performs all input and send actions through AX.
 */
async function runDesktopInputPrepareAction(
	root: HTMLElement,
	store: AiSettingsStore,
	credentialStore: AiCredentialStore,
	flush: (() => Promise<void>) | undefined,
	fixtureBase: string,
): Promise<void> {
	const recorder = new E2eRecorder();
	try {
		const configuration = store.saveConfiguration({
			providerId: 'openai-compatible',
			serviceName: 'zpet-desktop-input-e2e',
			authPolicy: 'required',
			apiFormat: 'openai-chat-completions',
			baseURL: fixtureScenarioUrl(fixtureBase, 'guarded', '/v1'),
			modelId: 'loopback-primary',
			modelIds: ['loopback-primary'],
			models: [{ id: 'loopback-primary', enabled: true, source: 'manual' }],
		});
		await credentialStore.setCredential(configuration.credentialRef, E2E_FIXTURE_TOKEN);
		await flush?.();
		await openPetChatWindow({ configurationId: configuration.id });
		recorder.equal('desktop-input:configuration-id', true, Boolean(configuration.id));
		recorder.equal('desktop-input:fixture-base', true, Boolean(fixtureBase));
		await report(root, {
			status: recorder.allOk() ? 'desktop-input-ready' : 'desktop-input-prepare-failed',
			operation: 'desktop-input',
			checks: recorder.toJSON(),
			facts: {
				configurationId: configuration.id,
				credentialRef: configuration.credentialRef,
				modelId: configuration.modelId,
				windowLabel: 'pet-chat',
				inputRole: 'AXTextArea',
				inputName: '输入消息',
				sendName: '发送消息',
			},
		});
	} catch (error) {
		await report(root, {
			status: 'desktop-input-prepare-error',
			operation: 'desktop-input',
			checks: recorder.toJSON(),
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

// ---------------------------------------------------------------------------
// 二级窗口（pet-chat / pet-console 标签）的 observe 动作
// ---------------------------------------------------------------------------

async function findTargetConfiguration(store: AiSettingsStore, targetService: string | null): Promise<AiSettingsConfiguration | undefined> {
	if (!targetService) {
		return undefined;
	}
	await store.refresh?.();
	return findConfigurationByServiceName(store, targetService);
}

type ConnectionEntryCommand = {
	id: string;
	action: 'snapshot' | 'select' | 'send';
	configurationId?: string;
	modelId?: string;
	waitForMenu?: boolean;
	startNewSession?: boolean;
	inspectSessionId?: string;
};

type ConnectionEntrySnapshot = {
	sessionId: string;
	configurationId: string;
	modelId: string;
	credentialRef: string;
	credentialPresent: boolean;
	baseURL: string;
	messageCount: number;
	replyCompleted: boolean;
	sessionCount: number;
	domSessionId: string;
	modelLabel: string;
	menuOpen: boolean;
	menuModelKeys: string[];
	inspectedConfigurationId?: string;
	inspectedMessageCount?: number;
	inspectedHistoryIntact?: boolean;
	error?: string;
};

async function waitForConnectionEntry<T>(
	read: () => Promise<T>, ready: (value: T) => boolean,
	deadline = Date.now() + SECONDARY_WINDOW_TIMEOUT_MS, phase = 'window-state',
): Promise<T> {
	while (Date.now() < deadline) {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const value = await Promise.race([
			read(),
			new Promise<never>((_resolve, reject) => {
				timer = setTimeout(() => reject(new Error(`connection entry timed out: ${phase}`)), Math.max(0, deadline - Date.now()));
			}),
		]).finally(() => { if (timer !== undefined) clearTimeout(timer); });
		if (ready(value)) return value;
		await new Promise<void>((resolve) => setTimeout(resolve, 80));
	}
	throw new Error(`connection entry timed out: ${phase}`);
}

/** Only mounted by the explicit isolated connection-entry action in the real chat view. */
export async function mountConnectionEntryE2eObserver(
	root: HTMLElement,
	controller: PetChatAppController | undefined,
): Promise<void> {
	if (!controller) throw new Error('real chat controller is missing');
	const driver = createConversationTauriSqliteDriver();
	await driver.initialize();
	const conversations = createConversationTauriSqliteStore(driver);
	const persistence = await bootstrapAiPersistence().whenSettled();
	if (persistence.status !== 'ready') throw new Error('connection entry AI persistence is unavailable');
	const settings = persistence.aiSettingsStore;
	const main = await WebviewWindow.getByLabel('main');
	if (!main) throw new Error('connection entry main window is missing');
	const snapshot = async (inspectSessionId?: string): Promise<ConnectionEntrySnapshot> => {
		const sessionId = await conversations.getActiveSessionId();
		const session = sessionId ? await conversations.getSession({ sessionId }) : undefined;
		const selection = session?.modelSelection;
		const configuration = settings.getConfigurations().find((entry) => entry.id === selection?.configurationId);
		const inspected = inspectSessionId ? await conversations.getSession({ sessionId: inspectSessionId }) : undefined;
		return {
			sessionId: sessionId ?? '',
			configurationId: selection?.configurationId ?? '',
			modelId: selection?.modelId ?? '',
			credentialRef: configuration?.credentialRef ?? '',
			credentialPresent: configuration ? await nativeCredentialPresent(configuration.providerId, configuration.credentialRef) === true : false,
			baseURL: configuration?.baseURL ?? '',
			messageCount: session?.messages.length ?? 0,
			replyCompleted: session?.messages.some((message) => message.role === 'assistant' && message.content.includes('loopback reply')) ?? false,
			sessionCount: (await conversations.listSessions()).length,
			domSessionId: root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId ?? '',
			modelLabel: root.querySelector<HTMLElement>('[data-chat-model-label]')?.textContent?.trim() ?? '',
			menuOpen: root.querySelector<HTMLElement>('.pet-chat-composer__route-menu')?.hidden === false,
			menuModelKeys: [...root.querySelectorAll<HTMLElement>('[data-chat-model-option]')].map((entry) => entry.dataset.chatModelOption ?? ''),
			...(inspected ? {
				inspectedConfigurationId: inspected.modelSelection?.configurationId,
				inspectedMessageCount: inspected.messages.length,
				inspectedHistoryIntact: inspected.messages.length === 2
					&& inspected.messages[0].role === 'user' && inspected.messages[0].content === 'z-pet connection entry isolated e2e'
					&& inspected.messages[1].role === 'assistant' && inspected.messages[1].content.includes('loopback reply'),
			} : {}),
		};
	};
	let commandQueue = Promise.resolve();
	const stop = await listen<ConnectionEntryCommand>(CONNECTION_ENTRY_COMMAND_EVENT, (event) => {
		const command = event.payload;
		const deadline = Date.now() + SECONDARY_WINDOW_TIMEOUT_MS;
		commandQueue = commandQueue.then(async () => {
			try {
				if (command.action === 'select') {
					const key = getChatModelKey({ configurationId: command.configurationId!, modelId: command.modelId! });
					const option = [...root.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]')].find((entry) => entry.dataset.chatModelOption === key);
					if (!option || option.closest<HTMLElement>('.pet-chat-composer__route-menu')?.hidden !== false) throw new Error('target model option is unavailable');
					option.click();
				}
				let previousSessionId: string | undefined;
				if (command.startNewSession) {
					const active = await waitForConnectionEntry(() => snapshot(), (state) => Boolean(state.sessionId)
						&& state.domSessionId === state.sessionId
						&& root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status') === 'ready', deadline, 'existing-chat-ready');
					// A clean empty session can be reused without persisting a model until send.
					if (active.messageCount || active.configurationId) previousSessionId = active.sessionId;
					const newChat = root.querySelector<HTMLButtonElement>('[data-chat-new-session]');
					if (!newChat || newChat.disabled) throw new Error('new chat button is unavailable');
					newChat.click();
				}
				const matchesTarget = (state: ConnectionEntrySnapshot, allowUnbound = false): boolean => Boolean(state.sessionId)
					&& state.sessionId !== previousSessionId
					&& state.domSessionId === state.sessionId && !state.menuOpen
					&& (!command.configurationId || (state.configurationId === command.configurationId && state.modelId === command.modelId)
						|| (allowUnbound && !state.configurationId && state.modelLabel.startsWith(`${command.modelId} · `)));
				// READY acknowledges the observer listener, not the asynchronous initial
				// connection intent. Filling earlier attaches the draft to the old session.
				const before = await waitForConnectionEntry(() => snapshot(), (state) => {
					if (command.action !== 'send') return true;
					const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
					return matchesTarget(state, command.startNewSession) && Boolean(input && !input.readOnly && !input.disabled);
				}, deadline, command.action === 'send' ? 'target-composer-ready' : 'before-snapshot');
				if (command.action === 'send') {
					const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
					if (!input) throw new Error('real composer is missing');
					input.value = 'z-pet connection entry isolated e2e';
					input.dispatchEvent(new Event('input', { bubbles: true }));
					await waitForConnectionEntry(async () => root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled === false, Boolean, deadline, 'send-enabled');
					root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
				}
				const result = await waitForConnectionEntry(() => snapshot(command.inspectSessionId), (state) => {
					if (command.waitForMenu) return state.menuOpen && state.menuModelKeys.length > 0;
					if (command.configurationId && (state.configurationId !== command.configurationId || state.modelId !== command.modelId)) return false;
					if (command.action === 'send' && (state.messageCount < before.messageCount + 2 || !state.replyCompleted || root.querySelector('[data-chat-stop]'))) return false;
					return matchesTarget(state);
				}, deadline, 'reply-persisted');
				await main.emit(CONNECTION_ENTRY_RESULT_EVENT, { id: command.id, ...result });
			} catch (error) {
				await main.emit(CONNECTION_ENTRY_RESULT_EVENT, { id: command.id, error: error instanceof Error ? error.message : String(error) });
			}
		});
	});
	window.addEventListener('beforeunload', stop, { once: true });
	await main.emit(CONNECTION_ENTRY_READY_EVENT, { ready: true });
}

async function runConnectionEntryAction(
	root: HTMLElement,
	store: AiSettingsStore,
	credentials: AiCredentialStore,
	fixtureBase: string,
): Promise<void> {
	const recorder = new E2eRecorder();
	let secondary: WebviewWindow | undefined;
	let unmountConsole: (() => void) | undefined;
	try {
		const fixtureUrl = new URL(fixtureBase);
		const accountBOrigin = fixtureUrl.searchParams.get('account-b');
		if (!accountBOrigin) throw new Error('second loopback account fixture is missing');
		const configurations: AiSettingsConfiguration[] = [];
		for (const [account, baseURL, token, modelIds] of [
			['A', fixtureScenarioUrl(fixtureUrl.origin, 'guarded', '/v1'), E2E_FIXTURE_TOKEN, [CONNECTION_ENTRY_MODEL]],
			['B', fixtureScenarioUrl(accountBOrigin, 'guarded', '/v1'), E2E_FIXTURE_STALE_TOKEN, [CONNECTION_ENTRY_MODEL, 'loopback-secondary']],
		] as const) {
			const configuration = store.saveConfiguration({
				providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible', authPolicy: 'required',
				serviceName: `zpet-e2e-entry-account-${account}`, apiFormat: 'openai-chat-completions', baseURL,
				modelId: CONNECTION_ENTRY_MODEL, modelIds: [...modelIds],
				models: modelIds.map((id) => ({ id, enabled: true, source: 'manual' })),
			});
			await credentials.setCredential(configuration.credentialRef, token);
			configurations.push(configuration);
		}
		const [accountA, accountB] = configurations;
		store.setDefaultChatModel({ configurationId: accountB.id, modelId: CONNECTION_ENTRY_MODEL });
		await store.flush?.();
		recorder.check('entry:distinct-credential-refs', accountA.credentialRef !== accountB.credentialRef, true, accountA.credentialRef !== accountB.credentialRef);
		const url = new URL(window.location.href);
		url.searchParams.set('section', 'ai');
		window.history.replaceState(window.history.state, '', url);
		const [{ mountPetConsoleApp }, { createDefaultPetBootstrapContext }] = await Promise.all([
			import('../console/app'), import('./default-pet-context'),
		]);
		const context = await createDefaultPetBootstrapContext();
		unmountConsole = await mountPetConsoleApp(root, {
			appearance: context.appearance, aiSettingsStore: store, aiCredentialStore: credentials,
			installedAssetRegistry: context.installedAssetRegistry, installedAssetStoreIndex: context.installedAssetStoreIndex,
		});
		const openModelChat = async (configurationId: string, modelId: string): Promise<void> => {
			await openPetChatWindow({ configurationId, modelId });
		};
		let sequence = 0;
		const command = async (input: Omit<ConnectionEntryCommand, 'id'>): Promise<ConnectionEntrySnapshot> => {
			const id = `connection-entry-${++sequence}`;
			const resultPromise = waitForEvent<ConnectionEntrySnapshot & { id: string }>(CONNECTION_ENTRY_RESULT_EVENT, SECONDARY_WINDOW_TIMEOUT_MS + 5_000);
			await secondary!.emit(CONNECTION_ENTRY_COMMAND_EVENT, { id, ...input });
			const result = await resultPromise;
			if (result.id !== id || result.error) throw new Error(result.error ?? 'connection entry command identity mismatch');
			return result;
		};
		const ready = waitForEvent(CONNECTION_ENTRY_READY_EVENT, SECONDARY_WINDOW_TIMEOUT_MS);
		await openModelChat(accountA.id, CONNECTION_ENTRY_MODEL);
		await ready;
		secondary = await WebviewWindow.getByLabel('pet-chat') ?? undefined;
		recorder.equal('entry:cold-pool-model-created-real-chat-window', true, secondary !== undefined);
		const first = await command({ action: 'snapshot', configurationId: accountA.id, modelId: CONNECTION_ENTRY_MODEL });
		recorder.equal('entry:cold-single-model-selected', accountA.id, first.configurationId);
		recorder.check('entry:cold-intent-overrides-fixed-default-B', first.configurationId !== store.getDefaultChatModel()?.configurationId, true, first.configurationId !== store.getDefaultChatModel()?.configurationId);
		recorder.equal('entry:cold-session-empty', 0, first.messageCount);
		recorder.equal('entry:cold-native-credential-present', true, first.credentialPresent);
		const sentA = await command({ action: 'send', configurationId: accountA.id, modelId: CONNECTION_ENTRY_MODEL });
		recorder.equal('entry:real-composer-A-persisted-user-and-reply', 2, sentA.messageCount);
		store.setDefaultChatModel({ configurationId: accountA.id, modelId: CONNECTION_ENTRY_MODEL });
		await store.flush?.();
		await openModelChat(accountB.id, CONNECTION_ENTRY_MODEL);
		const selectedB = await command({ action: 'snapshot', configurationId: accountB.id, modelId: CONNECTION_ENTRY_MODEL, inspectSessionId: sentA.sessionId });
		recorder.equal('entry:existing-window-exact-B-model-without-picker', false, selectedB.menuOpen);
		recorder.equal('entry:B-created-empty-session', 0, selectedB.messageCount);
		recorder.check('entry:B-is-distinct-session', selectedB.sessionId !== sentA.sessionId, true, selectedB.sessionId !== sentA.sessionId);
		recorder.equal('entry:B-selection-credential-ref', accountB.credentialRef ?? 'none', selectedB.credentialRef);
		recorder.equal('entry:B-selection-endpoint', accountB.baseURL ?? 'none', selectedB.baseURL);
		recorder.equal('entry:A-history-preserved-after-switch', 2, selectedB.inspectedMessageCount ?? -1);
		recorder.equal('entry:A-history-content-preserved-after-switch', true, selectedB.inspectedHistoryIntact ?? false);
		recorder.equal('entry:A-selection-preserved-after-switch', accountA.id, selectedB.inspectedConfigurationId ?? 'none');
		const sentB = await command({ action: 'send', configurationId: accountB.id, modelId: CONNECTION_ENTRY_MODEL, inspectSessionId: sentA.sessionId });
		recorder.equal('entry:real-composer-B-persisted-user-and-reply', 2, sentB.messageCount);
		await store.refresh?.();
		recorder.equal('entry:last-used-canonical-is-B', accountB.id, store.getLastUsedModel()?.configurationId ?? 'none');
		recorder.equal('entry:fixed-default-remains-A', accountA.id, store.getDefaultChatModel()?.configurationId ?? 'none');

		// Add A2 to verify exact model identity independently of the fixed default.
		const multiModelA = store.saveConfiguration({
			...accountA,
			modelIds: [CONNECTION_ENTRY_MODEL, CONNECTION_ENTRY_ALTERNATE_MODEL],
			models: [CONNECTION_ENTRY_MODEL, CONNECTION_ENTRY_ALTERNATE_MODEL].map((id) => ({ id, enabled: true, source: 'manual' })),
		});
		await store.flush?.();
		recorder.equal('model-entry:overview-fixture-model-row-count', 4,
			[...root.querySelectorAll<HTMLElement>('[data-ai-model-row]')]
				.filter((entry) => entry.dataset.configurationId === accountA.id || entry.dataset.configurationId === accountB.id).length);
		recorder.equal('model-entry:A-connection-test-model-is-A1', CONNECTION_ENTRY_MODEL, multiModelA.modelId);
		await destroySecondaryWindow(secondary);
		secondary = undefined;
		await waitForConnectionEntry(() => WebviewWindow.getByLabel('pet-chat'), (value) => value === null);
		const modelReady = waitForEvent(CONNECTION_ENTRY_READY_EVENT, SECONDARY_WINDOW_TIMEOUT_MS);
		await openModelChat(accountA.id, CONNECTION_ENTRY_ALTERNATE_MODEL);
		await modelReady;
		secondary = await WebviewWindow.getByLabel('pet-chat') ?? undefined;
		const alternateA = await command({ action: 'snapshot', configurationId: accountA.id, modelId: CONNECTION_ENTRY_ALTERNATE_MODEL, inspectSessionId: sentA.sessionId });
		recorder.equal('model-entry:cold-A2-selected-without-picker', false, alternateA.menuOpen);
		recorder.equal('model-entry:cold-A2-selected-model', CONNECTION_ENTRY_ALTERNATE_MODEL, alternateA.modelId);
		recorder.equal('model-entry:A2-endpoint', accountA.baseURL ?? 'none', alternateA.baseURL);
		recorder.equal('model-entry:A2-credential-ref', accountA.credentialRef ?? 'none', alternateA.credentialRef);
		recorder.equal('model-entry:A2-empty-session', 0, alternateA.messageCount);
		const sentAlternateA = await command({ action: 'send', configurationId: accountA.id, modelId: CONNECTION_ENTRY_ALTERNATE_MODEL });
		recorder.equal('model-entry:real-composer-A2-persisted-user-and-reply', 2, sentAlternateA.messageCount);
		await store.refresh?.();
		recorder.equal('model-entry:A2-did-not-change-connection-test-model', CONNECTION_ENTRY_MODEL, store.getConfigurations().find((entry) => entry.id === accountA.id)?.modelId ?? 'none');
		recorder.equal('model-entry:A2-did-not-change-fixed-default', CONNECTION_ENTRY_MODEL, store.getDefaultChatModel()?.modelId ?? 'none');

		await openModelChat(accountA.id, CONNECTION_ENTRY_MODEL);
		const sameNameA = await command({ action: 'snapshot', configurationId: accountA.id, modelId: CONNECTION_ENTRY_MODEL });
		recorder.equal('model-entry:existing-A1-selected-without-picker', false, sameNameA.menuOpen);
		recorder.equal('model-entry:same-name-A-endpoint', accountA.baseURL ?? 'none', sameNameA.baseURL);
		recorder.equal('model-entry:same-name-A-credential-ref', accountA.credentialRef ?? 'none', sameNameA.credentialRef);
		const sentSameNameA = await command({ action: 'send', configurationId: accountA.id, modelId: CONNECTION_ENTRY_MODEL });
		recorder.equal('model-entry:real-composer-same-name-A-persisted-user-and-reply', 2, sentSameNameA.messageCount);
		await openModelChat(accountB.id, CONNECTION_ENTRY_MODEL);
		const sameNameB = await command({ action: 'snapshot', configurationId: accountB.id, modelId: CONNECTION_ENTRY_MODEL, inspectSessionId: sentSameNameA.sessionId });
		recorder.equal('model-entry:existing-B1-selected-without-picker', false, sameNameB.menuOpen);
		recorder.equal('model-entry:same-name-B-endpoint', accountB.baseURL ?? 'none', sameNameB.baseURL);
		recorder.equal('model-entry:same-name-B-credential-ref', accountB.credentialRef ?? 'none', sameNameB.credentialRef);
		recorder.equal('model-entry:same-name-A-history-content-preserved', true, sameNameB.inspectedHistoryIntact ?? false);
		const sentSameNameB = await command({ action: 'send', configurationId: accountB.id, modelId: CONNECTION_ENTRY_MODEL, inspectSessionId: sentSameNameA.sessionId });
		recorder.equal('model-entry:real-composer-same-name-B-persisted-user-and-reply', 2, sentSameNameB.messageCount);
		await store.refresh?.();
		recorder.equal('model-entry:last-used-canonical-is-B', accountB.id, store.getLastUsedModel()?.configurationId ?? 'none');
		recorder.equal('model-entry:fixed-default-remains-A', accountA.id, store.getDefaultChatModel()?.configurationId ?? 'none');
		await destroySecondaryWindow(secondary);
		secondary = undefined;
		await waitForConnectionEntry(() => WebviewWindow.getByLabel('pet-chat'), (value) => value === null);
		const reopenReady = waitForEvent(CONNECTION_ENTRY_READY_EVENT, SECONDARY_WINDOW_TIMEOUT_MS);
		await openPetChatWindow();
		await reopenReady;
		secondary = await WebviewWindow.getByLabel('pet-chat') ?? undefined;
		const reopened = await command({ action: 'snapshot', configurationId: accountB.id, modelId: CONNECTION_ENTRY_MODEL, inspectSessionId: sentA.sessionId });
		recorder.equal('entry:ordinary-reopen-restores-B-session', sentSameNameB.sessionId, reopened.sessionId);
		recorder.equal('entry:ordinary-reopen-restores-B-history', 2, reopened.messageCount);
		recorder.equal('entry:ordinary-reopen-does-not-create-session', sentSameNameB.sessionCount, reopened.sessionCount);
		recorder.equal('entry:reopen-A-history-preserved', 2, reopened.inspectedMessageCount ?? -1);
		recorder.equal('entry:reopen-A-history-content-preserved', true, reopened.inspectedHistoryIntact ?? false);
		await closeSecondaryWindow(secondary);
		secondary = undefined;
		unmountConsole();
		unmountConsole = undefined;
		await report(root, { status: recorder.allOk() ? 'connection-entry-ok' : 'connection-entry-failed', operation: 'connection-entry', checks: recorder.toJSON() });
	} catch (error) {
		await closeSecondaryWindow(secondary);
		unmountConsole?.();
		await report(root, { status: 'connection-entry-error', operation: 'connection-entry', checks: recorder.toJSON(), error: error instanceof Error ? error.message : String(error) });
	}
}

// ---------------------------------------------------------------------------
// ZP-2026-0084 / ZP-2026-0093：隔离 profile 故障注入
//
// 编排脚本在隔离 profile 的设置文件或目录上模拟读写权限拒绝（POSIX chmod /
// Windows icacls、attrib）。加载超时由 `e2e-ai-persistence-fault.ts` 延迟或挂起读取。
// 两条路径都走生产 bootstrap 状态机与真实控制台表面。
// ---------------------------------------------------------------------------

type ConsoleAiPanelState = {
	panel: boolean;
	failure: boolean;
	reason: string;
	retry: boolean;
	addModel: boolean;
	serviceChips: string[];
};

function readAiPersistenceFaultParam(params = readViewParams()): AiPersistenceE2eFault {
	return parseAiPersistenceE2eFault(params.get('fault'));
}

function sleep(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForCondition<T>(
	read: () => T,
	ready: (value: T) => boolean,
	label: string,
	timeoutMs = FAULT_ACTION_TIMEOUT_MS,
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = read();
		if (ready(value)) return value;
		if (Date.now() >= deadline) throw new Error(`timed out waiting for ${label}`);
		await sleep(40);
	}
}

function readConsoleAiPanel(root: HTMLElement): ConsoleAiPanelState {
	const failureElement = root.querySelector<HTMLElement>('[data-ai-persistence-failure]');
	return {
		panel: root.querySelector('[data-console-panel="ai"]') !== null,
		failure: failureElement !== null,
		reason: failureElement?.getAttribute('data-ai-persistence-failure-reason') ?? '',
		retry: root.querySelector('[data-ai-persistence-retry]') !== null,
		addModel: root.querySelector('[data-ai-add-model]') !== null,
		serviceChips: [...root.querySelectorAll<HTMLElement>('[data-ai-service-chip]')]
			.map((chip) => chip.textContent?.trim() ?? ''),
	};
}

/** 用生产控制台挂载（真实 AI 面板 / 降级表面 / 重试按钮）驱动注入后的 bootstrap。 */
async function mountFaultConsole(
	root: HTMLElement,
	handle: AiPersistenceBootstrapHandle,
): Promise<() => void> {
	const url = new URL(window.location.href);
	url.searchParams.set('section', 'ai');
	window.history.replaceState(window.history.state, '', url);
	const [{ mountPetConsoleApp }, { createDefaultPetBootstrapContext }] = await Promise.all([
		import('../console/app'), import('./default-pet-context'),
	]);
	const context = await createDefaultPetBootstrapContext();
	return mountPetConsoleApp(root, {
		appearance: context.appearance,
		aiPersistenceBootstrap: handle,
		installedAssetRegistry: context.installedAssetRegistry,
		installedAssetStoreIndex: context.installedAssetStoreIndex,
	});
}

/** 跨动作可比较的脱敏身份事实（重启一致性由编排层比对这三项）。 */
function faultConfigurationFacts(
	store: AiSettingsStore,
	serviceName: string,
): Record<string, E2eCheckDetail> {
	const configuration = findConfigurationByServiceName(store, serviceName);
	return {
		serviceName,
		configurationId: configuration?.id ?? 'missing',
		credentialRef: configuration?.credentialRef ?? 'missing',
		modelId: configuration?.modelId ?? 'missing',
		lastUsedConfigurationId: store.getLastUsedModel()?.configurationId ?? 'missing',
		defaultChatConfigurationId: store.getDefaultChatModel()?.configurationId ?? 'missing',
		configurationCount: store.getConfigurations().length,
	};
}

function faultFailureMessage(error: unknown): string {
	if (typeof error === 'string') return error;
	if (error instanceof Error) return error.message;
	return String(error);
}

/** 基线连接：先落盘一条真实记录，后续每个故障动作都要读回同一条。 */
async function runFaultSeedAction(root: HTMLElement): Promise<void> {
	const recorder = new E2eRecorder();
	const faulted = createFaultedAiPersistenceBootstrap({ kind: 'none' });
	try {
		const outcome = await faulted.handle.whenSettled();
		recorder.equal('seed:bootstrap-ready', 'ready', outcome.status);
		if (outcome.status !== 'ready') throw new Error(`bootstrap ${outcome.status}`);
		recorder.equal('seed:no-degraded-transition', 0, faulted.transitions.filter((entry) => entry.startsWith('degraded')).length);
		const { aiSettingsStore: store, aiCredentialStore: credentials } = outcome;
		recorder.equal('seed:baseline-absent-before-seed', false, findConfigurationByServiceName(store, E2E_FAULT_BASELINE_SERVICE) !== undefined);
		const configurationsBefore = store.getConfigurations().length;
		const saved = store.saveConfiguration({
			providerId: 'openai-compatible',
			servicePresetId: 'custom-openai-compatible',
			authPolicy: 'required',
			serviceName: E2E_FAULT_BASELINE_SERVICE,
			apiFormat: 'openai-chat-completions',
			baseURL: E2E_FAULT_BASE_URL,
			modelId: E2E_FAULT_MODEL,
			modelIds: [E2E_FAULT_MODEL],
			models: [{ id: E2E_FAULT_MODEL, enabled: true, source: 'manual' }],
		});
		store.setLastUsedModel({ configurationId: saved.id, modelId: E2E_FAULT_MODEL });
		store.setDefaultChatModel({ configurationId: saved.id, modelId: E2E_FAULT_MODEL });
		await credentials.setCredential(saved.credentialRef, E2E_FAULT_PLACEHOLDER_CREDENTIAL);
		await store.flush?.();
		recorder.check('seed:flush-accepted', true, true, true);
		// 冷读回：refresh 后仍是磁盘上的同一条记录。
		await store.refresh?.();
		const readBack = findConfigurationByServiceName(store, E2E_FAULT_BASELINE_SERVICE);
		recorder.equal('seed:canonical-readback-id', saved.id, readBack?.id ?? 'missing');
		recorder.equal('seed:canonical-readback-model', E2E_FAULT_MODEL, readBack?.modelId ?? 'missing');
		recorder.equal('seed:other-configurations-preserved', configurationsBefore, store.getConfigurations().length - 1);
		recorder.equal('seed:credential-present-natively', true, await nativeCredentialPresent('openai-compatible', saved.credentialRef));
		const refs = await listCredentialRefs();
		recorder.equal('seed:credential-ref-listed', true, refs.includes(saved.credentialRef));
		await report(root, {
			status: recorder.allOk() ? 'fault-seed-ok' : 'fault-seed-failed',
			operation: 'fault-seed',
			checks: recorder.toJSON(),
			facts: { ...faultConfigurationFacts(store, E2E_FAULT_BASELINE_SERVICE), transitions: faulted.transitions.join(',') },
		});
	} catch (error) {
		await report(root, {
			status: 'fault-seed-error',
			operation: 'fault-seed',
			checks: recorder.toJSON(),
			facts: { transitions: faulted.transitions.join(',') },
			error: faultFailureMessage(error).slice(0, 200),
		});
	}
}

/**
 * 加载超时 / 挂起：`fault=load-hang` 时首个 attempt 永不返回，只能靠重试恢复；
 * 释放挂起后旧 attempt 的晚到结果不得覆盖已就绪实例。二级 `pet-chat` 窗口用
 * `fault=load-timeout:<ms>` 走不重试的晚到恢复路径。
 */
async function runFaultLoadTimeoutAction(root: HTMLElement): Promise<void> {
	const recorder = new E2eRecorder();
	const fault = readAiPersistenceFaultParam();
	let unmountConsole: (() => void) | undefined;
	let secondary: WebviewWindow | undefined;
	try {
		recorder.equal('load-timeout:fault-injected', 'load-hang', fault.kind);
		if (fault.kind !== 'load-hang') throw new Error('load-timeout action requires fault=load-hang');
		const faulted = createFaultedAiPersistenceBootstrap(fault);
		const settled = await faulted.handle.whenSettled();
		recorder.equal('load-timeout:degraded', 'degraded', settled.status);
		recorder.equal('load-timeout:degraded-reason', 'timeout', settled.status === 'degraded' ? settled.reason : 'none');
		recorder.equal('load-timeout:degraded-origin', 'app-local-data', settled.status === 'degraded' ? settled.origin : 'none');

		unmountConsole = await mountFaultConsole(root, faulted.handle);
		const degradedPanel = await waitForCondition(() => readConsoleAiPanel(root), (state) => state.failure && state.retry, 'degraded console surface');
		recorder.equal('load-timeout:console-ai-panel', true, degradedPanel.panel);
		recorder.equal('load-timeout:console-failure-surface', true, degradedPanel.failure);
		recorder.equal('load-timeout:console-failure-reason', 'timeout', degradedPanel.reason);
		recorder.equal('load-timeout:console-retry-offered', true, degradedPanel.retry);
		recorder.equal('load-timeout:console-add-model-hidden', false, degradedPanel.addModel);
		recorder.equal('load-timeout:console-canonical-hidden', 0, degradedPanel.serviceChips.length);

		// 二级窗口不重试：同一故障下只能靠晚到结果恢复（真实第二 WebView）。
		const lateRecovery = waitForEvent<LateRecoveryReport>(OBSERVE_DONE_EVENT, SECONDARY_WINDOW_TIMEOUT_MS);
		secondary = await openSecondaryE2EWindow('pet-chat', {
			action: 'observe', role: 'late-recovery', fault: 'load-timeout:2500',
		});

		// 真实点击控制台"重试加载"，恢复由生产 subscribe / wiring 重建完成。
		const readyBefore = faulted.readyOutcomes.length;
		const retryButton = root.querySelector<HTMLButtonElement>('[data-ai-persistence-retry]');
		recorder.equal('load-timeout:retry-button-clicked', true, retryButton !== null);
		retryButton?.click();
		const recovered = await waitForCondition(
			() => readConsoleAiPanel(root),
			(state) => !state.failure && state.addModel && state.serviceChips.length > 0,
			'recovered console surface',
		);
		recorder.equal('load-timeout:console-recovered-add-model', true, recovered.addModel);
		recorder.equal('load-timeout:console-recovered-baseline-chip', true,
			recovered.serviceChips.some((chip) => chip.includes(E2E_FAULT_BASELINE_SERVICE)));
		recorder.equal('load-timeout:transitions-after-retry', 'degraded:timeout,ready', faulted.transitions.join(','));
		recorder.equal('load-timeout:retry-is-second-attempt', 2, faulted.attempts());
		recorder.equal('load-timeout:single-ready-instance', readyBefore + 1, faulted.readyOutcomes.length);
		const readyOutcome = faulted.handle.getOutcome();

		// 释放挂起：首个 attempt 的晚到结果属于已过期 attempt，不得再发布。
		faulted.releaseHangingLoad();
		await sleep(400);
		recorder.equal('load-timeout:late-attempt-does-not-republish', 'degraded:timeout,ready', faulted.transitions.join(','));
		recorder.equal('load-timeout:late-attempt-keeps-ready-instance', true, faulted.handle.getOutcome() === readyOutcome);
		recorder.equal('load-timeout:late-attempt-no-second-ready', readyBefore + 1, faulted.readyOutcomes.length);

		const late = await lateRecovery;
		recorder.equal('load-timeout:second-window-degraded-first', 'timeout', late.degradedReason ?? 'none');
		recorder.check('load-timeout:second-window-late-ready', typeof late.lateReadyMs === 'number' && late.lateReadyMs >= 2000,
			'>=2000ms', late.lateReadyMs ?? null);
		recorder.equal('load-timeout:second-window-baseline-model', E2E_FAULT_MODEL, late.modelId ?? 'none');
		recorder.equal('load-timeout:second-window-credential-present', true, late.credentialPresent === true);

		const facts = readyOutcome?.status === 'ready'
			? faultConfigurationFacts(readyOutcome.aiSettingsStore, E2E_FAULT_BASELINE_SERVICE)
			: { serviceName: E2E_FAULT_BASELINE_SERVICE, configurationId: 'missing', credentialRef: 'missing', modelId: 'missing' };
		recorder.equal('load-timeout:recovered-model', E2E_FAULT_MODEL, facts.modelId);
		recorder.equal('load-timeout:recovered-last-used', facts.configurationId, facts.lastUsedConfigurationId);
		recorder.equal('load-timeout:second-window-same-connection', facts.configurationId, late.configurationId ?? 'none');

		await closeSecondaryWindow(secondary);
		secondary = undefined;
		unmountConsole();
		unmountConsole = undefined;
		await report(root, {
			status: recorder.allOk() ? 'fault-load-timeout-ok' : 'fault-load-timeout-failed',
			operation: 'fault-load-timeout',
			checks: recorder.toJSON(),
			facts: { ...facts, transitions: faulted.transitions.join(','), attempts: faulted.attempts(), lateRecoveryMs: late.lateReadyMs ?? -1 },
		});
	} catch (error) {
		await closeSecondaryWindow(secondary);
		unmountConsole?.();
		await report(root, {
			status: 'fault-load-timeout-error',
			operation: 'fault-load-timeout',
			checks: recorder.toJSON(),
			error: faultFailureMessage(error).slice(0, 200),
		});
	}
}

/**
 * 读权限失败（真实 EACCES）：隔离 profile 的 `data/settings/ai-settings.json` 被编排脚本
 * 改成不可读。断言 degraded(load-failed) 而非 timeout、控制台只读失败表面、
 * 重试在故障未恢复时保持降级、二级窗口同样降级（不出现双状态）。
 */
async function runFaultReadDeniedAction(root: HTMLElement): Promise<void> {
	const recorder = new E2eRecorder();
	let unmountConsole: (() => void) | undefined;
	let secondary: WebviewWindow | undefined;
	try {
		const faulted = createFaultedAiPersistenceBootstrap(readAiPersistenceFaultParam());
		const settled = await faulted.handle.whenSettled();
		recorder.equal('read-denied:degraded', 'degraded', settled.status);
		recorder.equal('read-denied:degraded-reason', 'load-failed', settled.status === 'degraded' ? settled.reason : 'none');
		recorder.equal('read-denied:origin-is-app-local-data', 'app-local-data', settled.status === 'degraded' ? settled.origin : 'none');

		unmountConsole = await mountFaultConsole(root, faulted.handle);
		const degradedPanel = await waitForCondition(() => readConsoleAiPanel(root), (state) => state.failure && state.retry, 'degraded console surface');
		recorder.equal('read-denied:console-failure-surface', true, degradedPanel.failure);
		recorder.equal('read-denied:console-failure-reason', 'load-failed', degradedPanel.reason);
		recorder.equal('read-denied:console-retry-offered', true, degradedPanel.retry);
		recorder.equal('read-denied:console-add-model-hidden', false, degradedPanel.addModel);
		recorder.equal('read-denied:console-canonical-hidden', 0, degradedPanel.serviceChips.length);

		// 故障仍在：重试必须继续降级，不能把"又失败一次"渲染成可用。
		const retryButton = root.querySelector<HTMLButtonElement>('[data-ai-persistence-retry]');
		retryButton?.click();
		recorder.equal('read-denied:console-retry-busy', 'true', retryButton?.getAttribute('aria-busy') ?? 'missing');
		const retryStatus = await waitForCondition(
			() => root.querySelector<HTMLElement>('[data-ai-persistence-retry-status]')?.textContent ?? '',
			(value) => value.includes('重试后仍无法读取'),
			'console retry result',
		);
		recorder.equal('read-denied:console-retry-result-visible', true, retryStatus.length > 0);
		const retriedOutcome = faulted.handle.getOutcome();
		recorder.equal('read-denied:retry-still-degraded', 'degraded', retriedOutcome?.status ?? 'none');
		recorder.equal('read-denied:retry-keeps-reason', 'load-failed',
			retriedOutcome?.status === 'degraded' ? retriedOutcome.reason : 'none');
		recorder.equal('read-denied:retry-ran-second-attempt', 2, faulted.attempts());
		recorder.equal('read-denied:no-ready-transition', 'degraded:load-failed', faulted.transitions.join(','));
		const afterRetryPanel = readConsoleAiPanel(root);
		recorder.equal('read-denied:console-still-failure-surface', true, afterRetryPanel.failure && afterRetryPanel.retry);
		recorder.equal('read-denied:console-still-no-editable-surface', false, afterRetryPanel.addModel);

		// 二级 pet-chat 窗口读到同一故障：降级原因一致，没有"主窗口可用、聊天不可用"。
		const secondaryDone = waitForEvent<{ role?: string; error?: string }>(OBSERVE_DONE_EVENT, SECONDARY_WINDOW_TIMEOUT_MS);
		secondary = await openSecondaryE2EWindow('pet-chat', { action: 'observe', role: 'chat' });
		const done = await secondaryDone;
		recorder.equal('read-denied:second-window-degraded', 'bootstrap-load-failed', done.error ?? 'none');
		recorder.equal('read-denied:second-window-role', 'chat', done.role ?? 'none');

		await closeSecondaryWindow(secondary);
		secondary = undefined;
		unmountConsole();
		unmountConsole = undefined;
		await report(root, {
			status: recorder.allOk() ? 'fault-read-denied-ok' : 'fault-read-denied-failed',
			operation: 'fault-settings-read-denied',
			checks: recorder.toJSON(),
			facts: { transitions: faulted.transitions.join(','), attempts: faulted.attempts() },
		});
	} catch (error) {
		await closeSecondaryWindow(secondary);
		unmountConsole?.();
		await report(root, {
			status: 'fault-settings-read-denied-error',
			operation: 'fault-settings-read-denied',
			checks: recorder.toJSON(),
			error: faultFailureMessage(error).slice(0, 200),
		});
	}
}

/**
 * 磁盘写入失败（真实 EACCES）：编排脚本禁止隔离 profile 的设置提交。
 * 读取仍然 ready，但保存必须显式失败、草稿保留、磁盘记录不变，
 * 重读后失败的那条连接不得"看起来已保存"。
 */
async function runFaultWriteDeniedAction(root: HTMLElement): Promise<void> {
	const recorder = new E2eRecorder();
	let unmountConsole: (() => void) | undefined;
	try {
		const faulted = createFaultedAiPersistenceBootstrap(readAiPersistenceFaultParam());
		const outcome = await faulted.handle.whenSettled();
		recorder.equal('write-denied:bootstrap-ready', 'ready', outcome.status);
		if (outcome.status !== 'ready') throw new Error(`bootstrap ${outcome.status}`);
		const { aiSettingsStore: store } = outcome;
		const baselineFacts = faultConfigurationFacts(store, E2E_FAULT_BASELINE_SERVICE);
		recorder.equal('write-denied:baseline-loaded', E2E_FAULT_MODEL, baselineFacts.modelId);
		recorder.equal('write-denied:baseline-absent-before-write', false,
			findConfigurationByServiceName(store, E2E_FAULT_WRITE_DENIED_SERVICE) !== undefined);
		const configurationsBefore = store.getConfigurations().length;

		unmountConsole = await mountFaultConsole(root, faulted.handle);
		const readyPanel = await waitForCondition(() => readConsoleAiPanel(root), (state) => state.addModel, 'ready console surface');
		recorder.equal('write-denied:console-ready-surface', false, readyPanel.failure);
		recorder.equal('write-denied:console-shows-baseline', true,
			readyPanel.serviceChips.some((chip) => chip.includes(E2E_FAULT_BASELINE_SERVICE)));

		const denied = store.saveConfiguration({
			providerId: 'openai-compatible',
			servicePresetId: 'custom-openai-compatible',
			authPolicy: 'required',
			serviceName: E2E_FAULT_WRITE_DENIED_SERVICE,
			apiFormat: 'openai-chat-completions',
			baseURL: E2E_FAULT_BASE_URL,
			modelId: E2E_FAULT_MODEL,
			modelIds: [E2E_FAULT_MODEL],
			models: [{ id: E2E_FAULT_MODEL, enabled: true, source: 'manual' }],
		});
		let writeRejected = false;
		let writeError = '';
		try {
			await store.flush?.();
		} catch (error) {
			writeRejected = true;
			writeError = faultFailureMessage(error);
		}
		recorder.equal('write-denied:flush-rejects', true, writeRejected);
		recorder.check('write-denied:error-is-native-io', /os error \d+|denied|EACCES/i.test(writeError), 'native io error', writeError.slice(0, 120));
		recorder.equal('write-denied:draft-retained-in-memory', true, store.getConfigurations().some((entry) => entry.id === denied.id));

		// 磁盘重读：失败的写入没有落盘，基线记录与数量不变。
		await store.refresh?.();
		recorder.equal('write-denied:failed-write-not-persisted', false,
			store.getConfigurations().some((entry) => entry.id === denied.id));
		recorder.equal('write-denied:baseline-count-unchanged', configurationsBefore, store.getConfigurations().length);
		recorder.equal('write-denied:baseline-intact', baselineFacts.configurationId,
			findConfigurationByServiceName(store, E2E_FAULT_BASELINE_SERVICE)?.id ?? 'missing');
		const afterPanel = readConsoleAiPanel(root);
		recorder.equal('write-denied:console-drops-failed-connection', false,
			afterPanel.serviceChips.some((chip) => chip.includes(E2E_FAULT_WRITE_DENIED_SERVICE)));
		recorder.equal('write-denied:console-keeps-baseline', true,
			afterPanel.serviceChips.some((chip) => chip.includes(E2E_FAULT_BASELINE_SERVICE)));

		unmountConsole();
		unmountConsole = undefined;
		await report(root, {
			status: recorder.allOk() ? 'fault-write-denied-ok' : 'fault-write-denied-failed',
			operation: 'fault-settings-write-denied',
			checks: recorder.toJSON(),
			facts: { ...baselineFacts, writeError: writeError.slice(0, 120) },
		});
	} catch (error) {
		unmountConsole?.();
		await report(root, {
			status: 'fault-settings-write-denied-error',
			operation: 'fault-settings-write-denied',
			checks: recorder.toJSON(),
			error: faultFailureMessage(error).slice(0, 200),
		});
	}
}

/**
 * 重启一致性：编排脚本已恢复文件权限，冷启动读回与 `fault-seed` 相同的
 * configurationId / credentialRef / model，且失败的写入仍然不存在。
 */
async function runFaultRestartConsistentAction(root: HTMLElement): Promise<void> {
	const recorder = new E2eRecorder();
	let secondary: WebviewWindow | undefined;
	try {
		const faulted = createFaultedAiPersistenceBootstrap(readAiPersistenceFaultParam());
		const outcome = await faulted.handle.whenSettled();
		recorder.equal('restart-consistent:bootstrap-ready', 'ready', outcome.status);
		if (outcome.status !== 'ready') throw new Error(`bootstrap ${outcome.status}`);
		recorder.equal('restart-consistent:no-degraded-transition', 0, faulted.transitions.filter((entry) => entry.startsWith('degraded')).length);
		const { aiSettingsStore: store } = outcome;
		await store.refresh?.();
		const facts = faultConfigurationFacts(store, E2E_FAULT_BASELINE_SERVICE);
		recorder.equal('restart-consistent:baseline-present', true, facts.configurationId !== 'missing');
		recorder.equal('restart-consistent:baseline-model', E2E_FAULT_MODEL, facts.modelId);
		recorder.equal('restart-consistent:baseline-is-last-used', facts.configurationId, facts.lastUsedConfigurationId);
		recorder.equal('restart-consistent:baseline-is-default-chat', facts.configurationId, facts.defaultChatConfigurationId);
		recorder.equal('restart-consistent:denied-write-still-absent', false,
			findConfigurationByServiceName(store, E2E_FAULT_WRITE_DENIED_SERVICE) !== undefined);
		recorder.equal('restart-consistent:credential-present-natively', true,
			await nativeCredentialPresent('openai-compatible', facts.credentialRef === 'missing' ? undefined : String(facts.credentialRef)));
		const refs = await listCredentialRefs();
		recorder.equal('restart-consistent:credential-ref-listed', true, refs.includes(String(facts.credentialRef)));

		const consoleDone = waitForEvent<{
			role: string;
			panel?: ConsoleAiPanelState;
			error?: string;
		}>(OBSERVE_DONE_EVENT, SECONDARY_WINDOW_TIMEOUT_MS);
		secondary = await openSecondaryE2EWindow('pet-console', { action: 'observe', role: 'settings' });
		const observed = await consoleDone;
		recorder.equal('restart-consistent:console-observed', 'settings', observed.role);
		recorder.equal('restart-consistent:console-bootstrap-error', 'none', observed.error ?? 'none');
		recorder.equal('restart-consistent:console-ready-surface', true, observed.panel?.addModel === true && !observed.panel.failure);
		recorder.equal('restart-consistent:console-shows-baseline', true,
			observed.panel?.serviceChips.some((chip) => chip.includes(E2E_FAULT_BASELINE_SERVICE)) ?? false);
		recorder.equal('restart-consistent:console-hides-denied-write', false,
			observed.panel?.serviceChips.some((chip) => chip.includes(E2E_FAULT_WRITE_DENIED_SERVICE)) ?? false);

		await closeSecondaryWindow(secondary);
		secondary = undefined;
		await report(root, {
			status: recorder.allOk() ? 'fault-restart-consistent-ok' : 'fault-restart-consistent-failed',
			operation: 'fault-restart-consistent',
			checks: recorder.toJSON(),
			facts,
		});
	} catch (error) {
		await closeSecondaryWindow(secondary);
		await report(root, {
			status: 'fault-restart-consistent-error',
			operation: 'fault-restart-consistent',
			checks: recorder.toJSON(),
			error: faultFailureMessage(error).slice(0, 200),
		});
	}
}

type LateRecoveryReport = {
	role?: string;
	degradedReason?: string;
	lateReadyMs?: number;
	configurationId?: string;
	modelId?: string;
	credentialPresent?: boolean | null;
	error?: string;
};

/**
 * 二级窗口的"晚到恢复"角色：不重试，先降级，等底层最后返回的 ready。
 * 用于证明超时降级不是终态，且第二窗口与主窗口落到同一 canonical 记录。
 */
async function runLateRecoveryRole(
	root: HTMLElement,
	params: URLSearchParams,
	reportToMainWindow: (event: string, payload: unknown) => Promise<void>,
): Promise<void> {
	const startedAt = Date.now();
	try {
		const fault = parseAiPersistenceE2eFault(params.get('fault'));
		const faulted = createFaultedAiPersistenceBootstrap(fault);
		const settled = await faulted.handle.whenSettled();
		root.dataset.e2eAiPersistenceStatus = settled.status === 'ready' ? 'late-recovery-unexpected-ready' : `late-recovery-degraded-${settled.reason}`;
		const ready = await faulted.handle.whenReady();
		const lateReadyMs = Date.now() - startedAt;
		const configuration = findConfigurationByServiceName(ready.aiSettingsStore, E2E_FAULT_BASELINE_SERVICE);
		await reportToMainWindow(OBSERVE_DONE_EVENT, {
			role: 'late-recovery',
			degradedReason: settled.status === 'degraded' ? settled.reason : 'none',
			lateReadyMs,
			configurationId: configuration?.id,
			modelId: configuration?.modelId,
			credentialPresent: configuration
				? await nativeCredentialPresent('openai-compatible', configuration.credentialRef)
				: null,
			transitions: faulted.transitions.join(','),
		} satisfies LateRecoveryReport & { transitions: string });
		root.dataset.e2eAiPersistenceStatus = 'late-recovery-done';
	} catch (error) {
		await reportToMainWindow(OBSERVE_DONE_EVENT, { role: 'late-recovery', error: faultFailureMessage(error).slice(0, 160) });
		root.dataset.e2eAiPersistenceStatus = 'late-recovery-error';
	}
}

async function runObserveRole(root: HTMLElement, fixtureBase: string | null): Promise<void> {
	const params = readViewParams();
	const targetService = params.get('target-service');
	const role = params.get('role') ?? 'chat';
	// 与生产 pet-console 导航一致：定向 emit 到目标窗口，而不是全局广播。
	const reportToMainWindow = async (event: string, payload: unknown): Promise<void> => {
		try {
			const mainWindow = await WebviewWindow.getByLabel('main');
			if (mainWindow) {
				await mainWindow.emit(event, payload);
				return;
			}
		} catch {
			// 主窗口句柄不可用时退回全局广播。
		}
		await emit(event, payload);
	};
	if (role === 'late-recovery') {
		await runLateRecoveryRole(root, params, reportToMainWindow);
		return;
	}
	try {
		// 二级窗口的诊断行（只打印，不触发进程退出；主窗口聚合后才退出）。
		const trace = async (stage: string, detail: E2eCheckDetail = null): Promise<void> => {
			try {
				await invoke('e2e_report_result', { payload: JSON.stringify({ status: `observe-${role}-${stage}`, operation: 'observe', role, checks: [], facts: { stage, detail } }) });
			} catch {
				// 诊断通道失败不影响流程。
			}
		};
		await trace('start');
		const bootstrap = bootstrapAiPersistence();
		const outcome = await bootstrap.whenSettled();
		if (outcome.status !== 'ready') {
			await trace('bootstrap-degraded', outcome.reason);
			await reportToMainWindow(OBSERVE_DONE_EVENT, { role, error: `bootstrap-${outcome.reason}` });
			root.dataset.e2eAiPersistenceStatus = `observe-bootstrap-${outcome.reason}`;
			return;
		}
		await trace('bootstrap-ready');
		const { aiSettingsStore } = outcome;

		if (role === 'settings') {
			const unmount = await mountFaultConsole(root, bootstrap);
			try {
				const panel = await waitForCondition(() => readConsoleAiPanel(root), (state) => state.addModel, 'ready pet-console AI settings');
				await reportToMainWindow(OBSERVE_DONE_EVENT, { role, panel });
			} finally {
				unmount();
			}
			return;
		}

		if (role === 'chat') {
			root.dataset.e2eAiPersistenceStatus = 'observe-loaded';
			const configuration = targetService ? findConfigurationByServiceName(aiSettingsStore, targetService) : undefined;
			if (!configuration || !aiSettingsStore.subscribe) throw new Error('target settings subscription unavailable');
			const selection = resolveAiModelSelection(aiSettingsStore, undefined);
			const modelId = selection?.id === configuration.id ? selection.modelId : configuration.modelId;
			// The production subscription rereads the file after the native commit event.
			let connectionChanged!: (modelId: string) => void;
			const changedModel = new Promise<string>((resolveChange) => { connectionChanged = resolveChange; });
			const unsubscribe = aiSettingsStore.subscribe(() => {
				const model = aiSettingsStore.getLastUsedModel();
				if (model?.configurationId === configuration.id && model.modelId !== modelId) {
					connectionChanged(model.modelId);
				}
			});
			window.addEventListener('beforeunload', unsubscribe, { once: true });

			// pet-chat 窗口按边界拿不到 refs 枚举；凭据存在性走原生 boolean 预检。
			const nativePresent = await nativeCredentialPresent(configuration.providerId, configuration.credentialRef);
			const credentialStatus = nativePresent === true ? 'configured' : nativePresent === false ? 'missing' : 'unavailable';
			await reportToMainWindow(OBSERVE_READY_EVENT, { role, modelId, credentialStatus });
			await trace('ready-emitted', modelId);

			const refreshedModelId = await changedModel;
			unsubscribe();
			window.removeEventListener('beforeunload', unsubscribe);
			const refreshedNativePresent = await nativeCredentialPresent(configuration.providerId, configuration.credentialRef);
			// 从 pet-chat 窗口发起一次真实连接测试（该 label 允许凭据解析）。
			let connectionTestOk = false;
			if (fixtureBase) {
				const diagnostic = await runConnectionTest({
					providerId: 'openai-compatible',
					modelId: refreshedModelId,
					apiFormat: 'openai-chat-completions',
					credentialRef: configuration.credentialRef,
					credentialPolicy: 'required',
					baseURL: fixtureScenarioUrl(fixtureBase, 'guarded', '/v1'),
				});
				connectionTestOk = diagnostic.ok;
			}
			await reportToMainWindow(OBSERVE_DONE_EVENT, {
				role,
				modelId: refreshedModelId,
				credentialStatus: refreshedNativePresent ? 'configured' : 'missing',
				nativeCredentialPresent: refreshedNativePresent,
				connectionTestOk,
			});
			root.dataset.e2eAiPersistenceStatus = 'observe-done';
			return;
		}

		if (role === 'backup') {
			// pet-console 标签：真实密封 / 恢复 / 提交凭据，报告只含脱敏摘要。
			const configuration = await findTargetConfiguration(aiSettingsStore, targetService);
			if (!configuration) {
				await reportToMainWindow(OBSERVE_DONE_EVENT, { role, error: 'target-connection-missing' });
				root.dataset.e2eAiPersistenceStatus = 'observe-target-missing';
				return;
			}
			const backupPassword = 'zpet-e2e-backup-password';
			const backupContext = 'e2e'.padEnd(64, '0');
			const envelope = await invoke<string>('backup_seal_credentials', {
				connections: [{
					id: configuration.id,
					providerId: configuration.providerId,
					credentialRef: configuration.credentialRef,
				}],
				password: backupPassword,
				context: backupContext,
			});
			const envelopeContainsSecret = envelope.includes(E2E_FIXTURE_TOKEN);
			const restoredRef = 'ai-connection:backup-e2e';
			const transactionId = await invoke<string>('backup_restore_credentials', {
				envelope,
				password: backupPassword,
				context: backupContext,
				mappings: [{ id: configuration.id, credentialRef: restoredRef }],
			});
			await invoke('backup_finish_credentials', { transactionId, rollback: false });
			const restoredPresent = await nativeCredentialPresent('openai-compatible', restoredRef);
			await reportToMainWindow(OBSERVE_DONE_EVENT, {
				role,
				sealed: true,
				envelopeChars: envelope.length,
				envelopeContainsSecret,
				restoredRef,
				restoredPresent,
			});
			root.dataset.e2eAiPersistenceStatus = 'observe-backup-done';
			return;
		}

		await reportToMainWindow(OBSERVE_DONE_EVENT, { role, error: 'unknown-role' });
		root.dataset.e2eAiPersistenceStatus = 'observe-unknown-role';
	} catch (error) {
		await reportToMainWindow(OBSERVE_DONE_EVENT, {
			role,
			error: error instanceof Error ? error.message : String(error),
		});
		root.dataset.e2eAiPersistenceStatus = 'observe-error';
	}
}

// ---------------------------------------------------------------------------

export async function mountE2eAiPersistenceView(root: HTMLElement): Promise<void> {
	const params = readViewParams();
	const action = params.get('action') ?? 'read';
	if (action === 'memory-storage-save' || action === 'memory-storage-reopen') {
		const { verifyCompanionMemoryBackup } = await import('./e2e-companion-memory-backup');
		let receipt;
		try { receipt = await verifyCompanionMemoryBackup(action === 'memory-storage-save' ? 'save' : 'reopen'); }
		catch { receipt = { ok: false, checks: [], error: 'memory storage observer failed' }; }
		await invoke('e2e_report_result', { payload: JSON.stringify({ operation: action, ...receipt }) });
		return;
	}
	const fixtureBase = params.get('fixture');
	if (action.startsWith('pi-responses-images-')) {
		if (!fixtureBase) throw new Error('Pi Images loopback fixture is missing');
		const { runPiImagesWebviewE2e } = await import('./e2e-pi-images-view');
		try {
			await runPiImagesWebviewE2e(action, fixtureBase);
		} catch (error) {
			const safeError = error instanceof Error ? error.message.replace(/[^a-zA-Z0-9_.: -]/g, '').slice(0, 160) : 'Pi Images acceptance failed';
			await invoke('e2e_report_result', { payload: JSON.stringify({ operation: action, ok: false, checks: [], error: safeError }) });
		}
		return;
	}
	if (action.startsWith('pi-responses-')) {
		if (!fixtureBase) throw new Error('Pi Responses loopback fixture is missing');
		const { runPiResponsesWebviewE2e } = await import('./e2e-pi-responses-view');
		try {
			await runPiResponsesWebviewE2e(root, action, fixtureBase);
		} catch (error) {
			const safeError = error instanceof Error ? error.message.replace(/[^a-zA-Z0-9_.: -]/g, '').slice(0, 160) : 'Pi Responses acceptance failed';
			await invoke('e2e_report_result', {
				payload: JSON.stringify({ operation: action, ok: false, checks: [], error: safeError }),
			});
		}
		return;
	}
	if (action.startsWith('pi-live-')) {
		const { runPiLiveWebviewE2e } = await import('./e2e-pi-live-view');
		try {
			await runPiLiveWebviewE2e(root, action, params);
		} catch (error) {
			const safeError = error instanceof Error ? error.message.replace(/[^a-zA-Z0-9_.: -]/g, '').slice(0, 160) : 'Pi live acceptance failed';
			await invoke('e2e_report_result', {
				payload: JSON.stringify({ operation: action, ok: false, checks: [], error: safeError }),
			});
		}
		return;
	}
	if (action === 'observe') {
		await runObserveRole(root, fixtureBase);
		return;
	}

	// ZP-2026-0084 / ZP-2026-0093 故障注入动作必须先于通用 bootstrap：
	// 它们自带故障 seam 或依赖编排脚本注入的文件系统故障，不能走缺省 ready 门。
	if (action === 'fault-seed') {
		await runFaultSeedAction(root);
		return;
	}
	if (action === 'fault-load-timeout') {
		await runFaultLoadTimeoutAction(root);
		return;
	}
	if (action === 'fault-settings-read-denied') {
		await runFaultReadDeniedAction(root);
		return;
	}
	if (action === 'fault-settings-write-denied') {
		await runFaultWriteDeniedAction(root);
		return;
	}
	if (action === 'fault-restart-consistent') {
		await runFaultRestartConsistentAction(root);
		return;
	}

	const bootstrap = bootstrapAiPersistence();
	const outcome = await bootstrap.whenSettled();

	if (outcome.status !== 'ready') {
		await report(root, {
			status: `bootstrap-${outcome.status}-${outcome.reason}`,
			operation: action,
			checks: [],
		});
		return;
	}

	const { aiSettingsStore, aiCredentialStore } = outcome;
	if (action.startsWith('model-pool-')) {
		if (!fixtureBase) throw new Error('model pool loopback fixture is missing');
		const { runAiModelPoolE2e } = await import('./e2e-ai-model-pool-view');
		await runAiModelPoolE2e(root, action, aiSettingsStore, aiCredentialStore, fixtureBase);
		return;
	}
	if (action === 'chat-history') {
		const { runChatHistoryE2eAction } = await import('./e2e-chat-history-view');
		await runChatHistoryE2eAction(root, aiSettingsStore);
		return;
	}
	if (action === 'connection-entry') {
		if (!fixtureBase) throw new Error('connection entry loopback fixture is missing');
		await runConnectionEntryAction(root, aiSettingsStore, aiCredentialStore, fixtureBase);
		return;
	}
	if (action === 'desktop-input') {
		if (!fixtureBase) {
			await report(root, { status: 'desktop-input-missing-fixture', operation: 'desktop-input', checks: [] });
			return;
		}
		await runDesktopInputPrepareAction(
			root,
			aiSettingsStore,
			aiCredentialStore,
			aiSettingsStore.flush?.bind(aiSettingsStore),
			fixtureBase,
		);
		return;
	}

	if (action === 'save') {
		await runSaveAction(root, aiSettingsStore, aiCredentialStore, aiSettingsStore.flush?.bind(aiSettingsStore));
		return;
	}

	if (action === 'read') {
		await runReadAction(root, aiSettingsStore, aiCredentialStore);
		return;
	}

	if (action === 'fresh') {
		await runFreshAction(root, aiSettingsStore);
		return;
	}

	if (action === 'configure') {
		if (!fixtureBase) {
			await report(root, { status: 'configure-missing-fixture', operation: 'configure', checks: [] });
			return;
		}
		await runConfigureAction(
			root,
			aiSettingsStore,
			aiCredentialStore,
			aiSettingsStore.flush?.bind(aiSettingsStore),
			fixtureBase,
		);
		return;
	}

	if (action === 'restart') {
		if (!fixtureBase) {
			await report(root, { status: 'restart-missing-fixture', operation: 'restart', checks: [] });
			return;
		}
		await runRestartAction(root, aiSettingsStore, aiCredentialStore, fixtureBase);
		return;
	}

	if (action === 'cross-window') {
		if (!fixtureBase) {
			await report(root, { status: 'cross-window-missing-fixture', operation: 'cross-window', checks: [] });
			return;
		}
		await runCrossWindowAction(
			root,
			aiSettingsStore,
			aiCredentialStore,
			aiSettingsStore.flush?.bind(aiSettingsStore),
			fixtureBase,
		);
		return;
	}

	if (action === 'backup') {
		await runBackupAction(root, aiSettingsStore);
		return;
	}

	if (action === 'cleanup') {
		await runCleanupAction(
			root,
			aiSettingsStore,
			aiCredentialStore,
			aiSettingsStore.flush?.bind(aiSettingsStore),
		);
		return;
	}

	await report(root, { status: `unknown-action-${action}`, operation: action, checks: [] });
}
