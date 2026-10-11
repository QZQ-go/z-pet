import type {
	AiChatEvent,
	AiChatFailedEvent,
	AiPetActionSuggestedEvent,
	AiPetEmotionSuggestedEvent,
} from '../ai/ai-chat-events';
import type { AiChatStreamMessage } from '../ai/ai-gateway';
import type { AiSettingsSnapshot } from '../ai/ai-settings-store';
import {
	assembleAiContextFromSession,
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
import type { ConversationContextBudget } from './conversation-store';

export const SIMULATED_REPLY_DELAY_MS = 650;
export const SIMULATED_REPLY = '我听到啦。等接上模型后，我就能更认真地陪你聊天了。';

export interface PetChatResponderInput {
	messages: readonly AiChatStreamMessage[];
	conversationId?: string;
	messageId?: string;
	traceId?: string;
	appendTrace?: (input: AppendAiChatTraceInput) => void;
	signal?: AbortSignal;
	/** Local assembly feedback, never added to the model messages or event stream. */
	onContextBudget?: (budget: ConversationContextBudget) => void;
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
			shouldRender: false,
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
			shouldRender: false,
			shouldStop: false,
		};
	}

	if (event.type === 'chat-execution-started' || event.type === 'chat-execution-ended') {
		return {
			state,
			effects: [],
			shouldRender: false,
			shouldStop: false,
		};
	}

	if (event.type === 'chat-cancelled') {
		return {
			state: { ...state, isThinking: false, runtimeStatus: resetRuntimeStatus() },
			effects: [],
			shouldRender: true,
			shouldStop: true,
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
			shouldRender: false,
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
			],
			shouldRender: false,
			shouldStop: false,
		};
	}

	if (event.type !== 'chat-completed') {
		return { state, effects: [], shouldRender: false, shouldStop: false };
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

export function createProviderUnavailableFailedEvent(
	session: PetChatSession,
	messageId = getCurrentMessageId(session) ?? session.id,
): AiChatFailedEvent {
	return {
		type: 'chat-failed',
		conversationId: session.id,
		messageId,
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
	renderStreamingMessage?: (session: PetChatSession, message: PetChatMessage) => void;
	finishStreamingMessage?: (session: PetChatSession, messageId: string) => void;
	onContextBudget?: (session: PetChatSession, messageId: string, budget: ConversationContextBudget) => void;
	onReplyTerminal?: (session: PetChatSession, outcome: 'completed' | 'failed' | 'cancelled') => void;
	render: () => void;
	setTimeout?: (handler: () => void, timeout: number) => unknown;
}

export interface PetChatReplyController {
	queueAiReply(sessionId: string): Promise<void>;
	queueSimulatedReply(sessionId: string): void;
	cancelReply(sessionId?: string): void;
	dispose(): void;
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
	renderStreamingMessage,
	finishStreamingMessage,
	onContextBudget,
	onReplyTerminal,
	render,
	setTimeout = (handler, timeout) => window.setTimeout(handler, timeout),
}: CreatePetChatReplyControllerOptions): PetChatReplyController {
	type ActiveRun = {
		controller: AbortController;
		token: symbol;
		session: PetChatSession;
		messageId: string;
	};
	const activeRuns = new Map<string, ActiveRun>();
	let disposed = false;

	function isCurrentRun(sessionId: string, token: symbol): boolean {
		return !disposed && activeRuns.get(sessionId)?.token === token;
	}

	function emitCancelled(run: ActiveRun): void {
		const event: AiChatEvent = {
			type: 'chat-cancelled',
			conversationId: run.session.id,
			messageId: run.messageId,
		};
		traceChatLifecycleEvent(event);
		routePresenceFeedback(event);
		finishStreamingMessage?.(run.session, run.messageId);
		setThinkingSessionId(undefined);
		setRuntimeStatus(resetRuntimeStatus());
		render();
		onReplyTerminal?.(run.session, 'cancelled');
	}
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

	function finishReplyWithoutCompletion(
		session: PetChatSession,
		messageId: string,
		state: PetChatReplyControllerState,
	): void {
		finishStreamingMessage?.(session, messageId);
		setThinkingSessionId(undefined);
		if (shouldResetRuntimeStatusAfterReply(state.runtimeStatus)) {
			setRuntimeStatus(resetRuntimeStatus());
		}
		render();
	}

	async function queueAiReply(sessionId: string): Promise<void> {
		if (disposed || (!respond && !createResponder)) {
			return;
		}

		const session = getSessionById(sessionId);
		if (!session) {
			return;
		}

		const runController = new AbortController();
		const token = Symbol('pet-chat-turn');
		const messageId = getCurrentMessageId(session) ?? session.id;
		const previous = activeRuns.get(sessionId);
		previous?.controller.abort();
		activeRuns.set(sessionId, { controller: runController, token, session, messageId });
		const traceId = createAiChatRoundTraceId(session.id, messageId);
		const projection = assembleAiContextFromSession(session);
		const aiMessages = projection.messages;
		const aiSettings = getAiSettings();
		let replyState: PetChatReplyControllerState = {
			isThinking: true,
			runtimeStatus: getRuntimeStatus(),
		};

		try {
			const activeRespond = createResponder && aiSettings
				? await createResponder(aiSettings)
				: respond;
			if (!isCurrentRun(sessionId, token) || runController.signal.aborted) {
				return;
			}

			if (!activeRespond) {
				throw new Error('AI responder is not available');
			}

			let reportedBudget: ConversationContextBudget | undefined;
			const reportContextBudget = (budget: ConversationContextBudget) => {
				if (!isCurrentRun(sessionId, token) || runController.signal.aborted) return;
				const combined = budget === 'full' ? projection.contextBudget : budget;
				if (reportedBudget === combined) return;
				reportedBudget = combined;
				onContextBudget?.(session, messageId, combined);
			};

			appendTrace({
				traceId,
				step: 'request-assembly',
				conversationId: session.id,
				messageId,
				payloadSummary: summarizeAiRequestAssembly(aiMessages),
				result: 'ok',
			});

			const events = activeRespond({
				messages: aiMessages,
				conversationId: session.id,
				messageId,
				traceId,
				appendTrace,
				signal: runController.signal,
				onContextBudget: reportContextBudget,
			});
			// Custom/demo responders may not perform a second assembly.
			if (reportedBudget === undefined) reportContextBudget('full');
			for await (const event of events) {
				if (!isCurrentRun(sessionId, token) || runController.signal.aborted) {
					return;
				}
				if (
					event.conversationId !== session.id
					|| ('messageId' in event && event.messageId !== undefined && event.messageId !== messageId)
				) {
					continue;
				}
				traceChatLifecycleEvent(event);
				routePresenceFeedback(event);
				if (event.type === 'chat-completed' || event.type === 'chat-failed' || event.type === 'chat-cancelled') {
					finishStreamingMessage?.(session, messageId);
				}

				const result = handleEvent(session, replyState, event);
				replyState = applyEventResult(session, result);
				if (event.type === 'chat-text-delta' && replyState.assistantMessage) {
					renderStreamingMessage?.(session, replyState.assistantMessage);
				}
				if (event.type === 'chat-completed' || event.type === 'chat-failed' || event.type === 'chat-cancelled') {
					onReplyTerminal?.(session, event.type === 'chat-completed' ? 'completed' : event.type === 'chat-failed' ? 'failed' : 'cancelled');
				}
				if (result.shouldStop) {
					activeRuns.delete(sessionId);
					return;
				}
			}
		} catch {
			if (!isCurrentRun(sessionId, token) || runController.signal.aborted) {
				return;
			}
			const failedEvent = createProviderUnavailableFailedEvent(session, messageId);
			traceChatLifecycleEvent(failedEvent);
			routePresenceFeedback(failedEvent);
			finishStreamingMessage?.(session, messageId);
			const result = handleEvent(session, replyState, failedEvent);
			applyEventResult(session, result);
			onReplyTerminal?.(session, 'failed');
			activeRuns.delete(sessionId);
			return;
		}

		if (isCurrentRun(sessionId, token)) {
			activeRuns.delete(sessionId);
			finishReplyWithoutCompletion(session, messageId, replyState);
		}
	}

	function queueSimulatedReply(sessionId: string): void {
		if (disposed) return;
		const controller = new AbortController();
		const token = Symbol('pet-chat-simulated-turn');
		const session = getSessionById(sessionId);
		if (!session) return;
		const messageId = getCurrentMessageId(session) ?? session.id;
		activeRuns.get(sessionId)?.controller.abort();
		activeRuns.set(sessionId, { controller, token, session, messageId });
		setTimeout(() => {
			if (controller.signal.aborted || !isCurrentRun(sessionId, token)) {
				return;
			}

			const completedEvent: AiChatEvent = {
				type: 'chat-completed',
				conversationId: session.id,
				messageId,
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
			onReplyTerminal?.(session, 'completed');
			activeRuns.delete(sessionId);
		}, SIMULATED_REPLY_DELAY_MS);
	}

	function cancelReply(sessionId?: string): void {
		const ids = sessionId ? [sessionId] : [...activeRuns.keys()];
		for (const id of ids) {
			const run = activeRuns.get(id);
			if (!run) continue;
			run.controller.abort();
			activeRuns.delete(id);
			if (getSessionById(id)) emitCancelled(run);
		}
	}

	function dispose(): void {
		for (const run of activeRuns.values()) {
			run.controller.abort();
			emitCancelled(run);
		}
		activeRuns.clear();
		disposed = true;
	}

	return {
		queueAiReply,
		queueSimulatedReply,
		cancelReply,
		dispose,
	};
}
