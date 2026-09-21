import { describe, expect, test } from "vitest"

import { resolveAiCredential } from "./ai-credential-boundary"

describe("AI credential boundary", () => {
  test("imported connections cannot borrow environment credentials", () => {
    const input = { providerId: "openai", credentialRef: "ai-connection:backup-fixture-0",
      env: { OPENAI_API_KEY: "env-fixture" }, envVarNames: ["OPENAI_API_KEY"] }
    expect(resolveAiCredential(input).status).toBe("missing")
    expect(resolveAiCredential({ ...input, storedKey: "explicit-fixture" })).toMatchObject({ status: "available", key: "explicit-fixture" })
  })
  test("uses app-saved credentials before environment credentials", () => {
    expect(
      resolveAiCredential({
        providerId: "openai",
        storedKey: "stored-openai-key",
        env: { OPENAI_API_KEY: "env-openai-key" },
        envVarNames: ["OPENAI_API_KEY"],
      }),
    ).toEqual({
      status: "available",
      source: "stored",
      key: "stored-openai-key",
    })
  })

  test("falls back to the first populated environment credential", () => {
    expect(
      resolveAiCredential({
        providerId: "gemini",
        env: {
          GOOGLE_GENERATIVE_AI_API_KEY: "",
          GEMINI_API_KEY: "gemini-key",
        },
        envVarNames: ["GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"],
      }),
    ).toEqual({
      status: "available",
      source: "env",
      envVarName: "GEMINI_API_KEY",
      key: "gemini-key",
    })
  })

  test("falls back to OPENAI_COMPATIBLE_API_KEY for openai-compatible", () => {
    expect(
      resolveAiCredential({
        providerId: "openai-compatible",
        env: {
          OPENAI_COMPATIBLE_API_KEY: "compatible-key",
        },
        envVarNames: ["OPENAI_COMPATIBLE_API_KEY"],
      }),
    ).toEqual({
      status: "available",
      source: "env",
      envVarName: "OPENAI_COMPATIBLE_API_KEY",
      key: "compatible-key",
    })
  })

  test("returns missing credential without leaking provider-private fields", () => {
    expect(
      resolveAiCredential({
        providerId: "anthropic",
        env: {},
        envVarNames: ["ANTHROPIC_API_KEY"],
      }),
    ).toEqual({
      status: "missing",
      providerId: "anthropic",
      error: "missing-credential",
    })
  })
})
