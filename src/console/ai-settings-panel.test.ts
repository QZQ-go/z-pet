// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import {
	AI_SETTINGS_KEY,
	createMemoryAiSettingsStore,
} from "../ai/ai-settings-store";
import { defaultAiChatTraceStore } from "../chat/pet-chat-observability";
import { mountPetConsoleApp } from "./app";
import {
	createStorageStub,
	createTestAppearance,
	chooseAiServicePreset,
	getAiModelOptionValues,
	openAdvancedPanel,
	openAiPanel,
	openAiProviderSelection,
	openAiSettingsForm,
	openAiSettingsFormForPreset,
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

function withoutCredentialRefs<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map(withoutCredentialRefs) as T;
	}

	if (value && typeof value === "object") {
		const next: Record<string, unknown> = {};

		for (const [key, item] of Object.entries(value)) {
			if (key !== "credentialRef") {
				next[key] = withoutCredentialRefs(item);
			}
		}

		return next as T;
	}

	return value;
}

function withoutSnapshotModelMetadata<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map(withoutSnapshotModelMetadata) as T;
	}

	if (value && typeof value === "object") {
		const next: Record<string, unknown> = {};

		for (const [key, item] of Object.entries(value)) {
			if (key !== "credentialRef" && key !== "models") {
				next[key] = withoutSnapshotModelMetadata(item);
			}
		}

		return next as T;
	}

	return value;
}

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

