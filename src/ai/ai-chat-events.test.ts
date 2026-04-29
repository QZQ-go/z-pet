import { describe, expect, test } from "vitest"

import {
  createChatCompletedEvent,
  createChatFailedEvent,
  createChatStartedEvent,
  createChatTextDeltaEvent,
  createPetEmotionSuggestedEvent,
} from "./ai-chat-events"

describe("AI chat events", () => {
  test("creates provider-agnostic chat lifecycle events", () => {
    const base = {
      conversationId: "conversation-1",
      messageId: "message-1",
      suiteId: "suite-1",
      providerId: "openai",
      modelId: "gpt-4.1-mini",
    }

    expect(createChatStartedEvent(base)).toEqual({
      type: "chat-started",
      conversationId: "conversation-1",
      messageId: "message-1",
      suiteId: "suite-1",
      providerId: "openai",
      modelId: "gpt-4.1-mini",
    })

    expect(
      createChatTextDeltaEvent({
        conversationId: "conversation-1",
        messageId: "message-1",
        delta: "hello",
      }),
    ).toEqual({
      type: "chat-text-delta",
      conversationId: "conversation-1",
      messageId: "message-1",
      delta: "hello",
    })

    expect(
      createChatCompletedEvent({
        conversationId: "conversation-1",
        messageId: "message-1",
      }),
    ).toEqual({
      type: "chat-completed",
      conversationId: "conversation-1",
      messageId: "message-1",
    })
  })

  test("creates recoverable failed events with redacted error kinds", () => {
    expect(
      createChatFailedEvent({
        conversationId: "conversation-1",
        error: "missing-credential",
      }),
    ).toEqual({
      type: "chat-failed",
      conversationId: "conversation-1",
      error: "missing-credential",
      recoverable: true,
    })

    expect(
      createChatFailedEvent({
        conversationId: "conversation-1",
        error: "invalid-credential",
      }),
    ).toEqual({
      type: "chat-failed",
      conversationId: "conversation-1",
      error: "invalid-credential",
      recoverable: false,
    })
  })

  test("creates controlled pet expression suggestions", () => {
    expect(
      createPetEmotionSuggestedEvent({
        conversationId: "conversation-1",
        emotion: "happy",
        intensity: "medium",
        reason: "assistant-reply",
      }),
    ).toEqual({
      type: "pet-emotion-suggested",
      conversationId: "conversation-1",
      emotion: "happy",
      intensity: "medium",
      reason: "assistant-reply",
    })
  })
})
