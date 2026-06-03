import { describe, expect, test } from "vitest"

import {
  AI_TAURI_DISCOVER_MODELS_COMMAND,
  createTauriAiModelDiscoveryRunner,
} from "./ai-tauri-model-discovery-runner"

describe("Tauri AI model discovery runner", () => {
  test("calls the native discovery command without passing API keys", async () => {
    const calls: unknown[] = []
    const runner = createTauriAiModelDiscoveryRunner({
      async invoke(command, args) {
        calls.push([command, args])
        return {
          ok: true,
          providerId: "openai-compatible",
          baseURL: "https://api.example.com",
          apiFormat: "openai-chat-completions",
          endpointPath: "GET /models",
          models: [
            { id: "local-model", source: "remote" },
          ],
          lastSeenAt: "2026-05-18T00:00:00.000Z",
        }
      },
    })

    await expect(runner({
      providerId: "openai-compatible",
      apiFormat: "openai-chat-completions",
      credentialRef: "ai-connection:local",
      credentialPolicy: "none",
      baseURL: "https://api.example.com/v1",
      modelDiscovery: { type: "openai-models", path: "/models" },
    })).resolves.toMatchObject({
      ok: true,
      endpointPath: "GET /models",
      models: [{ id: "local-model", source: "remote" }],
    })

    expect(calls).toEqual([
      [
        AI_TAURI_DISCOVER_MODELS_COMMAND,
        {
          providerId: "openai-compatible",
          apiFormat: "openai-chat-completions",
          credentialRef: "ai-connection:local",
          credentialPolicy: "none",
          baseUrl: "https://api.example.com/v1",
          modelDiscovery: { type: "openai-models", path: "/models" },
        },
      ],
    ])
    expect(JSON.stringify(calls)).not.toContain("secret")
  })

  test("maps rejected native errors to redacted discovery results", async () => {
    const runner = createTauriAiModelDiscoveryRunner({
      async invoke() {
        throw "invalid-credential"
      },
    })

    await expect(runner({
      providerId: "openai-compatible",
      baseURL: "https://api.example.com/v1?api_key=secret",
      modelDiscovery: { type: "openai-models", path: "/models" },
    })).resolves.toEqual({
      ok: false,
      providerId: "openai-compatible",
      baseURL: "https://api.example.com/v1",
      apiFormat: "openai-responses",
      endpointPath: "GET /models",
      models: [],
      errorKind: "invalid-credential",
    })
  })

  test("does not echo unsafe discovery paths when native validation rejects", async () => {
    const runner = createTauriAiModelDiscoveryRunner({
      async invoke() {
        throw "unsupported-capability"
      },
    })

    await expect(runner({
      providerId: "openai-compatible",
      baseURL: "https://api.example.com/v1",
      modelDiscovery: { type: "openai-models", path: "/models?api_key=secret" },
    })).resolves.toEqual({
      ok: false,
      providerId: "openai-compatible",
      baseURL: "https://api.example.com/v1",
      apiFormat: "openai-responses",
      models: [],
      errorKind: "unsupported-capability",
    })
  })
})
