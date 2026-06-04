import { describe, expect, test } from "vitest"

import {
  AI_KEYCHAIN_DELETE_CREDENTIAL_COMMAND,
  AI_KEYCHAIN_GET_CREDENTIAL_COMMAND,
  AI_KEYCHAIN_SET_CREDENTIAL_COMMAND,
  AI_LOCAL_CREDENTIALS_READ_COMMAND,
  AI_LOCAL_CREDENTIALS_WRITE_COMMAND,
  createTauriKeychainAiCredentialPersistence,
  createTauriLocalFileAiCredentialPersistence,
} from "./ai-tauri-credential-persistence"

describe("Tauri AI credential persistence", () => {
  test("loads provider credentials from OS keychain commands", async () => {
    const calls: unknown[] = []
    const persistence = createTauriKeychainAiCredentialPersistence({
      async invoke(command, args) {
        calls.push([command, args])

        if (args?.providerId === "openai") {
          return "stored-openai-key"
        }

        return null
      },
    })

    await expect(persistence.load()).resolves.toEqual({ openai: "stored-openai-key" })
    expect(calls).toContainEqual([AI_KEYCHAIN_GET_CREDENTIAL_COMMAND, { providerId: "openai" }])
    expect(calls).toContainEqual([AI_KEYCHAIN_GET_CREDENTIAL_COMMAND, { providerId: "anthropic" }])
  })

  test("ignores malformed keychain credential values", async () => {
    const persistence = createTauriKeychainAiCredentialPersistence({
      async invoke(_command, args) {
        return args?.providerId === "openai" ? "   " : 42
      },
    })

    await expect(persistence.load()).resolves.toEqual({})
  })

  test("saves provider credentials through keychain set/delete commands", async () => {
    const calls: unknown[] = []
    const persistence = createTauriKeychainAiCredentialPersistence({
      async invoke(command, args) {
        calls.push([command, args])
      },
    })

    await persistence.save({ anthropic: "stored-anthropic-key" })

    expect(calls).toContainEqual([
      AI_KEYCHAIN_SET_CREDENTIAL_COMMAND,
      { providerId: "anthropic", credential: "stored-anthropic-key" },
    ])
    expect(calls).toContainEqual([
      AI_KEYCHAIN_DELETE_CREDENTIAL_COMMAND,
      { providerId: "openai" },
    ])
    expect(calls).toContainEqual([
      AI_KEYCHAIN_DELETE_CREDENTIAL_COMMAND,
      { providerId: "openai-compatible" },
    ])
  })

  test("loads provider credentials from the local z-pet credentials file command", async () => {
    const calls: unknown[] = []
    const persistence = createTauriLocalFileAiCredentialPersistence({
      async invoke(command, args) {
        calls.push([command, args])

        return {
          openai: " stored-openai-key ",
          "ai-connection:icu": " stored-icu-key ",
          "hatch-provider:email": " account@example.test ",
          "hatch-provider:password": " super-secret-password ",
          anthropic: "   ",
          "unknown-provider": "ignored-key",
        }
      },
    })

    await expect(persistence.load()).resolves.toEqual({
      openai: "stored-openai-key",
      "ai-connection:icu": "stored-icu-key",
      "hatch-provider:email": "account@example.test",
      "hatch-provider:password": "super-secret-password",
    })
    expect(calls).toEqual([[AI_LOCAL_CREDENTIALS_READ_COMMAND, undefined]])
  })

  test("saves normalized provider credentials to the local z-pet credentials file command", async () => {
    const calls: unknown[] = []
    const persistence = createTauriLocalFileAiCredentialPersistence({
      async invoke(command, args) {
        calls.push([command, args])
      },
    })

    await persistence.save({
      openai: " stored-openai-key ",
      "ai-connection:icu": " stored-icu-key ",
      "hatch-provider:email": " account@example.test ",
      "hatch-provider:password": " super-secret-password ",
      anthropic: "   ",
    })

    expect(calls).toEqual([
      [
        AI_LOCAL_CREDENTIALS_WRITE_COMMAND,
        {
          credentials: {
            openai: "stored-openai-key",
            "ai-connection:icu": "stored-icu-key",
            "hatch-provider:email": "account@example.test",
            "hatch-provider:password": "super-secret-password",
          },
        },
      ],
    ])
  })
})
