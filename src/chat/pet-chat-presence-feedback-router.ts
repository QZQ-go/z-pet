import type { AiChatEvent } from "../ai/ai-chat-events";

export type AiChatPresenceSlot =
  | "thinking"
  | "replying"
  | "acknowledge"
  | "failed";

export type AiChatPresenceFeedbackSignal =
  | {
      type: "presence-started";
      slot: "thinking";
      conversationId: string;
      messageId: string;
    }
  | {
      type: "presence-ended";
      slot: "thinking";
      conversationId: string;
      messageId?: string;
      reason: "first-text-delta" | "completed" | "failed" | "cancelled";
    };
type AiChatPresenceFeedbackEndReason = Extract<
  AiChatPresenceFeedbackSignal,
  { type: "presence-ended" }
>["reason"];

export interface AiChatPresenceFeedbackRouterState {
  activeThinkingRound?: {
    conversationId: string;
    messageId: string;
  };
  startedThinkingRoundKeys: ReadonlySet<string>;
}

export interface RouteAiChatPresenceFeedbackResult {
  state: AiChatPresenceFeedbackRouterState;
  signals: AiChatPresenceFeedbackSignal[];
}

export function createAiChatPresenceFeedbackRouterState(): AiChatPresenceFeedbackRouterState {
  return {
    startedThinkingRoundKeys: new Set(),
  };
}

function createRoundKey(conversationId: string, messageId: string): string {
  return `${conversationId}\u0000${messageId}`;
}

function endThinkingIfActive(
  state: AiChatPresenceFeedbackRouterState,
  event: Pick<AiChatEvent, "type" | "conversationId"> & { messageId?: string },
  reason: AiChatPresenceFeedbackEndReason,
): RouteAiChatPresenceFeedbackResult {
  const activeRound = state.activeThinkingRound;

  if (
    !activeRound ||
    activeRound.conversationId !== event.conversationId ||
    (event.messageId !== undefined && activeRound.messageId !== event.messageId)
  ) {
    return { state, signals: [] };
  }

  return {
    state: {
      ...state,
      activeThinkingRound: undefined,
    },
    signals: [
      {
        type: "presence-ended",
        slot: "thinking",
        conversationId: activeRound.conversationId,
        messageId: activeRound.messageId,
        reason,
      },
    ],
  };
}

export function routeAiChatPresenceFeedbackEvent(
  event: AiChatEvent,
  state: AiChatPresenceFeedbackRouterState,
): RouteAiChatPresenceFeedbackResult {
  if (event.type === "chat-started") {
    const roundKey = createRoundKey(event.conversationId, event.messageId);

    if (state.startedThinkingRoundKeys.has(roundKey)) {
      return { state, signals: [] };
    }

    return {
      state: {
        ...state,
        activeThinkingRound: {
          conversationId: event.conversationId,
          messageId: event.messageId,
        },
        startedThinkingRoundKeys: new Set([
          ...state.startedThinkingRoundKeys,
          roundKey,
        ]),
      },
      signals: [
        {
          type: "presence-started",
          slot: "thinking",
          conversationId: event.conversationId,
          messageId: event.messageId,
        },
      ],
    };
  }

  if (event.type === "chat-text-delta") {
    return endThinkingIfActive(state, event, "first-text-delta");
  }

  if (event.type === "chat-completed") {
    return endThinkingIfActive(state, event, "completed");
  }

  if (event.type === "chat-failed") {
    return endThinkingIfActive(state, event, "failed");
  }

  if (event.type === "chat-cancelled") {
    return endThinkingIfActive(state, event, "cancelled");
  }

  return { state, signals: [] };
}
