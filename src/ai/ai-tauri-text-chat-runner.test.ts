import { describe, expect, test } from "vitest"

import type { AiTextStreamError, AiTextStreamRequest } from "./ai-gateway"
import { AI_TAURI_TEXT_CHAT_COMMAND, createTauriAiTextStreamRunner } from "./ai-tauri-text-chat-runner"

const baseRequest: AiTextStreamRequest = {
  providerId: "openai-compatible",
  modelId: "openai/gpt-5.5",
  apiKey: "secret-wecode-key",
  baseURL: "https://api.wecodemaster.com/v1",
  messages: [{ role: "user", content: "hello" }],
}

async function collectText(stream: AsyncIterable<string>): Promise<string[]> {
  const chunks: string[] = []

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
          baseURL: "https://api.wecodemaster.com/v1",
          messages: [{ role: "user", content: "hello" }],
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-wecode-key")
  })

  test("maps native error categories to AiTextStreamError", async () => {
    const runner = createTauriAiTextStreamRunner({
      async invoke() {
        throw "model-unavailable"
      },
    })

    await expect(collectText(runner(baseRequest))).rejects.toMatchObject({
      chatErrorKind: "model-unavailable",
    } satisfies Partial<AiTextStreamError>)
  })

  test("marks the runner as using the native credential boundary", () => {
    expect(createTauriAiTextStreamRunner().usesNativeCredentialBoundary).toBe(true)
  })
})
