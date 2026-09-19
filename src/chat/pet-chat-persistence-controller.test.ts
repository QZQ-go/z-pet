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
});
