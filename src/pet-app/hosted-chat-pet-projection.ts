import { createEmojiEmotionPetActionIntent, extractEmojiEmotionSignal } from "../ai/emoji-emotion-router";
import {
	HOSTED_DESKTOP_PHASES,
	isHostedTurnActive,
	type HostedChatClient,
	type HostedTurn,
} from "../chat/hosted-chat";
import type { PetDesktopReplyBubbleOrigin, PetDesktopReplyBubblePayload } from "../chat/pet-desktop-reply-bubble";
import type { AiChatPresenceFeedbackSignal } from "../chat/pet-chat-presence-feedback-router";
import { PET_PRESENCE_HEARTBEAT_INTERVAL_MS } from "../runtime/pet-runtime-contract";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { PetChatActionRuntimeBridge } from "./chat-action-bridge";

type StartedPresence = Extract<AiChatPresenceFeedbackSignal, { type: "presence-started" }>;
export type HostedPetTurnSettledListener = (
	payload: PetDesktopReplyBubblePayload,
	origin: PetDesktopReplyBubbleOrigin,
	presentReaction: () => void,
) => void;

export type HostedPetActivityPhase = typeof HOSTED_DESKTOP_PHASES[number];

export interface HostedPetActivity {
	suiteId: string;
	sessionId: string;
	attemptId: string;
	phase: HostedPetActivityPhase;
}

export type HostedPetActivityListener = (activity: HostedPetActivity | undefined) => void;

function getOutcome(turn: HostedTurn): PetDesktopReplyBubblePayload["outcome"] | undefined {
	if (turn.state === "succeeded") return "completed";
	if (turn.state === "failed") return "failed";
	if (turn.state === "cancelled") return "cancelled";
	return undefined;
}

