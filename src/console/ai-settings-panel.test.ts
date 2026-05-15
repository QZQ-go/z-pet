// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import {
	AI_SETTINGS_KEY,
	createMemoryAiSettingsStore,
} from "../ai/ai-settings-store";
import { mountPetConsoleApp } from "./app";
import {
	createStorageStub,
	createTestAppearance,
	getAiModelOptionValues,
	openAiPanel,
	openAiSettingsForm,
} from "./test-helpers";

const { createPetConsoleToastControllerMock, toastControllerShowMock } =
	vi.hoisted(() => {
		const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");

		return {
			createPetConsoleToastControllerMock: vi.fn(() => ({
				show: toastControllerShowMock,
				dismiss: vi.fn(),
				clear: vi.fn(),
				destroy: vi.fn(),
			})),
			toastControllerShowMock,
		};
	});

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

describe("ai-settings-panel", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("renders AI settings as a saved configuration form and list", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "local-model",
			baseURL: "http://localhost:11434/v1",
		});
		const aiCredentialStore = createMemoryAiCredentialStore({
			"openai-compatible": "stored-compatible-key",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});

		openAiPanel(root);

		expect(root.querySelector('[data-console-panel="ai"]')).not.toBeNull();
		expect(
			root.querySelector("[data-ai-credential-status]")?.textContent,
		).toContain("已保存本机 key");

		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		openAiSettingsForm(root);

		const providerSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);

		if (
			!providerSelect ||
			!modelInput ||
			!baseUrlInput ||
			!apiKeyInput ||
			!saveConfigAction
		) {
			throw new Error("Expected AI settings controls to mount");
		}

		expect(providerSelect.value).toBe("openai-compatible");
		expect(modelInput.value).toBe("local-model");
		expect(baseUrlInput.value).toBe("http://localhost:11434/v1");
		expect(root.querySelector('[data-ai-credential-action="save"]')).toBeNull();
		expect(
			root.querySelector('[data-ai-credential-action="delete"]'),
		).toBeNull();
		expect(saveConfigAction.textContent).toContain("保存");

		providerSelect.value = "anthropic";
		providerSelect.dispatchEvent(new Event("change", { bubbles: true }));
		expect(
			root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]')
				?.value,
		).toBe("https://api.anthropic.com/v1");
		modelInput.value = "claude-sonnet-4-5";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(aiSettingsStore.getSnapshot()).toEqual({
			providerId: "openai-compatible",
			modelId: "local-model",
			baseURL: "http://localhost:11434/v1",
		});

		apiKeyInput.value = "new-anthropic-key";
		saveConfigAction.click();

		await vi.waitFor(() =>
			expect(aiCredentialStore.getCredential("anthropic")).toBe(
				"new-anthropic-key",
			),
		);
		expect(aiSettingsStore.getSnapshot()).toEqual({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
			baseURL: "https://api.anthropic.com/v1",
		});
		expect(
			root.querySelector("[data-ai-credential-status]")?.textContent,
		).toContain("已保存本机 key");
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(
			2,
		);
		expect(
			root.querySelector("[data-ai-configuration-card]")?.textContent,
		).toContain("openai-compatible");
		expect(root.textContent).toContain("claude-sonnet-4-5");
	});

	it("renders AI settings with WeCode/OpenCode defaults", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openAiPanel(root);
		openAiSettingsForm(root);

		const providerSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);

		if (!providerSelect || !modelInput || !baseUrlInput || !apiFormatSelect) {
			throw new Error("Expected AI settings controls to mount");
		}

		expect(providerSelect.value).toBe("openai-compatible");
		expect(modelInput.value).toBe("openai/gpt-5.5");
		expect(baseUrlInput.value).toBe("https://api.wecodemaster.com/v1");
		expect(apiFormatSelect.value).toBe("openai-responses");
		expect(Array.from(apiFormatSelect.options).map((option) => option.value)).toEqual([
			"openai-responses",
			"openai-chat-completions",
		]);
		expect(apiFormatSelect.disabled).toBe(false);
		expect(
			root.querySelector("[data-ai-settings-basic-section]")?.textContent,
		).not.toContain("请求格式");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("请求格式");
		expect(
			root.querySelector("[data-ai-tool-call-capability]")?.textContent,
		).toContain("文本与 AI 动作");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("当前格式支持 AI 动作 tool-call。");
		expect(root.textContent).toContain("Responses 默认推荐：openai/gpt-5.5 / gpt-5.5");
		expect(root.textContent).toContain("AI 设置只展示本机 provider 配置");
		expect(root.textContent).toContain("WECODE_API_KEY");
		expect(root.textContent).toContain("基础服务商参数配置");
	});

	it("renders OpenCode Go model suggestions and hides the Base URL field", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "opencode-go",
			modelId: "kimi-k2.6",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openAiSettingsForm(root);

		const providerSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const modelOptions = root.querySelector<HTMLDataListElement>(
			"datalist[id^='console-ai-model-options-']",
		);

		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);

		if (!providerSelect || !modelInput || !modelOptions || !apiFormatSelect) {
			throw new Error("Expected OpenCode Go AI controls to mount");
		}

		expect(providerSelect.value).toBe("opencode-go");
		expect(modelInput.value).toBe("kimi-k2.6");
		expect(apiFormatSelect.value).toBe("openai-chat-completions");
		expect(Array.from(apiFormatSelect.options).map((option) => option.value)).toEqual([
			"openai-chat-completions",
		]);
		expect(apiFormatSelect.disabled).toBe(true);
		expect(root.querySelector("[data-ai-base-url-field]")).toBeNull();
		expect(modelOptions.innerHTML).toContain("deepseek-v4-pro");
		expect(modelOptions.innerHTML).toContain("deepseek-v4-flash");
		expect(modelOptions.innerHTML).toContain("qwen3.6-plus");
		expect(modelOptions.innerHTML).toContain("minimax-m2.7");
		expect(root.textContent).toContain(
			"常用预设：kimi-k2.6 / deepseek-v4-pro / deepseek-v4-flash / qwen3.6-plus / minimax-m2.7 / glm-5.1。",
		);
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("此 provider 只有一个可用请求格式。");
		expect(
			root.querySelector("[data-ai-tool-call-capability]")?.textContent,
		).toContain("文本与 AI 动作");
		expect(root.textContent).toContain("OPENCODE_API_KEY / OPENCODE_GO_API_KEY");
		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
	});

	it("renders Gemini GenerateContent as the default Gemini request format", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "gemini",
			modelId: "gemini-2.5-flash",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openAiSettingsForm(root);

		const providerSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);

		if (!providerSelect || !modelInput || !apiFormatSelect) {
			throw new Error("Expected Gemini AI controls to mount");
		}

		expect(providerSelect.value).toBe("gemini");
		expect(modelInput.value).toBe("gemini-2.5-flash");
		expect(apiFormatSelect.value).toBe("gemini-generate-content");
		expect(Array.from(apiFormatSelect.options).map((option) => option.value)).toEqual([
			"gemini-generate-content",
			"ai-sdk-adapter-fallback",
		]);
		expect(apiFormatSelect.disabled).toBe(false);
		expect(root.querySelector("[data-ai-base-url-field]")).toBeNull();
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("当前格式支持 AI 动作 tool-call。");
		expect(root.textContent).toContain("GOOGLE_GENERATIVE_AI_API_KEY / GEMINI_API_KEY");
	});

	it("explains that unverified SDK fallback request formats are text-only", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "gemini",
			modelId: "gemini-2.5-flash",
			apiFormat: "ai-sdk-adapter-fallback",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openAiSettingsForm(root);

		expect(
			root.querySelector("[data-ai-tool-call-capability]")?.textContent,
		).toContain("仅文本聊天");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("当前格式仅支持文本聊天，AI 动作 tool-call 不可用。");
		expect(
			root.querySelector("[data-ai-settings-summary]")?.textContent,
		).toContain("当前服务商 / 模型 / 请求格式不会触发桌宠表情或动作");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("聊天仍可正常使用");
	});

	it("shows enabled SDK fallback request formats as supporting AI actions", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai",
			modelId: "gpt-4.1-mini",
			apiFormat: "ai-sdk-adapter-fallback",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openAiSettingsForm(root);

		expect(
			root.querySelector("[data-ai-tool-call-capability]")?.textContent,
		).toContain("文本与 AI 动作");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("当前格式支持 AI 动作 tool-call。");
		expect(root.querySelector("[data-ai-action-capability-warning]")).toBeNull();
	});

	it("marks saved text-only AI configurations before activation", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "openai/gpt-5.5",
		});
		const textOnlyConfig = aiSettingsStore.saveConfiguration({
			providerId: "gemini",
			modelId: "gemini-2.5-flash",
			apiFormat: "ai-sdk-adapter-fallback",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		const textOnlyCard = Array.from(
			root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"),
		).find((card) => card.dataset.aiConfigurationCard === textOnlyConfig.id);

		expect(textOnlyCard?.textContent).toContain("仅文本聊天");
		expect(textOnlyCard?.textContent).toContain(
			"当前服务商 / 模型 / 请求格式不会触发桌宠表情或动作",
		);
	});

	it("resets request format to the provider preset default when switching providers", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "gemini",
			modelId: "gemini-2.5-flash",
			apiFormat: "ai-sdk-adapter-fallback",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openAiSettingsForm(root);

		const providerSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);

		if (!providerSelect || !apiFormatSelect) {
			throw new Error("Expected AI provider and request format controls to mount");
		}

		expect(apiFormatSelect.value).toBe("ai-sdk-adapter-fallback");

		providerSelect.value = "anthropic";
		providerSelect.dispatchEvent(new Event("change", { bubbles: true }));

		const nextApiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);
		if (!nextApiFormatSelect) {
			throw new Error("Expected rerendered request format control to mount");
		}

		expect(nextApiFormatSelect.value).toBe("anthropic-messages");
		expect(Array.from(nextApiFormatSelect.options).map((option) => option.value)).toEqual([
			"anthropic-messages",
			"ai-sdk-adapter-fallback",
		]);
		expect(root.textContent).toContain("推荐模型：claude-sonnet-4-5 / claude-haiku-4-5");
	});

	it("updates OpenAI-compatible model recommendations when request format changes", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);
		if (!apiFormatSelect) {
			throw new Error("Expected AI request format control to mount");
		}

		expect(root.textContent).toContain("Responses 默认推荐：openai/gpt-5.5 / gpt-5.5");
		expect(getAiModelOptionValues(root)).toEqual(["openai/gpt-5.5", "gpt-5.5"]);

		apiFormatSelect.value = "openai-chat-completions";
		apiFormatSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(root.textContent).toContain(
			"兼容 chat/completions endpoint 常用模型：gpt-4o-mini / gpt-4.1-mini / local-model",
		);
		expect(getAiModelOptionValues(root)).toEqual([
			"gpt-4o-mini",
			"gpt-4.1-mini",
			"local-model",
		]);
	});

	it("saves OpenCode Go settings, clears the key input, and reports success", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		const providerSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		if (!providerSelect) {
			throw new Error("Expected AI provider select to mount");
		}

		providerSelect.value = "opencode-go";
		providerSelect.dispatchEvent(new Event("change", { bubbles: true }));

		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!modelInput || !apiKeyInput || !saveConfigAction) {
			throw new Error("Expected OpenCode Go save controls to mount");
		}

		modelInput.value = "qwen3.6-plus";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		apiKeyInput.value = "opencode-go-test-key";
		saveConfigAction.click();

		await vi.waitFor(() =>
			expect(aiCredentialStore.getCredential("opencode-go")).toBe(
				"opencode-go-test-key",
			),
		);
		expect(aiSettingsStore.getSnapshot()).toEqual({
			providerId: "opencode-go",
			modelId: "qwen3.6-plus",
		});
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		expect(
			root.querySelector("[data-ai-credential-status]")?.textContent,
		).toContain("已保存本机 key");
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(
			1,
		);
		expect(root.textContent).toContain("qwen3.6-plus");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "AI 配置已保存",
			message: "已更新默认 provider、模型和本机 key 状态。",
			tone: "success",
		});
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain(
			"opencode-go-test-key",
		);
	});

	it("saves an explicit OpenAI-compatible chat-completions configuration", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!modelInput || !apiFormatSelect || !baseUrlInput || !saveConfigAction) {
			throw new Error("Expected OpenAI-compatible format controls to mount");
		}

		modelInput.value = "local-model";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		apiFormatSelect.value = "openai-chat-completions";
		apiFormatSelect.dispatchEvent(new Event("change", { bubbles: true }));
		const rerenderedBaseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const rerenderedSaveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!rerenderedBaseUrlInput || !rerenderedSaveConfigAction) {
			throw new Error("Expected rerendered OpenAI-compatible controls to mount");
		}
		rerenderedBaseUrlInput.value = "http://localhost:11434/v1";
		rerenderedBaseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		rerenderedSaveConfigAction.click();

		await vi.waitFor(() =>
			expect(aiSettingsStore.getSnapshot()).toEqual({
				providerId: "openai-compatible",
				modelId: "local-model",
				apiFormat: "openai-chat-completions",
				baseURL: "http://localhost:11434/v1",
			}),
		);
		expect(root.textContent).toContain("openai-chat-completions");
	});

	it("reports OpenCode Go credential persistence failures without leaking the key", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const setCredential = vi.fn(async () => {
			throw new Error("raw provider body with opencode-go-failing-key");
		});
		aiCredentialStore.setCredential = setCredential;

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		const providerSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		if (!providerSelect) {
			throw new Error("Expected AI provider select to mount");
		}

		providerSelect.value = "opencode-go";
		providerSelect.dispatchEvent(new Event("change", { bubbles: true }));

		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!modelInput || !apiKeyInput || !saveConfigAction) {
			throw new Error("Expected OpenCode Go save controls to mount");
		}

		modelInput.value = "kimi-k2.6";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		apiKeyInput.value = "opencode-go-failing-key";
		saveConfigAction.click();

		await vi.waitFor(() => {
			expect(toastControllerShowMock).toHaveBeenCalledWith({
				title: "AI 配置保存失败",
				message: "本机 key 暂时无法写入，请检查凭据存储权限后重试。",
			});
		});
		expect(setCredential).toHaveBeenCalledWith(
			"opencode-go",
			"opencode-go-failing-key",
		);
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({
				title: "AI 配置已保存",
			}),
		);
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain(
			"opencode-go-failing-key",
		);
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain(
			"raw provider body",
		);
	});

	it("keeps OpenCode Go model suggestions static without rendering model-list refresh status", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "opencode-go",
			modelId: "kimi-k2.6",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
		expect(root.textContent).not.toContain(
			"获取失败或列表为空，已使用内置推荐模型",
		);
		expect(root.textContent).not.toContain("正在获取 OpenCode Go 模型列表");
		expect(getAiModelOptionValues(root)).toEqual([
			"kimi-k2.6",
			"deepseek-v4-pro",
			"deepseek-v4-flash",
			"qwen3.6-plus",
			"minimax-m2.7",
			"glm-5.1",
		]);
	});

	it("uses static OpenCode Go recommendations when toggling away and back", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		const providerSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		if (!providerSelect) {
			throw new Error("Expected AI provider select to mount");
		}

		providerSelect.value = "opencode-go";
		providerSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(getAiModelOptionValues(root)).toContain("deepseek-v4-flash");

		const anthropicProviderSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		if (!anthropicProviderSelect) {
			throw new Error("Expected rerendered AI provider select to mount");
		}

		anthropicProviderSelect.value = "anthropic";
		anthropicProviderSelect.dispatchEvent(new Event("change", { bubbles: true }));
		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();

		const openCodeGoProviderSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="providerId"]',
		);
		if (!openCodeGoProviderSelect) {
			throw new Error("Expected rerendered AI provider select to mount");
		}

		openCodeGoProviderSelect.value = "opencode-go";
		openCodeGoProviderSelect.dispatchEvent(
			new Event("change", { bubbles: true }),
		);

		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
		expect(getAiModelOptionValues(root)).toEqual([
			"kimi-k2.6",
			"deepseek-v4-pro",
			"deepseek-v4-flash",
			"qwen3.6-plus",
			"minimax-m2.7",
			"glm-5.1",
		]);
	});

	it("does not persist provider settings or credentials when showing static OpenCode Go models", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "opencode-go",
			modelId: "kimi-k2.6",
		});
		const aiCredentialStore = createMemoryAiCredentialStore({
			"opencode-go": "stored-opencode-key",
		});
		const initialSnapshot = aiSettingsStore.getSnapshot();
		const initialConfigurations = aiSettingsStore.getConfigurations();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		expect(getAiModelOptionValues(root)).toContain("deepseek-v4-flash");
		expect(aiSettingsStore.getSnapshot()).toEqual(initialSnapshot);
		expect(aiSettingsStore.getConfigurations()).toEqual(initialConfigurations);
		expect(aiCredentialStore.getCredential("opencode-go")).toBe(
			"stored-opencode-key",
		);
		expect(storage.getItem(AI_SETTINGS_KEY)).toBeNull();
	});

	it("escapes custom OpenCode Go model ids when saved settings appear in overview", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const maliciousModelId = '</span><img data-ai-model-xss src="x" />';
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "opencode-go",
			modelId: "kimi-k2.6",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!modelInput || !saveConfigAction) {
			throw new Error("Expected AI model input and save action to mount");
		}

		modelInput.value = maliciousModelId;
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		saveConfigAction.click();
		await vi.waitFor(() => {
			expect(aiSettingsStore.getSnapshot().modelId).toBe(maliciousModelId);
		});

		root.querySelector<HTMLElement>('[data-console-nav="overview"]')?.click();

		expect(root.querySelector("[data-ai-model-xss]")).toBeNull();
		expect(
			root.querySelector('[data-console-panel="overview"]')?.textContent,
		).toContain(maliciousModelId);
	});

	it("activates, tests, and deletes saved AI configurations from the configuration list", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "openai/gpt-5.5",
			baseURL: "https://api.wecodemaster.com/v1",
		});
		const anthropicConfig = aiSettingsStore.saveConfiguration({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
		});
		aiSettingsStore.activateConfiguration(
			aiSettingsStore.getConfigurations()[0]?.id ?? "",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiConnectionTester(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					modelId: input.modelId,
					baseURL: "https://api.anthropic.com/v1?api_key=secret",
					apiFormat: "anthropic-messages",
					endpointKind: "messages",
					credentialSource: "z-pet-local-file",
					statusCode: 200,
				});
			},
		});

		openAiPanel(root);

		const findConfigurationAction = (
			attributeName: string,
		): HTMLButtonElement | undefined =>
			Array.from(root.querySelectorAll<HTMLButtonElement>(`[${attributeName}]`)).find(
				(action) => action.getAttribute(attributeName) === anthropicConfig.id,
			);
		const findConfigurationCard = (): HTMLElement | undefined =>
			Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]")).find(
				(card) => card.dataset.aiConfigurationCard === anthropicConfig.id,
			);
		const activateAction = findConfigurationAction(
			"data-ai-configuration-activate",
		);
		const testAction = findConfigurationAction("data-ai-configuration-test");
		const deleteAction = findConfigurationAction("data-ai-configuration-delete");
		if (!activateAction || !testAction || !deleteAction) {
			throw new Error("Expected AI configuration actions to mount");
		}

		activateAction.click();

		expect(aiSettingsStore.getSnapshot()).toEqual({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
			baseURL: "https://api.anthropic.com/v1",
		});
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-summary]")?.textContent).toContain(
			"anthropic / claude-sonnet-4-5",
		);
		expect(
			findConfigurationCard()?.dataset.aiConfigurationActive,
		).toBe("true");
		const deactivateAction = findConfigurationAction(
			"data-ai-configuration-deactivate",
		);
		if (!deactivateAction) {
			throw new Error("Expected AI configuration deactivate action to mount");
		}
		expect(deactivateAction.textContent).toContain("停止使用");
		expect(root.textContent).not.toContain("使用中");

		deactivateAction.click();

		expect(aiSettingsStore.getActiveConfigurationId()).toBeNull();
		expect(aiSettingsStore.getSnapshot()).toEqual({
			providerId: "openai-compatible",
			modelId: "openai/gpt-5.5",
			baseURL: "https://api.wecodemaster.com/v1",
		});
		expect(
			findConfigurationCard()?.dataset.aiConfigurationActive,
		).toBe("false");
		expect(
			findConfigurationAction("data-ai-configuration-activate")?.textContent,
		).toContain("激活使用");

		findConfigurationAction("data-ai-configuration-activate")?.click();

		const activeTestAction = findConfigurationAction(
			"data-ai-configuration-test",
		);
		if (!activeTestAction) {
			throw new Error("Expected active AI configuration test action to mount");
		}

		activeTestAction.click();

		await vi.waitFor(() => {
			expect(
				root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
			).toContain("连接正常");
		});

		expect(calls).toEqual([
			{
				providerId: "anthropic",
				modelId: "claude-sonnet-4-5",
				baseURL: "https://api.anthropic.com/v1",
			},
		]);
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("anthropic-messages");
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("messages");
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("文本与 AI 动作");
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("z-pet-local-file");
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("https://api.anthropic.com");
		expect(root.textContent).not.toContain("secret");

		findConfigurationAction("data-ai-configuration-delete")?.click();
		expect(root.textContent).not.toContain("claude-sonnet-4-5");
	});
});
