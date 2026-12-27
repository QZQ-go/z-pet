import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import { extractEmojiEmotionSignal } from "../ai/emoji-emotion-router";
import type { PetSpeechPoseFrequency } from "../suite/pet-speech-pose";
import { speechEmotionText, type SpokenParagraph } from "../chat/quick-reply-speech";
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
	/** Reconcile parallel work only between paragraphs. False means its pose takes priority. */
	prepareParagraph?(identity: PetQuickReplyExpressionIdentity): Promise<boolean>;
	/** Resolve redirects before deciding whether an expression needs a new lease. */
	emotionTarget?(request: Extract<PetQuickReplyPoseRequest, { kind: "emotion" }>): PetSpeechPoseSelection | undefined;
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

interface ReplyPlayback {
	key: string;
	paragraphs: readonly SpokenParagraph[];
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
	const activeLeases = new Map<string, () => Promise<void>>();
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
	let cancelWait: (() => void) | undefined;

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
		void lease().catch(() => undefined);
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
		dispatch: (leaseId: string) => Promise<PetQuickReplyExpressionDispatchOutcome>,
	): Promise<boolean> {
		const key = identityKey(identity);
		const ticket = preparation;
		const leaseId = JSON.stringify(["quick-reply-pose", key, ++poseSequence]);
		try {
			const outcome = await dispatch(leaseId);
			if (!outcome.accepted) return false;
			// Leave the previous lease alone until the replacement is accepted.
			// A late acknowledgement can only release its own lease.
			if (ticket !== preparation || !isActiveAndEligible(identity)) {
				void outcome.stop().catch(() => undefined);
				return false;
			}
			stopLease(key);
			activeLeases.set(key, outcome.stop);
			return true;
		} catch {
			// Runtime action feedback must not affect the persisted chat result.
			return false;
		}
	}

	function readCandidates(): { candidates: readonly PetSpeechPoseCandidate[]; frequency: PetSpeechPoseFrequency } {
		return speechPoses?.read() ?? { candidates: [], frequency: "reply" };
	}

	function beginPlayback(identity: PetQuickReplyExpressionIdentity, plan: { paragraphs: readonly SpokenParagraph[]; truncated: boolean }): void {
		const key = identityKey(identity);
		playback = {
			key,
			paragraphs: plan.paragraphs,
			replyPose: null,
			lastPick: null,
			currentParagraph: -1,
		};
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

	async function applyPose(identity: PetQuickReplyExpressionIdentity, next: SpeechPlaybackSegment, ticket: number): Promise<void> {
		const key = identityKey(identity);
		const current = () => ticket === preparation && isActiveAndEligible(identity);
		const binding = speechPoses;
		// The host delivers its single structured suggestion synchronously after
		// accepting the bubble. Await that turn before choosing even a one-line pose.
		const available = await binding?.prepareParagraph?.(identity);
		if (!current()) return;
		if (available === false) {
			stopLease(key);
			currentPoseKey = null;
			return;
		}
		const structured = next.last ? pendingActions.get(key) : undefined;
		if (structured) {
			pendingActions.delete(key);
			const actionToken = structured.event.intent.actionToken;
			const target = actionToken && binding?.emotionTarget?.({ kind: "emotion", actionToken });
			if (target && speechPoseKey(target) === currentPoseKey) return;
			const accepted = await present(identity, lease => structured.dispatch(structured.event, lease));
			if (!current()) return;
			if (accepted) {
				currentPoseKey = null;
				return;
			}
		}
		const paragraph = next.spokenParagraph ?? playback?.paragraphs[next.paragraph];
		const emotion = paragraph && extractEmojiEmotionSignal(speechEmotionText(paragraph));
		if (emotion && binding) {
			const request = { kind: "emotion" as const, actionToken: emotion.actionToken, fallbackEmotion: emotion.fallbackEmotion };
			const poseKey = binding.emotionTarget
				? speechPoseKey(binding.emotionTarget(request))
				: JSON.stringify(["emotion", emotion.actionToken]);
			if (poseKey && poseKey === currentPoseKey) return;
			if (poseKey) {
				const accepted = await present(identity, lease => binding.present(identity, request, lease));
				if (!current()) return;
				if (accepted) {
					currentPoseKey = poseKey;
					return;
				}
			}
		}
		// A successful expression never draws (or consumes) an ordinary pose.
		const pose = speechPoseFor();
		if (pose && binding) {
			const poseKey = speechPoseKey(pose);
			if (poseKey === currentPoseKey) return;
			const accepted = await present(identity, lease => binding.present(identity, { kind: "speech", ...pose }, lease));
			if (!current()) return;
			if (accepted) {
				currentPoseKey = poseKey;
				return;
			}
		}
		stopLease(key);
		currentPoseKey = null;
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
			await present(identity, (lease) => pending.dispatch(pending.event, lease));
			return;
		}
		// Spoken replies consume the suggestion only at the final paragraph
		// boundary. A delayed suggestion must never replace a visible pose.
	}

	function finishIdentity(key: string): void {
		rememberFinishedIdentity(key);
		pendingActions.delete(key);
		stopLease(key);
		if (playback?.key === key) {
			cancelWait?.();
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
			// A paragraph split into several bubbles keeps one pose: no redraw, no replay.
			if (playback.currentParagraph === next.paragraph) return;
			playback.currentParagraph = next.paragraph;
			cancelWait?.();
			const ticket = ++preparation;
			// Lock out free activity before playing a pose, including a pose that
			// uses a free-activity group or a structured random-activity request.
			const holdReady = holdFor(identity);
			const pose = applyPose(identity, next, ticket);
			return (async () => {
				// Text must appear even if a dispatcher never answers.
				const deadline = new Promise<void>((resolve) => {
					const timeout = setTimeout(resolve, POSE_HANDOFF_TIMEOUT_MS);
					cancelWait = () => {
						clearTimeout(timeout);
						cancelWait = undefined;
						resolve();
					};
				});
				await Promise.race([Promise.all([pose, holdReady]).catch(() => undefined), deadline]);
				// Expire the candidate chain as well as the wait. In particular a
				// late refusal must not dispatch a fallback during the typing phase.
				if (ticket === preparation) {
					cancelWait?.();
					preparation += 1;
				}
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
			cancelWait?.();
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
