import {
	listenToPetChatActionSuggestions,
	listenToPetChatPresenceFeedback,
} from "../chat/pet-chat-action-events";
import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import { PET_CHAT_WINDOW_LABEL, type PetChatTransportReceipt } from "../chat/pet-chat-action-transport";
import {
	dispatchPetChatActionSuggestedToRuntime,
	dispatchPetChatPresenceFeedbackToRuntime,
	type PetChatPresenceFeedbackDispatchResult,
} from "../chat/pet-chat-action-runtime-adapter";
import {
	createAiChatRoundTraceId,
	defaultAiChatTraceStore,
	type AiChatTracePayloadSummary,
	type AiChatTraceStep,
	type AiChatTraceStore,
} from "../chat/pet-chat-observability";
import { getAiChatPresenceLeaseId, type AiChatPresenceFeedbackSignal } from "../chat/pet-chat-presence-feedback-router";
import {
	createAiChatThinkingPresenceVisibilityController,
	PET_CHAT_THINKING_MIN_VISIBLE_MS,
} from "../chat/pet-chat-thinking-presence-visibility";
import {
	PET_PRESENCE_HEARTBEAT_INTERVAL_MS,
	type PetRuntimeActionGroupMode,
	type PetRuntimeAvailableActionGroupMode,
	type PetRuntimeCommand,
	type PetRuntimeCommandResult,
	type PetRuntimeTriggerBindingTarget,
	type PetRuntimeTriggerBindings,
} from "../runtime/pet-runtime-contract";
import { getPetActionCapability } from "../suite/pet-action-capability-registry";
import { PET_QUICK_INPUT_WINDOW_LABEL } from "../shell/pet-quick-input-window";
import type {
	PetQuickReplyExpressionDispatchOutcome,
	PetQuickReplyExpressionIdentity,
	PetQuickReplyExpressionLifecycle,
	PetQuickReplyPoseRequest,
} from "./quick-reply-expression-lifecycle";
import type { PetRuntimeSpeechPoseConfig } from "../runtime/pet-runtime-projection";

const ASSISTANT_EMOJI_ACTION_COOLDOWN_MS = 3_000;

type PlayActionGroupCommand = Extract<
	PetRuntimeCommand,
	{ type: "play-action-group" }
>;
type StopActionGroupCommand = Extract<
	PetRuntimeCommand,
	{ type: "stop-action-group" }
>;
type PresenceActionGroupCommand = PlayActionGroupCommand | StopActionGroupCommand
	| Extract<PetRuntimeCommand, { type: "renew-action-group-presence" }>
	| Extract<PetRuntimeCommand, { type: "request-free-activity" }>
	| Extract<PetRuntimeCommand, { type: "begin-speech-playback" | "end-speech-playback" }>;

/** Speaking candidates compiled from the active suite for quick replies (ZP-2026-0229). */
export type PetRuntimeSpeechPoseSource = PetRuntimeSpeechPoseConfig;

interface AttachPetChatActionRuntimeBridgeOptions {
	getAvailableActionTokens(): readonly PetRuntimeAvailableActionGroupMode[];
  getActiveSuiteId?(): string | undefined;
	getTriggerBindings(): PetRuntimeTriggerBindings;
	getSpeechPoseSource?(): PetRuntimeSpeechPoseSource | undefined;
	dispatchRuntimeCommand(
		command: PresenceActionGroupCommand,
	): Promise<void | PetRuntimeCommandResult>;
	isChatStageActive?: () => boolean;
	quickReplyExpressionLifecycle?: PetQuickReplyExpressionLifecycle;
	traceStore?: AiChatTraceStore;
}

export interface PetChatActionRuntimeBridge {
	projectHostedPresence(event: AiChatPresenceFeedbackSignal): void;
	projectHostedAction(event: AiPetActionSuggestedEvent, quickInput: boolean): void;
	beginHostedQuickExpression(identity: PetQuickReplyExpressionIdentity): void;
}

