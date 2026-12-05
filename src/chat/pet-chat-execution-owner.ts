import type { AiChatEvent, AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiSettingsSnapshot, AiSettingsStore } from '../ai/ai-settings-store';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { createAssistantAppToolExecutor } from '../assistant/assistant-app-tools';
import {
	createTauriAssistantClient,
	isAssistantDesktopAvailable,
	type AssistantAppToolClient,
	type AssistantClient,
	type AssistantTaskStatus,
} from '../assistant/assistant-client';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { openPetAssistantSpaceWindow, type PetAssistantSpaceIdentity } from '../shell/pet-assistant-space-window';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import type { ChatAttachmentStorageDriver } from './chat-attachment-storage';
import type { ConversationStore } from './conversation-store';
import type { ConversationTitleGenerator } from './conversation-title-generator';
import {
	persistEmotionSuggestionActionEvent,
	persistPetActionSuggestionActionEvent,
} from './pet-chat-action-event-persistence';
import { createPetChatAssistantController } from './pet-chat-assistant-controller';
import { createPetChatDraftStateStore } from './pet-chat-draft-state';
import {
	createPetChatFeedbackPresentation,
	type PetChatFeedbackSurface,
} from './pet-chat-feedback-presentation';
import {
	createAiChatRoundTraceId,
	defaultAiChatTraceStore,
	type AiChatTraceStore,
	type AppendAiChatTraceInput,
} from './pet-chat-observability';
import {
	createChatLifecycleTraceInput,
	createPresenceFeedbackFailedTraceInput,
	createPresenceFeedbackIgnoredTraceInput,
	createPresenceFeedbackSignalTraceInput,
} from './pet-chat-lifecycle-events';
import {
	createPetChatPersistenceController,
	type PetChatPersistenceController,
} from './pet-chat-persistence-controller';
import {
	createAiChatPresenceFeedbackRouterState,
	routeAiChatPresenceFeedbackEvent,
	type AiChatPresenceFeedbackSignal,
} from './pet-chat-presence-feedback-router';
import type { PetChatTurnSettledPayload } from './pet-quick-turn-events';
import {
	createPetChatReplyController,
	type PetChatReplyController,
	type PetChatReplyControllerEffect,
	type PetChatResponder,
	type PetChatResponderFactory,
} from './pet-chat-reply-controller';
import { getIdleRuntimeStatus, type PetChatRuntimeStatus } from './pet-chat-runtime-status';
import type { PetChatMessage, PetChatSession } from './pet-chat-session-state';
import { queueConversationTitleTask } from './pet-chat-title-task';
import type { HostedChatClient, HostedTurn } from './hosted-chat';
import { isHostedStageTurn } from './pet-chat-hosted-turns';

export interface PetChatExecutionOwnerViewHooks {
	getRespond?: () => PetChatResponder | undefined;
	getCreateResponder?: () => PetChatResponderFactory | undefined;
	getAiSettings: () => AiSettingsSnapshot | undefined;
	resolveAttachmentProjection?: (aiSettings: AiSettingsSnapshot) => 'pixels' | 'reference';
	getTitleGenerator?: () => ConversationTitleGenerator | undefined;
	getIdleRuntimeStatusForSession: (sessionId: string) => PetChatRuntimeStatus;
	getCompanionSuiteId: () => string | undefined;
	render: (options?: { preserveMessageScroll?: boolean }) => void;
	renderStreamingMessage: (session: PetChatSession, message: PetChatMessage) => void;
	cancelScheduledStreamingRender: (sessionId?: string) => void;
	syncContextBudgetFeedback: (sessionId: string) => void;
	syncSessionRowStatusesInDom: () => void;
	onRuntimeStatusUpdated: (sessionId: string, status: PetChatRuntimeStatus) => void;
	onWriteFailure: (sessionId: string | undefined) => void;
	dispatchStagePresence: (signal: AiChatPresenceFeedbackSignal) => Promise<void>;
	dispatchStageAction: (event: AiPetActionSuggestedEvent) => Promise<void>;
	onAssistantStatusChange: (status: AssistantTaskStatus | undefined) => void;
	onAssistantResourceSelected: (path: string) => void;
	getCredentialLabelForRef?: (credentialRef: string) => string | undefined;
	getNavigatorLocks?: () => LockManager | undefined;
}

