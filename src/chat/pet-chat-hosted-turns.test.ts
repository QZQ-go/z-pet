// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantAppToolClient, AssistantHostRequest, AssistantTask } from '../assistant/assistant-client';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createFakePreferencesRepository } from '../state/pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createPetPreferencesOperations } from '../state/pet-preferences-service-operations';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession } from './conversation-store';
import type { HostedChatClient, HostedChatSnapshot, HostedChatTurnRequest, HostedTurn } from './hosted-chat';
import { mountPetChatApp, type PetChatAppController } from './pet-chat-app';
import { projectHostedChatSession } from './pet-chat-hosted-turns';
import { hydrateConversationSession } from './pet-chat-session-state';

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...await importOriginal<typeof import('@tauri-apps/api/core')>(),
	invoke: invokeMock,
}));

const date = '2026-12-05T00:00:00.000Z';
const session: ConversationSession = {
	id: 'chat', suiteId: 'pet', title: '当前会话', titleSource: 'user-renamed',
	createdAt: date, updatedAt: date, linearHistory: true, messages: [],
};
const turn: HostedTurn = {
	target: { conversationId: 'chat', suiteId: 'pet', attemptId: 'attempt' },
	submissionId: 'submit-1', messageId: 'message', message: '跨窗提问',
	createdAt: date, state: 'running', taskId: 'task', projectionPending: false,
};
const mounted: PetChatAppController[] = [];

afterEach(() => {
	mounted.splice(0).forEach((view) => view.dispose());
	document.body.replaceChildren();
	window.localStorage.clear();
	invokeMock.mockReset();
});

function harness(initialTurns: HostedTurn[] = [], task?: AssistantTask, extraActiveSession?: ConversationSession) {
	const listeners = new Set<(snapshot: HostedChatSnapshot) => void>();
	let snapshot: HostedChatSnapshot = { revision: 1, suiteId: 'pet', turns: initialTurns };
	const submit = vi.fn<HostedChatClient['submit']>();
	const stop = vi.fn<HostedChatClient['stop']>().mockResolvedValue(undefined);
	const hostedChat: HostedChatClient = {
		list: async () => snapshot,
		subscribe(_suite, receive) {
			listeners.add(receive);
			receive(snapshot);
			return () => { listeners.delete(receive); };
		},
		submit, stop, delete: vi.fn(),
	};
	const store = createMemoryConversationStore({
		activeSessionId: extraActiveSession?.id ?? session.id,
		sessions: extraActiveSession ? [session, extraActiveSession] : [session],
	});
	const aiSettingsStore = createMemoryAiSettingsStore({
		configurations: [{
			id: 'test', providerId: 'openai-compatible', baseURL: 'http://127.0.0.1:12345/v1',
			apiFormat: 'openai-chat-completions', modelId: 'test', models: [{ id: 'test', enabled: true, source: 'manual' }],
		}],
	});
	aiSettingsStore.setDefaultChatModel({ configurationId: aiSettingsStore.getConfigurations()[0].id, modelId: 'test' });
	const legacyRespond = vi.fn();
	const request = {} as HostedChatTurnRequest;
	const assistantClient: AssistantAppToolClient | undefined = task && {
		snapshot: vi.fn(async () => ({ suiteId: 'pet', workspaceBinding: 'shared' as const, workspacePath: '/work', tasks: task ? [structuredClone(task)] : [], files: [] })),
		stopTask: vi.fn(), deliverInboxPayload: vi.fn(), writeInboxStatus: vi.fn(),
		resolveAppTool: vi.fn(async () => { if (task) task.hostRequest = null; }),
		openWorkspace: vi.fn(), openResult: vi.fn(), revealResult: vi.fn(), chooseResource: vi.fn(),
	};
	return {
		submit, stop, legacyRespond, store, assistantClient, request,
		publish(turns: HostedTurn[]) {
			snapshot = { ...snapshot, revision: snapshot.revision + 1, turns };
			listeners.forEach((receive) => receive(snapshot));
		},
		async mount() {
			const preferences = createPetPreferencesRepositoryService({ repository: createFakePreferencesRepository() });
			const root = document.createElement('div');
			document.body.append(root);
			const view = mountPetChatApp(root, {
				hostedChat, assistantClient, aiSettingsStore, conversationStore: store,
				petPreferencesRepositoryService: preferences, petPreferencesOperations: createPetPreferencesOperations(preferences),
				companionIdentity: { suiteId: 'pet' }, respond: legacyRespond,
				layoutVariant: 'classic',
				captureResponderContext: () => ({ suiteId: 'pet', prepareHosted: async () => request }),
			});
			mounted.push(view);
			await vi.waitFor(() => expect(root.querySelector('[data-chat-history-load-status="ready"]')).not.toBeNull());
			return { root, view };
		},
	};
}

