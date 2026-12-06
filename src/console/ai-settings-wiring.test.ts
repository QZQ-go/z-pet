import { describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import {
	getConsoleAiModelOptions,
	resolveConsoleAiSettingsWiring,
} from "./ai-settings-wiring";

describe("ai-settings-wiring", () => {
	it("returns provider model recommendations for console AI rendering", () => {
		expect(getConsoleAiModelOptions("openrouter")).toEqual([
			"openai/gpt-6.2-sol",
			"anthropic/claude-opus-5.5",
		]);
	});

	it("returns API-format-specific model recommendations when the catalog provides them", () => {
		expect(getConsoleAiModelOptions("openai-compatible")).toEqual([
			"gpt-6.2-sol",
			"gpt-6-luna",
		]);
		expect(getConsoleAiModelOptions("openai-compatible", "openai-chat-completions")).toEqual([
			"gpt-6.2-sol",
			"gpt-6-luna",
			"local-model",
		]);
	});

	it("returns OpenCode Go service preset recommendations without adding a provider id", () => {
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"opencode-go",
		)).toEqual([
			"kimi-k3.1-pro",
			"kimi-k3",
			"kimi-k2.7-code",
			"deepseek-v4.1-flash",
			"deepseek-v4-pro",
			"glm-5.3-flash",
		]);
	});

	it("returns branded OpenAI-compatible service preset recommendations", () => {
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"deepseek",
		)).toEqual(["deepseek-flash", "deepseek-v4-pro"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"qwen-dashscope",
		)).toEqual(["qwen4-max", "qwen3.7-plus", "qwen3.8-flash"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"moonshot-kimi",
		)).toEqual(["kimi-k3.1-pro", "kimi-k3"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"groq",
		)).toEqual(["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"mistral",
		)).toEqual(["mistral-small-latest", "mistral-large-4"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"perplexity",
		)).toEqual(["sonar"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"minimax",
		)).toEqual(["MiniMax-M4", "MiniMax-M3.1-Flash", "MiniMax-M3"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-responses",
			"xai",
		)).toEqual(["grok-4.7", "grok-4.3", "grok-build-0.1"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"zhipu-glm",
		)).toEqual(["glm-5.3"]);
		// ZP-2026-0090：Coding Plan 预设只推荐官方套餐模型，订阅外模型由远端候选承接。
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"zhipu-glm-coding",
		)).toEqual(["glm-5.3", "glm-5.3-flash"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"zai-glm",
		)).toEqual(["glm-5.3", "glm-5.3-flash"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"zai-glm-coding",
		)).toEqual(["glm-5.4", "glm-5.3", "glm-5.3-flash"]);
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
		)).toEqual(["ernie-5.1", "ernie-5.5-flash-preview", "ernie-5.0", "ernie-x1.1"]);
		expect(getConsoleAiModelOptions(
			"openai-compatible",
			"openai-chat-completions",
			"tencent-hunyuan",
		)).toEqual([
			"hy4-flash",
			"hy4",
			"hy3",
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
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
			aiConnectionTester,
			aiModelDiscoverer,
		});

		expect(wiring.aiSettingsStore).toBe(aiSettingsStore);
		expect(wiring.aiConnectionTester).toBe(aiConnectionTester);
		expect(wiring.aiModelDiscoverer).toBe(aiModelDiscoverer);
	});

	it("creates a default connection tester through the AI gateway service", async () => {
		const wiring = resolveConsoleAiSettingsWiring({
			aiSettingsStore: createMemoryAiSettingsStore(),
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
