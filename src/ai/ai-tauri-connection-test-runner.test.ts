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
          apiFormat: undefined,
          baseUrl: "https://api.wecodemaster.com/v1",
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
      baseURL: "https://api.wecodemaster.com/v1",
      apiFormat: "openai-responses",
      endpointKind: "responses",
      credentialSource: "z-pet-local-file",
      errorKind: "invalid-credential",
    })
  })

  test.each([true, false])("records an upstream model probe against the local model ID (ok=%s)", async (ok) => {
    const runner = createTauriAiConnectionTestRunner({
      async invoke(_command, args) {
        expect(args?.modelId).toBe("provider/model-v2")
        return {
          ok,
          providerId: "openai-compatible",
          modelId: args?.modelId,
          apiFormat: "openai-chat-completions",
          endpointKind: "chat-completions",
          credentialSource: "not-required",
          ...(!ok ? { errorKind: "model-unavailable" } : {}),
        }
      },
    })
    await expect(runner({
      providerId: "openai-compatible",
      modelId: "local-model",
      model: { upstreamModelId: "provider/model-v2" },
    })).resolves.toMatchObject({ ok, modelId: "local-model" })
  })

  test("passes explicit chat-completions format without passing API keys", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiConnectionTestRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return {
          ok: true,
          providerId: "openai-compatible",
          modelId: "local-model",
          baseURL: "http://localhost:11434",
          apiFormat: "openai-chat-completions",
          endpointKind: "chat-completions",
          credentialSource: "z-pet-local-file",
        }
      },
    })

    await expect(runner({
      providerId: "openai-compatible",
      modelId: "local-model",
      apiFormat: "openai-chat-completions",
      credentialPolicy: "none",
      apiKey: "secret-key-that-must-stay-out-of-tauri-args",
      baseURL: "http://localhost:11434/v1",
    })).resolves.toMatchObject({
      ok: true,
      apiFormat: "openai-chat-completions",
      endpointKind: "chat-completions",
    })

    expect(calls).toEqual([
      [
        AI_TAURI_TEST_CONNECTION_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "local-model",
          apiFormat: "openai-chat-completions",
          credentialPolicy: "none",
          baseUrl: "http://localhost:11434/v1",
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-key-that-must-stay-out-of-tauri-args")
  })

  test("passes model-level messages format without passing API keys", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiConnectionTestRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return {
          ok: true,
          providerId: "openai-compatible",
          modelId: "minimax-m2.7",
          baseURL: "https://opencode.ai",
          apiFormat: "anthropic-messages",
          endpointKind: "messages",
          credentialSource: "z-pet-local-file",
        }
      },
    })

    await expect(runner({
      providerId: "openai-compatible",
      modelId: "minimax-m2.7",
      apiFormat: "openai-chat-completions",
      model: { apiFormat: "anthropic-messages" },
      apiKey: "secret-key-that-must-stay-out-of-tauri-args",
      baseURL: "https://opencode.ai/inference/go/openai/v1",
    })).resolves.toMatchObject({
      ok: true,
      apiFormat: "anthropic-messages",
      endpointKind: "messages",
    })

    expect(calls).toEqual([
      [
        AI_TAURI_TEST_CONNECTION_COMMAND,
        {
          providerId: "openai-compatible",
          modelId: "minimax-m2.7",
          apiFormat: "anthropic-messages",
          baseUrl: "https://opencode.ai/inference/go/openai/v1",
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-key-that-must-stay-out-of-tauri-args")
  })

  test("passes Anthropic Messages diagnostics to Tauri without passing API keys", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiConnectionTestRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return {
          ok: true,
          providerId: "anthropic",
          modelId: "claude-sonnet-4-5",
          baseURL: "https://api.anthropic.com",
          apiFormat: "anthropic-messages",
          endpointKind: "messages",
          credentialSource: "z-pet-local-file",
        }
      },
    })

    await expect(runner({
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
      apiKey: "secret-key-that-must-stay-out-of-tauri-args",
      baseURL: "https://api.anthropic.com/v1",
    })).resolves.toMatchObject({
      ok: true,
      apiFormat: "anthropic-messages",
      endpointKind: "messages",
    })

    expect(calls).toEqual([
      [
        AI_TAURI_TEST_CONNECTION_COMMAND,
        {
          providerId: "anthropic",
          modelId: "claude-sonnet-4-5",
          apiFormat: undefined,
          baseUrl: "https://api.anthropic.com/v1",
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-key-that-must-stay-out-of-tauri-args")
  })

  test("passes Gemini GenerateContent diagnostics to Tauri without passing API keys", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiConnectionTestRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return {
          ok: true,
          providerId: "gemini",
          modelId: "gemini-2.5-flash",
          baseURL: "https://generativelanguage.googleapis.com",
          apiFormat: "gemini-generate-content",
          endpointKind: "generate-content",
          credentialSource: "z-pet-local-file",
        }
      },
    })

    await expect(runner({
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
      apiKey: "secret-key-that-must-stay-out-of-tauri-args",
    })).resolves.toMatchObject({
      ok: true,
      apiFormat: "gemini-generate-content",
      endpointKind: "generate-content",
    })

    expect(calls).toEqual([
      [
        AI_TAURI_TEST_CONNECTION_COMMAND,
        {
          providerId: "gemini",
          modelId: "gemini-2.5-flash",
          apiFormat: undefined,
          baseUrl: undefined,
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret-key-that-must-stay-out-of-tauri-args")
  })
})
