import { describe, expect, test } from "vitest"

import {
	AI_DELETE_LOCAL_CREDENTIAL_COMMAND,
	AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND,
	AI_SAVE_LOCAL_CREDENTIAL_COMMAND,
	createTauriLocalFileAiCredentialIntentDriver,
} from "./ai-tauri-credential-persistence"

describe("Tauri AI credential intent driver (ZP-2026-0085)", () => {
	test("lists configured credential refs without secret values", async () => {
		const calls: unknown[] = []
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke(command, args) {
				calls.push([command, args])
				return ["openai", "ai-connection:icu", "hatch-provider:email", { cleared: "ai-connection:removed" }, "unknown-ref"]
			},
		})

		await expect(driver.listRefs()).resolves.toEqual([
			"openai",
			"ai-connection:icu",
			"hatch-provider:email",
			{ cleared: "ai-connection:removed" },
		])
		expect(calls).toEqual([[AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND, { includeCleared: true }]])
	})

	test("rejects malformed credential ref lists", async () => {
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke() {
				return { not: "an array" }
			},
		})

		await expect(driver.listRefs()).rejects.toThrow("credential-refs-unavailable")
	})

	test("translates the chat-window policy rejection for ref enumeration", async () => {
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke() {
				throw {
					code: "caller-window-not-allowed",
					stage: "authorize",
					retryable: false,
					message: `${AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND} is not available to window pet-chat`,
				}
			},
		})

		await expect(driver.listRefs()).rejects.toThrow("ai-credential-window-not-allowed")
	})

	test("does not hide unrelated policy rejections", async () => {
		const error = {
			code: "caller-window-not-allowed",
			stage: "authorize",
			retryable: false,
			message: `${AI_SAVE_LOCAL_CREDENTIAL_COMMAND} is not available to window pet-chat`,
		}
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke() {
				throw error
			},
		})

		await expect(driver.listRefs()).rejects.toMatchObject(error)
	})

	// ZP-2026-0165：单项明文解析命令已退役，driver 不再有读回 secret 的入口。
	test("exposes no plaintext credential resolution entry", () => {
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke() {
				return undefined
			},
		})

		expect("resolveCredential" in driver).toBe(false)
	})

	test("saves a single credential ref", async () => {
		const calls: unknown[] = []
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke(command, args) {
				calls.push([command, args])
			},
		})

		await driver.saveCredential("ai-connection:icu", "icu-key")

		expect(calls).toEqual([
			[AI_SAVE_LOCAL_CREDENTIAL_COMMAND, {
				credentialRef: "ai-connection:icu",
				credential: "icu-key",
			}],
		])
	})

	test("deletes a credential ref and optional legacy provider key", async () => {
		const calls: unknown[] = []
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke(command, args) {
				calls.push([command, args])
			},
		})

		await driver.deleteCredential("ai-connection:icu", "openai-compatible")
		await driver.deleteCredential("openai")
		await driver.deleteCredential("ai-connection:icu", "block-legacy-fallback")

		expect(calls).toEqual([
			[AI_DELETE_LOCAL_CREDENTIAL_COMMAND, {
				credentialRef: "ai-connection:icu",
				legacyProviderId: "openai-compatible",
			}],
			[AI_DELETE_LOCAL_CREDENTIAL_COMMAND, { credentialRef: "openai" }],
			[AI_DELETE_LOCAL_CREDENTIAL_COMMAND, { credentialRef: "ai-connection:icu", blockLegacyFallback: true }],
		])
	})
})
