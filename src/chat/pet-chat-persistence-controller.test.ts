import { describe, expect, it, vi } from 'vitest';

import { createMemoryConversationStore } from './conversation-memory-store';
import { createPetChatPersistenceController } from './pet-chat-persistence-controller';
import { hydrateConversationSession, hydrateConversationSessionSummary, type PetChatSession } from './pet-chat-session-state';

describe('session model persistence', () => {
	it('queues each captured selection after creating a new session and restores it from history', async () => {
		const store = createMemoryConversationStore();
		const setModel = vi.spyOn(store, 'setSessionModel');
		const session: PetChatSession = {
			id: 'session-1', messages: [], createdAt: Date.parse('2026-09-16T01:00:00Z'),
			updatedAt: Date.parse('2026-09-16T01:00:00Z'),
			modelSelection: { configurationId: 'connection-a', modelId: 'model-a' },
		};
		const controller = createPetChatPersistenceController({ conversationStore: store, getSessionById: () => session });
		controller.persistSessionModel(session);
		session.modelSelection = { configurationId: 'deleted-connection-b', modelId: 'removed-model-b' };
		session.updatedAt = Date.parse('2026-09-16T02:00:00Z');
		controller.persistSessionModel(session);
		await new Promise<void>((resolve) => controller.queue(async () => resolve()));

		expect(setModel.mock.calls.map(([input]) => input.modelSelection)).toEqual([
			{ configurationId: 'connection-a', modelId: 'model-a' },
			{ configurationId: 'deleted-connection-b', modelId: 'removed-model-b' },
		]);
		const saved = (await store.getSession({ sessionId: session.id }))!;
		const summary = (await store.listSessions())[0];
		expect(saved.modelSelection).toEqual(session.modelSelection);
		expect(hydrateConversationSession(saved).modelSelection).toEqual(session.modelSelection);
		expect(hydrateConversationSessionSummary(summary).modelSelection).toEqual(session.modelSelection);
		expect(saved.updatedAt).toBe('2026-09-16T02:00:00.000Z');
		expect(controller.hasLocalConversationChanges).toBe(true);
	});

	it('saves a turn budget marker before a fast assistant append without rolling back session time', async () => {
		const store = createMemoryConversationStore();
		const session: PetChatSession = {
			id: 'session-fast', title: '快速回复', titleSource: 'user-renamed', messages: [], createdAt: 1, updatedAt: 1,
		};
		const user = { id: 'user-fast', role: 'user' as const, text: '继续', includeInAiHistory: true, createdAt: 2,
			metadata: { contextBudget: 'trimmed' as const } };
		const controller = createPetChatPersistenceController({ conversationStore: store, getSessionById: () => session });
		session.messages.push(user); session.updatedAt = 2;
		await controller.appendUserMessage(session, user);
		controller.persistMessageContent(session, user, { immediate: true });
		const assistant = { id: 'assistant-fast', parentId: user.id, role: 'pet' as const, text: '回复', includeInAiHistory: true, createdAt: 3 };
		session.messages.push(assistant); session.updatedAt = 3;
		controller.persistMessageAppended(session, assistant);
		await controller.flush();
		const saved = (await store.getSession({ sessionId: session.id }))!;
		expect(saved.messages[0].metadata?.contextBudget).toBe('trimmed');
		expect(saved.currentMessageId).toBe(assistant.id);
		expect(saved.updatedAt).toBe(new Date(3).toISOString());
	});

	it('coalesces bursty streamed content into one latest-message write', async () => {
		vi.useFakeTimers();
		try {
			const store = createMemoryConversationStore();
			const session: PetChatSession = {
				id: 'session-stream', title: '流式会话', titleSource: 'default', messages: [],
				createdAt: 1, updatedAt: 1,
			};
			const message = {
				id: 'message-stream', role: 'pet' as const, text: '', includeInAiHistory: true, createdAt: 2,
			};
			session.messages.push(message);
			const controller = createPetChatPersistenceController({
				conversationStore: store,
				getSessionById: () => session,
				messageContentWriteDelayMs: 300,
			});
			controller.persistSessionCreated(session);
			controller.persistMessageAppended(session, message);
			await controller.flush();
			const updateMessageContent = vi.spyOn(store, 'updateMessageContent');

			for (let index = 1; index <= 1_000; index += 1) {
				message.text = `chunk-${index}`;
				session.updatedAt = index + 2;
				controller.persistMessageContent(session, message);
			}

			expect(updateMessageContent).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(300);
			await controller.flush();
			expect(updateMessageContent).toHaveBeenCalledTimes(1);
			expect(updateMessageContent).toHaveBeenLastCalledWith(expect.objectContaining({
				messageId: 'message-stream',
				content: 'chunk-1000',
			}));
		} finally {
			vi.useRealTimers();
		}
	});

	it('retains a missing-message update as a failed write instead of silently dropping it', async () => {
		const store = createMemoryConversationStore();
		const session: PetChatSession = { id: 'session-missing-update', title: '缺失消息', titleSource: 'default', messages: [], createdAt: 1, updatedAt: 1 };
		const message = { id: 'message-missing-update', role: 'pet' as const, text: '迟到内容', includeInAiHistory: true, createdAt: 2 };
		const controller = createPetChatPersistenceController({ conversationStore: store, getSessionById: () => session });
		session.messages.push(message);
		controller.persistMessageContent(session, message, { immediate: true });
		await expect(controller.flush()).rejects.toThrow('CHAT_HISTORY_MESSAGE_NOT_FOUND');
		expect(controller.hasPendingWrites).toBe(true);
	});

	it('keeps a rejected user submission out of write replay and lets the composer submit it once', async () => {
		const store = createMemoryConversationStore();
		const appendMessage = vi.spyOn(store, 'appendMessage');
		appendMessage.mockRejectedValueOnce(new Error('temporary write failure'));
		const session: PetChatSession = {
			id: 'session-retry', title: '重试会话', titleSource: 'default', messages: [], createdAt: 1, updatedAt: 1,
		};
		const user = { id: 'user-retry', role: 'user' as const, text: '保留这条消息', includeInAiHistory: true, createdAt: 2 };
		const controller = createPetChatPersistenceController({ conversationStore: store, getSessionById: () => session });

		await expect(controller.appendUserMessage(session, user)).rejects.toThrow('temporary write failure');
		expect((await store.getSession({ sessionId: session.id }))?.messages).toEqual([]);
		expect(controller.hasPendingWrites).toBe(false);

		await controller.retryFailedWrites();
		expect((await store.getSession({ sessionId: session.id }))?.messages).toEqual([]);
		await controller.appendUserMessage(session, user);
		const saved = await store.getSession({ sessionId: session.id });
		expect(saved?.messages).toHaveLength(1);
		expect(saved?.messages[0]).toMatchObject({ id: user.id, content: user.text });
		expect(appendMessage).toHaveBeenCalledTimes(2);
		expect(controller.hasPendingWrites).toBe(false);
	});

	it('keeps another session writable while one session has a retained failure', async () => {
		const store = createMemoryConversationStore();
		const appendMessage = vi.spyOn(store, 'appendMessage');
		appendMessage.mockRejectedValueOnce(new Error('session A unavailable'));
		const sessionA: PetChatSession = { id: 'session-a', title: 'A', titleSource: 'default', messages: [], createdAt: 1, updatedAt: 1 };
		const sessionB: PetChatSession = { id: 'session-b', title: 'B', titleSource: 'default', messages: [], createdAt: 1, updatedAt: 1 };
		const controller = createPetChatPersistenceController({ conversationStore: store, getSessionById: (id) => id === sessionA.id ? sessionA : sessionB });
		await expect(controller.appendUserMessage(sessionA, { id: 'user-a', role: 'user', text: 'A', includeInAiHistory: true, createdAt: 2 })).rejects.toThrow();
		await controller.appendUserMessage(sessionB, { id: 'user-b', role: 'user', text: 'B', includeInAiHistory: true, createdAt: 2 });
		expect((await store.getSession({ sessionId: sessionB.id }))?.messages.map((message) => message.id)).toEqual(['user-b']);
	});

	it('retains same-session content and terminal metadata behind a failed assistant append', async () => {
		const store = createMemoryConversationStore();
		const originalAppendMessage = store.appendMessage.bind(store);
		const appendMessage = vi.spyOn(store, 'appendMessage');
		let assistantFailures = 0;
		appendMessage.mockImplementation(async (input) => {
			if (input.role === 'assistant' && assistantFailures++ === 0) throw new Error('assistant append unavailable');
			return await originalAppendMessage(input);
		});
		const session: PetChatSession = { id: 'session-assistant-retry', title: '重试 assistant', titleSource: 'default', messages: [], createdAt: 1, updatedAt: 1 };
		const user = { id: 'user-assistant-retry', role: 'user' as const, text: '继续', includeInAiHistory: true, createdAt: 2 };
		const assistant = {
			id: 'assistant-assistant-retry', parentId: user.id, role: 'pet' as const, text: '最终回复', includeInAiHistory: true, createdAt: 3,
			metadata: { status: 'completed' as const },
		};
		const controller = createPetChatPersistenceController({ conversationStore: store, getSessionById: () => session });
		await controller.appendUserMessage(session, user);
		session.messages.push(user, { ...assistant, text: '' });
		controller.persistMessageAppended(session, { ...assistant, text: '' });
		assistant.text = '最终回复';
		session.updatedAt = 4;
		controller.persistMessageContent(session, assistant, { immediate: true });
		await expect(controller.flush()).rejects.toThrow('assistant append unavailable');
		expect((await store.getSession({ sessionId: session.id }))?.messages).toHaveLength(1);

		await controller.retryFailedWrites();
		const saved = await store.getSession({ sessionId: session.id });
		expect(saved?.messages).toHaveLength(2);
		expect(saved?.messages[1]).toMatchObject({ content: '最终回复', metadata: { status: 'completed' } });
	});

	it('persists terminal assistant status and interruption reason through reopen', async () => {
		const store = createMemoryConversationStore();
		const session: PetChatSession = {
			id: 'session-terminal', title: '终态会话', titleSource: 'default', messages: [], createdAt: 1, updatedAt: 1,
		};
		const user = { id: 'user-terminal', role: 'user' as const, text: '继续', includeInAiHistory: true, createdAt: 2 };
		const assistant = {
			id: 'assistant-terminal', parentId: user.id, role: 'pet' as const, text: '保留的部分回复', includeInAiHistory: true, createdAt: 3,
			metadata: { status: 'cancelled' as const, interruptionReason: 'session-switch' as const },
		};
		const controller = createPetChatPersistenceController({ conversationStore: store, getSessionById: () => session });
		await controller.appendUserMessage(session, user);
		session.messages.push(user, assistant);
		controller.persistMessageAppended(session, assistant);
		await controller.flush();

		const reopened = await store.getSession({ sessionId: session.id });
		expect(reopened?.messages[1].metadata).toMatchObject({ status: 'cancelled', interruptionReason: 'session-switch' });
	});

	it('drops pending debounced content writes when deleting a streaming session', async () => {
		const store = createMemoryConversationStore();
		const onWriteFailure = vi.fn();
		const session: PetChatSession = {
			id: 'session-streaming-delete', title: '删除流式会话', titleSource: 'default', messages: [], createdAt: 1, updatedAt: 1,
		};
		const user = { id: 'user-del', role: 'user' as const, text: 'hi', includeInAiHistory: true, createdAt: 2 };
		const assistant = {
			id: 'assistant-del', parentId: user.id, role: 'pet' as const, text: '流式', includeInAiHistory: false, createdAt: 3,
			metadata: { status: 'streaming' as const },
		};
		const controller = createPetChatPersistenceController({
			conversationStore: store,
			getSessionById: (id) => (id === session.id ? session : undefined),
			onWriteFailure,
			messageContentWriteDelayMs: 500,
		});
		await controller.appendUserMessage(session, user);
		session.messages.push(user, assistant);
		controller.persistMessageAppended(session, assistant);
		assistant.text = '流式内容更新';
		controller.persistMessageContent(session, assistant);
		controller.persistSessionDeleted(session.id, undefined);
		await controller.flush();

		expect(onWriteFailure).not.toHaveBeenCalled();
		expect(await store.getSession({ sessionId: session.id })).toBeUndefined();
	});
});
