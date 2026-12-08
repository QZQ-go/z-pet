import { describe, expect, it } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore, type AiSettingsConfiguration } from "../ai/ai-settings-store";
import {
	createAiModelOverviewRows,
	createAiServiceSummaries,
	filterAiModelOverviewRows,
	getAiModelOverviewService,
	getAddedAiConfigurationModels,
	getEnabledAiConfigurationModels,
	normalizeAiModelOverviewFilters,
	renderAiModelOverview,
} from "./ai-settings-model-overview";

function configuration(id: string, overrides: Partial<AiSettingsConfiguration> = {}): AiSettingsConfiguration {
	return {
		id,
		credentialRef: `ai-connection:${id}`,
		providerId: "openai-compatible",
		servicePresetId: "custom-openai-compatible",
		serviceName: id,
		modelId: "shared",
		modelIds: ["shared"],
		models: [{ id: "shared", enabled: true, source: "manual" }],
		testRevision: 0,
		...overrides,
	};
}

describe("AI model overview rows", () => {
	it("preserves deterministic connection/model identity for the same model in two accounts", () => {
		const credentials = createMemoryAiCredentialStore();
		const configurations = [
			configuration("personal", {
				models: [
					{ id: "shared", displayName: " Shared Model ", enabled: true, source: "manual" },
					{ id: "other", enabled: true, source: "remote" },
				],
			}),
			configuration("work"),
		];
		const rows = createAiModelOverviewRows(configurations, credentials);
		expect(rows.map((row) => [row.configurationId, row.modelId])).toEqual([
			["personal", "shared"], ["personal", "other"], ["work", "shared"],
		]);
		expect(new Set(rows.map((row) => row.key)).size).toBe(3);
		expect(rows.map((row) => JSON.parse(row.key))).toEqual(rows.map((row) => [row.configurationId, row.modelId]));
		expect(rows[0].label).toBe("Shared Model");
		expect(rows.map((row) => row.canRemove)).toEqual([true, true, true]);
		expect(createAiModelOverviewRows(configurations, credentials)).toEqual(rows);
	});

	it("includes disabled members while excluding recommended and remote candidates", () => {
		const saved = configuration("saved", {
			models: [
				{ id: "shared", enabled: true, source: "manual" },
				{ id: "paused", added: true, enabled: false, source: "manual" },
				{ id: "recommended-only", enabled: false, source: "recommended" },
				{ id: "remote-only", enabled: false, source: "remote" },
			],
		});
		expect(getEnabledAiConfigurationModels(saved).map((model) => model.id)).toEqual(["shared"]);
		expect(getAddedAiConfigurationModels(saved).map((model) => model.id)).toEqual(["shared", "paused"]);
		const rows = createAiModelOverviewRows([saved], createMemoryAiCredentialStore());
		expect(rows.map((row) => row.modelId)).toEqual(["shared", "paused"]);
		expect(rows[1]).toMatchObject({ enabled: false, statusLabel: "已停用", canRemove: true });
	});

	it("does not revive an all-disabled connection from its legacy test-model IDs", () => {
		const settings = createMemoryAiSettingsStore();
		const saved = settings.saveConfiguration(configuration("disabled", {
			models: [{ id: "shared", enabled: false, source: "remote" }],
			modelIds: ["shared"],
		}));
		expect(saved.modelIds).toEqual([]);
		expect(getEnabledAiConfigurationModels(saved)).toEqual([]);
		expect(createAiModelOverviewRows([saved], createMemoryAiCredentialStore())).toEqual([]);
	});

	it("groups compatible accounts by their explicit service preset rather than transport", () => {
		const deepseek = configuration("deepseek-personal", { servicePresetId: "deepseek", serviceName: "Personal account" });
		const secondDeepseek = configuration("deepseek-work", { servicePresetId: "deepseek", serviceName: "Work account" });
		const kimi = configuration("kimi", { servicePresetId: "moonshot-kimi" });
		expect(getAiModelOverviewService(deepseek)).toEqual({ key: "deepseek", name: "DeepSeek" });
		expect(getAiModelOverviewService(secondDeepseek)).toEqual(getAiModelOverviewService(deepseek));
		expect(getAiModelOverviewService(kimi)).toEqual({ key: "moonshot-kimi", name: "Moonshot / Kimi" });
		const rows = createAiModelOverviewRows([deepseek, secondDeepseek, kimi], createMemoryAiCredentialStore());
		expect(filterAiModelOverviewRows(rows, { query: "", service: "deepseek", configurationId: null }).map((row) => row.configurationId)).toEqual(["deepseek-personal", "deepseek-work"]);
	});

	it("shows explicit catalog levels on the matching DeepSeek route", () => {
		const deepseek = configuration("deepseek", {
			servicePresetId: "deepseek",
			apiFormat: "openai-chat-completions",
			modelId: "deepseek-flash",
			models: [{ id: "deepseek-flash", enabled: true, source: "recommended", thinkingIntensity: "high",
				reasoningProfile: {
					source: "catalog", modelId: "deepseek-flash", capability: "supported", control: "effort",
					apiFormat: "openai-chat-completions", servicePresetId: "deepseek", endpointProfile: "deepseek-api",
					baseURL: "https://api.deepseek.com", thinkingLevelMap: { off: "disabled", low: "low", high: "high", max: "max" },
				},
			}],
		});
		const responseOverride = configuration("deepseek-responses", {
			servicePresetId: "deepseek",
			apiFormat: "openai-responses",
			modelId: "deepseek-flash",
			models: [{ id: "deepseek-flash", enabled: true, source: "manual" }],
		});
		const custom = configuration("custom", {
			serviceName: "DeepSeek",
			baseURL: "https://api.deepseek.com",
			apiFormat: "openai-chat-completions",
		});
		const rows = createAiModelOverviewRows([deepseek, responseOverride, custom], createMemoryAiCredentialStore());
		expect(rows.map((row) => row.canAdjustThinkingIntensity)).toEqual([true, false, false]);
		expect(rows[0].thinkingIntensity).toBe("high");
		const markup = renderAiModelOverview({
			configurations: [deepseek], credentialStore: createMemoryAiCredentialStore(),
			filters: { query: "", service: null, configurationId: null }, pending: null, testing: false,
		});
		expect(markup).toContain("思考强度");
		expect(markup).toContain('option value="auto"');
		expect(markup).toContain('option value="off"');
		expect(markup).toContain('option value="light"');
		expect(markup).toContain('option value="max"');
	});

	it("shows a numeric budget control only for a route-bound token budget profile", () => {
		const budget = configuration("budget", {
			apiFormat: "openai-chat-completions",
			baseURL: "http://localhost:11434/v1",
			models: [{
				id: "shared",
				enabled: true,
				source: "manual",
				thinkingBudgetTokens: 4096,
				reasoningProfile: {
					source: "manual",
					modelId: "shared",
					capability: "supported",
					control: "token-budget",
					apiFormat: "openai-chat-completions",
					servicePresetId: "custom-openai-compatible",
					endpointProfile: "custom-compatible",
					baseURL: "http://localhost:11434/v1",
					tokenBudget: { min: 1024, max: 8192, step: 1024 },
					requestMapping: { budget: { path: "reasoning.budget_tokens" } },
				},
			}],
		});
		const markup = renderAiModelOverview({
			configurations: [budget], credentialStore: createMemoryAiCredentialStore(),
			filters: { query: "", service: null, configurationId: null }, pending: null, testing: false,
		});
		expect(markup).toContain('data-ai-model-budget');
		expect(markup).toContain('min="1024" max="8192" step="1024" value="4096"');
	});

	it("keeps custom sources distinct and does not infer branding from endpoint or name", () => {
		const named = configuration("custom-a", { serviceName: "DeepSeek", baseURL: "https://api.deepseek.com" });
		const unnamed = configuration("custom-b", { servicePresetId: undefined, serviceName: " ", baseURL: "https://api.deepseek.com" });
		expect(getAiModelOverviewService(named)).toEqual({ key: "custom:custom-a", name: "DeepSeek" });
		const source = getAiModelOverviewService(unnamed);
		expect(source.key).toBe("custom:custom-b");
		expect(source.name).not.toBe("DeepSeek");
		expect(source.name.trim()).not.toBe("");
	});

	it("searches model labels, IDs, account names and user-facing services without changing configuration", () => {
		const configurations = [
			configuration("account-a", { servicePresetId: "deepseek", serviceName: "Research account", models: [{ id: "shared-id", displayName: "Analysis Model", enabled: true, source: "manual" }] }),
			configuration("account-b", { servicePresetId: "moonshot-kimi", serviceName: "Work account" }),
		];
		const before = structuredClone(configurations);
		const rows = createAiModelOverviewRows(configurations, createMemoryAiCredentialStore());
		for (const query of [" analysis model ", "SHARED-ID", "Research", "deepseek"]) {
			expect(filterAiModelOverviewRows(rows, { query, service: null, configurationId: null }).map((row) => row.configurationId)).toEqual(["account-a"]);
		}
		expect(filterAiModelOverviewRows(rows, { query: "shared", service: null, configurationId: "account-b" }).map((row) => row.configurationId)).toEqual(["account-b"]);
		expect(filterAiModelOverviewRows(rows, { query: "unmatched", service: null, configurationId: null })).toEqual([]);
		expect(configurations).toEqual(before);
	});

	it("resets deleted connection/service filters and preserves the current search and surviving scope", () => {
		const configurations = [configuration("survivor", { servicePresetId: "deepseek" })];
		expect(normalizeAiModelOverviewFilters(configurations, { query: "Current query", service: "moonshot-kimi", configurationId: "deleted" })).toEqual({ query: "Current query", service: null, configurationId: null });
		expect(normalizeAiModelOverviewFilters(configurations, { query: "Current query", service: "deepseek", configurationId: "deleted" })).toEqual({ query: "Current query", service: "deepseek", configurationId: null });
		const valid = { query: "", service: "deepseek", configurationId: "survivor" };
		expect(normalizeAiModelOverviewFilters(configurations, valid)).toEqual(valid);
	});

	it("keeps credential state at connection scope and does not report missing keys for local services", () => {
		const credentials = createMemoryAiCredentialStore({ "ai-connection:with-key": "synthetic-key" });
		const rows = createAiModelOverviewRows([
			configuration("with-key"), configuration("missing-key"),
			configuration("local", { providerId: "openai-compatible", servicePresetId: "ollama" }),
			configuration("optional", { authPolicy: "optional" }),
		], credentials);
		expect(rows.map((row) => row.missingCredential)).toEqual([false, true, false, false]);
		expect(rows[0].credentialLabel).not.toBe(rows[1].credentialLabel);
		expect(rows[2].credentialLabel).toBe(rows[3].credentialLabel);
		expect(rows.every((row) => row.status === "untested")).toBe(true);
	});

	it("assigns test results and pending status only to the exact connection/model pair", () => {
		const tested = configuration("tested", {
			models: [{ id: "shared", enabled: true, source: "manual" }, { id: "other", enabled: true, source: "manual" }],
			connectionTest: { modelId: "shared", testedAt: "2026-10-10T12:00:00Z", ok: true },
		});
		const configurations = [tested, configuration("another-account")];
		const credentials = createMemoryAiCredentialStore();
		expect(createAiModelOverviewRows(configurations, credentials).map((row) => row.status)).toEqual(["success", "untested", "untested"]);
		expect(createAiModelOverviewRows(configurations, credentials, { configurationId: "tested", modelId: "other" }).map((row) => row.status)).toEqual(["success", "pending", "untested"]);
		expect(createAiModelOverviewRows(configurations, credentials, { configurationId: "another-account", modelId: "shared" }).map((row) => row.status)).toEqual(["success", "untested", "pending"]);
		const failure = { ...tested, connectionTest: { modelId: "other", testedAt: "2026-10-10T12:01:00Z", ok: false } };
		expect(createAiModelOverviewRows([failure], credentials).map((row) => row.status)).toEqual(["untested", "failure"]);
	});

	it("renders model-pool order, the externally resolved default, and disables sorting under filters", () => {
		const configurations = [
			configuration("first", { models: [
				{ id: "one", enabled: true, source: "manual" },
				{ id: "paused", added: true, enabled: false, source: "manual" },
			] }),
			configuration("second", { models: [{ id: "two", enabled: true, source: "manual" }] }),
		];
		const poolOrder = [
			{ configurationId: "second", modelId: "two" },
			{ configurationId: "first", modelId: "paused" },
			{ configurationId: "first", modelId: "one" },
		];
		const markup = renderAiModelOverview({
			configurations, credentialStore: createMemoryAiCredentialStore(),
			filters: { query: "", service: null, configurationId: null }, pending: null, testing: false,
			modelPoolOrder: poolOrder, defaultModel: poolOrder[0],
		});
		expect(markup).toContain('data-sorting-enabled="true"');
		expect(Array.from(markup.matchAll(/data-pool-position="\d+" data-configuration-id="[^"]+" data-model-id="([^"]+)"/g), (match) => match[1])).toEqual(["two", "paused", "one"]);
		expect(markup).toContain("新对话默认");
		expect(markup).toContain("新对话使用排在最前的可用模型");
		expect(markup).toContain('data-model-id="paused" data-position="2"');

		const filtered = renderAiModelOverview({
			configurations, credentialStore: createMemoryAiCredentialStore(),
			filters: { query: "one", service: null, configurationId: null }, pending: null, testing: false,
			modelPoolOrder: poolOrder,
		});
		expect(filtered).toContain('data-sorting-enabled="false"');
		expect(filtered).toContain('data-ai-model-reorder-handle');
		expect(filtered).toContain('disabled tabindex="-1"');
	});

	it("keeps historical results for label edits, invalidates request changes and rejects late completion", () => {
		const settings = createMemoryAiSettingsStore();
		const saved = settings.saveConfiguration(configuration("tested"));
		const result = { modelId: "shared", testedAt: "2026-10-10T12:00:00Z", ok: true };
		expect(settings.recordConnectionTest(saved.id, result, saved.testRevision)).toBe(true);
		const credentials = createMemoryAiCredentialStore();
		expect(createAiModelOverviewRows(settings.getConfigurations(), credentials)[0].status).toBe("success");
		const renamed = settings.saveConfiguration({ ...saved, serviceName: "Renamed connection" });
		expect(settings.recordConnectionTest(saved.id, result, saved.testRevision)).toBe(false);
		expect(createAiModelOverviewRows(settings.getConfigurations(), credentials)[0].status).toBe("success");
		settings.saveConfiguration({ ...renamed, baseURL: "https://changed.example.test/v1" });
		expect(createAiModelOverviewRows(settings.getConfigurations(), credentials)[0].status).toBe("untested");
		settings.deleteConfiguration(saved.id);
		expect(settings.recordConnectionTest(saved.id, result, saved.testRevision)).toBe(false);
		expect(createAiModelOverviewRows(settings.getConfigurations(), credentials, { configurationId: saved.id, modelId: "shared" })).toEqual([]);
	});
});

describe("AI service summaries (ZP-2026-0131)", () => {
	it("keeps zero-model services, counts added members and flags missing keys", () => {
		const credentials = createMemoryAiCredentialStore({ "ai-connection:with-key": "synthetic-key" });
		const summaries = createAiServiceSummaries([
			configuration("with-key", { models: [
				{ id: "shared", enabled: true, source: "manual" },
				{ id: "paused", added: true, enabled: false, source: "manual" },
				{ id: "recommended-only", enabled: false, source: "recommended" },
			] }),
			configuration("emptied", { models: [], modelIds: [] }),
			configuration("local", { servicePresetId: "ollama", models: [] }),
		], credentials);
		expect(summaries.map((summary) => summary.configurationId)).toEqual(["with-key", "emptied", "local"]);
		expect(summaries.map((summary) => summary.modelCount)).toEqual([2, 0, 0]);
		expect(summaries.map((summary) => summary.missingCredential)).toEqual([false, true, false]);
		expect(summaries[0].name).toBe("with-key");
	});

	it("disambiguates same-name accounts with the same 账号 N rule as model rows", () => {
		const configurations = [
			configuration("personal", { servicePresetId: "deepseek", serviceName: "DeepSeek" }),
			configuration("work", { servicePresetId: "deepseek", serviceName: "DeepSeek" }),
		];
		const summaries = createAiServiceSummaries(configurations, createMemoryAiCredentialStore());
		const rows = createAiModelOverviewRows(configurations, createMemoryAiCredentialStore());
		expect(summaries.map((summary) => summary.name)).toEqual(["DeepSeek · 账号 1", "DeepSeek · 账号 2"]);
		expect(rows.map((row) => row.connectionName)).toEqual(summaries.map((summary) => summary.name));
	});
});
