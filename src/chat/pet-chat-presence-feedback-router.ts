import type { AiChatEvent, AiPetActionSuggestedEvent } from "../ai/ai-chat-events";

export type AiChatPresenceSlot = "thinking" | "working";

export type AiChatPresenceFeedbackSignal =
  | {
      type: "presence-renewed";
      slot: AiChatPresenceSlot;
      conversationId: string;
      messageId: string;
    }
  | {
      type: "presence-started";
      slot: AiChatPresenceSlot;
      conversationId: string;
      messageId: string;
    }
  | {
      type: "presence-ended";
      slot: AiChatPresenceSlot;
      conversationId: string;
      messageId: string;
      reason:
        | "first-text-delta"
        | "execution-started"
        | "execution-ended"
        | "completed"
        | "failed"
        | "cancelled"
        | "superseded";
    };

interface AiChatPresenceRoundState {
  conversationId: string;
  messageId: string;
  activeExecutionIds: ReadonlySet<string>;
  awaitingText: boolean;
  activePresence?: AiChatPresenceSlot;
  queuedAction?: AiPetActionSuggestedEvent;
}

export interface AiChatPresenceFeedbackRouterState {
  activeRound?: AiChatPresenceRoundState;
  terminalRoundKeys: readonly string[];
}

export interface RouteAiChatPresenceFeedbackResult {
  state: AiChatPresenceFeedbackRouterState;
  signals: AiChatPresenceFeedbackSignal[];
  actionSuggestions: AiPetActionSuggestedEvent[];
}

const MAX_TERMINAL_ROUND_KEYS = 32;

export function createAiChatPresenceFeedbackRouterState(): AiChatPresenceFeedbackRouterState {
  return { terminalRoundKeys: [] };
}

function createRoundKey(conversationId: string, messageId: string): string {
  return `${conversationId}\u0000${messageId}`;
}

function emptyResult(state: AiChatPresenceFeedbackRouterState): RouteAiChatPresenceFeedbackResult {
  return { state, signals: [], actionSuggestions: [] };
}

function eventMatchesRound(event: AiChatEvent, round: AiChatPresenceRoundState): boolean {
  if (event.conversationId !== round.conversationId) return false;
  return !("messageId" in event) || event.messageId === undefined || event.messageId === round.messageId;
}

function transitionPresence(
  round: AiChatPresenceRoundState,
  nextPresence: AiChatPresenceSlot | undefined,
  endReason: Extract<AiChatPresenceFeedbackSignal, { type: "presence-ended" }>["reason"],
): { round: AiChatPresenceRoundState; signals: AiChatPresenceFeedbackSignal[] } {
  if (round.activePresence === nextPresence) return { round, signals: [] };

  const signals: AiChatPresenceFeedbackSignal[] = [];
  if (round.activePresence) {
    signals.push({
      type: "presence-ended",
      slot: round.activePresence,
      conversationId: round.conversationId,
      messageId: round.messageId,
      reason: endReason,
    });
  }
  if (nextPresence) {
    signals.push({
      type: "presence-started",
      slot: nextPresence,
      conversationId: round.conversationId,
      messageId: round.messageId,
    });
  }

  return { round: { ...round, activePresence: nextPresence }, signals };
}

function isStructuredAction(event: AiPetActionSuggestedEvent): boolean {
  return event.intent.source !== "assistant-emoji";
}

function rememberTerminalRound(
  state: AiChatPresenceFeedbackRouterState,
  round: AiChatPresenceRoundState,
): AiChatPresenceFeedbackRouterState {
  const roundKey = createRoundKey(round.conversationId, round.messageId);
  return {
    terminalRoundKeys: [
      ...state.terminalRoundKeys.filter((key) => key !== roundKey),
      roundKey,
    ].slice(-MAX_TERMINAL_ROUND_KEYS),
  };
}

