import { describe, expect, test } from "vitest"

import type { AiChatEvent } from "./ai-chat-events"
import { type AiTextStreamRunner, streamAiTextChat } from "./ai-gateway"

async function collectEvents(events: AsyncIterable<AiChatEvent>): Promise<AiChatEvent[]> {
  const collected: AiChatEvent[] = []

  for await (const event of events) {
    collected.push(event)
  }

  return collected
}

async function* textStream(...deltas: string[]): AsyncGenerator<string> {
  for (const delta of deltas) {
    yield delta
  }
}

describe("AI Gateway text-only executor", () => {
  test("emits provider-agnostic text stream events in lifecycle order", async () => {
    const calls: Parameters<AiTextStreamRunner>[0][] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return textStream("hi", " there")
    }

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "hello" }],
        },
        runTextStream,
      ),
    )

    expect(calls).toEqual([
      {
        providerId: "openai",
        modelId: "gpt-4.1-mini",
        apiKey: "secret-openai-key",
        messages: [{ role: "user", content: "hello" }],
      },
    ])
    expect(events).toEqual([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "openai",
        modelId: "gpt-4.1-mini",
      },
      {
        type: "chat-text-delta",
        conversationId: "conversation-1",
        messageId: "message-1",
        delta: "hi",
      },
      {
        type: "chat-text-delta",
        conversationId: "conversation-1",
        messageId: "message-1",
        delta: " there",
      },
      {
        type: "chat-completed",
        conversationId: "conversation-1",
        messageId: "message-1",
      },
    ])
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
  })

  test("starts the lifecycle then returns a missing credential failure without calling the provider", async () => {
    const calls: Parameters<AiTextStreamRunner>[0][] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return textStream("unexpected")
    }

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "anthropic",
          modelId: "claude-sonnet-4-5",
          credential: { status: "missing", providerId: "anthropic", error: "missing-credential" },
          messages: [{ role: "user", content: "hello" }],
        },
        runTextStream,
      ),
    )

    expect(calls).toEqual([])
    expect(events).toEqual([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "anthropic",
        modelId: "claude-sonnet-4-5",
      },
      {
        type: "chat-failed",
        conversationId: "conversation-1",
        error: "missing-credential",
        recoverable: true,
      },
    ])
  })

  test("maps provider stream errors to a redacted recoverable failure", async () => {
    const runTextStream: AiTextStreamRunner = async function* () {
      yield "partial"
      throw new Error("Authorization: Bearer secret-openai-key")
    }

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "hello" }],
        },
        runTextStream,
      ),
    )

    expect(events).toEqual([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "openai",
        modelId: "gpt-4.1-mini",
      },
      {
        type: "chat-text-delta",
        conversationId: "conversation-1",
        messageId: "message-1",
        delta: "partial",
      },
      {
        type: "chat-failed",
        conversationId: "conversation-1",
        error: "provider-unavailable",
        recoverable: true,
      },
    ])
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
  })
})
