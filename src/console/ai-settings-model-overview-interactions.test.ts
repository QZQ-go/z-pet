// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { createConsoleSmokeFixtures } from "../bootstrap/console-smoke-fixtures";
import { flushMicrotasks } from "../pet-app/test-helpers";
import { mountPetConsoleApp } from "./app";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import type { AiModelCatalogDto } from "../ai/ai-model-catalog";
import { mountAiModelOverviewInteractions } from "./ai-settings-model-overview-interactions";

const cleanups: Array<() => void> = [];
afterEach(() => {
	cleanups.splice(0).forEach((cleanup) => cleanup());
	document.body.replaceChildren();
	window.history.replaceState({}, "", "/");
	vi.restoreAllMocks();
});

async function mountOverview() {
	window.history.replaceState({}, "", "/?view=console&section=ai");
	const fixture = await createConsoleSmokeFixtures("ai-overview");
	const root = document.createElement("div");
	document.body.append(root);
	cleanups.push(await mountPetConsoleApp(root, fixture));
	const [local, configured] = fixture.aiSettingsStore.getConfigurations();
	return { root, fixture, local, configured };
}

function rows(root: HTMLElement): HTMLElement[] {
	return Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-row]"));
}

function page(root: HTMLElement, name: "models" | "connections"): HTMLButtonElement {
	return root.querySelector<HTMLButtonElement>(name === "connections" ? "[data-ai-manage-services]" : "[data-ai-services-close]")!;
}

function search(root: HTMLElement): HTMLInputElement {
	return root.querySelector<HTMLInputElement>("[data-ai-model-search]")!;
}

function filter(root: HTMLElement, name: "service" | "connection"): HTMLSelectElement {
	return root.querySelector<HTMLSelectElement>(`[data-ai-model-filter="${name}"]`)!;
}

function filterMenu(root: HTMLElement, name: "service" | "connection"): HTMLElement {
	return root.querySelector<HTMLElement>(`[data-ai-model-filter-menu="${name}"]`)!;
}

function chooseFilter(root: HTMLElement, name: "service" | "connection", value: string): void {
	const menu = filterMenu(root, name);
	menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")!.click();
	Array.from(menu.querySelectorAll<HTMLButtonElement>("[data-select-menu-option]"))
		.find((option) => option.dataset.selectMenuValue === value)!.click();
}

