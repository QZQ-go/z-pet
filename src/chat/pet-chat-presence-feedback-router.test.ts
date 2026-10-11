import { describe, expect, it } from "vitest";

import type { AiChatEvent } from "../ai/ai-chat-events";
import {
  createAiChatPresenceFeedbackRouterState,
  routeAiChatPresenceFeedbackEvent,
  type AiChatPresenceFeedbackRouterState,
  type AiChatPresenceFeedbackSignal,
} from "./pet-chat-presence-feedback-router";

const started: AiChatEvent = {
  type: "chat-started",
  conversationId: "conversation-1",
  messageId: "reply-1",
  suiteId: "suite-1",
  providerId: "openai",
  modelId: "test-model",
};

function executionStarted(executionId: string): AiChatEvent {
  return {
    type: "chat-execution-started",
    conversationId: "conversation-1",
    messageId: "reply-1",
    executionId,
    category: "work",
  };
}

function executionEnded(
  executionId: string,
  outcome: Extract<AiChatEvent, { type: "chat-execution-ended" }>["outcome"] = "succeeded",
): Extract<AiChatEvent, { type: "chat-execution-ended" }> {
  return {
    type: "chat-execution-ended",
    conversationId: "conversation-1",
    messageId: "reply-1",
    executionId,
    category: "work",
    outcome,
  };
}

function routeEvents(events: AiChatEvent[]): {
  state: AiChatPresenceFeedbackRouterState;
  signals: AiChatPresenceFeedbackSignal[];
  actions: Extract<AiChatEvent, { type: "pet-action-suggested" }>[];
} {
  let state = createAiChatPresenceFeedbackRouterState();
  const signals: AiChatPresenceFeedbackSignal[] = [];
  const actions: Extract<AiChatEvent, { type: "pet-action-suggested" }>[] = [];
  for (const event of events) {
    const result = routeAiChatPresenceFeedbackEvent(event, state);
    state = result.state;
    signals.push(...result.signals);
    actions.push(...result.actionSuggestions);
  }
  return { state, signals, actions };
}