export function routeAiChatPresenceFeedbackEvent(
  event: AiChatEvent,
  state: AiChatPresenceFeedbackRouterState,
): RouteAiChatPresenceFeedbackResult {
  if (event.type === "chat-started") {
    const roundKey = createRoundKey(event.conversationId, event.messageId);
    if (
      state.terminalRoundKeys.includes(roundKey) ||
      (state.activeRound?.conversationId === event.conversationId &&
        state.activeRound.messageId === event.messageId)
    ) {
      return emptyResult(state);
    }

    const signals: AiChatPresenceFeedbackSignal[] = [];
    if (state.activeRound?.activePresence) {
      signals.push({
        type: "presence-ended",
        slot: state.activeRound.activePresence,
        conversationId: state.activeRound.conversationId,
        messageId: state.activeRound.messageId,
        reason: "superseded",
      });
    }

    const activeRound: AiChatPresenceRoundState = {
      conversationId: event.conversationId,
      messageId: event.messageId,
      activeExecutionIds: new Set(),
      awaitingText: true,
      activePresence: "thinking",
    };
    signals.push({
      type: "presence-started",
      slot: "thinking",
      conversationId: event.conversationId,
      messageId: event.messageId,
    });
    return {
      state: { ...state, activeRound },
      signals,
      actionSuggestions: [],
    };
  }

  const round = state.activeRound;
  if (!round || !eventMatchesRound(event, round)) return emptyResult(state);

  if (event.type === "chat-execution-started") {
    if (round.activeExecutionIds.has(event.executionId)) return emptyResult(state);
    const activeExecutionIds = new Set(round.activeExecutionIds);
    activeExecutionIds.add(event.executionId);
    const transition = transitionPresence(
      { ...round, activeExecutionIds },
      "working",
      "execution-started",
    );
    return {
      state: { ...state, activeRound: transition.round },
      signals: transition.signals,
      actionSuggestions: [],
    };
  }

  if (event.type === "chat-execution-ended") {
    if (!round.activeExecutionIds.has(event.executionId)) return emptyResult(state);
    const activeExecutionIds = new Set(round.activeExecutionIds);
    activeExecutionIds.delete(event.executionId);
    const transition = transitionPresence(
      { ...round, activeExecutionIds },
      activeExecutionIds.size > 0 ? "working" : round.awaitingText ? "thinking" : undefined,
      "execution-ended",
    );
    return {
      state: { ...state, activeRound: transition.round },
      signals: transition.signals,
      actionSuggestions: [],
    };
  }

  if (event.type === "chat-text-delta") {
    if (!round.awaitingText) return emptyResult(state);
    const nextRound = { ...round, awaitingText: false };
    const transition = round.activeExecutionIds.size > 0
      ? { round: nextRound, signals: [] }
      : transitionPresence(nextRound, undefined, "first-text-delta");
    return {
      state: { ...state, activeRound: transition.round },
      signals: transition.signals,
      actionSuggestions: [],
    };
  }

  if (event.type === "pet-action-suggested") {
    if (event.messageId !== undefined && event.messageId !== round.messageId) return emptyResult(state);
    if (round.queuedAction && (!isStructuredAction(event) || isStructuredAction(round.queuedAction))) {
      return emptyResult(state);
    }
    return {
      state: { ...state, activeRound: { ...round, queuedAction: event } },
      signals: [],
      actionSuggestions: [],
    };
  }

  if (
    event.type === "chat-completed" ||
    event.type === "chat-failed" ||
    event.type === "chat-cancelled"
  ) {
    const reason = event.type === "chat-completed"
      ? "completed"
      : event.type === "chat-failed"
        ? "failed"
        : "cancelled";
    const transition = transitionPresence(round, undefined, reason);
    return {
      state: rememberTerminalRound(state, transition.round),
      signals: transition.signals,
      actionSuggestions: event.type === "chat-completed" && round.queuedAction
        ? [round.queuedAction]
        : [],
    };
  }

  return emptyResult(state);
}