export interface CreatePetChatExecutionOwnerOptions {
	hostedChat?: HostedChatClient;
	assistantClient?: AssistantClient;
	onOpenAssistantSpace?: (identity: PetAssistantSpaceIdentity) => Promise<void>;
	aiSettingsStore?: AiSettingsStore;
	companionIdentity?: { suiteId?: string; name?: string };
	onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
	onPetActionSuggested?: (event: AiPetActionSuggestedEvent) => void | Promise<void>;
	onPresenceFeedback?: (event: AiChatPresenceFeedbackSignal) => void | Promise<void>;
	conversationStore?: ConversationStore;
	titleGenerator?: ConversationTitleGenerator;
	attachmentStorage?: ChatAttachmentStorageDriver;
	traceStore?: AiChatTraceStore;
	petPreferencesOperations?: PetPreferencesOperations;
	petPreferencesRepositoryService?: PetPreferencesRepositoryService;
	installedAssetRegistry?: InstalledAssetRegistry;
	/**
	 * ZP-2026-0194: a completed turn whose final reply is persisted while the
	 * full chat window is collapsed. Delivered once that session's write queue
	 * drained successfully; the receiver decides whether a desktop can show it.
	 */
	onTurnSettled?: (payload: PetChatTurnSettledPayload) => Promise<unknown> | void;
}

export interface PetChatExecutionOwner {
	readonly sessions: PetChatSession[];
	readonly thinkingSessionIds: Set<string>;
	readonly sessionRuntimeStatuses: Map<string, PetChatRuntimeStatus>;
	readonly presenceFeedbackStates: Map<string, ReturnType<typeof createAiChatPresenceFeedbackRouterState>>;
	readonly feedbackPresentations: Map<string, ReturnType<typeof createPetChatFeedbackPresentation>>;
	readonly unreadCompletedSessions: Set<string>;
	readonly sessionTerminalStatuses: Map<string, 'failed' | 'interrupted'>;
	readonly assistantConversationStatuses: Map<string, AssistantTaskStatus>;
	readonly workRequests: Map<string, string>;
	readonly failedPersistenceSessions: Set<string | undefined>;
	readonly draftState: ReturnType<typeof createPetChatDraftStateStore>;
	readonly traceStore: AiChatTraceStore;
	readonly replyController: PetChatReplyController;
	readonly assistant: ReturnType<typeof createPetChatAssistantController>;
	getPersistence(): PetChatPersistenceController;
	getConversationStore(): ConversationStore | undefined;
	getActiveSessionId(): string;
	setActiveSessionId(sessionId: string): void;
	getHasHydratedHistory(): boolean;
	setHasHydratedHistory(hydrated: boolean): void;
	getIsWindowHidden(): boolean;
	setWindowHidden(hidden: boolean): void;
	isSessionThinking(sessionId?: string): boolean;
	setSessionThinking(sessionId: string, isThinking: boolean): void;
	hasActiveExecutions(): boolean;
	getSessionById(sessionId: string | undefined): PetChatSession | undefined;
	feedbackPresentationFor(sessionId: string): ReturnType<typeof createPetChatFeedbackPresentation>;
	syncFeedbackPresentationSurfaces(): void;
	routePresenceFeedback(event: AiChatEvent): void;
	appendTrace(input: AppendAiChatTraceInput): void;
	traceChatLifecycleEvent(event: AiChatEvent): void;
	applyReplyControllerEffects(session: PetChatSession, effects: readonly PetChatReplyControllerEffect[]): void;
	runConversationTitleTask(sessionId: string, assistantMessageId: string): void;
	finishStreamingMessage(session: PetChatSession, messageId: string): void;
	resetRuntimeStatus(sessionId?: string): PetChatRuntimeStatus;
	cleanupSessionState(sessionId: string): void;
	resetForSuiteSwitch(): void;
	setHostedTurns(turns: readonly HostedTurn[]): void;
	updateDependencies(next: {
		conversationStore?: ConversationStore;
		attachmentStorage?: ChatAttachmentStorageDriver;
		titleGenerator?: ConversationTitleGenerator;
		aiSettingsStore?: AiSettingsStore;
	}): void;
	attachView(hooks: PetChatExecutionOwnerViewHooks): object;
	detachView(viewToken: object): void;
	isDisposed(): boolean;
	dispose(): void;
}

