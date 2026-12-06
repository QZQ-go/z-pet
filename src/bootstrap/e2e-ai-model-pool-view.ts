import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { AiCredentialStore } from '../ai/ai-credential-store';
import type { AiSettingsConfiguration, AiSettingsStore } from '../ai/ai-settings-store';
import { isAiChatErrorKind } from '../ai/ai-chat-events';
import { hasEnabledAiChatModel } from '../ai/ai-first-run-setup';
import { openPetChatWindow } from '../shell/pet-chat-window';

const SERVICE_NAME = 'zpet-e2e-model-pool';
const PRIMARY = 'loopback-primary';
const SECONDARY = 'loopback-secondary';
// Construct only the synthetic fixture input at runtime, outside V8 code cache.
const TOKEN = ['zpet', 'e2e', 'loopback', 'token'].join('-');
const TIMEOUT = 60_000;
const READY_EVENT = 'z-pet://e2e/connection-entry-ready';
const COMMAND_EVENT = 'z-pet://e2e/connection-entry-command';
const RESULT_EVENT = 'z-pet://e2e/connection-entry-result';

type Check = { id: string; ok: boolean; expected?: string | number | boolean; actual?: string | number | boolean };
type SendResult = { configurationId: string; modelId: string; messageCount: number; replyCompleted: boolean; menuOpen: boolean; error?: string };

async function waitFor<T>(read: () => T | Promise<T>, ready: (value: T) => boolean, label: string, observe?: () => void): Promise<T> {
	const deadline = Date.now() + TIMEOUT;
	while (Date.now() < deadline) {
		const value = await read();
		observe?.();
		if (ready(value)) return value;
		await new Promise<void>((resolve) => setTimeout(resolve, 80));
	}
	throw new Error(`model pool E2E timed out: ${label}`);
}

function element<T extends HTMLElement>(root: HTMLElement, selector: string): T {
	const found = root.querySelector<T>(selector);
	if (!found) throw new Error(`real AI settings control is missing: ${selector}`);
	return found;
}

function reveal(element: HTMLElement): void {
	const details: HTMLDetailsElement[] = [];
	let parent = element.parentElement;
	while (parent) {
		if (parent instanceof HTMLDetailsElement && !parent.open) details.unshift(parent);
		parent = parent.parentElement;
	}
	for (const disclosure of details) disclosure.querySelector('summary')?.click();
	if (element.closest('[hidden]')) throw new Error('real AI settings control is hidden');
}

function click(root: HTMLElement, selector: string): void {
	const button = element<HTMLButtonElement>(root, selector);
	if (button.disabled) throw new Error(`real AI settings control is disabled: ${selector}`);
	reveal(button);
	button.click();
}

function fill(root: HTMLElement, selector: string, value: string): void {
	const input = element<HTMLInputElement | HTMLTextAreaElement>(root, selector);
	reveal(input);
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	input.dispatchEvent(new Event('change', { bubbles: true }));
}

function choose(root: HTMLElement, field: string, value: string): void {
	const menu = element<HTMLElement>(root, `[data-ai-form-select-menu="${field}"]`);
	click(menu, '[data-select-menu-trigger]');
	click(menu, `[data-select-menu-value="${value}"]`);
}

function members(configuration: AiSettingsConfiguration | undefined): string[] {
	return configuration?.models.filter((model) => model.added ?? model.enabled).map((model) => model.id).sort() ?? [];
}

function service(store: AiSettingsStore): AiSettingsConfiguration | undefined {
	return store.getConfigurations().find((configuration) => configuration.serviceName === SERVICE_NAME);
}

function modelAction(root: HTMLElement, configurationId: string, modelId: string, action: string): void {
	const button = [...root.querySelectorAll<HTMLButtonElement>(`[data-ai-model-action="${action}"]`)]
		.find((candidate) => candidate.dataset.configurationId === configurationId && candidate.dataset.modelId === modelId);
	if (!button || button.disabled) throw new Error(`real model ${action} control is unavailable: ${modelId}`);
	button.click();
}

