import { describe, expect, test, vi } from "vitest"

import {
	createIntentAiCredentialStore,
	createMemoryAiCredentialStore,
	resolveAiCredentialKey,
	type AiCredentialIntentDriver,
	type AiCredentialResolveQuery,
	type AiCredentialStoreRef,
} from "./ai-credential-store"

function createRecordingDriver(
	refs: readonly AiCredentialStoreRef[] = [],
): AiCredentialIntentDriver & {
	saved: Array<[AiCredentialStoreRef, string]>
	deleted: Array<[AiCredentialStoreRef, string | undefined]>
	resolved: AiCredentialResolveQuery[]
	refs: AiCredentialStoreRef[]
} {
	const recorder = {
		saved: [] as Array<[AiCredentialStoreRef, string]>,
		deleted: [] as Array<[AiCredentialStoreRef, string | undefined]>,
		resolved: [] as AiCredentialResolveQuery[],
		refs: [...refs] as AiCredentialStoreRef[],
	}

	return {
		refs: recorder.refs,
		saved: recorder.saved,
		deleted: recorder.deleted,
		resolved: recorder.resolved,
		async listRefs() {
			return [...recorder.refs]
		},
		async resolveCredential(query) {
			recorder.resolved.push(query)
			return query.credentialRef === "ai-connection:icu" ? "icu-key" : undefined
		},
		async saveCredential(credentialRef, key) {
			recorder.saved.push([credentialRef, key])
			if (!recorder.refs.includes(credentialRef)) recorder.refs.push(credentialRef)
		},
		async deleteCredential(credentialRef, legacyProviderId) {
			recorder.deleted.push([credentialRef, legacyProviderId])
			recorder.refs = recorder.refs.filter((ref) => ref !== credentialRef && ref !== legacyProviderId)
		},
	}
}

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

  test("memory store deletes the legacy provider key alongside the connection ref", () => {
    const store = createMemoryAiCredentialStore({
      "ai-connection:icu": "icu-key",
      "openai-compatible": "legacy-key",
      openai: "unrelated-key",
    })

    store.deleteCredential("ai-connection:icu", "openai-compatible")

    expect(store.getCredential("ai-connection:icu")).toBeUndefined()
    expect(store.getCredential("openai-compatible")).toBeUndefined()
    expect(store.getCredential("openai")).toBe("unrelated-key")
  })

  test("intent store reports configured refs from listRefs without plaintext", async () => {
    const driver = createRecordingDriver(["openai", "ai-connection:work"])
    const store = await createIntentAiCredentialStore(driver)

    expect(store.getCredentialStatus("openai").status).toBe("configured")
    expect(store.getCredentialStatus("anthropic").status).toBe("missing")
    expect(store.getCredentialStatus("ai-connection:work", "openai-compatible")).toEqual({
      credentialRef: "ai-connection:work",
      providerId: "openai-compatible",
      status: "configured",
    })
    // intent store 不持有明文：同步读取与快照都不暴露值
    expect(store.getCredential("openai")).toBeUndefined()
    expect(store.getSnapshot()).toEqual({ "ai-connection:work": undefined, openai: undefined })
    expect(JSON.stringify(store.getSnapshot())).not.toContain("key")
  })

  test("intent store saves and deletes single refs through the driver", async () => {
    const driver = createRecordingDriver(["openai"])
    const store = await createIntentAiCredentialStore(driver)

    await store.setCredential("ai-connection:icu", " icu-key ")
    expect(driver.saved).toEqual([["ai-connection:icu", "icu-key"]])
    expect(store.getCredentialStatus("ai-connection:icu").status).toBe("configured")

    await store.deleteCredential("ai-connection:icu", "openai-compatible")
    expect(driver.deleted).toEqual([["ai-connection:icu", "openai-compatible"]])
    expect(store.getCredentialStatus("ai-connection:icu").status).toBe("missing")
    expect(store.getCredentialStatus("openai-compatible").status).toBe("missing")
  })

  test("intent store treats blank saves as deletion", async () => {
    const driver = createRecordingDriver(["ai-connection:icu"])
    const store = await createIntentAiCredentialStore(driver)

    await store.setCredential("ai-connection:icu", "   ")

    expect(driver.saved).toEqual([])
    expect(driver.deleted).toEqual([["ai-connection:icu", undefined]])
    expect(store.getCredentialStatus("ai-connection:icu").status).toBe("missing")
  })

  test("intent store keeps failed saves unconfigured and recovers", async () => {
    const driver = createRecordingDriver(["openai"])
    const saveCredential = vi.fn(driver.saveCredential.bind(driver))
      .mockRejectedValueOnce(new Error("disk full"))
    const store = await createIntentAiCredentialStore({ ...driver, saveCredential })

    await expect(store.setCredential("ai-connection:failed", "unsaved-key")).rejects.toThrow("disk full")

    expect(store.getCredentialStatus("ai-connection:failed").status).toBe("missing")
    await store.setCredential("ai-connection:successful", "saved-key")
    expect(store.getCredentialStatus("ai-connection:successful").status).toBe("configured")
  })

  test("intent store refreshes configured refs from the driver", async () => {
    const driver = createRecordingDriver(["ai-connection:existing"])
    const store = await createIntentAiCredentialStore(driver)
    driver.refs.push("ai-connection:backup-restored")

    expect(store.getCredentialStatus("ai-connection:backup-restored").status).toBe("missing")
    await store.refresh!()

    expect(store.getCredentialStatus("ai-connection:backup-restored").status).toBe("configured")
    expect(store.getCredentialStatus("ai-connection:existing").status).toBe("configured")
  })

  test("intent store resolves a single plaintext credential on demand", async () => {
    const driver = createRecordingDriver(["ai-connection:icu"])
    const store = await createIntentAiCredentialStore(driver)

    await expect(store.resolveCredential!({ providerId: "openai-compatible", credentialRef: "ai-connection:icu" })).resolves.toBe("icu-key")
    await expect(store.resolveCredential!({ providerId: "openai-compatible", credentialRef: "ai-connection:missing" })).resolves.toBeUndefined()
    expect(driver.resolved).toEqual([
      { providerId: "openai-compatible", credentialRef: "ai-connection:icu" },
      { providerId: "openai-compatible", credentialRef: "ai-connection:missing" },
    ])
  })

  test("resolveAiCredentialKey prefers intent resolution and falls back to memory reads", async () => {
    const intentStore = await createIntentAiCredentialStore(createRecordingDriver(["ai-connection:icu"]))
    await expect(resolveAiCredentialKey(intentStore, { providerId: "openai-compatible", credentialRef: "ai-connection:icu" })).resolves.toBe("icu-key")

    const memoryStore = createMemoryAiCredentialStore({ openai: "stored-openai-key" })
    await expect(resolveAiCredentialKey(memoryStore, { providerId: "openai" })).resolves.toBe("stored-openai-key")
  })

  // ZP-2026-0093：非设置窗口（pet-chat / pet-quick-input / pet-story）按
  // ZP-2026-0085 边界拿不到 refs 枚举；窗口边界拒绝不得让持久化 bootstrap
  // 降级，其他失败（如凭据文件不可读）仍必须抛出。
  test("intent store tolerates window-boundary rejection when enumerating refs", async () => {
    const driver = {
      ...createRecordingDriver([]),
      async listRefs() {
        throw "ai-credential-window-not-allowed"
      },
    }

    const store = await createIntentAiCredentialStore(driver)
    expect(store.getCredentialStatus("ai-connection:any").status).toBe("missing")
    await expect(store.refresh!()).resolves.toBeUndefined()
  })

  test("intent store still fails when refs enumeration fails for other reasons", async () => {
    const driver = {
      ...createRecordingDriver([]),
      async listRefs() {
        throw "credential-file-unavailable"
      },
    }

    await expect(createIntentAiCredentialStore(driver)).rejects.toBe("credential-file-unavailable")
  })
})
