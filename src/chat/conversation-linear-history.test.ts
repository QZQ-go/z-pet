import { describe, expect, test } from 'vitest';
import { createConversationStoreFromPetChatHistoryStore } from './conversation-history-store-adapter';
import type { ConversationSession } from './conversation-store';
import { createMemoryPetChatHistoryStore, createStoragePetChatHistoryStore, PET_CHAT_HISTORY_KEY } from './pet-chat-history-store';

const source: ConversationSession = {
	id: 'linear', title: 'Current history', titleSource: 'user-renamed', createdAt: '2026-09-19T10:00:00Z', updatedAt: '2026-09-19T10:00:00Z', currentMessageId: 'reply',
	messages: [
		{ id: 'question', sessionId: 'linear', role: 'user', content: 'question', includeInAiHistory: true, createdAt: '2026-09-19T10:00:00Z' },
		{ id: 'reply', sessionId: 'linear', parentId: 'question', role: 'assistant', content: 'reply', includeInAiHistory: true, createdAt: '2026-09-19T10:00:00Z' },
	],
};

describe('linear history recovery and persistence', () => {
	test('rejects a failed replacement snapshot without exposing partial mutation', async () => {
		let raw = JSON.stringify({ schemaVersion: 2, sessions: [source] });
		let failWrites = false;
		const history = createStoragePetChatHistoryStore({ getItem: () => raw, removeItem: () => undefined, setItem: (key, value) => {
			expect(key).toBe(PET_CHAT_HISTORY_KEY);
			if (failWrites) throw new Error('quota exceeded');
			raw = value;
		} });
		const store = createConversationStoreFromPetChatHistoryStore(history);
		const current = await store.getSession({ sessionId: 'linear' });
		const before = raw;
		failWrites = true;
		await expect(store.replaceTail({ sessionId: 'linear', fromMessageId: 'question', expectedHistoryRevision: 0, expectedMessageIds: current!.messages.map((message) => message.id) })).rejects.toThrow('quota exceeded');
		expect(raw).toBe(before);
		failWrites = false;
		expect((await store.replaceTail({ sessionId: 'linear', fromMessageId: 'question', expectedHistoryRevision: 0, expectedMessageIds: current!.messages.map((message) => message.id) })).messages).toEqual([]);
	});

	test('serializes concurrent mutations on a shared backing store and checks a changing tail', async () => {
		const backing = createMemoryPetChatHistoryStore();
		const one = createConversationStoreFromPetChatHistoryStore(backing);
		const two = createConversationStoreFromPetChatHistoryStore(backing);
		await one.createSession({ id: 'linear' });
		await one.appendMessage({ sessionId: 'linear', id: 'u', role: 'user', content: 'hello' });
		const result = await Promise.allSettled([
			one.appendMessage({ sessionId: 'linear', id: 'a', parentId: 'u', role: 'assistant', content: 'hello again' }),
			two.replaceTail({ sessionId: 'linear', fromMessageId: 'u', expectedHistoryRevision: 0, expectedMessageIds: ['u'] }),
		]);
		expect(result.map((item) => item.status)).toEqual(['fulfilled', 'rejected']);
		expect((await two.getSession({ sessionId: 'linear' }))?.messages.map((message) => message.id)).toEqual(['u', 'a']);
	});
	test('persists exact work attempts and orders linear messages by sequence across reloads', async () => {
		const backing = createMemoryPetChatHistoryStore();
		const store = createConversationStoreFromPetChatHistoryStore(backing);
		await store.createSession({ id: 'ordered' });
		await store.appendMessage({ sessionId: 'ordered', id: 'u', role: 'user', content: 'question', createdAt: '2026-09-19T11:00:00Z' });
		await store.appendMessage({ sessionId: 'ordered', id: 'a', parentId: 'u', role: 'assistant', content: 'answer', createdAt: '2026-09-19T10:00:00Z', metadata: { workRequestId: 'request-42' } });
		const reloaded = createConversationStoreFromPetChatHistoryStore(backing);
		const result = await reloaded.getSession({ sessionId: 'ordered' });
		expect(result?.messages.map((message) => [message.id, message.sequence])).toEqual([['u', 0], ['a', 1]]);
		expect(result?.messages[1].metadata?.workRequestId).toBe('request-42');
		await reloaded.updateMessageContent({ sessionId: 'ordered', messageId: 'a', content: 'updated', metadata: { workRequestId: 'none' }, expectedHistoryRevision: 0 });
		expect(backing.getSnapshot().sessions[0].messages[1].metadata?.workRequestId).toBe('none');
	});

});
