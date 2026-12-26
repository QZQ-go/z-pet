import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import { extractEmojiEmotionSignal, type EmojiEmotionSignal } from "../ai/emoji-emotion-router";
import type { PetSpeechPoseFrequency } from "../suite/pet-speech-pose";
import { maskSpokenCode, type SpokenParagraph } from "../chat/quick-reply-speech";
import type { PetRuntimeActionGroupMode } from "../runtime/pet-runtime-contract";
import type { PetDesktopReplyBubble, PetDesktopReplyBubblePayload } from "../chat/pet-desktop-reply-bubble";
import type { SpeechPlaybackSegment } from "./quick-reply-playback";
import {
	createQuickReplySpeechPoseSelector,
	isSpeechPoseAvailable,
	speechPoseKey,
	type PetSpeechPoseCandidate,
	type PetSpeechPoseSelection,
} from "./quick-reply-speech-pose-selector";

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

/**
 * One pose change of a paragraph. `emotion` resolves through the suite's AI
 * expression bindings; `speech` names an already chosen speaking candidate.
 */
export type PetQuickReplyPoseRequest =
	| { kind: "speech"; actionToken: PetRuntimeActionGroupMode; actionGroupId: string; materialId?: string }
	| { kind: "emotion"; actionToken: string; fallbackEmotion?: string };

export interface PetQuickReplySpeechPoses {
	/** Current candidates and frequency; re-read for every paragraph so edits apply at segment boundaries. */
	read(): { candidates: readonly PetSpeechPoseCandidate[]; frequency: PetSpeechPoseFrequency } | undefined;
	present(
		identity: PetQuickReplyExpressionIdentity,
		request: PetQuickReplyPoseRequest,
		presenceLeaseId: string,
	): Promise<PetQuickReplyExpressionDispatchOutcome>;
}

/** Occupies the pet for the whole reply: random free activities pause until release. */
export type OccupyPetForSpeech = (identity: PetQuickReplyExpressionIdentity) => Promise<() => Promise<void>>;

interface ActiveLease {
	kind: "speech" | "emotion" | "expression";
	stop?: () => Promise<void>;
}

interface ReplyPlayback {
	key: string;
	paragraphs: readonly SpokenParagraph[];
	/** At most one emotion per natural paragraph, scanned from what is actually spoken. */
	paragraphEmotions: (EmojiEmotionSignal | null)[];
	replyPose: PetSpeechPoseSelection | null;
	lastPick: PetSpeechPoseSelection | null;
	/** Paragraph whose pose is currently applied; bubbles of one paragraph never change it. */
	currentParagraph: number;
}

const SEEN_ACTION_LIMIT = 128;
const FINISHED_IDENTITY_LIMIT = 128;
/** Bound the pose hand-off so a stuck dispatch cannot hold back the text. */
const POSE_HANDOFF_TIMEOUT_MS = 1_500;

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

