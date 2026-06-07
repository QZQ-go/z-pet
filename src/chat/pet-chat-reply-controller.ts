import type {
	AiChatEvent,
	AiChatFailedEvent,
	AiPetActionSuggestedEvent,
	AiPetEmotionSuggestedEvent,
} from '../ai/ai-chat-events';
import {
	appendAssistantErrorMessage,
	appendAssistantMessage,
} from './pet-chat-reply-message';
import {
	getErrorRuntimeStatus,
	getEmotionRuntimeStatus,
	getModelStartedRuntimeStatus,
	getPetActionRuntimeStatus,
	getStreamingRuntimeStatus,
	shouldResetRuntimeStatusAfterReply,
	type PetChatRuntimeStatus,
} from './pet-chat-runtime-status';
import type { PetChatMessage, PetChatSession } from './pet-chat-session-state';
import { canGenerateTitleForCompletedReply } from './pet-chat-title-task';

export type PetChatReplyControllerEffect =
	| {
			type: 'append-message';
			message: PetChatMessage;
		}
	| {
			type: 'update-message-content';
			message: PetChatMessage;
		}
	| {
			type: 'persist-emotion-suggestion';
			event: AiPetEmotionSuggestedEvent;
			assistantMessage: PetChatMessage | undefined;
		}
	| {
			type: 'notify-emotion-suggestion';
			event: AiPetEmotionSuggestedEvent;
		}
	| {
			type: 'persist-action-suggestion';
			event: AiPetActionSuggestedEvent;
			assistantMessage: PetChatMessage | undefined;
		}
	| {
			type: 'dispatch-action-suggestion';
			event: AiPetActionSuggestedEvent;
		}
	| {
			type: 'start-title-task';
			sessionId: string;
			assistantMessageId: string;
		};

export interface PetChatReplyControllerState {
	assistantMessage?: PetChatMessage;
	runtimeStatus: PetChatRuntimeStatus;
	isThinking: boolean;
}

export interface PetChatReplyControllerEventResult {
	state: PetChatReplyControllerState;
	effects: PetChatReplyControllerEffect[];
	shouldRender: boolean;
	shouldStop: boolean;
}

export interface HandlePetChatReplyEventInput {
	session: PetChatSession;
	state: PetChatReplyControllerState;
	event: AiChatEvent;
	createMessageId: () => string;
	canGenerateTitle: boolean;
	now?: number;
	resetRuntimeStatus: () => PetChatRuntimeStatus;
}

function appendStreamingAssistantDelta({
	session,
	state,
	event,
	createMessageId,
	now,
}: {
	session: PetChatSession;
	state: PetChatReplyControllerState;
	event: Extract<AiChatEvent, { type: 'chat-text-delta' }>;
	createMessageId: () => string;
	now?: number;
}): {
	assistantMessage: PetChatMessage;
	effect: PetChatReplyControllerEffect;
} {
	const isFirstDelta = !state.assistantMessage;
	const assistantMessage = state.assistantMessage ?? appendAssistantMessage({
		session,
		id: createMessageId(),
		text: '',
		now,
	});

	assistantMessage.text += event.delta;
	session.updatedAt = now ?? Date.now();

	return {
		assistantMessage,
		effect: isFirstDelta
			? { type: 'append-message', message: assistantMessage }
			: { type: 'update-message-content', message: assistantMessage },
	};
}

export function handlePetChatReplyEvent({
	session,
	state,
	event,
	createMessageId,
	canGenerateTitle,
	now,
	resetRuntimeStatus,
}: HandlePetChatReplyEventInput): PetChatReplyControllerEventResult {
	if (event.type === 'chat-started') {
		return {
			state: {
				...state,
				runtimeStatus: getModelStartedRuntimeStatus(),
			},
			effects: [],
			shouldRender: true,
			shouldStop: false,
		};
	}

	if (event.type === 'chat-text-delta') {
		const { assistantMessage, effect } = appendStreamingAssistantDelta({
			session,
			state,
			event,
			createMessageId,
			now,
		});

		return {
			state: {
				...state,
				assistantMessage,
				runtimeStatus: getStreamingRuntimeStatus(),
			},
			effects: [effect],
			shouldRender: true,
			shouldStop: false,
		};
	}

	if (event.type === 'chat-failed') {
		const errorMessage = appendAssistantErrorMessage({
			session,
			id: createMessageId(),
			event,
			now,
		});

		return {
			state: {
				...state,
				isThinking: false,
				runtimeStatus: getErrorRuntimeStatus(event.error),
			},
			effects: [{ type: 'append-message', message: errorMessage }],
			shouldRender: true,
			shouldStop: true,
		};
	}

	if (event.type === 'pet-emotion-suggested') {
		return {
			state: {
				...state,
				runtimeStatus: getEmotionRuntimeStatus(event.emotion),
			},
			effects: [
				{
					type: 'persist-emotion-suggestion',
					event,
					assistantMessage: state.assistantMessage,
				},
				{
					type: 'notify-emotion-suggestion',
					event,
				},
			],
			shouldRender: true,
			shouldStop: false,
		};
	}

	if (event.type === 'pet-action-suggested') {
		return {
			state: {
				...state,
				runtimeStatus: getPetActionRuntimeStatus(event),
			},
			effects: [
				{
					type: 'persist-action-suggestion',
					event,
					assistantMessage: state.assistantMessage,
				},
				{
					type: 'dispatch-action-suggestion',
					event,
				},
			],
			shouldRender: true,
			shouldStop: false,
		};
	}

	const effects: PetChatReplyControllerEffect[] = [];
	if (
		state.assistantMessage &&
		canGenerateTitleForCompletedReply(session, state.assistantMessage, canGenerateTitle)
	) {
		effects.push({
			type: 'start-title-task',
			sessionId: session.id,
			assistantMessageId: state.assistantMessage.id,
		});
	}

	const shouldResetRuntimeStatus = shouldResetRuntimeStatusAfterReply(state.runtimeStatus);

	return {
		state: {
			...state,
			isThinking: false,
			runtimeStatus: shouldResetRuntimeStatus ? resetRuntimeStatus() : state.runtimeStatus,
		},
		effects,
		shouldRender: true,
		shouldStop: true,
	};
}

export function createProviderUnavailableFailedEvent(session: PetChatSession): AiChatFailedEvent {
	return {
		type: 'chat-failed',
		conversationId: session.id,
		messageId: session.currentMessageId,
		error: 'provider-unavailable',
		recoverable: true,
	};
}