function addManualModel(root: HTMLElement, modelId: string, retainedModels: string[]): void {
	fill(root, '[data-ai-model-list-input]', modelId);
	click(root, '[data-ai-model-list-add]');
	for (const candidate of [...root.querySelectorAll<HTMLElement>('[data-ai-model-list-item]')]) {
		const id = candidate.dataset.aiModelListItem!;
		if (id === modelId || retainedModels.includes(id)) continue;
		click(root, `[data-ai-model-list-remove="${id}"]`);
	}
}

async function eventOnce<T>(name: string, timeout = TIMEOUT): Promise<{ result: Promise<T> }> {
	let resolveResult!: (value: T) => void;
	let rejectResult!: (reason: Error) => void;
	const result = new Promise<T>((resolve, reject) => { resolveResult = resolve; rejectResult = reject; });
	let stop: (() => void) | undefined;
	const timer = setTimeout(() => { stop?.(); rejectResult(new Error("model pool E2E event timed out: " + name)); }, timeout);
	try {
		stop = await listen<T>(name, (event) => { clearTimeout(timer); stop?.(); resolveResult(event.payload); });
	} catch (error) { clearTimeout(timer); throw error; }
	return { result };
}

/** Exercises the production renderer; only reads canonical state for assertions. */
export async function runAiModelPoolE2e(
	root: HTMLElement,
	action: string,
	store: AiSettingsStore,
	credentials: AiCredentialStore,
	fixtureBase: string,
): Promise<void> {
	const checks: Check[] = [];
	// Only retain known application-owned feedback, never arbitrary toast text,
	// form values or credential input. Toasts disappear before the timeout.
	const feedback = new Set<string>();
	const saveFeedback = new Map([
		['配置无法保存', 'save-validation-failed'],
		['AI 配置未能写入本机磁盘', 'save-persistence-failed'],
		['AI 配置保存失败', 'save-failed'],
		['AI 配置已保存', 'save-completed'],
	]);
	const observeSaveFeedback = (): void => {
		for (const title of root.querySelectorAll<HTMLElement>('[data-console-toast-item] .pet-console-toast__title')) {
			const code = saveFeedback.get(title.textContent?.trim() ?? '');
			if (code) feedback.add(code);
		}
		for (const field of ['credential', 'baseURL', 'modelId']) {
			const message = root.querySelector<HTMLElement>(`[data-ai-field-feedback="${field}"]`);
			if (message && !message.closest('[hidden]') && message.textContent?.trim()) feedback.add(`field-feedback:${field}`);
		}
	};
	const equal = (id: string, expected: string | number | boolean, actual: string | number | boolean): void => {
		checks.push({ id, ok: expected === actual, expected, actual });
	};
	let unmount: (() => void) | undefined;
	let chat: WebviewWindow | undefined;
	async function sendChat(selection: { configurationId: string; modelId: string }, startNewSession = false): Promise<SendResult> {
		const ready = await eventOnce(READY_EVENT);
		await openPetChatWindow(startNewSession ? undefined : selection);
		await ready.result;
		chat = await WebviewWindow.getByLabel('pet-chat') ?? undefined;
		if (!chat) throw new Error('model pool chat entry did not open the native WebView');
		const response = await eventOnce<SendResult>(RESULT_EVENT, TIMEOUT + 5_000);
		await chat.emit(COMMAND_EVENT, { id: 'pool-first-send', action: 'send', ...selection, startNewSession });
		const sent = await response.result;
		if (sent.error) throw new Error(sent.error);
		return sent;
	}
	try {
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
		const add = '[data-ai-settings-form-open="create"]';
		equal(`${action}:constant-add-visible`, true, Boolean(root.querySelector(add)));
		if (action === 'model-pool-only-save') {
			equal('pool:first-add-starts-with-no-services', 0, store.getConfigurations().length);
			click(root, add);
			click(root, '[data-ai-service-preset-more]');
			click(root, '[data-ai-service-preset-choose="custom-openai-compatible"]');
			fill(root, '[data-ai-setting="serviceName"]', SERVICE_NAME);
			fill(root, '[data-ai-setting="baseURL"]', `${new URL(fixtureBase).origin}/guarded/v1`);
			fill(root, '[data-ai-credential-input]', TOKEN);
			choose(root, 'apiFormat', 'openai-chat-completions');
			addManualModel(root, SECONDARY, []);
			click(root, '[data-ai-configuration-save]');
			await waitFor(() => root.querySelector('[data-ai-settings-dialog]'), (dialog) => !dialog, 'only-save completion', observeSaveFeedback);
			await store.flush?.();
			const saved = service(store);
			equal('pool:first-add-saved-one-service', 1, store.getConfigurations().length);
			equal('pool:only-selected-model-added', SECONDARY, members(saved).join(','));
			equal('pool:only-save-unverified', false, saved?.modelTests?.some((record) => record.modelId === SECONDARY) ?? false);
			equal('pool:first-add-credential-durable', 'configured', saved ? credentials.getCredentialStatus(saved.credentialRef).status : 'missing');
			equal('pool:first-add-real-model-row', 1, root.querySelectorAll('[data-ai-model-row]').length);
		} else if (action === 'model-pool-verify-chat') {
			const existing = service(store);
			if (!existing) throw new Error('first UI-added service did not survive cold launch');
			equal('pool:only-save-model-survived-restart', SECONDARY, members(existing).join(','));
			click(root, add);
			click(root, `[data-ai-saved-service-choose="${existing.id}"]`);
			equal('pool:reuse-does-not-require-key', '', root.querySelector<HTMLInputElement>('[data-ai-credential-input]')?.value ?? '');
			addManualModel(root, PRIMARY, [SECONDARY]);
			click(root, '[data-ai-configuration-test-save]');
			const verified = await waitFor(() => service(store)?.modelTests?.find((record) => record.modelId === PRIMARY), (record) => Boolean(record), 'save and verify completion', observeSaveFeedback);
			equal('pool:added-model-verification-succeeded', true, verified?.ok === true);
			if (!verified?.ok) throw new Error('model pool verification failed: ' + (isAiChatErrorKind(verified?.errorKind) ? verified.errorKind : 'unknown'));
			await waitFor(() => root.querySelector('[data-ai-settings-dialog]'), (dialog) => !dialog, 'verify editor completion');
			await store.flush?.();
			const saved = service(store)!;
			equal('pool:reuse-keeps-service-identity', existing.id, saved.id);
			equal('pool:reuse-keeps-credential-identity', existing.credentialRef, saved.credentialRef);
			equal('pool:reuse-does-not-create-account', 1, store.getConfigurations().length);
			equal('pool:append-keeps-exact-two-members', [PRIMARY, SECONDARY].sort().join(','), members(saved).join(','));
			const defaultModel = element<HTMLSelectElement>(root, '[data-ai-default-chat-model-select]');
			reveal(defaultModel);
			defaultModel.value = JSON.stringify({ configurationId: saved.id, modelId: PRIMARY });
			defaultModel.dispatchEvent(new Event('change', { bubbles: true }));
			await store.flush?.();
			equal('pool:explicit-default-is-primary', PRIMARY, store.getDefaultChatModel()?.modelId ?? '');
			const sent = await sendChat({ configurationId: saved.id, modelId: SECONDARY });
			equal('pool:chat-exact-service', saved.id, sent.configurationId);
			equal('pool:chat-exact-model', SECONDARY, sent.modelId);
			equal('pool:chat-no-extra-picker', false, sent.menuOpen);
			equal('pool:real-composer-persisted-message-and-reply', 2, sent.messageCount);
			equal('pool:real-reply-completed', true, sent.replyCompleted);
			await store.refresh?.();
			equal('pool:explicit-model-chat-keeps-default-primary', PRIMARY, store.getDefaultChatModel()?.modelId ?? '');
		} else if (action === 'model-pool-restart-delete') {
			const saved = service(store);
			if (!saved) throw new Error('UI service missing after cold restart');
			equal('pool:restart-keeps-both-members', [PRIMARY, SECONDARY].sort().join(','), members(saved).join(','));
			equal('pool:restart-keeps-model-verification', true, saved.modelTests?.some((record) => record.modelId === PRIMARY && record.ok) ?? false);
			for (const modelId of [PRIMARY, SECONDARY]) {
				modelAction(root, saved.id, modelId, 'delete');
				click(root, '[data-ai-model-delete-confirm]');
				await waitFor(() => [...root.querySelectorAll<HTMLElement>('[data-ai-model-row]')]
					.some((row) => row.dataset.configurationId === saved.id && row.dataset.modelId === modelId), (present) => !present, `delete ${modelId}`);
			}
			await store.flush?.();
			equal('pool:last-model-deletion-keeps-service', 1, store.getConfigurations().length);
			equal('pool:last-model-deletion-keeps-key', 'configured', credentials.getCredentialStatus(saved.credentialRef).status);
			equal('pool:last-model-deletion-empty-pool', 0, root.querySelectorAll('[data-ai-model-row]').length);
			equal('pool:last-model-deletion-not-chat-configured', false, hasEnabledAiChatModel(store));
		} else if (action === 'model-pool-empty-readd') {
			const saved = service(store);
			if (!saved) throw new Error('empty service missing after cold restart');
			equal('pool:empty-after-cold-restart', 0, members(saved).length);
			equal('pool:no-resurrection-in-renderer', 0, root.querySelectorAll('[data-ai-model-row]').length);
			equal('pool:empty-service-not-chat-configured', false, hasEnabledAiChatModel(store));
			click(root, add);
			click(root, `[data-ai-saved-service-choose="${saved.id}"]`);
			addManualModel(root, PRIMARY, []);
			click(root, '[data-ai-configuration-save]');
			await waitFor(() => root.querySelector('[data-ai-settings-dialog]'), (dialog) => !dialog, 'readd only-save completion', observeSaveFeedback);
			await store.flush?.();
			equal('pool:explicit-readd-only-one-member', PRIMARY, members(service(store)).join(','));
			equal('pool:explicit-readd-reuses-saved-service', 1, store.getConfigurations().length);
			equal('pool:explicit-readd-reuses-key', saved.credentialRef, service(store)?.credentialRef ?? '');
			equal('pool:explicit-readd-real-model-row', 1, root.querySelectorAll('[data-ai-model-row]').length);
			equal('pool:readd-without-a-fixed-default', true, store.getDefaultChatModel() === null);
			equal('pool:readd-without-a-recent-model', true, store.getLastUsedModel() === null);
			const sent = await sendChat({ configurationId: saved.id, modelId: PRIMARY }, true);
			equal('pool:readd-normal-chat-uses-retained-service', saved.id, sent.configurationId);
			equal('pool:readd-normal-chat-uses-sole-model', PRIMARY, sent.modelId);
			equal('pool:readd-normal-chat-no-picker', false, sent.menuOpen);
			equal('pool:readd-fresh-chat-persisted-message-and-reply', 2, sent.messageCount);
			equal('pool:readd-normal-chat-real-reply-completed', true, sent.replyCompleted);
		} else {
			throw new Error(`unsupported model pool E2E action: ${action}`);
		}
		await chat?.close();
		chat = undefined;
		unmount();
		unmount = undefined;
		await invoke('e2e_report_result', { payload: JSON.stringify({ status: `${action}-${checks.every((check) => check.ok) ? 'ok' : 'failed'}`, operation: action, checks }) });
	} catch (error) {
		observeSaveFeedback();
		const facts = {
			dialogOpen: Boolean(root.querySelector('[data-ai-settings-dialog]')),
			formPending: root.querySelector('[data-ai-settings-form]')?.getAttribute('aria-busy') === 'true',
			serviceCount: store.getConfigurations().length,
			modelRowCount: root.querySelectorAll('[data-ai-model-row]').length,
			saveFeedback: [...feedback].join(','),
		};
		try { await chat?.close(); } catch { /* The window may already be closing. */ }
		unmount?.();
		await invoke('e2e_report_result', { payload: JSON.stringify({ status: `${action}-error`, operation: action, checks, facts, error: error instanceof Error ? error.message : String(error) }) });
	}
}
