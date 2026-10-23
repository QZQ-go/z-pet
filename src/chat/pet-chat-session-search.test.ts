import { describe, expect, it, vi } from 'vitest';

import { createMemoryConversationStore } from './conversation-memory-store';
import { createPetChatSessionSearchController } from './pet-chat-session-search';

async function seedCrossSuiteStore() {
	const store = createMemoryConversationStore();
	await store.createSession({ id: 'session-liuying', suiteId: 'suite-liuying' });
	await store.createSession({ id: 'session-ganyu', suiteId: 'suite-ganyu' });
	await store.appendMessage({
		id: 'message-liuying', sessionId: 'session-liuying', role: 'user',
		content: '共同的暗号回忆', createdAt: '2026-05-25T01:01:00.000Z',
	});
	await store.appendMessage({
		id: 'message-ganyu', sessionId: 'session-ganyu', role: 'user',
		content: '共同的暗号回忆', createdAt: '2026-05-25T02:01:00.000Z',
	});
	return store;
}

describe('createPetChatSessionSearchController suite scoping', () => {
	it('scopes message search to the current suite when getSuiteId is provided', async () => {
		const store = await seedCrossSuiteStore();
		const controller = createPetChatSessionSearchController({
			conversationStore: store,
			getSuiteId: () => 'suite-ganyu',
			onResultsChanged: () => undefined,
		});

		controller.commitQuery('暗号回忆');
		await vi.waitFor(() => expect(controller.status).toBe('ready'));

		expect(controller.results.map(result => result.sessionId)).toEqual(['session-ganyu']);
	});

	it('keeps cross-suite search available when no suite identity exists', async () => {
		const store = await seedCrossSuiteStore();
		const controller = createPetChatSessionSearchController({
			conversationStore: store,
			onResultsChanged: () => undefined,
		});

		controller.commitQuery('暗号回忆');
		await vi.waitFor(() => expect(controller.status).toBe('ready'));

		expect(controller.results.map(result => result.sessionId)).toEqual(['session-ganyu', 'session-liuying']);
	});
});