export function createPetQuickReplyExpressionLifecycle({
	random = Math.random,
}: { random?: () => number } = {}): PetQuickReplyExpressionLifecycle {
	let activeBubble: PetDesktopReplyBubble | undefined;
	let segment: SpeechPlaybackSegment | undefined;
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
	const selector = createQuickReplySpeechPoseSelector(random);
	let speechPoses: PetQuickReplySpeechPoses | undefined;
	let occupyPet: OccupyPetForSpeech | undefined;
	let playback: ReplyPlayback | undefined;
	let previousReplyPose: PetSpeechPoseSelection | null = null;
	/** Pose currently held through a lease; null while the pet shows its own idle. */
	let currentPoseKey: string | null = null;
	let poseSequence = 0;
	let hold: { key: string; release: () => Promise<void> } | undefined;
	let preparation = 0;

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
	): Promise<boolean> {
		const key = identityKey(identity);
		const previous = activeLeases.get(key);
		// Keep the current pose until its replacement is accepted. A late
		// acknowledgement can only stop the exact pose that issued it.
		const lease: ActiveLease = { kind, stop: previous?.stop };
		activeLeases.set(key, lease);
		const leaseId = JSON.stringify(["quick-reply-pose", key, ++poseSequence]);
		try {
			const outcome = await dispatch(leaseId);
			if (!outcome.accepted) {
				// The replacement was refused; the pose that was showing keeps its lease.
				if (previous) activeLeases.set(key, previous);
				else activeLeases.delete(key);
				return false;
			}
			if (activeLeases.get(key) === lease && isActiveAndEligible(identity)) {
				void previous?.stop?.().catch(() => undefined);
				lease.stop = outcome.stop;
			} else {
				await outcome.stop().catch(() => undefined);
			}
			return true;
		} catch {
			// Runtime action feedback must not affect the persisted chat result.
			if (previous) activeLeases.set(key, previous);
			else activeLeases.delete(key);
			return false;
		}
	}

	function readCandidates(): { candidates: readonly PetSpeechPoseCandidate[]; frequency: PetSpeechPoseFrequency } {
		return speechPoses?.read() ?? { candidates: [], frequency: "reply" };
	}

	function beginPlayback(identity: PetQuickReplyExpressionIdentity, plan: { paragraphs: readonly SpokenParagraph[]; truncated: boolean }): void {
		const key = identityKey(identity);
		const paragraphEmotions = plan.paragraphs.map((paragraph) => {
			// Code, quotes and emoji legends keep their Markdown in `source`, so the
			// router applies its own exclusions; a budget-cut paragraph scans its mask.
			const text = paragraph.source ?? maskSpokenCode(paragraph);
			return text.trim() ? extractEmojiEmotionSignal(text) : null;
		});
		const { candidates, frequency } = readCandidates();
		playback = {
			key,
			paragraphs: plan.paragraphs,
			paragraphEmotions,
			replyPose: frequency === "reply" ? selector.pickSpeechPose(candidates, previousReplyPose) : null,
			lastPick: null,
			currentParagraph: -1,
		};
		if (playback.replyPose) previousReplyPose = playback.replyPose;
		// A whole-reply emoji suggestion is superseded by the per-paragraph scan.
		// A structured suggestion has no paragraph and is consumed once at the end.
		const pending = pendingActions.get(key);
		if (pending?.event.intent.source === "assistant-emoji") pendingActions.delete(key);
	}

	function speechPoseFor(): PetSpeechPoseSelection | null {
		if (!playback) return null;
		const { candidates, frequency } = readCandidates();
		if (!candidates.length) return null;
		if (frequency === "reply") {
			if (isSpeechPoseAvailable(playback.replyPose, candidates)) return playback.replyPose;
			playback.replyPose = selector.pickSpeechPose(candidates, previousReplyPose);
			if (playback.replyPose) previousReplyPose = playback.replyPose;
			return playback.replyPose;
		}
		const picked = selector.pickSpeechPose(candidates, playback.lastPick);
		playback.lastPick = picked;
		return picked;
	}

	function emotionFor(paragraph: number): EmojiEmotionSignal | null {
		return playback?.paragraphEmotions[paragraph] ?? null;
	}

	function attemptKey(attempt: PoseAttempt): string | null {
		if (attempt.kind === "speech") return speechPoseKey(attempt.pose);
		return JSON.stringify([attempt.kind === "structured" ? "expression" : "emotion", attempt.actionToken]);
	}

	type PoseAttempt =
		| { kind: "structured"; actionToken: string; action: PendingAction }
		| { kind: "emotion"; actionToken: string; fallbackEmotion?: string }
		| { kind: "speech"; pose: PetSpeechPoseSelection };

	/**
	 * Plans the pose of a paragraph. Resolves without waiting when the pet's own
	 * idle carries it or the pose already showing is kept; otherwise the promise
	 * settles once the hand-off was accepted, refused or failed.
	 */
	function applyPose(identity: PetQuickReplyExpressionIdentity, paragraph: number, last: boolean): Promise<void> | undefined {
		const key = identityKey(identity);
		// 1. an AI expression for this paragraph, 2. the suite's speaking pose, 3. the pet's own idle.
		// A structured whole-turn suggestion has no paragraph; it is consumed once at the end and wins there.
		const emotion = emotionFor(paragraph);
		const structured = last && playback?.key === key ? pendingActions.get(key) : undefined;
		const attempts: PoseAttempt[] = [];
		// A structured suggestion without a token is still handed to the bridge, which owns the routing.
		if (structured) {
			attempts.push({ kind: "structured", actionToken: structured.event.intent.actionToken ?? "", action: structured });
		}
		if (emotion) attempts.push({ kind: "emotion", actionToken: emotion.actionToken, fallbackEmotion: emotion.fallbackEmotion });
		const speech = speechPoseFor();
		if (speech) attempts.push({ kind: "speech", pose: speech });
		const first = attempts[0];
		if (!first) {
			// Idle carries the paragraph; release whatever pose the reply held.
			if (activeLeases.has(key)) stopLease(key);
			currentPoseKey = null;
			return;
		}
		// The same pose keeps its lease: no replay, no second flip.
		if (attemptKey(first) === currentPoseKey) return;
		return runPose(identity, attempts);
	}

	async function runPose(identity: PetQuickReplyExpressionIdentity, attempts: readonly PoseAttempt[]): Promise<void> {
		const key = identityKey(identity);
		let settledKey: string | null = null;
		for (const attempt of attempts) {
			const keyOfAttempt = attemptKey(attempt);
			if (keyOfAttempt === currentPoseKey) {
				settledKey = keyOfAttempt;
				break;
			}
			let accepted: boolean;
			if (attempt.kind === "structured") {
				pendingActions.delete(key);
				const action = attempt.action;
				accepted = await present(identity, "expression", (lease) => action.dispatch(action.event, lease));
			} else {
				accepted = await present(identity, attempt.kind, (lease) => speechPoses!.present(identity, attempt.kind === "emotion"
					? { kind: "emotion", actionToken: attempt.actionToken, ...(attempt.fallbackEmotion ? { fallbackEmotion: attempt.fallbackEmotion } : {}) }
					: { kind: "speech", ...attempt.pose }, lease));
			}
			if (accepted) {
				settledKey = keyOfAttempt;
				break;
			}
		}
		if (settledKey === null) {
			if (activeLeases.has(key)) stopLease(key);
			currentPoseKey = null;
			return;
		}
		currentPoseKey = settledKey;
	}

	/**
	 * Reserves the pet for the whole reply so free activity cannot pull the
	 * sprite away mid-sentence. Nothing to wait for once the hold is in place.
	 */
	function holdFor(identity: PetQuickReplyExpressionIdentity): Promise<void> | undefined {
		const occupy = occupyPet;
		if (!occupy) return;
		const key = identityKey(identity);
		if (hold?.key === key) return;
		const previous = hold;
		hold = undefined;
		void previous?.release().catch(() => undefined);
		return (async () => {
			let release: (() => Promise<void>);
			try {
				release = await occupy(identity);
			} catch {
				return;
			}
			if (disposed || !isActiveAndEligible(identity)) {
				void release().catch(() => undefined);
				return;
			}
			hold = { key, release };
		})();
	}

	async function syncExpression(identity: PetQuickReplyExpressionIdentity): Promise<void> {
		if (!isActiveAndEligible(identity)) return;
		const key = identityKey(identity);
		const pending = pendingActions.get(key);
		if (!pending) return;
		if (!playback || playback.key !== key) {
			// Single preview bubble without speech: show the whole-reply expression at once.
			pendingActions.delete(key);
			await present(identity, "expression", (lease) => pending.dispatch(pending.event, lease));
			return;
		}
		if (pending.event.intent.source === "assistant-emoji") {
			pendingActions.delete(key);
			return;
		}
		// A structured suggestion waits for the final paragraph; it is applied there.
		if (segment?.last) await applyPose(identity, segment.paragraph, true);
	}

	function finishIdentity(key: string): void {
		rememberFinishedIdentity(key);
		pendingActions.delete(key);
		stopLease(key);
		if (playback?.key === key) {
			playback = undefined;
			currentPoseKey = null;
		}
		if (hold?.key === key) {
			const finished = hold;
			hold = undefined;
			void finished.release().catch(() => undefined);
		}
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

		onBubbleShown(bubble, speech) {
			if (disposed) return;
			activeBubble = bubble;
			segment = undefined;
			preparation += 1;
			currentPoseKey = null;
			const identity = bubbleIdentity(bubble);
			if (!identity || bubble.outcome !== "completed" || !isLatestStarted(identity)) {
				if (identity) finishIdentity(identityKey(identity));
				return;
			}
			if (speech) beginPlayback(identity, speech);
			else void syncExpression(identity);
		},

		bindSpeechPoses(binding) {
			speechPoses = binding;
		},

		bindSpeechOccupancy(binding) {
			occupyPet = binding;
		},

		prepareSpeechSegment(bubble, next) {
			if (disposed || activeBubble !== bubble) return;
			if (segment && next.index <= segment.index) return;
			segment = next;
			const identity = bubbleIdentity(bubble);
			if (!identity || !isActiveAndEligible(identity) || !playback || playback.key !== identityKey(identity)) return;
			const ticket = ++preparation;
			// A paragraph split into several bubbles keeps one pose: no redraw, no replay.
			let pose: Promise<void> | undefined;
			if (playback.currentParagraph !== next.paragraph) {
				playback.currentParagraph = next.paragraph;
				pose = applyPose(identity, next.paragraph, next.last);
			}
			const holdReady = holdFor(identity);
			if (!pose && !holdReady) return;
			return (async () => {
				// Text must appear even if a dispatcher never answers.
				let timeout: ReturnType<typeof setTimeout> | undefined;
				try {
					await Promise.race([
						Promise.all([pose, holdReady]),
						new Promise<void>((resolve) => { timeout = setTimeout(resolve, POSE_HANDOFF_TIMEOUT_MS); }),
					]);
				} finally {
					clearTimeout(timeout);
				}
				if (ticket !== preparation) return;
			})();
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
			const intent = (event as AiPetActionSuggestedEvent).intent;
			// Spoken replies pick expressions per paragraph locally; a whole-reply
			// emoji guess would only duplicate or contradict that choice.
			if (playback?.key === key && intent.source === "assistant-emoji") return;
			const pending: PendingAction = { identity, event: event as AiPetActionSuggestedEvent, dispatch };
			if (!activeBubble || bubbleMatchesAction(activeBubble, identity)) {
				pendingActions.set(key, pending);
				void syncExpression(identity);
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
			speechPoses = undefined;
			occupyPet = undefined;
			dismissBubble = undefined;
			preparation += 1;
			for (const key of activeLeases.keys()) stopLease(key);
			const held = hold;
			hold = undefined;
			void held?.release().catch(() => undefined);
		},
	};
}

