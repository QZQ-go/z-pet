import type { AiChatEvent, AiPetActionSuggestedEvent } from "../ai/ai-chat-events";

export type AiChatPresenceSlot = "thinking" | "working";

export type AiChatPresenceFeedbackSignal = { suiteId?: string } & (
  | {
      type: "presence-renewed";
      slot: AiChatPresenceSlot;
      conversationId: string;
      messageId: string;
      turnId?: string;
    }
  | {
      type: "presence-started";
      slot: AiChatPresenceSlot;
      conversationId: string;
      messageId: string;
      turnId?: string;
    }
  | {
      type: "presence-ended";
      slot: AiChatPresenceSlot;
      conversationId: string;
      messageId: string;
      turnId?: string;
      reason:
        | "first-text-delta"
        | "execution-started"
        | "execution-ended"
        | "completed"
        | "failed"
        | "cancelled"
        | "superseded";
    });

export function getAiChatPresenceLeaseId(signal: AiChatPresenceFeedbackSignal): string {
  const round = signal.turnId === undefined
    ? [signal.conversationId, signal.messageId, signal.slot]
    : [signal.conversationId, signal.messageId, signal.turnId, signal.slot];
  return JSON.stringify(signal.suiteId === undefined ? round : [signal.suiteId, ...round]);
}

interface AiChatPresenceRoundState {
  conversationId: string;
  messageId: string;
  suiteId: string;
  turnId?: string;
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

function createRoundKey(conversationId: string, messageId: string, turnId?: string): string {
  return turnId === undefined
    ? `${conversationId}\u0000${messageId}`
    : `${conversationId}\u0000${messageId}\u0000${turnId}`;
}

function emptyResult(state: AiChatPresenceFeedbackRouterState): RouteAiChatPresenceFeedbackResult {
  return { state, signals: [], actionSuggestions: [] };
}

function eventMatchesRound(event: AiChatEvent, round: AiChatPresenceRoundState): boolean {
  if (event.conversationId !== round.conversationId) return false;
  const eventTurnId = "turnId" in event && typeof event.turnId === "string" ? event.turnId : undefined;
  if (eventTurnId !== round.turnId) return false;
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
      ...(round.turnId !== undefined ? { turnId: round.turnId } : {}),
      reason: endReason,
    });
  }
  if (nextPresence) {
    signals.push({
      type: "presence-started",
      slot: nextPresence,
      conversationId: round.conversationId,
      messageId: round.messageId,
      ...(round.turnId !== undefined ? { turnId: round.turnId } : {}),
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
  const roundKey = createRoundKey(round.conversationId, round.messageId, round.turnId);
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
    const eventTurnId = "turnId" in event && typeof event.turnId === "string" ? event.turnId : undefined;
    const roundKey = createRoundKey(event.conversationId, event.messageId, eventTurnId);
    if (
      state.terminalRoundKeys.includes(roundKey) ||
      (state.activeRound && createRoundKey(
        state.activeRound.conversationId,
        state.activeRound.messageId,
        state.activeRound.turnId,
      ) === roundKey)
    ) {
      return emptyResult(state);
    }

    const signals: AiChatPresenceFeedbackSignal[] = [];
    let nextState = state;
    if (state.activeRound?.activePresence) {
      signals.push({
        type: "presence-ended",
        slot: state.activeRound.activePresence,
        conversationId: state.activeRound.conversationId,
        messageId: state.activeRound.messageId,
        ...(state.activeRound.turnId !== undefined ? { turnId: state.activeRound.turnId } : {}),
        reason: "superseded",
      });
    }
    if (state.activeRound) {
      nextState = rememberTerminalRound(state, state.activeRound);
    }

    const activeRound: AiChatPresenceRoundState = {
      conversationId: event.conversationId,
      messageId: event.messageId,
      suiteId: event.suiteId,
      ...(eventTurnId !== undefined ? { turnId: eventTurnId } : {}),
      activeExecutionIds: new Set(),
      awaitingText: true,
      activePresence: "thinking",
    };
    signals.push({
      type: "presence-started",
      slot: "thinking",
      conversationId: event.conversationId,
      messageId: event.messageId,
      ...(eventTurnId !== undefined ? { turnId: eventTurnId } : {}),
    });
    return {
      state: { ...nextState, activeRound },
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
    // Working represents the whole task, including reasoning between tools.
    // Keep execution facts current without replaying each gap as a pet action.
    return {
      state: { ...state, activeRound: { ...round, activeExecutionIds } },
      signals: [],
      actionSuggestions: [],
    };
  }

  if (event.type === "chat-text-delta") {
    if (!round.awaitingText) return emptyResult(state);
    const nextRound = { ...round, awaitingText: false };
    const transition = round.activePresence === "working"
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
    if (event.intent?.conversationId !== round.conversationId || event.intent?.suiteId !== round.suiteId) {
      return emptyResult(state);
    }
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