/**
 * Owns conversation execution state (active turns, streaming persistence,
 * unread/terminal markers, presence routers/presentations, and assistant task
 * observation) independently of any single mounted chat view/controller
 * instance (ZP-2026-0193). Unmounting or remounting a view detaches DOM hooks
 * without cancelling active turns; only explicit stop, suite switch, or host
 * unload/exit disposes the owner.
 */
export function createPetChatExecutionOwner(
	options: CreatePetChatExecutionOwnerOptions = {},
): PetChatExecutionOwner {
	const sessions: PetChatSession[] = [];
	const thinkingSessionIds = new Set<string>();
	const releaseBackgroundLocks = new Map<string, () => void>();
	const sessionRuntimeStatuses = new Map<string, PetChatRuntimeStatus>();
	const presenceFeedbackStates = new Map<string, ReturnType<typeof createAiChatPresenceFeedbackRouterState>>();
	const feedbackPresentations = new Map<string, ReturnType<typeof createPetChatFeedbackPresentation>>();
	const unreadCompletedSessions = new Set<string>();
	const sessionTerminalStatuses = new Map<string, 'failed' | 'interrupted'>();
	const assistantConversationStatuses = new Map<string, AssistantTaskStatus>();
	const workRequests = new Map<string, string>();
	const failedPersistenceSessions = new Set<string | undefined>();
	const draftState = createPetChatDraftStateStore();
	const tracedTextDeltaRounds = new Set<string>();
	const traceStore = options.traceStore ?? defaultAiChatTraceStore;

	let activeSessionId = '';
	let hasHydratedHistory = false;
	let isWindowHidden = false;
	let disposed = false;
	let activeViewToken: object | undefined;
	let viewHooks: PetChatExecutionOwnerViewHooks | undefined;
	let conversationStore = options.conversationStore;
	let attachmentStorage = options.attachmentStorage;
	let titleGenerator = options.titleGenerator;
	let aiSettingsStore = options.aiSettingsStore;
	let lastSuiteId = options.companionIdentity?.suiteId;
	let assistantWorkspacePath: string | undefined;
	let hostedTurns = new Map<string, HostedTurn>();

	function getSessionById(sessionId: string | undefined): PetChatSession | undefined {
		return sessionId ? sessions.find((session) => session.id === sessionId) : undefined;
	}

	function createMessageId(): string {
		return `message-${crypto.randomUUID()}`;
	}

	function createPersistenceInstance(): PetChatPersistenceController {
		return createPetChatPersistenceController({
			conversationStore,
			attachmentStorage,
			getSessionById,
			onWriteFailure: (sessionId) => {
				failedPersistenceSessions.add(sessionId);
				recordRendererDiagnostic({
					surface: 'chat',
					category: 'chat-persistence-write',
					severity: 'error',
					message: 'Conversation write failed; unsaved messages remain in the current window.',
				});
				if (!disposed) {
					viewHooks?.onWriteFailure(sessionId);
				}
			},
		});
	}

	let persistence = createPersistenceInstance();

	function getActionEventPersistence() {
		return {
			conversationStore,
			persistence,
			getSessionById,
		};
	}

	function isSessionThinking(sessionId = activeSessionId): boolean {
		return thinkingSessionIds.has(sessionId);
	}

	function setSessionThinking(sessionId: string, isThinking: boolean): void {
		if (isThinking && thinkingSessionIds.has(sessionId)) return;
		if (!isThinking && !thinkingSessionIds.delete(sessionId)) return;
		if (isThinking) {
			thinkingSessionIds.add(sessionId);
			if (!isAssistantDesktopAvailable()) return;
			const locks = viewHooks?.getNavigatorLocks?.()
				?? (typeof navigator !== 'undefined' ? navigator.locks : undefined);
			if (locks) {
				const held = new Promise<void>((resolve) => {
					releaseBackgroundLocks.set(sessionId, resolve);
				});
				void locks.request('z-pet-full-chat-turn', { mode: 'shared' }, () => held).catch(() => {});
			}
			return;
		}
		releaseBackgroundLocks.get(sessionId)?.();
		releaseBackgroundLocks.delete(sessionId);
	}

	const defaultIdleRuntimeStatus = getIdleRuntimeStatus({
		hasResponder: false,
		routeCapability: 'text-only',
	});

	function resetRuntimeStatus(sessionId = activeSessionId): PetChatRuntimeStatus {
		const status: PetChatRuntimeStatus = viewHooks?.getIdleRuntimeStatusForSession(sessionId) ?? defaultIdleRuntimeStatus;
		sessionRuntimeStatuses.set(sessionId, status);
		viewHooks?.onRuntimeStatusUpdated(sessionId, status);
		return status;
	}

	function surfaceForSession(sessionId: string): PetChatFeedbackSurface {
		if (isWindowHidden) return 'desktop';
		if (!viewHooks) return 'none';
		return sessionId === activeSessionId ? 'stage' : 'none';
	}

	function syncFeedbackPresentationSurfaces(): void {
		for (const [sessionId, presentation] of feedbackPresentations.entries()) {
			presentation.setSurface(surfaceForSession(sessionId));
		}
	}

	function feedbackPresentationFor(sessionId: string): ReturnType<typeof createPetChatFeedbackPresentation> {
		let presentation = feedbackPresentations.get(sessionId);
		if (!presentation) {
			presentation = createPetChatFeedbackPresentation({
				dispatchPresence: async (signal) => {
					if (viewHooks) {
						await viewHooks.dispatchStagePresence(signal);
						return;
					}
					await options.onPresenceFeedback?.(signal);
				},
				dispatchAction: async (event) => {
					if (viewHooks) {
						await viewHooks.dispatchStageAction(event);
						return;
					}
					await options.onPetActionSuggested?.(event);
				},
				dispatchDesktopPresence: async (signal) => {
					if (!isHostedStageTurn(signal.turnId)) await options.onPresenceFeedback?.(signal);
				},
				dispatchDesktopAction: async (event) => {
					if (!isHostedStageTurn(event.turnId)) await options.onPetActionSuggested?.(event);
				},
				onPresenceError: (signal, error) => appendTrace(createPresenceFeedbackFailedTraceInput(signal, error)),
				onActionError: () => {},
			});
			feedbackPresentations.set(sessionId, presentation);
			presentation.setSurface(surfaceForSession(sessionId));
		}
		return presentation;
	}

	function routePresenceFeedback(event: AiChatEvent): void {
		const sessionId = event.conversationId;
		const previous = presenceFeedbackStates.get(sessionId) ?? createAiChatPresenceFeedbackRouterState();
		const result = routeAiChatPresenceFeedbackEvent(event, previous);
		if (result.state !== previous) {
			if (event.type === 'chat-started' || event.type === 'chat-completed' || event.type === 'chat-cancelled' || event.type === 'chat-failed') {
				feedbackPresentationFor(sessionId).setApprovalWaiting(false);
			}
			if (event.type === 'chat-started') feedbackPresentationFor(sessionId).interrupt('superseded');
			if (event.type === 'chat-failed') feedbackPresentationFor(sessionId).interrupt('failed');
			if (event.type === 'chat-cancelled') feedbackPresentationFor(sessionId).interrupt('cancelled');
		}
		presenceFeedbackStates.set(sessionId, result.state);

		if (result.signals.length === 0 && event.type !== 'chat-text-delta') {
			appendTrace(createPresenceFeedbackIgnoredTraceInput(event));
		}

		for (const signal of result.signals) {
			appendTrace(createPresenceFeedbackSignalTraceInput(event, signal));
			const suiteId = signal.type === 'presence-ended' && signal.reason === 'superseded'
				? previous.activeRound?.suiteId
				: (result.state.activeRound ?? previous.activeRound)?.suiteId;
			feedbackPresentationFor(sessionId).enqueuePresence({ ...signal, suiteId });
		}

		for (const actionSuggestion of result.actionSuggestions) {
			feedbackPresentationFor(sessionId).enqueueAction(actionSuggestion);
		}
	}

	const assistantClient = options.assistantClient ?? (isAssistantDesktopAvailable() ? createTauriAssistantClient() : undefined);
	const appToolClient = assistantClient
		&& typeof (assistantClient as Partial<AssistantAppToolClient>).resolveAppTool === 'function'
		&& typeof (assistantClient as Partial<AssistantAppToolClient>).deliverInboxPayload === 'function'
		&& typeof (assistantClient as Partial<AssistantAppToolClient>).writeInboxStatus === 'function'
		? (assistantClient as AssistantAppToolClient)
		: undefined;
	const appToolsExecutor = appToolClient && options.petPreferencesOperations && options.petPreferencesRepositoryService
		? createAssistantAppToolExecutor({
			client: appToolClient,
			aiSettingsStore,
			preferencesService: options.petPreferencesRepositoryService,
			preferencesOperations: options.petPreferencesOperations,
			installedAssetRegistry: options.installedAssetRegistry,
			getSuiteId: () => viewHooks?.getCompanionSuiteId() ?? lastSuiteId,
			getWorkspacePath: () => assistantWorkspacePath,
		})
		: undefined;

	const assistant = createPetChatAssistantController({
		client: assistantClient,
		suiteId: options.companionIdentity?.suiteId,
		companionName: options.companionIdentity?.name ?? '小Z',
		onOpenSpace: options.onOpenAssistantSpace ?? openPetAssistantSpaceWindow,
		onResourceSelected: (path) => {
			viewHooks?.onAssistantResourceSelected(path);
		},
		appTools: appToolsExecutor,
		resolveHostedApproval: options.hostedChat && (async (task, approvalId, allow) => {
			const turn = hostedTurns.get(task.id);
			if (!turn || turn.approvalId !== approvalId || turn.target.attemptId !== task.attemptId) {
				throw new Error('hosted-approval-stale');
			}
			await options.hostedChat!.resolveApproval(turn.target, task.id, approvalId, allow);
		}),
		hostedApprovalId: (taskId) => hostedTurns.get(taskId)?.approvalId ?? undefined,
		hostedRequestId: (taskId) => hostedTurns.get(taskId)?.hostRequest?.id,
		credentialLabelForRef: (credentialRef) => {
			const fromView = viewHooks?.getCredentialLabelForRef?.(credentialRef);
			if (fromView !== undefined) return fromView;
			const configuration = aiSettingsStore?.getConfigurations().find((item) => item.credentialRef === credentialRef);
			return configuration ? `${configuration.serviceName} · ${configuration.providerId}` : undefined;
		},
		onWorkspacePath: (path) => {
			assistantWorkspacePath = path;
		},
		onStatusChange: (status) => {
			viewHooks?.onAssistantStatusChange(status);
			const round = presenceFeedbackStates.get(activeSessionId)?.activeRound;
			feedbackPresentationFor(activeSessionId).setApprovalWaiting(
				(status === 'waiting-approval' || status === 'waiting-host') && Boolean(round) && !isHostedStageTurn(round?.turnId),
				round?.activePresence
					? {
						type: 'presence-started',
						slot: round.activePresence,
						conversationId: round.conversationId,
						messageId: round.messageId,
						suiteId: round.suiteId,
						...(round.turnId === undefined ? {} : { turnId: round.turnId }),
					}
					: undefined,
			);
		},
		onConversationStatusesChange: (statuses) => {
			assistantConversationStatuses.clear();
			for (const [id, status] of statuses.entries()) {
				assistantConversationStatuses.set(id, status);
			}
			const sessionIds = new Set<string>([...presenceFeedbackStates.keys(), ...assistantConversationStatuses.keys()]);
			for (const sessionId of sessionIds) {
				const status = assistantConversationStatuses.get(sessionId);
				const round = presenceFeedbackStates.get(sessionId)?.activeRound;
				feedbackPresentationFor(sessionId).setApprovalWaiting(
					(status === 'waiting-approval' || status === 'waiting-host') && Boolean(round) && !isHostedStageTurn(round?.turnId),
					round?.activePresence
						? {
							type: 'presence-started',
							slot: round.activePresence,
							conversationId: round.conversationId,
							messageId: round.messageId,
							suiteId: round.suiteId,
							...(round.turnId === undefined ? {} : { turnId: round.turnId }),
						}
						: undefined,
				);
			}
			if (!disposed) {
				viewHooks?.syncSessionRowStatusesInDom();
			}
		},
	});

	function appendTrace(input: AppendAiChatTraceInput): void {
		if (
			input.step === 'runner-dispatch'
			&& typeof input.payloadSummary?.requestId === 'string'
			&& input.conversationId
			&& input.messageId
		) {
			workRequests.set(`${input.conversationId}/${input.messageId}`, input.payloadSummary.requestId);
			assistant.registerRequest(input.payloadSummary.requestId, {
				conversationId: input.conversationId,
				messageId: input.messageId,
			});
		}
		try {
			traceStore.append(input);
		} catch {
			// Observability must never break chat or pet action delivery.
		}
	}

	function traceChatLifecycleEvent(event: AiChatEvent): void {
		const input = createChatLifecycleTraceInput(event);
		if (event.type === 'chat-text-delta') {
			if (tracedTextDeltaRounds.has(input.traceId)) return;
			tracedTextDeltaRounds.add(input.traceId);
		}
		appendTrace(input);
		if (event.type === 'chat-completed' || event.type === 'chat-failed' || event.type === 'chat-cancelled') {
			tracedTextDeltaRounds.delete(input.traceId);
		}
	}

	function runConversationTitleTask(sessionId: string, assistantMessageId: string): void {
		const activeTitleGenerator = viewHooks?.getTitleGenerator?.() ?? titleGenerator;
		queueConversationTitleTask({
			sessionId,
			assistantMessageId,
			titleGenerator: activeTitleGenerator,
			getSessionById,
			persistGeneratedTitle: (input) => {
				persistence.persistGeneratedSessionTitle(input);
			},
			persistTitleGenerationFailure: (input) => {
				persistence.persistSessionTitleGenerationFailure(input);
			},
			onTitleChanged: () => {
				if (!disposed) viewHooks?.render();
			},
		});
	}

	function applyReplyControllerEffects(
		session: PetChatSession,
		effects: readonly PetChatReplyControllerEffect[],
	): void {
		for (const effect of effects) {
			if (effect.type === 'append-message') {
				const messageIndex = session.messages.indexOf(effect.message);
				const userId = session.messages.slice(0, messageIndex).reverse().find((message) => message.role === 'user')?.id;
				const workRequestId = workRequests.get(`${session.id}/${userId}`);
				if (workRequestId || (session.historyRevision ?? 0) > 0) {
					effect.message.metadata = { ...effect.message.metadata, workRequestId: workRequestId ?? 'none' };
				}
				persistence.persistMessageAppended(session, effect.message);
				continue;
			}

			if (effect.type === 'update-message-content') {
				const messageIndex = session.messages.indexOf(effect.message);
				const userId = session.messages.slice(0, messageIndex).reverse().find((message) => message.role === 'user')?.id;
				const workRequestId = workRequests.get(`${session.id}/${userId}`);
				if (workRequestId) effect.message.metadata = { ...effect.message.metadata, workRequestId };
				persistence.persistMessageContent(session, effect.message, {
					immediate: effect.message.metadata?.status !== 'streaming',
				});
				continue;
			}

			if (effect.type === 'persist-emotion-suggestion') {
				persistEmotionSuggestionActionEvent(getActionEventPersistence(), {
					session,
					event: effect.event,
					assistantMessage: effect.assistantMessage,
				});
				continue;
			}

			if (effect.type === 'notify-emotion-suggestion') {
				options.onPetEmotionSuggested?.(effect.event);
				continue;
			}

			if (effect.type === 'persist-action-suggestion') {
				persistPetActionSuggestionActionEvent(getActionEventPersistence(), {
					session,
					event: effect.event,
					assistantMessage: effect.assistantMessage,
				});
				continue;
			}

			runConversationTitleTask(effect.sessionId, effect.assistantMessageId);
		}
	}

	function finishStreamingMessage(session: PetChatSession, messageId: string): void {
		viewHooks?.cancelScheduledStreamingRender(session.id);
		tracedTextDeltaRounds.delete(createAiChatRoundTraceId(session.id, messageId));
		void persistence.flush().catch(() => undefined);
	}

	/** A reply counts as read only while the visible window is showing its session. */
	function isSessionBeingViewed(sessionId: string): boolean {
		return !isWindowHidden && viewHooks !== undefined && sessionId === activeSessionId;
	}

	/** Entering the visible session reads it, including a reopen that restores the same selection. */
	function markActiveSessionRead(): void {
		if (unreadCompletedSessions.delete(activeSessionId)) {
			viewHooks?.syncSessionRowStatusesInDom();
		}
	}

	function notifyCollapsedTurn(session: PetChatSession, userMessageId: string, assistantMessage: PetChatMessage): void {
		const notify = options.onTurnSettled;
		// The desktop bubble is a projection of chat history, so only a persisted turn notifies.
		if (!notify || !conversationStore) return;
		const settled: Omit<PetChatTurnSettledPayload, 'suiteId' | 'settledAt'> = {
			sessionId: session.id,
			userMessageId,
			assistantMessageId: assistantMessage.id,
			outcome: 'completed',
			summaryText: assistantMessage.text,
		};
		// The terminal effect only queued the final write. Wait until this
		// session's queue drained, then re-check the window and the suite that
		// may have changed while the write was in flight.
		void persistence.flush(session.id)
			.then(() => {
				if (disposed || !isWindowHidden || getSessionById(session.id) !== session) return;
				const suiteId = viewHooks?.getCompanionSuiteId() ?? lastSuiteId;
				if (session.suiteId !== undefined && session.suiteId !== suiteId) return;
				return notify({ ...settled, suiteId: session.suiteId ?? suiteId, settledAt: Date.now() });
			})
			.catch(() => {
				// A failed write keeps the existing save-error handling and never becomes a success bubble.
			});
	}

	const replyController = createPetChatReplyController({
		getRespond: () => viewHooks?.getRespond?.(),
		getCreateResponder: () => viewHooks?.getCreateResponder?.(),
		getAiSettings: () => viewHooks?.getAiSettings(),
		resolveAttachmentProjection: (settings) => viewHooks?.resolveAttachmentProjection?.(settings) ?? 'pixels',
		getSessionById,
		createMessageId,
		getRuntimeStatus: (sessionId) =>
			sessionRuntimeStatuses.get(sessionId ?? activeSessionId)
			?? viewHooks?.getIdleRuntimeStatusForSession(sessionId ?? activeSessionId)
			?? defaultIdleRuntimeStatus,
		setRuntimeStatus: (status, sessionId) => {
			const targetSessionId = sessionId ?? activeSessionId;
			sessionRuntimeStatuses.set(targetSessionId, status);
			viewHooks?.onRuntimeStatusUpdated(targetSessionId, status);
		},
		setSessionThinking,
		hasTitleGenerator: () => Boolean(viewHooks?.getTitleGenerator?.() ?? titleGenerator),
		resetRuntimeStatus,
		traceChatLifecycleEvent,
		routePresenceFeedback,
		appendTrace,
		applyEffects: applyReplyControllerEffects,
		prepareReply: (session) => persistence.flush(session.id),
		renderStreamingMessage: (session, message) => {
			viewHooks?.renderStreamingMessage(session, message);
		},
		finishStreamingMessage,
		onContextBudget: (session, messageId, budget) => {
			const message = session.messages.find((candidate) => candidate.id === messageId && candidate.role === 'user');
			if (!message || message.metadata?.contextBudget === budget) return;
			if (budget === 'full' && !message.metadata?.contextBudget) return;
			message.metadata = { ...message.metadata, contextBudget: budget };
			persistence.persistMessageContent(session, message, { immediate: true });
			if (activeSessionId === session.id) viewHooks?.syncContextBudgetFeedback(session.id);
		},
		onReplyTerminal: (session, outcome, reason, assistantMessage, userMessageId) => {
			if (outcome === 'completed') {
				sessionTerminalStatuses.delete(session.id);
				// A collapsed window leaves its session unread, including the one selected before closing.
				if (!isSessionBeingViewed(session.id)) {
					unreadCompletedSessions.add(session.id);
				}
				// The collapsed window offers the reply on the desktop instead.
				if (isWindowHidden && userMessageId && assistantMessage?.text.trim()) {
					notifyCollapsedTurn(session, userMessageId, assistantMessage);
				}
			} else if (outcome === 'failed') {
				unreadCompletedSessions.delete(session.id);
				sessionTerminalStatuses.set(session.id, 'failed');
			} else if (outcome === 'cancelled') {
				unreadCompletedSessions.delete(session.id);
				if (reason && reason !== 'user-stop') {
					sessionTerminalStatuses.set(session.id, 'interrupted');
				} else {
					sessionTerminalStatuses.delete(session.id);
				}
			}
			if (!disposed) {
				viewHooks?.render({ preserveMessageScroll: true });
			}
		},
		render: () => {
			if (!disposed) viewHooks?.render();
		},
	});

	function cleanupSessionState(sessionId: string): void {
		viewHooks?.cancelScheduledStreamingRender(sessionId);
		feedbackPresentations.get(sessionId)?.dispose();
		feedbackPresentations.delete(sessionId);
		presenceFeedbackStates.delete(sessionId);
		sessionRuntimeStatuses.delete(sessionId);
		failedPersistenceSessions.delete(sessionId);
		unreadCompletedSessions.delete(sessionId);
		sessionTerminalStatuses.delete(sessionId);
		assistantConversationStatuses.delete(sessionId);
	}

	function resetForSuiteSwitch(): void {
		for (const presentation of feedbackPresentations.values()) {
			presentation.interrupt('superseded');
		}
		unreadCompletedSessions.clear();
		sessionTerminalStatuses.clear();
		assistantConversationStatuses.clear();
	}

	return {
		sessions,
		thinkingSessionIds,
		sessionRuntimeStatuses,
		presenceFeedbackStates,
		feedbackPresentations,
		unreadCompletedSessions,
		sessionTerminalStatuses,
		assistantConversationStatuses,
		workRequests,
		failedPersistenceSessions,
		draftState,
		traceStore,
		replyController,
		assistant,
		getPersistence: () => persistence,
		getConversationStore: () => conversationStore,
		getActiveSessionId: () => activeSessionId,
		setActiveSessionId: (sessionId) => {
			activeSessionId = sessionId;
		},
		getHasHydratedHistory: () => hasHydratedHistory,
		setHasHydratedHistory: (hydrated) => {
			hasHydratedHistory = hydrated;
		},
		getIsWindowHidden: () => isWindowHidden,
		setWindowHidden: (hidden) => {
			isWindowHidden = hidden;
			if (!hidden) markActiveSessionRead();
			syncFeedbackPresentationSurfaces();
		},
		isSessionThinking,
		setSessionThinking,
		hasActiveExecutions: () => thinkingSessionIds.size > 0,
		getSessionById,
		feedbackPresentationFor,
		syncFeedbackPresentationSurfaces,
		routePresenceFeedback,
		appendTrace,
		traceChatLifecycleEvent,
		applyReplyControllerEffects,
		runConversationTitleTask,
		finishStreamingMessage,
		resetRuntimeStatus,
		cleanupSessionState,
		resetForSuiteSwitch,
		setHostedTurns(turns) {
			hostedTurns = new Map(turns.flatMap((turn) => turn.taskId ? [[turn.taskId, turn]] : []));
		},
		updateDependencies(next) {
			if ('aiSettingsStore' in next) aiSettingsStore = next.aiSettingsStore;
			if ('titleGenerator' in next) titleGenerator = next.titleGenerator;
			if ('attachmentStorage' in next) attachmentStorage = next.attachmentStorage;
			if ('conversationStore' in next && next.conversationStore !== conversationStore) {
				conversationStore = next.conversationStore;
				persistence = createPersistenceInstance();
				hasHydratedHistory = false;
			}
		},
		attachView(hooks) {
			const token = {};
			activeViewToken = token;
			viewHooks = hooks;
			const suiteId = hooks.getCompanionSuiteId();
			if (suiteId !== undefined) lastSuiteId = suiteId;
			if (!isWindowHidden) markActiveSessionRead();
			syncFeedbackPresentationSurfaces();
			return token;
		},
		detachView(viewToken) {
			if (activeViewToken !== viewToken) return;
			activeViewToken = undefined;
			viewHooks = undefined;
			assistant.detach();
			syncFeedbackPresentationSurfaces();
		},
		isDisposed: () => disposed,
		dispose() {
			if (disposed) return;
			disposed = true;
			activeViewToken = undefined;
			viewHooks = undefined;
			replyController.dispose();
			assistant.dispose();
			for (const presentation of feedbackPresentations.values()) presentation.dispose();
			feedbackPresentations.clear();
			for (const release of releaseBackgroundLocks.values()) release();
			releaseBackgroundLocks.clear();
			thinkingSessionIds.clear();
			void persistence.flush().catch(() => undefined);
			traceStore.flush();
		},
	};
}