function typeSearch(root: HTMLElement, value: string, start = value.length, end = start): void {
	const input = search(root);
	input.focus();
	input.value = value;
	input.setSelectionRange(start, end);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function press(element: Element, key: string): void {
	element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

describe("AI model overview console interactions", () => {
	it("hydrates GLM reasoning for model aliases and keeps manual settings through catalog refresh", async () => {
		window.history.replaceState({}, "", "/?view=console&section=ai");
		const fixture = await createConsoleSmokeFixtures("ai-overview");
		const aiSettingsStore = createMemoryAiSettingsStore();
		const reasoningBinding = {
			modelId: "glm-5.3-flash",
			servicePresetId: "zhipu-glm-coding",
			apiFormat: "openai-chat-completions",
			endpointProfile: "bigmodel-cn-coding",
			baseURL: "https://open.bigmodel.cn/api/coding/paas/v4",
		} as const;
		const manualProfile = { ...reasoningBinding, source: "manual", capability: "unsupported", control: "effort" } as const;
		const staleProfile = { ...reasoningBinding, modelId: "discontinued", source: "catalog", capability: "supported", control: "effort", thinkingLevelMap: { max: "max" } } as const;
		const model = { enabled: true, source: "manual", upstreamModelId: "glm-5.3-flash" };
		const saved = aiSettingsStore.saveConfiguration({
			...reasoningBinding,
			providerId: "openai-compatible",
			modelId: "work-alias",
			models: [
				{ ...model, id: "work-alias", thinkingIntensity: "high" },
				{ ...model, id: "personal-alias" },
				{ ...model, id: "manual-alias", reasoningProfile: manualProfile },
				{ ...model, id: "discontinued", upstreamModelId: undefined, reasoningProfile: staleProfile },
			],
		});
		const catalog: AiModelCatalogDto = {
			schemaVersion: 1,
			sdkVersion: "1.5.2",
			catalogRevision: "pi:revision",
			profileId: "bigmodel-cn-coding",
			upstreamProviderId: "zai-coding-cn",
			models: [{
				id: "glm-5.3-flash", providerId: "zai-coding-cn", api: "openai-completions", reasoning: true,
				reasoningBaseUrl: reasoningBinding.baseURL, compat: { thinkingFormat: "zai" },
				thinkingLevelMap: { off: null, minimal: null, low: "low", medium: null, high: "high", xhigh: null, max: "max" },
			}],
		};
		const aiModelCatalogLoader = vi.fn(async () => catalog);
		const root = document.createElement("div");
		document.body.append(root);
		cleanups.push(await mountPetConsoleApp(root, { ...fixture, aiSettingsStore, aiModelCatalogLoader }));
		await vi.waitFor(() => expect(rows(root).filter((row) => row.querySelector("[data-ai-model-thinking-menu]")).map((row) => row.dataset.modelId))
			.toEqual(["work-alias", "personal-alias"]));
		expect(aiModelCatalogLoader).toHaveBeenCalledWith({
			providerId: "openai-compatible",
			servicePresetId: reasoningBinding.servicePresetId,
			apiFormat: reasoningBinding.apiFormat,
			baseURL: reasoningBinding.baseURL,
		});
		const settings = aiSettingsStore.getConfigurations().find((item) => item.id === saved.id)!;
		expect(settings.models[0]).toMatchObject({ thinkingIntensity: "high", reasoningProfile: { ...reasoningBinding, source: "catalog" } });
		expect(settings.models[1].reasoningProfile).toEqual(settings.models[0].reasoningProfile);
		expect(settings.models[2].reasoningProfile).toEqual(manualProfile);
		expect(settings.models[3]).not.toHaveProperty("reasoningProfile");
		const aliases = rows(root).filter((row) => row.querySelector("[data-ai-model-thinking-menu]"));
		for (const row of aliases) {
			expect(Array.from(row.querySelectorAll<HTMLOptionElement>("[data-ai-model-thinking-select] option"), (option) => option.value))
				.toEqual(["auto", "light", "high", "max"]);
		}
	});

	it("persists only a budget inside the declared range and step", async () => {
		const store = createMemoryAiSettingsStore();
		const configuration = store.saveConfiguration({
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			baseURL: "https://custom.example/v1",
			apiFormat: "openai-chat-completions",
			modelId: "budget-model",
			models: [{
				id: "budget-model", enabled: true, source: "manual",
				reasoningProfile: {
					source: "manual", modelId: "budget-model", capability: "supported", control: "token-budget",
					apiFormat: "openai-chat-completions", servicePresetId: "custom-openai-compatible",
					endpointProfile: "custom-compatible", baseURL: "https://custom.example/v1",
					tokenBudget: { min: 1024, max: 8192, step: 1024 },
					requestMapping: { budget: { path: "reasoning.budget_tokens" } },
				},
			}],
		});
		const root = document.createElement("div");
		root.innerHTML = `<section data-console-workspace="ai"><div data-console-main-scroll><div data-ai-model-thinking data-configuration-id="${configuration.id}" data-model-id="budget-model"><input data-ai-model-budget min="1024" max="8192" step="1024" value="1024" /></div></div></section>`;
		document.body.append(root);
		const controller = new AbortController();
		mountAiModelOverviewInteractions({
			root, signal: controller.signal, aiSettingsStore: store,
			syncMarkup: vi.fn(),
			toastController: { show: vi.fn() } as never,
			setAiSettingsPage: vi.fn(), setAiModelSearchQuery: vi.fn(), setAiModelServiceFilter: vi.fn(), setAiModelConfigurationFilter: vi.fn(),
		});
		const budget = root.querySelector<HTMLInputElement>("[data-ai-model-budget]")!;
		budget.value = "4096";
		budget.dispatchEvent(new Event("change", { bubbles: true }));
		await store.flush?.();
		expect(store.getConfigurations()[0].models[0].thinkingBudgetTokens).toBe(4096);
		budget.value = "5000";
		budget.dispatchEvent(new Event("change", { bubbles: true }));
		expect(budget.validationMessage).toContain("模型支持范围");
		expect(store.getConfigurations()[0].models[0].thinkingBudgetTokens).toBe(4096);
		controller.abort();
	});

	it("moves only through the reorder handle, preserves disabled members, and suspends sorting while filtered", async () => {
		const store = createMemoryAiSettingsStore();
		const first = store.saveConfiguration({
			providerId: "openai-compatible", serviceName: "First", modelId: "one",
			models: [
				{ id: "one", enabled: true, source: "manual" },
				{ id: "paused", added: true, enabled: false, source: "manual" },
			],
		});
		const second = store.saveConfiguration({
			providerId: "openai-compatible", serviceName: "Second", modelId: "two",
			models: [{ id: "two", enabled: true, source: "manual" }],
		});
		store.setModelPoolOrder([
			{ configurationId: first.id, modelId: "one" },
			{ configurationId: first.id, modelId: "paused" },
			{ configurationId: second.id, modelId: "two" },
		]);
		const syncMarkup = vi.fn();
		const root = document.createElement("div");
		const makeList = (filtered = false) => `<section data-console-workspace="ai"><div data-ai-model-list data-sorting-enabled="${!filtered}">
			${["one", "paused", "two"].map((modelId, index) => `<div data-ai-model-row data-configuration-id="${modelId === "two" ? second.id : first.id}" data-model-id="${modelId}">
				<button data-ai-model-reorder-handle data-configuration-id="${modelId === "two" ? second.id : first.id}" data-model-id="${modelId}" ${filtered ? "disabled" : ""}>handle</button>
				<button data-ai-model-action="edit" data-configuration-id="${modelId === "two" ? second.id : first.id}" data-model-id="${modelId}">edit</button>
				<strong>${modelId}</strong><span data-pool-index="${index}"></span>
			</div>`).join("")}
		</div><span data-ai-model-reorder-announcement aria-live="polite"></span></section>`;
		root.innerHTML = makeList(); document.body.append(root);
		const controller = new AbortController();
		mountAiModelOverviewInteractions({
			root, signal: controller.signal, aiSettingsStore: store, syncMarkup,
			toastController: { show: vi.fn() } as never,
			setAiSettingsPage: vi.fn(), setAiModelSearchQuery: vi.fn(), setAiModelServiceFilter: vi.fn(), setAiModelConfigurationFilter: vi.fn(),
		});
		const rowsBefore = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-row]"));
		rowsBefore[2].querySelector("[data-ai-model-action='edit']")!.dispatchEvent(new Event("dragstart", { bubbles: true, cancelable: true }));
		expect(store.getModelPoolOrder().map((selection) => selection.modelId)).toEqual(["one", "paused", "two"]);
		const handles = root.querySelectorAll<HTMLButtonElement>("[data-ai-model-reorder-handle]");
		const dataTransfer = { effectAllowed: "", dropEffect: "", setData: vi.fn() };
		const dragStart = new Event("dragstart", { bubbles: true, cancelable: true });
		Object.defineProperty(dragStart, "dataTransfer", { value: dataTransfer });
		handles[2].dispatchEvent(dragStart);
		const drop = new Event("drop", { bubbles: true, cancelable: true });
		Object.defineProperty(drop, "dataTransfer", { value: dataTransfer });
		rowsBefore[0].dispatchEvent(drop);
		await vi.waitFor(() => expect(store.getModelPoolOrder().map((selection) => selection.modelId)).toEqual(["two", "one", "paused"]));
		controller.abort();

		root.innerHTML = makeList(true);
		const filteredController = new AbortController();
		mountAiModelOverviewInteractions({
			root, signal: filteredController.signal, aiSettingsStore: store, syncMarkup,
			toastController: { show: vi.fn() } as never,
			setAiSettingsPage: vi.fn(), setAiModelSearchQuery: vi.fn(), setAiModelServiceFilter: vi.fn(), setAiModelConfigurationFilter: vi.fn(),
		});
		press(root.querySelector("[data-ai-model-reorder-handle]")!, "ArrowDown");
		expect(store.getModelPoolOrder().map((selection) => selection.modelId)).toEqual(["two", "one", "paused"]);
		filteredController.abort();
	});

	it("explains a safe native write failure when a reasoning choice cannot be saved", async () => {
		const baseStore = createMemoryAiSettingsStore();
		const configuration = baseStore.saveConfiguration({
			providerId: "openai-compatible",
			servicePresetId: "deepseek",
			baseURL: "https://api.deepseek.com",
			apiFormat: "openai-chat-completions",
			modelId: "deepseek-v4-pro",
			models: [{
				id: "deepseek-v4-pro", enabled: true, source: "recommended",
				reasoningProfile: {
					source: "catalog", modelId: "deepseek-v4-pro", capability: "supported", control: "effort",
					apiFormat: "openai-chat-completions", servicePresetId: "deepseek", endpointProfile: "deepseek-api",
					baseURL: "https://api.deepseek.com", thinkingLevelMap: { high: "high" },
				},
			}],
		});
		const flush = vi.fn().mockRejectedValue("settings-write-commit-permission-denied");
		const refresh = vi.fn(async () => {
			baseStore.saveConfiguration(configuration);
		});
		const store = { ...baseStore, flush, refresh } as AiSettingsStore;
		const toastController = { show: vi.fn() };
		const syncMarkup = vi.fn();
		const root = document.createElement("div");
		root.innerHTML = `<section data-console-workspace="ai">
			<div data-ai-model-thinking data-configuration-id="${configuration.id}" data-model-id="deepseek-v4-pro">
				<div><div data-ai-model-thinking-menu>
					<button data-select-menu-trigger></button>
					<div class="pet-ui-select-menu__list" hidden>
						<button data-select-menu-option data-select-menu-value="high"></button>
					</div>
				</div>
				<select data-ai-model-thinking-select><option value="auto">auto</option><option value="high">high</option></select></div>
			</div>
		</section>`;
		document.body.append(root);
		const controller = new AbortController();
		mountAiModelOverviewInteractions({
			root, signal: controller.signal, aiSettingsStore: store,
			syncMarkup, toastController: toastController as never,
			setAiSettingsPage: vi.fn(), setAiModelSearchQuery: vi.fn(), setAiModelServiceFilter: vi.fn(), setAiModelConfigurationFilter: vi.fn(),
		});

		const select = root.querySelector<HTMLSelectElement>("[data-ai-model-thinking-select]")!;
		select.value = "high";
		select.dispatchEvent(new Event("change", { bubbles: true }));
		await vi.waitFor(() => expect(toastController.show).toHaveBeenCalledWith(expect.objectContaining({
			title: "思考设置未能保存",
			message: "提交设置文件失败（权限不足），原有设置已保留。",
		})));
		expect(flush).toHaveBeenCalledOnce();
		expect(refresh).toHaveBeenCalledOnce();
		expect(syncMarkup).toHaveBeenCalledOnce();
		expect(baseStore.getConfigurations()[0].models[0]).not.toHaveProperty("thinkingIntensity");
		controller.abort();
	});

	it("edits a service from its model source without changing model membership or another account", async () => {
		const { root, fixture, local, configured } = await mountOverview();
		const before = fixture.aiSettingsStore.getConfigurations().find((item) => item.id === local.id)!;
		const other = fixture.aiSettingsStore.getConfigurations().find((item) => item.id === configured.id)!;
		const source = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-model-source]"))
			.find((button) => button.dataset.aiConfigurationEdit === local.id)!;
		const modelId = source.dataset.aiModelSource;
		source.click();
		expect(root.querySelector('[data-ai-settings-form-mode="edit"]')?.getAttribute("data-ai-editing-configuration")).toBe(local.id);
		expect(root.querySelector("#ai-connection-form-title")?.textContent).toBe("编辑服务商");
		expect(root.querySelector<HTMLDetailsElement>("[data-ai-model-management-section]")?.open).toBe(false);
		const name = root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')!;
		name.value = "工作用本地服务";
		name.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		const after = fixture.aiSettingsStore.getConfigurations().find((item) => item.id === local.id)!;
		expect(after.serviceName).toBe("工作用本地服务");
		expect(after.credentialRef).toBe(before.credentialRef);
		expect(after.models).toEqual(before.models);
		expect(after.modelIds).toEqual(before.modelIds);
		expect(fixture.aiSettingsStore.getConfigurations().find((item) => item.id === configured.id)).toEqual(other);
		expect(document.activeElement).toBe(Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-model-source]"))
			.find((button) => button.dataset.aiConfigurationEdit === local.id && button.dataset.aiModelSource === modelId));
	});

	it("opens a flat model pool with permanent addition and secondary service management", async () => {
		const { root, fixture } = await mountOverview();
		expect(root.querySelector('[data-ai-settings-form-open="create"]')).not.toBeNull();
		expect(root.querySelector('[role="tablist"]')).toBeNull();
		expect(root.querySelector("[data-ai-model-filter=connection]")).toBeNull();
		expect(page(root, "connections")).not.toBeNull();
		expect(fixture.aiSettingsStore.getConfigurations()).toHaveLength(2);
		expect(rows(root)).toHaveLength(5);
		expect(rows(root).map((row) => [row.dataset.configurationId, row.dataset.modelId])).toEqual(
			fixture.aiSettingsStore.getConfigurations().flatMap((configuration) => configuration.models
				.filter((model) => model.added ?? model.enabled).map((model) => [configuration.id, model.id])),
		);
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(0);
		expect(root.querySelectorAll("[data-ai-model-status=success]")).toHaveLength(1);
		expect(root.querySelectorAll("[data-ai-model-status=untested]")).toHaveLength(4);
	});

	it("preserves search caret, supplier filters and main scroll across rerender and service management", async () => {
		const { root } = await mountOverview();
		chooseFilter(root, "service", "openai");
		root.querySelector<HTMLElement>("[data-console-main-scroll]")!.scrollTop = 137;
		typeSearch(root, "companion-model", 3, 7);
		expect(rows(root)).toHaveLength(3);
		expect(search(root).value).toBe("companion-model");
		expect(document.activeElement).toBe(search(root));
		expect([search(root).selectionStart, search(root).selectionEnd]).toEqual([3, 7]);
		expect(root.querySelector<HTMLElement>("[data-console-main-scroll]")?.scrollTop).toBe(137);
		page(root, "connections").click();
		expect(root.querySelector("[data-ai-services-dialog]")).not.toBeNull();
		page(root, "models").click();
		expect(search(root).value).toBe("companion-model");
		expect(filter(root, "service").value).toBe("openai");
		expect(root.querySelector("[data-ai-model-filter=connection]")).toBeNull();
		expect(rows(root)).toHaveLength(3);
	});

	it("keeps the model search mounted during input method composition", async () => {
		const { root } = await mountOverview();
		const initialSearch = search(root);
		initialSearch.focus();
		initialSearch.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
		initialSearch.value = "comp";
		initialSearch.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
		expect(root.querySelector("[data-ai-model-search]")).toBe(initialSearch);
		expect(rows(root)).toHaveLength(5);

		initialSearch.value = "companion";
		initialSearch.setSelectionRange(2, 6, "backward");
		initialSearch.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "companion" }));
		const committedSearch = search(root);
		expect(committedSearch).not.toBe(initialSearch);
		expect(rows(root)).toHaveLength(3);
		expect(document.activeElement).toBe(committedSearch);
		expect([committedSearch.selectionStart, committedSearch.selectionEnd, committedSearch.selectionDirection]).toEqual([2, 6, "backward"]);
	});

	it("uses the shared filter keyboard contract and restores trigger focus after Escape and selection", async () => {
		const { root } = await mountOverview();
		const initialMenu = filterMenu(root, "service");
		const initialTrigger = initialMenu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")!;
		initialTrigger.focus();
		press(initialTrigger, "ArrowDown");
		expect(initialTrigger.getAttribute("aria-expanded")).toBe("true");
		expect(document.activeElement?.getAttribute("data-select-menu-value")).toBe("");
		press(document.activeElement!, "ArrowDown");
		expect(document.activeElement?.getAttribute("data-select-menu-value")).toBe("ollama");
		press(document.activeElement!, "Escape");
		expect(initialTrigger.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(initialTrigger);
		expect(filter(root, "service").value).toBe("");
		expect(rows(root)).toHaveLength(5);
		press(initialTrigger, "End");
		expect(document.activeElement?.getAttribute("data-select-menu-value")).toBe("openai");
		press(document.activeElement!, "Enter");
		const currentTrigger = filterMenu(root, "service").querySelector<HTMLButtonElement>("[data-select-menu-trigger]")!;
		expect(currentTrigger.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(currentTrigger);
		expect(filter(root, "service").value).toBe("openai");
		expect(rows(root)).toHaveLength(3);
	});

	it("fits the provider filter popup to the scroll domain and flips it up near the bottom", async () => {
		const { root } = await mountOverview();
		const menu = filterMenu(root, "service");
		const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list")!;
		// 上翻靠菜单类上的 is-opening-up 规则，缺失时拟合只限高。
		expect(menu.classList.contains("pet-ai-model-filter-menu")).toBe(true);
		expect(menu.style.getPropertyValue("--pet-ui-select-menu-list-max-height")).toBe("");

		const host = root.querySelector<HTMLElement>("[data-console-main-scroll]")!;
		vi.spyOn(host, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 400));
		vi.spyOn(menu, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 330, 200, 30));
		Object.defineProperty(list, "scrollHeight", { value: 400, configurable: true });

		menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")!.click();

		expect(list.hidden).toBe(false);
		expect(menu.classList.contains("is-opening-up")).toBe(true);
		expect(menu.style.getPropertyValue("--pet-ui-select-menu-list-max-height")).toBe("220px");
	});

	it("reopens a saved service in the add-model flow from the services window header", async () => {
		const { root, configured } = await mountOverview();
		chooseFilter(root, "service", "ollama");
		typeSearch(root, "local");
		page(root, "connections").click();
		// ZP-2026-0182：服务商行不再有「管理模型」链接，追加模型走标题栏「添加模型」。
		expect(root.querySelector("[data-ai-configuration-add-model]")).toBeNull();
		root.querySelector<HTMLButtonElement>("[data-ai-services-add-model]")!.click();
		// 打开表单前管理窗口已退出，不叠放二级窗口。
		expect(root.querySelector("[data-ai-services-dialog]")).toBeNull();
		Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-saved-service-choose]"))
			.find((button) => button.dataset.aiSavedServiceChoose === configured.id)!.click();
		expect(root.querySelector("[data-ai-services-dialog]")).toBeNull();
		expect(root.querySelector<HTMLElement>("[data-ai-settings-dialog]")?.dataset.aiEditingConfiguration).toBe(configured.id);
		expect(root.querySelector<HTMLElement>("[data-ai-settings-dialog]")?.dataset.aiSettingsFormMode).toBe("add-model");
	});

	it("normalizes deleted connection filters and lets the empty state clear the surviving search", async () => {
		const { root, fixture, configured } = await mountOverview();
		chooseFilter(root, "service", "openai");
		typeSearch(root, "companion");
		page(root, "connections").click();
		const row = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"))
			.find((candidate) => candidate.dataset.aiConfigurationCard === configured.id)!;
		row.querySelector<HTMLButtonElement>("[data-ai-configuration-delete]")!.click();
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-delete-confirm]")!.click();
		await flushMicrotasks(12);
		expect(fixture.aiSettingsStore.getConfigurations()).toHaveLength(1);
		page(root, "models").click();
		expect(root.querySelector("[data-ai-model-filter=service]")).toBeNull();
		expect(root.querySelector("[data-ai-model-filter=connection]")).toBeNull();
		expect(search(root).value).toBe("companion");
		expect(rows(root)).toHaveLength(0);
		expect(root.querySelector("[data-ai-model-empty]")?.textContent).toContain("没有匹配");
		root.querySelector<HTMLButtonElement>("[data-ai-model-clear-filters]")!.click();
		expect(search(root).value).toBe("");
		expect(rows(root)).toHaveLength(2);
		expect(document.activeElement).toBe(search(root));
	});

	it("refreshes saved model metadata and normalizes removed scopes directly from settings notifications", async () => {
		const { root, fixture, configured } = await mountOverview();
		chooseFilter(root, "service", "openai");
		typeSearch(root, "companion-model-2", 2, 4);
		fixture.aiSettingsStore.saveConfiguration({
			...configured,
			models: configured.models.map((model) => model.id === "companion-model-2" ? { ...model, displayName: "Changed display name" } : model),
		});
		await flushMicrotasks(12);
		expect(rows(root)).toHaveLength(1);
		expect(rows(root)[0].querySelector("strong")?.textContent).toBe("Changed display name");
		expect(filter(root, "service").value).toBe("openai");
		expect(root.querySelector("[data-ai-model-filter=connection]")).toBeNull();
		expect(document.activeElement).toBe(search(root));
		expect([search(root).selectionStart, search(root).selectionEnd]).toEqual([2, 4]);
		fixture.aiSettingsStore.deleteConfiguration(configured.id);
		await flushMicrotasks(12);
		expect(root.querySelector("[data-ai-model-filter=service]")).toBeNull();
		expect(root.querySelector("[data-ai-model-filter=connection]")).toBeNull();
		expect(search(root).value).toBe("companion-model-2");
		expect(rows(root)).toHaveLength(0);
		expect(root.querySelector("[data-ai-model-clear-filters]")).not.toBeNull();
	});

	it("unsubscribes settings refresh and ignores a queued notification after console cleanup", async () => {
		const { root, fixture, configured } = await mountOverview();
		const cleanup = cleanups.pop()!;
		fixture.aiSettingsStore.saveConfiguration({ ...configured, serviceName: "Queued before disposal" });
		cleanup();
		const markup = root.innerHTML;
		const shell = root.querySelector(".pet-console-shell");
		await flushMicrotasks(12);
		expect(root.innerHTML).toBe(markup);
		expect(root.querySelector(".pet-console-shell")).toBe(shell);
		fixture.aiSettingsStore.deleteConfiguration(configured.id);
		await flushMicrotasks(12);
		expect(root.innerHTML).toBe(markup);
	});

	it.each(["configured", "missing"] as const)("keeps an unsaved key and enabled save control in a %s connection during settings refresh", async (credentialStatus) => {
		const { root, fixture, local, configured } = await mountOverview();
		const target = credentialStatus === "configured" ? configured : fixture.aiSettingsStore.saveConfiguration({
			...configured, id: "missing-key-connection", credentialRef: "ai-connection:missing-key-connection", serviceName: "Missing key",
		});
		await flushMicrotasks(12);
		const savedKey = fixture.aiCredentialStore.getCredential(target.credentialRef);
		page(root, "connections").click();
		Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-edit]"))
			.find((button) => button.dataset.aiConfigurationEdit === target.id)!.click();
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-test-save]")?.disabled).toBe(credentialStatus === "missing");
		const input = root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!;
		input.focus();
		input.value = "synthetic-unsaved-key";
		input.setSelectionRange(2, 8);
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-test-save]")?.disabled).toBe(false);
		fixture.aiSettingsStore.saveConfiguration({ ...local, serviceName: "Changed in another window" });
		await flushMicrotasks(12);
		const currentInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!;
		expect(currentInput.value).toBe("synthetic-unsaved-key");
		expect(document.activeElement).toBe(currentInput);
		expect([currentInput.selectionStart, currentInput.selectionEnd]).toEqual([2, 8]);
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-test-save]")?.disabled).toBe(false);
		expect(currentInput.getAttribute("value")).toBeNull();
		expect(root.innerHTML).not.toContain("synthetic-unsaved-key");
		expect(JSON.stringify(fixture.aiSettingsStore.getConfigurations())).not.toContain("synthetic-unsaved-key");
		expect(fixture.aiCredentialStore.getCredential(target.credentialRef)).toBe(savedKey);
	});

	it("retains a disabled last member and deletes it while keeping the saved service and key", async () => {
		const { root, fixture, local, configured } = await mountOverview();
		fixture.aiSettingsStore.deleteConfiguration(local.id);
		const model = configured.models.find((candidate) => candidate.enabled)!;
		fixture.aiSettingsStore.saveConfiguration({ ...configured, modelId: model.id, models: [{ ...model, added: true }] });
		const selection = { configurationId: configured.id, modelId: model.id };
		fixture.aiSettingsStore.setDefaultChatModel(selection);
		fixture.aiSettingsStore.setLastUsedModel(selection);
		fixture.aiSettingsStore.setTitleTaskModel(selection);
		const credential = fixture.aiCredentialStore.getCredential(configured.credentialRef);
		await flushMicrotasks(12);
		expect(rows(root)).toHaveLength(1);
		rows(root)[0].querySelector<HTMLButtonElement>('[data-ai-model-action="toggle"]')!.click();
		await flushMicrotasks(12);
		expect(rows(root)).toHaveLength(1);
		expect(rows(root)[0].dataset.enabled).toBe("false");
		expect(rows(root)[0].textContent).toContain("已停用");
		expect(rows(root)[0].querySelector<HTMLButtonElement>('[data-ai-model-action="test"]')?.disabled).toBe(true);
		expect(fixture.aiSettingsStore.getDefaultChatModel()).toBeNull();
		expect(fixture.aiSettingsStore.getLastUsedModel()).toBeNull();
		expect(fixture.aiSettingsStore.getTitleTaskModel()).toBeNull();
		rows(root)[0].querySelector<HTMLButtonElement>('[data-ai-model-action="toggle"]')!.click();
		await flushMicrotasks(12);
		expect(rows(root)[0].dataset.enabled).toBe("true");
		rows(root)[0].querySelector<HTMLButtonElement>('[data-ai-model-action="delete"]')!.click();
		await vi.waitFor(() => expect(root.querySelector('[data-ai-settings-choice="delete"]')).not.toBeNull());
		expect(root.querySelector("[data-ai-settings-choice-dialog]")?.textContent).toContain("本机 Key");
		root.querySelector<HTMLButtonElement>('[data-ai-settings-choice="delete"]')!.click();
		await flushMicrotasks(12);
		expect(rows(root)).toHaveLength(0);
		expect(fixture.aiSettingsStore.getConfigurations()).toMatchObject([{ id: configured.id, models: [], modelIds: [] }]);
		expect(fixture.aiCredentialStore.getCredential(configured.credentialRef)).toBe(credential);
		expect(root.querySelector('[data-ai-settings-form-open="create"]')).not.toBeNull();
	});

});
