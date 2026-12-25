import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import { extractEmojiEmotionSignal } from "../ai/emoji-emotion-router";
import type { PetRuntimeActionGroupMode } from "../runtime/pet-runtime-contract";
import type { PetDesktopReplyBubble, PetDesktopReplyBubblePayload } from "../chat/pet-desktop-reply-bubble";

export interface PetQuickReplyExpressionIdentity {
	suiteId: string;
	sessionId: string;
	userMessageId: string;
}

export interface PetQuickReplyExpressionLeaseTarget {
	actionToken: PetRuntimeActionGroupMode;
	actionGroupId?: string;
}

export interface PetQuickReplyExpressionDispatchOutcome {
	accepted: boolean;
	target?: PetQuickReplyExpressionLeaseTarget;
	stop(): Promise<void>;
}

interface SpeechSegment {
	text: string;
	index: number;
	last: boolean;
}

type Narrate = (identity: PetQuickReplyExpressionIdentity, presenceLeaseId: string) => Promise<PetQuickReplyExpressionDispatchOutcome>;

export interface PetQuickReplyExpressionLifecycle {
	canOfferBubble(payload: PetDesktopReplyBubblePayload): boolean;
	onSuiteChanged(suiteId: string | undefined): void;
	onBubbleShown(bubble: PetDesktopReplyBubble): void;
	onSpeechSegment(bubble: PetDesktopReplyBubble, segment: SpeechSegment): void;
	bindNarration(narrate: Narrate): void;
	onBubbleDismissed(bubble: PetDesktopReplyBubble): void;
	onQuickTurnStarted(identity: PetQuickReplyExpressionIdentity): void;
	onActionSuggested(
		event: unknown,
		dispatch: (event: AiPetActionSuggestedEvent, presenceLeaseId: string) => Promise<PetQuickReplyExpressionDispatchOutcome>,
	): void;
	bindBubbleDismiss(handler: () => void): () => void;
	dispose(): void;
}

interface PendingAction {
	identity: PetQuickReplyExpressionIdentity;
	event: AiPetActionSuggestedEvent;
	dispatch: (event: AiPetActionSuggestedEvent, presenceLeaseId: string) => Promise<PetQuickReplyExpressionDispatchOutcome>;
}

interface ActiveLease {
	kind: "narration" | "expression";
	stop?: () => Promise<void>;
}

const SEEN_ACTION_LIMIT = 128;
const FINISHED_IDENTITY_LIMIT = 128;

function bubbleIdentity(bubble: PetDesktopReplyBubble): PetQuickReplyExpressionIdentity | undefined {
	if (!bubble.suiteId) return undefined;
	return { suiteId: bubble.suiteId, sessionId: bubble.sessionId, userMessageId: bubble.userMessageId };
}

