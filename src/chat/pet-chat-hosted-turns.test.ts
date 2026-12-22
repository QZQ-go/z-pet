// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantAppToolClient, AssistantHostRequest, AssistantTask } from '../assistant/assistant-client';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createFakePreferencesRepository } from '../state/pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createPetPreferencesOperations } from '../state/pet-preferences-service-operations';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession } from './conversation-store';
import type { HostedChatClient, HostedChatSnapshot, HostedChatTurnRequest, HostedTurn, HostedTurnEvent } from './hosted-chat';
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

function harness(initialTurns: HostedTurn[] = [], task?: AssistantTask, extraActiveSession?: ConversationSession, forkCreationEnabled = true, tasks: AssistantTask[] = [], initialSession?: ConversationSession) {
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
	const sessions = initialSession
		? [initialSession, ...(extraActiveSession && extraActiveSession.id !== initialSession.id ? [extraActiveSession] : [])]
		: extraActiveSession ? [session, extraActiveSession] : [session];
	const store = createMemoryConversationStore({
		activeSessionId: initialSession?.id ?? extraActiveSession?.id ?? session.id,
		sessions,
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
	const listed = tasks.length ? tasks : task ? [task] : [];
	const assistantClient: AssistantAppToolClient | undefined = listed.length > 0 ? {
		snapshot: vi.fn(async () => ({ suiteId: 'pet', workspaceBinding: 'shared' as const, workspacePath: '/work', tasks: listed.map((item) => structuredClone(item)), files: [] })),
		stopTask: vi.fn(), deliverInboxPayload: vi.fn(), writeInboxStatus: vi.fn(),
		resolveAppTool: vi.fn(async () => { if (task) task.hostRequest = null; }),
		openWorkspace: vi.fn(), openResult: vi.fn(), revealResult: vi.fn(), chooseResource: vi.fn(),
	} : undefined;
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

describe('hosted work process', () => {
	const operation = (id: string, command: string, running = false) => ({
		id, tool: 'bash', path: '/work', command, code: running ? 'started' : 'ok', ok: !running, at: 10, bytes: null, backupPath: null,
	});
	const steps: HostedTurnEvent[] = [
		{ kind: 'reply', seq: 1, text: '我先看看目录。', prefix: 0 },
		{ kind: 'tool', seq: 2, toolCallId: 'call-1', name: 'bash', operationId: 'operation-1', executionId: 'execution-1', outcome: 'succeeded', error: false },
		{ kind: 'tool', seq: 3, toolCallId: 'call-2', name: 'bash', operationId: 'operation-2', executionId: 'execution-2', outcome: null, error: false },
	];
	const runningTask: AssistantTask = {
		id: 'task', suiteId: 'pet', conversationId: 'chat', messageId: 'message', attemptId: 'attempt', title: '整理',
		startedAt: 10, finishedAt: null, status: 'running',
		operations: [operation('operation-1', 'ls -lh notes.md'), operation('operation-2', 'cat notes.md', true)],
	};
	/** What the message area holds, top to bottom: a message by id, or the work process before a reply. */
	const order = (root: HTMLElement) => [...root.querySelectorAll('[data-chat-messages] > *')].flatMap((node) => {
		if (node.hasAttribute('data-chat-message')) return [node.getAttribute('data-chat-message-id')];
		const task = node.querySelector('[data-assistant-task]');
		return task ? [`work:${task.querySelector('[data-assistant-operation]')?.getAttribute('data-assistant-operation') ?? ''}`] : [];
	});

	it('shows reply text and tool steps in arrival order and keeps only the last reply in the bubble', async () => {
		const fixture = harness([{ ...turn, events: steps, liveReply: '我先看看目录。\n\n目录里有三个文件，我再读一下内容。' }], runningTask);
		const { root } = await fixture.mount();
		expect([...root.querySelectorAll<HTMLElement>('[data-assistant-step]')].map((node) => `${node.dataset.assistantStep}:${node.dataset.assistantSeq}`))
			.toEqual(['reply:1', 'tool:2', 'tool:3']);
		expect(root.querySelector('[data-assistant-step="reply"]')?.textContent).toBe('我先看看目录。');
		// DOM order is the arrival order: the request, the work, then the reply that follows it.
		expect(order(root)).toEqual(['message', 'work:operation-1', 'attempt']);
		expect(root.querySelector('[data-assistant-operation="operation-2"]')?.getAttribute('data-operation-state')).toBe('running');
		const bubble = root.querySelector('[data-chat-message-id="attempt"] .pet-chat-message__content')!;
		expect(bubble.textContent?.trim()).toBe('目录里有三个文件，我再读一下内容。');
	});

	it('never shows a stopped step as running and keeps the order after the window is rebuilt', async () => {
		const stopped: HostedTurn = { ...turn, state: 'interrupted', detail: 'result-unconfirmed', events: steps };
		const settled: AssistantTask = { ...runningTask, status: 'interrupted', finishedAt: 30 };
		const fixture = harness([stopped], settled);
		const first = await fixture.mount();
		expect(first.root.querySelector('[data-operation-state="running"]')).toBeNull();
		expect(first.root.querySelector('[data-assistant-task]')?.getAttribute('data-assistant-task-status')).toBe('interrupted');
		expect(first.root.querySelector('[data-assistant-operation="operation-2"]')?.getAttribute('data-operation-state')).toBe('stopped');
		expect(first.root.textContent).toContain('有一步没有留下结果');
		expect(first.root.textContent).not.toContain('我先看看目录。目录里有三个文件');
		// The bubble has no reply of its own left to read, so the process does not start folded.
		expect(first.root.querySelector<HTMLDetailsElement>('[data-assistant-task] details')?.open).toBe(true);
		const before = order(first.root);
		first.view.dispose();
		mounted.pop();
		const second = await fixture.mount();
		expect(order(second.root)).toEqual(before);
		expect(second.root.querySelector('[data-assistant-step="reply"]')?.textContent).toBe('我先看看目录。');
	});

	it('shows each attempt its own work when a reply is retried', async () => {
		const failed: HostedTurn = { ...turn, target: { ...turn.target, attemptId: 'first' }, state: 'failed', events: steps.slice(0, 2) };
		const retry: HostedTurn = {
			...turn, target: { ...turn.target, attemptId: 'retry' }, retryOf: 'first', submissionId: 'submit-2', taskId: 'task-2',
			state: 'running', liveReply: '内容如下。', events: [{ kind: 'tool', seq: 1, toolCallId: 'call-9', name: 'read', operationId: 'operation-9', outcome: null, error: false }],
		};
		const fixture = harness([failed, retry], undefined, undefined, true, [
			{ ...runningTask, attemptId: 'first', status: 'failed', finishedAt: 20, operations: [operation('operation-1', 'ls -lh notes.md')] },
			{ ...runningTask, id: 'task-2', attemptId: 'retry', operations: [{ ...operation('operation-9', 'cat notes.md', true), tool: 'read' }] },
		]);
		const { root } = await fixture.mount();
		expect(order(root)).toEqual(['message', 'work:operation-1', 'first', 'work:operation-9', 'retry']);
	});

	it('redraws a step as soon as the snapshot names it, answers it or brings its result', async () => {
		const step: HostedTurnEvent = { kind: 'tool', seq: 1, toolCallId: 'call-1', outcome: null, error: false };
		const fixture = harness([{ ...turn, events: [step] }], runningTask);
		const { root } = await fixture.mount();
		const state = () => root.querySelector('[data-assistant-step="tool"]')?.getAttribute('data-operation-state');
		expect(state()).toBe('running');
		// Nothing is added: the same step is reported again with what it learned.
		fixture.publish([{ ...turn, events: [{ ...step, name: 'bash', operationId: 'operation-1', outcome: 'succeeded' }] }]);
		// Well before the assistant snapshot is polled again.
		await vi.waitFor(() => expect(state()).toBe('completed'), { timeout: 400, interval: 10 });
		expect(root.querySelector('[data-assistant-operation="operation-1"]')).not.toBeNull();
	});

	it('projects Pi compaction onto the affected user turn without changing the reply body', () => {
		const projected = projectHostedChatSession(hydrateConversationSession({
			...session,
			messages: [],
		}), [{ ...turn, state: 'succeeded', reply: '继续完成了。', contextCompaction: true }]);
		expect(projected.messages[0]?.metadata?.contextBudget).toBe('summarized');
		expect(projected.messages[0]?.text).toBe('跨窗提问');
		expect(projected.messages[1]?.text).toBe('继续完成了。');
	});

	it('persists a compaction notice on its user turn and restores it after reopening', async () => {
		const compacted: HostedTurn = { ...turn, state: 'succeeded', reply: '接着聊下去了。', contextCompaction: true };
		const initialSession: ConversationSession = {
			...session,
			messages: [{
				id: turn.messageId, sessionId: session.id, role: 'user', content: turn.message,
				includeInAiHistory: true, createdAt: date,
			}],
		};
		const fixture = harness([compacted], undefined, undefined, true, [], initialSession);
		const first = await fixture.mount();
		await vi.waitFor(() => expect(first.root.querySelector('[data-chat-message-id="message"]')).not.toBeNull());
		await vi.waitFor(async () => expect((await fixture.store.getSession({ sessionId: session.id }))?.messages[0]?.metadata?.contextBudget).toBe('summarized'));
		expect(first.root.querySelectorAll('[data-chat-context-budget-notice]')).toHaveLength(1);
		expect(first.root.querySelector('[data-chat-context-budget-details]')?.textContent).toContain('更早的内容以一段摘要');
		first.view.dispose();
		mounted.pop();
		first.root.remove();

		// The hosted snapshot no longer needs to carry the flag once the ordinary
		// conversation marker is saved with the user message.
		fixture.publish([{ ...compacted, contextCompaction: null }]);
		const reopened = await fixture.mount();
		expect(reopened.root.querySelectorAll('[data-chat-context-budget-notice]')).toHaveLength(1);
		expect(reopened.root.querySelector('[data-chat-context-budget-kind="summarized"]')).not.toBeNull();
		expect((await fixture.store.getSession({ sessionId: session.id }))?.messages[0]?.metadata?.contextBudget).toBe('summarized');
	});

	it('keeps a chat without tools free of work elements', async () => {
		const fixture = harness([{ ...turn, liveReply: '今天也想陪着你。' }]);
		const { root } = await fixture.mount();
		expect(root.querySelector('[data-assistant-task], [data-assistant-step], [data-chat-assistant-activity]:not(:empty)')).toBeNull();
		expect(root.querySelector('[data-chat-message-id="attempt"] .pet-chat-message__content')?.textContent).toContain('今天也想陪着你');
	});
});
