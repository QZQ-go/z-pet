import { describe, expect, test } from "vitest"

import { AiTextStreamError, type AiTextStreamRunner } from "./ai-gateway"
import { createAiSdkConnectionTestRunner } from "./ai-sdk-connection-test-runner"

async function* textStream(...chunks: string[]): AsyncGenerator<string> {
  for (const chunk of chunks) {
    yield chunk
  }
}

describe("AI SDK connection test runner", () => {
  test("returns SDK adapter diagnostics for OpenRouter models", async () => {
    const runTextStream: AiTextStreamRunner = () => textStream("hello")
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
})
