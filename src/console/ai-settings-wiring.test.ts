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

function withoutCredentialRefs<T>(value: T): T {
	if (value && typeof value === "object" && !Array.isArray(value)) {
		const next: Record<string, unknown> = {};

		for (const [key, item] of Object.entries(value)) {
			if (key !== "credentialRef") {
				next[key] = item;
			}
		}

		return next as T;
	}

	return value;
}

describe("ai-settings-wiring", () => {
	it("returns provider model recommendations for console AI rendering", () => {
		expect(getConsoleAiModelOptions("openrouter")).toEqual([
			"openai/gpt-4o-mini",
			"anthropic/claude-sonnet-4",
		]);
	});

	it("returns API-format-specific model recommendations when the catalog provides them", () => {
		expect(getConsoleAiModelOptions("openai-compatible")).toEqual([
			"gpt-4o-mini",
			"gpt-4.1-mini",
		]);
		expect(getConsoleAiModelOptions("openai-compatible", "openai-chat-completions")).toEqual([
			"gpt-4o-mini",
			"gpt-4.1-mini",
			"local-model",
		]);
	});

	it("returns OpenCode Go service preset recommendations without adding a provider id", () => {
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"opencode-go",
		)).toEqual([
			"deepseek-v4-flash",
			"deepseek-v4.1-flash",
			"deepseek-v4-flash-vision-exp",
			"kimi-k3",
			"glm-5.3-flash",
		]);
	});

	it("returns branded OpenAI-compatible service preset recommendations", () => {
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"deepseek",
		)).toEqual(["deepseek-v4-flash", "deepseek-v4-pro"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"qwen-dashscope",
		)).toEqual(["qwen-plus", "qwen3.6-plus", "qwen-turbo"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"moonshot-kimi",
		)).toEqual(["kimi-k2.6", "kimi-k2.5", "moonshot-v1-128k-vision-preview"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"groq",
		)).toEqual(["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "llama-3.1-8b-instant"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"mistral",
		)).toEqual(["mistral-small-latest", "mistral-medium-latest", "mistral-large-latest"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"perplexity",
		)).toEqual(["sonar", "sonar-pro", "sonar-reasoning-pro", "sonar-deep-research"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"minimax",
		)).toEqual(["MiniMax-M3", "MiniMax-M2.7", "MiniMax-M2.7-highspeed"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-responses",
			"xai",
		)).toEqual(["grok-4.3", "grok-build-0.1", "grok-latest"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"zhipu-glm",
		)).toEqual(["glm-5.1", "glm-5", "glm-4.7", "glm-5v-turbo"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"volcengine-doubao",
		)).toEqual([
			"doubao-seed-2-0-lite-260215",
			"doubao-seed-2-0-mini-260215",
			"doubao-seed-2-0-pro-260215",
			"doubao-seed-2-0-code-preview-260215",
		]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"baidu-qianfan",
		)).toEqual(["ernie-5.1", "ernie-5.0", "ernie-4.5-turbo-128k", "ernie-x1.1"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"tencent-hunyuan",
		)).toEqual([
			"hunyuan-turbos-latest",
			"hunyuan-t1-latest",
			"hunyuan-2.0-instruct-20251111",
			"hunyuan-2.0-thinking-20251109",
		]);
	});

	it("keeps injected AI settings store, connection tester, and model discoverer unchanged", () => {
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
		});
		const aiConnectionTester = vi.fn();
		const aiModelDiscoverer = vi.fn();

		const wiring = resolveConsoleAiSettingsWiring({
			preferencesStorage: createStorageStub(),
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
			aiConnectionTester,
			aiModelDiscoverer,
		});

		expect(wiring.aiSettingsStore).toBe(aiSettingsStore);
		expect(wiring.aiConnectionTester).toBe(aiConnectionTester);
		expect(wiring.aiModelDiscoverer).toBe(aiModelDiscoverer);
	});

	it("creates a storage-backed AI settings store when none is injected", () => {
		const storage = createStorageStub();
		storage.setItem(
			AI_SETTINGS_KEY,
			JSON.stringify({
				configurations: [
					{
						providerId: "openrouter",
						modelId: "openai/gpt-4o-mini",
					},
				],
				activeConfigurationId: "openrouter__openai%2Fgpt-4o-mini__",
			}),
		);

		const wiring = resolveConsoleAiSettingsWiring({
			preferencesStorage: storage,
			aiCredentialStore: createMemoryAiCredentialStore(),
		});

		expect(withoutCredentialRefs(wiring.aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openrouter",
			modelId: "openai/gpt-4o-mini",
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
				modelId: "gpt-4o-mini",
				baseURL: "https://example.test/v1",
			}),
		).resolves.toMatchObject({
			ok: false,
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
			baseURL: "https://example.test/v1",
			credentialSource: "missing",
		});
	});
});