describe("pet chat presence feedback router", () => {
  it("runs a pure text round through thinking and idle", () => {
    const { state, signals } = routeEvents([
      started,
      { type: "chat-text-delta", conversationId: "conversation-1", messageId: "reply-1", delta: "hi" },
      { type: "chat-completed", conversationId: "conversation-1", messageId: "reply-1" },
    ]);

    expect(signals).toEqual([
      { type: "presence-started", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1" },
      { type: "presence-ended", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1", reason: "first-text-delta" },
    ]);
    expect(state.activeRound).toBeUndefined();
  });

  it("ends working only when the round completes, after tool results and text", () => {
    const { signals } = routeEvents([
      started,
      executionStarted("work-1"),
      executionEnded("work-1"),
      { type: "chat-text-delta", conversationId: "conversation-1", messageId: "reply-1", delta: "done" },
      { type: "chat-completed", conversationId: "conversation-1", messageId: "reply-1" },
    ]);

    expect(signals.map(({ type, slot }) => `${type}:${slot}`)).toEqual([
      "presence-started:thinking",
      "presence-ended:thinking",
      "presence-started:working",
      "presence-ended:working",
    ]);
    expect(signals[signals.length - 1]).toMatchObject({ reason: "completed" });
  });

  it("keeps one working presence across serial executions and a recoverable tool failure", () => {
    const { signals } = routeEvents([
      started,
      executionStarted("work-1"),
      executionEnded("work-1"),
      executionStarted("work-2"),
      executionEnded("work-2", "failed"),
      { type: "chat-text-delta", conversationId: "conversation-1", messageId: "reply-1", delta: "continued" },
      { type: "chat-completed", conversationId: "conversation-1", messageId: "reply-1" },
    ]);

    expect(signals.map(({ type, slot }) => `${type}:${slot}`)).toEqual([
      "presence-started:thinking",
      "presence-ended:thinking",
      "presence-started:working",
      "presence-ended:working",
    ]);
    expect(signals[signals.length - 1]).toMatchObject({ reason: "completed" });
  });

  it("keeps working after overlapping executions end while clearing execution facts", () => {
    const { state, signals } = routeEvents([
      started,
      executionStarted("work-1"),
      executionStarted("work-2"),
      executionEnded("work-1"),
      executionEnded("work-2"),
    ]);

    expect(signals.map(({ type, slot }) => `${type}:${slot}`)).toEqual([
      "presence-started:thinking",
      "presence-ended:thinking",
      "presence-started:working",
    ]);
    expect(state.activeRound?.activePresence).toBe("working");
    expect(state.activeRound?.activeExecutionIds.size).toBe(0);
  });

  it.each(["before", "during", "after"] as const)("keeps working when text arrives %s a tool", (timing) => {
    const text: AiChatEvent = { type: "chat-text-delta", conversationId: "conversation-1", messageId: "reply-1", delta: "partial" };
    const events: AiChatEvent[] = [started];
    if (timing === "before") events.push(text);
    events.push(executionStarted("work-1"));
    if (timing === "during") events.push(text);
    events.push(executionEnded("work-1"));
    if (timing === "after") events.push(text);
    const { state, signals } = routeEvents(events);

    expect(signals.map(({ type, slot }) => `${type}:${slot}`)).toEqual([
      "presence-started:thinking",
      "presence-ended:thinking",
      "presence-started:working",
    ]);
    expect(state.activeRound?.activePresence).toBe("working");
    expect(state.activeRound?.awaitingText).toBe(false);
    expect(state.activeRound?.activeExecutionIds.size).toBe(0);
  });

  it("dedupes execution events and ignores unknown or stale execution ids", () => {
    const { signals } = routeEvents([
      started,
      executionEnded("unknown"),
      executionStarted("work-1"),
      executionStarted("work-1"),
      {
        type: "chat-execution-ended",
        conversationId: "conversation-1",
        messageId: "stale-reply",
        executionId: "work-1",
        category: "work",
        outcome: "succeeded",
      },
      executionEnded("work-1"),
      executionEnded("work-1"),
    ]);

    expect(signals).toHaveLength(3);
  });

  it.each([
    ["chat-cancelled", "cancelled"],
    ["chat-failed", "failed"],
  ] as const)("cleans working presence on %s", (type, reason) => {
    const terminal: AiChatEvent = type === "chat-cancelled"
      ? { type, conversationId: "conversation-1", messageId: "reply-1" }
      : { type, conversationId: "conversation-1", messageId: "reply-1", error: "unknown", recoverable: true };
    const { state, signals } = routeEvents([started, executionStarted("work-1"), executionEnded("work-1"), terminal]);

    expect(signals[signals.length - 1]).toEqual({
      type: "presence-ended",
      slot: "working",
      conversationId: "conversation-1",
      messageId: "reply-1",
      reason,
    });
    expect(state.activeRound).toBeUndefined();
  });

  it("queues one final expression after presence and prefers structured over emoji", () => {
    const emoji: AiChatEvent = {
      type: "pet-action-suggested",
      conversationId: "conversation-1",
      messageId: "reply-1",
      intent: {
        schemaVersion: 1,
        conversationId: "conversation-1",
        suiteId: "suite-1",
        source: "assistant-emoji",
        reason: "assistant-reply",
        actionToken: "expression-happy",
      },
    };
    const structured: AiChatEvent = {
      ...emoji,
      intent: { ...emoji.intent, source: "llm-tool-call", actionToken: "expression-confused" },
    };
    const { signals, actions } = routeEvents([
      started,
      executionStarted("work-1"),
      emoji,
      structured,
      { type: "chat-completed", conversationId: "conversation-1", messageId: "reply-1" },
    ]);

    expect(signals[signals.length - 1]).toMatchObject({ type: "presence-ended", slot: "working" });
    expect(actions).toEqual([structured]);
  });

  it("drops queued expressions on failure and ignores late events after terminal", () => {
    const action: AiChatEvent = {
      type: "pet-action-suggested",
      conversationId: "conversation-1",
      messageId: "reply-1",
      intent: {
        schemaVersion: 1,
        conversationId: "conversation-1",
        suiteId: "suite-1",
        source: "llm-tool-call",
        reason: "assistant-reply",
        actionToken: "expression-happy",
      },
    };
    const { signals, actions } = routeEvents([
      started,
      { ...action, intent: { ...action.intent, suiteId: "other-suite" } },
      action,
      { type: "chat-failed", conversationId: "conversation-1", messageId: "reply-1", error: "unknown", recoverable: true },
      executionStarted("late-work"),
      action,
      started,
    ]);

    expect(actions).toEqual([]);
    expect(signals).toHaveLength(2);
  });

  it("supersedes an active round without leaving its presence running", () => {
    const nextStarted: AiChatEvent = { ...started, messageId: "reply-2" };
    const { signals } = routeEvents([started, executionStarted("work-1"), nextStarted]);

    expect(signals.slice(-2)).toEqual([
      { type: "presence-ended", slot: "working", conversationId: "conversation-1", messageId: "reply-1", reason: "superseded" },
      { type: "presence-started", slot: "thinking", conversationId: "conversation-1", messageId: "reply-2" },
    ]);
  });

  it("allows a retry with the same message identity while dropping the old turn", () => {
    const firstStarted = { ...started, turnId: "turn-1" } as AiChatEvent;
    const secondStarted = { ...started, turnId: "turn-2" } as AiChatEvent;
    const firstDelta = {
      type: "chat-text-delta",
      conversationId: "conversation-1",
      messageId: "reply-1",
      turnId: "turn-1",
      delta: "late",
    } as AiChatEvent;
    const secondDelta = {
      type: "chat-text-delta",
      conversationId: "conversation-1",
      messageId: "reply-1",
      turnId: "turn-2",
      delta: "fresh",
    } as AiChatEvent;
    const { state, signals } = routeEvents([
      firstStarted,
      { type: "chat-completed", conversationId: "conversation-1", messageId: "reply-1", turnId: "turn-1" } as AiChatEvent,
      secondStarted,
      firstDelta,
      secondDelta,
      { type: "chat-completed", conversationId: "conversation-1", messageId: "reply-1", turnId: "turn-2" } as AiChatEvent,
      firstStarted,
    ]);

    expect(signals).toEqual([
      { type: "presence-started", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1", turnId: "turn-1" },
      { type: "presence-ended", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1", turnId: "turn-1", reason: "completed" },
      { type: "presence-started", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1", turnId: "turn-2" },
      { type: "presence-ended", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1", turnId: "turn-2", reason: "first-text-delta" },
    ]);
    expect(state.activeRound).toBeUndefined();
  });

  it("ignores a superseded turn's late started event while the retry is active", () => {
    const firstStarted = { ...started, turnId: "turn-1" } as AiChatEvent;
    const secondStarted = { ...started, turnId: "turn-2" } as AiChatEvent;
    const { signals, state } = routeEvents([firstStarted, secondStarted, firstStarted]);

    expect(signals).toEqual([
      { type: "presence-started", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1", turnId: "turn-1" },
      { type: "presence-ended", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1", turnId: "turn-1", reason: "superseded" },
      { type: "presence-started", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1", turnId: "turn-2" },
    ]);
    expect(state.activeRound?.turnId).toBe("turn-2");
  });
});
