import { describe, expect, test } from "vitest"

import type { AiChatEvent } from "./ai-chat-events"
import { createMemoryAiCredentialStore } from "./ai-credential-store"
import { type AiGatewayServiceTextStreamRunner, createAiGatewayService } from "./ai-gateway-service"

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

describe("AI Gateway service", () => {
  test("resolves stored credentials and streams provider text as app events", async () => {
    const calls: Parameters<AiGatewayServiceTextStreamRunner>[0][] = []
    const credentialStore = createMemoryAiCredentialStore({ openai: "stored-openai-key" })
    const gateway = createAiGatewayService({
      env: {},
      credentialStore,
      runTextStream(request) {
        calls.push(request)
        return textStream("hello")
      },
    })

    const events = await collectEvents(
      gateway.streamTextChat({
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "openai",
        modelId: "gpt-4.1-mini",
        messages: [{ role: "user", content: "hello" }],
      }),
    )

    expect(calls).toEqual([
      {
        providerId: "openai",
        modelId: "gpt-4.1-mini",
        apiKey: "stored-openai-key",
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
        delta: "hello",
      },
      {
        type: "chat-completed",
        conversationId: "conversation-1",
        messageId: "message-1",
      },
    ])
    expect(JSON.stringify(events)).not.toContain("stored-openai-key")
  })

  test("falls back to provider environment variables when no stored credential exists", async () => {
    const calls: Parameters<AiGatewayServiceTextStreamRunner>[0][] = []
    const gateway = createAiGatewayService({
      env: {
        GOOGLE_GENERATIVE_AI_API_KEY: "",
        GEMINI_API_KEY: "env-gemini-key",
      },
      credentialStore: createMemoryAiCredentialStore(),
      runTextStream(request) {
        calls.push(request)
        return textStream("gemini")
      },
    })

    await collectEvents(
      gateway.streamTextChat({
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "gemini",
        modelId: "gemini-2.5-flash",
        messages: [{ role: "user", content: "hello" }],
      }),
    )

    expect(calls).toEqual([
      {
        providerId: "gemini",
        modelId: "gemini-2.5-flash",
        apiKey: "env-gemini-key",
        messages: [{ role: "user", content: "hello" }],
      },
    ])
  })

  test("falls back to WECODE_API_KEY for openai-compatible providers", async () => {
    const calls: Parameters<AiGatewayServiceTextStreamRunner>[0][] = []
    const gateway = createAiGatewayService({
      env: {
        WECODE_API_KEY: "env-compatible-key",
      },
      credentialStore: createMemoryAiCredentialStore(),
      runTextStream(request) {
        calls.push(request)
        return textStream("compatible")
      },
    })

    await collectEvents(
      gateway.streamTextChat({
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
        baseURL: "https://api.wecodemaster.com/v1",
        messages: [{ role: "user", content: "hello" }],
      }),
    )

    expect(calls).toEqual([
      {
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
        apiKey: "env-compatible-key",
        baseURL: "https://api.wecodemaster.com/v1",
        messages: [{ role: "user", content: "hello" }],
      },
    ])
  })

  test("resolves OpenCode Go credentials from environment variables", async () => {
    const calls: Parameters<AiGatewayServiceTextStreamRunner>[0][] = []
    const gateway = createAiGatewayService({
      env: {
        OPENCODE_API_KEY: "env-opencode-key",
      },
      credentialStore: createMemoryAiCredentialStore(),
      runTextStream(request) {
        calls.push(request)
        return textStream("opencode")
      },
    })

    await collectEvents(
      gateway.streamTextChat({
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "opencode-go",
        modelId: "qwen3.6-plus",
        messages: [{ role: "user", content: "hello" }],
      }),
    )

    expect(calls).toEqual([
      {
        providerId: "opencode-go",
        modelId: "qwen3.6-plus",
        apiKey: "env-opencode-key",
        messages: [{ role: "user", content: "hello" }],
      },
    ])
  })

  test("passes app-scoped OpenAI-compatible baseURL to the text stream runner", async () => {
    const calls: Parameters<AiGatewayServiceTextStreamRunner>[0][] = []
    const credentialStore = createMemoryAiCredentialStore({ "openai-compatible": "stored-compatible-key" })
    const gateway = createAiGatewayService({
      env: {},
      credentialStore,
      runTextStream(request) {
        calls.push(request)
        return textStream("compatible")
      },
    })

    await collectEvents(
      gateway.streamTextChat({
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "openai-compatible",
        modelId: "local-model",
        baseURL: "http://localhost:11434/v1",
        messages: [{ role: "user", content: "hello" }],
      }),
    )

    expect(calls).toEqual([
      {
        providerId: "openai-compatible",
        modelId: "local-model",
        apiKey: "stored-compatible-key",
        baseURL: "http://localhost:11434/v1",
        messages: [{ role: "user", content: "hello" }],
      },
    ])
  })

  test("emits missing credential events without calling provider", async () => {
    const calls: Parameters<AiGatewayServiceTextStreamRunner>[0][] = []
    const gateway = createAiGatewayService({
      env: {},
      credentialStore: createMemoryAiCredentialStore(),
      runTextStream(request) {
        calls.push(request)
        return textStream("unexpected")
      },
    })

    const events = await collectEvents(
      gateway.streamTextChat({
        conversationId: "conversation-1",
        messageId: "message-1",
        suiteId: "suite-1",
        providerId: "anthropic",
        modelId: "claude-sonnet-4-5",
        messages: [{ role: "user", content: "hello" }],
      }),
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

  test("returns a missing credential connection diagnostic without calling the runner", async () => {
    const calls: unknown[] = []
    const gateway = createAiGatewayService({
      env: {},
      credentialStore: createMemoryAiCredentialStore(),
      runTextStream() {
        return textStream("unexpected")
      },
      testConnection(request) {
        calls.push(request)
        return Promise.resolve({
          ok: true,
          providerId: request.providerId,
          modelId: request.modelId,
          apiFormat: "ai-sdk-adapter-fallback",
          endpointKind: "sdk-adapter",
          credentialSource: "stored",
        })
      },
    })

    await expect(gateway.testConnection({
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
    })).resolves.toEqual({
      ok: false,
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
      baseURL: undefined,
      apiFormat: "anthropic-messages",
      endpointKind: "messages",
      credentialSource: "missing",
      errorKind: "missing-credential",
    })
    expect(calls).toEqual([])
  })

  test("runs a credentialed connection diagnostic through the injected boundary", async () => {
    const calls: unknown[] = []
    const gateway = createAiGatewayService({
      env: {},
      credentialStore: createMemoryAiCredentialStore({
        "openai-compatible": "stored-compatible-key",
      }),
      runTextStream() {
        return textStream("unexpected")
      },
      testConnection(request) {
        calls.push(request)
        return Promise.resolve({
          ok: true,
          providerId: request.providerId,
          modelId: request.modelId,
          baseURL: "https://api.wecodemaster.com",
          apiFormat: "openai-responses",
          endpointKind: "responses",
          credentialSource: "z-pet-local-file",
        })
      },
    })

    await expect(gateway.testConnection({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    })).resolves.toEqual({
      ok: true,
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com",
      apiFormat: "openai-responses",
      endpointKind: "responses",
      credentialSource: "z-pet-local-file",
    })

    expect(calls).toEqual([
      {
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
        apiKey: "stored-compatible-key",
        baseURL: "https://api.wecodemaster.com/v1",
      },
    ])
    expect(JSON.stringify(await gateway.testConnection({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    }))).not.toContain("stored-compatible-key")
  })
})
