import type { ConversationTitleGenerator } from './conversation-title-generator';
import {
	deriveFallbackSessionTitleFromFirstUserMessage,
	getPersistedSessionTitle,
	toPersistedDate,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';

export interface QueueConversationTitleTaskInput {
	sessionId: string;
	assistantMessageId: string;
	titleGenerator: ConversationTitleGenerator | undefined;
	getSessionById: (sessionId: string | undefined) => PetChatSession | undefined;
	persistGeneratedTitle: (input: PersistGeneratedTitleRequest) => void;
	persistTitleGenerationFailure: (input: PersistTitleGenerationFailureRequest) => void;
	onTitleChanged: () => void;
	now?: () => number;
}

export interface PersistGeneratedTitleRequest {
	session: PetChatSession;
	title: string;
	modelId: string;
	expectedUpdatedAt: number;
}

export interface PersistTitleGenerationFailureRequest {
	session: PetChatSession;
	errorCode: string;
	modelId?: string;
	expectedUpdatedAt: number;
}

export function applyFirstUserMessageFallbackTitle(
	session: PetChatSession,
	message: PetChatMessage,
): boolean {
	if (message.role !== 'user' || session.titleSource !== 'default') {
		return false;
	}

	const firstUserMessage = getFirstUserMessage(session);
	if (firstUserMessage?.id !== message.id) {
		return false;
	}

	session.title = deriveFallbackSessionTitleFromFirstUserMessage(message);
	session.titleSource = 'first-user-message';
	session.titleGeneratedAt = undefined;
	session.titleGenerationModelId = undefined;
	session.titleGenerationErrorCode = undefined;
	return true;
}

export function getFirstUserMessage(session: PetChatSession): PetChatMessage | undefined {
	return session.messages.find((message) => message.role === 'user');
}

export function canGenerateTitleForCompletedReply(
	session: PetChatSession,
	assistantMessage: PetChatMessage | undefined,
	hasTitleGenerator: boolean,
): boolean {
	return Boolean(
		hasTitleGenerator
		&& assistantMessage
		&& session.titleSource === 'first-user-message'
		&& getFirstUserMessage(session)
		&& session.messages.filter((message) => message.role === 'user').length === 1
		&& session.messages.filter((message) => message.role === 'pet' && message.includeInAiHistory && !message.errorKind).length === 1
	);
}

export function queueConversationTitleTask({
	sessionId,
	assistantMessageId,
	titleGenerator,
	getSessionById,
	persistGeneratedTitle,
	persistTitleGenerationFailure,
	onTitleChanged,
	now = Date.now,
}: QueueConversationTitleTaskInput): void {
	const session = getSessionById(sessionId);
	const assistantMessage = session?.messages.find((message) => message.id === assistantMessageId);
	const userMessage = session ? getFirstUserMessage(session) : undefined;

	if (!titleGenerator || !session || !assistantMessage || !userMessage) {
		return;
	}

	const expectedUpdatedAt = session.updatedAt;
	const expectedHistoryRevision = session.historyRevision;
	const fallbackTitle = getPersistedSessionTitle(session);

	void titleGenerator({
		sessionId: session.id,
		fallbackTitle,
		userMessage: {
			role: 'user',
			text: userMessage.text,
			attachments: userMessage.attachments,
		},
		assistantMessage: {
			role: 'assistant',
			text: assistantMessage.text,
			attachments: assistantMessage.attachments,
		},
	}).then((result) => {
		const currentSession = getSessionById(sessionId);
		if (!currentSession || currentSession.titleSource !== 'first-user-message'
			|| currentSession.updatedAt !== expectedUpdatedAt
			|| currentSession.historyRevision !== expectedHistoryRevision
			|| !currentSession.messages.some((message) => message.id === assistantMessageId)) {
			return;
		}

		if (result.status !== 'generated') {
			if (result.status === 'failed') {
				currentSession.titleGenerationErrorCode = result.errorCode;
				currentSession.titleGenerationModelId = result.modelId;
				persistTitleGenerationFailure({
					session: currentSession,
					errorCode: result.errorCode,
					modelId: result.modelId,
					expectedUpdatedAt,
				});
			}
			return;
		}

		currentSession.title = result.title;
		currentSession.titleSource = 'ai-generated';
		currentSession.titleGeneratedAt = toPersistedDate(now());
		currentSession.titleGenerationModelId = result.modelId;
		currentSession.titleGenerationErrorCode = undefined;
		currentSession.updatedAt = now();
		persistGeneratedTitle({
			session: currentSession,
			title: result.title,
			modelId: result.modelId,
			expectedUpdatedAt,
		});
		onTitleChanged();
	}).catch(() => {
		// Title generation is a background enhancement and must not disturb chat.
	});
}
