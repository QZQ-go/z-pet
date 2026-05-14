import { describe, expect, test, vi } from "vitest"

import { createDefaultAiConnectionTestRunner } from "./ai-default-connection-test-runner"

describe("default AI connection test runner", () => {
  test("dispatches WeCode diagnostics to the native runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "openai-compatible", modelId: "openai/gpt-5.5" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "openai-compatible", modelId: "openai/gpt-5.5" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({ providerId: "openai-compatible", modelId: "openai/gpt-5.5" })

    expect(nativeRunner).toHaveBeenCalledTimes(1)
    expect(sdkRunner).not.toHaveBeenCalled()
  })

  test("dispatches OpenCode Go chat-completions diagnostics to the native runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "opencode-go", modelId: "deepseek-v4-flash" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "opencode-go", modelId: "deepseek-v4-flash" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({ providerId: "opencode-go", modelId: "deepseek-v4-flash", apiKey: "test-key" })

    expect(nativeRunner).toHaveBeenCalledTimes(1)
    expect(sdkRunner).not.toHaveBeenCalled()
  })

  test("dispatches explicit OpenAI-compatible chat-completions diagnostics to the native runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "openai-compatible", modelId: "local-model" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "openai-compatible", modelId: "local-model" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({
      providerId: "openai-compatible",
      modelId: "local-model",
      apiFormat: "openai-chat-completions",
      apiKey: "test-key",
      baseURL: "http://localhost:11434/v1",
    })

    expect(nativeRunner).toHaveBeenCalledTimes(1)
    expect(sdkRunner).not.toHaveBeenCalled()
  })

  test("dispatches Anthropic Messages diagnostics to the native runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "anthropic", modelId: "claude-sonnet-4-5" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "anthropic", modelId: "claude-sonnet-4-5" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({ providerId: "anthropic", modelId: "claude-sonnet-4-5", apiKey: "test-key" })

    expect(nativeRunner).toHaveBeenCalledTimes(1)
    expect(sdkRunner).not.toHaveBeenCalled()
  })

  test("dispatches Gemini GenerateContent diagnostics to the native runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "gemini", modelId: "gemini-2.5-flash" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "gemini", modelId: "gemini-2.5-flash" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({ providerId: "gemini", modelId: "gemini-2.5-flash", apiKey: "test-key" })

    expect(nativeRunner).toHaveBeenCalledTimes(1)
    expect(sdkRunner).not.toHaveBeenCalled()
  })

  test("keeps explicit Gemini SDK fallback diagnostics out of the native runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "gemini", modelId: "gemini-2.5-flash" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "gemini", modelId: "gemini-2.5-flash" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
      apiFormat: "ai-sdk-adapter-fallback",
      apiKey: "test-key",
    })

    expect(nativeRunner).not.toHaveBeenCalled()
    expect(sdkRunner).toHaveBeenCalledTimes(1)
  })

  test("keeps SDK chat-completions fallback routes out of the native runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "opencode-go", modelId: "qwen3.6-plus" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "opencode-go", modelId: "qwen3.6-plus" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({ providerId: "opencode-go", modelId: "qwen3.6-plus", apiKey: "test-key" })

    expect(nativeRunner).not.toHaveBeenCalled()
    expect(sdkRunner).toHaveBeenCalledTimes(1)
  })
})
