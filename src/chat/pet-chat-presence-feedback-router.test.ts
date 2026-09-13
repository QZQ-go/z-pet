import { describe, expect, it } from "vitest";

import {
  createAiChatPresenceFeedbackRouterState,
  routeAiChatPresenceFeedbackEvent,
  type AiChatPresenceFeedbackRouterState,
  type AiChatPresenceFeedbackSignal,
} from "./pet-chat-presence-feedback-router";

function routeEvents(events: Parameters<typeof routeAiChatPresenceFeedbackEvent>[0][]): {
  state: AiChatPresenceFeedbackRouterState;
  signals: AiChatPresenceFeedbackSignal[];
} {
  let state = createAiChatPresenceFeedbackRouterState();
  const signals: AiChatPresenceFeedbackSignal[] = [];

  for (const event of events) {
    const result = routeAiChatPresenceFeedbackEvent(event, state);
    state = result.state;
    signals.push(...result.signals);
  }

  return { state, signals };
}

describe("pet chat presence feedback router", () => {
  it("starts thinking presence from chat-started", () => {
    const { state, signals } = routeEvents([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "reply-1",
        suiteId: "suite-1",
        providerId: "openai",
        modelId: "gpt-4o-mini",
      },
    ]);

    expect(signals).toEqual([
      {
        type: "presence-started",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
    ]);
    expect(state.activeThinkingRound).toEqual({
      conversationId: "conversation-1",
      messageId: "reply-1",
    });
  });

  it("ends thinking presence on the first text delta", () => {
    const { state, signals } = routeEvents([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "reply-1",
        suiteId: "suite-1",
        providerId: "openai",
        modelId: "gpt-4o-mini",
      },
      {
        type: "chat-text-delta",
        conversationId: "conversation-1",
        messageId: "reply-1",
        delta: "你好",
      },
      {
        type: "chat-text-delta",
        conversationId: "conversation-1",
        messageId: "reply-1",
        delta: "呀",
      },
    ]);

    expect(signals).toEqual([
      {
        type: "presence-started",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
      {
        type: "presence-ended",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-1",
        reason: "first-text-delta",
      },
    ]);
    expect(state.activeThinkingRound).toBeUndefined();
  });

  it("ends thinking presence on chat-failed", () => {
    const { signals } = routeEvents([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "reply-1",
        suiteId: "suite-1",
        providerId: "openai",
        modelId: "gpt-4o-mini",
      },
      {
        type: "chat-failed",
        conversationId: "conversation-1",
        error: "provider-unavailable",
        recoverable: true,
      },
    ]);

    expect(signals[signals.length - 1]).toEqual({
      type: "presence-ended",
      slot: "thinking",
      conversationId: "conversation-1",
      messageId: "reply-1",
      reason: "failed",
    });
  });

  it("ends thinking presence on chat-cancelled", () => {
    const { signals } = routeEvents([
      { type: "chat-started", conversationId: "conversation-1", messageId: "reply-1", suiteId: "suite-1", providerId: "openai", modelId: "gpt-4o-mini" },
      { type: "chat-cancelled", conversationId: "conversation-1", messageId: "reply-1" },
    ]);
    expect(signals[signals.length - 1]).toEqual({
      type: "presence-ended", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1", reason: "cancelled",
    });
  });

  it("dedupes thinking within one chat round and allows the next round", () => {
    const { signals } = routeEvents([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "reply-1",
        suiteId: "suite-1",
        providerId: "openai",
        modelId: "gpt-4o-mini",
      },
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "reply-1",
        suiteId: "suite-1",
        providerId: "openai",
        modelId: "gpt-4o-mini",
      },
      {
        type: "chat-completed",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "reply-2",
        suiteId: "suite-1",
        providerId: "openai",
        modelId: "gpt-4o-mini",
      },
    ]);

    expect(signals).toEqual([
      {
        type: "presence-started",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
      {
        type: "presence-ended",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-1",
        reason: "completed",
      },
      {
        type: "presence-started",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-2",
      },
    ]);
  });

  it("ignores placeholder lifecycle slots for MVP", () => {
    const { signals } = routeEvents([
      {
        type: "pet-emotion-suggested",
        conversationId: "conversation-1",
        emotion: "happy",
        intensity: "medium",
        reason: "assistant-reply",
      },
      {
        type: "pet-action-suggested",
        conversationId: "conversation-1",
        intent: {
          schemaVersion: 1,
          conversationId: "conversation-1",
          suiteId: "suite-1",
          source: "assistant-emoji",
          reason: "assistant-reply",
          actionToken: "expression-happy",
        },
      },
    ]);

    expect(signals).toEqual([]);
  });
});
