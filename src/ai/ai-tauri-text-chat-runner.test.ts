import { describe, expect, test } from "vitest"

import type { AiTextStreamChunk, AiTextStreamError, AiTextStreamRequest } from "./ai-gateway"
import { AI_TAURI_TEXT_CHAT_COMMAND, createTauriAiTextStreamRunner } from "./ai-tauri-text-chat-runner"

const baseRequest: AiTextStreamRequest = {
  providerId: "openai-compatible",
  modelId: "openai/gpt-5.5",
  apiKey: "secret-wecode-key",
  baseURL: "https://api.wecodemaster.com/v1",
  messages: [{ role: "user", content: "hello" }],
}

const expandedExpressionActionTokens = [
  "expression-happy",
  "expression-sleepy",
  "expression-smug",
  "expression-confused",
] as const

async function collectText(stream: AsyncIterable<AiTextStreamChunk>): Promise<AiTextStreamChunk[]> {
  const chunks: AiTextStreamChunk[] = []

  for await (const chunk of stream) {
    chunks.push(chunk)
  }

  return chunks
}

describe("Tauri AI text chat runner", () => {
  test("calls the native chat command without passing the API key through command args", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "你好"
      },
    })

    await expect(collectText(runner(baseRequest))).resolves.toEqual(["你好"])

    expect(calls).toEqual([
      [
        AI_TAURI_TEXT_CHAT_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          apiFormat: undefined,
          baseUrl: "https://api.wecodemaster.com/v1",
          enablePetActionTools: false,
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-wecode-key")
  })

  test("passes optional credential policy to native local chat without leaking API keys", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "local"
      },
    })

    await expect(collectText(runner({
      providerId: "openai-compatible",
      modelId: "llama3.2",
      apiFormat: "openai-chat-completions",
      credentialPolicy: "none",
      baseURL: "http://localhost:11434/v1",
      messages: [{ role: "user", content: "hello" }],
    }))).resolves.toEqual(["local"])

    expect(calls).toEqual([
      [
        AI_TAURI_TEXT_CHAT_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "llama3.2",
          apiFormat: "openai-chat-completions",
          credentialPolicy: "none",
          baseUrl: "http://localhost:11434/v1",
          enablePetActionTools: false,
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
  })

  test("yields sanitized pet action suggestions from structured native chat output", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return {
          text: "可以呀",
          petActionSuggestions: [
            {
              actionToken: "expression",
              emotion: "happy",
              intensity: "medium",
              fallbackEmotion: "happy",
              confidence: 0.9,
              tool_call_id: "provider-call-1",
              rawPayload: { tauriCommand: "move_window" },
            },
          ],
        }
      },
    })

    const chunks = await collectText(runner(baseRequest))

    expect(chunks).toEqual([
      "可以呀",
      {
        type: "pet-action-suggestion",
        intent: {
          actionToken: "expression",
          emotion: "happy",
          intensity: "medium",
          fallbackEmotion: "happy",
          confidence: 0.9,
        },
      },
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-wecode-key")
    expect(JSON.stringify(chunks)).not.toContain("tool_call_id")
    expect(JSON.stringify(chunks)).not.toContain("move_window")
  })

  test.each(expandedExpressionActionTokens)(
    "yields native %s pet action suggestions without provider raw payload",
    async (actionToken) => {
      const runner = createTauriAiTextStreamRunner({
        async invoke() {
          return {
            text: "可以呀",
            petActionSuggestions: [
              {
                actionToken,
                tool_call_id: "provider-call-1",
                rawPayload: { tauriCommand: "move_window" },
              },
            ],
          }
        },
      })

      const chunks = await collectText(runner(baseRequest))

      expect(chunks).toEqual([
        "可以呀",
        {
          type: "pet-action-suggestion",
          intent: {
            actionToken,
          },
        },
      ])
      expect(JSON.stringify(chunks)).not.toContain("provider-call-1")
      expect(JSON.stringify(chunks)).not.toContain("move_window")
    },
  )

  test("maps native error categories to AiTextStreamError", async () => {
    const traceEvents: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke() {
        throw "model-unavailable"
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      trace: {
        traceId: "chat:conversation-1:message-1",
        conversationId: "conversation-1",
        messageId: "message-1",
        appendTrace(event) {
          traceEvents.push(event)
        },
      },
    }))).rejects.toMatchObject({
      chatErrorKind: "model-unavailable",
      failureSource: "provider-response",
    } satisfies Partial<AiTextStreamError>)
    expect(traceEvents).toContainEqual(expect.objectContaining({
      step: "runner-dispatch",
      result: "failed",
      reason: "model-unavailable",
      payloadSummary: expect.objectContaining({
        failedSource: "provider-response",
        errorKind: "model-unavailable",
      }),
    }))
  })

  test("preserves structured native runner failure sources", async () => {
    const traceEvents: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke() {
        throw {
          kind: "unsupported-capability",
          source: "native-runner",
          rawPayload: "provider-secret",
        }
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      trace: {
        traceId: "chat:conversation-1:message-1",
        conversationId: "conversation-1",
        messageId: "message-1",
        appendTrace(event) {
          traceEvents.push(event)
        },
      },
    }))).rejects.toMatchObject({
      chatErrorKind: "unsupported-capability",
      failureSource: "native-runner",
    } satisfies Partial<AiTextStreamError>)
    expect(traceEvents).toContainEqual(expect.objectContaining({
      step: "runner-dispatch",
      result: "failed",
      reason: "unsupported-capability",
      payloadSummary: expect.objectContaining({
        failedSource: "native-runner",
        errorKind: "unsupported-capability",
      }),
    }))
    expect(JSON.stringify(traceEvents)).not.toContain("provider-secret")
  })

  test("preserves native diagnostic summaries without leaking raw provider payloads", async () => {
    const traceEvents: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke() {
        throw {
          kind: "model-unavailable",
          source: "provider-response",
          diagnosticSummary: {
            providerId: "openai-compatible",
            modelId: "openai/gpt-5.5",
            apiFormat: "openai-responses",
            endpointKind: "responses",
            baseURLOrigin: "https://api.example.com/v1",
            credentialSource: "z-pet-local-file",
            statusCode: 404,
            errorKind: "model-unavailable",
            failureStage: "chat-request",
            rawProviderBody: "secret-openai-key",
          },
          rawPayload: "secret-openai-key",
        }
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      baseURL: "https://api.example.com/v1?token=secret",
      trace: {
        traceId: "chat:conversation-1:message-1",
        conversationId: "conversation-1",
        messageId: "message-1",
        appendTrace(event) {
          traceEvents.push(event)
        },
      },
    }))).rejects.toMatchObject({
      chatErrorKind: "model-unavailable",
      failureSource: "provider-response",
      diagnosticSummary: {
        providerId: "openai-compatible",
        modelId: "openai/gpt-5.5",
        apiFormat: "openai-responses",
        endpointKind: "responses",
        baseURLOrigin: "https://api.example.com/v1",
        credentialSource: "z-pet-local-file",
        statusCode: 404,
        errorKind: "model-unavailable",
        failureStage: "chat-request",
      },
    } satisfies Partial<AiTextStreamError>)
    expect(traceEvents).toContainEqual(expect.objectContaining({
      step: "runner-dispatch",
      result: "failed",
      reason: "model-unavailable",
      payloadSummary: expect.objectContaining({
        diagnosticEndpointKind: "responses",
        diagnosticBaseURLOrigin: "https://api.example.com/v1",
        diagnosticStatusCode: 404,
        diagnosticFailureStage: "chat-request",
      }),
    }))
    expect(JSON.stringify(traceEvents)).not.toContain("secret-openai-key")
    expect(JSON.stringify(traceEvents)).not.toContain("token=secret")
  })

  test("routes explicit OpenAI-compatible chat-completions through the native command", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "OpenAI-compatible native reply"
      },
      fallbackRunner() {
        throw new Error("SDK fallback should not be called")
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      providerId: "openai-compatible",
      modelId: "local-model",
      apiFormat: "openai-chat-completions",
      apiKey: "secret-compatible-key",
      baseURL: "http://localhost:11434/v1",
    }))).resolves.toEqual(["OpenAI-compatible native reply"])

    expect(calls).toEqual([
      [
        AI_TAURI_TEXT_CHAT_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "local-model",
          apiFormat: "openai-chat-completions",
          baseUrl: "http://localhost:11434/v1",
          enablePetActionTools: false,
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-compatible-key")
  })

  test("passes provider-neutral image parts to the native command without API keys", async () => {
    const calls: unknown[] = []
    const traceEvents: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "看到了"
      },
      fallbackRunner() {
        throw new Error("SDK fallback should not be called")
      },
    })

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
            sizeBytes: 6,
            width: 640,
            height: 480,
            dataUrl: "data:image/png;base64,c2tldGNo",
          },
        ],
      },
    ]

    await expect(collectText(runner({
      ...baseRequest,
      modelId: "vision-model",
      model: { supportsVision: true },
      messages,
      trace: {
        traceId: "chat:conversation-1:message-1",
        conversationId: "conversation-1",
        messageId: "message-1",
        appendTrace(event) {
          traceEvents.push(event)
        },
      },
    }))).resolves.toEqual(["看到了"])

    expect(calls).toEqual([
      [
        AI_TAURI_TEXT_CHAT_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "vision-model",
          apiFormat: undefined,
          baseUrl: "https://api.wecodemaster.com/v1",
          enablePetActionTools: false,
          messages,
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-wecode-key")
    expect(traceEvents).toEqual([
      expect.objectContaining({
        traceId: "chat:conversation-1:message-1",
        sourceWindow: "tauri",
        step: "runner-dispatch",
        result: "ok",
        payloadSummary: expect.objectContaining({
          runner: "native",
          command: AI_TAURI_TEXT_CHAT_COMMAND,
          endpointKind: "responses",
          sendsImageParts: true,
          imagePartCount: 1,
          imageMediaTypes: ["image/png"],
          imageSizeBytes: [6],
          imageDimensions: ["640x480"],
          imageHasDataUrl: [true],
        }),
      }),
    ])
    expect(JSON.stringify(traceEvents)).not.toContain("c2tldGNo")
  })

  test("routes model-level OpenAI-compatible messages overrides through the native command", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "OpenAI-compatible messages reply"
      },
      fallbackRunner() {
        throw new Error("SDK fallback should not be called")
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      providerId: "openai-compatible",
      modelId: "minimax-m2.7",
      apiFormat: "openai-chat-completions",
      model: { apiFormat: "anthropic-messages" },
      baseURL: "https://opencode.ai/zen/go/v1",
    }))).resolves.toEqual(["OpenAI-compatible messages reply"])

    expect(calls).toEqual([
      [
        AI_TAURI_TEXT_CHAT_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "minimax-m2.7",
          apiFormat: "anthropic-messages",
          baseUrl: "https://opencode.ai/zen/go/v1",
          enablePetActionTools: false,
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
  })

  test("routes non-native providers through the fallback runner", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke() {
        throw new Error("native runner should not be called")
      },
      fallbackRunner(request) {
        calls.push(request)
        return collectableTextStream("来自 SDK fallback")
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      baseURL: undefined,
    }))).resolves.toEqual(["来自 SDK fallback"])

    expect(calls).toEqual([
      {
        ...baseRequest,
        providerId: "openrouter",
        modelId: "openai/gpt-4o-mini",
        baseURL: undefined,
      },
    ])
  })

  test("passes SDK fallback pet action suggestion chunks through unchanged", async () => {
    const runner = createTauriAiTextStreamRunner({
      async invoke() {
        throw new Error("native runner should not be called")
      },
      fallbackRunner() {
        return collectableTextStream(
          "来自 SDK fallback",
          {
            type: "pet-action-suggestion",
            intent: {
              actionToken: "expression-happy",
              emotion: "happy",
            },
          },
        )
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      providerId: "openai",
      modelId: "gpt-4.1-mini",
      baseURL: undefined,
    }))).resolves.toEqual([
      "来自 SDK fallback",
      {
        type: "pet-action-suggestion",
        intent: {
          actionToken: "expression-happy",
          emotion: "happy",
        },
      },
    ])
  })

  test("passes explicit chat-completions format to the native command", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "custom compatible reply"
      },
      fallbackRunner() {
        throw new Error("SDK fallback should not be called")
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      modelId: "local-model",
      apiFormat: "openai-chat-completions",
      baseURL: "http://localhost:11434/v1",
    }))).resolves.toEqual(["custom compatible reply"])

    expect(calls).toEqual([
      [
        AI_TAURI_TEXT_CHAT_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "local-model",
          apiFormat: "openai-chat-completions",
          baseUrl: "http://localhost:11434/v1",
          enablePetActionTools: false,
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-wecode-key")
  })

  test("routes Anthropic Messages through the native command without passing the API key", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "anthropic native reply"
      },
      fallbackRunner() {
        throw new Error("SDK fallback should not be called")
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
      apiKey: "secret-anthropic-key",
      baseURL: "https://api.anthropic.com/v1",
    }))).resolves.toEqual(["anthropic native reply"])

    expect(calls).toEqual([
      [
        AI_TAURI_TEXT_CHAT_COMMAND,
        {
          providerId: "anthropic",
          modelId: "claude-sonnet-4-5",
          apiFormat: undefined,
          baseUrl: "https://api.anthropic.com/v1",
          enablePetActionTools: false,
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-anthropic-key")
  })

  test("routes Gemini GenerateContent through the native command without passing the API key", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "gemini native reply"
      },
      fallbackRunner() {
        throw new Error("SDK fallback should not be called")
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
      apiKey: "secret-gemini-key",
      baseURL: undefined,
    }))).resolves.toEqual(["gemini native reply"])

    expect(calls).toEqual([
      [
        AI_TAURI_TEXT_CHAT_COMMAND,
        {
          providerId: "gemini",
          modelId: "gemini-2.5-flash",
          apiFormat: undefined,
          baseUrl: undefined,
          enablePetActionTools: false,
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-gemini-key")
  })

  test("marks the runner as using the native credential boundary", () => {
    expect(createTauriAiTextStreamRunner().usesNativeCredentialBoundary).toBe(true)
  })
})

async function* collectableTextStream(...deltas: AiTextStreamChunk[]): AsyncGenerator<AiTextStreamChunk> {
  for (const delta of deltas) {
    yield delta
  }
}
