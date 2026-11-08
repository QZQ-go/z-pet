import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";

export const PET_CHAT_THINKING_MIN_VISIBLE_MS = 700;

type TimerHandle = ReturnType<typeof setTimeout>;

export type AiChatThinkingPresenceVisibilityHandleResult<TDispatchResult> =
  | {
      status: "dispatched";
      result: TDispatchResult;
    }
  | {
      status: "scheduled";
      delayMs: number;
    };

export interface AiChatThinkingPresenceVisibilityController<TDispatchResult> {
  handle(
    signal: AiChatPresenceFeedbackSignal,
  ): Promise<AiChatThinkingPresenceVisibilityHandleResult<TDispatchResult>>;
  cancelPending(): void;
}

export interface CreateAiChatThinkingPresenceVisibilityControllerOptions<TDispatchResult> {
  minVisibleMs?: number;
  getNowMs?: () => number;
  setTimeoutFn?: (callback: () => void, delayMs: number) => TimerHandle;
  clearTimeoutFn?: (handle: TimerHandle) => void;
  isAcceptedResult(result: TDispatchResult): boolean;
  dispatchSignal(
    signal: AiChatPresenceFeedbackSignal,
  ): Promise<TDispatchResult>;
  onDelayedDispatch?(
    signal: AiChatPresenceFeedbackSignal,
    result: TDispatchResult,
  ): void;
  onDelayedDispatchError?(
    signal: AiChatPresenceFeedbackSignal,
    error: unknown,
  ): void;
}

function createRoundKey(signal: Pick<AiChatPresenceFeedbackSignal, "conversationId"> & { messageId?: string; turnId?: string }): string {
  return `${signal.conversationId}\u0000${signal.messageId ?? ""}\u0000${signal.turnId ?? ""}`;
}

export function createAiChatThinkingPresenceVisibilityController<TDispatchResult>({
  minVisibleMs = PET_CHAT_THINKING_MIN_VISIBLE_MS,
  getNowMs = () => Date.now(),
  setTimeoutFn = (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeoutFn = (handle) => clearTimeout(handle),
  isAcceptedResult,
  dispatchSignal,
  onDelayedDispatch,
  onDelayedDispatchError,
}: CreateAiChatThinkingPresenceVisibilityControllerOptions<TDispatchResult>): AiChatThinkingPresenceVisibilityController<TDispatchResult> {
  let activeThinking:
    | {
        roundKey: string;
        startedAtMs: number;
      }
    | undefined;
  let pendingStop: TimerHandle | undefined;
  let pendingEndSignal: AiChatPresenceFeedbackSignal | undefined;

  function cancelPending(): void {
    if (pendingStop === undefined) {
      return;
    }

    clearTimeoutFn(pendingStop);
    pendingStop = undefined;
    pendingEndSignal = undefined;
  }

  async function dispatchAndKeepAcceptedStart(
    signal: AiChatPresenceFeedbackSignal,
  ): Promise<TDispatchResult> {
    const roundKey = createRoundKey(signal);
    try {
      const result = await dispatchSignal(signal);
      if (!isAcceptedResult(result) && activeThinking?.roundKey === roundKey) {
        activeThinking = undefined;
      }
      return result;
    } catch (error) {
      if (activeThinking?.roundKey === roundKey) {
        activeThinking = undefined;
      }
      throw error;
    }
  }

  async function dispatchEndedSignal(
    signal: AiChatPresenceFeedbackSignal,
  ): Promise<TDispatchResult> {
    cancelPending();
    const result = await dispatchSignal(signal);
    return result;
  }

  return {
    async handle(signal) {
      if (signal.type === "presence-renewed") {
        return { status: "dispatched", result: await dispatchSignal(signal) };
      }
      if (signal.type === "presence-started") {
        const pendingEnd = pendingEndSignal;
        cancelPending();
        if (pendingEnd) {
          activeThinking = undefined;
          await dispatchSignal(pendingEnd);
        }
        activeThinking = {
          roundKey: createRoundKey(signal),
          startedAtMs: getNowMs(),
        };

        return {
          status: "dispatched",
          result: await dispatchAndKeepAcceptedStart(signal),
        };
      }

      const active = activeThinking;
      const roundKey = createRoundKey(signal);

      if (!active || active.roundKey !== roundKey) {
        return {
          status: "dispatched",
          result: await dispatchSignal(signal),
        };
      }

      if (signal.reason !== "first-text-delta") {
        activeThinking = undefined;
        return {
          status: "dispatched",
          result: await dispatchEndedSignal(signal),
        };
      }

      const remainingMs = Math.max(
        0,
        minVisibleMs - (getNowMs() - active.startedAtMs),
      );

      if (remainingMs <= 0) {
        activeThinking = undefined;
        return {
          status: "dispatched",
          result: await dispatchEndedSignal(signal),
        };
      }

      cancelPending();
      pendingEndSignal = signal;
      pendingStop = setTimeoutFn(() => {
        pendingStop = undefined;
        pendingEndSignal = undefined;

        if (activeThinking?.roundKey !== roundKey) {
          return;
        }

        activeThinking = undefined;
        dispatchSignal(signal)
          .then((result) => {
            onDelayedDispatch?.(signal, result);
          })
          .catch((error) => {
            onDelayedDispatchError?.(signal, error);
          });
      }, remainingMs);

      return {
        status: "scheduled",
        delayMs: remainingMs,
      };
    },
    cancelPending,
  };
}
