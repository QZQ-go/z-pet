import { afterEach, describe, expect, test, vi } from "vitest"

import type { AiTextStreamChunk, AiTextStreamError, AiTextStreamRequest } from "./ai-gateway"
import type { AppendAiChatTraceInput } from "../chat/pet-chat-observability"
import { AI_TAURI_CANCEL_TEXT_CHAT_COMMAND, AI_TAURI_STREAM_TEXT_CHAT_COMMAND, AI_TAURI_TEXT_CHAT_COMMAND, createTauriAiTextStreamRunner } from "./ai-tauri-text-chat-runner"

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

const piRuntimeErrorKinds = [
  "pi-node-missing",
  "pi-node-invalid",
  "pi-node-version",
  "pi-runtime-invalid",
  "pi-config-invalid",
] as const

async function collectText(stream: AsyncIterable<AiTextStreamChunk>): Promise<AiTextStreamChunk[]> {
  const chunks: AiTextStreamChunk[] = []

  for await (const chunk of stream) {
    chunks.push(chunk)
  }

  return chunks
}

function installNativeChannelHarness() {
  let callback: ((message: { index: number; message: unknown }) => void) | undefined
  vi.stubGlobal("window", {
    __TAURI_INTERNALS__: {
      transformCallback(next: typeof callback) {
        callback = next
        return 1
      },
      unregisterCallback: vi.fn(),
    },
  })

  return {
    emit(index: number, message: unknown) {
      if (!callback) throw new Error("Native channel callback is not installed")
      callback({ index, message })
    },
  }
}

