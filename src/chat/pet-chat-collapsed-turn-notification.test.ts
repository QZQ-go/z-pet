// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationStore } from './conversation-store';
import { createPetChatExecutionOwner, mountPetChatApp, type PetChatResponder } from './pet-chat-app';
import type { PetChatTurnSettledPayload } from './pet-quick-turn-events';

function createDeferred<T = void>() {
	let resolve!: (value: T | PromiseLike<T>) => void;
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

type TurnStep = { delta: string } | { gate: Promise<void> } | { fail: true };

/** A reply whose text, pauses and failure are scripted per turn. */
function turn(steps: TurnStep[]): PetChatResponder {
	return (input) => ({
		async *[Symbol.asyncIterator]() {
			const conversationId = input.conversationId ?? 'missing';
			const messageId = input.messageId ?? 'missing';
			yield { type: 'chat-started', conversationId, messageId, suiteId: 'pet-1', providerId: 'openai', modelId: 'gpt-4o' };
			for (const step of steps) {
				if ('gate' in step) {
					await step.gate;
					continue;
				}
				if ('fail' in step) {
					yield { type: 'chat-failed', conversationId, messageId, error: 'provider-unavailable', recoverable: true };
					return;
				}
				yield { type: 'chat-text-delta', conversationId, messageId, delta: step.delta };
			}
			yield { type: 'chat-completed', conversationId, messageId };
		},
	});
}

function settledReply(text: string): PetChatResponder {
	return turn([{ delta: text }]);
}

/** Wraps message content writes so a test can delay or fail the ones that carry a given status. */
function withContentWrites(
	store: ConversationStore,
	write: (input: { metadata?: { status?: string } }) => Promise<void>,
): ConversationStore {
	return {
		...store,
		async updateMessageContent(input: Parameters<ConversationStore['updateMessageContent']>[0]) {
			await write(input as { metadata?: { status?: string } });
			return store.updateMessageContent(input);
		},
	};
}

async function createSession(store: ConversationStore, id: string) {
	return store.createSession({
		id,
		suiteId: 'pet-1',
		title: id,
		titleSource: 'user-renamed',
		createdAt: '2026-12-03T01:00:00.000Z',
	});
}

async function mountChat(options: {
	store: ConversationStore;
	respond: PetChatResponder;
	onTurnSettled: (payload: PetChatTurnSettledPayload) => Promise<void>;
	/** The hydrated session the view must be showing before the test continues. */
	activeSessionId: string;
}) {
	const executionOwner = createPetChatExecutionOwner({
		conversationStore: options.store,
		companionIdentity: { suiteId: 'pet-1', name: '小Z' },
		onTurnSettled: options.onTurnSettled,
	});
	const root = document.createElement('div');
	document.body.append(root);
	const view = mountPetChatApp(root, {
		executionOwner,
		conversationStore: options.store,
		companionIdentity: { suiteId: 'pet-1', name: '小Z' },
		layoutVariant: 'classic',
		respond: options.respond,
	});
	await expectActiveTimeline(root, options.activeSessionId);
	return { executionOwner, root, view };
}

function submit(root: HTMLElement, text: string): void {
	const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
	input.value = text;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
}

function unreadRowSelector(sessionId: string): string {
	return `[data-chat-session-item][data-chat-session-status="unread"] [data-chat-session-id="${sessionId}"]`;
}

function selectSession(root: HTMLElement, sessionId: string): void {
	root.querySelector<HTMLButtonElement>(`[data-chat-session-row][data-chat-session-id="${sessionId}"]`)!.click();
}

async function expectActiveTimeline(root: HTMLElement, sessionId: string): Promise<void> {
	await vi.waitFor(() => {
		expect(root.querySelector('[data-chat-messages]')?.getAttribute('data-conversation-id')).toBe(sessionId);
	});
}

async function expectPersistedReply(store: ConversationStore, sessionId: string, content: string): Promise<void> {
	await vi.waitFor(async () => {
		const persisted = await store.getSession({ sessionId });
		expect(persisted?.messages[persisted.messages.length - 1]?.content).toBe(content);
	});
}

/** Lets queued persistence promises settle before a negative assertion. */
const flushMicrotasks = () => new Promise<void>((resolve) => {
	setTimeout(resolve, 0);
});

describe('collapsed full chat turn notification (ZP-2026-0194)', () => {
	afterEach(() => {
		document.body.replaceChildren();
	});

	it('offers the persisted final reply once after the window collapses and reads the pre-close session on reopen', async () => {
		const store = createMemoryConversationStore();
		const session = await createSession(store, 'collapsed-session');
		await store.setActiveSession({ sessionId: session.id });
		const answerGate = createDeferred<void>();
		const onTurnSettled = vi.fn(async (payload: PetChatTurnSettledPayload) => {
			// The desktop only learns about a reply that is already readable in chat history.
			const persisted = await store.getSession({ sessionId: payload.sessionId });
			expect(persisted?.messages[persisted.messages.length - 1]).toMatchObject({
				content: '两个文件内容相同，只有文件名不同。',
				metadata: { status: 'completed' },
			});
		});
		const { executionOwner, root, view } = await mountChat({
			activeSessionId: session.id,
			store,
			respond: turn([{ delta: '两个文件内容相同，' }, { gate: answerGate.promise }, { delta: '只有文件名不同。' }]),
			onTurnSettled,
		});

		submit(root, '这两个文件有什么区别？');
		await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('两个文件内容相同，'));
		expect(onTurnSettled).not.toHaveBeenCalled();

		// Collapse the chat window while the reply is still streaming.
		view.setWindowHidden(true);
		answerGate.resolve();

		await vi.waitFor(() => expect(onTurnSettled).toHaveBeenCalledOnce());
		const messages = executionOwner.getSessionById(session.id)!.messages;
		expect(onTurnSettled).toHaveBeenCalledWith({
			sessionId: session.id,
			userMessageId: messages.find((message) => message.role === 'user')!.id,
			assistantMessageId: messages[messages.length - 1]!.id,
			outcome: 'completed',
			suiteId: 'pet-1',
			summaryText: '两个文件内容相同，只有文件名不同。',
			settledAt: expect.any(Number),
		});
		// The session selected before closing is what the collapsed window leaves unread.
		expect(executionOwner.unreadCompletedSessions.has(session.id)).toBe(true);
		expect(root.querySelector(unreadRowSelector(session.id))).not.toBeNull();

		// Reopening restores the same selection, which counts as reading it.
		view.setWindowHidden(false);
		expect(executionOwner.unreadCompletedSessions.has(session.id)).toBe(false);
		expect(root.querySelector('[data-chat-session-item][data-chat-session-status="unread"]')).toBeNull();
		expect(onTurnSettled).toHaveBeenCalledOnce();
		view.dispose();
	});

	it('keeps the reply read and silent while the visible window shows its session, with or without focus', async () => {
		const store = createMemoryConversationStore();
		const session = await createSession(store, 'watched-session');
		await store.setActiveSession({ sessionId: session.id });
		const onTurnSettled = vi.fn(async () => undefined);
		const { executionOwner, root, view } = await mountChat({
			store,
			respond: settledReply('看得到就不用提醒。'),
			onTurnSettled,
			activeSessionId: session.id,
		});

		// Losing keyboard focus alone does not collapse the window.
		window.dispatchEvent(new Event('blur'));
		submit(root, '我在看着');
		await expectPersistedReply(store, session.id, '看得到就不用提醒。');
		await flushMicrotasks();

		expect(onTurnSettled).not.toHaveBeenCalled();
		expect(executionOwner.unreadCompletedSessions.size).toBe(0);
		view.dispose();
	});

	it('marks the initiating session unread without a desktop notification when the visible window shows another session', async () => {
		const store = createMemoryConversationStore();
		const sessionA = await createSession(store, 'visible-session-a');
		const sessionB = await createSession(store, 'visible-session-b');
		await store.setActiveSession({ sessionId: sessionA.id });
		const answerGate = createDeferred<void>();
		const onTurnSettled = vi.fn(async () => undefined);
		const { executionOwner, root, view } = await mountChat({
			store,
			respond: turn([{ gate: answerGate.promise }, { delta: 'A 的答复。' }]),
			onTurnSettled,
			activeSessionId: sessionA.id,
		});

		submit(root, '在 A 提问');
		await vi.waitFor(() => expect(executionOwner.isSessionThinking(sessionA.id)).toBe(true));
		selectSession(root, sessionB.id);
		await expectActiveTimeline(root, sessionB.id);

		answerGate.resolve();
		await expectPersistedReply(store, sessionA.id, 'A 的答复。');
		await flushMicrotasks();

		expect(onTurnSettled).not.toHaveBeenCalled();
		expect(executionOwner.unreadCompletedSessions.has(sessionA.id)).toBe(true);
		expect(root.querySelector(unreadRowSelector(sessionA.id))).not.toBeNull();

		// Entering the session reads it.
		selectSession(root, sessionA.id);
		await expectActiveTimeline(root, sessionA.id);
		expect(executionOwner.unreadCompletedSessions.has(sessionA.id)).toBe(false);
		view.dispose();
	});

	it('waits for the final write and stays silent when the chat window is reopened first', async () => {
		const store = createMemoryConversationStore();
		const session = await createSession(store, 'reopen-during-write');
		await store.setActiveSession({ sessionId: session.id });
		const writeGate = createDeferred<void>();
		const heldWrites: string[] = [];
		const slowStore = withContentWrites(store, async (input) => {
			if (input.metadata?.status === 'completed') {
				heldWrites.push('completed');
				await writeGate.promise;
			}
		});
		const onTurnSettled = vi.fn(async () => undefined);
		const { executionOwner, root, view } = await mountChat({
			store: slowStore,
			respond: settledReply('写入还在路上。'),
			onTurnSettled,
			activeSessionId: session.id,
		});

		// Collapse first, then let the reply finish while the window is hidden.
		view.setWindowHidden(true);
		submit(root, '提问后马上收起');
		await vi.waitFor(() => expect(heldWrites).toEqual(['completed']));
		expect(executionOwner.hasActiveExecutions()).toBe(false);
		// The reply finished, but its final text is still being written.
		expect(onTurnSettled).not.toHaveBeenCalled();

		// The user reopens the chat while that write is in flight.
		view.setWindowHidden(false);
		writeGate.resolve();
		await expectPersistedReply(store, session.id, '写入还在路上。');
		await flushMicrotasks();

		expect(onTurnSettled).not.toHaveBeenCalled();
		expect(executionOwner.unreadCompletedSessions.size).toBe(0);
		view.dispose();
	});

	it('never offers a reply whose final text could not be saved', async () => {
		const store = createMemoryConversationStore();
		const session = await createSession(store, 'failed-write');
		await store.setActiveSession({ sessionId: session.id });
		const failingStore = withContentWrites(store, async (input) => {
			if (input.metadata?.status === 'completed') throw new Error('disk-full');
		});
		const onTurnSettled = vi.fn(async () => undefined);
		const { executionOwner, root, view } = await mountChat({
			store: failingStore,
			respond: settledReply('存不下来的答复。'),
			onTurnSettled,
			activeSessionId: session.id,
		});

		view.setWindowHidden(true);
		submit(root, '模拟保存失败');
		// The existing save-error handling owns the failure.
		await vi.waitFor(() => expect(executionOwner.failedPersistenceSessions.has(session.id)).toBe(true));
		await flushMicrotasks();

		expect(onTurnSettled).not.toHaveBeenCalled();
		view.dispose();
	});

	it('drops a late reply that outlives a suite switch', async () => {
		const store = createMemoryConversationStore();
		const session = await createSession(store, 'old-suite-session');
		await store.setActiveSession({ sessionId: session.id });
		const writeGate = createDeferred<void>();
		const heldWrites: string[] = [];
		const slowStore = withContentWrites(store, async (input) => {
			if (input.metadata?.status === 'completed') {
				heldWrites.push('completed');
				await writeGate.promise;
			}
		});
		const onTurnSettled = vi.fn(async () => undefined);
		const { root, view } = await mountChat({
			store: slowStore,
			respond: settledReply('旧桌宠的迟到答复。'),
			onTurnSettled,
			activeSessionId: session.id,
		});

		// The reply finishes with its final text still being written.
		view.setWindowHidden(true);
		submit(root, '切换前提问');
		await vi.waitFor(() => expect(heldWrites).toEqual(['completed']));
		expect(onTurnSettled).not.toHaveBeenCalled();

		view.setCompanionIdentity({ suiteId: 'pet-2', name: '小Q' });
		writeGate.resolve();
		await expectPersistedReply(store, session.id, '旧桌宠的迟到答复。');
		await flushMicrotasks();

		expect(onTurnSettled).not.toHaveBeenCalled();
		view.dispose();
	});

	it('offers each session’s reply in completion order while several run with the window collapsed', async () => {
		const store = createMemoryConversationStore();
		const sessionA = await createSession(store, 'parallel-session-a');
		const sessionB = await createSession(store, 'parallel-session-b');
		await store.setActiveSession({ sessionId: sessionA.id });
		const gateA = createDeferred<void>();
		const gateB = createDeferred<void>();
		const scripts = new Map<string, TurnStep[]>([
			[sessionA.id, [{ delta: 'A 的答' }, { gate: gateA.promise }, { delta: '复。' }]],
			[sessionB.id, [{ gate: gateB.promise }, { delta: 'B 的答复。' }]],
		]);
		const onTurnSettled = vi.fn(async () => undefined);
		const { executionOwner, root, view } = await mountChat({
			store,
			respond: (input) => turn(scripts.get(input.conversationId ?? '') ?? [])(input),
			onTurnSettled,
			activeSessionId: sessionA.id,
		});

		submit(root, '在 A 提问');
		await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('A 的答'));
		selectSession(root, sessionB.id);
		await expectActiveTimeline(root, sessionB.id);
		submit(root, '在 B 提问');
		await vi.waitFor(() => expect(executionOwner.isSessionThinking(sessionB.id)).toBe(true));
		view.setWindowHidden(true);

		// A finishes while B is still working.
		gateA.resolve();
		await vi.waitFor(() => expect(onTurnSettled).toHaveBeenCalledOnce());
		expect(executionOwner.isSessionThinking(sessionB.id)).toBe(true);
		expect(onTurnSettled).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: sessionA.id, summaryText: 'A 的答复。' }));

		gateB.resolve();
		await vi.waitFor(() => expect(onTurnSettled).toHaveBeenCalledTimes(2));
		expect(onTurnSettled).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: sessionB.id, summaryText: 'B 的答复。' }));

		// Reopening reads the restored selection only; A stays findable as unread.
		view.setWindowHidden(false);
		expect(executionOwner.unreadCompletedSessions.has(sessionB.id)).toBe(false);
		expect(executionOwner.unreadCompletedSessions.has(sessionA.id)).toBe(true);
		expect(onTurnSettled).toHaveBeenCalledTimes(2);
		view.dispose();
	});

	it('leaves failed and stopped turns to the session row status', async () => {
		const store = createMemoryConversationStore();
		const failedSession = await createSession(store, 'failed-session');
		const stoppedSession = await createSession(store, 'stopped-session');
		await store.setActiveSession({ sessionId: failedSession.id });
		const scripts = new Map<string, TurnStep[]>([
			[failedSession.id, [{ delta: '答到一半' }, { fail: true }]],
			[stoppedSession.id, [{ delta: '还没答完' }, { gate: new Promise<void>(() => {}) }, { delta: '。' }]],
		]);
		const onTurnSettled = vi.fn(async () => undefined);
		const { executionOwner, root, view } = await mountChat({
			store,
			respond: (input) => turn(scripts.get(input.conversationId ?? '') ?? [])(input),
			onTurnSettled,
			activeSessionId: failedSession.id,
		});

		view.setWindowHidden(true);
		submit(root, '这轮会失败');
		await vi.waitFor(() => expect(executionOwner.sessionTerminalStatuses.get(failedSession.id)).toBe('failed'));

		selectSession(root, stoppedSession.id);
		await expectActiveTimeline(root, stoppedSession.id);
		submit(root, '这轮会被停下');
		await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('还没答完'));
		view.cancelReply();
		await vi.waitFor(() => expect(executionOwner.isSessionThinking(stoppedSession.id)).toBe(false));
		await flushMicrotasks();

		expect(onTurnSettled).not.toHaveBeenCalled();
		expect(executionOwner.unreadCompletedSessions.size).toBe(0);
		expect(executionOwner.sessionTerminalStatuses.get(failedSession.id)).toBe('failed');
		expect(executionOwner.sessionTerminalStatuses.has(stoppedSession.id)).toBe(false);
		view.dispose();
	});
});
