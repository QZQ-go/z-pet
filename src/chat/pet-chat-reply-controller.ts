import type {
	AiChatEvent,
	AiChatFailedEvent,
	AiPetActionSuggestedEvent,
	AiPetEmotionSuggestedEvent,
} from '../ai/ai-chat-events';
import type { AiChatStreamMessage } from '../ai/ai-gateway';
import type { AiSettingsSnapshot } from '../ai/ai-settings-store';
import {
	createAiMessagesFromSession,
	summarizeAiRequestAssembly,
} from './pet-chat-ai-message-projection';
import { createAiChatRoundTraceId, type AppendAiChatTraceInput } from './pet-chat-observability';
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
import { getCurrentMessageId, type PetChatMessage, type PetChatSession } from './pet-chat-session-state';
import { canGenerateTitleForCompletedReply } from './pet-chat-title-task';

export const SIMULATED_REPLY_DELAY_MS = 650;
export const SIMULATED_REPLY = '我听到啦。等接上模型后，我就能更认真地陪你聊天了。';

export interface PetChatResponderInput {
	messages: readonly AiChatStreamMessage[];
	conversationId?: string;
	messageId?: string;
	traceId?: string;
	appendTrace?: (input: AppendAiChatTraceInput) => void;
}

export type PetChatResponder = (input: PetChatResponderInput) => AsyncIterable<AiChatEvent>;
export type PetChatResponderFactory = (aiSettings: AiSettingsSnapshot) => Promise<PetChatResponder>;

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

export interface CreatePetChatReplyControllerOptions {
	respond?: PetChatResponder;
	createResponder?: PetChatResponderFactory;
	getAiSettings: () => AiSettingsSnapshot | undefined;
	getSessionById: (sessionId: string | undefined) => PetChatSession | undefined;
	createMessageId: () => string;
	getRuntimeStatus: () => PetChatRuntimeStatus;
	setRuntimeStatus: (status: PetChatRuntimeStatus) => void;
	setThinkingSessionId: (sessionId: string | undefined) => void;
	hasTitleGenerator: () => boolean;
	resetRuntimeStatus: () => PetChatRuntimeStatus;
	traceChatLifecycleEvent: (event: AiChatEvent) => void;
	routePresenceFeedback: (event: AiChatEvent) => void;
	appendTrace: (input: AppendAiChatTraceInput) => void;
	applyEffects: (session: PetChatSession, effects: readonly PetChatReplyControllerEffect[]) => void;
	render: () => void;
	setTimeout?: (handler: () => void, timeout: number) => unknown;
}

export interface PetChatReplyController {
	queueAiReply(sessionId: string): Promise<void>;
	queueSimulatedReply(sessionId: string): void;
}

export function createPetChatReplyController({
	respond,
	createResponder,
	getAiSettings,
	getSessionById,
	createMessageId,
	getRuntimeStatus,
	setRuntimeStatus,
	setThinkingSessionId,
	hasTitleGenerator,
	resetRuntimeStatus,
	traceChatLifecycleEvent,
	routePresenceFeedback,
	appendTrace,
	applyEffects,
	render,
	setTimeout = (handler, timeout) => window.setTimeout(handler, timeout),
}: CreatePetChatReplyControllerOptions): PetChatReplyController {
	function applyEventResult(
		session: PetChatSession,
		result: PetChatReplyControllerEventResult,
	): PetChatReplyControllerState {
		setRuntimeStatus(result.state.runtimeStatus);
		setThinkingSessionId(result.state.isThinking ? session.id : undefined);
		applyEffects(session, result.effects);
		if (result.shouldRender) {
			render();
		}

		return result.state;
	}

	function handleEvent(
		session: PetChatSession,
		state: PetChatReplyControllerState,
		event: AiChatEvent,
	): PetChatReplyControllerEventResult {
		return handlePetChatReplyEvent({
			session,
			state,
			event,
			createMessageId,
			canGenerateTitle: hasTitleGenerator(),
			resetRuntimeStatus,
		});
	}

	function finishReplyWithoutCompletion(state: PetChatReplyControllerState): void {
		setThinkingSessionId(undefined);
		if (shouldResetRuntimeStatusAfterReply(state.runtimeStatus)) {
			setRuntimeStatus(resetRuntimeStatus());
		}
		render();
	}

	async function queueAiReply(sessionId: string): Promise<void> {
		if (!respond && !createResponder) {
			return;
		}

		const session = getSessionById(sessionId);
		if (!session) {
			return;
		}

		let replyState: PetChatReplyControllerState = {
			isThinking: true,
			runtimeStatus: getRuntimeStatus(),
		};

		try {
			const aiSettings = getAiSettings();
			const activeRespond = createResponder && aiSettings
				? await createResponder(aiSettings)
				: respond;

			if (!activeRespond) {
				throw new Error('AI responder is not available');
			}

			const messageId = getCurrentMessageId(session) ?? session.id;
			const traceId = createAiChatRoundTraceId(session.id, messageId);
			const aiMessages = createAiMessagesFromSession(session);
			appendTrace({
				traceId,
				step: 'request-assembly',
				conversationId: session.id,
				messageId,
				payloadSummary: summarizeAiRequestAssembly(aiMessages),
				result: 'ok',
			});

			for await (const event of activeRespond({
				messages: aiMessages,
				conversationId: session.id,
				messageId,
				traceId,
				appendTrace,
			})) {
				traceChatLifecycleEvent(event);
				routePresenceFeedback(event);

				const result = handleEvent(session, replyState, event);
				replyState = applyEventResult(session, result);
				if (result.shouldStop) {
					return;
				}
			}
		} catch {
			const failedEvent = createProviderUnavailableFailedEvent(session);
			traceChatLifecycleEvent(failedEvent);
			routePresenceFeedback(failedEvent);
			const result = handleEvent(session, replyState, failedEvent);
			applyEventResult(session, result);
			return;
		}

		finishReplyWithoutCompletion(replyState);
	}

	function queueSimulatedReply(sessionId: string): void {
		setTimeout(() => {
			const session = getSessionById(sessionId);
			if (!session) {
				return;
			}

			const completedEvent: AiChatEvent = {
				type: 'chat-completed',
				conversationId: session.id,
				messageId: getCurrentMessageId(session) ?? session.id,
			};
			traceChatLifecycleEvent(completedEvent);
			routePresenceFeedback(completedEvent);
			setThinkingSessionId(undefined);
			setRuntimeStatus(resetRuntimeStatus());

			const message = appendAssistantMessage({
				session,
				id: createMessageId(),
				text: SIMULATED_REPLY,
			});
			applyEffects(session, [{ type: 'append-message', message }]);
			render();
		}, SIMULATED_REPLY_DELAY_MS);
	}

	return {
		queueAiReply,
		queueSimulatedReply,
	};
}
