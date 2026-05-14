import { describe, expect, test } from "vitest"

import {
  AI_TAURI_TEST_CONNECTION_COMMAND,
  createTauriAiConnectionTestRunner,
} from "./ai-tauri-connection-test-runner"

describe("Tauri AI connection test runner", () => {
  test("calls the native diagnostic command without passing API keys", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiConnectionTestRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return {
          ok: true,
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          baseURL: "https://api.wecodemaster.com",
          apiFormat: "openai-responses",
          endpointKind: "responses",
          credentialSource: "z-pet-local-file",
        }
      },
    })

    await expect(runner({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      apiKey: "secret-key-that-must-stay-out-of-tauri-args",
      baseURL: "https://api.wecodemaster.com/v1",
    })).resolves.toEqual({
      ok: true,
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com",
      apiFormat: "openai-responses",
      endpointKind: "responses",
      credentialSource: "z-pet-local-file",
    })

    expect(calls).toEqual([
      [
        AI_TAURI_TEST_CONNECTION_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "openai/gpt-5.5",
          baseURL: "https://api.wecodemaster.com/v1",
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-key-that-must-stay-out-of-tauri-args")
  })

  test("maps rejected native error categories to redacted diagnostics", async () => {
    const runner = createTauriAiConnectionTestRunner({
      async invoke() {
        throw "invalid-credential"
      },
    })

    await expect(runner({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    })).resolves.toEqual({
      ok: false,
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com",
      apiFormat: "openai-responses",
      endpointKind: "responses",
      credentialSource: "z-pet-local-file",
      errorKind: "invalid-credential",
    })
  })
})
