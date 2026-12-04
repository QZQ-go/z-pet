import type { AiChatEvent, AiPetActionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiSettingsSnapshot } from '../ai/ai-settings-store';
import type { ConversationModelSelection, ConversationStore } from './conversation-store';
import type { ConversationTitleGenerator } from './conversation-title-generator';
import { createPetChatFeedbackPresentation } from './pet-chat-feedback-presentation';
import {
	createChatLifecycleTraceInput,
	createLocalThinkingStartedEvent,
	createPresenceFeedbackFailedTraceInput,
	createPresenceFeedbackIgnoredTraceInput,
	createPresenceFeedbackSignalTraceInput,
} from './pet-chat-lifecycle-events';
import {
	createAiChatRoundTraceId,
	defaultAiChatTraceStore,
	type AiChatTraceStore,
	type AppendAiChatTraceInput,
} from './pet-chat-observability';
import { createPetChatPersistenceController } from './pet-chat-persistence-controller';
import {
	createAiChatPresenceFeedbackRouterState,
	routeAiChatPresenceFeedbackEvent,
	type AiChatPresenceFeedbackSignal,
} from './pet-chat-presence-feedback-router';
import {
	createPetChatReplyController,
	type PetChatReplyControllerEffect,
	type PetChatResponder,
	type PetChatResponderFactory,
	type PetChatResponderTurnContext,
} from './pet-chat-reply-controller';
import { getIdleRuntimeStatus } from './pet-chat-runtime-status';
import {
	getCurrentMessageId,
	hydrateConversationSession,
	markSessionMessageAppended,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';
import { applyFirstUserMessageFallbackTitle, queueConversationTitleTask } from './pet-chat-title-task';

/**
 * Headless companion turn coordinator (ZP-2026-0076 Wave 1).
 *
 * It owns the request chain shared by the full chat window and the quick
 * input surface: suite-aware active session resolution, user message append,
 * reply start, work request association, title tasks and terminal events.
 * It reuses the same reply controller, persistence controller, presence
 * feedback router and observability modules as the chat UI, so a quick turn
 * is a normal chat turn, not a second agent stack.
 */
export type CompanionTurnEntryPoint = 'quick-input';

export interface CompanionTurnDescriptor {
	turnId: string;
	suiteId: string | undefined;
	sessionId: string;
	userMessageId: string;
	entryPoint: CompanionTurnEntryPoint | undefined;
	startedAt: number;
}

export type CompanionTurnOutcome = 'completed' | 'failed' | 'cancelled';

export interface CompanionTurnSettledEvent {
	turn: CompanionTurnDescriptor;
	outcome: CompanionTurnOutcome;
	assistantMessageId: string | undefined;
	assistantText: string | undefined;
	errorKind: string | undefined;
	workRequestId: string | undefined;
	settledAt: number;
}

export type CompanionTurnBusySource = 'coordinator-turn' | 'work-task' | 'submission-in-flight';

export type CompanionTurnSubmission =
	| { status: 'submitted'; turn: CompanionTurnDescriptor }
	| { status: 'busy'; source: CompanionTurnBusySource; activeTurn?: CompanionTurnDescriptor }
	| { status: 'blocked'; reason: 'empty-text' | 'no-responder' | 'store-unavailable' | 'append-failed' | 'identity-mismatch' };

export interface SubmitCompanionTurnInput {
	text: string;
	newSession?: boolean;
	entryPoint?: CompanionTurnEntryPoint;
	/**
	 * Immutable identity context captured at the submit boundary (suite /
	 * persona / knowledge / preferences snapshot / installed asset registry).
	 * It travels with this turn only and is handed to the responder factory
	 * after the reply controller's persistence awaits; it is never re-derived
	 * from ambient state, and a context bound to another suite is rejected
	 * instead of entering that suite's session (ZP-2026-0151 A2).
	 */
	responderContext?: PetChatResponderTurnContext;
}

export interface CreateCompanionTurnCoordinatorOptions {
	conversationStore: ConversationStore;
	/** Identity of the current suite; quick input must never inherit another suite's session. */
	getSuiteId: () => string | undefined;
	respond?: PetChatResponder;
	createResponder?: PetChatResponderFactory;
	getAiSettings: (session: PetChatSession | undefined) => AiSettingsSnapshot | undefined;
	getNewSessionModelSelection?: () => ConversationModelSelection | undefined;
	titleGenerator?: ConversationTitleGenerator;
	traceStore?: AiChatTraceStore;
	/** Optional native work task probe so a running task from any window blocks a new quick turn. */
	isActiveWorkTask?: () => Promise<boolean>;
	onTurnStarted?: (turn: CompanionTurnDescriptor) => void;
	onTurnSettled?: (event: CompanionTurnSettledEvent) => void;
	/** Desktop pet feedback for the current quick turn, reduced by the shared router. */
	onPresenceSignal?: (signal: AiChatPresenceFeedbackSignal) => void | Promise<void>;
	onPetActionSuggested?: (event: AiPetActionSuggestedEvent) => void | Promise<void>;
	createSessionId?: () => string;
	createMessageId?: () => string;
	createTurnId?: () => string;
	now?: () => number;
}

export interface CompanionTurnCoordinator {
	submit(input: SubmitCompanionTurnInput): Promise<CompanionTurnSubmission>;
	getActiveTurn(suiteId?: string): CompanionTurnDescriptor | undefined;
	cancelActiveTurn(suiteId?: string): void;
	flush(): Promise<void>;
	dispose(): void;
}

function suiteKey(suiteId: string | undefined): string {
	return suiteId ?? '';
}

function hasSessionContent(session: PetChatSession): boolean {
	return session.messages.length > 0
		|| (session.messageCount ?? 0) > 0
		|| Boolean(session.previewText?.trim());
}

/**
 * A historical session stays readable after a suite switch but must never
 * become the context of a new message from another suite. Empty sessions can
 * only be adopted when the store has no suite opinion or it already matches;
 * the conversation store has no suite reassignment API, so an empty session
 * stamped with another suite id is left alone and a fresh session is created.
 */
export function isSessionUsableForSuite(session: PetChatSession, suiteId: string | undefined): boolean {
	if (!hasSessionContent(session)) {
		return session.suiteId === undefined || session.suiteId === suiteId;
	}
	return session.suiteId === suiteId;
}

function createDefaultIdFactory(prefix: string): () => string {
	return () => `${prefix}-${crypto.randomUUID()}`;
}

interface ActiveTurnEntry {
	turn: CompanionTurnDescriptor;
	terminal: CompanionTurnOutcome | undefined;
}

export function createCompanionTurnCoordinator({
	conversationStore,
	getSuiteId,
	respond,
	createResponder,
	getAiSettings,
	getNewSessionModelSelection,
	titleGenerator,
	traceStore = defaultAiChatTraceStore,
	isActiveWorkTask,
	onTurnStarted,
	onTurnSettled,
	onPresenceSignal,
	onPetActionSuggested,
	createSessionId = createDefaultIdFactory('session'),
	createMessageId = createDefaultIdFactory('message'),
	createTurnId = createDefaultIdFactory('turn'),
	now = Date.now,
}: CreateCompanionTurnCoordinatorOptions): CompanionTurnCoordinator {
	const sessions = new Map<string, PetChatSession>();
	const workRequests = new Map<string, string>();
	const activeTurns = new Map<string, ActiveTurnEntry>();
	let presenceFeedbackState = createAiChatPresenceFeedbackRouterState();
	let disposed = false;
	let submitInFlight = false;

	const persistence = createPetChatPersistenceController({
		conversationStore,
		getSessionById: (sessionId) => (sessionId ? sessions.get(sessionId) : undefined),
	});

	function getSessionById(sessionId: string | undefined): PetChatSession | undefined {
		return sessionId ? sessions.get(sessionId) : undefined;
	}

	function appendTrace(input: AppendAiChatTraceInput): void {
		if (input.step === 'runner-dispatch' && typeof input.payloadSummary?.requestId === 'string'
			&& input.conversationId && input.messageId) {
			workRequests.set(`${input.conversationId}/${input.messageId}`, input.payloadSummary.requestId);
		}
		try {
			traceStore.append(input);
		} catch {
			// Observability must never break a turn.
		}
	}

	function findActiveTurnEntryByConversation(conversationId: string | undefined): ActiveTurnEntry | undefined {
		if (!conversationId) return undefined;
		for (const entry of activeTurns.values()) {
			if (entry.terminal === undefined && entry.turn.sessionId === conversationId) {
				return entry;
			}
		}
		return undefined;
	}

	const tracedTextDeltaRounds = new Set<string>();
	function traceChatLifecycleEvent(event: AiChatEvent): void {
		const input = createChatLifecycleTraceInput(event);
		if (event.type === 'chat-text-delta') {
			if (tracedTextDeltaRounds.has(input.traceId)) return;
			tracedTextDeltaRounds.add(input.traceId);
		}
		appendTrace(input);
		if (event.type === 'chat-completed' || event.type === 'chat-failed' || event.type === 'chat-cancelled') {
			tracedTextDeltaRounds.delete(input.traceId);
			const entry = findActiveTurnEntryByConversation(event.conversationId);
			if (entry && entry.terminal === undefined) {
				entry.terminal = event.type === 'chat-completed'
					? 'completed'
					: event.type === 'chat-failed'
						? 'failed'
						: 'cancelled';
				// Terminal effects are applied synchronously right after this
				// hook inside the reply controller; defer emission so the
				// persisted assistant message is observable when settling.
				queueMicrotask(() => settleTurn(entry.turn));
			}
		}
	}

	const feedbackPresentation = createPetChatFeedbackPresentation({
		async dispatchPresence(signal) {
			await onPresenceSignal?.(signal);
		},
		async dispatchAction(event) {
			try {
				await onPetActionSuggested?.(event);
			} catch (error) {
				appendTrace({
					...createChatLifecycleTraceInput(event),
					step: 'event-emit',
					sourceWindow: 'quick-input',
					result: 'failed',
					reason: error instanceof Error ? error.message : 'pet-action-emit-failed',
				});
			}
		},
		onPresenceError: (signal, error) => appendTrace(createPresenceFeedbackFailedTraceInput(signal, error)),
		onActionError: () => {},
	});

	function routePresenceFeedback(event: AiChatEvent): void {
		const previous = presenceFeedbackState;
		const result = routeAiChatPresenceFeedbackEvent(event, previous);
		const interruption = result.state === previous
			? undefined
			: event.type === 'chat-started'
				? 'superseded'
				: event.type === 'chat-failed'
					? 'failed'
					: event.type === 'chat-cancelled'
						? 'cancelled'
						: undefined;
		if (interruption) feedbackPresentation.interrupt(interruption);
		presenceFeedbackState = result.state;

		if (result.signals.length === 0 && result.actionSuggestions.length === 0 && event.type !== 'chat-text-delta') {
			appendTrace(createPresenceFeedbackIgnoredTraceInput(event));
		}

		for (const signal of result.signals) {
			appendTrace(createPresenceFeedbackSignalTraceInput(event, signal));
			if (interruption && signal.type === 'presence-ended') continue;
			const suiteId = result.state.activeRound?.suiteId ?? previous.activeRound?.suiteId;
			feedbackPresentation.enqueuePresence({ ...signal, suiteId });
		}
		for (const action of result.actionSuggestions) {
			feedbackPresentation.enqueueAction(action);
		}
	}

	function applyEffects(session: PetChatSession, effects: readonly PetChatReplyControllerEffect[]): void {
		for (const effect of effects) {
			if (effect.type === 'append-message') {
				const userId = effect.message.parentId;
				const workRequestId = workRequests.get(`${session.id}/${userId}`);
				if (workRequestId || (session.historyRevision ?? 0) > 0) {
					effect.message.metadata = { ...effect.message.metadata, workRequestId: workRequestId ?? 'none' };
				}
				persistence.persistMessageAppended(session, effect.message);
				continue;
			}

			if (effect.type === 'update-message-content') {
				const userId = effect.message.parentId;
				const workRequestId = workRequests.get(`${session.id}/${userId}`);
				if (workRequestId) effect.message.metadata = { ...effect.message.metadata, workRequestId };
				persistence.persistMessageContent(session, effect.message, { immediate: effect.message.metadata?.status !== 'streaming' });
				continue;
			}

			if (effect.type === 'start-title-task') {
				queueConversationTitleTask({
					sessionId: effect.sessionId,
					assistantMessageId: effect.assistantMessageId,
					titleGenerator,
					getSessionById,
					persistGeneratedTitle: (input) => {
						persistence.persistGeneratedSessionTitle(input);
					},
					persistTitleGenerationFailure: (input) => {
						persistence.persistSessionTitleGenerationFailure(input);
					},
					onTitleChanged: () => {},
				});
			}
		}
	}

	/**
	 * The bridge contract already converts an abnormal responder end into a
	 * failed event; this wrapper is the defensive net that still settles the
	 * turn if a stream ever ends without a terminal event. It defers the
	 * settle to a macrotask because the reply controller applies its error
	 * effects synchronously only after the rejection reaches the consumer.
	 */
	function wrapResponderForTurnTracking(inner: PetChatResponder): PetChatResponder {
		return async function* wrapped(input) {
			let sawTerminal = false;
			try {
				for await (const event of inner(input)) {
					if (event.type === 'chat-completed' || event.type === 'chat-failed' || event.type === 'chat-cancelled') {
						sawTerminal = true;
					}
					yield event;
				}
			} finally {
				if (!sawTerminal) {
					const entry = findActiveTurnEntryByConversation(input.conversationId);
					if (entry && entry.terminal === undefined) {
						entry.terminal = 'failed';
						setTimeout(() => settleTurn(entry.turn), 0);
					}
				}
			}
		};
	}

	const wrappedCreateResponder: PetChatResponderFactory | undefined = createResponder
		? async (aiSettings, turnContext, query) => wrapResponderForTurnTracking(await createResponder(aiSettings, turnContext, query))
		: undefined;
	const wrappedRespond: PetChatResponder | undefined = respond
		? wrapResponderForTurnTracking(respond)
		: undefined;

	const idleRuntimeStatus = getIdleRuntimeStatus({
		hasResponder: Boolean(respond || createResponder),
		routeCapability: 'text-only',
	});

	const replyController = createPetChatReplyController({
		onContextBudget: (session, messageId, budget) => {
			const message = session.messages.find((candidate) => candidate.id === messageId && candidate.role === 'user');
			if (!message || message.metadata?.contextBudget === budget || (budget === 'full' && !message.metadata?.contextBudget)) return;
			message.metadata = { ...message.metadata, contextBudget: budget };
			persistence.persistMessageContent(session, message, { immediate: true });
		},
		respond: wrappedRespond,
		createResponder: wrappedCreateResponder,
		getAiSettings: () => undefined,
		getSessionById,
		createMessageId,
		getRuntimeStatus: () => idleRuntimeStatus,
		setRuntimeStatus: () => {},
		setSessionThinking: () => {},
		hasTitleGenerator: () => Boolean(titleGenerator),
		resetRuntimeStatus: () => idleRuntimeStatus,
		traceChatLifecycleEvent,
		routePresenceFeedback,
		appendTrace,
		applyEffects,
		prepareReply: session => persistence.flush(session.id),
		render: () => {},
	});

	async function settleTurn(turn: CompanionTurnDescriptor): Promise<void> {
		const entry = activeTurns.get(suiteKey(turn.suiteId));
		if (!entry || entry.turn.turnId !== turn.turnId) return;
		const outcome = entry.terminal ?? 'failed';
		activeTurns.delete(suiteKey(turn.suiteId));

		const session = sessions.get(turn.sessionId);
		const userIndex = session?.messages.findIndex((message) => message.id === turn.userMessageId) ?? -1;
		const assistantMessage = session && userIndex >= 0
			? [...session.messages.slice(userIndex + 1)].reverse().find((message) => message.role === 'pet')
			: undefined;
		// The settled projection can open the main window immediately. Make sure
		// the user and assistant messages are durable before emitting it.
		await persistence.flush().catch(() => undefined);

		onTurnSettled?.({
			turn,
			outcome,
			assistantMessageId: assistantMessage?.id,
			assistantText: assistantMessage?.text || undefined,
			errorKind: assistantMessage?.errorKind,
			workRequestId: assistantMessage?.metadata?.workRequestId,
			settledAt: now(),
		});
	}

	async function resolveSessionForSuite(suiteId: string | undefined, newSession: boolean): Promise<
		{ status: 'ok'; session: PetChatSession; created: boolean } | { status: 'store-unavailable' }
	> {
		try {
			const activeSessionId = newSession ? undefined : await conversationStore.getActiveSessionId();
			const existing = activeSessionId
				? await conversationStore.getSession({ sessionId: activeSessionId })
				: undefined;

			if (existing) {
				const session = hydrateConversationSession(existing);
				if (isSessionUsableForSuite(session, suiteId)) {
					// The session came from the store itself; without this the
					// persistence controller would try to re-create it.
					persistence.markSessionPersisted(session.id);
					sessions.set(session.id, session);
					return { status: 'ok', session, created: false };
				}
			}

			const created = await conversationStore.createSession({
				id: createSessionId(),
				titleSource: 'default',
				suiteId,
				modelSelection: newSession ? getNewSessionModelSelection?.() : existing?.modelSelection,
			});
			const session = hydrateConversationSession(created);
			persistence.markSessionPersisted(session.id);
			sessions.set(session.id, session);
			return { status: 'ok', session, created: true };
		} catch {
			return { status: 'store-unavailable' };
		}
	}

	async function submit({ text, entryPoint, responderContext, newSession = false }: SubmitCompanionTurnInput): Promise<CompanionTurnSubmission> {
		const trimmed = text.trim();
		if (!trimmed) {
			return { status: 'blocked', reason: 'empty-text' };
		}
		if (!respond && !createResponder) {
			return { status: 'blocked', reason: 'no-responder' };
		}
		if (submitInFlight) {
			return { status: 'busy', source: 'submission-in-flight' };
		}

		const suiteId = getSuiteId();
		if (responderContext?.suiteId !== undefined && responderContext.suiteId !== suiteId) {
			// The submission identity and the ambient suite disagree; fail the
			// submission instead of letting one suite's context run in another
			// suite's session.
			return { status: 'blocked', reason: 'identity-mismatch' };
		}
		const activeEntry = activeTurns.get(suiteKey(suiteId));
		if (activeEntry && activeEntry.terminal === undefined) {
			return { status: 'busy', source: 'coordinator-turn', activeTurn: activeEntry.turn };
		}
		submitInFlight = true;
		try {
			if (isActiveWorkTask) {
				try {
					if (await isActiveWorkTask()) {
						return { status: 'busy', source: 'work-task', activeTurn: activeEntry?.turn };
					}
				} catch {
					// A failed probe mirrors the chat window's snapshot errors: the
					// turn is still allowed, native guards remain in force.
				}
			}
			const resolved = await resolveSessionForSuite(suiteId, newSession);
			if (resolved.status === 'store-unavailable') {
				return { status: 'blocked', reason: 'store-unavailable' };
			}
			const session = resolved.session;
			const settings = getAiSettings(session);
			const selectedSettings = settings ? structuredClone(settings) : undefined;

			const message: PetChatMessage = {
				id: createMessageId(),
				role: 'user',
				text: trimmed,
				includeInAiHistory: true,
				createdAt: now(),
				parentId: getCurrentMessageId(session),
			};

			try {
				await persistence.appendUserMessage(session, message);
				if (resolved.created) await conversationStore.setActiveSession({ sessionId: session.id });
			} catch {
				// A failed first send can be retried without leaving an empty
				// thread or moving the user's active conversation to it.
				if (resolved.created) {
					await conversationStore.deleteSession({ sessionId: session.id }).catch(() => undefined);
					sessions.delete(session.id);
				}
				return { status: 'blocked', reason: 'append-failed' };
			}
			session.messages.push(message);
			markSessionMessageAppended(session);
			if (applyFirstUserMessageFallbackTitle(session, message)) {
				persistence.persistSessionFallbackTitle(session, message.createdAt);
			}

			const turn: CompanionTurnDescriptor = {
				turnId: createTurnId(),
				suiteId,
				sessionId: session.id,
				userMessageId: message.id,
				entryPoint,
				startedAt: now(),
			};
			activeTurns.set(suiteKey(suiteId), { turn, terminal: undefined });

			appendTrace({
				traceId: createAiChatRoundTraceId(session.id, message.id),
				step: 'turn-submitted',
				conversationId: session.id,
				messageId: message.id,
				sourceWindow: 'quick-input',
				payloadSummary: { entryPoint: entryPoint ?? null, createdSession: resolved.created },
				result: 'ok',
			});

			const localThinkingEvent = createLocalThinkingStartedEvent(session, turn.turnId);
			traceChatLifecycleEvent(localThinkingEvent);
			routePresenceFeedback(localThinkingEvent);
			onTurnStarted?.(turn);
			void replyController.queueAiReply(session.id, turn.turnId, message.id, responderContext, selectedSettings);

			return { status: 'submitted', turn };
		} finally {
			submitInFlight = false;
		}
	}

	function getActiveTurn(suiteId?: string): CompanionTurnDescriptor | undefined {
		const key = suiteKey(suiteId ?? getSuiteId());
		const entry = activeTurns.get(key);
		return entry && entry.terminal === undefined ? entry.turn : undefined;
	}

	function cancelActiveTurn(suiteId?: string): void {
		const key = suiteKey(suiteId ?? getSuiteId());
		const entry = activeTurns.get(key);
		if (!entry) return;
		replyController.cancelReply(entry.turn.sessionId);
	}

	function dispose(): void {
		if (disposed) return;
		disposed = true;
		replyController.dispose();
		feedbackPresentation.dispose();
		activeTurns.clear();
	}

	return {
		submit,
		getActiveTurn,
		cancelActiveTurn,
		flush: () => persistence.flush(),
		dispose,
	};
}
