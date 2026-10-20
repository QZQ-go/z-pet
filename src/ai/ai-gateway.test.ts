import { describe, expect, test } from "vitest"

import type { AiChatErrorKind, AiChatEvent, AiPetEmotion, AiPetEmotionIntensity } from "./ai-chat-events"
import { AiTextStreamError, type AiTextStreamRunner, streamAiTextChat } from "./ai-gateway"
import type { AppendAiChatTraceInput } from "../chat/pet-chat-observability"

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

async function* textAndActionStream(): AsyncGenerator<
  | string
  | {
      type: "pet-action-suggestion"
      intent: {
        actionToken: string
        emotion: AiPetEmotion
        intensity: AiPetEmotionIntensity
        fallbackEmotion: AiPetEmotion
        confidence: number
      }
    }
> {
  yield "可以呀，我来做一个动作。"
  yield {
    type: "pet-action-suggestion",
    intent: {
      actionToken: "expression",
      emotion: "happy",
      intensity: "medium",
      fallbackEmotion: "happy",
      confidence: 0.9,
    },
  }
}

async function* actionOnlyStream(): AsyncGenerator<
  {
    type: "pet-action-suggestion"
    intent: {
      actionToken: string
      emotion: AiPetEmotion
      intensity: AiPetEmotionIntensity
      fallbackEmotion: AiPetEmotion
      confidence: number
    }
  }
> {
  yield {
    type: "pet-action-suggestion",
    intent: {
      actionToken: "expression",
      emotion: "happy",
      intensity: "medium",
      fallbackEmotion: "happy",
      confidence: 0.9,
    },
  }
}

async function* failingTextStream(error: unknown): AsyncGenerator<string> {
  if (error) {
    throw error
  }

  yield ""
}

function expectedChatFailedEvent({
  error,
  recoverable,
  providerId = "openai-compatible",
  modelId = "openai/gpt-5.5",
  apiFormat = "openai-responses",
}: {
  error: AiChatErrorKind
  recoverable: boolean
  providerId?: string
  modelId?: string
  apiFormat?: string
}) {
  return {
    type: "chat-failed" as const,
    conversationId: "conversation-1",
    messageId: "message-1",
    error,
    recoverable,
    providerId,
    modelId,
    apiFormat,
  }
}

class ProviderStatusError extends Error {
  readonly statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.statusCode = statusCode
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
      expect.objectContaining({
        providerId: "openai",
        modelId: "gpt-4.1-mini",
        apiKey: "secret-openai-key",
        messages: [{ role: "user", content: "hello" }],
      }),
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