export function attachPetChatActionRuntimeBridge({
	getAvailableActionTokens,
	getActiveSuiteId,
	getTriggerBindings,
	getSpeechPoseSource,
	dispatchRuntimeCommand,
	isChatStageActive = () => false,
	quickReplyExpressionLifecycle,
	traceStore = defaultAiChatTraceStore,
}: AttachPetChatActionRuntimeBridgeOptions): PetChatActionRuntimeBridge {
	let lastAssistantEmojiActionAtMs: number | undefined;
	/** Reply that produced the last emoji expression; the cooldown only spans different replies. */
	let lastAssistantEmojiActionKey: string | undefined;
	let pendingPresenceRuntimeResult: PetRuntimeCommandResult | undefined;
	let scopedPresenceQueue = Promise.resolve();
	type ActivePresenceLeaseEntry = {
		leaseKey: string;
		event: Extract<AiChatPresenceFeedbackSignal, { type: "presence-started" }>;
		target: PetRuntimeTriggerBindingTarget;
		order: number;
	};
	const presenceLeases = new Map<string, ActivePresenceLeaseEntry>();
	let displayedPresenceLeaseKey: string | undefined;
	let presenceLeaseOrder = 0;
	// During a paragraph, presenceLeases continues to reflect live work. Its
	// winner is projected only at the next paragraph or on speech release.
	let speechPlaybackId: string | undefined;
	let heldPresence: { lease: ActivePresenceLeaseEntry; heartbeat: ReturnType<typeof setInterval> } | undefined;
	const payloadsTracedByTransportReceipt = new WeakSet<object>();

	function presenceSlotPriority(slot: AiChatPresenceFeedbackSignal["slot"]): number {
		return slot === "working" ? 2 : 1;
	}

	function isLeaseForActiveSuite(entry: ActivePresenceLeaseEntry): boolean {
		const activeSuiteId = getActiveSuiteId?.();
		return entry.event.suiteId === undefined || activeSuiteId === undefined || entry.event.suiteId === activeSuiteId;
	}

	function selectWinningPresenceLease(): ActivePresenceLeaseEntry | undefined {
		let winner: ActivePresenceLeaseEntry | undefined;
		for (const entry of presenceLeases.values()) {
			if (!isLeaseForActiveSuite(entry)) continue;
			if (!winner) {
				winner = entry;
				continue;
			}
			const entryPriority = presenceSlotPriority(entry.event.slot);
			const winnerPriority = presenceSlotPriority(winner.event.slot);
			if (entryPriority > winnerPriority) {
				winner = entry;
			} else if (entryPriority === winnerPriority) {
				if (entry.leaseKey === displayedPresenceLeaseKey) {
					winner = entry;
				} else if (winner.leaseKey !== displayedPresenceLeaseKey && entry.order > winner.order) {
					winner = entry;
				}
			}
		}
		return winner;
	}

	function appendTrace(input: {
		traceId: string;
		step: AiChatTraceStep;
		conversationId?: string;
		messageId?: string;
		payloadSummary?: AiChatTracePayloadSummary;
		result: "ok" | "ignored" | "rejected" | "failed";
		reason?: string;
	}): void {
		try {
			traceStore.append({
				...input,
				sourceWindow: "main",
			});
		} catch {
			// Diagnostics cannot be allowed to break the runtime bridge.
		}
	}

	function getPayloadString(value: unknown, key: string): string | undefined {
		return typeof value === "object" && value !== null && key in value && typeof value[key as keyof typeof value] === "string"
			? String(value[key as keyof typeof value])
			: undefined;
	}

	function summarizeActionEvent(event: unknown): {
		conversationId?: string;
		messageId?: string;
		payloadSummary: AiChatTracePayloadSummary;
	} {
		const conversationId = getPayloadString(event, "conversationId");
		const intent = typeof event === "object" && event !== null && "intent" in event ? event.intent : undefined;
		const intentRecord = typeof intent === "object" && intent !== null ? intent as Record<string, unknown> : undefined;

		return {
			conversationId,
			payloadSummary: {
				eventType: getPayloadString(event, "type") ?? "unknown",
				actionToken: typeof intentRecord?.actionToken === "string" ? intentRecord.actionToken : null,
				emotion: typeof intentRecord?.emotion === "string" ? intentRecord.emotion : null,
				fallbackEmotion: typeof intentRecord?.fallbackEmotion === "string" ? intentRecord.fallbackEmotion : null,
			},
		};
	}

	function summarizePresenceSignal(event: unknown): {
		conversationId?: string;
		messageId?: string;
		payloadSummary: AiChatTracePayloadSummary;
	} {
		const conversationId = getPayloadString(event, "conversationId");
		const messageId = getPayloadString(event, "messageId");

		return {
			conversationId,
			messageId,
			payloadSummary: {
				eventType: getPayloadString(event, "type") ?? "unknown",
				slot: getPayloadString(event, "slot") ?? null,
				reason: getPayloadString(event, "reason") ?? null,
			},
		};
	}

	function appendTransportReceiptTrace(
		receipt: PetChatTransportReceipt,
		summary: {
			conversationId?: string;
			messageId?: string;
			payloadSummary: AiChatTracePayloadSummary;
		},
	): void {
		if (typeof receipt.payload === "object" && receipt.payload !== null) {
			payloadsTracedByTransportReceipt.add(receipt.payload);
		}
		const traceId = createAiChatRoundTraceId(summary.conversationId, summary.messageId);
		appendTrace({
			traceId,
			step: "event-listen",
			conversationId: summary.conversationId,
			messageId: summary.messageId,
			payloadSummary: {
				...summary.payloadSummary,
				transportId: receipt.transportId ?? null,
				sourceWindow: receipt.sourceWindow ?? null,
				targetWindow: receipt.targetWindow ?? null,
				transportStatus: receipt.status,
			},
			result: receipt.status === "received"
				? "ok"
				: receipt.status === "duplicate"
					? "ignored"
					: "failed",
			reason: receipt.reason,
		});
	}

	function appendLegacyListenTraceIfNeeded(
		event: unknown,
		summary: {
			conversationId?: string;
			messageId?: string;
			payloadSummary: AiChatTracePayloadSummary;
		},
	): void {
		if (
			typeof event === "object"
			&& event !== null
			&& payloadsTracedByTransportReceipt.has(event)
		) {
			return;
		}

		appendTrace({
			traceId: createAiChatRoundTraceId(summary.conversationId, summary.messageId),
			step: "event-listen",
			conversationId: summary.conversationId,
			messageId: summary.messageId,
			payloadSummary: summary.payloadSummary,
			result: "ok",
		});
	}

	function isRuntimeCommandResult(
		value: void | PetRuntimeCommandResult,
	): value is PetRuntimeCommandResult {
		return typeof value === "object" && value !== null && "status" in value;
	}

	function summarizeRuntimeCommandResult(
		result: PetRuntimeCommandResult,
	): AiChatTracePayloadSummary {
		return {
			status: result.status,
			mode: result.mode,
			actionToken: result.actionToken ?? null,
			actionGroupId: result.actionGroupId ?? null,
			snapshotVisualSlot: result.snapshot?.visualSlot ?? null,
		};
	}

	function summarizeRenderSnapshot(
		result: PetRuntimeCommandResult,
	): AiChatTracePayloadSummary | undefined {
		const snapshot = result.snapshot;

		if (!snapshot) {
			return undefined;
		}

		return {
			mode: snapshot.mode,
			visualSlot: snapshot.visualSlot,
			actionToken: snapshot.actionToken ?? null,
			actionGroupId: snapshot.actionGroupId ?? null,
			appliedActionId: snapshot.appliedActionId ?? null,
			assetKey: snapshot.assetKey ?? null,
			assetSrcKind: snapshot.assetSrcKind ?? null,
		};
	}

	function appendRuntimeResultTrace(input: {
		traceId: string;
		conversationId?: string;
		messageId?: string;
		runtimeResult: PetRuntimeCommandResult | undefined;
	}): void {
		const { runtimeResult } = input;

		if (!runtimeResult) {
			return;
		}

		appendTrace({
			traceId: input.traceId,
			step: "runtime-command",
			conversationId: input.conversationId,
			messageId: input.messageId,
			payloadSummary: summarizeRuntimeCommandResult(runtimeResult),
			result:
				runtimeResult.status === "accepted"
					? "ok"
					: runtimeResult.status === "ignored"
						? "ignored"
						: "failed",
			reason: "reason" in runtimeResult ? runtimeResult.reason : undefined,
		});

		appendTrace({
			traceId: input.traceId,
			step: "render-snapshot",
			conversationId: input.conversationId,
			messageId: input.messageId,
			payloadSummary: summarizeRenderSnapshot(runtimeResult),
			result:
				runtimeResult.status === "accepted"
					? "ok"
					: runtimeResult.status === "ignored"
						? "ignored"
						: "failed",
			reason: "reason" in runtimeResult ? runtimeResult.reason : undefined,
		});
	}

	const dispatchToRuntime = (
		signal: AiChatPresenceFeedbackSignal,
		presenceEndTarget?: PetRuntimeTriggerBindingTarget,
		onStarted?: (target: PetRuntimeTriggerBindingTarget) => void,
	) => dispatchPetChatPresenceFeedbackToRuntime(signal, {
		availableActionTokens: getAvailableActionTokens(),
		triggerBindings: getTriggerBindings(),
		...(presenceEndTarget ? { presenceEndTarget } : {}),
		...(onStarted ? { onPresenceStarted: onStarted } : {}),
		async dispatchRuntimeCommand(command) {
			const dispatchResult = await dispatchRuntimeCommand(command);
			if (isRuntimeCommandResult(dispatchResult)) {
				pendingPresenceRuntimeResult = dispatchResult;
			}
			return dispatchResult;
		},
	});

	async function dispatchPresenceSignal(event: AiChatPresenceFeedbackSignal) {
		pendingPresenceRuntimeResult = undefined;
		const leaseKey = getAiChatPresenceLeaseId(event);
		const activeSuiteId = getActiveSuiteId?.();
		if (event.suiteId !== undefined && event.suiteId !== activeSuiteId
			&& (event.type !== "presence-ended" || !presenceLeases.has(leaseKey))) {
			return { status: "ignored", reason: "suite-mismatch" } as const;
		}
		if (event.type === "presence-started") {
			const triggerToken = event.slot === "thinking" ? "ai.presence.thinking" : "ai.presence.working";
			const target = getTriggerBindings()?.[triggerToken];
			const displayed = displayedPresenceLeaseKey ? presenceLeases.get(displayedPresenceLeaseKey) : undefined;
			if (
				target
				&& getAvailableActionTokens().includes(target.actionToken)
				&& (speechPlaybackId || (displayed
					&& displayed.leaseKey !== leaseKey
					&& isLeaseForActiveSuite(displayed)
					&& presenceSlotPriority(displayed.event.slot) >= presenceSlotPriority(event.slot)))
			) {
				presenceLeases.set(leaseKey, { leaseKey, event, target, order: ++presenceLeaseOrder });
				return { status: "accepted", slot: event.slot, reason: "trigger-bound" } as const;
			}
			let startedTarget: PetRuntimeTriggerBindingTarget | undefined;
			const result = await dispatchToRuntime(event, undefined, (resolved) => {
				startedTarget = resolved;
			});
			if (result.status === "accepted" && startedTarget) {
				presenceLeases.set(leaseKey, { leaseKey, event, target: startedTarget, order: ++presenceLeaseOrder });
				displayedPresenceLeaseKey = leaseKey;
			}
			return result;
		}

		if (event.type === "presence-renewed") {
			const owned = presenceLeases.get(leaseKey);
			if (owned && displayedPresenceLeaseKey && displayedPresenceLeaseKey !== leaseKey) {
				const displayed = presenceLeases.get(displayedPresenceLeaseKey);
				if (displayed && isLeaseForActiveSuite(displayed)) {
					return dispatchToRuntime(
						{ ...displayed.event, type: "presence-renewed" },
						displayed.target,
					);
				}
			}
			return dispatchToRuntime(event, owned?.target);
		}

		// presence-ended
		const removed = presenceLeases.get(leaseKey);
		presenceLeases.delete(leaseKey);
		const removedFromOtherSuite = Boolean(
			removed?.event.suiteId !== undefined
			&& activeSuiteId !== undefined
			&& removed.event.suiteId !== activeSuiteId,
		);
		if (displayedPresenceLeaseKey !== leaseKey) {
			if (removed && !removedFromOtherSuite) {
				return { status: "accepted", slot: event.slot, reason: "presence-ended" } as const;
			}
			return dispatchToRuntime(event, removed?.target);
		}

		if (speechPlaybackId && removed && !removedFromOtherSuite) {
			// The host has stopped renewing this lease, but a focused bubble may
			// stay up longer than the runtime watchdog.
			clearInterval(heldPresence?.heartbeat);
			heldPresence = {
				lease: removed,
				heartbeat: setInterval(() => {
					void dispatchToRuntime({ ...removed.event, type: "presence-renewed" }, removed.target)
						.catch(() => undefined);
				}, PET_PRESENCE_HEARTBEAT_INTERVAL_MS),
			};
			return { status: "accepted", slot: event.slot, reason: "presence-ended" } as const;
		}

		const nextWinner = selectWinningPresenceLease();
		if (nextWinner) {
			let promotedTarget: PetRuntimeTriggerBindingTarget | undefined;
			const promoted = await dispatchToRuntime(nextWinner.event, undefined, (resolved) => {
				promotedTarget = resolved;
			});
			if (promoted.status === "accepted") {
				if (promotedTarget) {
					nextWinner.target = promotedTarget;
				}
				displayedPresenceLeaseKey = nextWinner.leaseKey;
				return { status: "accepted", slot: event.slot, reason: "presence-ended" } as const;
			}
		}

		displayedPresenceLeaseKey = undefined;
		return dispatchToRuntime(event, removed?.target);
	}

	/** Serialize the boundary with the host's start / end events. A job that
	 * started and finished while the reader was paused never plays afterwards. */
	function reconcileSpeechPresence(): Promise<void> {
		scopedPresenceQueue = scopedPresenceQueue.then(async () => {
			const previous = heldPresence?.lease;
			clearInterval(heldPresence?.heartbeat);
			heldPresence = undefined;
			let winner = selectWinningPresenceLease();
			while (winner && winner.leaseKey !== displayedPresenceLeaseKey) {
				const candidate = winner;
				const result = await dispatchToRuntime(candidate.event, undefined, target => { candidate.target = target; });
				if (result.status === "accepted") {
					displayedPresenceLeaseKey = winner.leaseKey;
					return;
				}
				presenceLeases.delete(winner.leaseKey);
				winner = selectWinningPresenceLease();
			}
			if (!winner && previous) {
				displayedPresenceLeaseKey = undefined;
				await dispatchToRuntime({ ...previous.event, type: "presence-ended", reason: "completed" }, previous.target);
			}
		}).catch(() => undefined);
		return scopedPresenceQueue;
	}

	const thinkingVisibilityController = createAiChatThinkingPresenceVisibilityController({
		minVisibleMs: PET_CHAT_THINKING_MIN_VISIBLE_MS,
		isAcceptedResult: (result: PetChatPresenceFeedbackDispatchResult) => result.status === "accepted",
		async dispatchSignal(event) {
			return dispatchPresenceSignal(event);
		},
		onDelayedDispatch(event, result) {
			const summary = summarizePresenceSignal(event);
			const traceId = createAiChatRoundTraceId(summary.conversationId, summary.messageId);
			appendTrace({
				traceId,
				step: "adapter-dispatch",
				conversationId: summary.conversationId,
				messageId: summary.messageId,
				payloadSummary: {
					...summary.payloadSummary,
					status: result.status,
				},
				result: result.status === "accepted" ? "ok" : result.status,
				reason: result.reason,
			});
			appendRuntimeResultTrace({
				traceId,
				conversationId: summary.conversationId,
				messageId: summary.messageId,
				runtimeResult: pendingPresenceRuntimeResult,
			});
		},
		onDelayedDispatchError(event, error) {
			const summary = summarizePresenceSignal(event);
			appendTrace({
				traceId: createAiChatRoundTraceId(summary.conversationId, summary.messageId),
				step: "adapter-dispatch",
				conversationId: summary.conversationId,
				messageId: summary.messageId,
				payloadSummary: summary.payloadSummary,
				result: "failed",
				reason: error instanceof Error ? error.message : "delayed-presence-dispatch-failed",
			});
		},
	});

	function trackExpression(
		target: PetQuickReplyExpressionDispatchOutcome["target"],
		presenceLeaseId?: string,
	): PetQuickReplyExpressionDispatchOutcome {
		if (!target || !presenceLeaseId) return { accepted: false, async stop() {} };
		// A long reply or hovered bubble may outlive the runtime's lease timeout.
		// Renewal is conditional on the exact lease and never replays an action.
		const heartbeat = setInterval(() => {
			void dispatchRuntimeCommand({ type: "renew-action-group-presence", ...target, presenceLeaseId })
				.catch(() => undefined);
		}, PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
		return {
			accepted: true,
			target,
			async stop() {
				clearInterval(heartbeat);
				await dispatchRuntimeCommand({ type: "stop-action-group", ...target, presenceLeaseId });
			},
		};
	}

	function canPresentSpeech(suiteId: string, sessionId: string, userMessageId: string): boolean {
		if (isChatStageActive() || (getActiveSuiteId && getActiveSuiteId() !== suiteId)) return false;
		const current = selectWinningPresenceLease()?.event;
		return !current || (current.conversationId === sessionId && current.messageId === userMessageId);
	}

	quickReplyExpressionLifecycle?.bindSpeechPoses({
		read: () => getSpeechPoseSource?.(),
		emotionTarget: resolveEmotionBinding,
		async prepareParagraph(identity) {
			await reconcileSpeechPresence();
			return canPresentSpeech(identity.suiteId, identity.sessionId, identity.userMessageId);
		},
		async present(identity, request, presenceLeaseId) {
			if (!canPresentSpeech(identity.suiteId, identity.sessionId, identity.userMessageId)) {
				return { accepted: false, async stop() {} };
			}
			const target = resolveSpeechPoseTarget(identity, request);
			if (!target) return { accepted: false, async stop() {} };
			const result = await dispatchRuntimeCommand({ type: "play-action-group", ...target, presenceLeaseId });
			if (request.kind === "emotion" && result?.status === "accepted") {
				lastAssistantEmojiActionAtMs = Date.now();
				lastAssistantEmojiActionKey = JSON.stringify([identity.suiteId, identity.sessionId, identity.userMessageId]);
			}
			return trackExpression(result?.status === "accepted" ? { actionToken: target.actionToken, actionGroupId: target.actionGroupId } : undefined, presenceLeaseId);
		},
	});

	quickReplyExpressionLifecycle?.bindSpeechOccupancy(async (identity) => {
		const playbackId = JSON.stringify(["quick-reply-speech", identity.suiteId, identity.sessionId, identity.userMessageId]);
		speechPlaybackId = playbackId;
		try {
			await dispatchRuntimeCommand({ type: "begin-speech-playback", playbackId });
		} catch (error) {
			if (speechPlaybackId === playbackId) {
				speechPlaybackId = undefined;
				void reconcileSpeechPresence();
			}
			throw error;
		}
		return async () => {
			if (speechPlaybackId !== playbackId) return;
			speechPlaybackId = undefined;
			void reconcileSpeechPresence();
			await dispatchRuntimeCommand({ type: "end-speech-playback", playbackId });
		};
	});

	/**
	 * ZP-2026-0229: an emotion follows the suite's AI expression bindings, so
	 * redirects and unbinds are honoured; a disabled or cooled-down emotion
	 * falls back to the ordinary speaking pose in the lifecycle. Speaking
	 * candidates were resolved from the active projection and may pin a material.
	 */
	function resolveSpeechPoseTarget(
		identity: PetQuickReplyExpressionIdentity,
		request: PetQuickReplyPoseRequest,
	): { actionToken: PetRuntimeActionGroupMode; actionGroupId: string; materialId?: string } | undefined {
		if (request.kind === "speech") {
			const source = getSpeechPoseSource?.();
			const candidate = source?.candidates.find((entry) =>
				entry.actionGroupId === request.actionGroupId && entry.actionToken === request.actionToken);
			if (!candidate) return undefined;
			return {
				actionToken: request.actionToken,
				actionGroupId: request.actionGroupId,
				...(request.materialId && candidate.materialIds.includes(request.materialId) ? { materialId: request.materialId } : {}),
			};
		}
		const now = Date.now();
		const key = JSON.stringify([identity.suiteId, identity.sessionId, identity.userMessageId]);
		if (
			lastAssistantEmojiActionAtMs !== undefined
			&& lastAssistantEmojiActionKey !== key
			&& now - lastAssistantEmojiActionAtMs < ASSISTANT_EMOJI_ACTION_COOLDOWN_MS
		) return undefined;
		return resolveEmotionBinding(request);
	}

	/** Use the same canonical route as the action adapter. In particular a
	 * disabled happy action cannot be re-enabled by the legacy emotion route. */
	function resolveEmotionBinding(request: Extract<PetQuickReplyPoseRequest, { kind: "emotion" }>) {
		const token = getPetActionCapability(request.actionToken)?.triggerToken;
		const target = token && getTriggerBindings()[token];
		if (!target || !getAvailableActionTokens().includes(target.actionToken)) return undefined;
		return { actionToken: target.actionToken, actionGroupId: target.actionGroupId };
	}

	function handleAction(event: unknown, quickInput: boolean): void {
		const summary = summarizeActionEvent(event);
		const traceId = createAiChatRoundTraceId(summary.conversationId, summary.messageId);
		appendLegacyListenTraceIfNeeded(event, summary);
		if (isChatStageActive()) {
			appendTrace({
				traceId,
				step: "adapter-dispatch",
				conversationId: summary.conversationId,
				messageId: summary.messageId,
				payloadSummary: {
					...summary.payloadSummary,
					targetWindow: "pet-chat",
				},
				result: "ignored",
				reason: "chat-stage-active",
			});
			return;
		}
		const dispatchAction = async (
			actionEvent: unknown,
			presenceLeaseId?: string,
		) => {
			let runtimeResult: PetRuntimeCommandResult | undefined;
			let playCommand: PlayActionGroupCommand | undefined;
			try {
				const result = await dispatchPetChatActionSuggestedToRuntime(actionEvent, {
					availableActionTokens: getAvailableActionTokens(),
					activeSuiteId: getActiveSuiteId?.(),
					triggerBindings: getTriggerBindings(),
					assistantEmojiCooldownMs: ASSISTANT_EMOJI_ACTION_COOLDOWN_MS,
					...(presenceLeaseId ? { presenceLeaseId } : {}),
					getLastAssistantEmojiActionAtMs: () => lastAssistantEmojiActionAtMs,
					setLastAssistantEmojiActionAtMs: (value) => {
						lastAssistantEmojiActionAtMs = value;
						lastAssistantEmojiActionKey = undefined;
					},
					async dispatchRuntimeCommand(command) {
						if (command.type === "play-action-group") playCommand = command;
						const commandResult = await dispatchRuntimeCommand(command);
						if (isRuntimeCommandResult(commandResult)) runtimeResult = commandResult;
						return commandResult;
					},
				});
				appendTrace({
					traceId,
					step: "adapter-dispatch",
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					payloadSummary: {
						...summary.payloadSummary,
						status: result.status,
					},
					result: result.status === "accepted" || result.status === "fallback-emotion" ? "ok" : "rejected",
					reason: "reason" in result ? result.reason : undefined,
				});
				appendRuntimeResultTrace({
					traceId,
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					runtimeResult,
				});
				const target = runtimeResult?.status === "accepted" && playCommand
					? {
						actionToken: runtimeResult.actionToken ?? playCommand.actionToken,
						...(runtimeResult.actionGroupId ?? playCommand.actionGroupId
							? { actionGroupId: runtimeResult.actionGroupId ?? playCommand.actionGroupId }
							: {}),
					}
					: undefined;
				return trackExpression(target, presenceLeaseId);
			} catch (error) {
				appendTrace({
					traceId,
					step: "adapter-dispatch",
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					payloadSummary: summary.payloadSummary,
					result: "failed",
					reason: error instanceof Error ? error.message : "action-dispatch-failed",
				});
				return { accepted: false, async stop() {} };
			}
		};

		if (quickReplyExpressionLifecycle && quickInput) {
			quickReplyExpressionLifecycle.onActionSuggested(event, async (quickEvent, presenceLeaseId) => {
				// Another conversation can start working before the final segment.
				if (!canPresentSpeech(quickEvent.intent.suiteId, quickEvent.conversationId, quickEvent.messageId!)) {
					return { accepted: false, async stop() {} };
				}
				return dispatchAction(quickEvent, presenceLeaseId);
			});
			return;
		}
		void dispatchAction(event);
	}

	void listenToPetChatActionSuggestions((event, receipt) => {
		handleAction(event, receipt?.status === "received" && receipt.sourceWindow === PET_QUICK_INPUT_WINDOW_LABEL);
	}, {
		onReceipt(receipt) {
			appendTransportReceiptTrace(receipt, summarizeActionEvent(receipt.payload));
		},
	}).catch((error) => {
		appendTrace({
			traceId: createAiChatRoundTraceId(undefined, undefined),
			step: "event-listen",
			payloadSummary: {
				eventType: "pet-action-suggested",
			},
			result: "failed",
			reason: error instanceof Error ? error.message : "action-listen-failed",
		});
	});

	function handlePresence(event: unknown, receipt?: PetChatTransportReceipt, hosted = false): void {
		const summary = summarizePresenceSignal(event);
		const traceId = createAiChatRoundTraceId(summary.conversationId, summary.messageId);
		let runtimeResult: PetRuntimeCommandResult | undefined;
		appendLegacyListenTraceIfNeeded(event, summary);
		const presenceEvent = event as AiChatPresenceFeedbackSignal;
		const quickInputPresence = receipt?.status === "received" && receipt.sourceWindow === PET_QUICK_INPUT_WINDOW_LABEL;
		if (
			quickReplyExpressionLifecycle
			&& quickInputPresence
			&& presenceEvent.type === "presence-started"
			&& presenceEvent.slot === "thinking"
		) {
			const suiteId = getActiveSuiteId?.();
			if (suiteId && (presenceEvent.suiteId === undefined || presenceEvent.suiteId === suiteId)) {
				quickReplyExpressionLifecycle.onQuickTurnStarted({
					suiteId,
					sessionId: presenceEvent.conversationId,
					userMessageId: presenceEvent.messageId,
				});
			}
		}
		const ownsPresenceLease = presenceLeases.has(getAiChatPresenceLeaseId(presenceEvent));
		// The quick-input window still owns its turn while full chat is visible.
		// Keep its desktop lease current so closing chat reveals the current phase.
		const scopedPresence = presenceEvent.suiteId !== undefined
			&& (hosted || quickInputPresence || receipt?.sourceWindow === PET_CHAT_WINDOW_LABEL);
		if (isChatStageActive() && !ownsPresenceLease && !scopedPresence) {
			appendTrace({
				traceId,
				step: "adapter-dispatch",
				conversationId: summary.conversationId,
				messageId: summary.messageId,
				payloadSummary: {
					...summary.payloadSummary,
					targetWindow: "pet-chat",
				},
				result: "ignored",
				reason: "chat-stage-active",
			});
			return;
		}
		const dispatch = () => (presenceEvent.slot === "thinking"
			? thinkingVisibilityController.handle(presenceEvent)
			: dispatchPresenceSignal(presenceEvent).then((result) => ({
				status: "dispatched" as const,
				result,
			})))
			.then((visibilityResult) => {
				runtimeResult = pendingPresenceRuntimeResult;
				const result = visibilityResult.status === "dispatched" ? visibilityResult.result : undefined;
				appendTrace({
					traceId,
					step: "adapter-dispatch",
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					payloadSummary: {
						...summary.payloadSummary,
						status: result?.status ?? "scheduled",
						...(visibilityResult.status === "scheduled" ? { delayMs: visibilityResult.delayMs } : {}),
					},
					result: result ? (result.status === "accepted" ? "ok" : result.status) : "ok",
					reason: result?.reason ?? (visibilityResult.status === "scheduled" ? "min-visible-duration" : undefined),
				});
				appendRuntimeResultTrace({
					traceId,
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					runtimeResult,
				});
			})
			.catch((error) => {
				appendTrace({
					traceId,
					step: "adapter-dispatch",
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					payloadSummary: summary.payloadSummary,
					result: "failed",
					reason: error instanceof Error ? error.message : "presence-dispatch-failed",
				});
			});
		if (scopedPresence) {
			scopedPresenceQueue = scopedPresenceQueue.then(dispatch);
		} else {
			void dispatch();
		}
	}

	void listenToPetChatPresenceFeedback(handlePresence, {
		onReceipt(receipt) {
			appendTransportReceiptTrace(receipt, summarizePresenceSignal(receipt.payload));
		},
	}).catch((error) => {
		appendTrace({
			traceId: createAiChatRoundTraceId(undefined, undefined),
			step: "event-listen",
			payloadSummary: {
				eventType: "presence-feedback",
			},
			result: "failed",
			reason: error instanceof Error ? error.message : "presence-listen-failed",
		});
	});

	return {
		projectHostedPresence(event) { handlePresence(event, undefined, true); },
		projectHostedAction: handleAction,
		beginHostedQuickExpression(identity) { quickReplyExpressionLifecycle?.onQuickTurnStarted(identity); },
	};
}
