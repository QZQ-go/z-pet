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

function harness(initialTurns: HostedTurn[] = [], task?: AssistantTask, extraActiveSession?: ConversationSession, forkCreationEnabled = true) {
	const listeners = new Set<(snapshot: HostedChatSnapshot) => void>();
	let snapshot: HostedChatSnapshot = { revision: 1, suiteId: 'pet', turns: initialTurns, forkCreationEnabled };
	const submit = vi.fn<HostedChatClient['submit']>();
	const stop = vi.fn<HostedChatClient['stop']>().mockResolvedValue(undefined);
	const fork = vi.fn<HostedChatClient['fork']>();
	const hostedChat: HostedChatClient = {
		list: async (_suite, sessionId) => sessionId === undefined ? snapshot
			: { ...snapshot, turns: snapshot.turns.filter((item) => item.target.conversationId === sessionId) },
		subscribe(_suite, receive) {
			listeners.add(receive);
			receive(snapshot);
			return () => { listeners.delete(receive); };
		},
		submit, stop, fork, delete: vi.fn(),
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
	const prepareHosted = vi.fn(async () => request);
	const assistantClient: AssistantAppToolClient | undefined = task && {
		snapshot: vi.fn(async () => ({ suiteId: 'pet', workspaceBinding: 'shared' as const, workspacePath: '/work', tasks: task ? [structuredClone(task)] : [], files: [] })),
		stopTask: vi.fn(), deliverInboxPayload: vi.fn(), writeInboxStatus: vi.fn(),
		resolveAppTool: vi.fn(async () => { if (task) task.hostRequest = null; }),
		openWorkspace: vi.fn(), openResult: vi.fn(), revealResult: vi.fn(), chooseResource: vi.fn(),
	};
	return {
		submit, stop, fork, legacyRespond, store, assistantClient, request, prepareHosted,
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
				captureResponderContext: () => ({ suiteId: 'pet', prepareHosted }),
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

	it('retries only the current session on ordinary send and submits the edited draft once', async () => {
		const fixture = harness();
		const other = await fixture.store.createSession({ id: 'other', suiteId: 'pet' });
		const setActiveSession = fixture.store.setActiveSession;
		let recoverCurrent = false;
		const writes = vi.spyOn(fixture.store, 'setActiveSession').mockImplementation((input) => {
			if (input.sessionId === 'chat' && recoverCurrent) return setActiveSession(input);
			return Promise.reject(new Error('metadata write failed'));
		});
		fixture.submit.mockResolvedValue({ status: 'accepted', turn });
		const { root } = await fixture.mount();
		const retrySave = '[data-chat-history-retry-write]';
		const send = (draft: string) => {
			const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
			input.value = draft;
			input.dispatchEvent(new Event('input', { bubbles: true }));
			root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
		};
		const select = async (id: string) => {
			root.querySelector<HTMLButtonElement>(`[data-chat-session-row][data-chat-session-id="${id}"]`)!.click();
			await vi.waitFor(() => {
				expect(root.querySelector('[data-chat-history-load-status="ready"]')).not.toBeNull();
				expect(root.querySelector(retrySave)).not.toBeNull();
			});
		};
		await select(other.id);
		await select('chat');

		send('保存失败前的旧草稿');
		await vi.waitFor(() => expect(root.textContent).toContain('消息尚未保存，请重试。草稿已保留。'));
		expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('保存失败前的旧草稿');
		expect(root.querySelector(retrySave)).not.toBeNull();
		expect(fixture.prepareHosted).not.toHaveBeenCalled();
		expect(fixture.submit).not.toHaveBeenCalled();
		expect(writes.mock.calls.map(([input]) => input.sessionId)).toEqual(['other', 'chat', 'chat']);

		recoverCurrent = true;
		send('重新编辑后的草稿');
		await vi.waitFor(() => expect(fixture.submit).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ conversationId: 'chat', message: '重新编辑后的草稿' }), fixture.request,
		));
		expect(writes.mock.calls.map(([input]) => input.sessionId)).toEqual(['other', 'chat', 'chat', 'chat']);
		expect(root.querySelector(retrySave)).toBeNull();
		await select(other.id);
		expect(root.querySelector(retrySave)).not.toBeNull();
		expect(writes.mock.calls.filter(([input]) => input.sessionId === other.id)).toHaveLength(1);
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
			content: '可读的完整回复', metadata: { status: 'completed', workRequestId: 'original-work' }, includeInAiHistory: true,
			origin: { sessionId: 'original', messageId: 'original-reply' },
		}] });
		const projected = projectHostedChatSession(persisted, [{ ...turn, state: 'cancelled', reply: '已停止片段' }, { ...retry, taskId: null }]);
		expect(projected.messages.map(({ id, text }) => [id, text])).toEqual([
			['message', turn.message], ['attempt', '已停止片段'], ['retry', '可读的完整回复'],
		]);
		expect(projected.messages[projected.messages.length - 1]).toMatchObject({
			origin: { sessionId: 'original', messageId: 'original-reply' },
			metadata: { workRequestId: 'original-work' },
		});
	});

	it('forks the first completed reply, replays a lost receipt after remount, and starts an independent request on a later click', async () => {
		const completed: HostedTurn = { ...turn, state: 'succeeded', reply: '首条完整回复' };
		const latest: HostedTurn = {
			...turn, target: { ...turn.target, attemptId: 'second-attempt' }, messageId: 'second-message',
			message: '后续问题', state: 'failed', reply: '失败回复',
		};
		const fixture = harness([completed, latest]);
		const branch = await fixture.store.createSession({ id: 'branch', title: '当前会话 · 分支', suiteId: 'pet' });
		const branchTurn: HostedTurn = {
			...completed, target: { ...turn.target, conversationId: branch.id, attemptId: 'branch-attempt' }, messageId: 'branch-message',
		};
		const forkButton = '[data-chat-fork-message][data-chat-message-id="attempt"]';
		const sourceRow = '[data-chat-session-row][data-chat-session-id="chat"]';
		fixture.fork.mockRejectedValueOnce(new Error('receipt lost')).mockResolvedValue(branch);
		const first = await fixture.mount();
		await vi.waitFor(() => expect(first.root.querySelectorAll('[data-chat-fork-message]')).toHaveLength(1));
		const input = first.root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = '保留草稿';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		first.root.querySelector<HTMLButtonElement>(forkButton)!.click();
		await vi.waitFor(() => expect(first.root.textContent).toContain('创建分支失败'));
		expect(first.root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('保留草稿');
		expect(await fixture.store.getActiveSessionId()).toBe('chat');
		expect(fixture.fork).toHaveBeenCalledExactlyOnceWith({ suiteId: 'pet', sessionId: 'chat', attemptId: 'attempt', requestId: expect.any(String) });

		first.view.dispose();
		first.root.remove();
		fixture.publish([completed, latest, branchTurn]);
		const second = await fixture.mount();
		second.root.querySelector<HTMLButtonElement>(forkButton)!.click();
		await vi.waitFor(() => expect(second.root.textContent).toContain('已创建独立分支'));
		await vi.waitFor(async () => expect(await fixture.store.getActiveSessionId()).toBe(branch.id));
		expect(fixture.fork.mock.calls[1]).toEqual(fixture.fork.mock.calls[0]);
		expect(second.root.querySelector('[data-chat-messages]')?.textContent).toContain('首条完整回复');
		expect(second.root.querySelector('[data-chat-messages]')?.textContent).not.toContain('后续问题');
		expect(second.root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('');
		expect(document.activeElement).toBe(second.root.querySelector('[data-chat-input]'));
		expect(fixture.submit).not.toHaveBeenCalled();
		expect(fixture.legacyRespond).not.toHaveBeenCalled();

		second.root.querySelector<HTMLButtonElement>(sourceRow)!.click();
		await vi.waitFor(() => expect(second.root.querySelector(forkButton)).not.toBeNull());
		second.root.querySelector<HTMLButtonElement>(forkButton)!.click();
		await vi.waitFor(() => expect(fixture.fork).toHaveBeenCalledTimes(3));
		expect(fixture.fork.mock.calls[2][0].requestId).not.toBe(fixture.fork.mock.calls[0][0].requestId);
	});

	it('keeps an existing hosted branch open and able to continue while fork creation is disabled', async () => {
		const branch: ConversationSession = {
			...session, id: 'branch', forkedFrom: { sessionId: session.id, messageId: turn.target.attemptId },
		};
		const copied: HostedTurn = {
			...turn, target: { ...turn.target, conversationId: branch.id }, state: 'succeeded', reply: '分支原有回复',
		};
		const fixture = harness([copied], undefined, branch, false);
		fixture.submit.mockResolvedValue({ status: 'accepted', turn: copied });
		const { root } = await fixture.mount();
		await vi.waitFor(() => expect(root.textContent).toContain(copied.reply));
		expect(root.querySelector('[data-chat-fork-message]')).toBeNull();

		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = '在已有分支继续';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
		await vi.waitFor(() => expect(fixture.submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
			conversationId: branch.id, message: '在已有分支继续',
		}), fixture.request));
		expect(fixture.fork).not.toHaveBeenCalled();
		expect(fixture.legacyRespond).not.toHaveBeenCalled();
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