export function attachHostedChatPetProjection({
	client,
	preferencesService,
	runtime,
	onSettled,
	onActivity,
	onActiveChange,
}: {
	client: HostedChatClient;
	preferencesService: Pick<PetPreferencesRepositoryService, "getSnapshot" | "subscribe">;
	runtime?: PetChatActionRuntimeBridge;
	onSettled: HostedPetTurnSettledListener;
	onActivity?: HostedPetActivityListener;
	onActiveChange?: (active: boolean) => void;
}): () => void {
	const presence = new Map<string, StartedPresence>();
	let suiteId: string | undefined;
	let unsubscribeTurns: (() => void) | undefined;
	let latestQuickAttempt: HostedTurn | undefined;
	let subscriptionGeneration = 0;
	let activity: HostedPetActivity | undefined;

	function reconcileActivity(activeTurns: readonly HostedTurn[]): void {
		if (!onActivity) return;
		// Stick with the same attempt across concurrent updates unless another
		// needs attention. Only the host's closed vocabulary can reach the pet.
		const candidates = activeTurns.filter(({ desktopPhase }) =>
			desktopPhase && HOSTED_DESKTOP_PHASES.includes(desktopPhase));
		const waiting = candidates.filter(({ desktopPhase }) => desktopPhase === "attention");
		const visible = waiting.length ? waiting : candidates;
		const turn = visible.find(({ target }) => target.attemptId === activity?.attemptId) ?? visible[visible.length - 1];
		const next = turn?.desktopPhase && {
			suiteId: turn.target.suiteId,
			sessionId: turn.target.conversationId,
			attemptId: turn.target.attemptId,
			phase: turn.desktopPhase,
		};
		if (next?.attemptId === activity?.attemptId && next?.phase === activity?.phase) return;
		activity = next;
		onActivity(next);
	}

	function startQuickExpression(turn: HostedTurn): void {
		if (turn.origin !== "pet-quick-input") return;
		if (latestQuickAttempt && (latestQuickAttempt.createdAt > turn.createdAt
			|| latestQuickAttempt.target.attemptId === turn.target.attemptId)) return;
		latestQuickAttempt = turn;
		runtime?.beginHostedQuickExpression({
			suiteId: turn.target.suiteId,
			sessionId: turn.target.conversationId,
			userMessageId: turn.messageId,
		});
	}

	function reconcilePresence(turns: readonly HostedTurn[]): void {
		const active = new Map<string, StartedPresence>();
		const terminalById = new Map(turns.map((turn) => [turn.target.attemptId, turn]));
		const activeTurns = turns.filter(isHostedTurnActive);
		if (Boolean(activeTurns.length) !== Boolean(presence.size)) onActiveChange?.(activeTurns.length > 0);
		for (const turn of activeTurns) {
			const { target, messageId } = turn;
			const signal: StartedPresence = {
				type: "presence-started",
				slot: turn.worked ? "working" : "thinking",
				suiteId: target.suiteId,
				conversationId: target.conversationId,
				messageId,
				turnId: target.attemptId,
			};
			const old = presence.get(target.attemptId);
			active.set(target.attemptId, signal);
			if (!old) startQuickExpression(turn);
			// Start the new lease before ending the old one so the desktop never
			// returns to idle between thinking and the first tool invocation.
			if (old?.slot !== signal.slot) runtime?.projectHostedPresence(signal);
		}
		for (const [attemptId, previous] of presence) {
			const next = active.get(attemptId);
			if (next?.slot === previous.slot) continue;
			const state = terminalById.get(attemptId)?.state;
			runtime?.projectHostedPresence({
				...previous,
				type: "presence-ended",
				reason: next ? "execution-started"
					: state === "succeeded" ? "completed"
					: state === "failed" ? "failed"
					: "cancelled",
			});
		}
		presence.clear();
		for (const [id, signal] of active) presence.set(id, signal);
		reconcileActivity(activeTurns);
	}

	function offerSettled(turn: HostedTurn): void {
		const outcome = getOutcome(turn);
		if (!outcome || !turn.origin || turn.completedAtMs == null
			|| turn.projectionPending || turn.desktopVisibleAtCompletion !== true) return;
		const { suiteId, conversationId, attemptId } = turn.target;
		const isQuick = turn.origin === "pet-quick-input";
		startQuickExpression(turn);
		const presentReaction = () => {
			if (outcome !== "completed" || presence.size > 0) return;
			const emoji = extractEmojiEmotionSignal(turn.reply ?? "");
			const identity = { conversationId, suiteId };
			const intent = turn.reaction ? {
				...turn.reaction,
				...identity,
				schemaVersion: 1 as const,
				source: "llm-tool-call" as const,
				reason: "assistant-reply" as const,
			} : emoji ? createEmojiEmotionPetActionIntent(emoji, identity) : undefined;
			if (intent) {
				runtime?.projectHostedAction({
					type: "pet-action-suggested", conversationId, messageId: turn.messageId, turnId: attemptId, intent,
				}, isQuick);
			}
		};
		onSettled({
			sessionId: conversationId,
			userMessageId: turn.messageId,
			assistantMessageId: attemptId,
			suiteId,
			summaryText: outcome === "completed" ? turn.reply ?? undefined : undefined,
			...(turn.replyTruncated ? { replyTruncated: true } : {}),
			settledAt: turn.completedAtMs,
			outcome,
		}, isQuick ? "quick-input" : "full-chat", presentReaction);
	}

	function selectSuite(nextSuiteId: string | undefined): void {
		if (suiteId === nextSuiteId) return;
		const generation = ++subscriptionGeneration;
		unsubscribeTurns?.();
		reconcilePresence([]);
		suiteId = nextSuiteId;
		latestQuickAttempt = undefined;
		if (!suiteId) return;
		const attachedAt = Date.now();
		let revision = -1;
		const seenReplies = new Set<string>();
		unsubscribeTurns = client.subscribe(suiteId, (snapshot) => {
			if (generation !== subscriptionGeneration || snapshot.suiteId !== suiteId || snapshot.revision <= revision) return;
			revision = snapshot.revision;
			const currentTurns = snapshot.turns.filter((turn) => turn.target.suiteId === suiteId);
			reconcilePresence(currentTurns);
			const completed = currentTurns
				// A newer result may be saved while another projection is pending.
				// Deduplicate by attempt only once its own saved result is available.
				.filter((turn) => !turn.projectionPending && (turn.completedVersion ?? 0) > 0)
				.sort((left, right) => left.completedVersion! - right.completedVersion!);
			for (const turn of completed) {
				// Skip terminal effects from before this suite was attached.
				// Completion during listener registration survives the initial read.
				if ((turn.completedAtMs ?? 0) < attachedAt) continue;
				const key = JSON.stringify([turn.target.conversationId, turn.target.attemptId]);
				if (seenReplies.has(key)) continue;
				seenReplies.add(key);
				offerSettled(turn);
			}
		}, undefined, { eventDriven: true });
	}

	selectSuite(preferencesService.getSnapshot()?.suiteLibrary.activeSuiteId);
	const unsubscribePreferences = preferencesService.subscribe((preferences) => {
		selectSuite(preferences.suiteLibrary.activeSuiteId);
	});
	const heartbeat = setInterval(() => {
		for (const signal of presence.values()) {
			runtime?.projectHostedPresence({ ...signal, type: "presence-renewed" });
		}
	}, PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
	return () => {
		selectSuite(undefined);
		unsubscribePreferences();
		clearInterval(heartbeat);
	};
}
