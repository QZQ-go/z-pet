import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import { PET_FLIP_TRANSITION_MS, PET_PRESENCE_HEARTBEAT_INTERVAL_MS } from "../runtime/pet-runtime-contract";
import { getAiChatPresenceLeaseId, type AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";
import { PET_CHAT_THINKING_MIN_VISIBLE_MS } from "./pet-chat-thinking-presence-visibility";

// Leave a readable frame after the standard flip, not just time spent flipping.
export const PET_CHAT_WORKING_MIN_VISIBLE_MS = PET_FLIP_TRANSITION_MS + PET_CHAT_THINKING_MIN_VISIBLE_MS;

type EndReason = Extract<AiChatPresenceFeedbackSignal, { type: "presence-ended" }>["reason"];
type StartSignal = Extract<AiChatPresenceFeedbackSignal, { type: "presence-started" }>;

interface Options {
  dispatchPresence(signal: AiChatPresenceFeedbackSignal): Promise<void>;
  dispatchAction(event: AiPetActionSuggestedEvent): Promise<void>;
  dispatchDesktopPresence?(signal: AiChatPresenceFeedbackSignal): Promise<void>;
  dispatchDesktopAction?(event: AiPetActionSuggestedEvent): Promise<void>;
  onPresenceError(signal: AiChatPresenceFeedbackSignal, error: unknown): void;
  onActionError(error: unknown): void;
}

/** Serializes visual feedback only; chat text and execution facts never wait here. */
export function createPetChatFeedbackPresentation(options: Options) {
  let queue = Promise.resolve();
  let generation = 0;
  let disposed = false;
  let waitingForApproval = false;
  let onDesktop = false;
  let requestedDesktop = false;
  let releaseWait: (() => void) | undefined;
  let active: { signal: StartSignal; startedAt: number; minVisibleMs: number } | undefined;
  let heartbeatTimer: ReturnType<typeof setTimeout> | undefined;

  function dispatchPresence(signal: AiChatPresenceFeedbackSignal): Promise<void> {
    const dispatch = onDesktop && options.dispatchDesktopPresence
      ? options.dispatchDesktopPresence
      : options.dispatchPresence;
    return dispatch(signal);
  }

  function ownsPresence(signal: AiChatPresenceFeedbackSignal): boolean {
    return active !== undefined && getAiChatPresenceLeaseId(active.signal) === getAiChatPresenceLeaseId(signal);
  }

  function clearHeartbeat(): void {
    clearTimeout(heartbeatTimer);
    heartbeatTimer = undefined;
  }

  function scheduleHeartbeat(): void {
    clearHeartbeat();
    const owner = active;
    const ownerGeneration = generation;
    if (!owner || disposed || waitingForApproval) return;
    heartbeatTimer = setTimeout(async () => {
      heartbeatTimer = undefined;
      if (active !== owner || generation !== ownerGeneration) return;
      const signal: AiChatPresenceFeedbackSignal = { ...owner.signal, type: "presence-renewed" };
      try {
        await dispatchPresence(signal);
      } catch (error) {
        options.onPresenceError(signal, error);
      } finally {
        if (active === owner && generation === ownerGeneration) scheduleHeartbeat();
      }
    }, PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
  }

  async function startPresence(signal: StartSignal): Promise<void> {
    const startedGeneration = generation;
    clearHeartbeat();
    await dispatchPresence(signal);
    active = {
      signal,
      startedAt: Date.now(),
      minVisibleMs: signal.slot === "working" ? PET_CHAT_WORKING_MIN_VISIBLE_MS : 0,
    };
    if (startedGeneration === generation) scheduleHeartbeat();
  }

  function enqueue(effect: () => Promise<void>, onError: (error: unknown) => void): void {
    queue = queue.then(effect).catch(onError);
  }

  async function stopActive(reason: EndReason): Promise<void> {
    clearHeartbeat();
    const previous = active;
    active = undefined;
    if (!previous) return;
    const signal: AiChatPresenceFeedbackSignal = { ...previous.signal, type: "presence-ended", reason };
    try {
      await dispatchPresence(signal);
    } catch (error) {
      options.onPresenceError(signal, error);
    }
  }

  function interrupt(reason: "failed" | "cancelled" | "superseded"): void {
    generation += 1;
    clearHeartbeat();
    releaseWait?.();
    // Keep cleanup behind any in-flight start, but ahead of the next round.
    enqueue(() => stopActive(reason), options.onActionError);
  }

  return {
    setOnDesktop(nextOnDesktop: boolean): void {
      if (disposed || requestedDesktop === nextOnDesktop) return;
      requestedDesktop = nextOnDesktop;
      const scheduledGeneration = generation;
      releaseWait?.();
      enqueue(async () => {
        if (onDesktop === requestedDesktop) return;
        const previous = active?.signal;
        await stopActive("superseded");
        onDesktop = requestedDesktop;
        if (previous && generation === scheduledGeneration && !waitingForApproval && !disposed) {
          await startPresence(previous).catch((error) => options.onPresenceError(previous, error));
        }
      }, options.onActionError);
    },

    enqueuePresence(signal: AiChatPresenceFeedbackSignal): void {
      if (disposed || waitingForApproval) return;
      const scheduledGeneration = generation;
      enqueue(async () => {
        if (scheduledGeneration !== generation) return;
        if (signal.type === "presence-renewed") {
          if (ownsPresence(signal)) await dispatchPresence(signal);
          return;
        }
        if (signal.type === "presence-started") {
          await startPresence(signal);
          return;
        }

        const previous = ownsPresence(signal) ? active : undefined;
        const canWait = signal.reason === "execution-ended" || signal.reason === "first-text-delta" || signal.reason === "completed";
        const remainingMs = previous && canWait && requestedDesktop === onDesktop
          ? Math.max(0, previous.minVisibleMs - (Date.now() - previous.startedAt))
          : 0;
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
        if (previous) clearHeartbeat();
        await dispatchPresence(signal);
        if (previous) {
          active = undefined;
        }
      }, (error) => options.onPresenceError(signal, error));
    },

    enqueueAction(event: AiPetActionSuggestedEvent): void {
      if (disposed || waitingForApproval) return;
      const scheduledGeneration = generation;
      enqueue(async () => {
        if (scheduledGeneration !== generation) return;
        const dispatch = onDesktop && options.dispatchDesktopAction
          ? options.dispatchDesktopAction
          : options.dispatchAction;
        await dispatch(event);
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
