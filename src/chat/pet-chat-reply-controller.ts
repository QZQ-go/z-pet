import type {
	AiChatEvent,
	AiChatFailedEvent,
	AiPetActionSuggestedEvent,
	AiPetEmotionSuggestedEvent,
	AiChatCancellationReason,
	AiChatTurnPhase,
} from '../ai/ai-chat-events';
import { isAiChatTerminalEvent, isAiChatTerminalPhase, transitionAiChatTurnPhase } from '../ai/ai-chat-events';
import { getAiChatAbortReason, isAiChatAbortError, withAiChatCancellation } from '../ai/ai-chat-cancellation';
import type { AiChatStreamMessage } from '../ai/ai-gateway';
import type { AiSettingsSnapshot } from '../ai/ai-settings-store';
import {
	assembleAiContextFromSession,
	resolvePetChatContextChars,
	summarizeAiRequestAssembly,
} from './pet-chat-ai-message-projection';
import { createAiChatRoundTraceId, type AppendAiChatTraceInput } from './pet-chat-observability';
import {
	appendAssistantMessage,
	createAiFailureMessageMetadata,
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
import type { HostedChatTurnRequest } from './hosted-chat';

export const SIMULATED_REPLY_DELAY_MS = 650;
export const SIMULATED_REPLY = '我听到啦。等接上模型后，我就能更认真地陪你聊天了。';

export interface PetChatResponderInput {
	messages: readonly AiChatStreamMessage[];
	conversationId?: string;
	messageId?: string;
	turnId?: string;
	traceId?: string;
	appendTrace?: (input: AppendAiChatTraceInput) => void;
	signal?: AbortSignal;
	/** Local assembly feedback, never added to the model messages or event stream. */
	onContextBudget?: (budget: ConversationContextBudget) => void;
}

export type PetChatResponder = (input: PetChatResponderInput) => AsyncIterable<AiChatEvent>;

/**
 * Immutable identity context captured when a turn was submitted (suite,
 * persona, knowledge skill, preferences snapshot, installed asset registry).
 * The reply controller only stores it on the run and hands it verbatim to the
 * responder factory after its persistence / import awaits; it never re-reads
 * ambient state and never falls back to a "current" identity when it is
 * missing (ZP-2026-0151 A2). `suiteId` is the one field coordinators read to
 * reject a context that belongs to another suite.
 */
export interface PetChatResponderTurnContext {
	readonly suiteId?: string;
	readonly aiSettings?: AiSettingsSnapshot;
	readonly attachmentProjection?: 'pixels' | 'reference';
	readonly responder?: Promise<PetChatResponder>;
	readonly prepareHosted?: (input: PetChatResponderInput & { conversationId: string; messageId: string }, text: string, continuationContext?: string) => Promise<HostedChatTurnRequest>;
}

export type PetChatResponderFactory = (
	aiSettings: AiSettingsSnapshot,
	turnContext?: PetChatResponderTurnContext,
	query?: string,
) => Promise<PetChatResponder>;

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
	pendingWhitespace?: string;
	hasSideEffectSuggestion?: boolean;
	runtimeStatus: PetChatRuntimeStatus;
	isThinking: boolean;
	phase?: AiChatTurnPhase;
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
	assistantMessage?: PetChatMessage;
	pendingWhitespace?: string;
	effect?: PetChatReplyControllerEffect;
} {
	if (!state.assistantMessage && !event.delta.trim()) {
		return {
			pendingWhitespace: `${state.pendingWhitespace ?? ''}${event.delta}`,
		};
	}
	const isFirstDelta = !state.assistantMessage;
	const assistantMessage = state.assistantMessage ?? appendAssistantMessage({
		session,
		id: createMessageId(),
		text: state.pendingWhitespace ?? '',
		now,
	});
	if (isFirstDelta) {
		assistantMessage.metadata = { ...assistantMessage.metadata, status: 'streaming' };
	}

	assistantMessage.text += event.delta;
	session.updatedAt = now ?? Date.now();

	return {
		assistantMessage,
		pendingWhitespace: undefined,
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
	if (state.phase && isAiChatTerminalPhase(state.phase)) {
		return { state, effects: [], shouldRender: false, shouldStop: true };
	}
	state = { ...state, phase: transitionAiChatTurnPhase(state.phase ?? 'starting', event) };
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
		if (!event.delta.length) return { state, effects: [], shouldRender: false, shouldStop: false };
		const { assistantMessage, pendingWhitespace, effect } = appendStreamingAssistantDelta({
			session,
			state,
			event,
			createMessageId,
			now,
		});

		if (!assistantMessage || !effect) {
			return { state: { ...state, pendingWhitespace }, effects: [], shouldRender: false, shouldStop: false };
		}
		return {
			state: {
				...state,
				assistantMessage,
				pendingWhitespace,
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
		const effects: PetChatReplyControllerEffect[] = [];
		const assistantMessage = state.assistantMessage ?? appendAssistantMessage({ session, id: createMessageId(), text: '', now });
		assistantMessage.includeInAiHistory = false;
		assistantMessage.metadata = { ...assistantMessage.metadata,
			status: event.reason === 'user-stop' ? 'cancelled' : 'interrupted', interruptionReason: event.reason };
		effects.push({ type: state.assistantMessage ? 'update-message-content' : 'append-message', message: assistantMessage });
		return {
			state: { ...state, assistantMessage, isThinking: false, pendingWhitespace: undefined, runtimeStatus: resetRuntimeStatus() },
			effects,
			shouldRender: true,
			shouldStop: true,
		};
	}

	if (event.type === 'chat-failed') {
		const assistantMessage = state.assistantMessage ?? appendAssistantMessage({ session, id: createMessageId(), text: '', now });
		assistantMessage.includeInAiHistory = false;
		assistantMessage.errorKind = event.error;
		assistantMessage.metadata = { ...assistantMessage.metadata, ...createAiFailureMessageMetadata(event), status: 'failed' };
		const effects: PetChatReplyControllerEffect[] = [{ type: state.assistantMessage ? 'update-message-content' : 'append-message', message: assistantMessage }];
		return {
			state: {
				...state,
				assistantMessage,
				isThinking: false,
				runtimeStatus: getErrorRuntimeStatus(event.error), pendingWhitespace: undefined,
			},
			effects,
			shouldRender: true,
			shouldStop: true,
		};
	}

	if (event.type === 'pet-emotion-suggested') {
		return {
			state: {
				...state,
				hasSideEffectSuggestion: true,
				runtimeStatus: getEmotionRuntimeStatus(event.emotion),
			},
			effects: [
				{
					type: 'persist-emotion-suggestion',
					event,
					assistantMessage: state.assistantMessage?.text.trim() ? state.assistantMessage : undefined,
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
				hasSideEffectSuggestion: true,
				runtimeStatus: getPetActionRuntimeStatus(event),
			},
			effects: [
				{
					type: 'persist-action-suggestion',
					event,
					assistantMessage: state.assistantMessage?.text.trim() ? state.assistantMessage : undefined,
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
	if (state.assistantMessage) {
		state.assistantMessage.includeInAiHistory = true;
		state.assistantMessage.metadata = { ...state.assistantMessage.metadata, status: 'completed' };
		effects.push({ type: 'update-message-content', message: state.assistantMessage });
	}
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
	getRespond?: () => PetChatResponder | undefined;
	getCreateResponder?: () => PetChatResponderFactory | undefined;
	getAiSettings: () => AiSettingsSnapshot | undefined;
	/**
	 * ZP-2026-0159 D: how this turn's image attachments project into the
	 * request. 'reference' keeps text-only chat models usable by handing the
	 * model controlled zpet-attachment references instead of pixels.
	 */
	resolveAttachmentProjection?: (aiSettings: AiSettingsSnapshot) => 'pixels' | 'reference';
	getSessionById: (sessionId: string | undefined) => PetChatSession | undefined;
	createMessageId: () => string;
	getRuntimeStatus: (sessionId?: string) => PetChatRuntimeStatus;
	setRuntimeStatus: (status: PetChatRuntimeStatus, sessionId?: string) => void;
	setSessionThinking: (sessionId: string, isThinking: boolean) => void;
	hasTitleGenerator: () => boolean;
	resetRuntimeStatus: (sessionId?: string) => PetChatRuntimeStatus;
	traceChatLifecycleEvent: (event: AiChatEvent) => void;
	routePresenceFeedback: (event: AiChatEvent) => void;
	appendTrace: (input: AppendAiChatTraceInput) => void;
	applyEffects: (session: PetChatSession, effects: readonly PetChatReplyControllerEffect[]) => void;
	prepareReply?: (session: PetChatSession) => Promise<void>;
	renderStreamingMessage?: (session: PetChatSession, message: PetChatMessage) => void;
	finishStreamingMessage?: (session: PetChatSession, messageId: string) => void;
	onContextBudget?: (session: PetChatSession, messageId: string, budget: ConversationContextBudget) => void;
	/**
	 * Fires after the terminal effect queued its persistence. `assistantMessage`
	 * is this turn's reply and `userMessageId` the submit boundary it answers;
	 * both are turn-bound identities, never re-derived from ambient state.
	 */
	onReplyTerminal?: (session: PetChatSession, outcome: 'completed' | 'failed' | 'cancelled', reason?: AiChatCancellationReason, assistantMessage?: PetChatMessage, userMessageId?: string) => void;
	render: () => void;
	setTimeout?: (handler: () => void, timeout: number) => unknown;
}

export interface PetChatReplyController {
	hasActiveReply(sessionId: string, turnId: string): boolean;
	queueAiReply(
		sessionId: string,
		turnId?: string,
		userMessageId?: string,
		turnContext?: PetChatResponderTurnContext,
		selectedSettings?: AiSettingsSnapshot,
	): Promise<void>;
	queueSimulatedReply(sessionId: string, turnId?: string, userMessageId?: string): void;
	cancelReply(sessionId?: string, reason?: AiChatCancellationReason): void;
	dispose(): void;
}

export function createPetChatReplyController({
	respond,
	createResponder,
	getRespond,
	getCreateResponder,
	getAiSettings,
	resolveAttachmentProjection,
	getSessionById,
	createMessageId,
	getRuntimeStatus,
	setRuntimeStatus,
	setSessionThinking,
	hasTitleGenerator,
	resetRuntimeStatus,
	traceChatLifecycleEvent,
	routePresenceFeedback,
	appendTrace,
	applyEffects,
	prepareReply,
	renderStreamingMessage,
	finishStreamingMessage,
	onContextBudget,
	onReplyTerminal,
	render,
	setTimeout = (handler, timeout) => window.setTimeout(handler, timeout),
}: CreatePetChatReplyControllerOptions): PetChatReplyController {
	type ActiveRun = {
		controller: AbortController;
		turnId: string;
		session: PetChatSession;
		messageId: string;
		state: PetChatReplyControllerState;
		/** Submit-bound identity context; lives and dies with this run only. */
		turnContext: PetChatResponderTurnContext | undefined;
	};
	const activeRuns = new Map<string, ActiveRun>();
	let disposed = false;

	function isCurrentRun(run: ActiveRun): boolean {
		return !disposed && activeRuns.get(run.session.id) === run
			&& getSessionById(run.session.id) === run.session;
	}

	function traceIgnored(run: ActiveRun, event: AiChatEvent, reason: string): void {
		appendTrace({
			traceId: createAiChatRoundTraceId(run.session.id, run.messageId),
			step: 'chat-lifecycle', conversationId: run.session.id, messageId: run.messageId,
			payloadSummary: { eventType: event.type, turnId: run.turnId }, result: 'ignored', reason,
		});
	}
	function applyEventResult(
		session: PetChatSession,
		result: PetChatReplyControllerEventResult,
	): PetChatReplyControllerState {
		setRuntimeStatus(result.state.runtimeStatus, session.id);
		setSessionThinking(session.id, result.state.isThinking);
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
			resetRuntimeStatus: () => resetRuntimeStatus(session.id),
		});
	}

	function settle(run: ActiveRun, event: AiChatEvent): void {
		if (isAiChatTerminalPhase(run.state.phase ?? 'starting')) return;
		if (event.type === 'chat-completed' && !run.state.assistantMessage?.text.trim()) {
			event = { type: 'chat-failed', conversationId: run.session.id, messageId: run.messageId,
				turnId: run.turnId, error: 'unknown', recoverable: true };
		}
		// Lock the terminal before callbacks can start another turn or abort this one.
		const result = handleEvent(run.session, run.state, event);
		run.state = result.state;
		if (activeRuns.get(run.session.id) === run) activeRuns.delete(run.session.id);
		traceChatLifecycleEvent(event);
		routePresenceFeedback(event);
		applyEventResult(run.session, result);
		finishStreamingMessage?.(run.session, run.messageId);
		if (event.type === 'chat-completed' || event.type === 'chat-failed' || event.type === 'chat-cancelled') {
			onReplyTerminal?.(run.session, event.type === 'chat-completed' ? 'completed' : event.type === 'chat-failed' ? 'failed' : 'cancelled', event.type === 'chat-cancelled' ? event.reason : undefined, run.state.assistantMessage, run.messageId);
		}
	}

	function cancelRun(run: ActiveRun, reason: AiChatCancellationReason): void {
		if (isAiChatTerminalPhase(run.state.phase ?? 'starting')) return;
		run.state.phase = 'stopping';
		run.controller.abort();
		settle(run, { type: 'chat-cancelled', conversationId: run.session.id,
			messageId: run.messageId, turnId: run.turnId, reason });
	}

	function beginRun(session: PetChatSession, turnId = `turn-${crypto.randomUUID()}`, userMessageId?: string, turnContext?: PetChatResponderTurnContext): ActiveRun {
		const previous = activeRuns.get(session.id);
		if (previous) cancelRun(previous, 'superseded');
		const messageId = userMessageId ?? [...session.messages].reverse().find(message => message.role === 'user')?.id ?? session.id;
		const message = appendAssistantMessage({ session, id: createMessageId(), text: '', includeInAiHistory: false });
		message.metadata = { status: 'streaming' };
		const run: ActiveRun = {
			controller: new AbortController(), turnId, session,
			messageId,
			state: { phase: 'starting', isThinking: true, runtimeStatus: getRuntimeStatus(session.id), assistantMessage: message },
			turnContext,
		};
		activeRuns.set(session.id, run);
		applyEffects(session, [{ type: 'append-message', message }]);
		return run;
	}

	async function queueAiReply(
		sessionId: string,
		turnId?: string,
		userMessageId?: string,
		turnContext?: PetChatResponderTurnContext,
		selectedSettings?: AiSettingsSnapshot,
	): Promise<void> {
		const activeRespondFn = getRespond?.() ?? respond;
		const activeCreateResponderFn = getCreateResponder?.() ?? createResponder;
		if (disposed || (!activeRespondFn && !activeCreateResponderFn)) {
			return;
		}

		const session = getSessionById(sessionId);
		if (!session) {
			return;
		}

		const run = beginRun(session, turnId, userMessageId, turnContext);
		const { controller: runController, messageId } = run;
		const traceId = createAiChatRoundTraceId(session.id, messageId);
		const userIndex = session.messages.findIndex((message) => message.id === messageId);
		const query = session.messages[userIndex]?.text;
		const aiSettings = selectedSettings ?? turnContext?.aiSettings ?? getAiSettings();
		// ZP-2026-0159 D: the send-boundary snapshot decides how attachments
		// reach a text-only chat model before the responder is created.
		const attachmentProjection = turnContext?.attachmentProjection
			?? (aiSettings ? resolveAttachmentProjection?.(aiSettings) : undefined)
			?? 'pixels';
		const projection = assembleAiContextFromSession(
			{ ...session, messages: session.messages.slice(0, userIndex + 1), currentMessageId: messageId },
			{
				attachmentProjection,
				maxChars: resolvePetChatContextChars(aiSettings?.models?.find((model) => model.id === aiSettings.modelId)),
			},
		);
		const aiMessages = projection.messages;
		let started = false;

		try {
			if (prepareReply) await prepareReply(session);
			if (!isCurrentRun(run) || runController.signal.aborted) return;
			// The responder is built from the context bound to this submission;
			// anything awaited above cannot rebind the turn to another identity.
			const activeRespond = activeCreateResponderFn && aiSettings
				? await activeCreateResponderFn(aiSettings, run.turnContext, query)
				: activeRespondFn;
			if (!isCurrentRun(run) || runController.signal.aborted) {
				return;
			}

			if (!activeRespond) {
				throw new Error('AI responder is not available');
			}

			let reportedBudget: ConversationContextBudget | undefined;
			const reportContextBudget = (budget: ConversationContextBudget) => {
				if (!isCurrentRun(run) || runController.signal.aborted) return;
				const combined = budget === 'over-limit' || projection.contextBudget === 'over-limit'
					? 'over-limit'
					: budget === 'full' ? projection.contextBudget : budget;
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

			const events = withAiChatCancellation(activeRespond({
				messages: aiMessages,
				conversationId: session.id,
				messageId,
				turnId: run.turnId,
				traceId,
				appendTrace,
				signal: runController.signal,
				onContextBudget: reportContextBudget,
			}), runController.signal);
			// Custom/demo responders may not perform a second assembly.
			if (reportedBudget === undefined) reportContextBudget('full');
			for await (const incoming of events) {
				if (!isCurrentRun(run) || runController.signal.aborted) {
					traceIgnored(run, incoming, 'inactive-turn');
					return;
				}
				const event = { ...incoming, turnId: incoming.turnId ?? run.turnId };
				if (
					event.conversationId !== session.id
					|| (event.turnId !== undefined && event.turnId !== run.turnId)
					|| ('messageId' in event && event.messageId !== undefined && event.messageId !== messageId)
					|| (event.type === 'chat-started' && session.suiteId !== undefined && event.suiteId !== session.suiteId)
					|| (event.type === 'pet-action-suggested'
						&& session.suiteId !== undefined
						&& event.intent.suiteId !== session.suiteId)
				) {
					traceIgnored(run, event, event.type === 'pet-action-suggested' ? 'suite-identity-mismatch' : 'turn-identity-mismatch');
					continue;
				}
				if ((event.type === 'chat-text-delta' && !event.delta.length) || (event.type === 'chat-started' && started)) {
					traceIgnored(run, event, 'empty-or-duplicate-event');
					continue;
				}
				if (event.type === 'chat-started') started = true;
				if (isAiChatTerminalEvent(event)) {
					settle(run, event);
					return;
				}
				traceChatLifecycleEvent(event);
				routePresenceFeedback(event);

				const result = handleEvent(session, run.state, event);
				run.state = applyEventResult(session, result);
				if (event.type === 'chat-text-delta' && run.state.assistantMessage) {
					renderStreamingMessage?.(session, run.state.assistantMessage);
				}
			}
		} catch (error) {
			if (!isCurrentRun(run) || runController.signal.aborted) {
				return;
			}
			if (isAiChatAbortError(error)) cancelRun(run, getAiChatAbortReason(error) ?? 'superseded');
			else settle(run, { ...createProviderUnavailableFailedEvent(session, messageId), turnId: run.turnId });
			return;
		}

		if (isCurrentRun(run)) {
			settle(run, { type: 'chat-failed', conversationId: session.id, messageId,
				turnId: run.turnId, error: 'unknown', recoverable: true });
		}
	}

	function queueSimulatedReply(sessionId: string, turnId?: string, userMessageId?: string): void {
		if (disposed) return;
		const session = getSessionById(sessionId);
		if (!session) return;
		const run = beginRun(session, turnId, userMessageId);
		setTimeout(() => {
			if (run.controller.signal.aborted || !isCurrentRun(run)) {
				return;
			}

			run.state.assistantMessage!.text = SIMULATED_REPLY;
			settle(run, { type: 'chat-completed', conversationId: session.id,
				messageId: run.messageId, turnId: run.turnId });
		}, SIMULATED_REPLY_DELAY_MS);
	}

	function cancelReply(sessionId?: string, reason: AiChatCancellationReason = 'user-stop'): void {
		const ids = sessionId ? [sessionId] : [...activeRuns.keys()];
		for (const id of ids) {
			const run = activeRuns.get(id);
			if (!run) continue;
			cancelRun(run, reason);
		}
	}

	function dispose(): void {
		if (disposed) return;
		disposed = true;
		for (const run of [...activeRuns.values()]) cancelRun(run, 'disposed');
	}

	return {
		hasActiveReply: (sessionId, turnId) => {
			const run = activeRuns.get(sessionId);
			return Boolean(run && run.turnId === turnId && isCurrentRun(run));
		},
		queueAiReply,
		queueSimulatedReply,
		cancelReply,
		dispose,
	};
}
