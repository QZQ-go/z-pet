// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
	createMemoryAiCredentialStore,
	type AiCredentialStore,
} from "../ai/ai-credential-store";
import { AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY } from "../ai/ai-first-run-setup-persistence";
import {
	AI_SETTINGS_KEY,
	createMemoryAiSettingsStore,
} from "../ai/ai-settings-store";
import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import { defaultAiChatTraceStore } from "../chat/pet-chat-observability";
import { mountPetConsoleApp } from "./app";
import type { PetConsoleToastOptions } from "./pet-console-toast";
import { createTrackedMountRegistry } from "../test-mount-registry";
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

const { createPetConsoleToastControllerMock, toastControllerShowMock, openPetChatWindowMock, openExternalUrlMock } =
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
			openPetChatWindowMock: vi.fn(() => Promise.resolve()),
			openExternalUrlMock: vi.fn(() => Promise.resolve()),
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
			// ZP-2026-0088：discovery 记录属于模型目录 metadata，同样不计入快照形状断言。
			if (key !== "credentialRef" && key !== "models" && key !== "discovery" && key !== "modelDiscovery") {
				next[key] = withoutSnapshotModelMetadata(item);
			}
		}

		return next as T;
	}

	return value;
}

function openSavedModelAdder(root: HTMLElement): void {
	root.querySelector<HTMLButtonElement>("[data-ai-configuration-add-model]")?.click();
	root.querySelector<HTMLButtonElement>("[data-ai-model-add]:not([hidden])")?.click();
}

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

// Connection entries pass their identity; tests isolate native window creation.
vi.mock("../shell/pet-chat-window", () => ({
	openPetChatWindow: openPetChatWindowMock,
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
	openUrl: openExternalUrlMock,
	revealItemInDir: vi.fn(),
}));

const consoleMounts = createTrackedMountRegistry();

/**
 * ZP-2026-0160：UI 异步落定等待。本套件多数断言条件在几次 macrotask 轮转内
 * 成立（点击 → 异步持久化 → 重渲染），先按任务轮转推进并在每轮后检查条件，
 * 避免固定 50ms 轮询间隔的纯睡眠（profile：63 次 waitFor 共 2.6s，53 次各睡
 * 一个整周期）；超过轮转上限的慢路径回退 vi.waitFor，断言语义不变。
 */
async function waitForUi(callback: () => void): Promise<void> {
	for (let turn = 0; turn < 20; turn += 1) {
		if (turn > 0) {
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
		}
		try {
			await callback();
			return;
		} catch {
			// 条件未满足，继续下一轮任务轮转。
		}
	}
	await vi.waitFor(callback);
}

/**
 * 登记式 mount 包装（ZP-2026-0160）：登记每次 mount 的 cleanup，afterEach 兜底
 * 逆序释放；返回的清理函数保持 `() => void` 接口，手动调用后不重复执行。
 */
async function mountApp(
	root: HTMLElement,
	options: Parameters<typeof mountPetConsoleApp>[1],
) {
	const cleanup = await mountPetConsoleApp(root, options);
	return consoleMounts.track(cleanup);
}

