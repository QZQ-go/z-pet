// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiTextStreamError } from '../ai/ai-gateway';
import { createE2eFailureMatrix, createE2eResponsesProbeMatrix, mountConnectionEntryE2eObserver, streamFirstMessage } from './e2e-ai-persistence-view';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createMemoryConversationStore } from '../chat/conversation-memory-store';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder } from '../chat/pet-chat-app';

const observerNative = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), emit: vi.fn(), settings: undefined as unknown }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: observerNative.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: observerNative.listen, emit: observerNative.emit }));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ WebviewWindow: { getByLabel: async () => ({ emit: observerNative.emit }) } }));
vi.mock('../ai/ai-persistence-bootstrap', () => ({ bootstrapAiPersistence: () => ({ whenSettled: async () => ({ status: 'ready', aiSettingsStore: observerNative.settings }) }) }));

const fixtureBase = 'http://127.0.0.1:65530';

describe('Pi release E2E probe evidence boundaries', () => {
	it('keeps HTTP success evidence separate from the bounded operation diagnostic', () => {
		const matrix = createE2eResponsesProbeMatrix(fixtureBase);
		const successful = matrix.filter((scenario) => scenario.expectedOk);
		expect(successful.map((scenario) => scenario.id)).toEqual([
			'completed', 'noauth-completed', 'responses-incomplete-budget',
		]);
		for (const scenario of successful) {
			expect(scenario.expectedHttpStatus).toBe(200);
			expect(scenario.expectedStatusCode).toBeNull();
		}
		expect(successful.find((scenario) => scenario.id === 'noauth-completed')?.credentialPolicy).toBe('none');
	});

	it('does not turn 2xx semantic or transport failures into successful verification', () => {
		const matrix = createE2eResponsesProbeMatrix(fixtureBase);
		const rejected = [
			'responses-failed', 'responses-cancelled', 'responses-queued', 'responses-in-progress',
			'responses-incomplete-filter', 'responses-reasoning-only', 'responses-empty', 'responses-refusal',
			'responses-missing-status', 'responses-unknown-status', 'responses-generation-error',
			'bad-json', 'responses-truncated',
		];
		for (const id of rejected) {
			expect(matrix.find((scenario) => scenario.id === id), id).toMatchObject({
				expectedOk: false,
				expectedKind: 'provider-unavailable',
				expectedHttpStatus: 200,
				expectedStatusCode: null,
			});
		}
		expect(matrix.find((scenario) => scenario.id === 'responses-headers-hang')).toMatchObject({
			expectedOk: false, expectedKind: 'request-timeout', expectedHttpStatus: 200, expectedStatusCode: null,
		});
	});

	it('preserves the budget-rejection category and finite HTTP failure status', () => {
		expect(createE2eResponsesProbeMatrix(fixtureBase)
			.find((scenario) => scenario.id === 'responses-budget-unsupported')).toMatchObject({
				expectedOk: false, expectedKind: 'unsupported-capability', expectedHttpStatus: 400, expectedStatusCode: 400,
			});
	});

	it('retains credential, model, throttling and timeout recovery requirements', () => {
		const matrix = createE2eFailureMatrix(fixtureBase);
		for (const id of ['status-401', 'status-402', 'status-403']) {
			expect(matrix.find((scenario) => scenario.id === id)?.expectedKind).toBe('invalid-credential');
		}
		expect(matrix.find((scenario) => scenario.id === 'model-not-found')?.expectedKind).toBe('model-unavailable');
		expect(matrix.find((scenario) => scenario.id === 'status-429')?.expectedKind).toBe('rate-limited');
		expect(matrix.find((scenario) => scenario.id === 'timeout')?.expectedKind).toBe('request-timeout');
	});
});


const streamFailure = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock('../ai/ai-tauri-text-chat-runner', () => ({
	createTauriAiTextStreamRunner: () => async function* () { yield 'partial'; throw streamFailure.value; },
}));

describe('release stream failure adapter', () => {
	it('retains the production error category and partial text after a broken stream', async () => {
		streamFailure.value = new AiTextStreamError('provider-unavailable', 'provider-response');
		expect(await streamFirstMessage({ providerId: 'openai-compatible', modelId: 'loopback-primary', apiFormat: 'openai-chat-completions', baseURL: fixtureBase }))
			.toEqual({ ok: false, text: 'partial', sawPartialText: true, errorKind: 'provider-unavailable' });
	});
	it('does not report arbitrary exception text or fields as a trusted error category', async () => {
		streamFailure.value = { kind: 'secret-provider-message' };
		expect(await streamFirstMessage({ providerId: 'openai-compatible', modelId: 'loopback-primary', apiFormat: 'openai-chat-completions', baseURL: fixtureBase }))
			.toEqual({ ok: false, text: 'partial', sawPartialText: true, errorKind: 'unknown' });
	});
});

