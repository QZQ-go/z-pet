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
      expect.objectContaining({
        providerId: "openai",
        modelId: "gpt-4.1-mini",
        apiKey: "stored-openai-key",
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
      expect.objectContaining({
        providerId: "gemini",
        modelId: "gemini-2.5-flash",
        apiKey: "env-gemini-key",
        messages: [{ role: "user", content: "hello" }],
      }),
    ])
  })

  test("falls back to OPENAI_COMPATIBLE_API_KEY for openai-compatible providers", async () => {
    const calls: Parameters<AiGatewayServiceTextStreamRunner>[0][] = []
    const gateway = createAiGatewayService({
      env: {
        OPENAI_COMPATIBLE_API_KEY: "env-compatible-key",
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
        modelId: "gpt-4o-mini",
        baseURL: "https://api.example.com/v1",
        messages: [{ role: "user", content: "hello" }],
      }),
    )

    expect(calls).toEqual([
      expect.objectContaining({
        providerId: "openai-compatible",
        modelId: "gpt-4o-mini",
        apiKey: "env-compatible-key",
        baseURL: "https://api.example.com/v1",
        messages: [{ role: "user", content: "hello" }],
      }),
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
      expect.objectContaining({
        providerId: "openai-compatible",
        modelId: "local-model",
        apiKey: "stored-compatible-key",
        baseURL: "http://localhost:11434/v1",
        messages: [{ role: "user", content: "hello" }],
      }),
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
        messageId: "message-1",
        error: "missing-credential",
        recoverable: true,
        providerId: "anthropic",
        modelId: "claude-sonnet-4-5",
        apiFormat: "anthropic-messages",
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

  test("runs native connection diagnostics for local services without credentials", async () => {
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
          baseURL: "http://localhost:11434/v1",
          apiFormat: "openai-chat-completions",
          endpointKind: "chat-completions",
          credentialSource: "not-required",
        })
      },
    })

    await expect(gateway.testConnection({
      providerId: "openai-compatible",
      modelId: "llama3.2",
      apiFormat: "openai-chat-completions",
      credentialPolicy: "none",
      baseURL: "http://localhost:11434/v1",
    })).resolves.toEqual({
      ok: true,
      providerId: "openai-compatible",
      modelId: "llama3.2",
      baseURL: "http://localhost:11434/v1",
      apiFormat: "openai-chat-completions",
      endpointKind: "chat-completions",
      credentialSource: "not-required",
    })

    expect(calls).toEqual([
      {
        providerId: "openai-compatible",
        modelId: "llama3.2",
        apiFormat: "openai-chat-completions",
        credentialPolicy: "none",
        baseURL: "http://localhost:11434/v1",
      },
    ])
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

    // ZP-2026-0085：openai-compatible 默认 native route——诊断请求不携带
    // 明文 key，凭据由原生命令在请求时解析。
    expect(calls).toEqual([
      {
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
        baseURL: "https://api.wecodemaster.com/v1",
      },
    ])
    expect(JSON.stringify(await gateway.testConnection({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    }))).not.toContain("stored-compatible-key")
  })

  test("resolves a single plaintext key only for sdk-fetch connection tests", async () => {
    const calls: unknown[] = []
    const gateway = createAiGatewayService({
      env: {},
      credentialStore: createMemoryAiCredentialStore({
        "ai-connection:weocode": "stored-wecode-key",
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
          baseURL: request.baseURL ?? "",
          apiFormat: "ai-sdk-adapter-fallback",
          endpointKind: "sdk-adapter",
          credentialSource: "stored",
        })
      },
    })

    await expect(gateway.testConnection({
      providerId: "openai",
      modelId: "gpt-5.5",
      credentialRef: "ai-connection:weocode",
      baseURL: "https://api.wecodemaster.com/v1",
    })).resolves.toMatchObject({ ok: true, credentialSource: "stored" })

    // sdk fetch 路径（openai 预设默认 adapter fallback）仍会把按需解析的
    // 明文 key 交给 runner。
    expect(calls).toEqual([
      {
        providerId: "openai",
        modelId: "gpt-5.5",
        credentialRef: "ai-connection:weocode",
        apiKey: "stored-wecode-key",
        baseURL: "https://api.wecodemaster.com/v1",
      },
    ])
  })
})
