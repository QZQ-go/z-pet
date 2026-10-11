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
    expect(() => require.resolve("ai")).not.toThrow()
  })

  test("creates the selected provider model and returns textStream deltas", async () => {
    const streamCalls: unknown[] = []
    const streamText: AiSdkStreamText<FakeModel> = (input) => {
      streamCalls.push(input)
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

    expect(streamCalls[0]).toMatchObject({
      model: {
        providerId: "openai",
        modelId: "gpt-4.1-mini",
        apiKey: "secret-openai-key",
      },
      messages: [{ role: "user", content: "hello" }],
    })
    expect(streamCalls[0]).not.toHaveProperty("tools")
  })

  test("passes baseURL to OpenAI-compatible provider factories", async () => {
    const streamCalls: unknown[] = []
    const streamText: AiSdkStreamText<FakeModel> = (input) => {
      streamCalls.push(input)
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

    expect(streamCalls[0]).toMatchObject({
      model: {
        providerId: "openai-compatible",
        modelId: "local-model",
        apiKey: "compatible-key",
        baseURL: "http://localhost:11434/v1",
      },
    })
    expect((streamCalls[0] as { model?: unknown }).model).toEqual({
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

  test("keeps SDK fallback pet action tools disabled by default even for capable routes", async () => {
    const streamCalls: unknown[] = []
    const streamText: AiSdkStreamText<FakeModel> = (input) => {
      streamCalls.push(input)
      return {
        textStream: textStream(),
        fullStream: fullStream(
          {
            type: "tool-call",
            toolCallId: "sdk-call-1",
            toolName: "suggest_pet_action",
            input: {
              actionToken: "expression-happy",
              emotion: "happy",
              intensity: "medium",
              fallbackEmotion: "happy",
              confidence: 0.9,
              tool_call_id: "raw-provider-call",
              tauriCommand: "move_window",
            },
            providerMetadata: { secretProviderPayload: true },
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
    expect(JSON.stringify(chunks)).not.toContain("sdk-call-1")
    expect(JSON.stringify(chunks)).not.toContain("raw-provider-call")
    expect(JSON.stringify(chunks)).not.toContain("move_window")
    expect(JSON.stringify(chunks)).not.toContain("secretProviderPayload")
  })

  test("keeps unverified SDK fallback routes text-only without tools", async () => {
    const streamCalls: unknown[] = []
    const streamText: AiSdkStreamText<FakeModel> = (input) => {
      streamCalls.push(input)
      return {
        textStream: textStream(),
        fullStream: fullStream(
          {
            type: "tool-call",
            toolCallId: "sdk-call-1",
            toolName: "suggest_pet_action",
            input: { actionToken: "expression-happy" },
          },
          { type: "text-delta", text: "text-only" },
        ),
      }
    }
    const runTextStream = createAiSdkTextStreamRunner({
      providerFactories: createProviderFactories(),
      streamText,
    })

    const chunks = await collectText(
      runTextStream({
        providerId: "anthropic",
        modelId: "claude-sonnet-4-5",
        apiFormat: "ai-sdk-adapter-fallback",
        apiKey: "secret-anthropic-key",
        messages: [{ role: "user", content: "播放一个开心表情" }],
      }),
    )

    expect(chunks).toEqual(["text-only"])
    expect(streamCalls[0]).not.toHaveProperty("tools")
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

  test("ignores non-pet SDK tool parts and malformed pet action inputs", async () => {
    const streamText: AiSdkStreamText<FakeModel> = () => ({
      textStream: textStream(),
      fullStream: fullStream(
        {
          type: "tool-input-start",
          toolCallId: "sdk-call-1",
          toolName: "suggest_pet_action",
        },
        {
          type: "tool-call",
          toolCallId: "sdk-call-2",
          toolName: "search",
          input: { query: "expression-happy" },
        },
        {
          type: "tool-call",
          toolCallId: "sdk-call-3",
          toolName: "suggest_pet_action",
          input: { emotion: "ecstatic", confidence: 2 },
        },
        {
          type: "tool-result",
          toolCallId: "sdk-call-4",
          toolName: "suggest_pet_action",
          input: { actionToken: "expression-happy" },
          output: { actionToken: "expression-happy" },
        },
        { type: "text-delta", text: "still chatting" },
      ),
    })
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
    ).resolves.toEqual(["still chatting"])
  })

  test("passes the request-level output cap through to the SDK stream input", async () => {
    const streamCalls: unknown[] = []
    const streamText: AiSdkStreamText<FakeModel> = (input) => {
      streamCalls.push(input)
      return { textStream: textStream("capped") }
    }
    const runTextStream = createAiSdkTextStreamRunner({
      providerFactories: createProviderFactories(),
      streamText,
    })

    await collectText(
      runTextStream({
        providerId: "openrouter",
        modelId: "openai/gpt-4o-mini",
        apiKey: "secret-openrouter-key",
        maxOutputTokens: 16,
        messages: [{ role: "user", content: "z-pet connection test" }],
      }),
    )

    expect(streamCalls[0]).toMatchObject({ maxOutputTokens: 16 })

    // 未设置时不注入字段，普通聊天输出长度保持 provider 默认。
    streamCalls.length = 0
    await collectText(
      runTextStream({
        providerId: "openrouter",
        modelId: "openai/gpt-4o-mini",
        apiKey: "secret-openrouter-key",
        messages: [{ role: "user", content: "hello" }],
      }),
    )
    expect(streamCalls[0]).not.toHaveProperty("maxOutputTokens")
  })

  test("does not retry SDK fallback without tools when pet action tools are disabled by default", async () => {
    const streamCalls: unknown[] = []
    const streamText: AiSdkStreamText<FakeModel> = (input) => {
      streamCalls.push(input)
      return { textStream: textStream("plain fallback") }
    }
    const runTextStream = createAiSdkTextStreamRunner({
      providerFactories: createProviderFactories(),
      streamText,
    })

    await expect(
      collectText(
        runTextStream({
          providerId: "openrouter",
          modelId: "openai/gpt-4o-mini",
          apiKey: "secret-openrouter-key",
          messages: [{ role: "user", content: "hello" }],
        }),
      ),
    ).resolves.toEqual(["plain fallback"])

    expect(streamCalls).toHaveLength(1)
    expect(streamCalls[0]).not.toHaveProperty("tools")
  })
})