interface PendingAction {
	identity: PetQuickReplyExpressionIdentity;
	event: AiPetActionSuggestedEvent;
	dispatch: (event: AiPetActionSuggestedEvent, presenceLeaseId: string) => Promise<PetQuickReplyExpressionDispatchOutcome>;
}

export interface PetQuickReplyExpressionLifecycle {
	canOfferBubble(payload: PetDesktopReplyBubblePayload): boolean;
	onSuiteChanged(suiteId: string | undefined): void;
	/** `speech` is present for a spoken quick reply; the plan is known before any bubble is measured. */
	onBubbleShown(bubble: PetDesktopReplyBubble, speech?: { paragraphs: readonly SpokenParagraph[]; truncated: boolean }): void;
	/**
	 * Chooses and applies the pose of the bubble's paragraph before the bubble is
	 * positioned, and occupies the pet for the whole reply. Returns `undefined`
	 * when nothing has to settle; otherwise the promise resolves once the pose
	 * hand-off settled or timed out, and the text must not wait longer than that.
	 */
	prepareSpeechSegment(bubble: PetDesktopReplyBubble, segment: SpeechPlaybackSegment): Promise<void> | undefined;
	bindSpeechPoses(binding: PetQuickReplySpeechPoses): void;
	bindSpeechOccupancy(binding: OccupyPetForSpeech): void;
	onBubbleDismissed(bubble: PetDesktopReplyBubble): void;
	onQuickTurnStarted(identity: PetQuickReplyExpressionIdentity): void;
	onActionSuggested(
		event: unknown,
		dispatch: (event: AiPetActionSuggestedEvent, presenceLeaseId: string) => Promise<PetQuickReplyExpressionDispatchOutcome>,
	): void;
	bindBubbleDismiss(handler: () => void): () => void;
	dispose(): void;
}
