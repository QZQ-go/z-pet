import { describe, expect, test, vi } from "vitest"

import { createMemoryAiCredentialStore, createPersistentAiCredentialStore, type AiMemoryCredentialStoreSeed } from "./ai-credential-store"

describe("AI credential store", () => {
  test("imported connections only use explicitly assigned credentials", () => {
    const store = createMemoryAiCredentialStore({ "openai-compatible": "legacy-fixture" })
    const reference = "ai-connection:backup-fixture-0"
    expect(store.getCredential(reference, "openai-compatible")).toBeUndefined()
    expect(store.getCredentialStatus(reference, "openai-compatible").status).toBe("missing")
    store.setCredential(reference, "imported-fixture")
    expect(store.getCredential(reference, "openai-compatible")).toBe("imported-fixture")
  })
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
    const savedSnapshots: AiMemoryCredentialStoreSeed[] = []
    const store = await createPersistentAiCredentialStore({
      async load() {
        return savedSnapshots[savedSnapshots.length - 1] ?? {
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
    const savedSnapshots: AiMemoryCredentialStoreSeed[] = []
    const store = await createPersistentAiCredentialStore({
      async load() {
        return savedSnapshots[savedSnapshots.length - 1] ?? {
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

  test("refreshes credentials imported natively without exposing secret values in status", async () => {
    let persisted: AiMemoryCredentialStoreSeed = { "ai-connection:existing": "existing-key" }
    const save = vi.fn(async (snapshot: AiMemoryCredentialStoreSeed) => { persisted = { ...snapshot } })
    const store = await createPersistentAiCredentialStore({ load: async () => ({ ...persisted }), save })
    persisted["ai-connection:backup-restored"] = " restored-key "

    expect(store.getCredentialStatus("ai-connection:backup-restored").status).toBe("missing")
    await store.refresh!()

    expect(store.getCredential("ai-connection:backup-restored")).toBe("restored-key")
    expect(store.getCredential("ai-connection:existing")).toBe("existing-key")
    const status = store.getCredentialStatus("ai-connection:backup-restored")
    expect(status.status).toBe("configured")
    expect(JSON.stringify(status)).not.toContain("restored-key")
    expect(save).not.toHaveBeenCalled()
  })

  test("preserves native backup credentials during subsequent writes even before refresh", async () => {
    let persisted: AiMemoryCredentialStoreSeed = { "ai-connection:existing": "existing-key" }
    const store = await createPersistentAiCredentialStore({
      load: async () => ({ ...persisted }),
      save: async (snapshot) => { persisted = { ...snapshot } },
    })
    persisted["ai-connection:backup-restored"] = "restored-key"

    await store.setCredential("ai-connection:new", "new-key")
    await store.deleteCredential("ai-connection:existing")

    expect(persisted).toEqual({ "ai-connection:backup-restored": "restored-key", "ai-connection:new": "new-key" })
    expect(store.getSnapshot()).toEqual(persisted)
  })

  test("serializes concurrent saves so each one retains the preceding credential", async () => {
    let persisted: AiMemoryCredentialStoreSeed = { openai: "existing-key" }
    let releaseFirstSave: () => void = () => {}
    const firstSaveGate = new Promise<void>((resolve) => { releaseFirstSave = resolve })
    const snapshots: AiMemoryCredentialStoreSeed[] = []
    const save = vi.fn(async (snapshot: AiMemoryCredentialStoreSeed) => {
      snapshots.push({ ...snapshot })
      if (snapshots.length === 1) await firstSaveGate
      persisted = { ...snapshot }
    })
    const store = await createPersistentAiCredentialStore({ load: async () => ({ ...persisted }), save })

    const first = store.setCredential("ai-connection:first", "first-key")
    const second = store.setCredential("ai-connection:second", "second-key")
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    expect(store.getCredentialStatus("ai-connection:first").status).toBe("missing")
    releaseFirstSave()
    await Promise.all([first, second])

    expect(snapshots).toEqual([
      { openai: "existing-key", "ai-connection:first": "first-key" },
      { openai: "existing-key", "ai-connection:first": "first-key", "ai-connection:second": "second-key" },
    ])
    expect(store.getSnapshot()).toEqual(persisted)
    expect(store.getCredentialStatus("ai-connection:first").status).toBe("configured")
    expect(store.getCredentialStatus("ai-connection:second").status).toBe("configured")
  })

  test("keeps failed saves unconfigured and recovers the write queue after failure", async () => {
    let persisted: AiMemoryCredentialStoreSeed = { openai: "existing-key" }
    const save = vi.fn()
      .mockRejectedValueOnce(new Error("disk full"))
      .mockImplementation(async (snapshot: AiMemoryCredentialStoreSeed) => { persisted = { ...snapshot } })
    const store = await createPersistentAiCredentialStore({ load: async () => ({ ...persisted }), save })

    await expect(store.setCredential("ai-connection:failed", "unsaved-key")).rejects.toThrow("disk full")

    expect(store.getCredentialStatus("ai-connection:failed").status).toBe("missing")
    expect(store.getCredential("ai-connection:failed")).toBeUndefined()
    expect(store.getSnapshot()).toEqual({ openai: "existing-key" })
    expect(persisted).toEqual({ openai: "existing-key" })
    await store.setCredential("ai-connection:successful", "saved-key")
    expect(persisted).toEqual({ openai: "existing-key", "ai-connection:successful": "saved-key" })
    expect(store.getSnapshot()).toEqual(persisted)
  })
})
