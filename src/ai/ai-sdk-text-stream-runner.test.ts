import { createRequire } from "node:module"

import { describe, expect, test } from "vitest"

import {
  type AiSdkProviderFactoryMap,
  type AiSdkStreamPart,
  type AiSdkStreamText,
  createAiSdkTextStreamRunner,
} from "./ai-sdk-text-stream-runner"
import type { AiTextStreamChunk } from "./ai-gateway"

type FakeModel = {
  providerId: string
  modelId: string
  apiKey: string
  baseURL?: string
}

async function collectText(deltas: AsyncIterable<AiTextStreamChunk>): Promise<AiTextStreamChunk[]> {
  const collected: AiTextStreamChunk[] = []

  for await (const delta of deltas) {
    collected.push(delta)
  }

  return collected
}

async function* textStream(...deltas: string[]): AsyncGenerator<string> {
  for (const delta of deltas) {
    yield delta
  }
}

async function* fullStream(...parts: AiSdkStreamPart[]): AsyncGenerator<AiSdkStreamPart> {
  for (const part of parts) {
    yield part
  }
}

function createProviderFactories(): AiSdkProviderFactoryMap<FakeModel> {
  return {
    openai: ({ apiKey }) => (modelId) => ({ providerId: "openai", modelId, apiKey }),
    anthropic: ({ apiKey }) => (modelId) => ({ providerId: "anthropic", modelId, apiKey }),
    gemini: ({ apiKey }) => (modelId) => ({ providerId: "gemini", modelId, apiKey }),
    openrouter: ({ apiKey }) => (modelId) => ({ providerId: "openrouter", modelId, apiKey }),
    "openai-compatible": ({ apiKey, baseURL }) => (modelId) => ({
      providerId: "openai-compatible",
      modelId,
      apiKey,
      baseURL,
    }),
    "opencode-go": ({ apiKey, baseURL }) => (modelId) => ({
      providerId: "opencode-go",
      modelId,
      apiKey,
      baseURL,
    }),
  }
}

describe("AI SDK text stream runner", () => {
  test("keeps default provider SDK packages resolvable for Vite dynamic imports", () => {
    const require = createRequire(import.meta.url)

    expect(() => require.resolve("@ai-sdk/openai")).not.toThrow()
    expect(() => require.resolve("@ai-sdk/anthropic")).not.toThrow()
    expect(() => require.resolve("@ai-sdk/google")).not.toThrow()
    expect(() => require.resolve("@openrouter/ai-sdk-provider")).not.toThrow()
    expect(() => require.resolve("@ai-sdk/openai-compatible")).not.toThrow()
    expect(() => require.resolve("@ai-sdk/alibaba")).not.toThrow()
    expect(() => require.resolve("ai")).not.toThrow()
  })

  test("creates the selected provider model and returns textStream deltas", async () => {
    const streamCalls: { model: FakeModel; messages: unknown }[] = []
    const streamText: AiSdkStreamText<FakeModel> = (input) => {
      streamCalls.push({ model: input.model, messages: input.messages })
      return { textStream: textStream("hello", " ai") }
    }
    const runTextStream = createAiSdkTextStreamRunner({
      providerFactories: createProviderFactories(),
      streamText,
    })

    await expect(
      collectText(
        runTextStream({
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          apiKey: "secret-openai-key",
          messages: [{ role: "user", content: "hello" }],
        }),
      ),
    ).resolves.toEqual(["hello", " ai"])

    expect(streamCalls).toEqual([
      {
        model: {
          providerId: "openai",
          modelId: "gpt-4.1-mini",
          apiKey: "secret-openai-key",
        },
        messages: [{ role: "user", content: "hello" }],
      },
    ])
  })

  test("passes baseURL to OpenAI-compatible provider factories", async () => {
    const streamCalls: { model: FakeModel; messages: unknown }[] = []
    const streamText: AiSdkStreamText<FakeModel> = (input) => {
      streamCalls.push({ model: input.model, messages: input.messages })
      return { textStream: textStream("compatible") }
    }
    const runTextStream = createAiSdkTextStreamRunner({
      providerFactories: createProviderFactories(),
      streamText,
    })

    await collectText(
      runTextStream({
        providerId: "openai-compatible",
        modelId: "local-model",
        apiKey: "compatible-key",
        baseURL: "http://localhost:11434/v1",
        messages: [{ role: "user", content: "hello" }],
      }),
    )

    expect(streamCalls[0]?.model).toEqual({
      providerId: "openai-compatible",
      modelId: "local-model",
      apiKey: "compatible-key",
      baseURL: "http://localhost:11434/v1",
    })
  })

  test("falls back to fullStream text deltas when textStream is empty", async () => {
    const streamText: AiSdkStreamText<FakeModel> = () => ({
      textStream: textStream(),
      fullStream: fullStream({ type: "text-delta", text: "来自 fullStream 的回复" }),
    })
    const runTextStream = createAiSdkTextStreamRunner({
      providerFactories: createProviderFactories(),
      streamText,
    })

    await expect(
      collectText(
        runTextStream({
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          apiKey: "compatible-key",
          baseURL: "https://api.wecodemaster.com/v1",
          messages: [{ role: "user", content: "你好" }],
        }),
      ),
    ).resolves.toEqual(["来自 fullStream 的回复"])
  })

  test("does not pass tools and ignores SDK tool events in fallback streams", async () => {
    const streamCalls: unknown[] = []
    const streamText: AiSdkStreamText<FakeModel> = (input) => {
      streamCalls.push(input)
      return {
        textStream: textStream(),
        fullStream: fullStream(
          {
            type: "tool-call",
            text: JSON.stringify({ actionToken: "expression-happy" }),
          },
          { type: "text-delta", text: "fallback text" },
        ),
      }
    }
    const runTextStream = createAiSdkTextStreamRunner({
      providerFactories: createProviderFactories(),
      streamText,
    })

    const chunks = await collectText(
      runTextStream({
        providerId: "openai",
        modelId: "gpt-4.1-mini",
        apiKey: "secret-openai-key",
        messages: [{ role: "user", content: "播放一个开心表情" }],
      }),
    )

    expect(chunks).toEqual(["fallback text"])
    expect(streamCalls[0]).not.toHaveProperty("tools")
    expect(JSON.stringify(chunks)).not.toContain("pet-action-suggestion")
    expect(JSON.stringify(chunks)).not.toContain("expression-happy")
  })

  test("falls back to reasoning deltas only when no text deltas are available", async () => {
    const streamText: AiSdkStreamText<FakeModel> = () => ({
      textStream: textStream(),
      fullStream: fullStream({ type: "reasoning-delta", text: "推理字段里的回复" }),
    })
    const runTextStream = createAiSdkTextStreamRunner({
      providerFactories: createProviderFactories(),
      streamText,
    })

    await expect(
      collectText(
        runTextStream({
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          apiKey: "compatible-key",
          baseURL: "https://api.wecodemaster.com/v1",
          messages: [{ role: "user", content: "你好" }],
        }),
      ),
    ).resolves.toEqual(["推理字段里的回复"])
  })
})
