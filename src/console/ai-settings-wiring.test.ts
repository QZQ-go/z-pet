import { describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import {
	AI_SETTINGS_KEY,
	createMemoryAiSettingsStore,
} from "../ai/ai-settings-store";
import { createStorageStub } from "./test-helpers";
import {
	getConsoleAiModelOptions,
	resolveConsoleAiSettingsWiring,
} from "./ai-settings-wiring";

describe("ai-settings-wiring", () => {
	it("returns provider model recommendations for console AI rendering", () => {
		expect(getConsoleAiModelOptions("opencode-go")).toEqual([
			"kimi-k2.6",
			"deepseek-v4-pro",
			"deepseek-v4-flash",
			"qwen3.6-plus",
			"minimax-m2.7",
			"glm-5.1",
		]);
	});

	it("keeps injected AI settings store and connection tester unchanged", () => {
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
		});
		const aiConnectionTester = vi.fn();

		const wiring = resolveConsoleAiSettingsWiring({
			preferencesStorage: createStorageStub(),
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
			aiConnectionTester,
		});

		expect(wiring.aiSettingsStore).toBe(aiSettingsStore);
		expect(wiring.aiConnectionTester).toBe(aiConnectionTester);
	});

	it("creates a storage-backed AI settings store when none is injected", () => {
		const storage = createStorageStub();
		storage.setItem(
			AI_SETTINGS_KEY,
			JSON.stringify({
				configurations: [
					{
						providerId: "opencode-go",
						modelId: "kimi-k2.6",
					},
				],
				activeConfigurationId: "opencode-go__kimi-k2.6__",
			}),
		);

		const wiring = resolveConsoleAiSettingsWiring({
			preferencesStorage: storage,
			aiCredentialStore: createMemoryAiCredentialStore(),
		});

		expect(wiring.aiSettingsStore.getSnapshot()).toEqual({
			providerId: "opencode-go",
			modelId: "kimi-k2.6",
		});
	});

	it("creates a default connection tester through the AI gateway service", async () => {
		const wiring = resolveConsoleAiSettingsWiring({
			preferencesStorage: createStorageStub(),
			aiCredentialStore: createMemoryAiCredentialStore(),
		});

		await expect(
			wiring.aiConnectionTester({
				providerId: "openai-compatible",
				modelId: "openai/gpt-5.5",
				baseURL: "https://example.test/v1",
			}),
		).resolves.toMatchObject({
			ok: false,
			providerId: "openai-compatible",
			modelId: "openai/gpt-5.5",
			baseURL: "https://example.test",
			credentialSource: "missing",
		});
	});
});