describe('full chat hosted turns', () => {
	it('submits a new user turn once without a renderer-owned message write', async () => {
		const fixture = harness();
		fixture.submit.mockResolvedValue({ status: 'accepted', turn });
		const { root } = await fixture.mount();
		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = '跨窗提问';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled, root.textContent ?? '').toBe(false);
		root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
		await vi.waitFor(() => expect(fixture.submit.mock.calls, root.textContent ?? '').toHaveLength(1));
		expect(fixture.submit).toHaveBeenCalledWith(
			expect.objectContaining({ conversationId: 'chat', suiteId: 'pet', message: '跨窗提问' }), fixture.request,
		);
		expect(fixture.legacyRespond).not.toHaveBeenCalled();
		expect((await fixture.store.getSession({ sessionId: 'chat' }))?.messages).toEqual([]);
	});

	it('executes the hosted app request once and rebuilds the running turn after disposal', async () => {
		invokeMock.mockResolvedValue(undefined);
		const hostRequest: AssistantHostRequest = {
			id: 'app-request', taskId: 'task', tool: 'ai_connection_list', createdAt: Date.parse(date),
		};
		const active: HostedTurn = {
			...turn, hostRequestId: hostRequest.id, hostRequest,
			liveReply: '已到达的半段',
		};
		const fixture = harness([active], {
			id: 'task', attemptId: 'attempt', conversationId: 'chat', messageId: 'message', suiteId: 'pet',
			title: '读取模型连接', status: 'waiting-host', startedAt: Date.parse(date), finishedAt: null, hostRequest, operations: [],
		});
		const first = await fixture.mount();
		await vi.waitFor(() => expect(fixture.assistantClient?.resolveAppTool).toHaveBeenCalledExactlyOnceWith(
			'pet', 'task', 'app-request', expect.objectContaining({ ok: true, code: 'ok' }), turn.target,
		));
		expect(invokeMock).toHaveBeenCalledWith('assistant_claim_hosted_app_tool', {
			suiteId: 'pet', taskId: 'task', requestId: 'app-request', target: turn.target,
		});
		expect(first.root.querySelector('[data-chat-assistant-confirmation]')).toBeNull();
		first.view.dispose();
		expect(fixture.stop).not.toHaveBeenCalled();
		const rebuilt = await fixture.mount();
		await vi.waitFor(() => expect(rebuilt.root.textContent).toContain('已到达的半段'));
		expect(fixture.assistantClient?.stopTask).not.toHaveBeenCalled();
		expect(fixture.assistantClient?.resolveAppTool).toHaveBeenCalledTimes(1);
		const newestText = '已到达的半段，接续正文';
		fixture.publish([{ ...turn, liveReply: newestText }]);
		await vi.waitFor(() => expect(rebuilt.root.textContent).toContain(newestText));
		rebuilt.root.querySelector<HTMLButtonElement>('[data-chat-stop]')!.click();
		expect(fixture.stop).toHaveBeenCalledWith(turn.target);
		expect(fixture.submit).not.toHaveBeenCalled();
	});

	it('keeps prior retries visible and prefers the complete persisted reply to a notification preview', () => {
		const retry: HostedTurn = { ...turn, target: { ...turn.target, attemptId: 'retry' }, retryOf: 'attempt',
			state: 'succeeded', reply: '回复摘要' };
		const persisted = hydrateConversationSession({ ...session, messages: [{
			id: 'retry', sessionId: 'chat', createdAt: date, role: 'assistant',
			content: '可读的完整回复', metadata: { status: 'completed' }, includeInAiHistory: true,
		}] });
		const projected = projectHostedChatSession(persisted, [{ ...turn, state: 'cancelled', reply: '已停止片段' }, retry]);
		expect(projected.messages.map(({ id, text }) => [id, text])).toEqual([
			['message', turn.message], ['attempt', '已停止片段'], ['retry', '可读的完整回复'],
		]);
	});

	it('remembers the exact reply read from the sidebar after recreating the window', async () => {
		const completed = { ...turn, state: 'succeeded' as const, reply: '已完成', completedAtMs: Date.now() };
		const fixture = harness([completed], undefined, { ...session, id: 'other', title: '另一段对话' });
		const first = await fixture.mount();
		const unread = '[data-chat-session-status="unread"] [data-chat-session-id="chat"]';
		await vi.waitFor(() => expect(first.root.querySelector(unread)).not.toBeNull());
		first.root.querySelector<HTMLButtonElement>(unread)!.click();
		await vi.waitFor(() => expect(first.root.querySelector('[data-chat-messages]')?.textContent).toContain('已完成'));
		first.root.querySelector<HTMLButtonElement>('[data-chat-session-row][data-chat-session-id="other"]')!.click();
		await vi.waitFor(async () => expect(await fixture.store.getActiveSessionId()).toBe('other'));
		first.view.dispose();
		const rebuilt = await fixture.mount();
		expect(rebuilt.root.querySelector(unread)).toBeNull();
		fixture.publish([{ ...completed, target: { ...completed.target, attemptId: 'next-attempt' } }]);
		await vi.waitFor(() => expect(rebuilt.root.querySelector(unread)).not.toBeNull());
	});
});
