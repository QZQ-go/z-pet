import { describe, expect, test, vi } from "vitest"

import { createDefaultAiConnectionTestRunner } from "./ai-default-connection-test-runner"

describe("default AI connection test runner", () => {
  test.each(["openai-responses", "openai-chat-completions"] as const)("dispatches explicit OpenAI %s diagnostics through the host", async (apiFormat) => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })
    const request = { providerId: "openai" as const, modelId: "alias", apiFormat: "ai-sdk-adapter-fallback" as const, model: { apiFormat, upstreamModelId: "exact-id" }, credentialRef: "ai-connection:test" as const }
    await runner(request)
    expect(nativeRunner).toHaveBeenCalledWith(request)
    expect(sdkRunner).not.toHaveBeenCalled()
  })
  test("dispatches OpenAI-compatible responses diagnostics to the native runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "openai-compatible", modelId: "gpt-4o-mini" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "openai-compatible", modelId: "gpt-4o-mini" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({ providerId: "openai-compatible", modelId: "gpt-4o-mini" })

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

  test("keeps OpenRouter SDK fallback routes out of the native runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "openrouter", modelId: "openai/gpt-4o-mini" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "openrouter", modelId: "openai/gpt-4o-mini" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({ providerId: "openrouter", modelId: "openai/gpt-4o-mini", apiKey: "test-key" })

    expect(nativeRunner).not.toHaveBeenCalled()
    expect(sdkRunner).toHaveBeenCalledTimes(1)
  })
})
