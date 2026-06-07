import type { AiChatFailedEvent } from '../ai/ai-chat-events';
import type { ConversationMessageMetadata } from './conversation-store';
import {
	getCurrentMessageId,
	markSessionMessageAppended,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';
import { getPetChatErrorMessage } from './pet-chat-runtime-status';

export interface AppendAssistantMessageInput {
	session: PetChatSession;
	id: string;
	text: string;
	includeInAiHistory?: boolean;
	now?: number;
}

export interface AppendAssistantErrorMessageInput {
	session: PetChatSession;
	id: string;
	event: AiChatFailedEvent;
	now?: number;
}

export function appendAssistantMessage({
	session,
	id,
	text,
	includeInAiHistory = true,
	now = Date.now(),
}: AppendAssistantMessageInput): PetChatMessage {
	const message: PetChatMessage = {
		id,
		role: 'pet',
		text,
		includeInAiHistory,
		createdAt: now,
		parentId: getCurrentMessageId(session),
	};

	session.messages.push(message);
	markSessionMessageAppended(session);
	return message;
}

export function createAiFailureMessageMetadata(event: AiChatFailedEvent): ConversationMessageMetadata {
	const metadata: ConversationMessageMetadata = {
		errorCode: event.error,
	};
	const diagnosticSummary = event.diagnosticSummary;

	if (event.providerId) {
		metadata.providerId = event.providerId;
	}
	if (event.modelId) {
		metadata.modelId = event.modelId;
	}
	if (event.apiFormat) {
		metadata.apiFormat = event.apiFormat;
	}
	if (diagnosticSummary) {
		metadata.providerId = diagnosticSummary.providerId;
		metadata.modelId = diagnosticSummary.modelId;
		metadata.errorCode = diagnosticSummary.errorKind;
		metadata.failureStage = diagnosticSummary.failureStage;

		if (diagnosticSummary.apiFormat) {
			metadata.apiFormat = diagnosticSummary.apiFormat;
		}
		if (diagnosticSummary.endpointKind) {
			metadata.endpointKind = diagnosticSummary.endpointKind;
		}
		if (diagnosticSummary.baseURLOrigin) {
			metadata.baseURLOrigin = diagnosticSummary.baseURLOrigin;
		}
		if (diagnosticSummary.credentialSource) {
			metadata.credentialSource = diagnosticSummary.credentialSource;
		}
		if (diagnosticSummary.statusCode !== undefined) {
			metadata.statusCode = diagnosticSummary.statusCode;
		}
	}

	return metadata;
}

export function appendAssistantErrorMessage({
	session,
	id,
	event,
	now,
}: AppendAssistantErrorMessageInput): PetChatMessage {
	const errorKind = event.error;
	const message = appendAssistantMessage({
		session,
		id,
		text: getPetChatErrorMessage(errorKind),
		includeInAiHistory: false,
		now,
	});
	message.errorKind = errorKind;
	message.metadata = createAiFailureMessageMetadata(event);
	return message;
}