describe("ai-settings-panel", () => {
	afterEach(() => {
		defaultAiChatTraceStore.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("starts new AI connections with a service provider chooser", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openAiPanel(root);
		openAiProviderSelection(root);

		const chooser = root.querySelector("[data-ai-service-preset-chooser]");
		expect(chooser?.textContent).toContain("OpenAI");
		expect(chooser?.textContent).toContain("Anthropic");
		expect(chooser?.textContent).toContain("Google Gemini");
		expect(chooser?.textContent).toContain("OpenRouter");
		expect(chooser?.textContent).toContain("DeepSeek");
		expect(chooser?.textContent).toContain("Qwen / DashScope");
		expect(chooser?.textContent).toContain("Moonshot / Kimi");
		expect(chooser?.textContent).toContain("SiliconFlow");
		expect(chooser?.textContent).toContain("Groq");
		expect(chooser?.textContent).toContain("Mistral AI");
		expect(chooser?.textContent).toContain("Perplexity");
		expect(chooser?.textContent).toContain("MiniMax");
		expect(chooser?.textContent).toContain("xAI");
		expect(chooser?.textContent).toContain("智谱 GLM");
		expect(chooser?.textContent).toContain("火山方舟 / 豆包");
		expect(chooser?.textContent).toContain("百度文心 / 千帆");
		expect(chooser?.textContent).toContain("腾讯混元");
		expect(chooser?.textContent).toContain("Ollama");
		expect(chooser?.textContent).toContain("LM Studio");
		expect(chooser?.textContent).toContain("llama.cpp");
		expect(chooser?.textContent).toContain("vLLM");
		expect(chooser?.textContent).toContain("自定义 OpenAI 兼容服务");
		expect(chooser?.textContent).toContain("OpenCode Go");
		expect(root.querySelector("[data-ai-credential-input]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-advanced-section]")).toBeNull();

		chooseAiServicePreset(root, "custom-openai-compatible");

		expect(
			root.querySelector<HTMLInputElement>('[data-ai-setting="providerId"]')
				?.value,
		).toBe("openai-compatible");
		expect(
			root.querySelector<HTMLSelectElement>('[data-ai-setting="servicePresetId"]')
				?.value,
		).toBe("custom-openai-compatible");
		expect(
			root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]')
				?.value,
		).toBe("gpt-4o-mini");
		expect(root.querySelector("[data-ai-base-url-field]")).not.toBeNull();

		root.querySelector<HTMLButtonElement>("[data-ai-service-preset-back]")?.click();
		expect(root.querySelector("[data-ai-service-preset-chooser]")).not.toBeNull();
		expect(root.querySelector("[data-ai-credential-input]")).toBeNull();
	});

	it.each([
		{
			presetId: "openai",
			providerId: "openai",
			modelId: "gpt-4o-mini",
			apiFormat: "ai-sdk-adapter-fallback",
			showsBaseURL: false,
		},
		{
			presetId: "deepseek",
			providerId: "openai-compatible",
			modelId: "deepseek-v4-flash",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "qwen-dashscope",
			providerId: "openai-compatible",
			modelId: "qwen-plus",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "moonshot-kimi",
			providerId: "openai-compatible",
			modelId: "kimi-k2.6",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "siliconflow",
			providerId: "openai-compatible",
			modelId: "Qwen/Qwen3-235B-A22B",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "groq",
			providerId: "openai-compatible",
			modelId: "llama-3.3-70b-versatile",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "mistral",
			providerId: "openai-compatible",
			modelId: "mistral-small-latest",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "perplexity",
			providerId: "openai-compatible",
			modelId: "sonar",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "minimax",
			providerId: "openai-compatible",
			modelId: "MiniMax-M3",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "xai",
			providerId: "openai-compatible",
			modelId: "grok-4.3",
			apiFormat: "openai-responses",
			showsBaseURL: false,
		},
		{
			presetId: "zhipu-glm",
			providerId: "openai-compatible",
			modelId: "glm-5.1",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "volcengine-doubao",
			providerId: "openai-compatible",
			modelId: "doubao-seed-2-0-lite-260215",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "baidu-qianfan",
			providerId: "openai-compatible",
			modelId: "ernie-5.1",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "tencent-hunyuan",
			providerId: "openai-compatible",
			modelId: "hunyuan-turbos-latest",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "ollama",
			providerId: "openai-compatible",
			modelId: "llama3.2",
			apiFormat: "openai-chat-completions",
			showsBaseURL: true,
		},
		{
			presetId: "lm-studio",
			providerId: "openai-compatible",
			modelId: "local-model",
			apiFormat: "openai-chat-completions",
			showsBaseURL: true,
		},
		{
			presetId: "llama-cpp",
			providerId: "openai-compatible",
			modelId: "local-model",
			apiFormat: "openai-chat-completions",
			showsBaseURL: true,
		},
		{
			presetId: "vllm",
			providerId: "openai-compatible",
			modelId: "local-model",
			apiFormat: "openai-chat-completions",
			showsBaseURL: true,
		},
		{
			presetId: "custom-openai-compatible",
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
			apiFormat: "openai-responses",
			showsBaseURL: true,
		},
		{
			presetId: "opencode-go",
			providerId: "openai-compatible",
			modelId: "deepseek-v4-flash",
			apiFormat: "openai-chat-completions",
			showsBaseURL: true,
		},
	])("applies $presetId service preset defaults in the connection form", ({
		presetId,
		providerId,
		modelId,
		apiFormat,
		showsBaseURL,
	}) => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openAiPanel(root);
		openAiProviderSelection(root);
		chooseAiServicePreset(root, presetId);

		expect(
			root.querySelector<HTMLInputElement>('[data-ai-setting="providerId"]')
				?.value,
		).toBe(providerId);
		expect(
			root.querySelector<HTMLSelectElement>('[data-ai-setting="servicePresetId"]')
				?.value,
		).toBe(presetId);
		expect(
			root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]')
				?.value,
		).toBe(modelId);
		expect(
			root.querySelector<HTMLSelectElement>('[data-ai-setting="apiFormat"]')
				?.value,
		).toBe(apiFormat);
		expect(root.querySelector("[data-ai-base-url-field]") !== null).toBe(showsBaseURL);
	});

	it("closes the new AI connection chooser with Escape", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openAiPanel(root);
		openAiProviderSelection(root);

		window.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Escape",
				bubbles: true,
				cancelable: true,
			}),
		);

		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		expect(root.querySelector("[data-ai-service-preset-chooser]")).toBeNull();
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
			root.querySelector("[data-ai-settings-summary]"),
		).toBeNull();

		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		openAiProviderSelection(root);
		chooseAiServicePreset(root, "custom-openai-compatible");

		const providerSelect = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="providerId"]',
		);
		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const defaultModelSelect = root.querySelector<HTMLSelectElement>(
			"[data-ai-default-model-select]",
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
			!servicePresetSelect ||
			!modelInput ||
			!defaultModelSelect ||
			!baseUrlInput ||
			!apiKeyInput ||
			!saveConfigAction
		) {
			throw new Error("Expected AI settings controls to mount");
		}

		expect(providerSelect.value).toBe("openai-compatible");
		expect(servicePresetSelect.value).toBe("custom-openai-compatible");
		expect(modelInput.value).toBe("gpt-4o-mini");
		expect(baseUrlInput.value).toBe("");
		expect(defaultModelSelect.classList.contains("pet-ai-config-native-select")).toBe(true);
		expect(defaultModelSelect.getAttribute("aria-hidden")).toBe("true");
		expect(
			root.querySelector("[data-ai-default-model-menu] .pet-ui-select-menu__trigger")
				?.textContent,
		).toContain("gpt-4o-mini");
		expect(root.querySelector('[data-ai-credential-action="save"]')).toBeNull();
		expect(
			root.querySelector('[data-ai-credential-action="delete"]'),
		).toBeNull();
		expect(saveConfigAction.textContent).toContain("保存");

		servicePresetSelect.value = "anthropic";
		servicePresetSelect.dispatchEvent(new Event("change", { bubbles: true }));
		expect(root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]')).toBeNull();
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("使用 Anthropic 默认 API 地址：https://api.anthropic.com/v1");
		modelInput.value = "claude-sonnet-4-5";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai-compatible",
			modelId: "local-model",
			baseURL: "http://localhost:11434/v1",
		});

		apiKeyInput.value = "new-anthropic-key";
		saveConfigAction.click();

		await vi.waitFor(() =>
			expect(aiCredentialStore.getCredential(aiSettingsStore.getSnapshot().credentialRef ?? "anthropic", "anthropic")).toBe(
				"new-anthropic-key",
			),
		);
		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "anthropic",
			servicePresetId: "anthropic",
			apiFormat: "anthropic-messages",
			modelId: "claude-sonnet-4-5",
			baseURL: "https://api.anthropic.com/v1",
		});
		expect(
			root.querySelector("[data-ai-configuration-card]")?.textContent,
		).toContain("Key 已保存");
		expect(
			root
				.querySelector("[data-ai-configuration-card]")
				?.classList.contains("pet-ui-surface-card"),
		).toBe(true);
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(
			2,
		);
		const configurationCards = Array.from(
			root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"),
		);
		expect(
			configurationCards[0]?.textContent,
		).toContain("Anthropic");
		expect(configurationCards[0]?.dataset.aiConfigurationActive).toBe("true");
		expect(
			configurationCards[1]?.textContent,
		).toContain("OpenAI-compatible endpoint");
		expect(root.textContent).toContain("claude-sonnet-4-5");
	});

	it("groups one service endpoint into one card with model selection", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			serviceName: "ICU",
			modelId: "gpt-5.4",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
		});
		aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "ICU",
			modelId: "gpt-5.5",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		const cards = Array.from(
			root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"),
		);
		expect(cards).toHaveLength(1);
		expect(cards[0]?.textContent).toContain("ICU");
		expect(cards[0]?.textContent).toContain("2 个模型");
		expect(cards[0]?.textContent).not.toContain("凭据状态");
		expect(cards[0]?.textContent).not.toContain("https://rehdasu.cn/v1");

		const modelSelect = cards[0]?.querySelector<HTMLSelectElement>(
			"[data-ai-configuration-model-select]",
		);
		if (!modelSelect) {
			throw new Error("Expected grouped AI model selector to mount");
		}
		expect(modelSelect.classList.contains("pet-ai-config-native-select")).toBe(true);
		expect(modelSelect.getAttribute("aria-hidden")).toBe("true");
		expect(
			cards[0]?.querySelector("[data-ai-configuration-model-menu] .pet-ui-select-menu__trigger")
				?.textContent,
		).toContain("gpt-5.5");
		expect(
			cards[0]?.querySelector("[data-ai-configuration-diagnostic-open]"),
		).toBeNull();
		expect(root.textContent).not.toContain("https://rehdasu.cn/v1");

		expect(Array.from(modelSelect.options).map((option) => option.textContent)).toEqual([
			"gpt-5.5",
			"gpt-5.4",
		]);
		expect(modelSelect.value).toBe("gpt-5.5");

		modelSelect.value = "gpt-5.4";
		modelSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai-compatible",
			modelId: "gpt-5.4",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
		});
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(1);

		const addModelAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-add-model]",
		);
		if (!addModelAction) {
			throw new Error("Expected grouped AI add-model action to mount");
		}

		addModelAction.click();

		expect(root.querySelector("[data-ai-settings-dialog]")?.textContent).toContain(
			"管理模型",
		);
		expect(
			root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')
				?.value,
		).toBe("ICU");
		expect(
			root.querySelector("[data-ai-model-list]")?.textContent,
		).toContain("gpt-5.4");
		expect(
			root.querySelector("[data-ai-model-list]")?.textContent,
		).toContain("gpt-5.5");
		expect(
			root.querySelector<HTMLInputElement>("[data-ai-model-base-url]")?.value,
		).toBe("https://rehdasu.cn/v1");
		expect(root.querySelector("[data-ai-credential-input]")).toBeNull();
		expect(root.querySelector('[data-ai-setting="providerId"]')).toBeNull();
		expect(root.querySelector('[data-ai-setting="baseURL"]')).toBeNull();
		expect(root.querySelector('[data-ai-setting="apiFormat"]')).toBeNull();
	});

	it("lets users choose a title task model without changing the active chat model", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();
		aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "ICU",
			modelId: "gpt-5.4-mini",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
		});
		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "ICU",
			modelId: "gpt-5.5",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		expect(root.querySelector("[data-ai-title-task-model-select]")).toBeNull();
		const advancedSettingsAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-settings-page-open=\"advanced\"]",
		);
		if (!advancedSettingsAction) {
			throw new Error("Expected AI advanced settings action to mount");
		}
		advancedSettingsAction.click();
		expect(root.querySelector("[data-console-panel=\"ai\"]")?.textContent).toContain(
			"会话自动命名",
		);

		const titleTaskModelSelect = root.querySelector<HTMLSelectElement>(
			"[data-ai-title-task-model-select]",
		);
		if (!titleTaskModelSelect) {
			throw new Error("Expected title task model selector to mount");
		}

		expect(titleTaskModelSelect.value).toBe("");
		expect(titleTaskModelSelect.textContent).toContain("不使用 AI 自动优化");

		const titleTaskOption = Array.from(titleTaskModelSelect.options).find(
			(option) => option.dataset.aiTitleTaskModelId === "gpt-5.4-mini",
		);
		if (!titleTaskOption) {
			throw new Error("Expected title task model option to mount");
		}

		titleTaskModelSelect.value = titleTaskOption.value;
		titleTaskModelSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(aiSettingsStore.getTitleTaskModel()).toEqual({
			configurationId: configuration.id,
			modelId: "gpt-5.4-mini",
		});
		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai-compatible",
			modelId: "gpt-5.5",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
		});

		const updatedTitleTaskModelSelect = root.querySelector<HTMLSelectElement>(
			"[data-ai-title-task-model-select]",
		);
		if (!updatedTitleTaskModelSelect) {
			throw new Error("Expected updated title task model selector to mount");
		}
		updatedTitleTaskModelSelect.value = "";
		updatedTitleTaskModelSelect.dispatchEvent(
			new Event("change", { bubbles: true }),
		);

		expect(aiSettingsStore.getTitleTaskModel()).toBeNull();

		const backAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-settings-page-back]",
		);
		if (!backAction) {
			throw new Error("Expected AI settings back action to mount");
		}
		backAction.click();
		expect(root.querySelector("[data-ai-title-task-model-select]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-page-open=\"advanced\"]")).not.toBeNull();
	});

	it("creates one AI connection with a manually entered default model from the first dialog", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const serviceNameInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="serviceName"]',
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const manualModelInput = root.querySelector<HTMLInputElement>(
			"[data-ai-default-model-manual-input]",
		);
		const addManualModelAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-default-model-manual-add]",
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);

		if (!serviceNameInput || !baseUrlInput || !manualModelInput || !addManualModelAction || !saveConfigAction) {
			throw new Error("Expected default model connection controls to mount");
		}

		serviceNameInput.value = "ICU";
		serviceNameInput.dispatchEvent(new Event("input", { bubbles: true }));
		baseUrlInput.value = "https://rehdasu.cn/v1";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		manualModelInput.value = "gpt-5.5";
		addManualModelAction.click();

		const rerenderedSaveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!rerenderedSaveConfigAction) {
			throw new Error("Expected rerendered save action to mount");
		}
		rerenderedSaveConfigAction.click();

		await vi.waitFor(() =>
			expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
				providerId: "openai-compatible",
				servicePresetId: "custom-openai-compatible",
				modelId: "gpt-5.5",
				apiFormat: "openai-responses",
				baseURL: "https://rehdasu.cn/v1",
			}),
		);

		expect(aiSettingsStore.getConfigurations()).toMatchObject([
			{
				serviceName: "ICU",
				modelId: "gpt-5.5",
				modelIds: [
					"gpt-5.5",
					"gpt-4o-mini",
				],
			},
		]);
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(1);
		expect(root.textContent).toContain("2 个模型");
	});

	it("replaces the edited configuration when editable identity fields change", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			serviceName: "ICU",
			modelId: "gpt-5.4",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
			models: [
				{ id: "gpt-5.4", enabled: true, source: "manual" },
				{ id: "gpt-5.5", enabled: true, source: "manual" },
			],
		});
		const originalConfiguration = aiSettingsStore.getConfigurations()[0];

		if (!originalConfiguration) {
			throw new Error("Expected seeded AI configuration");
		}

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});
		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.click();

		const serviceNameInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="serviceName"]',
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!serviceNameInput || !baseUrlInput || !saveConfigAction) {
			throw new Error("Expected edit connection controls to mount");
		}

		serviceNameInput.value = "ICU Renamed";
		serviceNameInput.dispatchEvent(new Event("input", { bubbles: true }));
		baseUrlInput.value = "https://api.icu.example/v1";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		saveConfigAction.click();

		await vi.waitFor(() => {
			expect(aiSettingsStore.getConfigurations()).toHaveLength(1);
		});

		const [updatedConfiguration] = aiSettingsStore.getConfigurations();
		expect(updatedConfiguration.id).not.toBe(originalConfiguration.id);
		expect(updatedConfiguration.credentialRef).toBe(originalConfiguration.credentialRef);
		expect(withoutCredentialRefs(updatedConfiguration)).toMatchObject({
			serviceName: "ICU Renamed",
			baseURL: "https://api.icu.example/v1",
			modelIds: expect.arrayContaining(["gpt-5.4", "gpt-5.5"]),
		});
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(1);
		expect(root.textContent).toContain("ICU Renamed");
		expect(root.textContent).not.toContain("ICU</h3>");
	});

	it("renders AI settings with mainstream OpenAI defaults", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openAiPanel(root);
		openAiSettingsForm(root);

		const providerSelect = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="providerId"]',
		);
		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);

		if (!providerSelect || !servicePresetSelect || !modelInput || !apiFormatSelect) {
			throw new Error("Expected AI settings controls to mount");
		}

		expect(providerSelect.value).toBe("openai");
		expect(servicePresetSelect.value).toBe("openai");
		expect(Array.from(servicePresetSelect.options).map((option) => option.value)).toContain("opencode-go");
		expect(Array.from(servicePresetSelect.options).map((option) => option.textContent)).toContain("OpenCode Go");
		expect(modelInput.value).toBe("gpt-4o-mini");
		expect(root.querySelector("[data-ai-base-url-field]")).toBeNull();
		expect(apiFormatSelect.value).toBe("ai-sdk-adapter-fallback");
		expect(Array.from(apiFormatSelect.options).map((option) => option.value)).toEqual([
			"ai-sdk-adapter-fallback",
		]);
		expect(apiFormatSelect.disabled).toBe(true);
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("兼容模式");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("此服务商只有一个可用兼容模式。");
		expect(root.textContent).not.toContain("结构化动作建议");
		expect(root.textContent).not.toContain("产品运行时暂未启用");
		expect(root.textContent).toContain("推荐模型：gpt-4o-mini / gpt-4.1-mini");
		expect(root.textContent).toContain("AI 设置只展示本机连接配置");
		expect(root.textContent).toContain("OPENAI_API_KEY");
		expect(root.textContent).toContain("连接名称");
	});

	it("renders generic OpenAI-compatible settings without special supplier defaults", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const providerSelect = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="providerId"]',
		);
		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const defaultModelSelect = root.querySelector<HTMLSelectElement>(
			"[data-ai-default-model-select]",
		);

		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);

		if (!providerSelect || !modelInput || !defaultModelSelect || !apiFormatSelect) {
			throw new Error("Expected OpenAI-compatible AI controls to mount");
		}

		expect(providerSelect.value).toBe("openai-compatible");
		expect(modelInput.value).toBe("gpt-4o-mini");
		expect(apiFormatSelect.value).toBe("openai-responses");
		expect(Array.from(apiFormatSelect.options).map((option) => option.value)).toEqual([
			"openai-responses",
			"openai-chat-completions",
		]);
		expect(apiFormatSelect.disabled).toBe(false);
		expect(root.querySelector("[data-ai-base-url-field]")).not.toBeNull();
		expect(getAiModelOptionValues(root)).toContain("gpt-4o-mini");
		expect(getAiModelOptionValues(root)).toContain("gpt-4.1-mini");
		expect(root.textContent).toContain("自定义 OpenAI 兼容服务 推荐模型");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("切换后会按该兼容模式更新模型推荐和连接诊断。");
		expect(root.textContent).not.toContain("结构化动作建议");
		expect(root.textContent).toContain("OPENAI_COMPATIBLE_API_KEY");
		expect(root.textContent).not.toContain("OPENCODE_API_KEY");
		expect(root.textContent).not.toContain("WeCode");
		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
	});

	it("renders OpenCode Go as a service preset with API root guidance", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: "opencode-go",
			modelId: "deepseek-v4-flash",
			apiFormat: "openai-chat-completions",
			baseURL: "https://opencode.ai/zen/go/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openAiSettingsFormForPreset(root, "opencode-go");

		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);

		expect(servicePresetSelect?.value).toBe("opencode-go");
		expect(baseUrlInput?.value).toBe("https://opencode.ai/zen/go/v1");
		expect(root.textContent).toContain("API 地址");
		expect(root.textContent).toContain("可粘贴服务商给出的 API 地址，保存时会自动规整为根地址；留空会恢复默认地址。");
		expect(root.textContent).toContain("常规模型走 OpenAI Chat Completions");
		expect(root.textContent).toContain("个别模型可在高级模型设置中覆盖兼容模式为 Anthropic Messages");
		expect(root.querySelector('a[href="https://opencode.ai/"]')?.textContent).toContain("查看服务文档");
		expect(
			root.querySelector("[data-ai-api-address-row]")?.textContent,
		).not.toContain("POST /chat/completions");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("POST /chat/completions");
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
		openAiSettingsFormForPreset(root, "gemini");

		const providerSelect = root.querySelector<HTMLInputElement>(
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
		expect(root.querySelector("[data-ai-api-address-row]")).toBeNull();
		expect(
			root.querySelector("[data-ai-settings-basic-section]")?.textContent,
		).not.toContain("Google Gemini 默认 API 地址");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("切换后会按该兼容模式更新模型推荐和连接诊断。");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("使用 Google Gemini 内建默认 API 地址。");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("POST /models/{model}:generateContent");
		expect(root.textContent).not.toContain("结构化动作建议");
		expect(root.textContent).toContain("GOOGLE_GENERATIVE_AI_API_KEY / GEMINI_API_KEY");
	});

	it("discovers remote models when opening the default model selector", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiModelDiscoverer(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					baseURL: input.baseURL,
					apiFormat: "openai-responses",
					endpointPath: "GET /models",
					models: [
						{ id: "remote-alpha", displayName: "Remote Alpha", source: "remote" },
					],
					lastSeenAt: "2026-05-28T00:00:00.000Z",
				});
			},
		});

		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		root.querySelector<HTMLSelectElement>("[data-ai-default-model-select]")
			?.dispatchEvent(new Event("focus"));

		await vi.waitFor(() => {
			expect(getAiModelOptionValues(root)).toContain("remote-alpha");
		});

		root.querySelector<HTMLSelectElement>("[data-ai-default-model-select]")
			?.dispatchEvent(new Event("focus"));
		expect(calls).toHaveLength(1);

		const defaultModelSelect = root.querySelector<HTMLSelectElement>(
			"[data-ai-default-model-select]",
		);
		if (!defaultModelSelect) {
			throw new Error("Expected default model selector to mount");
		}
		defaultModelSelect.value = "remote-alpha";
		defaultModelSelect.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();

		await vi.waitFor(() =>
			expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
				providerId: "openai-compatible",
				servicePresetId: "custom-openai-compatible",
				modelId: "remote-alpha",
				apiFormat: "openai-responses",
			}),
		);
		expect(withoutCredentialRefs(calls)).toEqual([
			expect.objectContaining({
				providerId: "openai-compatible",
				servicePresetId: "custom-openai-compatible",
				modelId: "gpt-4o-mini",
				apiFormat: "openai-responses",
				modelDiscovery: { type: "openai-models" },
			}),
		]);
	});

	it("discovers remote models with the draft API key before saving the connection", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];
		const aiCredentialStore = createMemoryAiCredentialStore();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiCredentialStore,
			aiModelDiscoverer(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					baseURL: input.baseURL,
					apiFormat: "openai-responses",
					endpointPath: "GET /models",
					models: [{ id: "draft-key-model", source: "remote" }],
				});
			},
		});

		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		if (!apiKeyInput) {
			throw new Error("Expected API key input to mount");
		}

		apiKeyInput.value = "draft-discovery-key";
		apiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLSelectElement>("[data-ai-default-model-select]")
			?.dispatchEvent(new Event("focus"));

		await vi.waitFor(() => {
			expect(getAiModelOptionValues(root)).toContain("draft-key-model");
		});

		expect(calls).toEqual([
			expect.objectContaining({
				apiKey: "draft-discovery-key",
			}),
		]);
		expect(JSON.stringify(aiCredentialStore.getSnapshot())).not.toContain("draft-discovery-key");
	});

	it("retries automatic model discovery after the API key changes", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiModelDiscoverer(input) {
				calls.push(input);
				return Promise.resolve({
					ok: false,
					providerId: input.providerId,
					apiFormat: "openai-responses",
					models: [],
					errorKind: "missing-credential",
				});
			},
		});

		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const modelSelect = root.querySelector<HTMLSelectElement>(
			"[data-ai-default-model-select]",
		);
		if (!modelSelect) {
			throw new Error("Expected model select and API key input to mount");
		}

		modelSelect.dispatchEvent(new Event("focus"));
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		await vi.waitFor(() => {
			expect(root.querySelector("[data-ai-default-model-select]")?.textContent).toContain(
				"gpt-4o-mini",
			);
			expect(root.querySelector("[data-ai-model-discovery-refresh]")?.textContent).toContain(
				"刷新模型",
			);
		});

		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		if (!apiKeyInput) {
			throw new Error("Expected rerendered API key input to mount");
		}

		apiKeyInput.value = "retry-discovery-key";
		apiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLSelectElement>("[data-ai-default-model-select]")
			?.dispatchEvent(new Event("focus"));

		await vi.waitFor(() => expect(calls).toHaveLength(2));
		expect(calls[1]).toEqual(expect.objectContaining({
			apiKey: "retry-discovery-key",
		}));
	});

	it("keeps default model selection manual for services without discovery", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiModelDiscoverer(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					apiFormat: "anthropic-messages",
					models: [],
				});
			},
		});

		openAiPanel(root);
		openAiSettingsFormForPreset(root, "anthropic");
		root.querySelector<HTMLSelectElement>("[data-ai-default-model-select]")
			?.dispatchEvent(new Event("focus"));

		expect(calls).toEqual([]);
		expect(getAiModelOptionValues(root)).toEqual([
			"claude-sonnet-4-5",
			"claude-haiku-4-5",
		]);
		expect(root.textContent).toContain("Anthropic models are managed manually for now.");
	});

	it("keeps custom Anthropic API addresses editable and can restore the default", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "anthropic",
			servicePresetId: "anthropic",
			modelId: "claude-sonnet-4-5",
			apiFormat: "anthropic-messages",
			baseURL: "https://anthropic-compatible.example/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.click();

		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!baseUrlInput || !saveConfigAction) {
			throw new Error("Expected custom Anthropic API address controls to mount");
		}

		expect(baseUrlInput.value).toBe("https://anthropic-compatible.example/v1");
		expect(root.textContent).toContain("留空会恢复默认地址");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("默认 API 地址");

		baseUrlInput.value = "";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		saveConfigAction.click();

		await vi.waitFor(() =>
			expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
				providerId: "anthropic",
				servicePresetId: "anthropic",
				apiFormat: "anthropic-messages",
				modelId: "claude-sonnet-4-5",
				baseURL: "https://api.anthropic.com/v1",
			}),
		);
	});

	it("shows basic emotion feedback while hiding structured action details for unverified SDK fallback routes", () => {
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
		openAiSettingsFormForPreset(root, "gemini");

		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("切换后会按该兼容模式更新模型推荐和连接诊断。");
		expect(
			root.querySelector("[data-ai-configuration-card]")?.textContent,
		).toContain("基础表情反馈可用");
		expect(root.textContent).not.toContain("结构化动作建议");
	});

	it("keeps capable SDK fallback action-route details out of the user-facing settings", () => {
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
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("此服务商只有一个可用兼容模式。");
		expect(root.textContent).toContain("基础表情反馈可用");
		expect(root.textContent).not.toContain("结构化动作建议");
		expect(root.querySelector("[data-ai-action-capability-warning]")).toBeNull();
	});

	it("marks saved configurations with basic emotion feedback before activation", () => {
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

		expect(textOnlyCard?.textContent).toContain("基础表情反馈可用");
		expect(textOnlyCard?.textContent).not.toContain("结构化动作建议");
		expect(textOnlyCard?.textContent).not.toContain("emoji");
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

		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);

		if (!servicePresetSelect || !apiFormatSelect) {
			throw new Error("Expected AI provider and request format controls to mount");
		}

		expect(apiFormatSelect.value).toBe("ai-sdk-adapter-fallback");

		servicePresetSelect.value = "anthropic";
		servicePresetSelect.dispatchEvent(new Event("change", { bubbles: true }));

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

		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);
		if (!servicePresetSelect || !apiFormatSelect) {
			throw new Error("Expected AI request format control to mount");
		}

		servicePresetSelect.value = "custom-openai-compatible";
		servicePresetSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(root.textContent).toContain("自定义 OpenAI 兼容服务 推荐模型");
		expect(getAiModelOptionValues(root)).toEqual(["gpt-4o-mini", "gpt-4.1-mini", "local-model"]);

		const rerenderedApiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);
		if (!rerenderedApiFormatSelect) {
			throw new Error("Expected rerendered AI request format control to mount");
		}
		rerenderedApiFormatSelect.value = "openai-chat-completions";
		rerenderedApiFormatSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(root.textContent).toContain("自定义 OpenAI 兼容服务 推荐模型");
		expect(getAiModelOptionValues(root)).toEqual([
			"gpt-4o-mini",
			"gpt-4.1-mini",
			"local-model",
		]);
	});

	it("saves OpenAI settings, clears the key input, and reports success", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const aiConnectionTester = vi.fn();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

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
			throw new Error("Expected OpenAI save controls to mount");
		}

		modelInput.value = "gpt-4.1-mini";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		apiKeyInput.value = "openai-test-key";
		saveConfigAction.click();

		await vi.waitFor(() =>
			expect(aiCredentialStore.getCredential(aiSettingsStore.getSnapshot().credentialRef ?? "openai", "openai")).toBe(
				"openai-test-key",
			),
		);
		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai",
			servicePresetId: "openai",
			apiFormat: "ai-sdk-adapter-fallback",
			modelId: "gpt-4.1-mini",
		});
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		expect(
			root.querySelector("[data-ai-configuration-card]")?.textContent,
		).toContain("Key 已保存");
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(
			1,
		);
		expect(root.textContent).toContain("gpt-4.1-mini");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "AI 配置已保存",
			message: "已更新默认 provider、模型和本机 key 状态。",
			tone: "success",
		});
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain(
			"openai-test-key",
		);
		expect(aiConnectionTester).not.toHaveBeenCalled();
	});

	it("explains why test-and-save is disabled in the connection form", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const modelInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="modelId"]',
		);
		const testSaveAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-test-save]",
		);
		const disabledReason = root.querySelector<HTMLElement>(
			"[data-ai-test-save-disabled-reason]",
		);

		if (!apiKeyInput || !baseUrlInput || !modelInput || !testSaveAction || !disabledReason) {
			throw new Error("Expected test-and-save controls to mount");
		}

		expect(testSaveAction.disabled).toBe(true);
		expect(disabledReason.textContent).toContain("缺少 API Key");
		expect(root.querySelector('[data-ai-field-feedback="credential"]')?.textContent).toContain("缺少 API Key");

		apiKeyInput.value = "openai-compatible-key";
		apiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		expect(testSaveAction.disabled).toBe(true);
		expect(disabledReason.textContent).toContain("缺少 API 地址");
		expect(root.querySelector('[data-ai-field-feedback="baseURL"]')?.textContent).toContain("缺少 API 地址");

		baseUrlInput.value = "https://api.example.com/v1";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		expect(testSaveAction.disabled).toBe(false);

		modelInput.value = "";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		expect(testSaveAction.disabled).toBe(true);
		expect(disabledReason.textContent).toContain("需要选择或输入默认模型");
		expect(root.querySelector('[data-ai-field-feedback="modelId"]')?.textContent).toContain("需要选择或输入默认模型");
	});

	it("allows testing and saving a local Ollama connection without an API key", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					modelId: input.modelId,
					apiFormat: "openai-chat-completions",
					endpointKind: "chat-completions",
					credentialSource: "not-required",
				});
			},
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "ollama");

		const testSaveAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-test-save]",
		);
		if (!testSaveAction) {
			throw new Error("Expected Ollama test-and-save control to mount");
		}

		expect(root.querySelector("[data-ai-credential-input]")).toBeNull();
		expect(root.textContent).toContain("无需 API 密钥");
		expect(testSaveAction.disabled).toBe(false);
		testSaveAction.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		});

		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai-compatible",
			servicePresetId: "ollama",
			modelId: "llama3.2",
			apiFormat: "openai-chat-completions",
			baseURL: "http://localhost:11434/v1",
		});
		expect(withoutCredentialRefs(calls)).toEqual([
			expect.objectContaining({
				providerId: "openai-compatible",
				servicePresetId: "ollama",
				modelId: "llama3.2",
				apiFormat: "openai-chat-completions",
				baseURL: "http://localhost:11434/v1",
				credentialPolicy: "none",
			}),
		]);
		expect(JSON.stringify(aiCredentialStore.getSnapshot())).toBe("{}");
	});

	it("tests and saves a connection, closing the form only after a successful diagnostic", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					modelId: input.modelId,
					apiFormat: "openai-responses",
					endpointKind: "responses",
					credentialSource: "stored",
					statusCode: 200,
				});
			},
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const testSaveAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-test-save]",
		);
		if (!apiKeyInput || !baseUrlInput || !testSaveAction) {
			throw new Error("Expected test-and-save controls to mount");
		}

		apiKeyInput.value = "openai-compatible-key";
		apiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		baseUrlInput.value = "https://api.example.com/v1";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		testSaveAction.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		});

		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			modelId: "gpt-4o-mini",
			apiFormat: "openai-responses",
			baseURL: "https://api.example.com/v1",
		});
		expect(
			aiCredentialStore.getCredential(
				aiSettingsStore.getSnapshot().credentialRef ?? "openai-compatible",
				"openai-compatible",
			),
		).toBe("openai-compatible-key");
		expect(withoutCredentialRefs(calls)).toEqual([
			expect.objectContaining({
				providerId: "openai-compatible",
				servicePresetId: "custom-openai-compatible",
				modelId: "gpt-4o-mini",
				apiFormat: "openai-responses",
				baseURL: "https://api.example.com/v1",
				models: expect.any(Array),
			}),
		]);
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(1);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "AI 连接已测试并保存",
			message: "默认连接测试成功，可以开始使用。",
			tone: "success",
		});
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain("openai-compatible-key");
	});

	it("keeps the form open and maps failed test diagnostics to the relevant field", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester(input) {
				return Promise.resolve({
					ok: false,
					providerId: input.providerId,
					modelId: input.modelId,
					baseURL: "https://api.example.com/v1?api_key=secret",
					apiFormat: "openai-responses",
					endpointKind: "responses",
					credentialSource: "stored",
					statusCode: 401,
					errorKind: "invalid-credential",
				});
			},
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const testSaveAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-test-save]",
		);
		if (!apiKeyInput || !baseUrlInput || !testSaveAction) {
			throw new Error("Expected failed diagnostic controls to mount");
		}

		apiKeyInput.value = "bad-key";
		apiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		baseUrlInput.value = "https://api.example.com/v1";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		testSaveAction.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
			expect(root.querySelector('[data-ai-field-feedback="credential"]')?.textContent).toContain(
				"Key 被服务商拒绝",
			);
		});
		expect(root.textContent).not.toContain("secret");
		expect(root.textContent).not.toContain("bad-key");
		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			modelId: "gpt-4o-mini",
			apiFormat: "openai-responses",
			baseURL: "https://api.example.com/v1",
		});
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

		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		if (!servicePresetSelect) {
			throw new Error("Expected AI service preset select to mount");
		}
		servicePresetSelect.value = "custom-openai-compatible";
		servicePresetSelect.dispatchEvent(new Event("change", { bubbles: true }));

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
			expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
				providerId: "openai-compatible",
				servicePresetId: "custom-openai-compatible",
				modelId: "local-model",
				apiFormat: "openai-chat-completions",
				baseURL: "http://localhost:11434/v1",
			}),
		);
		expect(root.textContent).not.toContain("OpenAI Chat Completions");
		openAdvancedPanel(root);
		expect(root.textContent).toContain("OpenAI Chat Completions");
	});

	it("normalizes pasted OpenCode Go endpoint URLs to the API root path", async () => {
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

		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		if (!servicePresetSelect) {
			throw new Error("Expected AI service preset select to mount");
		}
		servicePresetSelect.value = "opencode-go";
		servicePresetSelect.dispatchEvent(new Event("change", { bubbles: true }));

		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!baseUrlInput || !saveConfigAction) {
			throw new Error("Expected OpenCode Go base URL controls to mount");
		}

		baseUrlInput.value = "https://opencode.ai/zen/go/v1/chat/completions";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		saveConfigAction.click();

		await vi.waitFor(() =>
			expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
				providerId: "openai-compatible",
				servicePresetId: "opencode-go",
				modelId: "deepseek-v4-flash",
				apiFormat: "openai-chat-completions",
				baseURL: "https://opencode.ai/zen/go/v1",
			}),
		);
		expect(root.textContent).not.toContain("https://opencode.ai/zen/go/v1");
		openAdvancedPanel(root);
		expect(root.textContent).toContain("https://opencode.ai/zen/go/v1");
		expect(root.textContent).not.toContain("https://opencode.ai/zen/go/v1/chat/completions");
	});

	it("reports OpenAI credential persistence failures without leaking the key", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const setCredential = vi.fn(async () => {
			throw new Error("raw provider body with openai-failing-key");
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
			throw new Error("Expected OpenAI save controls to mount");
		}

		modelInput.value = "gpt-4.1-mini";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		apiKeyInput.value = "openai-failing-key";
		saveConfigAction.click();

		await vi.waitFor(() => {
			expect(toastControllerShowMock).toHaveBeenCalledWith({
				title: "AI 配置保存失败",
				message: "本机 key 暂时无法写入，请检查凭据存储权限后重试。",
			});
		});
		expect(setCredential).toHaveBeenCalledWith(
			expect.stringMatching(/^ai-connection:/),
			"openai-failing-key",
		);
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({
				title: "AI 配置已保存",
			}),
		);
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain(
			"openai-failing-key",
		);
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain(
			"raw provider body",
		);
	});

	it("does not render model-list refresh status for built-in providers", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
		expect(root.textContent).not.toContain(
			"获取失败或列表为空，已使用内置推荐模型",
		);
		expect(root.textContent).not.toContain("正在获取 OpenCode Go 模型列表");
		expect(getAiModelOptionValues(root)).toEqual([
			"gpt-4o-mini",
			"gpt-4.1-mini",
		]);
	});

	it("uses static OpenAI-compatible recommendations when toggling away and back", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openAiPanel(root);
		openAiSettingsForm(root);

		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		if (!servicePresetSelect) {
			throw new Error("Expected AI service preset select to mount");
		}

		servicePresetSelect.value = "custom-openai-compatible";
		servicePresetSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(getAiModelOptionValues(root)).toContain("gpt-4.1-mini");

		const anthropicServicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		if (!anthropicServicePresetSelect) {
			throw new Error("Expected rerendered AI service preset select to mount");
		}

		anthropicServicePresetSelect.value = "anthropic";
		anthropicServicePresetSelect.dispatchEvent(new Event("change", { bubbles: true }));
		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();

		const compatibleServicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		if (!compatibleServicePresetSelect) {
			throw new Error("Expected rerendered AI service preset select to mount");
		}

		compatibleServicePresetSelect.value = "custom-openai-compatible";
		compatibleServicePresetSelect.dispatchEvent(
			new Event("change", { bubbles: true }),
		);

		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
		expect(getAiModelOptionValues(root)).toEqual([
			"gpt-4o-mini",
			"gpt-4.1-mini",
			"local-model",
		]);
	});

	it("does not persist provider settings or credentials when showing static model recommendations", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
		});
		const aiCredentialStore = createMemoryAiCredentialStore({
			"openai-compatible": "stored-compatible-key",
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

		expect(getAiModelOptionValues(root)).toContain("gpt-4.1-mini");
		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual(withoutCredentialRefs(initialSnapshot));
		expect(withoutCredentialRefs(aiSettingsStore.getConfigurations())).toEqual(
			withoutCredentialRefs(initialConfigurations),
		);
		expect(aiCredentialStore.getCredential("openai-compatible")).toBe(
			"stored-compatible-key",
		);
		expect(storage.getItem(AI_SETTINGS_KEY)).toBeNull();
	});

	it("escapes custom model ids when saved settings rerender in AI settings", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const maliciousModelId = '</span><img data-ai-model-xss src="x" />';
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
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

		expect(root.querySelector("[data-ai-model-xss]")).toBeNull();
		expect(
			root.querySelector('[data-console-panel="ai"]')?.textContent,
		).toContain(maliciousModelId);
	});

	it("activates, tests, and deletes saved AI configurations from the configuration list", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
			baseURL: "https://api.example.com/v1",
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

		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
			baseURL: "https://api.anthropic.com/v1",
		});
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-summary]")).toBeNull();
		expect(
			findConfigurationCard()?.dataset.aiConfigurationActive,
		).toBe("true");
		expect(
			root.querySelector("[data-ai-configuration-card]")?.getAttribute(
				"data-ai-configuration-card",
			),
		).toBe(anthropicConfig.id);
		const deactivateAction = findConfigurationAction(
			"data-ai-configuration-deactivate",
		);
		if (!deactivateAction) {
			throw new Error("Expected AI configuration deactivate action to mount");
		}
		expect(deactivateAction.textContent).toContain("停止使用");
		expect(findConfigurationCard()?.textContent).toContain("使用中");

		deactivateAction.click();

		expect(aiSettingsStore.getActiveConfigurationId()).toBeNull();
		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai",
			modelId: "gpt-4o-mini",
		});
		expect(
			findConfigurationCard()?.dataset.aiConfigurationActive,
		).toBe("false");
		expect(findConfigurationCard()?.textContent).toContain("未使用");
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
			expect(calls).toHaveLength(1);
		});
		expect(root.querySelector("[data-ai-connection-diagnostic]")).toBeNull();

		expect(withoutCredentialRefs(calls)).toEqual([
			expect.objectContaining({
				providerId: "anthropic",
				modelId: "claude-sonnet-4-5",
				apiFormat: undefined,
				baseURL: "https://api.anthropic.com/v1",
				models: expect.any(Array),
			}),
		]);
		openAdvancedPanel(root);
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("Anthropic Messages");
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("POST /messages");
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("基础表情反馈可用");
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).not.toContain("结构化动作建议");
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("z-pet-local-file");
		expect(
			root.querySelector("[data-ai-connection-diagnostic]")?.textContent,
		).toContain("https://api.anthropic.com/v1");
		expect(root.textContent).not.toContain("secret");

		const copyDiagnosticAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-connection-diagnostic-copy]",
		);
		if (!copyDiagnosticAction) {
			throw new Error("Expected redacted diagnostic copy action to mount");
		}
		copyDiagnosticAction.click();

		await vi.waitFor(() => {
			expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"ok": true'));
		});
		const copiedDiagnostic = JSON.parse(writeText.mock.calls[0]?.[0] as string);
		expect(copiedDiagnostic).toMatchObject({
			ok: true,
			provider: "anthropic",
			model: "claude-sonnet-4-5",
			compatibilityMode: "Anthropic Messages",
			endpoint: "POST /messages",
			baseURL: "https://api.anthropic.com/v1",
			credential: "z-pet-local-file",
			httpStatus: 200,
			errorKind: null,
			petCapabilities: {
				basicEmotionFeedback: true,
			},
		});
		expect(copiedDiagnostic.petCapabilities).not.toHaveProperty("structuredActionSuggestions");
		expect(writeText.mock.calls[0]?.[0]).not.toContain("secret");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "诊断已复制",
			message: "已复制脱敏后的连接诊断。",
			tone: "success",
		});

		openAiPanel(root);
		findConfigurationAction("data-ai-configuration-delete")?.click();
		expect(root.textContent).not.toContain("claude-sonnet-4-5");
	});

	it("copies a redacted chat action diagnostic from the AI settings panel", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const writeText = vi.fn<(text: string) => Promise<void>>(() =>
			Promise.resolve(),
		);
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		defaultAiChatTraceStore.clear();
		defaultAiChatTraceStore.append({
			traceId: "chat:conversation-1:message-1",
			sourceWindow: "chat",
			step: "event-emit",
			conversationId: "conversation-1",
			messageId: "message-1",
			result: "ok",
			payloadSummary: {
				actionToken: "feedback-thinking",
				apiKey: "sk-secret-value",
			},
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openAiPanel(root);
		expect(root.querySelector("[data-ai-chat-action-diagnostic]")).toBeNull();
		openAdvancedPanel(root);

		const diagnostic = root.querySelector<HTMLElement>(
			"[data-ai-chat-action-diagnostic]",
		);
		expect(diagnostic?.textContent).toContain("聊天动作诊断");
		expect(diagnostic?.textContent).toContain("feedback-thinking");
		expect(diagnostic?.textContent).toContain("可用");
		expect(diagnostic?.textContent).not.toContain("sk-secret-value");

		const copyAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-chat-action-diagnostic-copy]",
		);
		if (!copyAction) {
			throw new Error("Expected chat action diagnostic copy action to mount");
		}
		copyAction.click();

		await vi.waitFor(() => {
			expect(writeText).toHaveBeenCalledWith(
				expect.stringContaining('"kind": "ai-chat-action-diagnostic"'),
			);
		});
		const copiedDiagnostic = JSON.parse(writeText.mock.calls[0]?.[0] as string);

		expect(copiedDiagnostic).toMatchObject({
			kind: "ai-chat-action-diagnostic",
			appSurface: "console-ai-settings",
			appMode: "console",
			runtimeProjection: {
				hasFeedbackThinkingAction: true,
			},
		});
		expect(copiedDiagnostic.trace.events[0].payloadSummary.actionToken).toBe(
			"feedback-thinking",
		);
		expect(copiedDiagnostic.trace.events[0].payloadSummary.apiKey).toBe(
			"[redacted]",
		);
		expect(writeText.mock.calls[0]?.[0]).not.toContain("sk-secret-value");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "诊断已复制",
			message: "已复制脱敏后的聊天动作诊断。",
			tone: "success",
		});
	});

	it("shows and copies the recent AI chat failure diagnostic", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const writeText = vi.fn<(text: string) => Promise<void>>(() =>
			Promise.resolve(),
		);
		vi.stubGlobal("navigator", { clipboard: { writeText } });

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiFailureDiagnosticsProvider: async () => [
				{
					errorCode: "model-unavailable",
					providerId: "openai-compatible",
					modelId: "openai/gpt-5.5",
					apiFormat: "openai-responses",
					endpointKind: "responses",
					baseURLOrigin: "https://api.example.com/v1",
					credentialSource: "z-pet-local-file",
					statusCode: 404,
					failureStage: "chat-request",
					count: 2,
					latestCreatedAt: "2026-06-02T01:02:03.000Z",
				},
			],
		});

		openAiPanel(root);
		expect(root.querySelector("[data-ai-chat-failure-diagnostic]")).toBeNull();
		openAdvancedPanel(root);

		await vi.waitFor(() => {
			expect(
				root.querySelector("[data-ai-chat-failure-diagnostic]")?.textContent,
			).toContain("最近聊天失败诊断：模型不可用");
		});

		const diagnostic = root.querySelector<HTMLElement>(
			"[data-ai-chat-failure-diagnostic]",
		);
		expect(diagnostic?.textContent).toContain("openai-compatible");
		expect(diagnostic?.textContent).toContain("responses");
		expect(diagnostic?.textContent).toContain("404");
		expect(diagnostic?.textContent).not.toContain("sk-secret-value");

		const copyAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-chat-failure-diagnostic-copy]",
		);
		if (!copyAction) {
			throw new Error("Expected chat failure diagnostic copy action to mount");
		}
		copyAction.click();

		await vi.waitFor(() => {
			expect(writeText).toHaveBeenCalledWith(
				expect.stringContaining('"kind": "ai-chat-failure-diagnostic"'),
			);
		});
		const copiedDiagnostic = JSON.parse(writeText.mock.calls[0]?.[0] as string);

		expect(copiedDiagnostic).toMatchObject({
			kind: "ai-chat-failure-diagnostic",
			errorCode: "model-unavailable",
			baseURLOrigin: "https://api.example.com/v1",
			httpStatus: 404,
			failureStage: "chat-request",
		});
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "诊断已复制",
			message: "已复制最近聊天失败诊断。",
			tone: "success",
		});
	});

	it("shows an empty or compatibility state for recent AI chat failures", async () => {
		const emptyRoot = document.createElement("div");
		mountPetConsoleApp(emptyRoot, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			aiFailureDiagnosticsProvider: async () => [],
		});
		openAiPanel(emptyRoot);
		expect(emptyRoot.querySelector("[data-ai-chat-failure-diagnostic]")).toBeNull();
		openAdvancedPanel(emptyRoot);

		await vi.waitFor(() => {
			expect(
				emptyRoot.querySelector("[data-ai-chat-failure-diagnostic]")?.textContent,
			).toContain("暂无聊天失败诊断");
		});

		const partialRoot = document.createElement("div");
		mountPetConsoleApp(partialRoot, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			aiFailureDiagnosticsProvider: async () => [
				{
					errorCode: "provider-unavailable",
					count: 1,
					latestCreatedAt: "2026-06-02T01:02:03.000Z",
				},
			],
		});
		openAiPanel(partialRoot);
		expect(partialRoot.querySelector("[data-ai-chat-failure-diagnostic]")).toBeNull();
		openAdvancedPanel(partialRoot);

		await vi.waitFor(() => {
			expect(
				partialRoot.querySelector("[data-ai-chat-failure-diagnostic]")?.textContent,
			).toContain("缺少详细诊断");
		});
	});

	it("renders failed connection diagnostics as user-facing summaries with redacted copy", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
			baseURL: "https://api.example.com/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiConnectionTester(input) {
				return Promise.resolve({
					ok: false,
					providerId: input.providerId,
					modelId: input.modelId,
					baseURL: "https://api.example.com/v1?api_key=secret",
					apiFormat: "openai-responses",
					endpointKind: "responses",
					credentialSource: "stored",
					statusCode: 401,
					errorKind: "invalid-credential",
				});
			},
		});

		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")?.click();

		await vi.waitFor(() => {
			expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")?.disabled).toBe(false);
		});
		expect(root.querySelector("[data-ai-connection-diagnostic]")).toBeNull();
		openAdvancedPanel(root);

		const diagnostic = root.querySelector("[data-ai-connection-diagnostic]");
		expect(diagnostic?.textContent).toContain("请检查 API Key 是否正确，或重新生成后保存。");
		expect(diagnostic?.textContent).toContain("基础表情反馈可用");
		expect(diagnostic?.textContent).not.toContain("结构化动作建议");
		expect(diagnostic?.textContent).toContain("HTTP");
		expect(diagnostic?.textContent).toContain("401");
		expect(root.textContent).not.toContain("secret");

		root.querySelector<HTMLButtonElement>("[data-ai-connection-diagnostic-copy]")?.click();

		await vi.waitFor(() => {
			expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"errorKind": "invalid-credential"'));
		});
		const copiedDiagnostic = JSON.parse(writeText.mock.calls[0]?.[0] as string);
		expect(copiedDiagnostic).toMatchObject({
			ok: false,
			provider: "openai-compatible",
			model: "gpt-4o-mini",
			compatibilityMode: "OpenAI Responses",
			endpoint: "POST /responses",
			baseURL: "https://api.example.com/v1",
			credential: "stored",
			httpStatus: 401,
			errorKind: "invalid-credential",
		});
		expect(writeText.mock.calls[0]?.[0]).not.toContain("secret");
	});

	it("refreshes remote models in model management and preserves manual models", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "manual-model",
			modelIds: ["manual-model"],
			baseURL: "https://api.example.com/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiModelDiscoverer(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					baseURL: "https://api.example.com",
					apiFormat: "openai-responses",
					endpointPath: "GET /models",
					models: [
						{ id: "remote-alpha", displayName: "Remote Alpha", source: "remote" },
						{ id: "manual-model", source: "remote" },
					],
					lastSeenAt: "2026-05-18T00:00:00.000Z",
					statusCode: 200,
				});
			},
		});

		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-add-model]")?.click();

		const refreshAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-model-discovery-refresh]",
		);
		if (!refreshAction) {
			throw new Error("Expected model discovery refresh action to mount");
		}

		refreshAction.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
				"Remote Alpha",
			);
		});

		expect(withoutCredentialRefs(calls)).toEqual([
			expect.objectContaining({
				providerId: "openai-compatible",
				modelId: "manual-model",
				apiFormat: "openai-responses",
				baseURL: "https://api.example.com/v1",
				modelDiscovery: { type: "openai-models" },
			}),
		]);
		expect(
			Array.from(root.querySelectorAll("[data-ai-model-list-item]")).map((item) =>
				item.getAttribute("data-ai-model-list-item"),
			),
		).toEqual(["manual-model", "remote-alpha"]);
		expect(root.querySelector("[data-ai-model-metadata]")?.textContent).toContain("远端");

		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();

		await vi.waitFor(() =>
			expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
				providerId: "openai-compatible",
				modelId: "manual-model",
				apiFormat: "openai-responses",
				baseURL: "https://api.example.com/v1",
			}),
		);
		expect(withoutCredentialRefs(aiSettingsStore.getConfigurations()[0])).toMatchObject({
			modelIds: ["manual-model", "remote-alpha"],
			models: [
				{
					id: "manual-model",
					enabled: true,
					source: "remote",
					lastSeenAt: "2026-05-18T00:00:00.000Z",
				},
				{
					id: "remote-alpha",
					displayName: "Remote Alpha",
					enabled: true,
					source: "remote",
					lastSeenAt: "2026-05-18T00:00:00.000Z",
				},
			],
		});
	});

	it("keeps per-model compatibility overrides in advanced model settings", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: "opencode-go",
			modelId: "deepseek-v4-flash",
			modelIds: ["deepseek-v4-flash", "glm-5"],
			apiFormat: "openai-chat-completions",
			baseURL: "https://opencode.ai/zen/go/v1",
			models: [
				{
					id: "deepseek-v4-flash",
					enabled: true,
					source: "recommended",
				},
				{
					id: "glm-5",
					enabled: true,
					source: "manual",
					supportsToolCalls: true,
					supportsVision: true,
				},
			],
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-add-model]")?.click();

		const modelItem = root.querySelector<HTMLElement>(
			'[data-ai-model-list-item="glm-5"]',
		);
		const apiFormatSelect = modelItem?.querySelector<HTMLSelectElement>(
			"[data-ai-model-list-api-format]",
		);

		if (!modelItem || !apiFormatSelect) {
			throw new Error("Expected advanced model compatibility controls to mount");
		}

		expect(modelItem.textContent).toContain("高级模型设置");
		expect(modelItem.textContent).toContain("文本");
		expect(modelItem.textContent).toContain("视觉");
		expect(modelItem.textContent).toContain("基础表情");
		expect(modelItem.textContent).not.toContain("结构化动作");
		expect(apiFormatSelect.closest(".pet-ai-config-model-item__actions")).toBeNull();
		expect(apiFormatSelect.value).toBe("");

		apiFormatSelect.value = "anthropic-messages";
		apiFormatSelect.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();

		await vi.waitFor(() =>
			expect(withoutCredentialRefs(aiSettingsStore.getConfigurations()[0])).toMatchObject({
				models: expect.arrayContaining([
					expect.objectContaining({
						id: "glm-5",
						apiFormat: "anthropic-messages",
					}),
				]),
			}),
		);
	});

	it("passes the OpenCode Go model discovery strategy when refreshing remote models", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: "opencode-go",
			modelId: "deepseek-v4-flash",
			apiFormat: "openai-chat-completions",
			baseURL: "https://opencode.ai/zen/go/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiModelDiscoverer(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					baseURL: "https://opencode.ai",
					apiFormat: "openai-chat-completions",
					endpointPath: "GET /models",
					models: [{ id: "glm-5", source: "remote" }],
					lastSeenAt: "2026-05-18T00:00:00.000Z",
					statusCode: 200,
				});
			},
		});

		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-add-model]")?.click();
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
				"Endpoint：GET /models",
			);
		});

		expect(withoutCredentialRefs(calls)).toEqual([
			expect.objectContaining({
				providerId: "openai-compatible",
				servicePresetId: "opencode-go",
				modelId: "deepseek-v4-flash",
				apiFormat: "openai-chat-completions",
				baseURL: "https://opencode.ai/zen/go/v1",
				modelDiscovery: { type: "openai-models" },
			}),
		]);
	});

	it("shows manual model management for services without model discovery", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "anthropic",
			servicePresetId: "anthropic",
			modelId: "claude-sonnet-4-5",
			apiFormat: "anthropic-messages",
			baseURL: "https://api.anthropic.com/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiModelDiscoverer(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					apiFormat: "anthropic-messages",
					models: [],
				});
			},
		});

		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-add-model]")?.click();

		const refreshAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-model-discovery-refresh]",
		);
		expect(refreshAction?.disabled).toBe(true);
		expect(refreshAction?.textContent).toContain("手动管理");
		expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
			"Anthropic models are managed manually for now.",
		);

		refreshAction?.click();
		expect(calls).toEqual([]);
	});

	it("preserves the AI configuration dialog scroll position when toggling model checkboxes", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "manual-model",
			modelIds: ["manual-model"],
			baseURL: "https://api.example.com/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiModelDiscoverer(input) {
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					baseURL: "https://api.example.com",
					apiFormat: "openai-responses",
					models: [
						{ id: "remote-alpha", displayName: "Remote Alpha", source: "remote" },
					],
					lastSeenAt: "2026-05-18T00:00:00.000Z",
					statusCode: 200,
				});
			},
		});

		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-add-model]")?.click();
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
				"Remote Alpha",
			);
		});

		const dialogBody = root.querySelector<HTMLElement>(
			"[data-ai-settings-dialog] .pet-ai-config-dialog__body",
		);
		const remoteModel = root.querySelector<HTMLInputElement>(
			'[data-ai-discovered-model="remote-alpha"]',
		);

		if (!dialogBody || !remoteModel) {
			throw new Error("Expected remote model controls to mount");
		}

		dialogBody.scrollTop = 320;
		dialogBody.scrollLeft = 8;
		remoteModel.checked = false;
		remoteModel.dispatchEvent(new Event("change", { bubbles: true }));

		const updatedDialogBody = root.querySelector<HTMLElement>(
			"[data-ai-settings-dialog] .pet-ai-config-dialog__body",
		);

		expect(updatedDialogBody).not.toBe(dialogBody);
		expect(updatedDialogBody?.scrollTop).toBe(320);
		expect(updatedDialogBody?.scrollLeft).toBe(8);
		expect(
			root.querySelector<HTMLInputElement>(
				'[data-ai-discovered-model="remote-alpha"]',
			)?.checked,
		).toBe(false);
	});

	it("keeps saved models when remote model discovery fails", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "manual-model",
			modelIds: ["manual-model"],
			baseURL: "https://api.example.com/v1",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiModelDiscoverer(input) {
				return Promise.resolve({
					ok: false,
					providerId: input.providerId,
					baseURL: "https://api.example.com",
					apiFormat: "openai-responses",
					endpointPath: "GET /models",
					models: [],
					errorKind: "invalid-credential",
					statusCode: 401,
				});
			},
		});

		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-add-model]")?.click();
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
				"刷新失败，已有模型和手动模型会保留。",
			);
		});
		expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
			"Error kind：invalid-credential",
		);
		expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
			"Endpoint：GET /models",
		);

		expect(
			Array.from(root.querySelectorAll("[data-ai-model-list-item]")).map((item) =>
				item.getAttribute("data-ai-model-list-item"),
			),
		).toEqual(["manual-model"]);
	});
});
