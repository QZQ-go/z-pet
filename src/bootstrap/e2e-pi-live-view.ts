import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import type { AiSettingsStore } from '../ai/ai-settings-store';
import { normalizeAiServiceBaseURL, OPENCODE_GO_SERVICE_PRESET_BASE_URL } from '../ai/ai-service-preset-catalog';
import { openPetChatWindow } from '../shell/pet-chat-window';
import { parseTauriCommandError } from '../shell/tauri-command-policy';

/**
 * ZP-2026-0129 live provider 验收：`?view=e2e-ai-persistence&action=pi-live-*`
 * （Rust 侧由 `ZPET_AI_PERSISTENCE_E2E=1` + `ZPET_PI_LIVE_ACCEPTANCE=1` 与隔离
 * 验收身份导航进入；凭据由编排脚本预置到隔离 HOME 的本机凭据文件）。
 *
 * 与 `pi-responses-*`（loopback fixture）不同，本动作指向**真实** OpenCode Go
 * 订阅端点，因此边界比 fixture 更窄：
 *
 * - 只允许隔离验收身份（CI 验收包 `com.qzq.zpet.ci` 或专用 debug 身份）；
 * - base URL 必须精确等于 OpenCode Go 订阅预设地址，模型必须在该预设的推荐表内；
 * - 凭据值不进入 WebView：连接以预置 credentialRef 保存，宿主按 ref 解析；
 * - 每个动作最多产生一次真实 probe / 一次真实聊天，不重放、不重试。
 *
 * 三个动作：`pi-live-save`（保存连接与凭据状态）、`pi-live-run`（真实 probe +
 * 真实聊天 + 自动标题）、`pi-live-reopen`（冷启动读回，不产生新请求）。
 */

const SERVICE = 'Pi live provider acceptance';
const RESULT_EVENT = 'z-pet://e2e/pi-live-result';
const CHAT_RECEIPT_TIMEOUT_MS = 150_000;
const MEMORY_RECEIPT_TIMEOUT_MS = 12 * 60_000;

/** 隔离验收身份：CI 验收包或专用 live 身份；正式发行身份 `com.qzq.zpet` 不在内。 */
export const PI_LIVE_ACCEPTANCE_PROFILE_PATTERN = /^com\.qzq\.zpet\.(?:ci|pi-live-[A-Za-z0-9-]+)$/;

type Check = { id: string; ok: boolean; expected?: string | number | boolean; actual?: string | number | boolean };
type Receipt = { ok: boolean; checks: Check[]; facts?: Record<string, unknown>; error?: string };

/** 只接受隔离验收身份，避免在正式用户 profile 上发起真实付费请求。 */
export function validatePiLiveProfile(profile: string): string {
	const profileName = profile.split(String.fromCharCode(92)).join('/').split('/').filter(Boolean).pop() ?? '';
	if (!PI_LIVE_ACCEPTANCE_PROFILE_PATTERN.test(profileName)) {
		throw new Error('Pi live acceptance requires an isolated acceptance profile');
	}
	return profileName;
}

/** Go baseline keeps its endpoint; opt-in synthetic acceptance may select an explicit HTTPS service. */
export function validatePiLiveBaseURL(value: string | null, explicitService = false): string {
	const normalized = normalizeAiServiceBaseURL(value ?? '');
	if (explicitService && value && normalized) {
		try {
			const explicit = new URL(value);
			if (explicit.protocol === 'https:' && !explicit.username && !explicit.password && !explicit.search && !explicit.hash) return normalized;
		} catch { /* Fail closed below. */ }
	}
	if (normalized !== OPENCODE_GO_SERVICE_PRESET_BASE_URL) {
		throw new Error('Pi live acceptance requires the OpenCode Go subscription endpoint');
	}
	return normalized;
}

/**
 * 验收模型：必须显式给出 Go 订阅目录中的模型 id，且不因失败自动换模型。
	 * 16-token probe 需要模型能在该预算内产出助手文本（reasoning 模型会耗尽预算），
 * 因此验收模型由编排脚本显式选择并记录，而不是沿用目录默认项。
 */
export function validatePiLiveModel(value: string | null): string {
	const model = (value ?? '').trim();
	if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(model)) {
		throw new Error('Pi live acceptance requires an explicit OpenCode Go model id');
	}
	return model;
}

/** 预置凭据 ref：由编排脚本写入隔离 HOME 的本机凭据文件。 */
export function validatePiLiveCredentialRef(value: string | null): string {
	const ref = (value ?? '').trim();
	if (!/^ai-connection:[A-Za-z0-9._:-]{1,120}$/.test(ref)) {
		throw new Error('Pi live acceptance requires a pre-seeded connection credential ref');
	}
	return ref;
}

function control<T extends HTMLElement>(root: HTMLElement, selector: string): T {
	const found = root.querySelector<T>(selector);
	if (!found) throw new Error('Production settings control missing: ' + selector);
	for (let parent = found.parentElement; parent; parent = parent.parentElement) {
		if (parent instanceof HTMLDetailsElement && !parent.open) parent.querySelector('summary')?.click();
	}
	return found;
}