describe("ai-settings-panel", () => {
	afterEach(() => {
		// ZP-2026-0160：先逆序释放本用例登记的全部 mount 实例，再恢复 mocks/globals，
		// 避免全局 listener、订阅与主题句柄跨用例保留旧 root。
		consoleMounts.releaseAll();
		defaultAiChatTraceStore.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		openPetChatWindowMock.mockClear();
		openExternalUrlMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("routes first-run setup directly to adding a model and remembers cancellation", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=ai&aiSetup=first-run");

		const cleanup = await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(root.querySelector("[data-ai-first-run-setup]")).toBeNull();
		expect(root.querySelector("[data-ai-service-preset-chooser]")).not.toBeNull();
		root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")?.click();
		expect(root.querySelector("[data-ai-service-preset-chooser]")).toBeNull();
		expect(JSON.parse(storage.getItem(AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY) ?? "{}").status).toBe("deferred");

		cleanup();
		root.replaceChildren();
		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=ai");
		const secondCleanup = await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		expect(root.querySelector("[data-ai-first-run-setup]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		expect(root.querySelector('[data-ai-settings-form-open="create"]')).not.toBeNull();
		secondCleanup();
	});

	it("lets an explicit first-run entry add to an empty saved service without reopening for a configured pool", async () => {
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();
		const emptyService = aiSettingsStore.saveConfiguration({ providerId: "openai", serviceName: "Saved account", modelId: "deleted", models: [] });
		storage.setItem(AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY, JSON.stringify({ status: "deferred" }));
		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=ai&aiSetup=first-run");
		const root = document.createElement("div");
		const cleanup = await mountApp(root, { appearance: createTestAppearance(), storage, aiSettingsStore });
		expect(root.querySelector("[data-ai-service-preset-chooser]")).not.toBeNull();
		expect(Array.from(root.querySelectorAll<HTMLElement>("[data-ai-saved-service-choose]")).map((button) => button.dataset.aiSavedServiceChoose)).toContain(emptyService.id);
		expect(JSON.parse(storage.getItem(AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY) ?? "{}").status).toBe("deferred");
		cleanup();
		aiSettingsStore.saveConfiguration({ ...emptyService, models: [{ id: "disabled", added: true, enabled: false, source: "manual" }] });
		const configuredCleanup = await mountApp(root, { appearance: createTestAppearance(), storage, aiSettingsStore });
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		expect(root.querySelector("[data-ai-model-overview]")?.textContent).toContain("disabled");
		configuredCleanup();
	});

	it("keeps a deleted pool empty on a normal settings visit and leaves explicit addition available", async () => {
		const aiSettingsStore = createMemoryAiSettingsStore();
		const configuration = aiSettingsStore.saveConfiguration({ providerId: "openai", modelId: "deleted" });
		aiSettingsStore.saveConfiguration({ ...configuration, models: [] });
		const root = document.createElement("div");
		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=ai");
		const cleanup = await mountApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore });
		expect(root.querySelector("[data-ai-first-run-setup]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		expect(root.querySelector("[data-ai-model-overview]")?.textContent).not.toContain("deleted");
		root.querySelector<HTMLButtonElement>('[data-ai-settings-form-open="create"]')?.click();
		expect(root.querySelector("[data-ai-service-preset-chooser]")).not.toBeNull();
		cleanup();
	});

	it("recommends DeepSeek first and lists domestic services before overseas services", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openAiPanel(root);
		openAiProviderSelection(root);

		const chooser = root.querySelector("[data-ai-service-preset-chooser]");
		const dialog = root.querySelector("[data-ai-settings-dialog]");
		expect(dialog?.classList.contains("pet-ui-secondary-window-modal")).toBe(true);
		// 窗口自身消费共享紧凑二级窗口与紧凑控件密度（不依赖 workspace 级继承）。
		const providerDialog = dialog?.querySelector<HTMLElement>(".pet-ai-config-dialog");
		expect(providerDialog?.classList.contains("pet-ui-secondary-window--compact")).toBe(true);
		expect(providerDialog?.classList.contains("pet-ui-compact-controls")).toBe(true);
		expect(providerDialog?.querySelector(".pet-ui-secondary-window__header")).not.toBeNull();
		expect(providerDialog?.querySelector(".pet-ui-secondary-window__body")).not.toBeNull();
		expect(providerDialog?.querySelector(".pet-ui-secondary-window__footer")).not.toBeNull();
		expect(chooser?.textContent).toContain("推荐服务");

		// ZP-2026-0091：首屏只呈现推荐路径，完整目录默认收起。
		const visibleProviderIds = () => Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-service-preset-choose]"))
			.filter((button) => !button.hidden)
			.map((button) => button.dataset.aiServicePresetChoose);
		expect(visibleProviderIds()).toEqual([
			"deepseek",
			"zhipu-glm",
			"qwen-dashscope",
			"moonshot-kimi",
			"volcengine-doubao",
			"minimax",
		]);
		const badges = chooser?.querySelectorAll(".pet-ai-service-preset-card__recommendation");
		expect(badges).toHaveLength(1);
		expect(badges?.[0]?.textContent).toBe("荐");
		expect(badges?.[0]?.closest("[data-ai-service-preset-choose]")?.getAttribute("data-ai-service-preset-choose")).toBe("deepseek");
		expect(root.querySelector<HTMLElement>("[data-ai-service-preset-full-list]")?.hidden).toBe(true);
		expect(root.querySelector("[data-ai-credential-input]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-advanced-section]")).toBeNull();

		const moreToggle = root.querySelector<HTMLButtonElement>("[data-ai-service-preset-more]");
		if (!moreToggle) throw new Error("Expected provider picker more-services toggle to mount");
		expect(moreToggle.getAttribute("aria-expanded")).toBe("false");
		// ZP-2026-0097.3：更多服务入口消费共享 link-action，不再叠加 ghost 按钮外壳。
		expect(moreToggle.classList.contains("pet-ui-link-action")).toBe(true);
		expect(moreToggle.classList.contains("pet-ui-button")).toBe(false);
		// 审核收口：标签中的数量与展开后实际新增的服务数一致（展开 = 推荐 + 剩余）。
		const collapsedProviderIds = visibleProviderIds();
		const moreLabelCount = Number(moreToggle.textContent?.match(/更多服务（(\d+)）/)?.[1]);
		expect(Number.isFinite(moreLabelCount)).toBe(true);
		expect(moreLabelCount).toBeGreaterThan(0);
		moreToggle.click();

		const expandedProviderIds = visibleProviderIds();
		expect(expandedProviderIds).toHaveLength(collapsedProviderIds.length + moreLabelCount);
		const groupLabels = Array.from(root.querySelectorAll("[data-ai-service-preset-full-list] [data-ai-service-preset-group]"))
			.map((group) => group.getAttribute("aria-label"));
		expect(groupLabels).toEqual(["国内服务", "海外服务", "本地模型", "自定义服务"]);
		expect(expandedProviderIds.indexOf("tencent-hunyuan")).toBeLessThan(expandedProviderIds.indexOf("openai"));
		expect(expandedProviderIds.slice(-1)).toEqual(["custom-openai-compatible"]);
		for (const presetId of [
			"openai",
			"openrouter",
			"zhipu-glm-coding",
			"zai-glm-coding",
			"volcengine-doubao",
			"vllm",
			"custom-openai-compatible",
			"opencode-go",
		]) {
			expect(expandedProviderIds).toContain(presetId);
		}
		// 每个服务在 DOM 中只出现一次：推荐与其余目录不重复渲染。
		expect(new Set(expandedProviderIds).size).toBe(expandedProviderIds.length);
		expect(moreToggle.getAttribute("aria-expanded")).toBe("true");
		expect(moreToggle.textContent).toContain("收起");
		moreToggle.click();
		expect(visibleProviderIds()).toEqual(collapsedProviderIds);

		chooseAiServicePreset(root, "custom-openai-compatible");

		const formDialog = root.querySelector<HTMLElement>("[data-ai-settings-form]");
		expect(formDialog?.classList.contains("pet-ui-secondary-window--compact")).toBe(true);
		expect(formDialog?.classList.contains("pet-ui-compact-controls")).toBe(true);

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
		// 返回选择器回到收起的推荐首屏。
		expect(visibleProviderIds()).toEqual(collapsedProviderIds);
		expect(root.querySelector("[data-ai-credential-input]")).toBeNull();
	});

	it("finds providers regardless of search case and opens the selected result", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore();
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});
		openAiPanel(root);
		openAiProviderSelection(root);

		const search = root.querySelector<HTMLInputElement>("[data-ai-service-preset-search]");
		if (!search) throw new Error("Expected provider search to mount");
		search.value = "  dEePsEeK  ";
		search.dispatchEvent(new Event("input", { bubbles: true }));

		const results = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-service-preset-choose]"))
			.filter((button) => !button.hidden);
		// ZP-2026-0091：搜索覆盖模型 ID——DeepSeek 服务与其模型生态（SiliconFlow / OpenCode Go 的 DeepSeek 系模型）都命中。
		expect(results.map((button) => button.dataset.aiServicePresetChoose)).toEqual([
			"deepseek",
			"siliconflow",
			"opencode-go",
		]);
		expect(root.querySelector<HTMLElement>("[data-ai-service-preset-no-results]")?.hidden).toBe(true);
		expect(results[0]?.closest<HTMLElement>("[data-ai-service-preset-group]")?.hidden).toBe(false);
		results[0]?.click();

		expect(root.querySelector("[data-ai-service-preset-chooser]")).toBeNull();
		expect(root.querySelector<HTMLSelectElement>('[data-ai-setting="servicePresetId"]')?.value).toBe("deepseek");
		expect(root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]')?.value).toBe("deepseek-flash");
		expect(aiSettingsStore.getConfigurations()).toHaveLength(0);
	});

	it("shows an empty provider search result and restores the recommended list when cleared", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openAiPanel(root);
		openAiProviderSelection(root);

		const search = root.querySelector<HTMLInputElement>("[data-ai-service-preset-search]");
		const empty = root.querySelector<HTMLElement>("[data-ai-service-preset-no-results]");
		if (!search || !empty) throw new Error("Expected provider search and result status to mount");
		const visibleProviderIds = () => Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-service-preset-choose]"))
			.filter((button) => !button.hidden)
			.map((button) => button.dataset.aiServicePresetChoose);
		const recommendedChoices = visibleProviderIds();
		expect(recommendedChoices[0]).toBe("deepseek");

		search.value = "no-such-ai-provider";
		search.dispatchEvent(new Event("input", { bubbles: true }));
		expect(visibleProviderIds()).toEqual([]);
		expect(empty.hidden).toBe(false);
		expect(empty.textContent).toContain("没有匹配的服务商");
		expect(Array.from(root.querySelectorAll<HTMLElement>("[data-ai-service-preset-group]")).every((group) => group.hidden)).toBe(true);
		// 搜索态接管目录，收起入口不再占位。
		expect(root.querySelector<HTMLButtonElement>("[data-ai-service-preset-more]")?.hidden).toBe(true);

		search.value = "";
		search.dispatchEvent(new Event("input", { bubbles: true }));
		expect(visibleProviderIds()).toEqual(recommendedChoices);
		expect(empty.hidden).toBe(true);
		expect(root.querySelector<HTMLElement>("[data-ai-service-preset-recommended-group]")?.hidden).toBe(false);
		expect(root.querySelector<HTMLElement>("[data-ai-service-preset-full-list]")?.hidden).toBe(true);
	});

	// ZP-2026-0091：搜索覆盖描述（服务说明）、模型、认证方式与本地 / 云端标签，
	// 不以 provider / preset id 作为可搜索内容。
	it("searches services by description, model, auth policy and local tags without provider ids", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openAiPanel(root);
		openAiProviderSelection(root);

		const search = root.querySelector<HTMLInputElement>("[data-ai-service-preset-search]");
		if (!search) throw new Error("Expected provider search to mount");
		const searchProviderIds = (query: string): string[] => {
			search.value = query;
			search.dispatchEvent(new Event("input", { bubbles: true }));
			return Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-service-preset-choose]"))
				.filter((button) => !button.hidden)
				.map((button) => button.dataset.aiServicePresetChoose)
				.filter((id): id is string => typeof id === "string");
		};

		// 模型：推荐 / 默认模型 ID 命中对应服务。
		expect(searchProviderIds("glm-5.3").slice(0, 4)).toEqual([
			"zhipu-glm",
			"zhipu-glm-coding",
			"zai-glm",
			"zai-glm-coding",
		]);
		expect(searchProviderIds("kimi-k2.6")).toContain("moonshot-kimi");
		expect(searchProviderIds("sonar-pro")).toContain("perplexity");
		// 搜索同时覆盖推荐服务和展开目录中的服务。
		expect(searchProviderIds("gemini-3.8-flash")).toEqual(["gemini"]);
		expect(searchProviderIds("claude-haiku-4-5")).toEqual(["anthropic"]);
		expect(searchProviderIds("ollama")).toEqual(["ollama"]);
		expect(searchProviderIds("deepseek-v4-pro")).toEqual(["deepseek", "opencode-go"]);
		// 认证方式。
		expect(searchProviderIds("无需")).toEqual(expect.arrayContaining([
			"ollama",
			"lm-studio",
			"llama-cpp",
		]));
		expect(searchProviderIds("可选")).toContain("vllm");
		// 本地 / 云端标签。
		expect(searchProviderIds("云端")[0]).toBe("deepseek");
		expect(searchProviderIds("云端")).toContain("openai");
		expect(searchProviderIds("国内服务")).toContain("zhipu-glm-coding");
		expect(searchProviderIds("海外服务")).toContain("zai-glm-coding");
		expect(searchProviderIds("本地")).toEqual(expect.arrayContaining([
			"ollama",
			"lm-studio",
			"llama-cpp",
			"vllm",
		]));
		// 描述 / 服务说明（ZP-2026-0090 智谱 Coding 套餐语义）。
		expect(searchProviderIds("编程套餐")).toEqual(expect.arrayContaining([
			"zhipu-glm-coding",
			"zai-glm-coding",
		]));
		// 泛词命中说明（note 进入索引的取舍）：“自定义”以自定义服务为主，
		// 服务说明里明确提到可改用自定义兼容服务的预设（如 Ollama）一并出现。
		expect(searchProviderIds("自定义")).toEqual(expect.arrayContaining([
			"custom-openai-compatible",
			"ollama",
		]));
		// provider / preset id 不参与匹配。
		expect(searchProviderIds("qwen-dashscope")).toEqual([]);
		expect(searchProviderIds("custom-openai-compatible")).toEqual([]);
	});

	it.each([
		{
			presetId: "openai",
			providerId: "openai",
			modelId: "gpt-4o-mini",
			apiFormat: "openai-responses",
			showsBaseURL: false,
		},
		{
			presetId: "deepseek",
			providerId: "openai-compatible",
			modelId: "deepseek-flash",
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
			modelId: "glm-5.3",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "zhipu-glm-coding",
			providerId: "openai-compatible",
			modelId: "glm-5.3",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "zai-glm",
			providerId: "openai-compatible",
			modelId: "glm-5.3",
			apiFormat: "openai-chat-completions",
			showsBaseURL: false,
		},
		{
			presetId: "zai-glm-coding",
			providerId: "openai-compatible",
			modelId: "glm-5.3",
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
			modelId: "kimi-k3",
			apiFormat: "openai-chat-completions",
			showsBaseURL: true,
		},
	])("applies $presetId service preset defaults in the connection form", async ({
		presetId,
		providerId,
		modelId,
		apiFormat,
		showsBaseURL,
	}) => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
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

	it("closes the new AI connection chooser with Escape", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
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
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "local-model",
			baseURL: "http://localhost:11434/v1",
		});
		const aiCredentialStore = createMemoryAiCredentialStore({
			"openai-compatible": "stored-compatible-key",
		});

		await mountApp(root, {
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
		expect(
			root.querySelector('[data-console-workspace-header] [data-ai-settings-form-open="create"]'),
		).not.toBeNull();
		expect(root.querySelector('nav[aria-label="AI 设置页面"]')).toBeNull();
		expect(root.querySelector("[data-ai-credential-info-trigger]")).not.toBeNull();
		expect(root.querySelector("[data-ai-model-overview]")).not.toBeNull();
		expect(root.querySelector("[data-ai-provider-list]")).toBeNull();
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(1);
		expect(root.querySelector("[data-ai-configuration-list]")?.textContent).toContain(
			"local-model",
		);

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
		expect(root.querySelector("[data-ai-model-management-section]")).not.toBeNull();
		expect(root.querySelector('[data-ai-recommended-model="gpt-4o-mini"]')).not.toBeNull();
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
		expect(root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]')?.value).toBe("claude-sonnet-4-6");
		expect(root.querySelector("[data-ai-settings-advanced-section]")?.textContent).toContain("停用 claude-sonnet-4-5");

		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai-compatible",
			modelId: "local-model",
			baseURL: "http://localhost:11434/v1",
		});

		root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!.value = "new-anthropic-key";
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();

		await waitForUi(() =>
			expect(aiCredentialStore.getCredential(aiSettingsStore.getConfigurations().find((configuration) => configuration.providerId === "anthropic")!.credentialRef, "anthropic")).toBe(
				"new-anthropic-key",
			),
		);
		expect(aiSettingsStore.getConfigurations().find((configuration) => configuration.providerId === "anthropic")).toMatchObject({
			providerId: "anthropic",
			servicePresetId: "anthropic",
			apiFormat: "anthropic-messages",
			modelId: "claude-sonnet-4-6",
			baseURL: "https://api.anthropic.com/v1",
		});
		expect(aiSettingsStore.getSnapshot().providerId).toBe("openai-compatible");
		await waitForUi(() => {
			expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(2);
		});
		const configurationCards = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"));
		expect(configurationCards[0]?.textContent).toContain("OpenAI-compatible endpoint");
		expect(configurationCards[1]?.textContent).toContain("Anthropic");
		expect(configurationCards[1]?.textContent).toContain("密钥已保存");
		expect(configurationCards[0]?.dataset.aiConfigurationActive).toBeUndefined();

		expect(root.textContent).toContain("claude-sonnet-4-6");
	});

	it("shows saved connection models without a chat model switch", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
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

		await mountApp(root, {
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

		expect(cards[0]?.querySelector("[data-ai-configuration-model-select]")).toBeNull();
		expect(cards[0]?.querySelector("[data-ai-configuration-activate]")).toBeNull();
		expect(cards[0]?.textContent).toContain("gpt-5.4");
		expect(cards[0]?.textContent).toContain("gpt-5.5");
		// ZP-2026-0089：未测试且缺必填 Key 的连接显示“已保存 · 待填写 API Key”而非“未测试”。
		expect(cards[0]?.textContent).toContain("已保存 · 待填写 API Key");
		expect(root.textContent).not.toContain("https://rehdasu.cn/v1");

		const addModelAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-add-model]",
		);
		if (!addModelAction) {
			throw new Error("Expected grouped AI add-model action to mount");
		}
		// ZP-2026-0097.3：管理模型入口消费共享 link-action。
		expect(addModelAction.classList.contains("pet-ui-link-action")).toBe(true);

		addModelAction.click();

		expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
		expect(root.querySelectorAll("[data-ai-model-row]")).toHaveLength(2);
		expect(root.querySelector("[data-ai-settings-dialog]")?.textContent).toContain(
			"添加模型",
		);
		const modelDialog = root.querySelector<HTMLElement>("[data-ai-settings-form]");
		expect(modelDialog?.classList.contains("pet-ui-secondary-window--compact")).toBe(true);
		expect(modelDialog?.classList.contains("pet-ui-compact-controls")).toBe(true);
		expect(
			root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')
				?.value,
		).toBe("ICU");
		expect(root.querySelectorAll("[data-ai-model-list-item]")).toHaveLength(0);
		expect(
			root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]')?.value,
		).toBe("https://rehdasu.cn/v1");
		expect(root.querySelector("[data-ai-credential-input]")).not.toBeNull();
		expect(root.querySelector("[data-ai-shared-service-settings]")?.textContent).toContain("共享修改影响 2 个模型");
		expect(root.querySelector('[data-ai-setting="providerId"]')).not.toBeNull();
		expect(root.querySelector('[data-ai-setting="apiFormat"]')).not.toBeNull();
	});

	// ZP-2026-0089：连接卡片用统一 verification 契约区分五种状态。
	it("distinguishes saved / unverified / verified / recent-failure on connection cards", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const withKey = aiSettingsStore.saveConfiguration({ providerId: "openai", serviceName: "With Key", modelId: "model-a" });
		const noKey = aiSettingsStore.saveConfiguration({ providerId: "anthropic", serviceName: "No Key", modelId: "model-b" });
		await aiCredentialStore.setCredential(withKey.credentialRef, "stored-key");
		// 有 Key、测试失败 → 最近测试失败（连接不禁用）。
		const failedRevision = aiSettingsStore.getConfigurations().find((item) => item.id === withKey.id)!.testRevision;
		aiSettingsStore.recordConnectionTest(withKey.id, { modelId: "model-a", testedAt: "2026-09-27T08:00:00.000Z", ok: false, errorKind: "invalid-credential" }, failedRevision);

		let nextResultOk = false;
		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester: (input) => Promise.resolve({
				ok: nextResultOk,
				providerId: input.providerId,
				modelId: input.modelId,
				apiFormat: "openai-responses",
				endpointKind: "responses",
				credentialSource: "stored",
				statusCode: nextResultOk ? 200 : 401,
				...(nextResultOk ? {} : { errorKind: "invalid-credential" as const }),
			}),
		});

		openAiPanel(root);

		const findCard = (id: string): HTMLElement | undefined =>
			Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"))
				.find((card) => card.dataset.aiConfigurationCard === id);
		const cardLabel = (id: string): string =>
			findCard(id)?.querySelector<HTMLElement>("[data-ai-connection-test-status]")?.textContent ?? "";
		expect(cardLabel(withKey.id)).toContain("最近测试失败");
		expect(cardLabel(noKey.id)).toContain("已保存 · 待填写 API Key");

		// 测试失败不禁用连接：测试按钮仍可用。
		expect(findCard(withKey.id)?.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")?.disabled).toBe(false);

		// 重测通过 → 已验证（走面板真实测试动作，验证 DOM 状态刷新）。
		nextResultOk = true;
		findCard(withKey.id)?.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")?.click();
		await waitForUi(() => expect(cardLabel(withKey.id)).toContain("已验证"));

		// 编辑并保存连接后旧测试记录立即失效，回到未验证。
		findCard(withKey.id)?.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.click();
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();
		await waitForUi(() => {
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
			expect(cardLabel(withKey.id)).toContain("未验证");
		});
	});

	it("checks a connection's auth status on demand without exposing credentials", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai",
			serviceName: "OpenAI",
			modelId: "model-a",
			baseURL: "https://api.example.test/v1",
		});
		await aiCredentialStore.setCredential(configuration.credentialRef, "private-secret");
		const calls: unknown[] = [];
		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiAuthStatusRunner: async (input) => {
				calls.push(input);
				return {
					status: "configured",
					authType: "api-key",
					source: "connection",
					binding: {
						providerId: "openai",
						upstreamProviderId: "custom",
						api: "openai-completions",
						apiFormat: "openai-chat-completions",
						endpointProfile: "custom-compatible",
						authPolicy: "required",
						supported: ["text"],
						status: "supported",
					},
				};
			},
		});

		openAiPanel(root);
		const card = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"))
			.find((candidate) => candidate.dataset.aiConfigurationCard === configuration.id)!;
		const action = card.querySelector<HTMLButtonElement>("[data-ai-configuration-auth-status]")!;
		expect(card.querySelector("[data-ai-auth-status]")?.textContent).toContain("未检查认证");
		action.click();
		await waitForUi(() => expect(card.querySelector("[data-ai-auth-status]")?.textContent).toContain("认证已配置"));
		expect(calls).toEqual([expect.objectContaining({
			providerId: "openai",
			modelId: "model-a",
			credentialRef: configuration.credentialRef,
		})]);
		expect(JSON.stringify(calls)).not.toContain("private-secret");

		const unavailableRoot = document.createElement("div");
		await mountApp(unavailableRoot, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiAuthStatusRunner: async () => { throw new Error("credential-unavailable"); },
		});
		openAiPanel(unavailableRoot);
		const unavailableCard = Array.from(unavailableRoot.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"))
			.find((candidate) => candidate.dataset.aiConfigurationCard === configuration.id)!;
		unavailableCard.querySelector<HTMLButtonElement>("[data-ai-configuration-auth-status]")!.click();
		await waitForUi(() => expect(unavailableCard.querySelector("[data-ai-auth-status]")?.textContent).toContain("认证状态不可用"));
	});

	it.each([
		["provider-unavailable", 200] as const,
		["request-timeout", 200] as const,
	])(
		"keeps a Responses model enabled while a failed test is pending and after recovery (%s)",
		async (errorKind, statusCode) => {
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const aiSettingsStore = createMemoryAiSettingsStore();
			const aiCredentialStore = createMemoryAiCredentialStore();
			const configuration = aiSettingsStore.saveConfiguration({
				providerId: "openai-compatible",
				serviceName: "Responses Probe",
				modelId: "responses-model",
				apiFormat: "openai-responses",
				baseURL: "http://127.0.0.1:1/v1",
				models: [{ id: "responses-model", enabled: true, source: "manual" }],
			});
			await aiCredentialStore.setCredential(configuration.credentialRef, "responses-test-key");

			const pendingResults: Array<(diagnostic: AiConnectionDiagnostic) => void> = [];
			await mountApp(root, {
				appearance: createTestAppearance(),
				storage,
				aiSettingsStore,
				aiCredentialStore,
				aiConnectionTester(input) {
					return new Promise((resolve) => {
						pendingResults.push((diagnostic) => resolve({
							...diagnostic,
							providerId: input.providerId,
							modelId: input.modelId,
						}));
					});
				},
			});

			openAiPanel(root);
			const findCard = (): HTMLElement => {
				const card = root.querySelector<HTMLElement>("[data-ai-configuration-card]");
				if (!card) {
					throw new Error("Expected Responses connection card to mount");
				}
				return card;
			};
			const testButton = (): HTMLButtonElement => {
				const button = findCard().querySelector<HTMLButtonElement>("[data-ai-configuration-test]");
				if (!button) {
					throw new Error("Expected Responses connection test button to mount");
				}
				return button;
			};
			const modelIsEnabled = (): boolean =>
				aiSettingsStore.getConfigurations()
					.find((item) => item.id === configuration.id)
					?.models.find((model) => model.id === "responses-model")?.enabled ?? false;

			testButton().click();
			expect(testButton().disabled).toBe(true);
			expect(modelIsEnabled()).toBe(true);
			expect(pendingResults).toHaveLength(1);

			pendingResults.shift()!({
				ok: false,
				providerId: "openai-compatible",
				modelId: "responses-model",
				apiFormat: "openai-responses",
				endpointKind: "responses",
				credentialSource: "stored",
				statusCode,
				errorKind,
			});
			await waitForUi(() => {
				expect(findCard().querySelector("[data-ai-connection-test-status]")?.textContent).toContain("最近测试失败");
				expect(testButton().disabled).toBe(false);
			});
			expect(modelIsEnabled()).toBe(true);

			testButton().click();
			expect(testButton().disabled).toBe(true);
			expect(pendingResults).toHaveLength(1);
			pendingResults.shift()!({
				ok: true,
				providerId: "openai-compatible",
				modelId: "responses-model",
				apiFormat: "openai-responses",
				endpointKind: "responses",
				credentialSource: "stored",
				statusCode: 200,
			});
			await waitForUi(() => {
				expect(findCard().querySelector("[data-ai-connection-test-status]")?.textContent).toContain("已验证");
				expect(testButton().disabled).toBe(false);
			});
			expect(modelIsEnabled()).toBe(true);
		},
	);

	// 卡片只传连接意图，具体会话选择由聊天域消费。
	it("offers start-chat for chat-capable states and repair for missing keys without touching session models", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const ready = aiSettingsStore.saveConfiguration({ providerId: "openai", serviceName: "Ready", modelId: "model-a" });
		const missingKey = aiSettingsStore.saveConfiguration({ providerId: "anthropic", serviceName: "No Key", modelId: "model-b" });
		await aiCredentialStore.setCredential(ready.credentialRef, "stored-key");

		const cleanup = await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});

		try {
			openAiPanel(root);

			const findAction = (attributeName: string, id: string): HTMLButtonElement | undefined =>
				Array.from(root.querySelectorAll<HTMLButtonElement>(`[${attributeName}]`))
					.find((button) => button.getAttribute(attributeName) === id);
			const previousSelection = aiSettingsStore.getLastUsedModel();

			// 可聊天状态：开始聊天是主动作，没有修复入口。
			expect(findAction("data-ai-configuration-chat", ready.id)).not.toBeUndefined();
			expect(findAction("data-ai-configuration-repair", ready.id)).toBeUndefined();
			findAction("data-ai-configuration-chat", ready.id)?.click();
			expect(openPetChatWindowMock).toHaveBeenCalledTimes(1);
			expect(openPetChatWindowMock).toHaveBeenCalledWith({ configurationId: ready.id });
			expect(aiSettingsStore.getLastUsedModel()).toEqual(previousSelection);
			expect(aiSettingsStore.getDefaultChatModel()).toBeNull();

			// 缺 Key 状态：修复动作聚焦 Key 输入，聊天降级到更多菜单。
			const repairAction = findAction("data-ai-configuration-repair", missingKey.id);
			expect(repairAction?.dataset.aiConfigurationRepairField).toBe("credential");
			expect(repairAction?.textContent).toContain("填写 API Key");
			const missingKeyCard = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"))
				.find((card) => card.dataset.aiConfigurationCard === missingKey.id);
			expect(missingKeyCard?.querySelector("[data-ai-connection-repair-hint]")).toBeNull();
			const missingKeyMenuChatAction = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-chat]"))
				.find((button) => button.dataset.aiConfigurationChat === missingKey.id && button.closest('[role="menu"]'));
			expect(missingKeyMenuChatAction).not.toBeUndefined();
			missingKeyMenuChatAction?.click();
			expect(openPetChatWindowMock).toHaveBeenLastCalledWith({ configurationId: missingKey.id });
			openPetChatWindowMock.mockRejectedValueOnce(new Error("delivery timeout"));
			findAction("data-ai-configuration-chat", ready.id)?.click();
			await waitForUi(() => {
				expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: "聊天入口未能送达" }));
			});
			repairAction?.click();

			const credentialInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
			expect(credentialInput).not.toBeNull();
			expect(document.activeElement).toBe(credentialInput);
			expect(aiSettingsStore.getLastUsedModel()).toEqual(previousSelection);
		} finally {
			cleanup();
			root.remove();
		}
	});

	// ZP-2026-0091：智谱端点错配在卡片上作为“地址错误”就地暴露，并直达地址字段。
	it("surfaces the zhipu endpoint mismatch as an in-place address error with a direct repair", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const codingOnGeneral = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			servicePresetId: "zhipu-glm-coding",
			serviceName: "Coding 错地址",
			modelId: "glm-5.3",
			baseURL: "https://open.bigmodel.cn/api/paas/v4",
		});
		await aiCredentialStore.setCredential(codingOnGeneral.credentialRef, "stored-key");

		const cleanup = await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});

		try {
			openAiPanel(root);

			const card = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"))
				.find((candidate) => candidate.dataset.aiConfigurationCard === codingOnGeneral.id);
			const addressError = card?.querySelector<HTMLElement>("[data-ai-connection-address-error]");
			expect(addressError?.textContent).toContain("地址错误");
			expect(addressError?.textContent).toContain("Coding");
			expect(card?.querySelector<HTMLElement>("[data-ai-connection-repair-hint]")?.textContent).toContain("Coding");

			const repairAction = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-repair]"))
				.find((button) => button.dataset.aiConfigurationRepair === codingOnGeneral.id);
			expect(repairAction?.dataset.aiConfigurationRepairField).toBe("baseURL");
			expect(repairAction?.textContent).toContain("修复地址");
			repairAction?.click();

			const addressInput = root.querySelector<HTMLInputElement>("[data-ai-base-url-field]");
			expect(addressInput).not.toBeNull();
			expect(document.activeElement).toBe(addressInput);
		} finally {
			cleanup();
			root.remove();
		}
	});

	// ZP-2026-0091：最近失败的修复方向来自 ZP-2026-0089 契约，卡片不另写状态分类。
	it("maps recent test failures to the contract repair direction on the card", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const failed = aiSettingsStore.saveConfiguration({ providerId: "openai", serviceName: "模型失效", modelId: "model-a" });
		await aiCredentialStore.setCredential(failed.credentialRef, "stored-key");
		const revision = aiSettingsStore.getConfigurations().find((item) => item.id === failed.id)!.testRevision;
		aiSettingsStore.recordConnectionTest(
			failed.id,
			{ modelId: "model-a", testedAt: "2026-09-27T08:00:00.000Z", ok: false, errorKind: "model-unavailable" },
			revision,
		);

		const cleanup = await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});

		try {
			openAiPanel(root);

			const card = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"))
				.find((candidate) => candidate.dataset.aiConfigurationCard === failed.id);
			expect(card?.querySelector<HTMLElement>("[data-ai-connection-test-status]")?.textContent).toContain("最近测试失败");
			const hint = card?.querySelector<HTMLElement>("[data-ai-connection-repair-hint]");
			expect(hint?.textContent).toContain("修复方向：模型");
			expect(hint?.textContent).toContain("请确认模型 ID 可用");

			const repairAction = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-repair]"))
				.find((button) => button.dataset.aiConfigurationRepair === failed.id);
			expect(repairAction?.dataset.aiConfigurationRepairField).toBe("modelId");
			repairAction?.click();

			expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
			expect(document.activeElement?.closest("[data-ai-settings-dialog]")).not.toBeNull();
		} finally {
			cleanup();
			root.remove();
		}
	});

	// ZP-2026-0089：费用 / 限流 / 真实请求风险在触发前可见。
	it("discloses the real-request, quota and rate-limit risk before triggering a test", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		aiSettingsStore.saveConfiguration({ providerId: "openai", modelId: "gpt-4o-mini" });

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		// 连接卡片：测试按钮 tooltip 在触发前披露风险。
		const cardTestAction = root.querySelector<HTMLButtonElement>("[data-ai-configuration-test]");
		expect(cardTestAction?.title).toContain("真实请求");
		expect(cardTestAction?.title).toContain("额度");
		expect(cardTestAction?.title).toContain("限流");

		// 连接表单：页脚常驻披露，先于任何测试动作可见。
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.click();
		const formRisk = root.querySelector<HTMLElement>("[data-ai-connection-test-risk]");
		expect(formRisk?.textContent).toContain("真实请求");
		expect(formRisk?.textContent).toContain("额度");
		expect(formRisk?.textContent).toContain("限流");
	});

	it("keeps credential storage details behind a collapsed services header popover", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		aiSettingsStore.saveConfiguration({ providerId: "openai", modelId: "gpt-4o-mini" });

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		const notice = () => root.querySelector<HTMLElement>("[data-ai-credential-storage-notice-text]")?.textContent ?? "";
		const trigger = root.querySelector<HTMLButtonElement>("[data-ai-credential-info-trigger]");
		const popover = root.querySelector<HTMLElement>("[data-ai-credential-info-popover]");
		expect(trigger).not.toBeNull();
		expect(popover?.hidden).toBe(true);
		expect(root.querySelector("[data-ai-more-settings]")).toBeNull();

		await waitForUi(() => {
			expect(notice()).not.toContain("正在读取");
			expect(notice().length).toBeGreaterThan(0);
		});
	});

	it("configures the image-understanding purpose from vision-capable models only (ZP-2026-0159 C)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "ICU",
			modelId: "gpt-5.5",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
			models: [
				{ id: "gpt-5.5", enabled: true, source: "manual" as const },
				{ id: "vision-pro", enabled: true, source: "manual" as const, supportsVision: true },
			],
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		const imageSelect = root.querySelector<HTMLSelectElement>("[data-ai-image-understanding-model-select]");
		if (!imageSelect) {
			throw new Error("Expected image-understanding model selector to mount");
		}
		expect(imageSelect.value).toBe("");
		expect(imageSelect.options[0]?.textContent).toBe("未配置");
		expect(root.querySelector('label[for="console-ai-image-understanding-model-trigger"]')?.textContent).toBe("图像理解");
		// 只有显式 supportsVision 的模型成为候选；gpt-5.5 不可选。
		const optionIds = Array.from(imageSelect.options)
			.map((option) => option.dataset.aiImageUnderstandingModelId)
			.filter((value): value is string => Boolean(value));
		expect(optionIds).toEqual(["vision-pro"]);

		const visionOption = Array.from(imageSelect.options).find(
			(option) => option.dataset.aiImageUnderstandingModelId === "vision-pro",
		);
		imageSelect.value = visionOption!.value;
		imageSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(aiSettingsStore.getImageUnderstandingModel()).toEqual({
			configurationId: configuration.id,
			modelId: "vision-pro",
		});

		const updated = root.querySelector<HTMLSelectElement>("[data-ai-image-understanding-model-select]")!;
		expect(updated.value).toBe(visionOption!.value);
		updated.value = "";
		updated.dispatchEvent(new Event("change", { bubbles: true }));
		expect(aiSettingsStore.getImageUnderstandingModel()).toBeNull();
	});

	it("keeps new-session defaults, title models and recent chat selection independent", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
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

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		expect(root.querySelector("[data-ai-more-settings]")).toBeNull();
		expect(root.querySelector("[data-ai-credential-info-trigger]")).not.toBeNull();
		expect(root.querySelector('label[for="console-ai-title-task-model-trigger"]')?.textContent).toBe("自动命名");
		// AI 高级设置沿用共享设置行，页面分区保持紧凑。
		const advancedSettingRows = root.querySelectorAll<HTMLElement>(".pet-ai-advanced-setting-row");
		expect(advancedSettingRows.length).toBeGreaterThan(0);
		for (const row of advancedSettingRows) {
			expect(row.classList.contains("pet-ui-settings-row")).toBe(true);
		}

		const titleTaskModelSelect = root.querySelector<HTMLSelectElement>(
			"[data-ai-title-task-model-select]",
		);
		if (!titleTaskModelSelect) {
			throw new Error("Expected title task model selector to mount");
		}

		expect(titleTaskModelSelect.value).toBe("");
		expect(titleTaskModelSelect.options[0]?.textContent).toBe("关闭 · 使用首条消息");
		// ZP-2026-0108 Wave B2：原生 select 退为隐藏状态代理，可见控件是自绘触发器。
		expect(titleTaskModelSelect.getAttribute("aria-hidden")).toBe("true");
		expect(titleTaskModelSelect.tabIndex).toBe(-1);
		expect(titleTaskModelSelect.classList.contains("pet-ui-native-select-proxy")).toBe(true);
		expect(titleTaskModelSelect.querySelector("optgroup")?.label).toBe("ICU");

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
			modelId: "gpt-5.4-mini",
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
		expect(aiSettingsStore.getSnapshot().modelId).toBe("gpt-5.4-mini");

		const lastUsedModel = aiSettingsStore.getLastUsedModel();
		const defaultChatModelSelect = root.querySelector<HTMLSelectElement>("[data-ai-default-chat-model-select]")!;
		expect(defaultChatModelSelect.value).toBe("");
		defaultChatModelSelect.value = JSON.stringify({ configurationId: configuration.id, modelId: "gpt-5.4-mini" });
		defaultChatModelSelect.dispatchEvent(new Event("change", { bubbles: true }));
		expect(aiSettingsStore.getDefaultChatModel()).toEqual({ configurationId: configuration.id, modelId: "gpt-5.4-mini" });
		expect(aiSettingsStore.getLastUsedModel()).toEqual(lastUsedModel);
		expect(aiSettingsStore.getTitleTaskModel()).toBeNull();
		const defaultAfterRender = root.querySelector<HTMLSelectElement>("[data-ai-default-chat-model-select]")!;
		expect(JSON.parse(defaultAfterRender.value).modelId).toBe("gpt-5.4-mini");
		defaultAfterRender.value = "";
		defaultAfterRender.dispatchEvent(new Event("change", { bubbles: true }));
		expect(aiSettingsStore.getDefaultChatModel()).toBeNull();
		expect(aiSettingsStore.getLastUsedModel()).toEqual(lastUsedModel);

		expect(root.querySelector("[data-ai-model-overview]")).not.toBeNull();
		expect(root.querySelector("[data-ai-settings-page-back]")).toBeNull();
	});

	it("drives new-session default and title model settings through the grouped select menus", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "ICU",
			modelId: "gpt-5.4-mini",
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

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		const readMenu = (field: string) => {
			const menu = root.querySelector<HTMLElement>(`[data-ai-defaults-select-menu="${field}"]`);
			const trigger = menu?.querySelector<HTMLButtonElement>("[data-select-menu-trigger]");
			const list = menu?.querySelector<HTMLElement>("[role=listbox]");
			if (!menu || !trigger || !list) throw new Error(`Expected defaults select menu ${field} to mount`);
			return { menu, trigger, list, options: Array.from(menu.querySelectorAll<HTMLButtonElement>("[data-select-menu-option]")) };
		};

		const titleSelect = root.querySelector<HTMLSelectElement>("[data-ai-title-task-model-select]")!;
		const title = readMenu("titleTaskModel");
		// 菜单与隐藏代理保持同一分组结构，空值首项不属于任何分组。
		expect(Array.from(title.menu.querySelectorAll(".pet-ui-select-menu__group-label"), (label) => label.textContent))
			.toEqual(Array.from(titleSelect.querySelectorAll("optgroup"), (group) => group.label));
		expect(title.options[0]?.dataset.selectMenuValue).toBe("");
		expect(title.options[0]?.textContent).toContain("关闭 · 使用首条消息");
		expect(title.trigger.getAttribute("aria-describedby")).toBe("ai-title-task-help");
		expect(title.trigger.getAttribute("aria-label")).toContain("关闭 · 使用首条消息");

		title.trigger.click();
		expect(title.list.hidden).toBe(false);
		const titleTarget = title.options.find((option) => option.textContent?.includes("gpt-5.4-mini"));
		if (!titleTarget) throw new Error("Expected grouped title model option to mount");
		titleTarget.click();

		expect(aiSettingsStore.getTitleTaskModel()?.modelId).toBe("gpt-5.4-mini");
		const nextTitle = readMenu("titleTaskModel");
		expect(nextTitle.list.hidden).toBe(true);
		expect(document.activeElement).toBe(nextTitle.trigger);
		expect(nextTitle.trigger.textContent).toContain("gpt-5.4-mini");

		const defaultChat = readMenu("defaultChatModel");
		expect(defaultChat.trigger.textContent).toContain("最近使用的模型");
		expect(defaultChat.trigger.getAttribute("aria-describedby")).toBe("ai-default-chat-model-help");
		// 同一 controller 的默认模型菜单互斥。
		nextTitle.trigger.click();
		expect(nextTitle.list.hidden).toBe(false);
		defaultChat.trigger.click();
		expect(nextTitle.list.hidden).toBe(true);
		expect(defaultChat.list.hidden).toBe(false);
		const defaultTarget = defaultChat.options.find((option) => option.textContent?.includes("gpt-5.5"));
		if (!defaultTarget) throw new Error("Expected grouped default model option to mount");
		defaultTarget.click();

		expect(aiSettingsStore.getDefaultChatModel()?.modelId).toBe("gpt-5.5");
		const nextDefaultChat = readMenu("defaultChatModel");
		expect(document.activeElement).toBe(nextDefaultChat.trigger);
		// 空值首项仍可还原“最近使用的模型”。
		nextDefaultChat.trigger.click();
		nextDefaultChat.options[0]!.click();
		expect(aiSettingsStore.getDefaultChatModel()).toBeNull();
		expect(readMenu("defaultChatModel").trigger.textContent).toContain("最近使用的模型");
		root.remove();
	});

	it("keeps the default model menus disabled and option-empty when no service provides a model", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		for (const field of ["defaultChatModel", "titleTaskModel"] as const) {
			const menu = root.querySelector<HTMLElement>(`[data-ai-defaults-select-menu="${field}"]`);
			const select = root.querySelector<HTMLSelectElement>(field === "defaultChatModel" ? "[data-ai-default-chat-model-select]" : "[data-ai-title-task-model-select]");
			const trigger = menu?.querySelector<HTMLButtonElement>("[data-select-menu-trigger]");
			if (!menu || !select || !trigger) throw new Error(`Expected disabled defaults menu ${field} to mount`);
			expect(select.disabled).toBe(true);
			expect(trigger.disabled).toBe(true);
			expect(menu.querySelectorAll(".pet-ui-select-menu__group-label")).toHaveLength(0);
			expect(menu.querySelectorAll("[data-select-menu-option]")).toHaveLength(1);
			trigger.click();
			expect(menu.querySelector<HTMLElement>("[role=listbox]")?.hidden).toBe(true);
		}
	});

	it("creates one AI connection with a manually entered default model from the first dialog", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const serviceNameInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="serviceName"]',
		);
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		const manualModelInput = root.querySelector<HTMLTextAreaElement>(
			"[data-ai-model-list-input]",
		);
		const addManualModelAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-model-list-add]",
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
		const apiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!;
		apiKeyInput.value = "unsaved-manual-model-key";
		apiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		manualModelInput.value = "gpt-5.5";
		addManualModelAction.click();
		expect(root.querySelector<HTMLInputElement>("[data-ai-credential-input]")?.value)
			.toBe("unsaved-manual-model-key");
		expect(root.innerHTML).not.toContain("unsaved-manual-model-key");
		expect(JSON.stringify(aiSettingsStore.getSnapshot())).not.toContain("unsaved-manual-model-key");
		expect(JSON.stringify(aiCredentialStore.getSnapshot())).toBe("{}");

		const rerenderedSaveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!rerenderedSaveConfigAction) {
			throw new Error("Expected rerendered save action to mount");
		}
		rerenderedSaveConfigAction.click();

		await waitForUi(() =>
			expect(aiSettingsStore.getConfigurations()[0]).toMatchObject({
				providerId: "openai-compatible",
				servicePresetId: "custom-openai-compatible",
				modelId: "gpt-4o-mini",
				apiFormat: "openai-responses",
				baseURL: "https://rehdasu.cn/v1",
			}),
		);

		expect(aiSettingsStore.getConfigurations()).toMatchObject([
			{
				serviceName: "ICU",
				modelId: "gpt-4o-mini",
				modelIds: [
					"gpt-4o-mini",
					"gpt-5.5",
				],
			},
		]);
		await waitForUi(() => {
			expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(1);
		});
		expect(root.textContent).toContain("2 个模型");
		expect(aiCredentialStore.getCredential(aiSettingsStore.getConfigurations()[0].credentialRef, "openai-compatible"))
			.toBe("unsaved-manual-model-key");
	});

	it("preserves the edited connection identity when editable fields change", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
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

		await mountApp(root, {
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

		await waitForUi(() => {
			expect(aiSettingsStore.getConfigurations()).toHaveLength(1);
		});

		const [updatedConfiguration] = aiSettingsStore.getConfigurations();
		expect(updatedConfiguration.id).toBe(originalConfiguration.id);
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

	it("renders AI settings with mainstream OpenAI defaults", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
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
		expect(apiFormatSelect.value).toBe("openai-responses");
		expect(Array.from(apiFormatSelect.options).map((option) => option.value)).toEqual([
			"openai-responses",
			"openai-chat-completions",
		]);
		expect(apiFormatSelect.disabled).toBe(false);
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("兼容模式");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("切换后会按该兼容模式更新模型推荐和连接诊断。");
		expect(root.textContent).not.toContain("结构化动作建议");
		expect(root.textContent).not.toContain("产品运行时暂未启用");
		expect(getAiModelOptionValues(root)).toEqual(["gpt-4o-mini", "gpt-4.1-mini"]);
		expect(root.querySelector("[data-ai-model-overview]")).not.toBeNull();
		expect(root.querySelector("[data-ai-settings-status]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-basic-section]")?.textContent).not.toContain("OPENAI_API_KEY");
		expect(root.textContent).toContain("服务名称");
	});

	it("renders generic OpenAI-compatible settings without special supplier defaults", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
		});

		await mountApp(root, {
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
		const apiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);

		if (!providerSelect || !modelInput || !apiFormatSelect) {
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
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("切换后会按该兼容模式更新模型推荐和连接诊断。");
		expect(root.textContent).not.toContain("结构化动作建议");
		expect(root.querySelector("[data-ai-settings-basic-section]")?.textContent).not.toContain("OPENAI_COMPATIBLE_API_KEY");
		expect(root.textContent).not.toContain("OPENCODE_API_KEY");
		expect(root.textContent).not.toContain("WeCode");
		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
	});

	it("renders OpenCode Go as a service preset with API root guidance", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: "opencode-go",
			modelId: "deepseek-flash",
			apiFormat: "openai-chat-completions",
			baseURL: "https://opencode.ai/inference/go/openai/v1",
		});

		await mountApp(root, {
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
		expect(baseUrlInput?.value).toBe("https://opencode.ai/inference/go/openai/v1");
		expect(root.textContent).toContain("API 地址");
		expect(root.textContent).toContain("填写服务地址，留空恢复默认。");
		expect(root.textContent).toContain("旧版 /zen/go/v1 地址已停用");
		expect(root.textContent).toContain("额外用量需在控制台单独启用");
		expect(root.querySelector('a[href="https://opencode.ai/v2/docs/console/go"]')?.textContent).toContain("查看服务文档");
		expect(root.querySelector('a[href="https://opencode.ai/v2/docs/console/go"]')?.classList.contains("pet-ui-link-action")).toBe(true);
		expect(
			root.querySelector("[data-ai-api-address-row]")?.textContent,
		).not.toContain("POST /chat/completions");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("POST /chat/completions");
	});

	it("opens the DeepSeek platform link in the desktop browser", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await mountApp(root, { appearance: createTestAppearance(), storage });

		openAiPanel(root);
		openAiSettingsFormForPreset(root, "deepseek");
		const link = root.querySelector<HTMLAnchorElement>("[data-ai-service-documentation-link]");
		expect(link?.href).toBe("https://platform.deepseek.com/");
		vi.stubGlobal("__TAURI_INTERNALS__", {});

		const click = new MouseEvent("click", { bubbles: true, cancelable: true });
		link?.dispatchEvent(click);

		expect(click.defaultPrevented).toBe(true);
		await waitForUi(() => expect(openExternalUrlMock).toHaveBeenCalledWith(new URL("https://platform.deepseek.com/")));
	});

	it("renders Gemini GenerateContent as the default Gemini request format", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "gemini",
			modelId: "gemini-2.5-flash",
		});

		await mountApp(root, {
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
		expect(modelInput.value).toBe("gemini-3.5-flash-lite");
		expect(getAiModelOptionValues(root)).toEqual(["gemini-3.5-flash-lite", "gemini-3.8-flash"]);
		expect(aiSettingsStore.getSnapshot().modelId).toBe("gemini-2.5-flash");
		expect(root.querySelector("[data-ai-settings-advanced-section]")?.textContent).toContain("按新模型计费");
		expect(apiFormatSelect.value).toBe("gemini-generate-content");
		expect(Array.from(apiFormatSelect.options).map((option) => option.value)).toEqual([
			"gemini-generate-content",
		]);
		// A single preset protocol keeps the selector locked.
		expect(apiFormatSelect.disabled).toBe(true);
		expect(root.querySelector("[data-ai-base-url-field]")).toBeNull();
		expect(root.querySelector("[data-ai-api-address-row]")).toBeNull();
		expect(
			root.querySelector("[data-ai-settings-basic-section]")?.textContent,
		).not.toContain("Google Gemini 默认 API 地址");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).not.toContain("切换后会按该兼容模式更新模型推荐和连接诊断。");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("使用 Google Gemini 内建默认 API 地址。");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("POST /models/{model}:generateContent");
		expect(root.textContent).not.toContain("结构化动作建议");
		expect(root.querySelector("[data-ai-settings-basic-section]")?.textContent).not.toContain("GOOGLE_GENERATIVE_AI_API_KEY");
		expect(root.querySelector("[data-ai-settings-basic-section]")?.textContent).not.toContain("GEMINI_API_KEY");
	});

	it("discovers selectable remote candidates from quick add without saving", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore();

		await mountApp(root, {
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

		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => {
			expect(getAiModelOptionValues(root)).toContain("remote-alpha");
		});

		expect(calls).toHaveLength(1);
		expect(aiSettingsStore.getConfigurations()).toHaveLength(0);
		const candidate = root.querySelector<HTMLInputElement>('[data-ai-discovered-model="remote-alpha"]')!;
		candidate.checked = true;
		candidate.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-ai-model-list-remove="gpt-4o-mini"]')?.click();
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();

		await waitForUi(() =>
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
	  vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];
		const aiCredentialStore = createMemoryAiCredentialStore();

		await mountApp(root, {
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
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => {
			expect(getAiModelOptionValues(root)).toContain("draft-key-model");
		});

		expect(calls).toEqual([
			expect.objectContaining({
				apiKey: "draft-discovery-key",
			}),
		]);
		expect(JSON.stringify(aiCredentialStore.getSnapshot())).not.toContain("draft-discovery-key");
		expect(root.querySelector<HTMLInputElement>("[data-ai-credential-input]")?.value).toBe("draft-discovery-key");
		expect(root.innerHTML).not.toContain("draft-discovery-key");
	});

	it("retries quick-add discovery after the API key changes", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];

		await mountApp(root, {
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

		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();
		await waitForUi(() => expect(calls).toHaveLength(1));
		await waitForUi(() => {
			expect(root.querySelector("[data-ai-settings-dialog] [data-ai-model-list]")?.textContent).toContain(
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
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => expect(calls).toHaveLength(2));
		expect(calls[1]).toEqual(expect.objectContaining({
			apiKey: "retry-discovery-key",
		}));
	});

	it("keeps default model selection manual for services without discovery", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];

		await mountApp(root, {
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
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		expect(calls).toEqual([]);
		expect(getAiModelOptionValues(root)).toEqual([
			"claude-sonnet-4-6",
			"claude-haiku-4-5",
		]);
		expect(root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.disabled).toBe(true);
		const manualInput = root.querySelector<HTMLTextAreaElement>("[data-ai-model-list-input]");
		const useModelAction = root.querySelector<HTMLButtonElement>("[data-ai-model-list-add]");
		if (!manualInput || !useModelAction) throw new Error("Expected manual model controls to mount");
		manualInput.value = "claude-custom-model";
		manualInput.dispatchEvent(new Event("input", { bubbles: true }));
		useModelAction.click();
		expect(root.querySelector('[data-ai-model-list-item="claude-custom-model"]')).not.toBeNull();
		expect(getAiModelOptionValues(root)).toContain("claude-custom-model");
		expect(calls).toEqual([]);
	});

	it("keeps custom Anthropic API addresses editable and can restore the default", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "anthropic",
			servicePresetId: "anthropic",
			modelId: "claude-sonnet-4-5",
			apiFormat: "anthropic-messages",
			baseURL: "https://anthropic-compatible.example/v1",
		});

		await mountApp(root, {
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
		expect(root.textContent).toContain("填写服务地址，留空恢复默认。");
		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("默认 API 地址");

		baseUrlInput.value = "";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		saveConfigAction.click();

		await waitForUi(() =>
			expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
				providerId: "anthropic",
				servicePresetId: "anthropic",
				apiFormat: "anthropic-messages",
				modelId: "claude-sonnet-4-5",
				baseURL: "https://api.anthropic.com/v1",
			}),
		);
	});

	it("hides provider-specific action details for unverified protocol routes", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "gemini",
			modelId: "gemini-2.5-flash",
		});

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openAiSettingsFormForPreset(root, "gemini");

		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).not.toContain("切换后会按该兼容模式更新模型推荐和连接诊断。");
		expect(
			root.querySelector("[data-ai-model-overview]")?.textContent,
		).not.toContain("基础表情反馈可用");
		expect(root.textContent).not.toContain("结构化动作建议");
	});

	it("keeps capable preset action-route details out of the user-facing settings", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai",
			modelId: "gpt-4.1-mini",
		});

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openAiSettingsForm(root);

		expect(
			root.querySelector("[data-ai-settings-advanced-section]")?.textContent,
		).toContain("切换后会按该兼容模式更新模型推荐和连接诊断。");
		expect(root.textContent).not.toContain("基础表情反馈可用");
		expect(root.textContent).not.toContain("结构化动作建议");
		expect(root.querySelector("[data-ai-action-capability-warning]")).toBeNull();
	});

	it("keeps saved configuration cards focused on connection-specific status", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "openai/gpt-5.5",
		});
		const textOnlyConfig = aiSettingsStore.saveConfiguration({
			providerId: "gemini",
			modelId: "gemini-2.5-flash",
			apiFormat: "openai-responses",
		});

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);

		const textOnlyCard = Array.from(
			root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"),
		).find((card) => card.dataset.aiConfigurationCard === textOnlyConfig.id);

		expect(textOnlyCard?.textContent).not.toContain("基础表情反馈可用");
		expect(textOnlyCard?.textContent).not.toContain("结构化动作建议");
		expect(textOnlyCard?.textContent).not.toContain("emoji");
	});

	it("resets request format to the provider preset default when switching providers", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "gemini",
			modelId: "gemini-2.5-flash",
			apiFormat: "openai-responses",
		});

		await mountApp(root, {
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

		expect(apiFormatSelect.value).toBe("openai-responses");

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
		]);
		expect(getAiModelOptionValues(root)).toEqual(["claude-sonnet-4-6", "claude-haiku-4-5"]);
	});

	it("updates OpenAI-compatible model recommendations when request format changes", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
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

		expect(getAiModelOptionValues(root)).toEqual(["gpt-4o-mini", "gpt-4.1-mini", "local-model"]);

		const rerenderedApiFormatSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="apiFormat"]',
		);
		if (!rerenderedApiFormatSelect) {
			throw new Error("Expected rerendered AI request format control to mount");
		}
		rerenderedApiFormatSelect.value = "openai-chat-completions";
		rerenderedApiFormatSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(getAiModelOptionValues(root)).toEqual([
			"gpt-4o-mini",
			"gpt-4.1-mini",
			"local-model",
		]);
	});

	it("saves OpenAI settings, clears the key input, and reports success", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const aiConnectionTester = vi.fn();

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester,
		});
		openAiPanel(root);
		openAiSettingsForm(root);
		root.querySelector<HTMLButtonElement>('[data-ai-model-list-remove="gpt-4o-mini"]')?.click();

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

		await waitForUi(() =>
			expect(aiCredentialStore.getCredential(aiSettingsStore.getSnapshot().credentialRef ?? "openai", "openai")).toBe(
				"openai-test-key",
			),
		);
		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
			providerId: "openai",
			servicePresetId: "openai",
			apiFormat: "openai-responses",
			modelId: "gpt-4.1-mini",
		});
		await waitForUi(() => {
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		});
		expect(
			root.querySelector("[data-ai-configuration-card]")?.textContent,
		).toContain("密钥已保存");
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(
			1,
		);
		expect(root.textContent).toContain("gpt-4.1-mini");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "AI 配置已保存",
			message: "模型已保存；本次未发送验证请求。",
			tone: "success",
		});
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain(
			"openai-test-key",
		);
		expect(aiConnectionTester).not.toHaveBeenCalled();
	});

	it("stages clearing the old key and lets a replacement key supersede that draft change", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai",
			modelId: "gpt-4.1-mini",
		});
		const baseCredentialStore = createMemoryAiCredentialStore({
			[configuration.credentialRef]: "old-key",
		});
		const setCredential = vi.fn(baseCredentialStore.setCredential);
		const deleteCredential = vi.fn(baseCredentialStore.deleteCredential);
		const aiCredentialStore: AiCredentialStore = {
			...baseCredentialStore,
			setCredential,
			deleteCredential,
		};

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});
		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.click();

		const clearAction = root.querySelector<HTMLButtonElement>("[data-ai-credential-clear]");
		const form = root.querySelector<HTMLFormElement>("[data-ai-settings-form]");
		const apiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		if (!clearAction || !form || !apiKeyInput) {
			throw new Error("Expected credential clear controls to mount");
		}

		clearAction.click();
		await Promise.resolve();
		expect(deleteCredential).not.toHaveBeenCalled();
		expect(aiCredentialStore.getCredential(configuration.credentialRef)).toBe("old-key");
		expect(root.querySelector("[data-ai-credential-clear]")?.textContent).toContain("撤销清除 Key");

		const nextApiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		const nextSaveAction = root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]");
		if (!nextApiKeyInput || !nextSaveAction) {
			throw new Error("Expected unlocked credential save controls to mount");
		}
		nextApiKeyInput.value = "replacement-key";
		nextApiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		nextSaveAction.click();
		await waitForUi(() => expect(setCredential).toHaveBeenCalledTimes(1));
		expect(setCredential).toHaveBeenCalledWith(configuration.credentialRef, "replacement-key");
		expect(deleteCredential).not.toHaveBeenCalled();
		expect(aiCredentialStore.getCredential(configuration.credentialRef)).toBe("replacement-key");
	});

	it("explains why test-and-save is disabled in the connection form", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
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
		expect(root.querySelector<HTMLElement>('[data-ai-field-feedback="credential"]')?.hidden).toBe(true);
		expect(testSaveAction.getAttribute("aria-describedby")).toBe(disabledReason.id);
		// ZP-2026-0097.3：字段反馈 / footer 说明 / 测试保存状态消费共享 danger 字段反馈基线。
		for (const feedback of Array.from(root.querySelectorAll<HTMLElement>(".pet-ai-config-field-feedback"))) {
			expect(feedback.classList.contains("pet-ui-field-feedback")).toBe(true);
			expect(feedback.classList.contains("pet-ui-field-feedback--danger")).toBe(true);
		}
		expect(disabledReason.classList.contains("pet-ui-field-feedback--danger")).toBe(true);
		const footerNotes = Array.from(root.querySelectorAll<HTMLElement>(".pet-ai-config-dialog__footer-note"));
		expect(footerNotes.length).toBeGreaterThan(0);
		for (const note of footerNotes) {
			expect(note.textContent?.trim()).not.toBe("");
		}
		expect(root.querySelector<HTMLElement>("[data-ai-connection-test-risk]")?.textContent).toContain("可能消耗");

		apiKeyInput.value = "openai-compatible-key";
		apiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		expect(testSaveAction.disabled).toBe(true);
		expect(disabledReason.textContent).toContain("缺少 API 地址");
		expect(root.querySelector<HTMLElement>('[data-ai-field-feedback="baseURL"]')?.hidden).toBe(true);

		baseUrlInput.value = "https://api.example.com/v1";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		expect(testSaveAction.disabled).toBe(false);

		modelInput.value = "";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		expect(testSaveAction.disabled).toBe(true);
		expect(disabledReason.textContent).toContain("需要选择或输入测试模型");
		expect(root.querySelector<HTMLElement>('[data-ai-field-feedback="modelId"]')?.hidden).toBe(true);
	});

	it.each([
		{ presetId: "ollama", modelId: "llama3.2", baseURL: "http://localhost:11434/v1", status: "无需密钥" },
		{ presetId: "vllm", modelId: "local-model", baseURL: "http://localhost:8000/v1", status: "密钥可选" },
	])("does not report a missing key for a local $presetId connection", async ({ presetId, modelId, baseURL, status }) => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: presetId,
			modelId,
			apiFormat: "openai-chat-completions",
			baseURL,
		});
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
		});
		openAiPanel(root);

		const connection = root.querySelector("[data-ai-configuration-card]");
		expect(connection?.textContent).toContain(status);
		expect(connection?.querySelector('[data-ai-credential-missing="true"]')).toBeNull();
		expect(connection?.textContent).not.toContain("待填写密钥");
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.click();
		const keyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		if (presetId === "ollama") {
			expect(keyInput).toBeNull();
		} else {
			expect(keyInput).not.toBeNull();
			expect(keyInput?.required).toBe(false);
		}
		expect(root.querySelector("[data-ai-settings-dialog]")?.textContent).not.toContain("缺少 API Key");
	});

	it("allows testing and saving a local Ollama connection without an API key", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		await mountApp(root, {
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

		await waitForUi(() => {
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

	it("saves a custom OpenAI-compatible service without authentication (ZP-2026-0087)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];
		const discoveryCalls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		await mountApp(root, {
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
					credentialSource: "not-required",
				});
			},
			aiModelDiscoverer(input) {
				discoveryCalls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					baseURL: input.baseURL,
					apiFormat: "openai-responses",
					endpointPath: "GET /models",
					models: [
						{ id: "gateway-model", displayName: "Gateway Model", source: "remote" },
					],
					lastSeenAt: "2026-09-28T00:00:00.000Z",
				});
			},
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const authPolicySelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="authPolicy"]',
		);
		if (!authPolicySelect) {
			throw new Error("Expected custom service auth policy select to mount");
		}

		expect(authPolicySelect.value).toBe("required");
		expect(root.querySelector("[data-ai-credential-input]")).not.toBeNull();

		authPolicySelect.value = "none";
		authPolicySelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(root.querySelector("[data-ai-credential-input]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-dialog]")?.textContent).toContain("无需 API Key");

		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		if (!baseUrlInput) {
			throw new Error("Expected custom service API address input to mount");
		}
		baseUrlInput.value = "http://gateway.internal/v1";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));

		// 无 Key 自定义服务同样可以按无鉴权策略发现模型。
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => {
			expect(getAiModelOptionValues(root)).toContain("gateway-model");
		});
		expect(discoveryCalls).toEqual([
			expect.objectContaining({
				providerId: "openai-compatible",
				servicePresetId: "custom-openai-compatible",
				baseURL: "http://gateway.internal/v1",
				authPolicy: "none",
				credentialPolicy: "none",
			}),
		]);

		const testSaveAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-test-save]",
		);
		expect(testSaveAction?.disabled).toBe(false);
		testSaveAction?.click();

		await waitForUi(() => {
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		});

		expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toMatchObject({
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			apiFormat: "openai-responses",
			baseURL: "http://gateway.internal/v1",
			authPolicy: "none",
		});
		expect(withoutCredentialRefs(calls)).toEqual([
			expect.objectContaining({
				providerId: "openai-compatible",
				servicePresetId: "custom-openai-compatible",
				baseURL: "http://gateway.internal/v1",
				credentialPolicy: "none",
			}),
		]);
		expect(JSON.stringify(aiCredentialStore.getSnapshot())).toBe("{}");
		expect(root.querySelector("[data-ai-configuration-card]")?.textContent).toContain("无需密钥");
	});

	it("edits a cloud service regional API address from the explicit entry (ZP-2026-0087)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "qwen-dashscope");

		expect(root.querySelector('[data-ai-setting="baseURL"]')).toBeNull();
		const summaryRow = root.querySelector<HTMLElement>("[data-ai-api-address-summary-row]");
		expect(summaryRow?.textContent).toContain("Qwen / DashScope 默认 API 地址");
		expect(summaryRow?.textContent).toContain("dashscope.aliyuncs.com");

		root.querySelector<HTMLButtonElement>("[data-ai-api-address-edit]")?.click();

		const baseUrlInput = root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]');
		if (!baseUrlInput) {
			throw new Error("Expected API address input to mount after the explicit entry");
		}
		expect(baseUrlInput.value).toBe("https://dashscope.aliyuncs.com/compatible-mode/v1");
		expect(summaryRow && root.contains(summaryRow)).toBe(false);

		// 展开态在与地址无关的重渲染后保持。
		const recommendedToggle = root.querySelector<HTMLInputElement>("[data-ai-recommended-model]");
		recommendedToggle?.dispatchEvent(new Event("change", { bubbles: true }));
		expect(root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]')).not.toBeNull();

		const regionalBaseUrlInput = root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]')!;
		regionalBaseUrlInput.value = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
		regionalBaseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));
		expect(root.querySelector("[data-ai-effective-base-url]")?.textContent).toContain(
			"dashscope-intl.aliyuncs.com",
		);

		const apiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		if (apiKeyInput) {
			apiKeyInput.value = "dashscope-key";
		}
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();

		await waitForUi(() => {
			expect(aiSettingsStore.getConfigurations()).toHaveLength(1);
		});
		expect(aiSettingsStore.getConfigurations()[0]).toMatchObject({
			providerId: "openai-compatible",
			servicePresetId: "qwen-dashscope",
			baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
		});
	});

	it("collapses the API address entry when switching service presets (ZP-2026-0087)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "deepseek");

		root.querySelector<HTMLButtonElement>("[data-ai-api-address-edit]")?.click();
		expect(root.querySelector('[data-ai-setting="baseURL"]')).not.toBeNull();

		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		if (!servicePresetSelect) {
			throw new Error("Expected service preset select to mount");
		}
		servicePresetSelect.value = "moonshot-kimi";
		servicePresetSelect.dispatchEvent(new Event("change", { bubbles: true }));

		// 切换后回到隐藏态，地址替换为新预设默认而不是沿用旧值。
		expect(root.querySelector('[data-ai-setting="baseURL"]')).toBeNull();
		expect(root.querySelector("[data-ai-api-address-summary-row]")?.textContent).toContain(
			"api.moonshot.ai",
		);
	});

	it("points out invalid API addresses before testing or saving (ZP-2026-0087)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		const apiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		const testSaveAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-test-save]",
		);
		const disabledReason = root.querySelector<HTMLElement>("[data-ai-test-save-disabled-reason]");
		if (!apiKeyInput || !testSaveAction || !disabledReason) {
			throw new Error("Expected test-and-save controls to mount");
		}

		apiKeyInput.value = "openai-compatible-key";
		apiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));

		const typeInvalidAddress = (value: string): void => {
			const input = root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]');
			if (!input) {
				throw new Error("Expected API address input to mount");
			}
			input.value = value;
			input.dispatchEvent(new Event("input", { bubbles: true }));
		};

		// 缺少协议：无法解析。
		typeInvalidAddress("api.example.com/v1");
		expect(testSaveAction.disabled).toBe(true);
		expect(disabledReason.textContent).toContain("http:// 或 https://");

		// 错误协议。
		typeInvalidAddress("ftp://api.example.com/v1");
		expect(testSaveAction.disabled).toBe(true);
		expect(disabledReason.textContent).toContain("仅支持 http/https");

		// 凭据不能藏在地址的 userinfo、query 或 fragment 中；仅保存也必须被拦截。
		for (const invalidAddress of [
			"https://user:pass@api.example.com/v1",
			"https://api.example.com/v1?api_key=secret",
			"https://api.example.com/v1#responses",
		]) {
			typeInvalidAddress(invalidAddress);
			expect(testSaveAction.disabled).toBe(true);
		}

		// 仅保存同样被拦截，且连接不落盘。
		typeInvalidAddress("ftp://api.example.com/v1");
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();
		await waitForUi(() => {
			expect(toastControllerShowMock).toHaveBeenCalledWith(
				expect.objectContaining({ title: "配置无法保存" }),
			);
		});
		expect(aiSettingsStore.getConfigurations()).toHaveLength(0);
		expect(
			root.querySelector<HTMLElement>('[data-ai-field-feedback="baseURL"]')?.textContent,
		).toContain("仅支持 http/https");

		// 端点后缀：不阻断，但保存前明确说明会规范化。
		typeInvalidAddress("https://api.example.com/v1/chat/completions");
		expect(testSaveAction.disabled).toBe(false);
		expect(disabledReason.hidden).toBe(false);
		expect(disabledReason.textContent).toContain("API 根地址");
		expect(disabledReason.textContent).toContain("自动去掉");
	});

	it("does not silently reuse the stored key when switching presets on an edited connection (ZP-2026-0087)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const savedDeepseek = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			servicePresetId: "deepseek",
			serviceName: "DeepSeek 工作号",
			modelId: "deepseek-v4-flash",
			apiFormat: "openai-chat-completions",
			baseURL: "https://api.deepseek.com",
		});
		await aiCredentialStore.setCredential(savedDeepseek.credentialRef, "deepseek-key");

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester(input) {
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					modelId: input.modelId,
					apiFormat: "openai-chat-completions",
					endpointKind: "chat-completions",
					credentialSource: "stored",
				});
			},
		});
		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.click();

		const apiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		const servicePresetSelect = root.querySelector<HTMLSelectElement>(
			'[data-ai-setting="servicePresetId"]',
		);
		if (!apiKeyInput || !servicePresetSelect) {
			throw new Error("Expected edit connection controls to mount");
		}

		// 编辑态下已保存的 Key 显示“留空保留原密钥”。
		expect(apiKeyInput.placeholder).toContain("已保存，留空保留原密钥");
		expect(root.querySelector("[data-ai-settings-dialog]")?.textContent).toContain("编辑服务");

		servicePresetSelect.value = "moonshot-kimi";
		servicePresetSelect.dispatchEvent(new Event("change", { bubbles: true }));

		// 切换预设：编辑态分离为新建连接，旧 Key 不带入。
		const dialog = root.querySelector<HTMLElement>("[data-ai-settings-dialog]");
		expect(dialog?.textContent).toContain("添加模型");
		const rerenderedApiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		expect(rerenderedApiKeyInput?.value).toBe("");
		expect(rerenderedApiKeyInput?.placeholder).not.toContain("已保存");
		expect(
			root.querySelector<HTMLElement>("[data-ai-test-save-disabled-reason]")?.textContent,
		).toContain("缺少 API Key");
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "已切换服务商" }),
		);

		// 输入新服务的 Key 后测试并保存：生成新连接，原连接与旧 Key 保持不变。
		const finalApiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		if (!finalApiKeyInput) {
			throw new Error("Expected credential input to remount");
		}
		finalApiKeyInput.value = "moonshot-key";
		finalApiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-test-save]")?.click();

		await waitForUi(() => {
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		});
		const configurations = aiSettingsStore.getConfigurations();
		expect(configurations).toHaveLength(2);
		const moonshot = configurations.find(
			(configuration) => configuration.servicePresetId === "moonshot-kimi",
		);
		if (!moonshot) {
			throw new Error("Expected moonshot connection to be saved");
		}
		expect(moonshot.credentialRef).not.toBe(savedDeepseek.credentialRef);
		expect(
			aiCredentialStore.getCredential(moonshot.credentialRef, "openai-compatible"),
		).toBe("moonshot-key");
		expect(
			aiCredentialStore.getCredential(savedDeepseek.credentialRef, "openai-compatible"),
		).toBe("deepseek-key");
		expect(configurations.find((configuration) => configuration.id === savedDeepseek.id))
			?.toMatchObject({ serviceName: "DeepSeek 工作号" });
	});

	it("saves a connection and verifies its selected model before returning to the pool", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		await mountApp(root, {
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

		await waitForUi(() => {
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
		expect(aiSettingsStore.getConfigurations()[0].modelDiscovery).toEqual({ type: "openai-models" });
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "AI 配置已保存",
			message: "已验证 1 个模型，全部通过。",
			tone: "success",
		});
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain("openai-compatible-key");
	});

	it("returns a failed edited model to the pool without changing the recent chat selection", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({ providerId: "openai", modelId: "gpt-4o-mini" });
		const otherConnection = aiSettingsStore.saveConfiguration({ providerId: "anthropic", modelId: "claude-sonnet-4-5" });
		const aiCredentialStore = createMemoryAiCredentialStore();
		await aiCredentialStore.setCredential(otherConnection.credentialRef, "other-key");
		const lastUsedModel = aiSettingsStore.getLastUsedModel();
		const calls: unknown[] = [];
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await mountApp(root, {
			appearance: createTestAppearance(), storage, aiSettingsStore, aiCredentialStore,
			aiConnectionTester: async (input) => {
				calls.push(input);
				return { ok: false, providerId: input.providerId, modelId: input.modelId, apiFormat: "anthropic-messages", endpointKind: "messages", credentialSource: "stored", errorKind: "model-unavailable" };
			},
		});
		openAiPanel(root);
		Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-edit]")).find((button) => button.dataset.aiConfigurationEdit === otherConnection.id)!.click();
		const replacementKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!;
		replacementKeyInput.value = "replacement-other-key";
		replacementKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-test-save]")!.click();
		await waitForUi(() => {
			expect(aiSettingsStore.getConfigurations().find((configuration) => configuration.id === otherConnection.id)?.connectionTest?.ok).toBe(false);
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		});
		expect(calls).toEqual([expect.objectContaining({ providerId: "anthropic", modelId: "claude-sonnet-4-5", credentialRef: otherConnection.credentialRef })]);
		root.querySelector<HTMLButtonElement>("[data-ai-services-close]")?.click();
		expect(Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-row]")).map((row) => ({
			configurationId: row.dataset.configurationId,
			modelId: row.dataset.modelId,
			status: row.querySelector("[data-ai-model-status]")?.textContent,
		}))).toContainEqual({ configurationId: otherConnection.id, modelId: "claude-sonnet-4-5", status: "测试失败" });
		expect(aiSettingsStore.getLastUsedModel()).toEqual(lastUsedModel);
		expect(aiSettingsStore.getConfigurations().find((configuration) => configuration.id === otherConnection.id)?.connectionTest).toMatchObject({ ok: false, modelId: "claude-sonnet-4-5" });
	});

	it("keeps failed models saved and presents safe credential repair advice from the pool", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		await mountApp(root, {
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

		await waitForUi(() => {
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
			expect(aiSettingsStore.getConfigurations()[0]?.modelTests).toEqual([
				expect.objectContaining({ modelId: "gpt-4o-mini", ok: false, errorKind: "invalid-credential" }),
			]);
		});
		root.querySelector<HTMLButtonElement>("[data-ai-services-close]")?.click();
		expect(root.querySelector('[data-ai-model-status="failure"]')?.textContent).toBe("测试失败");
		root.querySelector<HTMLButtonElement>('[data-ai-model-action="test"]')?.click();
		await waitForUi(() => expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({
			title: "API Key 无效",
			message: expect.stringContaining("请检查 API Key"),
		})));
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

	// ZP-2026-0090：Coding Plan 端点上被拒的 Key 给出「套餐专用 Key」修复建议，
	// 而不是停留在通用「Key 被服务商拒绝」文案。
	it("maps a rejected coding plan key to the zhipu coding credential advice", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester(input) {
				return Promise.resolve({
					ok: false,
					providerId: input.providerId,
					modelId: input.modelId,
					apiFormat: "openai-chat-completions",
					endpointKind: "chat-completions",
					credentialSource: "stored",
					statusCode: 401,
					errorKind: "invalid-credential",
				});
			},
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "zhipu-glm-coding");

		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		const testSaveAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-test-save]",
		);
		if (!apiKeyInput || !testSaveAction) {
			throw new Error("Expected zhipu coding form controls to mount");
		}

		apiKeyInput.value = "zhipu-coding-key";
		apiKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
		testSaveAction.click();

		await waitForUi(() => {
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
			expect(aiSettingsStore.getConfigurations()[0]?.modelTests?.[0]).toMatchObject({ ok: false, errorKind: "invalid-credential" });
		});
		root.querySelector<HTMLButtonElement>("[data-ai-services-close]")?.click();
		root.querySelector<HTMLButtonElement>('[data-ai-model-action="test"]')?.click();
		await waitForUi(() => expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({
			title: "API Key 无效",
			message: expect.stringContaining("编程套餐专用 Key"),
		})));
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).toContain("不通用");
		expect(root.textContent).not.toContain("zhipu-coding-key");
	});

	// ZP-2026-0090：已保存连接卡片上的行内测试失败时，toast 复用同一智谱修复建议契约。
	it("shows the zhipu coding advice in the saved connection test toast", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const codingConnection = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			servicePresetId: "zhipu-glm-coding",
			modelId: "glm-5.3",
			baseURL: "https://open.bigmodel.cn/api/coding/paas/v4",
		});
		const aiCredentialStore = createMemoryAiCredentialStore();
		await aiCredentialStore.setCredential(codingConnection.credentialRef, "zhipu-coding-key");

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester(input) {
				return Promise.resolve({
					ok: false,
					providerId: input.providerId,
					modelId: input.modelId,
					apiFormat: "openai-chat-completions",
					endpointKind: "chat-completions",
					credentialSource: "stored",
					statusCode: 401,
					errorKind: "invalid-credential",
				});
			},
		});
		openAiPanel(root);

		const testAction = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-test]"))
			.find((button) => button.dataset.aiConfigurationTest === codingConnection.id);
		if (!testAction) {
			throw new Error("Expected saved zhipu coding connection test action to mount");
		}
		testAction.click();

		await waitForUi(() => {
			expect(
				aiSettingsStore.getConfigurations().find((configuration) => configuration.id === codingConnection.id)
					?.connectionTest?.ok,
			).toBe(false);
		});
		expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({
			title: "API Key 无效",
			message: expect.stringContaining("编程套餐专用 Key"),
		}));
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain("zhipu-coding-key");
	});

	// ZP-2026-0090：选择了 Coding Plan 预设却粘贴通用端点时，在测试前就提示端点错配。
	it("flags a coding plan preset pointed at the general zhipu endpoint before testing", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore: createMemoryAiSettingsStore(),
		});
		openAiPanel(root);
		openAiSettingsFormForPreset(root, "zhipu-glm-coding");

		// 展开地址编辑并粘贴通用端点。
		root.querySelector<HTMLButtonElement>("[data-ai-api-address-edit]")?.click();
		const baseUrlInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="baseURL"]',
		);
		if (!baseUrlInput) {
			throw new Error("Expected zhipu coding API address input to mount");
		}
		baseUrlInput.value = "https://open.bigmodel.cn/api/paas/v4/chat/completions";
		baseUrlInput.dispatchEvent(new Event("input", { bubbles: true }));

		await waitForUi(() => {
			expect(root.querySelector('[data-ai-field-feedback="baseURL"]')?.textContent).toContain(
				"Coding 套餐必须使用",
			);
		});
		expect(root.querySelector('[data-ai-field-feedback="baseURL"]')?.textContent).toContain(
			"https://open.bigmodel.cn/api/coding/paas/v4",
		);
	});

	it("saves an explicit OpenAI-compatible chat-completions configuration", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();

		await mountApp(root, {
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
		root.querySelector<HTMLButtonElement>('[data-ai-model-list-remove="gpt-4o-mini"]')?.click();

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

		await waitForUi(() =>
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
		expect(root.textContent).not.toContain("OpenAI Chat Completions");
		expect(root.querySelector("[data-diagnostics-export]")).not.toBeNull();
	});

	it("normalizes pasted OpenCode Go endpoint URLs to the API root path", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();

		await mountApp(root, {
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

		await waitForUi(() =>
			expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
				providerId: "openai-compatible",
				servicePresetId: "opencode-go",
				modelId: "kimi-k3",
				apiFormat: "openai-chat-completions",
				baseURL: "https://opencode.ai/inference/go/openai/v1",
			}),
		);
		expect(root.textContent).not.toContain("https://opencode.ai/inference/go/openai/v1");
		openAdvancedPanel(root);
		expect(root.textContent).not.toContain("https://opencode.ai/inference/go/openai/v1");
		expect(root.textContent).not.toContain("https://opencode.ai/inference/go/openai/v1/chat/completions");
		expect(root.querySelector("[data-diagnostics-export]")).not.toBeNull();
	});

	it("reports OpenAI credential persistence failures without leaking the key", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const setCredential = vi.fn(async () => {
			throw new Error("raw provider body with openai-failing-key");
		});
		aiCredentialStore.setCredential = setCredential;

		await mountApp(root, {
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

		await waitForUi(() => {
			expect(toastControllerShowMock).toHaveBeenCalledWith({
				title: "AI 配置保存失败",
				message: "配置或本机 Key 暂时无法保存，草稿已保留，请检查后重试。",
			});
		});
		expect(setCredential).toHaveBeenCalledWith(
			expect.stringMatching(/^ai-connection:/),
			"openai-failing-key",
		);
		expect(aiSettingsStore.getConfigurations()).toEqual([]);
		expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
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

	it("keeps an edited connection when its earlier key still works after a failed key write", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			serviceName: "ICU",
			modelId: "gpt-5.4",
			apiFormat: "openai-responses",
			baseURL: "https://rehdasu.cn/v1",
			models: [
				{ id: "gpt-5.4", enabled: true, source: "manual" },
			],
		});
		const originalConfiguration = aiSettingsStore.getConfigurations()[0];
		if (!originalConfiguration) {
			throw new Error("Expected seeded AI configuration");
		}
		const aiCredentialStore = createMemoryAiCredentialStore();
		aiCredentialStore.setCredential(originalConfiguration.credentialRef, "earlier-icu-key");
		aiCredentialStore.setCredential = vi.fn(async () => {
			throw new Error("keychain unavailable");
		});

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});
		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.click();

		const serviceNameInput = root.querySelector<HTMLInputElement>(
			'[data-ai-setting="serviceName"]',
		);
		const apiKeyInput = root.querySelector<HTMLInputElement>(
			"[data-ai-credential-input]",
		);
		const saveConfigAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-configuration-save]",
		);
		if (!serviceNameInput || !apiKeyInput || !saveConfigAction) {
			throw new Error("Expected edit connection controls to mount");
		}

		serviceNameInput.value = "ICU Renamed";
		serviceNameInput.dispatchEvent(new Event("input", { bubbles: true }));
		apiKeyInput.value = "replacement-key";
		saveConfigAction.click();

		await waitForUi(() => {
			expect(toastControllerShowMock).toHaveBeenCalledWith({
				title: "AI 配置保存失败",
				message: "配置或本机 Key 暂时无法保存，草稿已保留，请检查后重试。",
			});
		});
		expect(aiSettingsStore.getConfigurations()).toHaveLength(1);
		expect(aiSettingsStore.getConfigurations()[0]).toMatchObject({
			id: originalConfiguration.id,
			serviceName: "ICU",
		});
		expect(aiCredentialStore.getCredential(originalConfiguration.credentialRef, "openai-compatible"))
			.toBe("earlier-icu-key");
	});

	it("reports settings disk persistence failures without showing save success", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const flush = vi.fn(async () => {
			throw new Error("disk full");
		});
		aiSettingsStore.flush = flush;

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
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
		apiKeyInput.value = "openai-session-key";
		saveConfigAction.click();

		await waitForUi(() => {
			expect(toastControllerShowMock).toHaveBeenCalledWith({
				title: "AI 配置未能写入本机磁盘",
				message: "当前会话中的修改可能在重启后丢失；草稿已保留，请检查本机存储后重试。",
			});
		});
		expect(flush).toHaveBeenCalledTimes(1);
		expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
		expect(aiSettingsStore.getConfigurations()).toHaveLength(1);
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({
				title: "AI 配置已保存",
			}),
		);
	});

	it("does not render model-list refresh status for built-in providers", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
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

	it("uses static OpenAI-compatible recommendations when toggling away and back", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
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

	it("does not persist provider settings or credentials when showing static model recommendations", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
		});
		const aiCredentialStore = createMemoryAiCredentialStore({
			"openai-compatible": "stored-compatible-key",
		});
		const initialSnapshot = aiSettingsStore.getSnapshot();
		const initialConfigurations = aiSettingsStore.getConfigurations();

		await mountApp(root, {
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
	  vi.stubGlobal("localStorage", storage);
		const maliciousModelId = '</span><img data-ai-model-xss src="x" />';
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
		});

		await mountApp(root, {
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
		await waitForUi(() => {
			expect(aiSettingsStore.getConfigurations().some((configuration) => configuration.modelId === maliciousModelId)).toBe(true);
		});

		expect(root.querySelector("[data-ai-model-xss]")).toBeNull();
		expect(
			root.querySelector('[data-console-panel="ai"]')?.textContent,
		).toContain(maliciousModelId);
	});

	it("navigates connection menus with the keyboard and restores focus on Escape", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: "ollama",
			modelId: "llama3.2",
			baseURL: "http://localhost:11434/v1",
		});
		const activeConfigurationId = aiSettingsStore.getActiveConfigurationId();
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const cleanup = await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		try {
			openAiPanel(root);
			const trigger = root.querySelector<HTMLButtonElement>("[data-ai-configuration-menu-trigger]");
			const menu = root.querySelector<HTMLElement>("[data-ai-configuration-menu]");
			if (!trigger || !menu) throw new Error("Expected connection menu controls to mount");
			const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
			expect(items.map((item) => item.textContent?.trim())).toEqual([
				"查看概览",
			]);
			// 菜单项只消费共享 menu item 基线，不再携带 context-menu 兼容 class。
			expect(items[0].classList.contains("pet-ui-menu__item")).toBe(true);
			expect(items[0].classList.contains("pet-context-menu__action")).toBe(false);
			expect(root.querySelector("[data-ai-configuration-delete]")?.closest('[role="menu"]')).toBeNull();
			expect(root.querySelector("[data-ai-configuration-delete]")?.textContent).toBe("删除服务商");
			// 连接卡行内操作消费 ghost + compact 具名变体。
			const cardActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>(".pet-ai-config-card__actions > button.pet-console-button:not(.pet-ui-menu-trigger)"),
			);
			expect(cardActions.length).toBeGreaterThan(0);
			for (const action of cardActions) {
				expect(action.classList.contains("pet-ui-button--ghost")).toBe(true);
				expect(action.classList.contains("pet-ui-button--compact")).toBe(true);
			}
			expect(menu.hidden).toBe(true);
			trigger.focus();
			trigger.click();
			expect(menu.hidden).toBe(false);
			expect(trigger.getAttribute("aria-expanded")).toBe("true");
			expect(document.activeElement).toBe(items[0]);

			const pressKey = (key: string): void => {
				const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
				document.activeElement?.dispatchEvent(event);
				expect(event.defaultPrevented).toBe(true);
			};
			pressKey("ArrowDown");
			expect(document.activeElement).toBe(items[0]);
			pressKey("End");
			expect(document.activeElement).toBe(items[items.length - 1]);
			pressKey("ArrowDown");
			expect(document.activeElement).toBe(items[0]);
			pressKey("ArrowUp");
			expect(document.activeElement).toBe(items[items.length - 1]);
			pressKey("Home");
			expect(document.activeElement).toBe(items[0]);
			pressKey("Escape");
			expect(menu.hidden).toBe(true);
			expect(trigger.getAttribute("aria-expanded")).toBe("false");
			expect(document.activeElement).toBe(trigger);
			expect(aiSettingsStore.getActiveConfigurationId()).toBe(activeConfigurationId);
			expect(aiSettingsStore.getConfigurations()).toHaveLength(1);
		} finally {
			cleanup();
			root.remove();
		}
	});

	it("tests and deletes a saved connection without selecting it for chat", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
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

		await mountApp(root, {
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
		const previousSelection = aiSettingsStore.getLastUsedModel();
		const testAction = findConfigurationAction("data-ai-configuration-test");
		expect(findConfigurationAction("data-ai-configuration-activate")).toBeUndefined();
		expect(findConfigurationAction("data-ai-configuration-deactivate")).toBeUndefined();
		expect(findConfigurationCard()?.dataset.aiConfigurationActive).toBeUndefined();
		expect(testAction?.closest('[role="menu"]')).toBeNull();
		testAction?.click();

		await waitForUi(() => {
			expect(calls).toHaveLength(1);
		});
		expect(aiSettingsStore.getLastUsedModel()).toEqual(previousSelection);
		await waitForUi(() => expect(findConfigurationCard()?.textContent).toContain("已验证"));
		expect(aiSettingsStore.getConfigurations().find((configuration) => configuration.id === anthropicConfig.id)?.connectionTest).toMatchObject({ ok: true, modelId: "claude-sonnet-4-5", testedAt: expect.any(String) });
		expect(findConfigurationCard()?.textContent).not.toContain("secret");
		expect(root.querySelector("[data-ai-connection-diagnostic]")).toBeNull();
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({
				title: "正在测试 AI 连接",
				message: expect.stringContaining("anthropic / claude-sonnet-4-5"),
				durationMs: 2200,
			}),
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({
				title: "连接正常",
				message: "anthropic / claude-sonnet-4-5 可以使用。",
				tone: "success",
				durationMs: 5200,
				action: expect.objectContaining({
					label: "复制摘要",
				}),
			}),
		);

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
		expect(root.querySelector("[data-diagnostics-export]")).not.toBeNull();
		expect(root.querySelector("[data-ai-connection-diagnostic]")).toBeNull();
		expect(root.textContent).not.toContain("Anthropic Messages");
		expect(root.textContent).not.toContain("POST /messages");
		expect(root.textContent).not.toContain("z-pet-local-file");
		expect(root.textContent).not.toContain("https://api.anthropic.com/v1");
		expect(root.textContent).not.toContain("secret");
		expect(root.querySelector("[data-ai-connection-diagnostic-copy]")).toBeNull();

		openAiPanel(root);
		findConfigurationAction("data-ai-configuration-delete")?.click();

		// ZP-2026-0085：删除先进入确认框；无已保存 Key 的连接不提供清理选项。
		const deleteDialog = root.querySelector<HTMLElement>("[data-ai-configuration-delete-dialog]");
		expect(deleteDialog).not.toBeNull();
		expect(root.querySelector<HTMLInputElement>("[data-ai-configuration-delete-credential]")).toBeNull();
		expect(root.textContent).toContain("没有已保存的本机 API Key");
		// 未确认前配置仍在
		expect(aiSettingsStore.getConfigurations()).toHaveLength(2);

		root.querySelector<HTMLButtonElement>("[data-ai-configuration-delete-confirm]")?.click();

		await waitForUi(() => {
			expect(root.textContent).not.toContain("claude-sonnet-4-5");
			expect(aiSettingsStore.getConfigurations()).toHaveLength(1);
		});
	});

	it("deletes the local credential only when the user opts in and explains retention (ZP-2026-0085)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const keptConnection = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "Kept key",
			modelId: "gpt-4o-mini",
		});
		const removedConnection = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "Removed key",
			modelId: "gpt-4o-mini",
		});
		aiCredentialStore.setCredential(keptConnection.credentialRef, "kept-key");
		aiCredentialStore.setCredential(removedConnection.credentialRef, "removed-key");
		// 旧 provider id fallback key：删除连接勾选清理时应一并移除。
		aiCredentialStore.setCredential("openai-compatible", "legacy-provider-key");

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester: () => Promise.resolve({
				ok: true,
				providerId: "openai-compatible",
				modelId: "gpt-4o-mini",
				baseURL: "",
				apiFormat: "openai-responses",
				endpointKind: "responses",
				credentialSource: "not-required",
			}),
		});

		openAiPanel(root);

		const deleteActionFor = (configurationId: string): HTMLButtonElement | undefined =>
			Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-delete]"))
				.find((action) => action.dataset.aiConfigurationDelete === configurationId);

		// 保留凭据：取消勾选后确认，Key 保留并提示保留原因。
		deleteActionFor(removedConnection.id)?.click();
		const keepCredentialCheckbox = root.querySelector<HTMLInputElement>("[data-ai-configuration-delete-credential]");
		expect(keepCredentialCheckbox).not.toBeNull();
		keepCredentialCheckbox!.checked = false;
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-delete-confirm]")?.click();

		expect(aiSettingsStore.getConfigurations().map((configuration) => configuration.id)).not.toContain(removedConnection.id);
		expect(aiCredentialStore.getCredential(removedConnection.credentialRef)).toBe("removed-key");
		await waitForUi(() => expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "AI 连接已删除", message: expect.stringContaining("保留了本机 API Key") }),
		));

		// 清理凭据：保持勾选确认，连接级 ref 与旧 provider id key 一并删除。
		deleteActionFor(keptConnection.id)?.click();
		expect(root.querySelector<HTMLInputElement>("[data-ai-configuration-delete-credential]")?.checked).toBe(true);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-delete-confirm]")?.click();

		await waitForUi(() => {
			expect(aiCredentialStore.getCredential(keptConnection.credentialRef)).toBeUndefined();
			expect(aiCredentialStore.getCredential("openai-compatible")).toBeUndefined();
		});
	});

	it("keeps chat action diagnostics out of the visible diagnostics page", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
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

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openAiPanel(root);
		expect(root.querySelector("[data-ai-chat-action-diagnostic]")).toBeNull();
		openAdvancedPanel(root);

		expect(root.querySelector("[data-diagnostics-export]")).not.toBeNull();
		expect(root.querySelector("[data-ai-chat-action-diagnostic]")).toBeNull();
		expect(root.querySelector("[data-ai-chat-action-diagnostic-copy]")).toBeNull();
		expect(root.textContent).not.toContain("feedback-thinking");
		expect(root.textContent).not.toContain("sk-secret-value");
	});

	it("keeps recent AI chat failure diagnostics out of the visible diagnostics page", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountApp(root, {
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

		expect(root.querySelector("[data-diagnostics-export]")).not.toBeNull();
		expect(root.querySelector("[data-ai-chat-failure-diagnostic]")).toBeNull();
		expect(root.querySelector("[data-ai-chat-failure-diagnostic-copy]")).toBeNull();
		expect(root.textContent).not.toContain("最近聊天失败诊断");
		expect(root.textContent).not.toContain("openai/gpt-5.5");
		expect(root.textContent).not.toContain("404");
	});

	it("does not show empty or compatibility states for recent AI chat failures", async () => {
		const emptyRoot = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await mountApp(emptyRoot, {
			appearance: createTestAppearance(),
			storage,
			aiFailureDiagnosticsProvider: async () => [],
		});
		openAiPanel(emptyRoot);
		expect(emptyRoot.querySelector("[data-ai-chat-failure-diagnostic]")).toBeNull();
		openAdvancedPanel(emptyRoot);
		expect(emptyRoot.querySelector("[data-ai-chat-failure-diagnostic]")).toBeNull();
		expect(emptyRoot.textContent).not.toContain("暂无聊天失败诊断");

		const partialRoot = document.createElement("div");
		const partialStorage = createStorageStub();
		vi.stubGlobal("localStorage", partialStorage);
		await mountApp(partialRoot, {
			appearance: createTestAppearance(),
			storage: partialStorage,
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
		expect(partialRoot.querySelector("[data-ai-chat-failure-diagnostic]")).toBeNull();
		expect(partialRoot.textContent).not.toContain("缺少详细诊断");
	});

	it("keeps failed connection diagnostics out of the visible diagnostics page", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
		vi.stubGlobal("navigator", {
			clipboard: { writeText },
		});
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "gpt-4o-mini",
			baseURL: "https://api.example.com/v1",
		});

		await mountApp(root, {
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

		await waitForUi(() => {
			expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")?.disabled).toBe(false);
		});
		expect(root.querySelector("[data-ai-connection-diagnostic]")).toBeNull();
		// ZP-2026-0089：触发测试时同步披露真实请求 / 额度 / 限流风险。
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "正在测试 AI 连接",
			message: expect.stringContaining("openai-compatible / gpt-4o-mini"),
			durationMs: 2200,
		});
		expect(
			toastControllerShowMock.mock.calls
				.map((call) => (call as unknown as [PetConsoleToastOptions])[0])
				.find((options) => options.title === "正在测试 AI 连接")?.message,
		).toContain("真实请求");
		const toastOptions = toastControllerShowMock.mock.calls
			.map((call) => (call as unknown as [PetConsoleToastOptions])[0]);
		const resultToast = toastOptions
			.find((options) => options.title === "API Key 无效");
		expect(resultToast).toEqual(
			expect.objectContaining({
				message: "请检查 API Key 是否正确，或重新生成后保存。",
				tone: "neutral",
				durationMs: 5200,
				action: expect.objectContaining({
					label: "复制摘要",
				}),
			}),
		);
		if (!resultToast?.action) {
			throw new Error("Expected failed connection toast to provide a copy action");
		}
		resultToast.action.onClick();
		await waitForUi(() => {
			expect(writeText).toHaveBeenCalledWith(expect.stringContaining("结果: API Key 无效"));
		});
		const copiedSummary = String(writeText.mock.calls[0]?.[0] ?? "");
		expect(copiedSummary).toContain("HTTP: 401");
		expect(copiedSummary).toContain("API 地址: https://api.example.com/v1");
		expect(copiedSummary).not.toContain("api_key");
		expect(copiedSummary).not.toContain("secret");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "测试摘要已复制",
			message: "已复制脱敏后的连接测试结果。",
			tone: "success",
		});
		openAdvancedPanel(root);

		expect(root.querySelector("[data-diagnostics-export]")).not.toBeNull();
		expect(root.querySelector("[data-ai-connection-diagnostic]")).toBeNull();
		expect(root.textContent).not.toContain("请检查 API Key 是否正确，或重新生成后保存。");
		expect(root.textContent).not.toContain("HTTP");
		expect(root.textContent).not.toContain("401");
		expect(root.textContent).not.toContain("secret");
		expect(root.querySelector("[data-ai-connection-diagnostic-copy]")).toBeNull();
	});

	it("refreshes remote models as candidates in model management without enabling them (ZP-2026-0088)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "manual-model",
			modelIds: ["manual-model"],
			baseURL: "https://api.example.com/v1",
		});

		await mountApp(root, {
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
		openSavedModelAdder(root);

		const refreshAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-model-discovery-refresh]",
		);
		if (!refreshAction) {
			throw new Error("Expected model discovery refresh action to mount");
		}

		refreshAction.click();

		await waitForUi(() => {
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
		// 刷新只产生候选：远端模型不进入启用列表，手动模型保持不变。
		expect(
			Array.from(root.querySelectorAll("[data-ai-model-list-item]")).map((item) =>
				item.getAttribute("data-ai-model-list-item"),
			),
		).toEqual([]);
		const remoteAlphaInput = root.querySelector<HTMLInputElement>(
			'[data-ai-discovered-model="remote-alpha"]',
		);
		expect(remoteAlphaInput?.checked).toBe(false);
		expect(
			root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-enable-all]")
				?.textContent,
		).toContain("启用全部候选（1）");

		// 逐项勾选后才启用。
		if (remoteAlphaInput) {
			remoteAlphaInput.checked = true;
		}
		remoteAlphaInput?.dispatchEvent(new Event("change", { bubbles: true }));
		await waitForUi(() => {
			expect(
				Array.from(root.querySelectorAll("[data-ai-model-list-item]")).map((item) =>
					item.getAttribute("data-ai-model-list-item"),
				),
			).toEqual(["remote-alpha"]);
		});

		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();

		await waitForUi(() =>
			expect(withoutSnapshotModelMetadata(aiSettingsStore.getSnapshot())).toEqual({
				providerId: "openai-compatible",
				servicePresetId: "custom-openai-compatible",
				modelId: "manual-model",
				apiFormat: "openai-responses",
				baseURL: "https://api.example.com/v1",
			}),
		);
		const savedConfiguration = withoutCredentialRefs(aiSettingsStore.getConfigurations()[0]);
		expect(savedConfiguration).toMatchObject({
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
			// ZP-2026-0088：连接级发现记录随保存持久化（目录版本、时间、数量与状态码）。
			discovery: {
				lastSeenAt: "2026-05-18T00:00:00.000Z",
				lastRefreshAt: "2026-05-18T00:00:00.000Z",
				modelCount: 2,
				statusCode: 200,
				catalogVersion: expect.stringMatching(/^catalog:2:/),
			},
		});
	});

	it("enables all remote candidates at once with the batch action (ZP-2026-0088)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "manual-model",
			modelIds: ["manual-model"],
			baseURL: "https://api.example.com/v1",
		});

		await mountApp(root, {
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
						{ id: "remote-alpha", source: "remote" },
						{ id: "remote-beta", source: "remote" },
					],
					lastSeenAt: "2026-05-18T00:00:00.000Z",
					statusCode: 200,
				});
			},
		});

		openAiPanel(root);
		openSavedModelAdder(root);
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => {
			expect(
				root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-enable-all]"),
			).not.toBeNull();
		});

		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-enable-all]")?.click();

		expect(
			Array.from(root.querySelectorAll("[data-ai-model-list-item]")).map((item) =>
				item.getAttribute("data-ai-model-list-item"),
			),
		).toEqual(["remote-alpha", "remote-beta"]);
		expect(
			root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-enable-all]"),
		).toBeNull();
	});

	it("keeps per-model compatibility overrides in advanced model settings", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: "opencode-go",
			modelId: "deepseek-v4-flash",
			modelIds: ["deepseek-v4-flash", "glm-5"],
			apiFormat: "openai-chat-completions",
			baseURL: "https://opencode.ai/inference/go/openai/v1",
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

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-add-model]")?.click();
		root.querySelector<HTMLButtonElement>('[data-ai-model-action="edit"][data-model-id="glm-5"]')?.click();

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
		expect(
			apiFormatSelect.querySelector('option[value="anthropic-messages"]'),
		).not.toBeNull();
		expect(
			apiFormatSelect.querySelector('option[value="gemini-generate-content"]'),
		).not.toBeNull();

		apiFormatSelect.value = "anthropic-messages";
		apiFormatSelect.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();

		await waitForUi(() =>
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
	  vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			servicePresetId: "opencode-go",
			modelId: "deepseek-v4-flash",
			apiFormat: "openai-chat-completions",
			baseURL: "https://opencode.ai/inference/go/openai/v1",
		});

		await mountApp(root, {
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
		openSavedModelAdder(root);
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => {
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
				baseURL: "https://opencode.ai/inference/go/openai/v1",
				modelDiscovery: { type: "openai-models" },
			}),
		]);
	});

	it("shows manual model management for services without model discovery", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "anthropic",
			servicePresetId: "anthropic",
			modelId: "claude-sonnet-4-5",
			apiFormat: "anthropic-messages",
			baseURL: "https://api.anthropic.com/v1",
		});

		await mountApp(root, {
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
		openSavedModelAdder(root);

		const refreshAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-model-discovery-refresh]",
		);
		expect(refreshAction?.disabled).toBe(true);
		expect(refreshAction?.textContent).toContain("手动管理");
		expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
			"可选择推荐模型或手动添加。",
		);

		refreshAction?.click();
		expect(calls).toEqual([]);
	});

	it("preserves the AI configuration dialog scroll position when toggling model checkboxes", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "manual-model",
			modelIds: ["manual-model"],
			baseURL: "https://api.example.com/v1",
		});

		await mountApp(root, {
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
		openSavedModelAdder(root);
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => {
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
		// ZP-2026-0088：候选默认未勾选——先启用再取消，验证两个方向都保留滚动位置。
		remoteModel.checked = true;
		remoteModel.dispatchEvent(new Event("change", { bubbles: true }));

		const enabledDialogBody = root.querySelector<HTMLElement>(
			"[data-ai-settings-dialog] .pet-ai-config-dialog__body",
		);
		expect(enabledDialogBody?.scrollTop).toBe(320);
		expect(enabledDialogBody?.scrollLeft).toBe(8);

		const enabledRemoteModel = root.querySelector<HTMLInputElement>(
			'[data-ai-discovered-model="remote-alpha"]',
		);
		if (!enabledRemoteModel) {
			throw new Error("Expected rerendered remote model controls to mount");
		}
		enabledRemoteModel.checked = false;
		enabledRemoteModel.dispatchEvent(new Event("change", { bubbles: true }));

		const updatedDialogBody = root.querySelector<HTMLElement>(
			"[data-ai-settings-dialog] .pet-ai-config-dialog__body",
		);

		expect(updatedDialogBody).not.toBe(enabledDialogBody);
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
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "manual-model",
			modelIds: ["manual-model"],
			baseURL: "https://api.example.com/v1",
		});

		await mountApp(root, {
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
		openSavedModelAdder(root);
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => {
			expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
				"Key 被服务商拒绝（可能过期或无权访问模型列表），更换 Key 后重试。已保存模型保持不变。",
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
		).toEqual([]);
	});

	it("keeps persisted remote candidates and the last discovery time visible on reopen (ZP-2026-0088)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "kept-model",
			modelIds: ["kept-model"],
			baseURL: "https://api.example.com/v1",
			models: [
				{ id: "kept-model", enabled: true, source: "manual" },
				{
					id: "remote-alpha",
					enabled: false,
					source: "remote",
					lastSeenAt: "2026-05-18T00:00:00.000Z",
				},
			],
			discovery: {
				lastSeenAt: "2026-05-18T00:00:00.000Z",
				modelCount: 1,
				catalogVersion: "catalog:1:00ff00ff",
			},
		});

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		openAiPanel(root);
		openSavedModelAdder(root);

		// 未刷新也能看到上次留下的候选、目录版本与最近发现时间。
		const discoverySection = root.querySelector("[data-ai-model-discovery]");
		expect(discoverySection?.textContent).toContain("上次刷新：2026-05-18");
		expect(discoverySection?.textContent).toContain("目录 catalog:1:00ff00ff");
		const candidate = root.querySelector<HTMLInputElement>(
			'[data-ai-discovered-model="remote-alpha"]',
		);
		expect(candidate?.checked).toBe(false);
		expect(candidate?.closest("label")?.textContent).toContain("发现于 2026-05-18");
		expect(
			Array.from(root.querySelectorAll("[data-ai-model-list-item]")).map((item) =>
				item.getAttribute("data-ai-model-list-item"),
			),
		).toEqual([]);

		// 重新勾选即可启用，无需重新刷新。
		if (candidate) {
			candidate.checked = true;
		}
		candidate?.dispatchEvent(new Event("change", { bubbles: true }));
		expect(
			Array.from(root.querySelectorAll("[data-ai-model-list-item]")).map((item) =>
				item.getAttribute("data-ai-model-list-item"),
			),
		).toEqual(["remote-alpha"]);
	});

	it("explains an empty remote model list with a recoverable hint (ZP-2026-0088)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "manual-model",
			modelIds: ["manual-model"],
			baseURL: "https://api.example.com/v1",
		});

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiModelDiscoverer(input) {
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					baseURL: "https://api.example.com",
					apiFormat: "openai-responses",
					models: [],
					lastSeenAt: "2026-05-18T00:00:00.000Z",
					statusCode: 200,
				});
			},
		});

		openAiPanel(root);
		openSavedModelAdder(root);
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => {
			expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
				"远端返回了空列表：服务端当前没有可见模型，可手动添加模型 ID。",
			);
		});
		expect(
			root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-enable-all]"),
		).toBeNull();
	});

	it("persists the failed refresh reason on the connection record (ZP-2026-0088)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "manual-model",
			modelIds: ["manual-model"],
			baseURL: "https://api.example.com/v1",
			discovery: {
				lastSeenAt: "2026-10-23T00:00:00.000Z",
				modelCount: 3,
				catalogVersion: "catalog:3:example",
			},
		});

		await mountApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiModelDiscoverer() {
				return Promise.resolve({
					ok: false,
					providerId: "openai-compatible",
					baseURL: "https://api.example.com",
					apiFormat: "openai-responses",
					models: [],
					errorKind: "rate-limited",
					statusCode: 429,
					lastSeenAt: undefined,
				});
			},
		});

		openAiPanel(root);
		openSavedModelAdder(root);
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.click();

		await waitForUi(() => {
			expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain(
				"服务商正在限流（HTTP 429），稍后重试即可。已保存模型保持不变。",
			);
		});

		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")?.click();

		await waitForUi(() => {
			expect(withoutCredentialRefs(aiSettingsStore.getConfigurations()[0]).discovery).toMatchObject({
				errorKind: "rate-limited",
				statusCode: 429,
			});
		});
		// 失败刷新不产生成功事实，也不删除手动模型。
		const saved = withoutCredentialRefs(aiSettingsStore.getConfigurations()[0]);
		expect(saved.discovery).toMatchObject({
			lastSeenAt: "2026-10-23T00:00:00.000Z",
			modelCount: 3,
			catalogVersion: "catalog:3:example",
		});
		expect(saved.modelIds).toEqual(["manual-model"]);
	});
});
