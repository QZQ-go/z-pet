import { describe, expect, test } from "vitest"

import { AiTextStreamError, type AiTextStreamRunner } from "./ai-gateway"
import { createAiSdkConnectionTestRunner } from "./ai-sdk-connection-test-runner"

async function* textStream(...chunks: string[]): AsyncGenerator<string> {
  for (const chunk of chunks) {
    yield chunk
  }
}

describe("AI SDK connection test runner", () => {
  test("returns chat-completions diagnostics for OpenCode Go Qwen models", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("hello")
    const runner = createAiSdkConnectionTestRunner({ runTextStream })

    await expect(runner({
      providerId: "opencode-go",
      modelId: "qwen3.6-plus",
      apiKey: "test-key",
    })).resolves.toEqual({
      ok: true,
      providerId: "opencode-go",
      modelId: "qwen3.6-plus",
      apiFormat: "ai-sdk-adapter-fallback",
      endpointKind: "chat-completions",
      credentialSource: "stored",
    })
  })

  test("maps typed chat errors into redacted diagnostics", async () => {
    const runTextStream: AiTextStreamRunner = async function* failingRunner() {
      throw new AiTextStreamError("rate-limited")
    }
    const runner = createAiSdkConnectionTestRunner({ runTextStream })

    await expect(runner({
      providerId: "opencode-go",
      modelId: "minimax-m2.7",
      apiKey: "test-key",
    })).resolves.toEqual({
      ok: false,
      providerId: "opencode-go",
      modelId: "minimax-m2.7",
      apiFormat: "ai-sdk-adapter-fallback",
      endpointKind: "messages",
      credentialSource: "stored",
      errorKind: "rate-limited",
    })
  })
})
