import { describe, expect, test } from "vitest"

import {
	AI_DELETE_LOCAL_CREDENTIAL_COMMAND,
	AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND,
	AI_RESOLVE_LOCAL_CREDENTIAL_COMMAND,
	AI_SAVE_LOCAL_CREDENTIAL_COMMAND,
	createTauriLocalFileAiCredentialIntentDriver,
} from "./ai-tauri-credential-persistence"

describe("Tauri AI credential intent driver (ZP-2026-0085)", () => {
	test("lists configured credential refs without secret values", async () => {
		const calls: unknown[] = []
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke(command, args) {
				calls.push([command, args])
				return ["openai", "ai-connection:icu", "hatch-provider:email", "unknown-ref"]
			},
		})

		await expect(driver.listRefs()).resolves.toEqual([
			"openai",
			"ai-connection:icu",
			"hatch-provider:email",
		])
		expect(calls).toEqual([[AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND, undefined]])
	})

	test("rejects malformed credential ref lists", async () => {
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke() {
				return { not: "an array" }
			},
		})

		await expect(driver.listRefs()).rejects.toThrow("credential-refs-unavailable")
	})

	test("resolves a single plaintext credential for provider requests", async () => {
		const calls: unknown[] = []
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke(command, args) {
				calls.push([command, args])
				return " stored-icu-key "
			},
		})

		await expect(driver.resolveCredential({
			providerId: "openai-compatible",
			credentialRef: "ai-connection:icu",
		})).resolves.toBe("stored-icu-key")
		expect(calls).toEqual([
			[AI_RESOLVE_LOCAL_CREDENTIAL_COMMAND, {
				providerId: "openai-compatible",
				credentialRef: "ai-connection:icu",
			}],
		])
	})

	test("omits the credential ref argument when it equals the provider id", async () => {
		const calls: unknown[] = []
		const driver = createTauriLocalFileAiCredentialIntentDriver({
			async invoke(command, args) {
				calls.push([command, args])
				return null
			},
		})

		await expect(driver.resolveCredential({ providerId: "openai" })).resolves.toBeUndefined()
		expect(calls).toEqual([
			[AI_RESOLVE_LOCAL_CREDENTIAL_COMMAND, { providerId: "openai" }],
		])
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

		expect(calls).toEqual([
			[AI_DELETE_LOCAL_CREDENTIAL_COMMAND, {
				credentialRef: "ai-connection:icu",
				legacyProviderId: "openai-compatible",
			}],
			[AI_DELETE_LOCAL_CREDENTIAL_COMMAND, { credentialRef: "openai" }],
		])
	})
})
