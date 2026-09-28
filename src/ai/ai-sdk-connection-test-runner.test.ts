import { describe, expect, test } from "vitest"

import { AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS } from "./ai-connection-test-semantics"
import { AiTextStreamError, type AiTextStreamRunner } from "./ai-gateway"
import { createAiSdkConnectionTestRunner } from "./ai-sdk-connection-test-runner"

async function* textStream(...chunks: string[]): AsyncGenerator<string> {
  for (const chunk of chunks) {
    yield chunk
  }
}

describe("AI SDK connection test runner", () => {
  test("returns SDK adapter diagnostics for OpenRouter models", async () => {
    const calls: unknown[] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return textStream("hello")
    }
    const runner = createAiSdkConnectionTestRunner({ runTextStream })

    await expect(runner({
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiKey: "test-key",
    })).resolves.toEqual({
      ok: true,
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiFormat: "ai-sdk-adapter-fallback",
      endpointKind: "sdk-adapter",
      credentialSource: "stored",
    })
    expect(calls).toEqual([
      expect.objectContaining({
        providerId: "openrouter",
        modelId: "openai/gpt-4o-mini",
        apiFormat: undefined,
        model: undefined,
        apiKey: "test-key",
      }),
    ])
  })

  test("passes model-level route metadata through the probe request", async () => {
    const calls: unknown[] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return textStream("hello")
    }
    const runner = createAiSdkConnectionTestRunner({ runTextStream })

    await expect(runner({
      providerId: "openai-compatible",
      modelId: "minimax-m2.7",
      apiFormat: "openai-chat-completions",
      model: { apiFormat: "anthropic-messages" },
      apiKey: "test-key",
      baseURL: "https://opencode.ai/zen/go/v1/messages?api_key=secret",
    })).resolves.toEqual({
      ok: true,
      providerId: "openai-compatible",
      modelId: "minimax-m2.7",
      baseURL: "https://opencode.ai/zen/go/v1",
      apiFormat: "anthropic-messages",
      endpointKind: "messages",
      credentialSource: "stored",
    })
    expect(calls).toEqual([
      expect.objectContaining({
        providerId: "openai-compatible",
        modelId: "minimax-m2.7",
        apiFormat: "openai-chat-completions",
        model: { apiFormat: "anthropic-messages" },
        baseURL: "https://opencode.ai/zen/go/v1/messages?api_key=secret",
      }),
    ])
  })

  test("maps typed chat errors into redacted diagnostics", async () => {
    const runTextStream: AiTextStreamRunner = async function* failingRunner() {
      throw new AiTextStreamError("rate-limited")
    }
    const runner = createAiSdkConnectionTestRunner({ runTextStream })

    await expect(runner({
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiKey: "test-key",
    })).resolves.toEqual({
      ok: false,
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiFormat: "ai-sdk-adapter-fallback",
      endpointKind: "sdk-adapter",
      credentialSource: "stored",
      errorKind: "rate-limited",
    })
  })

  // ZP-2026-0089：流式首块之后立即失败不能被上报为成功——必须等到终态。
  test("reports failure when the stream errors right after the first chunk", async () => {
    const runTextStream: AiTextStreamRunner = async function* failingAfterFirstChunk() {
      yield "he"
      throw new AiTextStreamError("provider-unavailable")
    }
    const runner = createAiSdkConnectionTestRunner({ runTextStream })

    await expect(runner({
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiKey: "test-key",
    })).resolves.toEqual({
      ok: false,
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiFormat: "ai-sdk-adapter-fallback",
      endpointKind: "sdk-adapter",
      credentialSource: "stored",
      errorKind: "provider-unavailable",
    })
  })

  test("consumes multi-chunk streams fully before declaring success", async () => {
    const yielded: string[] = []
    const runTextStream: AiTextStreamRunner = async function* multiChunkRunner() {
      for (const chunk of ["he", "llo", "!"]) {
        yielded.push(chunk)
        yield chunk
      }
    }
    const runner = createAiSdkConnectionTestRunner({ runTextStream })

    await expect(runner({
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiKey: "test-key",
    })).resolves.toMatchObject({ ok: true })
    expect(yielded).toEqual(["he", "llo", "!"])
  })

  // ZP-2026-0089：费用披露声称"输出上限 16 token"，SDK 路线必须以请求级上限兑现，
  // 并且排空循环要有超时兜底，避免失联 endpoint 把"测试中"状态永久挂起。
  test("caps the probe output tokens and passes a timeout-bound abort signal", async () => {
    const calls: unknown[] = []
    const runTextStream: AiTextStreamRunner = (request) => {
      calls.push(request)
      return textStream("ok")
    }
    const runner = createAiSdkConnectionTestRunner({ runTextStream, probeTimeoutMs: 1_000 })

    await expect(runner({
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiKey: "test-key",
    })).resolves.toMatchObject({ ok: true })

    expect(calls[0]).toMatchObject({
      maxOutputTokens: AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS,
    })
    expect(typeof (calls[0] as { signal?: AbortSignal }).signal?.aborted).toBe("boolean")
  })

  test("reports request-timeout when the stream stalls past the probe deadline", async () => {
    const runTextStream: AiTextStreamRunner = async function* stalledStream() {
      yield "he"
      // 模拟首块之后连接挂起：既不结束也不报错。
      await new Promise<never>(() => {})
    }
    const runner = createAiSdkConnectionTestRunner({ runTextStream, probeTimeoutMs: 20 })

    await expect(runner({
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiKey: "test-key",
    })).resolves.toEqual({
      ok: false,
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      apiFormat: "ai-sdk-adapter-fallback",
      endpointKind: "sdk-adapter",
      credentialSource: "stored",
      errorKind: "request-timeout",
    })
  })
})