function identityKey(identity: PetQuickReplyExpressionIdentity): string {
	return JSON.stringify([identity.suiteId, identity.sessionId, identity.userMessageId]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function getActionIdentity(value: unknown): PetQuickReplyExpressionIdentity | undefined {
	if (!isRecord(value) || value.type !== "pet-action-suggested" || !isRecord(value.intent)) return undefined;
	const intent = value.intent;
	if (
		typeof value.conversationId !== "string"
		|| typeof value.messageId !== "string"
		|| typeof intent.suiteId !== "string"
		|| typeof intent.conversationId !== "string"
		|| intent.conversationId !== value.conversationId
	) return undefined;

	return {
		suiteId: intent.suiteId,
		sessionId: value.conversationId,
		userMessageId: value.messageId,
	};
}

function bubbleMatchesAction(bubble: PetDesktopReplyBubble, identity: PetQuickReplyExpressionIdentity): boolean {
	return bubble.suiteId === identity.suiteId
		&& bubble.sessionId === identity.sessionId
		&& bubble.userMessageId === identity.userMessageId;
}

export function createPetQuickReplyExpressionLifecycle(): PetQuickReplyExpressionLifecycle {
	let activeBubble: PetDesktopReplyBubble | undefined;
	let segment: SpeechSegment | undefined;
	let narrate: Narrate | undefined;
	let latestStarted: PetQuickReplyExpressionIdentity | undefined;
	let dismissBubble: (() => void) | undefined;
	let dismissedBeforeBinding = false;
	let disposed = false;
	const pendingActions = new Map<string, PendingAction>();
	const seenActionKeys: string[] = [];
	const seenActionKeySet = new Set<string>();
	const finishedIdentityKeys = new Set<string>();
	const finishedIdentityOrder: string[] = [];
	const activeLeases = new Map<string, ActiveLease>();

	function rememberSeenAction(key: string): boolean {
		if (seenActionKeySet.has(key)) return false;
		seenActionKeySet.add(key);
		seenActionKeys.push(key);
		if (seenActionKeys.length > SEEN_ACTION_LIMIT) {
			const removed = seenActionKeys.shift();
			if (removed) seenActionKeySet.delete(removed);
		}
		return true;
	}

	function rememberFinishedIdentity(key: string): void {
		if (finishedIdentityKeys.has(key)) return;
		finishedIdentityKeys.add(key);
		finishedIdentityOrder.push(key);
		if (finishedIdentityOrder.length > FINISHED_IDENTITY_LIMIT) {
			const removed = finishedIdentityOrder.shift();
			if (removed) finishedIdentityKeys.delete(removed);
		}
	}

	function isLatestStarted(identity: PetQuickReplyExpressionIdentity): boolean {
		return !latestStarted || identityKey(latestStarted) === identityKey(identity);
	}

	function stopLease(key: string): void {
		const lease = activeLeases.get(key);
		if (!lease) return;
		activeLeases.delete(key);
		void lease.stop?.().catch(() => undefined);
	}

	function isActiveAndEligible(identity: PetQuickReplyExpressionIdentity): boolean {
		return !disposed
			&& !finishedIdentityKeys.has(identityKey(identity))
			&& isLatestStarted(identity)
			&& activeBubble?.outcome === "completed"
			&& bubbleMatchesAction(activeBubble, identity);
	}

	async function present(
		identity: PetQuickReplyExpressionIdentity,
		kind: ActiveLease["kind"],
		dispatch: (leaseId: string) => Promise<PetQuickReplyExpressionDispatchOutcome>,
	): Promise<void> {
		const key = identityKey(identity);
		const previous = activeLeases.get(key);
		if (previous && (kind === "narration" || previous.kind === "expression")) return;
		// Keep the speaking pose until its replacement is accepted. A late
		// acknowledgement can only stop the exact pose that issued it.
		const lease: ActiveLease = { kind, stop: previous?.stop };
		activeLeases.set(key, lease);
		try {
			const outcome = await dispatch(JSON.stringify(["quick-reply-" + kind, key]));
			if (!outcome.accepted || !outcome.target) return;
			if (activeLeases.get(key) === lease && isActiveAndEligible(identity)) {
				void previous?.stop?.().catch(() => undefined);
				lease.stop = outcome.stop;
			} else {
				await outcome.stop().catch(() => undefined);
			}
		} catch {
			// Runtime action feedback must not affect the persisted chat result.
		}
	}

	function syncExpression(identity: PetQuickReplyExpressionIdentity): void {
		if (!isActiveAndEligible(identity)) return;
		const key = identityKey(identity);
		const pending = pendingActions.get(key);
		// Never infer an emotion from keywords or punctuation. Only align an
		// already validated whole-reply suggestion with its visible emoji.
		const intent = pending?.event.intent;
		const emojiHere = segment && intent?.source === "assistant-emoji" && intent.actionToken
			&& extractEmojiEmotionSignal(segment.text)?.actionToken === intent.actionToken;
		if (pending && (!activeBubble?.speech || segment?.last || emojiHere)) {
			pendingActions.delete(key);
			void present(identity, "expression", (lease) => pending.dispatch(pending.event, lease));
		} else if (segment?.index === 1 && narrate) {
			void present(identity, "narration", narrate.bind(undefined, identity));
		}
	}

	function finishIdentity(key: string): void {
		rememberFinishedIdentity(key);
		pendingActions.delete(key);
		stopLease(key);
	}

	return {
		canOfferBubble(payload) {
			if (disposed) return false;
			const key = identityKey({
				suiteId: payload.suiteId ?? "",
				sessionId: payload.sessionId,
				userMessageId: payload.userMessageId,
			});
			return !finishedIdentityKeys.has(key) && (!latestStarted || key === identityKey(latestStarted));
		},

		onSuiteChanged(suiteId) {
			if (latestStarted && latestStarted.suiteId !== suiteId) {
				finishIdentity(identityKey(latestStarted));
				latestStarted = undefined;
			}
			for (const [key, pending] of pendingActions) {
				if (pending.identity.suiteId !== suiteId) finishIdentity(key);
			}
		},

		onBubbleShown(bubble) {
			if (disposed) return;
			activeBubble = bubble;
			segment = undefined;
			const identity = bubbleIdentity(bubble);
			if (!identity || bubble.outcome !== "completed" || !isLatestStarted(identity)) {
				if (identity) finishIdentity(identityKey(identity));
				return;
			}
			syncExpression(identity);
		},

		bindNarration(handler) {
			narrate = handler;
		},

		onSpeechSegment(bubble, next) {
			if (activeBubble !== bubble || (segment && next.index <= segment.index)) return;
			segment = next;
			const identity = bubbleIdentity(bubble);
			if (identity) syncExpression(identity);
		},

		onBubbleDismissed(bubble) {
			const identity = bubbleIdentity(bubble);
			if (!identity) return;
			const key = identityKey(identity);
			if (activeBubble && bubbleMatchesAction(activeBubble, identity)) {
				activeBubble = undefined;
				segment = undefined;
			}
			finishIdentity(key);
		},

		onQuickTurnStarted(identity) {
			if (disposed) return;
			const previous = latestStarted;
			if (previous && identityKey(previous) !== identityKey(identity)) finishIdentity(identityKey(previous));
			latestStarted = identity;
			for (const key of pendingActions.keys()) {
				if (key !== identityKey(identity)) finishIdentity(key);
			}
			if (activeBubble) {
				const activeIdentity = bubbleIdentity(activeBubble);
				if (!activeIdentity || identityKey(activeIdentity) !== identityKey(identity)) {
					if (dismissBubble) dismissBubble();
					else dismissedBeforeBinding = true;
				}
			}
		},

		onActionSuggested(event, dispatch) {
			if (disposed) return;
			const identity = getActionIdentity(event);
			if (!identity) return;
			const key = identityKey(identity);
			if (!rememberSeenAction(key) || finishedIdentityKeys.has(key) || !isLatestStarted(identity)) return;
			const pending: PendingAction = { identity, event: event as AiPetActionSuggestedEvent, dispatch };
			if (!activeBubble || bubbleMatchesAction(activeBubble, identity)) {
				pendingActions.set(key, pending);
				syncExpression(identity);
			}
		},

		bindBubbleDismiss(handler) {
			dismissBubble = handler;
			if (dismissedBeforeBinding) {
				dismissedBeforeBinding = false;
				handler();
			}
			return () => {
				if (dismissBubble === handler) dismissBubble = undefined;
			};
		},

		dispose() {
			if (disposed) return;
			disposed = true;
			pendingActions.clear();
			narrate = undefined;
			dismissBubble = undefined;
			for (const key of activeLeases.keys()) stopLease(key);
		},
	};
}
