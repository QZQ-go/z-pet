import { describe, expect, test } from 'vitest';
import { createConversationStoreFromPetChatHistoryStore } from './conversation-history-store-adapter';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession } from './conversation-store';
import { createMemoryPetChatHistoryStore, createStoragePetChatHistoryStore, PET_CHAT_HISTORY_KEY } from './pet-chat-history-store';

const source: ConversationSession = {
	id: 'legacy', title: 'Old history', titleSource: 'user-renamed', createdAt: '2026-09-19T10:00:00Z', updatedAt: '2026-09-19T10:00:00Z', currentMessageId: 'reply',
	messages: [
		{ id: 'question', sessionId: 'legacy', role: 'user', content: 'question', includeInAiHistory: true, createdAt: '2026-09-19T10:00:00Z' },
		{ id: 'reply', sessionId: 'legacy', parentId: 'question', role: 'assistant', content: 'reply', includeInAiHistory: true, createdAt: '2026-09-19T10:00:00Z' },
		{ id: 'alternate', sessionId: 'legacy', role: 'user', content: 'alternate', includeInAiHistory: true, createdAt: '2026-09-19T10:00:00Z' },
	],
};

describe('linear history recovery and persistence', () => {
	test.each(['missing-parent', 'cycle', 'missing-current', 'duplicate-id'])('rejects %s in any route without mutating source or losing backup evidence', async (kind) => {
		const broken = structuredClone(source);
		if (kind === 'missing-parent') broken.messages[2].parentId = 'not-here';
		if (kind === 'cycle') broken.messages[2].parentId = 'alternate';
		if (kind === 'missing-current') broken.currentMessageId = 'not-here';
		if (kind === 'duplicate-id') broken.messages.push({ ...broken.messages[0] });
		const backing = createMemoryPetChatHistoryStore({ schemaVersion: 1, sessions: [broken] });
		for (const store of [createMemoryConversationStore({ sessions: [broken] }), createConversationStoreFromPetChatHistoryStore(backing)]) {
			const before = await store.getSession({ sessionId: 'legacy' });
			await expect(store.linearizeSession({ sessionId: 'legacy' })).rejects.toThrow('CHAT_HISTORY_INVALID');
			expect(await store.getSession({ sessionId: 'legacy' })).toEqual(before);
			expect(await store.listSessions({ includeArchived: true })).toHaveLength(1);
		}
	});

	test('keeps an original backup across adapter reload and preserves all archives beyond old snapshot limits', async () => {
		const huge = { ...source, currentMessageId: 'question', messages: [...source.messages.slice(0, 1), ...Array.from({ length: 55 }, (_, i) => ({ ...source.messages[1], id: `reply-${i}`, content: `variant-${i}` }))] };
		const backing = createMemoryPetChatHistoryStore({ schemaVersion: 1, sessions: [huge] });
		const store = createConversationStoreFromPetChatHistoryStore(backing);
		await store.linearizeSession({ sessionId: 'legacy' });
		const snapshot = backing.getSnapshot();
		expect(snapshot.legacyBackups?.[0].messages).toHaveLength(56);
		expect(snapshot.sessions).toHaveLength(56);
		const reloaded = createConversationStoreFromPetChatHistoryStore(backing);
		expect(await reloaded.listSessions({ includeArchived: true })).toHaveLength(56);
		await reloaded.linearizeSession({ sessionId: 'legacy' });
		expect(backing.getSnapshot().legacyBackups).toEqual(snapshot.legacyBackups);
	});

	test('rejects failed snapshot persistence and leaves the original tree available for retry', async () => {
		let raw = JSON.stringify({ schemaVersion: 1, sessions: [source] });
		let failWrites = true;
		const history = createStoragePetChatHistoryStore({ getItem: () => raw, setItem: (key, value) => {
			expect(key).toBe(PET_CHAT_HISTORY_KEY);
			if (failWrites) throw new Error('quota exceeded');
			raw = value;
		} });
		const store = createConversationStoreFromPetChatHistoryStore(history);
		await expect(store.linearizeSession({ sessionId: 'legacy' })).rejects.toThrow('quota exceeded');
		expect(JSON.parse(raw).sessions[0].messages).toHaveLength(3);
		failWrites = false;
		const linear = await store.linearizeSession({ sessionId: 'legacy' });
		const persisted = raw;
		failWrites = true;
		await expect(store.replaceTail({ sessionId: 'legacy', fromMessageId: 'question', expectedHistoryRevision: 1, expectedMessageIds: linear.messages.map((message) => message.id) })).rejects.toThrow('quota exceeded');
		expect(raw).toBe(persisted);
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
