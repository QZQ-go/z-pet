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

	it('ignores a delayed result after leaving and returning to the same suite generation', async () => {
		const store = await seedCrossSuiteStore();
		const originalSearch = store.searchMessages.bind(store);
		let suiteId: string | undefined = 'suite-ganyu';
		let generation = 0;
		let firstResolve!: (results: Awaited<ReturnType<typeof store.searchMessages>>) => void;
		const first = new Promise<Awaited<ReturnType<typeof store.searchMessages>>>(resolve => { firstResolve = resolve; });
		let searches = 0;
		vi.spyOn(store, 'searchMessages').mockImplementation(input => {
			searches += 1;
			return searches === 1 ? first : originalSearch(input);
		});
		const onResultsChanged = vi.fn();
		const controller = createPetChatSessionSearchController({
			conversationStore: store,
			getSuiteId: () => suiteId,
			getSuiteGeneration: () => generation,
			onResultsChanged,
		});

		controller.commitQuery('暗号回忆');
		suiteId = 'suite-liuying';
		generation += 1;
		controller.refreshForCurrentScope();
		await vi.waitFor(() => expect(controller.status).toBe('ready'));
		expect(controller.results.map(result => result.sessionId)).toEqual(['session-liuying']);

		suiteId = 'suite-ganyu';
		generation += 1;
		controller.refreshForCurrentScope();
		await vi.waitFor(() => expect(controller.results.map(result => result.sessionId)).toEqual(['session-ganyu']));
		firstResolve(await originalSearch({ query: '暗号回忆', suiteId: 'suite-ganyu' }));
		await Promise.resolve();
		expect(controller.results.map(result => result.sessionId)).toEqual(['session-ganyu']);
		expect(onResultsChanged).toHaveBeenCalledTimes(2);
	});
});