describe("Tauri AI text chat runner", () => {
  test.each(["openai-responses", "openai-chat-completions"] as const)("sends explicit OpenAI %s through the native boundary without replay or secrets", async (apiFormat) => {
    const invoke = vi.fn().mockResolvedValue("你好 😊")
    const runner = createTauriAiTextStreamRunner({ invoke })
    const request = { ...baseRequest, providerId: "openai" as const, model: { apiFormat, upstreamModelId: "exact/model" }, credentialRef: "ai-connection:responses" as const, disablePetActionTools: true }
    await expect(collectText(runner(request))).resolves.toEqual(["你好 😊"])
    expect(invoke).toHaveBeenCalledWith(AI_TAURI_TEXT_CHAT_COMMAND, expect.objectContaining({ providerId: "openai", modelId: "exact/model", apiFormat, credentialRef: request.credentialRef, enablePetActionTools: false }))
    expect(JSON.stringify(invoke.mock.calls)).not.toContain("secret-wecode-key")
    invoke.mockRejectedValueOnce({ kind: "provider-unavailable" })
    await expect(collectText(runner(request))).rejects.toThrow()
  })
  afterEach(() => { vi.unstubAllGlobals() })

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
          modelSupportsImages: false,
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-wecode-key")
  })

  test.each([
    ["off", "off"],
    ["light", "low"],
    ["medium", "medium"],
    ["high", "high"],
    ["max", "max"],
  ] as const)("passes the %s per-model reasoning choice through the native boundary", async (thinkingIntensity, reasoning) => {
    const invoke = vi.fn().mockResolvedValue("你好")
    const runner = createTauriAiTextStreamRunner({ invoke })
    await expect(collectText(runner({
      ...baseRequest,
      servicePresetId: "deepseek",
      modelId: "deepseek-v4-pro",
      baseURL: "https://api.deepseek.com",
      apiFormat: "openai-chat-completions",
      model: {
        thinkingIntensity,
        reasoningProfile: {
          source: "catalog",
          modelId: "deepseek-v4-pro",
          capability: "supported",
          control: "effort",
          apiFormat: "openai-chat-completions",
          servicePresetId: "deepseek",
          endpointProfile: "deepseek-api",
          baseURL: "https://api.deepseek.com",
          thinkingFormat: "deepseek",
          thinkingLevelMap: { off: "disabled", low: "low", medium: "medium", high: "high", max: "max" },
        },
      },
    }))).resolves.toEqual(["你好"])
    expect(invoke).toHaveBeenCalledWith(AI_TAURI_TEXT_CHAT_COMMAND, expect.objectContaining({ reasoning, reasoningCatalogSelection: true }))
  })

  test("preserves a legacy DeepSeek selection before the settings catalog is loaded", async () => {
    const invoke = vi.fn().mockResolvedValue("你好")
    const runner = createTauriAiTextStreamRunner({ invoke })
    await collectText(runner({
      ...baseRequest,
      servicePresetId: "deepseek",
      modelId: "deepseek-flash",
      baseURL: "https://api.deepseek.com",
      apiFormat: "openai-chat-completions",
      model: { thinkingIntensity: "high" },
    }))
    expect(invoke.mock.calls[0][1]).toMatchObject({ reasoning: "high", reasoningCatalogSelection: true })
  })

  test("omits a stale model intensity after the endpoint changes", async () => {
    const invoke = vi.fn().mockResolvedValue("你好")
    const runner = createTauriAiTextStreamRunner({ invoke })
    await collectText(runner({
      ...baseRequest,
      servicePresetId: "deepseek",
      modelId: "deepseek-v4-pro",
      apiFormat: "openai-chat-completions",
      model: { thinkingIntensity: "high" },
    }))
    expect(invoke.mock.calls[0][1]).not.toHaveProperty("reasoning")
  })

  test("passes only a route-bound token budget into the native request", async () => {
    const invoke = vi.fn().mockResolvedValue("你好")
    const runner = createTauriAiTextStreamRunner({ invoke })
    await collectText(runner({
      ...baseRequest,
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      apiFormat: "openai-chat-completions",
      modelId: "local-reasoning",
      baseURL: "https://custom.example/v1",
      model: {
        thinkingBudgetTokens: 4096,
        reasoningProfile: {
          source: "manual",
          modelId: "local-reasoning",
          capability: "supported",
          control: "token-budget",
          apiFormat: "openai-chat-completions",
          servicePresetId: "custom-openai-compatible",
          endpointProfile: "custom-compatible",
          baseURL: "https://custom.example/v1",
          tokenBudget: { min: 1024, max: 8192, step: 1024 },
          requestMapping: { budget: { path: "reasoning.budget_tokens" } },
        },
      },
    }))
    expect(invoke.mock.calls[0][1]).toMatchObject({ reasoningBudget: 4096 })
    await collectText(runner({
      ...baseRequest,
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      apiFormat: "openai-chat-completions",
      modelId: "local-reasoning",
      baseURL: "https://proxy.example/v1",
      model: {
        thinkingBudgetTokens: 4096,
        reasoningProfile: {
          source: "manual",
          modelId: "local-reasoning",
          capability: "supported",
          control: "token-budget",
          apiFormat: "openai-chat-completions",
          servicePresetId: "custom-openai-compatible",
          endpointProfile: "custom-compatible",
          baseURL: "https://custom.example/v1",
          tokenBudget: { min: 1024, max: 8192, step: 1024 },
          requestMapping: { budget: { path: "reasoning.budget_tokens" } },
        },
      },
    }))
    expect(invoke.mock.calls[1][1]).not.toHaveProperty("reasoningBudget")
  })

  test("leaves the native reasoning field unset for Auto", async () => {
    const invoke = vi.fn().mockResolvedValue("你好")
    const runner = createTauriAiTextStreamRunner({ invoke })
    await collectText(runner({ ...baseRequest, model: { thinkingIntensity: "auto" } }))
    expect(invoke.mock.calls[0][1]).not.toHaveProperty("reasoning")
  })

  test("forwards the frozen image-understanding route snapshot to native chat args", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "analysis ok"
      },
    })

    await expect(collectText(runner({
      providerId: "openai-compatible",
      modelId: "text-model",
      messages: [{ role: "user", content: "看看这张图" }],
      imageAnalysisRoute: {
        providerId: "openai",
        modelId: "gpt-vision",
        apiFormat: "openai-responses",
        credentialRef: "ai-connection:vision",
        credentialPolicy: "required",
        servicePresetId: "openai",
      },
    }))).resolves.toEqual(["analysis ok"])

    expect(calls).toHaveLength(1)
    const args = (calls[0] as [string, Record<string, unknown>])[1]
    expect(args.imageAnalysis).toEqual({
      providerId: "openai",
      modelId: "gpt-vision",
      apiFormat: "openai-responses",
      credentialRef: "ai-connection:vision",
      credentialPolicy: "required",
      servicePresetId: "openai",
    })
  })

  test("omits the image-analysis snapshot entirely when the purpose is unconfigured", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "没有分析工具"
      },
    })

    await expect(collectText(runner(baseRequest))).resolves.toEqual(["没有分析工具"])
    expect(calls).toHaveLength(1)
    expect("imageAnalysis" in (calls[0] as [string, Record<string, unknown>])[1]).toBe(false)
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
          modelSupportsImages: false,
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

  test("streams validated execution lifecycle and trusted Pi pet feedback chunks", async () => {
    const channel = installNativeChannelHarness()
    const runner = createTauriAiTextStreamRunner({
      async streamInvoke() {
        channel.emit(0, { type: "chat-execution-started", executionId: " work-1 ", category: "work" })
        channel.emit(1, { type: "chat-execution-started", executionId: "x".repeat(129), category: "work" })
        channel.emit(2, { type: "text-delta", delta: "完成" })
        channel.emit(3, {
          type: "pet-action-suggestion",
          source: "pi-pet-feedback",
          intent: { actionToken: "expression-happy", confidence: 0.9 },
        })
        channel.emit(4, { type: "chat-execution-ended", executionId: "work-1", category: "work", outcome: "succeeded" })
        channel.emit(5, { type: "completed" })
      },
    })

    await expect(collectText(runner({
      ...baseRequest,
      trace: { traceId: "chat:conversation-1:message-1", conversationId: "conversation-1", messageId: "message-1" },
    }))).resolves.toEqual([
      { type: "chat-execution-started", executionId: "work-1", category: "work" },
      "完成",
      {
        type: "pet-action-suggestion",
        trustedSource: "pi-pet-feedback",
        intent: { actionToken: "expression-happy", confidence: 0.9 },
      },
      { type: "chat-execution-ended", executionId: "work-1", category: "work", outcome: "succeeded" },
    ])
  })

  test("binds native assistant work to the current local pet identity", async () => {
    const channel = installNativeChannelHarness()
    const dispatch = vi.fn(async (_command, args) => {
      expect(args.suiteId).toBe("pet-local-42")
      expect(args.messages).toEqual(baseRequest.messages)
      expect(args).not.toHaveProperty("apiKey")
      channel.emit(0, { type: "completed" })
    })
    const runner = createTauriAiTextStreamRunner({ streamInvoke: dispatch })
    await collectText(runner({ ...baseRequest, suiteId: "pet-local-42" }))
    expect(dispatch).toHaveBeenCalledOnce()
  })

  test("passes valid model token limits and omits out-of-range settings on native streams", async () => {
    const channel = installNativeChannelHarness()
    const dispatch = vi.fn(async (_command: string, _args?: Record<string, unknown>) => {
      channel.emit(0, { type: "completed" })
    })
    const runner = createTauriAiTextStreamRunner({ streamInvoke: dispatch })

    await collectText(runner({
      ...baseRequest,
      model: { contextWindowTokens: 1_000_000, maxOutputTokens: 384_000 },
    }))
    expect(dispatch).toHaveBeenLastCalledWith(AI_TAURI_STREAM_TEXT_CHAT_COMMAND, expect.objectContaining({
      modelContextWindow: 1_000_000,
      modelMaxOutputTokens: 384_000,
    }))

    await collectText(runner({
      ...baseRequest,
      model: { contextWindowTokens: 0x1_0000_0000, maxOutputTokens: 15.5 },
    }))
    expect(dispatch.mock.lastCall?.[1]).not.toHaveProperty("modelContextWindow")
    expect(dispatch.mock.lastCall?.[1]).not.toHaveProperty("modelMaxOutputTokens")
  })

  test("uses assistant-safe task IDs and gives a retry a fresh task", async () => {
    const channel = installNativeChannelHarness()
    const requestIds: string[] = []
    const traceEvents: AppendAiChatTraceInput[] = []
    const runner = createTauriAiTextStreamRunner({
      async streamInvoke(_command, args) {
        if (!args) throw new Error("Expected native command arguments")
        requestIds.push(String(args.requestId))
        expect(args.diagnosticContext).toEqual({
          traceId: "chat:conversation-1:message-1", conversationId: "conversation-1", messageId: "message-1",
        })
        channel.emit(0, { type: "completed", requestId: args.requestId })
      },
    })
    const request = {
      ...baseRequest,
      suiteId: "pet-local-42",
      trace: {
        traceId: "chat:conversation-1:message-1", conversationId: "conversation-1", messageId: "message-1",
        appendTrace(event: AppendAiChatTraceInput) { traceEvents.push(event) },
      },
    }
    await collectText(runner(request))
    await collectText(runner(request))

    // assistant::begin_task only accepts these characters in its persisted task ID.
    for (const requestId of requestIds) expect(requestId).toMatch(/^[a-zA-Z0-9_.-]{1,160}$/)
    expect(new Set(requestIds).size).toBe(2)
    expect(traceEvents.map((event) => event.payloadSummary?.requestId)).toEqual(requestIds)
    expect(traceEvents).toEqual(requestIds.map((requestId) => expect.objectContaining({
      step: "runner-dispatch", result: "ok",
      payloadSummary: expect.objectContaining({ requestId, command: AI_TAURI_STREAM_TEXT_CHAT_COMMAND }),
    })))
  })

  test.each([new Error("Authorization: Bearer secret-native-token at /Users/private/worker"), "secret-native-token"])(
    "keeps correlation on an unstructured native failure without copying %s", async (failure) => {
      installNativeChannelHarness()
      const traceEvents: AppendAiChatTraceInput[] = []
      let requestId: unknown
      const runner = createTauriAiTextStreamRunner({
        async streamInvoke(command, args) {
          if (command === AI_TAURI_CANCEL_TEXT_CHAT_COMMAND) return true
          requestId = args?.requestId
          throw failure
        },
      })
      let caught: unknown
      try {
        await collectText(runner({
          ...baseRequest,
          trace: {
            traceId: "trace-1", conversationId: "conversation-1", messageId: "message-1",
            appendTrace(event) { traceEvents.push(event) },
          },
        }))
      } catch (error) { caught = error }
      expect(caught).toMatchObject({
        chatErrorKind: "unknown", failureSource: "native-runner",
        diagnosticSummary: { requestId, causeCode: "native-invoke-failed", failureStage: "channel" },
      })
      expect(traceEvents).toContainEqual(expect.objectContaining({
        result: "failed",
        payloadSummary: expect.objectContaining({ requestId, failedSource: "native-runner", diagnosticCauseCode: "native-invoke-failed" }),
      }))
      expect(JSON.stringify({ caught, traceEvents })).not.toMatch(/secret-native-token|\/Users\/private|Bearer/)
    },
  )

  test("identifies an incomplete native channel as a local protocol failure", async () => {
    installNativeChannelHarness()
    const runner = createTauriAiTextStreamRunner({ async streamInvoke() {} })
    await expect(collectText(runner(baseRequest))).rejects.toMatchObject({
      chatErrorKind: "unknown", failureSource: "native-runner",
      diagnosticSummary: { failureStage: "channel", causeCode: "native-stream-ended-without-terminal-event" },
    })
  })

  test.each(["request-build", "worker-start", "worker-protocol", "worker-execution", "channel", "persistence"])(
    "preserves unknown native cause and %s stage instead of blaming the provider", async (failureStage) => {
      const runner = createTauriAiTextStreamRunner({
        async invoke() {
          throw {
            kind: "invalid-task-owner", source: "provider-response",
            diagnosticSummary: { requestId: "chat-native-1", errorKind: "invalid-task-owner", failureStage },
            rawPayload: "secret-body",
          }
        },
      })
      await expect(collectText(runner(baseRequest))).rejects.toMatchObject({
        chatErrorKind: "unknown", failureSource: "native-runner",
        diagnosticSummary: { requestId: "chat-native-1", causeCode: "invalid-task-owner", errorKind: "unknown", failureStage },
      })
    },
  )

  test.each(["Bearer secret", "sk-secret", "/Users/private/error", "x".repeat(97)])(
    "rejects unsafe native cause code %s", async (causeCode) => {
      const runner = createTauriAiTextStreamRunner({
        async invoke() {
          throw { kind: causeCode, diagnosticSummary: { causeCode, requestId: "/Users/private/request", failureStage: "worker-execution" } }
        },
      })
      let caught: unknown
      try { await collectText(runner(baseRequest)) } catch (error) { caught = error }
      expect(caught).toMatchObject({ chatErrorKind: "unknown", diagnosticSummary: { failureStage: "worker-execution" } })
      expect((caught as AiTextStreamError).diagnosticSummary).not.toHaveProperty("causeCode")
      expect((caught as AiTextStreamError).diagnosticSummary).not.toHaveProperty("requestId")
    },
  )

  test("stops locally while a native operation is waiting for confirmation", async () => {
    installNativeChannelHarness()
    const abort = new AbortController()
    let finishNative!: () => void
    const invoke = vi.fn(async (command) => {
      if (command === AI_TAURI_CANCEL_TEXT_CHAT_COMMAND) return true
      return new Promise<void>((resolve) => { finishNative = resolve })
    })
    const runner = createTauriAiTextStreamRunner({ streamInvoke: invoke })
    const pending = collectText(runner({ ...baseRequest, signal: abort.signal }))
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" })
    await vi.waitFor(() => expect(finishNative).toBeTypeOf("function"))
    abort.abort()
    await rejected
    expect(invoke).toHaveBeenCalledWith(AI_TAURI_CANCEL_TEXT_CHAT_COMMAND, expect.any(Object))
    finishNative()
  })

  test("cancels native work when a consumer leaves before completion", async () => {
    const channel = installNativeChannelHarness()
    let finishNative!: () => void
    const invoke = vi.fn(async (command) => {
      if (command === AI_TAURI_CANCEL_TEXT_CHAT_COMMAND) return true
      channel.emit(0, { type: "text-delta", delta: "开始工作" })
      return new Promise<void>((resolve) => { finishNative = resolve })
    })
    const runner = createTauriAiTextStreamRunner({ streamInvoke: invoke })
    for await (const _chunk of runner(baseRequest)) break
    expect(invoke).toHaveBeenCalledWith(AI_TAURI_CANCEL_TEXT_CHAT_COMMAND, expect.any(Object))
    finishNative()
  })

  test("drains a queued execution end before a sticky cancellation and command failure", async () => {
    const channel = installNativeChannelHarness()
    const runner = createTauriAiTextStreamRunner({
      async streamInvoke() {
        channel.emit(0, { type: "chat-execution-started", executionId: "work-1", category: "work" })
        channel.emit(1, { type: "chat-execution-ended", executionId: "work-1", category: "work", outcome: "cancelled" })
        channel.emit(2, { type: "cancelled" })
        throw new Error("late native command failure")
      },
    })
    const chunks: AiTextStreamChunk[] = []
    let caught: unknown

    try {
      for await (const chunk of runner({
        ...baseRequest,
        trace: { traceId: "chat:conversation-1:message-1", conversationId: "conversation-1", messageId: "message-1" },
      })) {
        chunks.push(chunk)
      }
    } catch (error) {
      caught = error
    }

    expect(chunks).toEqual([
      { type: "chat-execution-started", executionId: "work-1", category: "work" },
      { type: "chat-execution-ended", executionId: "work-1", category: "work", outcome: "cancelled" },
    ])
    expect(caught).toMatchObject({ name: "AbortError" })
  })

  test("preserves suite-switch cancellation reason from the native stream", async () => {
    const channel = installNativeChannelHarness()
    const runner = createTauriAiTextStreamRunner({
      async streamInvoke() {
        channel.emit(0, { type: "cancelled", cancellationReason: "suite-switch" })
      },
    })
    let caught: unknown
    try {
      await collectText(runner(baseRequest))
    } catch (error) {
      caught = error
    }
    expect(caught).toMatchObject({ name: "AbortError", chatCancellationReason: "suite-switch" })
  })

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

  test.each(piRuntimeErrorKinds.flatMap((kind) => [
    { kind, streaming: false },
    { kind, streaming: true },
  ]))("preserves $kind from native startup (streaming: $streaming) without local details", async ({ kind, streaming }) => {
    if (streaming) {
      vi.stubGlobal("window", { __TAURI_INTERNALS__: { transformCallback: () => 1 } })
    }
    const traceEvents: unknown[] = []
    const fail = async () => {
      throw {
        kind,
        source: "native-runner",
        message: "Node failed: /Users/private/runtime/node, secret-runtime-token",
        diagnosticSummary: {
          errorKind: kind,
          failureStage: "request-build",
          nodePath: "/Users/private/runtime/node",
          rawPayload: "secret-runtime-token",
        },
      }
    }
    const runner = createTauriAiTextStreamRunner({
      invoke: fail,
      ...(streaming ? { streamInvoke: fail } : {}),
    })
    let caught: unknown
    try {
      await collectText(runner({
        ...baseRequest,
        trace: {
          traceId: "chat:conversation-1:message-1",
          conversationId: "conversation-1",
          messageId: "message-1",
          appendTrace(event) { traceEvents.push(event) },
        },
      }))
    } catch (error) {
      caught = error
    }

    expect(caught).toMatchObject({
      message: kind,
      chatErrorKind: kind,
      failureSource: "native-runner",
      diagnosticSummary: {
        providerId: baseRequest.providerId,
        modelId: baseRequest.modelId,
        errorKind: kind,
        failureStage: "request-build",
      },
    } satisfies Partial<AiTextStreamError>)
    expect(traceEvents).toContainEqual(expect.objectContaining({
      result: "failed",
      reason: kind,
      payloadSummary: expect.objectContaining({ diagnosticFailureStage: "request-build" }),
    }))
    const serialized = JSON.stringify({ caught, traceEvents })
    expect(serialized).not.toContain("/Users/private")
    expect(serialized).not.toContain("secret-runtime-token")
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
          modelSupportsImages: false,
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
          // ZP-2026-0159 B: explicit vision metadata gates the image tools.
          modelSupportsImages: true,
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
    })

    await expect(collectText(runner({
      ...baseRequest,
      providerId: "openai-compatible",
      modelId: "minimax-m2.7",
      apiFormat: "openai-chat-completions",
      model: { apiFormat: "anthropic-messages" },
      baseURL: "https://opencode.ai/inference/go/openai/v1",
    }))).resolves.toEqual(["OpenAI-compatible messages reply"])

    expect(calls).toEqual([
      [
        AI_TAURI_TEXT_CHAT_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "minimax-m2.7",
          apiFormat: "anthropic-messages",
          baseUrl: "https://opencode.ai/inference/go/openai/v1",
          enablePetActionTools: false,
          modelSupportsImages: false,
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
  })

  test("passes explicit chat-completions format to the native command", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiTextStreamRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return "custom compatible reply"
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
          modelSupportsImages: false,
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
          modelSupportsImages: false,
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
          modelSupportsImages: false,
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