describe('connection entry observer initial intent boundary', () => {
	let controller: PetChatAppController | undefined;
	afterEach(() => {
		controller?.dispose(); controller = undefined;
		vi.useRealTimers(); vi.restoreAllMocks();
		observerNative.invoke.mockReset(); observerNative.listen.mockReset(); observerNative.emit.mockReset();
		document.body.replaceChildren();
	});
	it('waits for the exact initial selection before filling and clicking the real composer', async () => {
		vi.useFakeTimers();
		const settings = createMemoryAiSettingsStore();
		const configuration = settings.saveConfiguration({ providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible', modelId: 'loopback-primary', apiFormat: 'openai-chat-completions', baseURL: fixtureBase, models: [
			{ id: 'loopback-primary', enabled: true, source: 'manual' }, { id: 'loopback-secondary', enabled: true, source: 'manual' },
		] });
		const conversations = createMemoryConversationStore();
		await conversations.createSession({ id: 'original', suiteId: 'pet', modelSelection: { configurationId: configuration.id, modelId: 'loopback-primary' } });
		await conversations.setActiveSession({ sessionId: 'original' });
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		settings.refresh = vi.fn(() => gate);
		observerNative.settings = settings;
		observerNative.invoke.mockImplementation(async (command: string, args?: any) => {
			if (command === 'initialize_chat_database') return { path: '<isolated>', schemaVersion: 1 };
			if (command === 'chat_get_active_session_id') return conversations.getActiveSessionId();
			if (command === 'chat_get_session') return conversations.getSession(args.input);
			if (command === 'chat_list_sessions') return conversations.listSessions(args.input);
			if (command === 'ai_has_chat_credential') return true;
			throw new Error('unexpected test command');
		});
		let receive!: (event: { payload: unknown }) => void;
		observerNative.listen.mockImplementation(async (_name: string, listener: typeof receive) => { receive = listener; return () => {}; });
		observerNative.emit.mockResolvedValue(undefined);
		const root = document.createElement('div'); document.body.append(root);
		const createResponder = vi.fn(async (): Promise<PetChatResponder> => async function* (input) {
			yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: 'loopback reply' };
			yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
		});
		controller = mountPetChatApp(root, { aiSettingsStore: settings, conversationStore: conversations, createResponder, companionIdentity: { suiteId: 'pet' }, initialConnectionIntent: { intentId: 'initial-secondary', configurationId: configuration.id, modelId: 'loopback-secondary' } });
		await mountConnectionEntryE2eObserver(root, controller);
		expect(observerNative.emit).toHaveBeenCalledWith('z-pet://e2e/connection-entry-ready', { ready: true });
		receive({ payload: { id: 'first-send', action: 'send', configurationId: configuration.id, modelId: 'loopback-secondary' } });
		await vi.advanceTimersByTimeAsync(160);
		try {
			expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('');
			expect(createResponder).not.toHaveBeenCalled();
		} finally { release(); }
		await vi.advanceTimersByTimeAsync(1000);
		const result = observerNative.emit.mock.calls.find(([name]) => name === 'z-pet://e2e/connection-entry-result')?.[1];
		expect(result).toMatchObject({ id: 'first-send', configurationId: configuration.id, modelId: 'loopback-secondary', messageCount: 2, replyCompleted: true });
		expect(result).not.toHaveProperty('error');
		expect(createResponder).toHaveBeenCalledTimes(1);
		expect((await conversations.getSession({ sessionId: 'original' }))?.messages).toEqual([]);
	});
	it('returns a bounded phase error when the native snapshot never settles', async () => {
		vi.useFakeTimers();
		const settings = createMemoryAiSettingsStore();
		observerNative.settings = settings;
		observerNative.invoke.mockImplementation(async (command: string) => {
			if (command === 'initialize_chat_database') return { path: '<isolated>', schemaVersion: 1 };
			if (command === 'chat_get_active_session_id') return new Promise(() => {});
			throw new Error('unexpected test command');
		});
		let receive!: (event: { payload: unknown }) => void;
		observerNative.listen.mockImplementation(async (_name: string, listener: typeof receive) => { receive = listener; return () => {}; });
		observerNative.emit.mockResolvedValue(undefined);
		const root = document.createElement('div'); document.body.append(root);
		const createResponder = vi.fn();
		controller = mountPetChatApp(root, { aiSettingsStore: settings, createResponder });
		await mountConnectionEntryE2eObserver(root, controller);
		receive({ payload: { id: 'stalled-send', action: 'send', configurationId: 'expected', modelId: 'loopback-secondary' } });
		await vi.advanceTimersByTimeAsync(60_001);
		expect(observerNative.emit).toHaveBeenCalledWith('z-pet://e2e/connection-entry-result', { id: 'stalled-send', error: 'connection entry timed out: target-composer-ready' });
		expect(createResponder).not.toHaveBeenCalled();
		expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('');
	});
});
