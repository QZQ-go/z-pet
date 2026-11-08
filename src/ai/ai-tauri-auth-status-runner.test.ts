import { describe, expect, test } from "vitest"
import { createTauriAiAuthStatusRunner } from "./ai-tauri-auth-status-runner"

describe("Tauri Pi auth-status runner", () => {
  test("sends connection identity without a secret and normalizes the status", async () => {
    let received: Record<string, unknown> | undefined
    const run = createTauriAiAuthStatusRunner({
      invoke: async (_command, args) => {
        received = args
        return {
          status: "missing", authType: "api-key", source: "connection",
          binding: {
            providerId: "openai-compatible", upstreamProviderId: "deepseek", api: "openai-completions",
            apiFormat: "openai-chat-completions", endpointProfile: "deepseek-api", authPolicy: "required",
            supported: ["text", "tools"], status: "supported",
          },
        }
      },
    })
    const result = await run({ providerId: "openai-compatible", servicePresetId: "deepseek", modelId: "deepseek-chat", credentialRef: "ai-connection:one" })
    expect(received).toEqual({ providerId: "openai-compatible", servicePresetId: "deepseek", modelId: "deepseek-chat", credentialRef: "ai-connection:one" })
    expect(result).toMatchObject({ status: "missing", authType: "api-key", source: "connection" })
  })

  test("rejects malformed host data and secret-shaped status payloads", async () => {
    const run = createTauriAiAuthStatusRunner({ invoke: async () => ({ status: "configured" }) })
    await expect(run({ providerId: "openai" })).rejects.toThrow("invalid-ai-auth-status")
    const secret = createTauriAiAuthStatusRunner({ invoke: async () => ({ status: "configured", apiKey: "private" }) })
    await expect(secret({ providerId: "openai" })).rejects.toThrow("invalid-ai-auth-status")
  })
})
