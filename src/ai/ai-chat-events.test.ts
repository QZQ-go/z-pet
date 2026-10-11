import { describe, expect, test } from "vitest"

import {
  createChatCompletedEvent,
  createChatExecutionEndedEvent,
  createChatExecutionStartedEvent,
  createChatFailedEvent,
  createChatStartedEvent,
  createChatTextDeltaEvent,
  createPetActionSuggestedEvent,
  createPetEmotionSuggestedEvent,
  isAiChatTerminalEvent,
  isAiChatTerminalPhase,
  isAiChatErrorKind,
  transitionAiChatTurnPhase,
} from "./ai-chat-events"

describe("AI chat events", () => {
  test.each(["constructor", "toString", "__proto__", "pi-node-unknown", {}, null, undefined])(
    "rejects non-contract error kinds: %s",
    (value) => {
      expect(isAiChatErrorKind(value)).toBe(false)
    },
  )

  test("accepts the missing-base-url contract error kind", () => {
    expect(isAiChatErrorKind("missing-base-url")).toBe(true)
  })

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

    expect(createChatExecutionStartedEvent({
      conversationId: "conversation-1",
      messageId: "message-1",
      executionId: "execution-1",
      category: "work",
    })).toEqual({
      type: "chat-execution-started",
      conversationId: "conversation-1",
      messageId: "message-1",
      executionId: "execution-1",
      category: "work",
    })

    expect(createChatExecutionEndedEvent({
      conversationId: "conversation-1",
      messageId: "message-1",
      executionId: "execution-1",
      category: "work",
      outcome: "succeeded",
    })).toEqual({
      type: "chat-execution-ended",
      conversationId: "conversation-1",
      messageId: "message-1",
      executionId: "execution-1",
      category: "work",
      outcome: "succeeded",
    })
  })

  test("creates recoverable failed events with redacted error kinds", () => {
    expect(
      createChatFailedEvent({
        conversationId: "conversation-1",
        messageId: "message-1",
        error: "missing-credential",
        providerId: "openai-compatible",
        modelId: "gpt-5.5",
        apiFormat: "openai-chat-completions",
      }),
    ).toEqual({
      type: "chat-failed",
      conversationId: "conversation-1",
      messageId: "message-1",
      error: "missing-credential",
      recoverable: true,
      providerId: "openai-compatible",
      modelId: "gpt-5.5",
      apiFormat: "openai-chat-completions",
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

  test("creates provider-neutral pet action suggestions without raw tool payloads", () => {
    const event = createPetActionSuggestedEvent({
      conversationId: "conversation-1",
      intent: {
        schemaVersion: 1,
        conversationId: "conversation-1",
        suiteId: "suite-1",
        source: "classifier",
        reason: "assistant-reply",
        actionToken: "feedback-shy",
        emotion: "shy",
        intensity: "low",
        fallbackEmotion: "shy",
        confidence: 0.72,
      },
    })

    expect(event).toEqual({
      type: "pet-action-suggested",
      conversationId: "conversation-1",
      intent: {
        schemaVersion: 1,
        conversationId: "conversation-1",
        suiteId: "suite-1",
        source: "classifier",
        reason: "assistant-reply",
        actionToken: "feedback-shy",
        emotion: "shy",
        intensity: "low",
        fallbackEmotion: "shy",
        confidence: 0.72,
      },
    })
    expect(JSON.stringify(event)).not.toContain("tool_call_id")
    expect(JSON.stringify(event)).not.toContain("Authorization")
  })

  test("allows assistant emoji as a provider-neutral pet action intent source", () => {
    expect(
      createPetActionSuggestedEvent({
        conversationId: "conversation-1",
        intent: {
          schemaVersion: 1,
          conversationId: "conversation-1",
          suiteId: "suite-1",
          source: "assistant-emoji",
          reason: "assistant-reply",
          actionToken: "expression-happy",
          emotion: "happy",
          intensity: "medium",
          fallbackEmotion: "happy",
          confidence: 0.82,
        },
      }),
    ).toEqual({
      type: "pet-action-suggested",
      conversationId: "conversation-1",
      intent: {
        schemaVersion: 1,
        conversationId: "conversation-1",
        suiteId: "suite-1",
        source: "assistant-emoji",
        reason: "assistant-reply",
        actionToken: "expression-happy",
        emotion: "happy",
        intensity: "medium",
        fallbackEmotion: "happy",
        confidence: 0.82,
      },
    })
  })

  test("keeps one terminal phase and rejects transitions after it", () => {
    const completed = createChatCompletedEvent({ conversationId: "conversation-1", messageId: "message-1" })
    const lateDelta = createChatTextDeltaEvent({ conversationId: "conversation-1", messageId: "message-1", delta: "late" })

    expect(transitionAiChatTurnPhase("starting", lateDelta)).toBe("streaming")
    expect(transitionAiChatTurnPhase("streaming", completed)).toBe("completed")
    expect(transitionAiChatTurnPhase("completed", lateDelta)).toBe("completed")
    expect(isAiChatTerminalEvent(completed)).toBe(true)
    expect(isAiChatTerminalEvent(lateDelta)).toBe(false)
    expect(isAiChatTerminalPhase("completed")).toBe(true)
    expect(isAiChatTerminalPhase("streaming")).toBe(false)
  })
})
