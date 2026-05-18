import { describe, expect, test } from "vitest"

import { createMemoryAiCredentialStore, createPersistentAiCredentialStore } from "./ai-credential-store"

describe("AI credential store", () => {
  test("stores normalized provider credentials without exposing them in status", () => {
    const store = createMemoryAiCredentialStore()

    store.setCredential("openai", "  stored-openai-key  ")

    expect(store.getCredential("openai")).toBe("stored-openai-key")
    expect(store.getCredentialStatus("openai")).toEqual({
      providerId: "openai",
      status: "configured",
    })
    expect(JSON.stringify(store.getCredentialStatus("openai"))).not.toContain("stored-openai-key")
  })

  test("deletes provider credentials independently", () => {
    const store = createMemoryAiCredentialStore({
      openai: "stored-openai-key",
      anthropic: "stored-anthropic-key",
    })

    store.deleteCredential("openai")

    expect(store.getCredential("openai")).toBeUndefined()
    expect(store.getCredential("anthropic")).toBe("stored-anthropic-key")
    expect(store.getCredentialStatus("openai")).toEqual({
      providerId: "openai",
      status: "missing",
    })
  })

  test("ignores blank credentials", () => {
    const store = createMemoryAiCredentialStore({ openrouter: "stored-openrouter-key" })

    store.setCredential("openrouter", "  ")

    expect(store.getCredential("openrouter")).toBeUndefined()
    expect(store.getCredentialStatus("openrouter")).toEqual({
      providerId: "openrouter",
      status: "missing",
    })
  })

  test("loads persisted credentials and writes normalized snapshots", async () => {
    const savedSnapshots: unknown[] = []
    const store = await createPersistentAiCredentialStore({
      async load() {
        return {
          openai: " persisted-openai-key ",
        }
      },
      async save(snapshot) {
        savedSnapshots.push(snapshot)
      },
    })

    expect(store.getCredential("openai")).toBe("persisted-openai-key")
    expect(store.getCredentialStatus("openai")).toEqual({
      providerId: "openai",
      status: "configured",
    })

    await store.setCredential("anthropic", " stored-anthropic-key ")
    await store.deleteCredential("openai")

    expect(savedSnapshots).toEqual([
      {
        openai: "persisted-openai-key",
        anthropic: "stored-anthropic-key",
      },
      {
        anthropic: "stored-anthropic-key",
      },
    ])
    expect(JSON.stringify(savedSnapshots)).not.toContain(" persisted-openai-key ")
  })

  test("stores multiple connection credentials for the same provider independently", () => {
    const store = createMemoryAiCredentialStore({
      "ai-connection:icu": "icu-key",
      "ai-connection:work": "work-key",
      "openai-compatible": "legacy-compatible-key",
    })

    expect(store.getCredential("ai-connection:icu", "openai-compatible")).toBe("icu-key")
    expect(store.getCredential("ai-connection:work", "openai-compatible")).toBe("work-key")
    expect(store.getCredential("ai-connection:missing", "openai-compatible")).toBe("legacy-compatible-key")
    expect(store.getCredentialStatus("ai-connection:icu", "openai-compatible")).toEqual({
      credentialRef: "ai-connection:icu",
      providerId: "openai-compatible",
      status: "configured",
    })
    expect(JSON.stringify(store.getCredentialStatus("ai-connection:icu", "openai-compatible"))).not.toContain("icu-key")
  })

  test("persists connection credentials alongside legacy provider credentials", async () => {
    const savedSnapshots: unknown[] = []
    const store = await createPersistentAiCredentialStore({
      async load() {
        return {
          "ai-connection:icu": " persisted-icu-key ",
          "openai-compatible": " persisted-compatible-key ",
        }
      },
      async save(snapshot) {
        savedSnapshots.push(snapshot)
      },
    })

    expect(store.getCredential("ai-connection:icu", "openai-compatible")).toBe("persisted-icu-key")

    await store.setCredential("ai-connection:work", " work-key ")
    await store.deleteCredential("ai-connection:icu")

    expect(savedSnapshots).toEqual([
      {
        "ai-connection:icu": "persisted-icu-key",
        "openai-compatible": "persisted-compatible-key",
        "ai-connection:work": "work-key",
      },
      {
        "openai-compatible": "persisted-compatible-key",
        "ai-connection:work": "work-key",
      },
    ])
  })
})