function click(root: HTMLElement, selector: string): void {
	const button = control<HTMLButtonElement>(root, selector);
	if (button.disabled || button.closest('[hidden]')) throw new Error('Production settings control unavailable: ' + selector);
	button.click();
}

async function until<T>(read: () => T | Promise<T>, ready: (value: T) => boolean, label: string, timeoutMs = 60_000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const value = await read();
		if (ready(value)) return value;
		await new Promise<void>((resolve) => setTimeout(resolve, 60));
	}
	throw new Error('Pi live acceptance did not settle: ' + label);
}

const savedService = (store: AiSettingsStore) =>
	store.getConfigurations().find((entry) => entry.serviceName === SERVICE);

/** 生产设置面板 + 生产聊天窗口 + 真实 provider 的隔离验收动作。 */
export async function runPiLiveWebviewE2e(
	root: HTMLElement,
	action: string,
	params: URLSearchParams,
): Promise<void> {
	const checks: Check[] = [];
	const equal = (id: string, expected: string | number | boolean, actual: string | number | boolean): void => {
		checks.push({ id, ok: expected === actual, expected, actual });
		if (expected !== actual) throw new Error('Pi live acceptance check failed: ' + id);
	};
	let unmount: (() => void) | undefined;
	let chat: WebviewWindow | undefined;
	let unlisten: (() => void) | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let receipt: Receipt = { ok: false, checks };
	try {
		const memory = params.get('liveMemory') === '1';
		const authoring = params.get('liveAuthoring') === '1';
		if (memory && authoring) throw new Error('Pi live acceptance modes must be exclusive');
		const profile = validatePiLiveProfile(await appLocalDataDir());
		const baseURL = validatePiLiveBaseURL(params.get('liveBase'), memory || authoring);
		const servicePresetId = baseURL === OPENCODE_GO_SERVICE_PRESET_BASE_URL ? 'opencode-go' : 'custom-openai-compatible';
		const model = validatePiLiveModel(params.get('liveModel'));
		const credentialRef = validatePiLiveCredentialRef(params.get('liveCredentialRef'));
		const persistence = await bootstrapAiPersistence().whenSettled();
		if (persistence.status !== 'ready') throw new Error('Isolated AI persistence unavailable:' + persistence.reason);
		const { aiSettingsStore: store, aiCredentialStore: credentials } = persistence;
		const url = new URL(window.location.href);
		url.searchParams.set('section', 'ai');
		window.history.replaceState(window.history.state, '', url);
		const [{ mountPetConsoleApp }, { createDefaultPetBootstrapContext }] = await Promise.all([
			import('../console/app'), import('./default-pet-context'),
		]);
		const context = await createDefaultPetBootstrapContext();
		unmount = await mountPetConsoleApp(root, {
			appearance: context.appearance, aiSettingsStore: store, aiCredentialStore: credentials,
			installedAssetRegistry: context.installedAssetRegistry, installedAssetStoreIndex: context.installedAssetStoreIndex,
		});
		receipt.facts = { profile, baseURL, model, servicePresetId, apiFormat: 'openai-chat-completions' };

		if (action === 'pi-live-save') {
			equal('save:fresh-profile', 0, store.getConfigurations().length);
			const saved = store.saveConfiguration({
				providerId: 'openai-compatible',
				servicePresetId,
				authPolicy: 'required',
				serviceName: SERVICE,
				apiFormat: 'openai-chat-completions',
				baseURL,
				modelId: model,
				modelIds: [model],
				models: [{ id: model, enabled: true, source: 'manual', ...(memory || authoring ? { supportsToolCalls: true, supportsVision: true } : {}) }],
				credentialRef: credentialRef as `ai-connection:${string}`,
			});
			await store.flush?.();
			equal('save:preset-preserved', servicePresetId, saved.servicePresetId ?? '');
			equal('save:chat-completions-protocol', 'openai-chat-completions', saved.apiFormat ?? '');
			equal('save:subscription-endpoint', baseURL, saved.baseURL ?? '');
			equal('save:exact-model', model, saved.models.filter((entry) => entry.added ?? entry.enabled).map((entry) => entry.id).join(','));
			equal('save:seeded-credential-ref-preserved', credentialRef, saved.credentialRef);
			equal('save:no-probe-record-before-run', 0, saved.modelTests?.length ?? 0);
		}

		const saved = savedService(store);
		if (!saved) throw new Error('Saved live connection missing');
		equal('saved:preset-preserved', servicePresetId, saved.servicePresetId ?? '');
		equal('saved:subscription-endpoint', baseURL, saved.baseURL ?? '');
		equal('saved:seeded-credential-ref-preserved', credentialRef, saved.credentialRef);
		equal('saved:credential-configured', 'configured', credentials.getCredentialStatus(saved.credentialRef).status);
		const nativePresent = await invoke<boolean>('ai_has_chat_credential', {
			providerId: saved.providerId, credentialRef: saved.credentialRef,
		});
		equal('saved:credential-present-in-native-store', true, nativePresent);
		equal('saved:one-rendered-model', 1, root.querySelectorAll('[data-ai-model-row]').length);
		if (authoring) equal('saved:vision-explicitly-enabled', true, saved.models.find((entry) => entry.id === model)?.supportsVision === true);

		if (action === 'pi-live-run') {
			equal('probe:still-unverified-before-run', 0, saved.modelTests?.length ?? 0);
			if (!memory && !authoring) {
			click(root, '[data-ai-model-action="test"]');
			const probed = await until(
				() => savedService(store),
				(value) => value?.modelTests?.some((test) => test.modelId === model && test.ok) === true,
				'real probe result',
			);
			await until(() => root.querySelector<HTMLButtonElement>('[data-ai-model-action="test"]')?.disabled, (value) => value === false, 'probe idle');
			equal('probe:one-successful-record', 1, probed?.modelTests?.filter((test) => test.ok && test.modelId === model).length ?? 0);
      }
			const defaultSelect = control<HTMLSelectElement>(root, '[data-ai-default-chat-model-select]');
			defaultSelect.value = JSON.stringify({ configurationId: saved.id, modelId: model });
			defaultSelect.dispatchEvent(new Event('change', { bubbles: true }));
			if (authoring) {
				store.setTitleTaskModel(null);
				await store.flush?.();
				equal('title:disabled-for-single-turn-authoring', true, store.getTitleTaskModel() === null);
			} else {
			const titleSelect = control<HTMLSelectElement>(root, '[data-ai-title-task-model-select]');
			const option = [...titleSelect.options].find((candidate) => candidate.dataset.aiTitleTaskConfigurationId === saved.id
				&& candidate.dataset.aiTitleTaskModelId === model);
			if (!option) throw new Error('Production automatic title model option missing');
			titleSelect.value = option.value;
			titleSelect.dispatchEvent(new Event('change', { bubbles: true }));
			await store.flush?.();
			equal('title:explicit-model-selection', model, store.getTitleTaskModel()?.modelId ?? '');
			}
		} else if (action === 'pi-live-reopen') {
			if (!memory && !authoring) equal('reopen:probe-record-persisted', true, saved.modelTests?.some((test) => test.modelId === model && test.ok) ?? false);
			if (authoring) equal('reopen:title-disabled', true, store.getTitleTaskModel() === null);
			else equal('reopen:title-model-persisted', model, store.getTitleTaskModel()?.modelId ?? '');
		} else if (action !== 'pi-live-save') {
			throw new Error('Unknown Pi live acceptance phase');
		}

		if (action === 'pi-live-run' || (action === 'pi-live-reopen' && (memory || authoring))) {
			const result = new Promise<Receipt>((resolve, reject) => {
				timer = setTimeout(() => reject(new Error('Pi live chat receipt timed out')), memory || authoring ? MEMORY_RECEIPT_TIMEOUT_MS : CHAT_RECEIPT_TIMEOUT_MS);
				void listen<Receipt>(RESULT_EVENT, (event) => resolve(event.payload)).then((stop) => { unlisten = stop; });
			});
			void result.catch(() => {});
			await until(() => Boolean(unlisten), Boolean, 'result listener', 10_000);
			await openPetChatWindow({ configurationId: saved.id, modelId: model });
			chat = await until(() => WebviewWindow.getByLabel('pet-chat'), Boolean, 'native chat window') ?? undefined;
			const chatReceipt = await result;
			checks.push(...chatReceipt.checks);
			receipt.facts = { ...receipt.facts, ...chatReceipt.facts };
			if (!chatReceipt.ok) throw new Error(chatReceipt.error ?? 'Pi live chat checks failed');
      if (action === 'pi-live-reopen' && params.get('liveMemory') === '1') {
        await chat?.close(); chat = undefined;
        const { verifyCompanionMemoryQuickInput } = await import('./e2e-companion-memory-quick');
        const quickReceipt = await verifyCompanionMemoryQuickInput();
        checks.push(...quickReceipt.checks);
        receipt.facts = { ...receipt.facts, ...quickReceipt.facts };
        if (!quickReceipt.ok) throw new Error(quickReceipt.error ?? 'Pi live memory quick input failed');
        const { verifyCompanionMemoryBackup } = await import('./e2e-companion-memory-backup');
        const backupReceipt = await verifyCompanionMemoryBackup();
        checks.push(...backupReceipt.checks);
        if (!backupReceipt.ok) throw new Error(backupReceipt.error ?? 'Pi live memory backup failed');
      }
		} else {
			equal('no-chat-window-opened', true, (await WebviewWindow.getByLabel('pet-chat')) === null);
		}
		receipt.ok = checks.every((check) => check.ok);
	} catch (error) {
		const native = parseTauriCommandError(error);
		const safeField = (value: string): string => value.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80);
		receipt.error = native ? `native:${safeField(native.code)}:${safeField(native.stage)}`
			: error instanceof Error && /^(Pi live|Production|Isolated|Saved|Unknown) /.test(error.message)
				? error.message : 'Pi live acceptance failed';
	} finally {
		clearTimeout(timer);
		unlisten?.();
		await chat?.close().catch(() => {});
		unmount?.();
	}
	await invoke('e2e_report_result', { payload: JSON.stringify({ operation: action, ...receipt }) });
}
