import { describe, expect, test } from "vitest"

import {
	computeAiModelCatalogVersion,
	createAiConnectionDiscoveryRecordFromResult,
	type AiModelDiscoveryResult,
} from "./ai-model-discovery"

function discoveryResult(overrides: Partial<AiModelDiscoveryResult> = {}): AiModelDiscoveryResult {
	return {
		ok: true,
		providerId: "openai-compatible",
		apiFormat: "openai-responses",
		models: [],
		...overrides,
	}
}

describe("model discovery catalog version (ZP-2026-0088)", () => {
	test("derives a stable version from sorted deduped model ids", () => {
		const a = computeAiModelCatalogVersion([{ id: "b-model" }, { id: "a-model" }, { id: "a-model" }])
		const b = computeAiModelCatalogVersion([{ id: "a-model" }, { id: "b-model" }])

		expect(a).toBe(b)
		expect(a).toMatch(/^catalog:2:[0-9a-f]{8}$/)
		expect(computeAiModelCatalogVersion([{ id: "a-model" }])).not.toBe(a)
		expect(computeAiModelCatalogVersion([{ id: "ab" }])).not.toBe(
			computeAiModelCatalogVersion([{ id: "a" }, { id: "b" }]),
		)
		expect(computeAiModelCatalogVersion([{ id: " " }, { id: "" }])).toMatch(/^catalog:0:/)
	})

	test("records success with count, version, and timestamp", () => {
		const record = createAiConnectionDiscoveryRecordFromResult(discoveryResult({
			models: [{ id: "m1", source: "remote" }, { id: "m2", source: "remote" }, { id: " ", source: "remote" }],
			lastSeenAt: "2026-09-27T08:00:00.000Z",
			statusCode: 200,
		}))

		expect(record).toEqual({
			lastSeenAt: "2026-09-27T08:00:00.000Z",
			lastRefreshAt: "2026-09-27T08:00:00.000Z",
			modelCount: 2,
			catalogVersion: expect.stringMatching(/^catalog:2:/),
			statusCode: 200,
		})
	})

	test("records failures with reason and time without erasing prior facts", () => {
		const record = createAiConnectionDiscoveryRecordFromResult(discoveryResult({
			ok: false,
			models: [],
			errorKind: "invalid-credential",
			statusCode: 401,
			lastSeenAt: undefined,
		}))

		expect(record.lastSeenAt).toBeUndefined()
		expect(record.modelCount).toBeUndefined()
		expect(record.catalogVersion).toBeUndefined()
		expect(record.lastRefreshAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
		expect(record.errorKind).toBe("invalid-credential")
		expect(record.statusCode).toBe(401)
	})
})