  test("does not infer pet emotion suggestions by scanning assistant reply text", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("谢谢你，", "我没有不开心。")

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "夸夸你" }],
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
        delta: "谢谢你，",
      },
      {
        type: "chat-text-delta",
        conversationId: "conversation-1",
        messageId: "message-1",
        delta: "我没有不开心。",
      },
      {
        type: "chat-completed",
        conversationId: "conversation-1",
        messageId: "message-1",
      },
    ])
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
  })

  test("does not infer pet action suggestions by scanning assistant reply text", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("摸摸头会让我", "有点害羞。")

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "摸摸头" }],
        },
        runTextStream,
      ),
    )

    expect(events.some((event) => event.type === "pet-action-suggested")).toBe(false)
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
    expect(JSON.stringify(events)).not.toContain("tool_call_id")
  })

  test("routes assistant emoji emotion markers to provider-neutral pet action suggestions", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("今天也一起加油呀", " 😊")

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "鼓励我一下" }],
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
        delta: "今天也一起加油呀",
      },
      {
        type: "chat-text-delta",
        conversationId: "conversation-1",
        messageId: "message-1",
        delta: " 😊",
      },
      {
        type: "pet-action-suggested",
        conversationId: "conversation-1",
        messageId: "message-1",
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
      },
      {
        type: "chat-completed",
        conversationId: "conversation-1",
        messageId: "message-1",
      },
    ])
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
    expect(JSON.stringify(events)).not.toContain("tool_call_id")
  })

  test("does not route assistant emoji markers from fenced code blocks", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("```ts\n", "const mood = '😊'\n", "```")

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "给我示例代码" }],
        },
        runTextStream,
      ),
    )

    expect(events.some((event) => event.type === "pet-action-suggested")).toBe(false)
    expect(events).toContainEqual({
      type: "chat-completed",
      conversationId: "conversation-1",
      messageId: "message-1",
    })
  })

  test("routes at most one assistant emoji action suggestion per assistant reply", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("先开心一下 😊", " 然后认真想想 🤔")

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "你怎么看" }],
        },
        runTextStream,
      ),
    )

    const actionSuggestionEvents = events.filter((event) => event.type === "pet-action-suggested")

    expect(actionSuggestionEvents).toHaveLength(1)
    expect(actionSuggestionEvents[0]).toMatchObject({
      type: "pet-action-suggested",
      intent: {
        source: "assistant-emoji",
        actionToken: "expression-confused",
        emotion: "confused",
      },
    })
  })

  test("does not infer expression action suggestions from assistant acknowledgements", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("可以呀，", "我来播放一个星星眼表情动作～")

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "你能为我播放一个桌宠动作么" }],
        },
        runTextStream,
      ),
    )

    expect(events.some((event) => event.type === "pet-action-suggested")).toBe(false)
  })

  test("does not infer pet expression events for ordinary mood questions", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("我现在有点害羞，", "但心情很好。")

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "你现在心情如何" }],
        },
        runTextStream,
      ),
    )

    expect(events.some((event) => event.type === "pet-emotion-suggested")).toBe(false)
    expect(events.some((event) => event.type === "pet-action-suggested")).toBe(false)
  })

  test("maps provider-neutral executions and accepts only trusted Pi pet feedback while generic tools stay disabled", async () => {
    const runTextStream: AiTextStreamRunner = async function* () {
      yield { type: "chat-execution-started", executionId: "work-1", category: "work" }
      yield { type: "chat-execution-ended", executionId: "work-1", category: "work", outcome: "succeeded" }
      yield "完成啦 😊"
      yield {
        type: "pet-action-suggestion",
        trustedSource: "pi-pet-feedback",
        intent: {
          actionToken: "expression-confused",
          emotion: "confused",
          confidence: 0.9,
        },
      }
    }

    const events = await collectEvents(streamAiTextChat({
      conversationId: "conversation-1",
      messageId: "message-1",
      suiteId: "suite-1",
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      credential: { status: "available", source: "stored", key: "secret-openai-key" },
      messages: [{ role: "user", content: "完成后做一个表情" }],
    }, runTextStream))

    expect(events).toEqual([
      expect.objectContaining({ type: "chat-started", conversationId: "conversation-1", messageId: "message-1" }),
      { type: "chat-execution-started", conversationId: "conversation-1", messageId: "message-1", executionId: "work-1", category: "work" },
      { type: "chat-execution-ended", conversationId: "conversation-1", messageId: "message-1", executionId: "work-1", category: "work", outcome: "succeeded" },
      { type: "chat-text-delta", conversationId: "conversation-1", messageId: "message-1", delta: "完成啦 😊" },
      {
        type: "pet-action-suggested",
        conversationId: "conversation-1",
        messageId: "message-1",
        intent: {
          schemaVersion: 1,
          conversationId: "conversation-1",
          suiteId: "suite-1",
          source: "llm-tool-call",
          reason: "assistant-reply",
          actionToken: "expression-confused",
          emotion: "confused",
          confidence: 0.9,
        },
      },
      { type: "chat-completed", conversationId: "conversation-1", messageId: "message-1" },
    ])
    expect(events.filter((event) => event.type === "pet-action-suggested")).toHaveLength(1)
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
  })

  test("ignores provider-native pet action tool calls while runtime policy is disabled", async () => {
    const runTextStream = (() => textAndActionStream()) as AiTextStreamRunner

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "播放一个桌宠动作" }],
        },
        runTextStream,
      ),
    )

    expect(events.some((event) => event.type === "pet-action-suggested")).toBe(false)
    expect(events).toContainEqual({
      type: "chat-text-delta",
      conversationId: "conversation-1",
      messageId: "message-1",
      delta: "可以呀，我来做一个动作。",
    })
    expect(events).toContainEqual({
      type: "chat-completed",
      conversationId: "conversation-1",
      messageId: "message-1",
    })
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
    expect(JSON.stringify(events)).not.toContain("tool_call_id")
  })

  test("sanitizes provider-native pet action tool calls before emitting events", async () => {
    const runTextStream: AiTextStreamRunner = async function* () {
      yield "我来做动作。"
      yield {
        type: "pet-action-suggestion",
        intent: {
          actionToken: "expression",
          emotion: "happy",
          intensity: "medium",
          fallbackEmotion: "happy",
          confidence: 0.9,
          source: "openai-raw-tool-call",
          conversationId: "provider-conversation",
          suiteId: "provider-suite",
          tool_call_id: "provider-call-1",
          rawPayload: { Authorization: "Bearer secret-openai-key" },
        } as never,
      }
    }

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "播放一个桌宠动作" }],
        },
        runTextStream,
      ),
    )

    expect(events.some((event) => event.type === "pet-action-suggested")).toBe(false)
    expect(JSON.stringify(events)).not.toContain("provider-conversation")
    expect(JSON.stringify(events)).not.toContain("provider-suite")
    expect(JSON.stringify(events)).not.toContain("openai-raw-tool-call")
    expect(JSON.stringify(events)).not.toContain("provider-call-1")
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
  })

  test("does not synthesize a tool-only acknowledgement while pet action tools are disabled", async () => {
    const runTextStream = (() => actionOnlyStream()) as AiTextStreamRunner

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "播放一个表情动作" }],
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
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
      },
      expectedChatFailedEvent({ error: "unknown", recoverable: true }),
    ])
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
      expectedChatFailedEvent({
        error: "missing-credential",
        recoverable: true,
        providerId: "anthropic",
        modelId: "claude-sonnet-4-5",
        apiFormat: "anthropic-messages",
      }),
    ])
  })

  test("lets native OpenAI-compatible runners resolve local file credentials before reporting setup as missing", async () => {
    const calls: Parameters<AiTextStreamRunner>[0][] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return failingTextStream(new AiTextStreamError("provider-unavailable"))
    }
    runTextStream.usesNativeCredentialBoundary = true

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          baseURL: "https://api.wecodemaster.com/v1",
          credential: { status: "missing", providerId: "openai-compatible", error: "missing-credential" },
          messages: [{ role: "user", content: "hello" }],
        },
        runTextStream,
      ),
    )

    expect(calls).toEqual([
      expect.objectContaining({
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
        baseURL: "https://api.wecodemaster.com/v1",
        messages: [{ role: "user", content: "hello" }],
      }),
    ])
    expect(events).toEqual([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
      },
      expectedChatFailedEvent({ error: "provider-unavailable", recoverable: true }),
    ])
  })

  test("passes optional credential policy through native OpenAI-compatible chat requests", async () => {
    const calls: Parameters<AiTextStreamRunner>[0][] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return textStream("local hello")
    }
    runTextStream.usesNativeCredentialBoundary = true

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "llama3.2",
          apiFormat: "openai-chat-completions",
          credentialPolicy: "none",
          baseURL: "http://localhost:11434/v1",
          credential: { status: "missing", providerId: "openai-compatible", error: "missing-credential" },
          messages: [{ role: "user", content: "hello" }],
        },
        runTextStream,
      ),
    )

    expect(calls).toEqual([
      expect.objectContaining({
        providerId: "openai-compatible",
        modelId: "llama3.2",
        apiFormat: "openai-chat-completions",
        credentialPolicy: "none",
        baseURL: "http://localhost:11434/v1",
      }),
    ])
    expect(events).toEqual([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "openai-compatible",
        modelId: "llama3.2",
      },
      {
        type: "chat-text-delta",
        conversationId: "conversation-1",
        messageId: "message-1",
        delta: "local hello",
      },
      {
        type: "chat-completed",
        conversationId: "conversation-1",
        messageId: "message-1",
      },
    ])
  })

  test("does not let native credential boundary runners bypass missing credentials for SDK providers", async () => {
    const calls: Parameters<AiTextStreamRunner>[0][] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return textStream("unexpected")
    }
    runTextStream.usesNativeCredentialBoundary = true

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openrouter",
          modelId: "openai/gpt-4o-mini",
          credential: { status: "missing", providerId: "openrouter", error: "missing-credential" },
          messages: [{ role: "user", content: "hello" }],
        },
        runTextStream,
      ),
    )

    // ZP-2026-0129: every provider is native now, so the turn crosses into the
    // host and the host's missing-credential error comes back normalized.
    expect(calls).toHaveLength(1)
    expect(events).toEqual([
      {
        type: "chat-started",
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "openrouter",
        modelId: "openai/gpt-4o-mini",
      },
      {
        type: "chat-text-delta",
        conversationId: "conversation-1",
        messageId: "message-1",
        delta: "unexpected",
      },
      {
        type: "chat-completed",
        conversationId: "conversation-1",
        messageId: "message-1",
      },
    ])
  })

  test("maps unclassified stream exceptions to a redacted unknown failure", async () => {
    const traceEvents: AppendAiChatTraceInput[] = []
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
          appendTrace(event) { traceEvents.push(event) },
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
      expectedChatFailedEvent({
        error: "unknown",
        recoverable: true,
        providerId: "openai",
        modelId: "gpt-4.1-mini",
        apiFormat: "openai-responses",
      }),
    ])
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
    expect(traceEvents).toContainEqual(expect.objectContaining({
      result: "failed", reason: "unknown",
      payloadSummary: expect.objectContaining({ failedSource: "native-runner" }),
    }))
  })

  test.each([
    { statusCode: 400, expected: "unsupported-capability", recoverable: false },
    { statusCode: 401, expected: "invalid-credential", recoverable: false },
    { statusCode: 403, expected: "invalid-credential", recoverable: false },
    { statusCode: 404, expected: "model-unavailable", recoverable: true },
    { statusCode: 408, expected: "request-timeout", recoverable: true },
    { statusCode: 429, expected: "rate-limited", recoverable: true },
  ] as const)("maps provider HTTP $statusCode errors to $expected", async ({ statusCode, expected, recoverable }) => {
    const runTextStream: AiTextStreamRunner = () =>
      failingTextStream(new ProviderStatusError(statusCode, "provider rejected secret-openai-key"))

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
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
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
      },
      expectedChatFailedEvent({ error: expected, recoverable }),
    ])
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
  })

  test("maps native text stream error categories without leaking provider details", async () => {
    const runTextStream: AiTextStreamRunner = () => failingTextStream(new AiTextStreamError("invalid-credential"))

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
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
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
      },
      expectedChatFailedEvent({ error: "invalid-credential", recoverable: false }),
    ])
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
  })

  test("emits native diagnostic summaries on chat-failed events", async () => {
    const traceEvents: AppendAiChatTraceInput[] = []
    const diagnosticSummary = {
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      apiFormat: "openai-responses" as const,
      endpointKind: "responses",
      baseURLOrigin: "https://api.example.com/v1",
      credentialSource: "z-pet-local-file",
      statusCode: 404,
      errorKind: "model-unavailable" as const,
      failureStage: "chat-request" as const,
      requestId: "chat-attempt-1",
      causeCode: "model-not-found",
    }
    const runTextStream: AiTextStreamRunner = () =>
      failingTextStream(new AiTextStreamError("model-unavailable", "provider-response", diagnosticSummary))

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          baseURL: "https://api.example.com/v1?token=secret-openai-key",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          traceId: "chat:conversation-1:message-1",
          appendTrace(event) {
            traceEvents.push(event)
          },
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
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
      },
      {
        ...expectedChatFailedEvent({ error: "model-unavailable", recoverable: true }),
        diagnosticSummary,
      },
    ])
    expect(traceEvents).toContainEqual(expect.objectContaining({
      step: "runner-dispatch",
      result: "failed",
      payloadSummary: expect.objectContaining({
        diagnosticEndpointKind: "responses",
        diagnosticBaseURLOrigin: "https://api.example.com/v1",
        diagnosticStatusCode: 404,
        requestId: "chat-attempt-1",
        diagnosticCauseCode: "model-not-found",
      }),
    }))
    expect(JSON.stringify(events)).not.toContain("secret-openai-key")
    expect(JSON.stringify(traceEvents)).not.toContain("token=secret-openai-key")
  })

  test("preserves explicit runner failure source in trace summaries", async () => {
    const traceEvents: AppendAiChatTraceInput[] = []
    const runTextStream: AiTextStreamRunner = () =>
      failingTextStream(new AiTextStreamError("unsupported-capability", "provider-response"))

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "vision-model",
          model: { supportsVision: true },
          credential: { status: "available", source: "stored", key: "secret-wecode-key" },
          traceId: "chat:conversation-1:message-1",
          appendTrace(event) {
            traceEvents.push(event)
          },
          messages: [
            {
              role: "user",
              content: "看看这张图",
              parts: [
                { type: "text", text: "看看这张图" },
                {
                  type: "image",
                  attachmentId: "attachment-1",
                  mediaType: "image/png",
                  name: "sketch.png",
                  sizeBytes: 128,
                  dataUrl: "data:image/png;base64,c2tldGNo",
                },
              ],
            },
          ],
        },
        runTextStream,
      ),
    )

    expect(events).toContainEqual(expectedChatFailedEvent({
      error: "unsupported-capability",
      recoverable: false,
      providerId: "openai-compatible",
      modelId: "vision-model",
      apiFormat: "openai-responses",
    }))
    expect(traceEvents).toContainEqual(expect.objectContaining({
      step: "runner-dispatch",
      result: "failed",
      reason: "unsupported-capability",
      payloadSummary: expect.objectContaining({
        failedSource: "provider-response",
        errorKind: "unsupported-capability",
      }),
    }))
    expect(JSON.stringify(traceEvents)).not.toContain("c2tldGNo")
    expect(JSON.stringify(traceEvents)).not.toContain("secret-wecode-key")
  })

  test("does not pass the API key into native credential boundary runners", async () => {
    const calls: Parameters<AiTextStreamRunner>[0][] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return textStream("hello")
    }
    runTextStream.usesNativeCredentialBoundary = true

    await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          baseURL: "https://api.wecodemaster.com/v1",
          credential: { status: "available", source: "stored", key: "secret-openai-key" },
          messages: [{ role: "user", content: "hello" }],
        },
        runTextStream,
      ),
    )

    expect(calls).toEqual([
      expect.objectContaining({
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
        baseURL: "https://api.wecodemaster.com/v1",
        messages: [{ role: "user", content: "hello" }],
      }),
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-openai-key")
  })

  test("maps an empty provider stream to a recoverable failure", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream()

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          credential: { status: "available", source: "stored", key: "secret-wecode-key" },
          messages: [{ role: "user", content: "你好" }],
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
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
      },
      expectedChatFailedEvent({ error: "unknown", recoverable: true }),
    ])
    expect(JSON.stringify(events)).not.toContain("secret-wecode-key")
  })

  test("passes provider-neutral image parts to capable vision routes", async () => {
    const calls: Parameters<AiTextStreamRunner>[0][] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return textStream("我看到了这张图。")
    }

    const messages = [
      {
        role: "user" as const,
        content: "看看这张图",
        parts: [
          { type: "text" as const, text: "看看这张图" },
          {
            type: "image" as const,
            attachmentId: "attachment-1",
            mediaType: "image/png" as const,
            name: "sketch.png",
            sizeBytes: 128,
            width: 640,
            height: 480,
            dataUrl: "data:image/png;base64,c2tldGNo",
          },
        ],
      },
    ]

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "vision-model",
          model: { supportsVision: true },
          credential: { status: "available", source: "stored", key: "secret-wecode-key" },
          messages,
        },
        runTextStream,
      ),
    )

    expect(calls).toEqual([
      expect.objectContaining({
        providerId: "openai-compatible",
        modelId: "vision-model",
        messages,
      }),
    ])
    expect(events).toContainEqual({
      type: "chat-text-delta",
      conversationId: "conversation-1",
      messageId: "message-1",
      delta: "我看到了这张图。",
    })
    expect(JSON.stringify(events)).not.toContain("c2tldGNo")
  })

  test("blocks image parts before provider calls when the route lacks vision", async () => {
    const calls: Parameters<AiTextStreamRunner>[0][] = []
    const traceEvents: AppendAiChatTraceInput[] = []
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
          providerId: "openai-compatible",
          modelId: "text-model",
          model: { supportsVision: false },
          credential: { status: "available", source: "stored", key: "secret-wecode-key" },
          traceId: "chat:conversation-1:message-1",
          appendTrace: (event) => {
            traceEvents.push(event)
          },
          messages: [
            {
              role: "user",
              content: "看看这张图",
              parts: [
                { type: "text", text: "看看这张图" },
                {
                  type: "image",
                  attachmentId: "attachment-1",
                  mediaType: "image/png",
                  name: "sketch.png",
                  sizeBytes: 128,
                  dataUrl: "data:image/png;base64,c2tldGNo",
                },
              ],
            },
          ],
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
        providerId: "openai-compatible",
        modelId: "text-model",
      },
      {
        type: "chat-failed",
        conversationId: "conversation-1",
        messageId: "message-1",
        error: "unsupported-capability",
        recoverable: false,
        providerId: "openai-compatible",
        modelId: "text-model",
        apiFormat: "openai-responses",
      },
    ])
    expect(traceEvents).toEqual([
      expect.objectContaining({
        traceId: "chat:conversation-1:message-1",
        step: "route-resolution",
        result: "ok",
        payloadSummary: expect.objectContaining({
          providerId: "openai-compatible",
          modelId: "text-model",
          apiFormat: "openai-responses",
          transport: "native-openai-responses",
          endpointKind: "responses",
          routeVision: false,
          modelSupportsVision: false,
        }),
      }),
      expect.objectContaining({
        traceId: "chat:conversation-1:message-1",
        step: "gateway-preflight",
        result: "failed",
        reason: "route-vision-disabled",
        payloadSummary: expect.objectContaining({
          includesImages: true,
          invalidImagePartCount: 0,
          failedSource: "gateway-preflight",
        }),
      }),
    ])
    expect(JSON.stringify(events)).not.toContain("c2tldGNo")
    expect(JSON.stringify(traceEvents)).not.toContain("c2tldGNo")
  })

  test("preserves separately streamed whitespace in paths and Markdown", async () => {
    const chunks = [
      "", "\n", "已读取：Windows", " ", "验收", " ", "2026-09-20/验收", " ", "完成.txt",
      "\n\n", "```text", "\n", "Windows", " ", "Pi", " ", "验收：verified", "\n", "```", "\n", "",
    ]
    const runTextStream: AiTextStreamRunner = () => textStream(...chunks)
    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          credential: { status: "available", source: "stored", key: "secret-wecode-key" },
          messages: [{ role: "user", content: "读取验收文件并保留格式" }],
        },
        runTextStream,
      ),
    )

    const deltas = events.filter((event) => event.type === "chat-text-delta")
    expect(deltas.map((event) => event.delta).join("")).toBe(chunks.join(""))
    expect(deltas.every((event) => event.delta.length > 0)).toBe(true)
    expect(events[events.length - 1]?.type).toBe("chat-completed")
  })

  test("does not emit blank text deltas before failing an empty reply", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("", "   ")

    const events = await collectEvents(
      streamAiTextChat(
        {
          conversationId: "conversation-1",
          messageId: "message-1",
          suiteId: "suite-1",
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          credential: { status: "available", source: "stored", key: "secret-wecode-key" },
          messages: [{ role: "user", content: "你好" }],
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
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
      },
      expectedChatFailedEvent({ error: "unknown", recoverable: true }),
    ])
  })
})
