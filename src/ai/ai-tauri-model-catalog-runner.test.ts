import { describe, expect, test } from "vitest"
import { createTauriAiModelCatalogRunner } from "./ai-tauri-model-catalog-runner"

describe("Tauri Pi model catalog runner", () => {
  test("sends only the bounded non-secret query and normalizes the DTO", async () => {
    let received: Record<string, unknown> | undefined
    const run = createTauriAiModelCatalogRunner({
      invoke: async (_command, args) => {
        received = args
        return {
          schemaVersion: 1,
          sdkVersion: "1.5.2",
          catalogRevision: "pi:test",
          profileId: "openai-api",
          upstreamProviderId: "openai",
          models: [{ id: "gpt-test", providerId: "openai", supportsVision: "unknown" }],
        }
      },
    })
    const result = await run({ providerId: "openai", servicePresetId: "openai", cursor: "c1" })
    expect(received).toEqual({ providerId: "openai", servicePresetId: "openai", cursor: "c1" })
    expect(result.models[0]).toMatchObject({ id: "gpt-test", providerId: "openai" })
  })

  test("rejects malformed host data", async () => {
    const run = createTauriAiModelCatalogRunner({ invoke: async () => ({ models: [] }) })
    await expect(run({ providerId: "openai" })).rejects.toThrow("invalid-model-catalog")
  })
})
