import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import type { PetRuntimeActionGroupMode } from "../runtime/pet-runtime-contract";
import type { PetQuickTurnSettledPayload } from "../chat/pet-quick-turn-events";
import type { PetDesktopReplyBubble } from "../chat/pet-desktop-reply-bubble";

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

export interface PetQuickReplyExpressionLifecycle {
	canOfferBubble(payload: PetQuickTurnSettledPayload): boolean;
	onSuiteChanged(suiteId: string | undefined): void;
	onBubbleShown(bubble: PetDesktopReplyBubble): void;
	onBubbleDismissed(bubble: PetDesktopReplyBubble): void;
	onQuickTurnStarted(identity: PetQuickReplyExpressionIdentity): void;
	onActionSuggested(
		event: unknown,
		dispatch: (event: AiPetActionSuggestedEvent, presenceLeaseId: string) => Promise<PetQuickReplyExpressionDispatchOutcome>,
	): void;
	bindBubbleDismiss(handler: () => void): () => void;
	dispose(): void;
}

interface ActionIdentity extends PetQuickReplyExpressionIdentity {
	conversationId: string;
	messageId: string;
}

interface PendingAction {
	identity: ActionIdentity;
	event: AiPetActionSuggestedEvent;
	dispatch: (event: AiPetActionSuggestedEvent, presenceLeaseId: string) => Promise<PetQuickReplyExpressionDispatchOutcome>;
}

interface ActiveLease {
	identityKey: string;
	presenceLeaseId: string;
	target: PetQuickReplyExpressionLeaseTarget;
	stop(): Promise<void>;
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

function getActionIdentity(value: unknown): ActionIdentity | undefined {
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
		conversationId: value.conversationId,
		messageId: value.messageId,
	};
}

function bubbleMatchesAction(bubble: PetDesktopReplyBubble, identity: ActionIdentity): boolean {
	return bubble.suiteId === identity.suiteId
		&& bubble.sessionId === identity.sessionId
		&& bubble.userMessageId === identity.messageId;
}

export function createPetQuickReplyExpressionLifecycle(): PetQuickReplyExpressionLifecycle {
	let activeBubble: PetDesktopReplyBubble | undefined;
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
	const inFlightIdentityKeys = new Set<string>();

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
		void lease.stop().catch(() => undefined);
	}

	function isActiveAndEligible(identity: ActionIdentity): boolean {
		return !disposed
			&& !finishedIdentityKeys.has(identityKey(identity))
			&& isLatestStarted(identity)
			&& activeBubble?.outcome === "completed"
			&& bubbleMatchesAction(activeBubble, identity);
	}

	async function dispatchPairedAction(key: string, pending: PendingAction): Promise<void> {
		if (inFlightIdentityKeys.has(key) || !isActiveAndEligible(pending.identity)) return;
		inFlightIdentityKeys.add(key);
		const presenceLeaseId = JSON.stringify(["quick-reply-expression", key]);
		try {
			const outcome = await pending.dispatch(pending.event, presenceLeaseId);
			if (!outcome.accepted || !outcome.target) return;
			if (isActiveAndEligible(pending.identity)) {
				activeLeases.set(key, {
					identityKey: key,
					presenceLeaseId,
					target: outcome.target,
					stop: outcome.stop,
				});
			} else {
				await outcome.stop().catch(() => undefined);
			}
		} catch {
			// Runtime action feedback must not affect the persisted chat result.
		} finally {
			inFlightIdentityKeys.delete(key);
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
			const identity = bubbleIdentity(bubble);
			if (!identity || bubble.outcome !== "completed" || !isLatestStarted(identity)) {
				if (identity) finishIdentity(identityKey(identity));
				return;
			}
			const key = identityKey(identity);
			const pending = pendingActions.get(key);
			if (!pending) return;
			pendingActions.delete(key);
			void dispatchPairedAction(key, pending);
		},

		onBubbleDismissed(bubble) {
			const identity = bubbleIdentity(bubble);
			if (!identity) return;
			const key = identityKey(identity);
			if (activeBubble && bubbleMatchesAction(activeBubble, {
				...identity,
				conversationId: identity.sessionId,
				messageId: identity.userMessageId,
			})) activeBubble = undefined;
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
			if (isActiveAndEligible(identity)) {
				void dispatchPairedAction(key, pending);
			} else if (!activeBubble || bubbleMatchesAction(activeBubble, identity)) {
				pendingActions.set(key, pending);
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
			dismissBubble = undefined;
			for (const key of activeLeases.keys()) stopLease(key);
		},
	};
}
