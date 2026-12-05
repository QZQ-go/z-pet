import { createEmojiEmotionPetActionIntent, extractEmojiEmotionSignal } from "../ai/emoji-emotion-router";
import {
	isHostedTurnActive,
	type HostedChatClient,
	type HostedChatSnapshot,
	type HostedTurn,
} from "../chat/hosted-chat";
import type { PetDesktopReplyBubbleOrigin } from "../chat/pet-desktop-reply-bubble";
import type { AiChatPresenceFeedbackSignal } from "../chat/pet-chat-presence-feedback-router";
import type { PetQuickTurnSettledPayload } from "../chat/pet-quick-turn-events";
import { PET_PRESENCE_HEARTBEAT_INTERVAL_MS } from "../runtime/pet-runtime-contract";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { PetChatActionRuntimeBridge } from "./chat-action-bridge";

type StartedPresence = Extract<AiChatPresenceFeedbackSignal, { type: "presence-started" }>;
export type HostedPetTurnSettledListener = (
	payload: PetQuickTurnSettledPayload,
	origin: PetDesktopReplyBubbleOrigin,
	presentReaction: () => void,
) => void;

function getOutcome(turn: HostedTurn): PetQuickTurnSettledPayload["outcome"] | undefined {
	if (turn.state === "succeeded") return "completed";
	if (turn.origin !== "pet-quick-input") return undefined;
	if (turn.state === "failed") return "failed";
	if (turn.state === "cancelled") return "cancelled";
	return undefined;
}

export function attachHostedChatPetProjection({
	client,
	preferencesService,
	runtime,
	onSettled,
}: {
	client: HostedChatClient;
	preferencesService: Pick<PetPreferencesRepositoryService, "getSnapshot" | "subscribe">;
	runtime?: PetChatActionRuntimeBridge;
	onSettled: HostedPetTurnSettledListener;
}): () => void {
	const presence = new Map<string, StartedPresence>();
	let suiteId: string | undefined;
	let unsubscribeTurns: (() => void) | undefined;
	let latestQuickAttempt: HostedTurn | undefined;
	let subscriptionGeneration = 0;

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

	function reconcilePresence(snapshot: HostedChatSnapshot): void {
		const active = new Map<string, StartedPresence>();
		const terminalById = new Map(snapshot.turns.map((turn) => [turn.target.attemptId, turn]));
		const activeTurns = snapshot.turns.filter(isHostedTurnActive);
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
			summaryText: turn.reply ?? undefined,
			settledAt: turn.completedAtMs,
			outcome,
		}, isQuick ? "quick-input" : "full-chat", presentReaction);
	}

	function selectSuite(nextSuiteId: string | undefined): void {
		if (suiteId === nextSuiteId) return;
		const generation = ++subscriptionGeneration;
		unsubscribeTurns?.();
		reconcilePresence({ suiteId: nextSuiteId ?? "", turns: [], revision: 0 });
		suiteId = nextSuiteId;
		latestQuickAttempt = undefined;
		if (!suiteId) return;
		const attachedAt = Date.now();
		let lastCompletion = 0;
		let revision = -1;
		const seenReplies = new Set<string>();
		unsubscribeTurns = client.subscribe(suiteId, (snapshot) => {
			if (generation !== subscriptionGeneration || snapshot.suiteId !== suiteId || snapshot.revision <= revision) return;
			revision = snapshot.revision;
			const currentTurns = snapshot.turns.filter((turn) => turn.target.suiteId === suiteId);
			reconcilePresence({ ...snapshot, turns: currentTurns });
			const completed = currentTurns
				.filter((turn) => (turn.completedVersion ?? 0) > lastCompletion)
				.sort((left, right) => left.completedVersion! - right.completedVersion!);
			for (const turn of completed) {
				lastCompletion = turn.completedVersion!;
				// Skip terminal effects from before this suite was attached.
				// Completion during listener registration survives the initial read.
				if ((turn.completedAtMs ?? 0) < attachedAt) continue;
				const key = JSON.stringify([turn.target.conversationId, turn.target.attemptId]);
				if (seenReplies.has(key)) continue;
				seenReplies.add(key);
				offerSettled(turn);
			}
		});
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
