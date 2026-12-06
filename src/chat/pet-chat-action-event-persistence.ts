import type {
	AiPetActionSuggestedEvent,
	AiPetEmotionSuggestedEvent,
} from '../ai/ai-chat-events';
import type {
	AppendActionEventInput,
	ConversationSessionStore,
} from './conversation-store';
import type { PetChatPersistenceController } from './pet-chat-persistence-controller';
import {
	toPersistedDate,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';

export interface PetChatActionEventPersistenceDependencies {
	conversationStore?: ConversationSessionStore;
	persistence: PetChatPersistenceController;
	getSessionById: (sessionId: string | undefined) => PetChatSession | undefined;
}

export interface PersistSuggestedActionEventInput {
	session: PetChatSession;
	assistantMessage: PetChatMessage | undefined;
	now?: number;
}

export function persistActionEvent(
	{
		conversationStore,
		persistence,
		getSessionById,
	}: PetChatActionEventPersistenceDependencies,
	input: AppendActionEventInput,
): void {
	const store = conversationStore;
	if (!store) {
		return;
	}

	persistence.queue(async () => {
		const session = getSessionById(input.sessionId);
		if (session) {
			await persistence.ensureSessionPersisted(session);
		}

		await store.appendActionEvent(input);
	}, input.sessionId);
}

export function persistEmotionSuggestionActionEvent(
	dependencies: PetChatActionEventPersistenceDependencies,
	{
		session,
		event,
		assistantMessage,
		now = Date.now(),
	}: PersistSuggestedActionEventInput & {
		event: AiPetEmotionSuggestedEvent;
	},
): void {
	persistActionEvent(dependencies, {
		sessionId: session.id,
		messageId: assistantMessage?.id,
		eventKind: 'pet-emotion-suggested',
		emotion: event.emotion,
		status: 'suggested',
		createdAt: toPersistedDate(now),
	});
}

export function persistPetActionSuggestionActionEvent(
	dependencies: PetChatActionEventPersistenceDependencies,
	{
		session,
		event,
		assistantMessage,
		now = Date.now(),
	}: PersistSuggestedActionEventInput & {
		event: AiPetActionSuggestedEvent;
	},
): void {
	persistActionEvent(dependencies, {
		sessionId: session.id,
		messageId: assistantMessage?.id,
		eventKind: 'pet-action-suggested',
		actionToken: event.intent.actionToken,
		emotion: event.intent.emotion ?? event.intent.fallbackEmotion,
		status: 'suggested',
		createdAt: toPersistedDate(now),
	});
}
