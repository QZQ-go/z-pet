// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore, type AiSettingsStore } from '../ai/ai-settings-store';
import { createIntentAiCredentialStore, createMemoryAiCredentialStore, type AiCredentialStore } from '../ai/ai-credential-store';
import { createTauriAppScopedAiSettingsStore, type AiSettingsAppStoreLike } from '../ai/ai-settings-persistence';
import { runAiModelPoolE2e } from './e2e-ai-model-pool-view';

const native = vi.hoisted(() => ({ invoke: vi.fn<(command: string, args?: unknown) => Promise<unknown>>(async () => undefined) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('../console/app', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../console/app')>();
	const { createStorageStub } = await import('../console/test-helpers');
	return { ...actual, mountPetConsoleApp: (...[root, options]: Parameters<typeof actual.mountPetConsoleApp>) => actual.mountPetConsoleApp(root, { ...options, storage: createStorageStub() }) };
});
vi.mock('./default-pet-context', async () => {
	const { createTestAppearance } = await import('../console/test-helpers');
	return { createDefaultPetBootstrapContext: async () => ({ appearance: createTestAppearance() }) };
});

async function runPoolAction(store: AiSettingsStore, action = 'model-pool-only-save', credentials: AiCredentialStore = createMemoryAiCredentialStore()) {
	const root = document.createElement('div');
	document.body.append(root);
	await import('../console/app');
	vi.useFakeTimers();
	const run = runAiModelPoolE2e(root, action, store, credentials, 'http://127.0.0.1:65530');
	// 真实控制台首帧要跑完整个 app 渲染；全量并发下默认 1000ms 的 waitFor 会先于首帧耗尽。
	await vi.waitFor(() => expect(Boolean(root.querySelector('[data-ai-settings-dialog]')) || native.invoke.mock.calls.some(([command]) => command === 'e2e_report_result')).toBe(true), { timeout: 10_000 });
	await vi.advanceTimersByTimeAsync(60_100);
	await run;
	const report = native.invoke.mock.calls.find(([command]) => command === 'e2e_report_result');
	expect(report).toBeDefined();
	return JSON.parse((report![1] as { payload: string }).payload);
}
const runOnlySave = (store: AiSettingsStore) => runPoolAction(store);

async function canonicalStore(reloadError?: Error) {
	let state: unknown;
	let bootstrapped = false;
	const appStore: AiSettingsAppStoreLike = {
		get: async <T>() => state as T | undefined,
		set: vi.fn(async (_key, value) => { state = value; }),
		save: vi.fn(async () => undefined),
		reload: vi.fn(async () => { if (bootstrapped && reloadError) throw reloadError; }),
	};
	const store = await createTauriAppScopedAiSettingsStore({ loadStore: async () => appStore });
	bootstrapped = true;
	return { store, appStore };
}

describe('model pool release E2E renderer driver', () => {
	afterEach(() => {
		vi.useRealTimers();
		native.invoke.mockReset();
		document.body.replaceChildren();
		localStorage.clear();
	});

	// 这条要走真实编辑器 + store 保存 / reload 链路，Windows 全量并发下会超过默认 5s。
	it('saves exactly one selected model through the actual editor', async () => {
		const store = createMemoryAiSettingsStore();
		const payload = await runOnlySave(store);
		expect(payload).toMatchObject({ status: 'model-pool-only-save-ok' });
		expect(payload.checks).toHaveLength(7);
		expect(payload.checks.every((check: { ok: boolean }) => check.ok)).toBe(true);
	}, 20000);

	it('waits for canonical persistence and retains the exact renderer assertions', async () => {
		const { store, appStore } = await canonicalStore();
		const payload = await runOnlySave(store);
		expect(payload).toMatchObject({ status: 'model-pool-only-save-ok' });
		expect(payload.checks).toHaveLength(7);
		expect(payload.checks.every((check: { ok: boolean }) => check.ok)).toBe(true);
		expect(appStore.reload).toHaveBeenCalled();
		expect(appStore.save).toHaveBeenCalled();
	});

	it('reports denied reload as a failed save without leaking form values or backend errors', async () => {
		const { store, appStore } = await canonicalStore(new Error('store.reload not allowed: secret-provider-body'));
		const payload = await runOnlySave(store);
		expect(payload).toMatchObject({
			status: 'model-pool-only-save-error',
			error: 'model pool E2E timed out: only-save completion',
			facts: { dialogOpen: true, formPending: false, serviceCount: 1, modelRowCount: 1, saveFeedback: 'save-persistence-failed' },
		});
		expect(payload.checks).toHaveLength(2);
		expect(appStore.save).not.toHaveBeenCalled();
		const report = JSON.stringify(payload);
		for (const sensitive of ['zpet-e2e-loopback-token', 'secret-provider-body', 'http://127.0.0.1:65530', 'zpet-e2e-model-pool', 'loopback-secondary']) expect(report).not.toContain(sensitive);
	});

	it('reuses the saved credential and invokes the native probe for only the newly added model', async () => {
		const store = createMemoryAiSettingsStore();
		const saved = store.saveConfiguration({
			id: 'service-model-pool', credentialRef: 'ai-connection:service-model-pool',
			providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible',
			serviceName: 'zpet-e2e-model-pool', apiFormat: 'openai-chat-completions',
			authPolicy: 'required', baseURL: 'http://127.0.0.1:65530/guarded/v1',
			modelId: 'loopback-secondary', models: [{ id: 'loopback-secondary', added: true, enabled: true, source: 'manual' }],
		});
		const resolveCredential = vi.fn(async () => { throw new Error('plaintext must stay native'); });
		const credentials = await createIntentAiCredentialStore({
			listRefs: async () => [saved.credentialRef], saveCredential: vi.fn(), deleteCredential: vi.fn(),
			resolveCredential,
		});
		native.invoke.mockImplementation(async (command, args) => {
			if (command !== 'ai_test_connection') return undefined;
			return { ok: false, providerId: 'openai-compatible', modelId: (args as { modelId: string }).modelId,
				apiFormat: 'openai-chat-completions', endpointKind: 'chat-completions',
				credentialSource: 'z-pet-local-file', errorKind: 'provider-unavailable' };
		});
		const payload = await runPoolAction(store, 'model-pool-verify-chat', credentials);
		const probes = native.invoke.mock.calls.filter(([command]) => command === 'ai_test_connection');
		expect(probes, JSON.stringify({ payload, configurations: store.getConfigurations() })).toHaveLength(1);
		expect(probes[0][1]).toMatchObject({ providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible',
			modelId: 'loopback-primary', apiFormat: 'openai-chat-completions', credentialRef: saved.credentialRef,
			credentialPolicy: 'required', baseUrl: 'http://127.0.0.1:65530/guarded/v1' });
		expect(payload).toMatchObject({ status: 'model-pool-verify-chat-error', error: 'model pool verification failed: provider-unavailable' });
		expect(store.getConfigurations()).toHaveLength(1);
		expect(store.getConfigurations()[0].models.map((model) => model.id).sort()).toEqual(['loopback-primary', 'loopback-secondary']);
		expect(resolveCredential).not.toHaveBeenCalled();
	});
});
