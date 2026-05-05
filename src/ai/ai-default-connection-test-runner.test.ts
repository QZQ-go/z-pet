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

  test("dispatches OpenCode Go diagnostics to the SDK runner", async () => {
    const nativeRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "opencode-go", modelId: "kimi-k2.6" })
    const sdkRunner = vi.fn().mockResolvedValue({ ok: true, providerId: "opencode-go", modelId: "kimi-k2.6" })
    const runner = createDefaultAiConnectionTestRunner({ nativeRunner, sdkRunner })

    await runner({ providerId: "opencode-go", modelId: "kimi-k2.6", apiKey: "test-key" })

    expect(sdkRunner).toHaveBeenCalledTimes(1)
    expect(nativeRunner).not.toHaveBeenCalled()
  })
})
