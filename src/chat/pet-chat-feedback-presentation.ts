import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import { PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";
import { PET_CHAT_THINKING_MIN_VISIBLE_MS } from "./pet-chat-thinking-presence-visibility";

// Leave a readable frame after the standard flip, not just time spent flipping.
export const PET_CHAT_WORKING_MIN_VISIBLE_MS = PET_FLIP_TRANSITION_MS + PET_CHAT_THINKING_MIN_VISIBLE_MS;

type EndReason = Extract<AiChatPresenceFeedbackSignal, { type: "presence-ended" }>["reason"];
type StartSignal = Extract<AiChatPresenceFeedbackSignal, { type: "presence-started" }>;

interface Options {
  dispatchPresence(signal: AiChatPresenceFeedbackSignal): Promise<void>;
  dispatchAction(event: AiPetActionSuggestedEvent): Promise<void>;
  onPresenceError(signal: AiChatPresenceFeedbackSignal, error: unknown): void;
  onActionError(error: unknown): void;
}

function samePresence(left: AiChatPresenceFeedbackSignal, right: AiChatPresenceFeedbackSignal): boolean {
  return left.conversationId === right.conversationId && left.messageId === right.messageId && left.slot === right.slot;
}

/** Serializes visual feedback only; chat text and execution facts never wait here. */
export function createPetChatFeedbackPresentation(options: Options) {
  let queue = Promise.resolve();
  let generation = 0;
  let disposed = false;
  let waitingForApproval = false;
  let releaseWait: (() => void) | undefined;
  let active: { signal: StartSignal; startedAt: number; minVisibleMs: number } | undefined;
  let completedWork: StartSignal | undefined;

  function enqueue(effect: () => Promise<void>, onError: (error: unknown) => void): void {
    queue = queue.then(effect).catch(onError);
  }

  async function stopActive(reason: EndReason): Promise<void> {
    const previous = active;
    active = undefined;
    completedWork = undefined;
    if (!previous) return;
    const signal: AiChatPresenceFeedbackSignal = { ...previous.signal, type: "presence-ended", reason };
    try {
      await options.dispatchPresence(signal);
    } catch (error) {
      options.onPresenceError(signal, error);
    }
  }

  function interrupt(reason: "failed" | "cancelled" | "superseded"): void {
    generation += 1;
    releaseWait?.();
    // Keep cleanup behind any in-flight start, but ahead of the next round.
    enqueue(() => stopActive(reason), options.onActionError);
  }

  return {
    enqueuePresence(signal: AiChatPresenceFeedbackSignal): void {
      if (disposed || waitingForApproval) return;
      const scheduledGeneration = generation;
      enqueue(async () => {
        if (scheduledGeneration !== generation) return;
        if (signal.type === "presence-started") {
          const isPostWorkThinking = signal.slot === "thinking" && completedWork?.conversationId === signal.conversationId
            && completedWork.messageId === signal.messageId;
          completedWork = undefined;
          await options.dispatchPresence(signal);
          active = {
            signal,
            startedAt: Date.now(),
            minVisibleMs: signal.slot === "working" ? PET_CHAT_WORKING_MIN_VISIBLE_MS
              : isPostWorkThinking ? PET_CHAT_WORKING_MIN_VISIBLE_MS : 0,
          };
          return;
        }

        const previous = active && samePresence(active.signal, signal) ? active : undefined;
        const canWait = signal.reason === "execution-ended" || signal.reason === "first-text-delta" || signal.reason === "completed";
        const remainingMs = previous && canWait ? Math.max(0, previous.minVisibleMs - (Date.now() - previous.startedAt)) : 0;
        if (remainingMs > 0) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(finish, remainingMs);
            function finish() {
              clearTimeout(timer);
              releaseWait = undefined;
              resolve();
            }
            releaseWait = finish;
          });
        }
        if (scheduledGeneration !== generation) return;
        await options.dispatchPresence(signal);
        if (previous) {
          active = undefined;
          completedWork = signal.slot === "working" && signal.reason === "execution-ended" ? previous.signal : undefined;
        }
      }, (error) => options.onPresenceError(signal, error));
    },

    enqueueAction(event: AiPetActionSuggestedEvent): void {
      if (disposed || waitingForApproval) return;
      const scheduledGeneration = generation;
      enqueue(async () => {
        if (scheduledGeneration === generation) await options.dispatchAction(event);
      }, options.onActionError);
    },

    interrupt,

    setApprovalWaiting(waiting: boolean, resumeSignal?: StartSignal): void {
      if (disposed || waiting === waitingForApproval) return;
      waitingForApproval = waiting;
      if (waiting) {
        // Waiting supersedes only the visual state; the native task remains pending.
        interrupt('superseded');
      } else if (resumeSignal) {
        this.enqueuePresence(resumeSignal);
      }
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      interrupt("cancelled");
    },
  };
}
