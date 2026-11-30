// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { defaultAiChatTraceStore } from "../chat/pet-chat-observability";
import { mountPetConsoleApp } from "./app";
import {
	createStorageStub,
	createTestAppearance,
	openAiPanel,
	openAiSettingsFormForPreset,
} from "./test-helpers";

type FormSelectField = "servicePresetId" | "authPolicy" | "apiFormat";
type MountOptions = Parameters<typeof mountPetConsoleApp>[1];

const cleanups: (() => void)[] = [];

async function mountConsole(options: Partial<MountOptions> = {}) {
	const root = document.createElement("div");
	const storage = createStorageStub();
	const aiSettingsStore = options.aiSettingsStore ?? createMemoryAiSettingsStore();
	const aiCredentialStore = options.aiCredentialStore ?? createMemoryAiCredentialStore();
	document.body.append(root);
	vi.stubGlobal("localStorage", storage);
	const cleanup = await mountPetConsoleApp(root, {
		appearance: createTestAppearance(),
		storage,
		...options,
		aiSettingsStore,
		aiCredentialStore,
	});
	cleanups.push(() => {
		cleanup();
		root.remove();
	});
	openAiPanel(root);
	return { root, aiSettingsStore, aiCredentialStore };
}

function requireElement<T extends Element>(root: ParentNode, selector: string): T {
	const element = root.querySelector<T>(selector);
	if (!element) {
		throw new Error(`Expected ${selector} to mount`);
	}
	return element;
}

function getMenu(root: HTMLElement, field: FormSelectField) {
	const menu = requireElement<HTMLElement>(root, `[data-ai-form-select-menu="${field}"]`);
	return {
		menu,
		trigger: requireElement<HTMLButtonElement>(menu, "[data-select-menu-trigger]"),
		list: requireElement<HTMLElement>(menu, '[role="listbox"]'),
	};
}

function chooseOption(root: HTMLElement, field: FormSelectField, value: string): void {
	const { menu, trigger } = getMenu(root, field);
	trigger.focus();
	trigger.click();
	requireElement<HTMLButtonElement>(
		menu,
		`[data-select-menu-option][data-select-menu-value="${value}"]`,
	).click();
}

function pressKey(target: EventTarget, key: string): KeyboardEvent {
	const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
	target.dispatchEvent(event);
	return event;
}

function typeInput(root: HTMLElement, selector: string, value: string): void {
	const input = requireElement<HTMLInputElement>(root, selector);
	input.value = value;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("AI connection form select menus", () => {
	afterEach(() => {
		for (const cleanup of cleanups.splice(0).reverse()) {
			cleanup();
		}
		defaultAiChatTraceStore.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("labels the visible controls while retaining hidden native field proxies", async () => {
		const { root } = await mountConsole();
		openAiSettingsFormForPreset(root, "custom-openai-compatible");

		for (const [field, selectId] of [
			["servicePresetId", "console-ai-service-preset"],
			["authPolicy", "console-ai-auth-policy"],
			["apiFormat", "console-ai-request-format"],
		] as const) {
			const select = requireElement<HTMLSelectElement>(root, `select[data-ai-setting="${field}"]`);
			const { menu, trigger, list } = getMenu(root, field);
			expect(select.id).toBe(selectId);
			expect(select.classList.contains("pet-ui-native-select-proxy")).toBe(true);
			expect(select.getAttribute("aria-hidden")).toBe("true");
			expect(select.tabIndex).toBe(-1);
			expect(trigger.id).toBe(`${selectId}-trigger`);
			expect(root.querySelector(`label[for="${trigger.id}"]`)).not.toBeNull();
			expect(list.hidden).toBe(true);
			expect(menu.querySelector('[data-select-menu-option][aria-selected="true"]')
				?.getAttribute("data-select-menu-value")).toBe(select.value);
		}
	});

	it("starts a separate connection and clears the draft key when choosing another service", async () => {
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const saved = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			servicePresetId: "deepseek",
			serviceName: "DeepSeek work",
			modelId: "deepseek-v4-flash",
			apiFormat: "openai-chat-completions",
			baseURL: "https://api.deepseek.com",
		});
		await aiCredentialStore.setCredential(saved.credentialRef, "stored-service-key");
		const { root } = await mountConsole({ aiSettingsStore, aiCredentialStore });
		requireElement<HTMLButtonElement>(root, "[data-ai-configuration-edit]").click();
		expect(requireElement<HTMLInputElement>(root, "[data-ai-credential-input]").placeholder)
			.toContain("已保存");
		typeInput(root, "[data-ai-credential-input]", "unsaved-service-key");

		chooseOption(root, "servicePresetId", "moonshot-kimi");

		expect(requireElement<HTMLSelectElement>(root, '[data-ai-setting="servicePresetId"]').value)
			.toBe("moonshot-kimi");
		expect(root.querySelector("[data-ai-settings-dialog]")?.textContent).toContain("添加模型");
		const keyInput = requireElement<HTMLInputElement>(root, "[data-ai-credential-input]");
		expect(keyInput.value).toBe("");
		expect(keyInput.placeholder).not.toContain("已保存");
		expect(root.querySelector("[data-ai-test-save-disabled-reason]")?.textContent).toContain("缺少 API Key");
		expect(aiSettingsStore.getConfigurations()).toHaveLength(1);
		expect(aiCredentialStore.getCredential(saved.credentialRef, "openai-compatible"))
			.toBe("stored-service-key");
		expect(document.activeElement).toBe(getMenu(root, "servicePresetId").trigger);
	});

	it("updates key visibility and connection-test prerequisites after authentication changes", async () => {
		const { root, aiCredentialStore } = await mountConsole();
		openAiSettingsFormForPreset(root, "custom-openai-compatible");
		typeInput(root, '[data-ai-setting="baseURL"]', "http://gateway.internal/v1");
		const getTestSave = () => requireElement<HTMLButtonElement>(root, "[data-ai-configuration-test-save]");
		expect(getTestSave().disabled).toBe(true);

		chooseOption(root, "authPolicy", "optional");
		expect(root.querySelector("[data-ai-credential-input]")).not.toBeNull();
		expect(getTestSave().disabled).toBe(false);
		expect(document.activeElement).toBe(getMenu(root, "authPolicy").trigger);

		chooseOption(root, "authPolicy", "none");
		expect(root.querySelector("[data-ai-credential-input]")).toBeNull();
		expect(getTestSave().disabled).toBe(false);

		chooseOption(root, "authPolicy", "required");
		expect(root.querySelector("[data-ai-credential-input]")).not.toBeNull();
		expect(getTestSave().disabled).toBe(true);
		expect(aiCredentialStore.getSnapshot()).toEqual({});
	});

	it("keeps custom model, API address, compatibility mode and key when reselecting the current service", async () => {
		const { root, aiSettingsStore, aiCredentialStore } = await mountConsole();
		openAiSettingsFormForPreset(root, "custom-openai-compatible");
		typeInput(root, '[data-ai-setting="baseURL"]', "http://gateway.internal/v1");
		typeInput(root, "[data-ai-credential-input]", "unsaved-current-service-key");
		chooseOption(root, "apiFormat", "openai-chat-completions");
		root.querySelectorAll<HTMLButtonElement>("[data-ai-model-list-remove]").forEach((button) => button.click());
		typeInput(root, "[data-ai-model-list-input]", "custom-gateway-model");
		requireElement<HTMLButtonElement>(root, "[data-ai-model-list-add]").click();
		const { trigger, list } = getMenu(root, "servicePresetId");

		chooseOption(root, "servicePresetId", "custom-openai-compatible");

		expect(requireElement<HTMLInputElement>(root, '[data-ai-setting="modelId"]').value)
			.toBe("custom-gateway-model");
		expect(requireElement<HTMLInputElement>(root, '[data-ai-setting="baseURL"]').value)
			.toBe("http://gateway.internal/v1");
		expect(requireElement<HTMLSelectElement>(root, '[data-ai-setting="apiFormat"]').value)
			.toBe("openai-chat-completions");
		expect(requireElement<HTMLInputElement>(root, "[data-ai-credential-input]").value)
			.toBe("unsaved-current-service-key");
		expect(list.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
		expect(aiSettingsStore.getConfigurations()).toHaveLength(0);
		expect(aiCredentialStore.getSnapshot()).toEqual({});
	});

	it("keeps the unsaved key, expanded compatibility section, scroll and focus after a format change", async () => {
		const { root, aiSettingsStore, aiCredentialStore } = await mountConsole();
		openAiSettingsFormForPreset(root, "custom-openai-compatible");
		typeInput(root, "[data-ai-credential-input]", "unsaved-format-key");
		const advanced = requireElement<HTMLDetailsElement>(root, "[data-ai-settings-advanced-section]");
		advanced.open = true;
		const body = requireElement<HTMLElement>(root, ".pet-ai-config-dialog__body");
		body.scrollTop = 280;
		body.scrollLeft = 6;
		const { trigger: oldTrigger, list: oldList } = getMenu(root, "apiFormat");
		const select = requireElement<HTMLSelectElement>(root, '[data-ai-setting="apiFormat"]');
		const changeObservations: { closed: boolean; focus: Element | null }[] = [];
		root.addEventListener("change", (event) => {
			if (event.target === select) {
				changeObservations.push({ closed: oldList.hidden, focus: document.activeElement });
			}
		}, { capture: true });

		chooseOption(root, "apiFormat", "openai-chat-completions");

		const { trigger, list } = getMenu(root, "apiFormat");
		expect(changeObservations).toEqual([{ closed: true, focus: oldTrigger }]);
		expect(trigger).not.toBe(oldTrigger);
		expect(document.activeElement).toBe(trigger);
		expect(list.hidden).toBe(true);
		expect(requireElement<HTMLSelectElement>(root, '[data-ai-setting="apiFormat"]').value)
			.toBe("openai-chat-completions");
		expect(requireElement<HTMLInputElement>(root, "[data-ai-credential-input]").value)
			.toBe("unsaved-format-key");
		expect(requireElement<HTMLDetailsElement>(root, "[data-ai-settings-advanced-section]").open)
			.toBe(true);
		const nextBody = requireElement<HTMLElement>(root, ".pet-ai-config-dialog__body");
		expect(nextBody.scrollTop).toBe(280);
		expect(nextBody.scrollLeft).toBe(6);
		expect(root.innerHTML).not.toContain("unsaved-format-key");
		expect(aiSettingsStore.getConfigurations()).toHaveLength(0);
		expect(aiCredentialStore.getSnapshot()).toEqual({});
	});

	it("dismisses a menu with Escape before dismissing its parent dialog", async () => {
		const { root } = await mountConsole();
		openAiSettingsFormForPreset(root, "custom-openai-compatible");
		const { menu, trigger, list } = getMenu(root, "authPolicy");
		trigger.focus();
		pressKey(trigger, "ArrowDown");
		const selected = requireElement<HTMLButtonElement>(menu, '[data-select-menu-option][aria-selected="true"]');
		expect(document.activeElement).toBe(selected);
		expect(list.hidden).toBe(false);

		pressKey(selected, "Escape");
		expect(list.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
		expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();

		pressKey(trigger, "Escape");
		await Promise.resolve();
		expect(root.querySelector("[data-ai-settings-choice-dialog]")).toBeNull();
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
	});

	it("closes mutually exclusive menus on Tab, outside pointer events and dialog scrolling", async () => {
		const { root } = await mountConsole();
		openAiSettingsFormForPreset(root, "custom-openai-compatible");
		const service = getMenu(root, "servicePresetId");
		const auth = getMenu(root, "authPolicy");
		service.trigger.click();
		expect(service.list.hidden).toBe(false);
		auth.trigger.click();
		expect(service.list.hidden).toBe(true);
		expect(auth.list.hidden).toBe(false);

		const selected = requireElement<HTMLButtonElement>(auth.menu, '[data-select-menu-option][aria-selected="true"]');
		expect(pressKey(selected, "Tab").defaultPrevented).toBe(false);
		expect(auth.list.hidden).toBe(true);
		expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();

		auth.trigger.click();
		document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
		expect(auth.list.hidden).toBe(true);

		service.trigger.click();
		requireElement<HTMLElement>(root, ".pet-ai-config-dialog__body")
			.dispatchEvent(new Event("scroll"));
		expect(service.list.hidden).toBe(true);
	});

	it("keeps the sole compatibility mode disabled in both the trigger and native proxy", async () => {
		const { root } = await mountConsole();
		openAiSettingsFormForPreset(root, "anthropic");
		const select = requireElement<HTMLSelectElement>(root, '[data-ai-setting="apiFormat"]');
		const { trigger, list } = getMenu(root, "apiFormat");
		expect(select.options).toHaveLength(1);
		expect(select.disabled).toBe(true);
		expect(trigger.disabled).toBe(true);
		trigger.click();
		pressKey(trigger, "ArrowDown");
		expect(list.hidden).toBe(true);
		expect(select.value).toBe("anthropic-messages");
	});

	it("lets OpenAI explicitly choose Chat while Responses is the default", async () => {
		const { root, aiSettingsStore } = await mountConsole();
		openAiSettingsFormForPreset(root, "openai");
		const select = requireElement<HTMLSelectElement>(root, '[data-ai-setting="apiFormat"]');
		expect(select.value).toBe("openai-responses");
		expect(Array.from(select.options, (option) => option.value)).toEqual([
			"openai-responses", "openai-chat-completions",
		]);
		expect(getMenu(root, "apiFormat").trigger.disabled).toBe(false);
		for (const format of ["openai-responses", "openai-chat-completions"]) {
			chooseOption(root, "apiFormat", format);
			expect(requireElement<HTMLSelectElement>(root, '[data-ai-setting="apiFormat"]').value).toBe(format);
			expect(requireElement<HTMLInputElement>(root, '[data-ai-setting="providerId"]').value).toBe("openai");
			expect(getMenu(root, "apiFormat").list.hidden).toBe(true);
		}
		expect(aiSettingsStore.getConfigurations()).toHaveLength(0);
	});

	it("disposes document menu listeners when the form rerenders and closes", async () => {
		const { root } = await mountConsole();
		openAiSettingsFormForPreset(root, "custom-openai-compatible");
		const additions = vi.spyOn(document, "addEventListener");
		const removals = vi.spyOn(document, "removeEventListener");

		chooseOption(root, "authPolicy", "optional");
		getMenu(root, "authPolicy").trigger.click();
		const registered = [...additions.mock.calls];
		expect(registered.length).toBeGreaterThan(0);
		additions.mockClear();
		chooseOption(root, "authPolicy", "none");

		const assertDisposed = (calls: typeof registered): void => {
			for (const [type, listener, options] of calls) {
				const signal = typeof options === "object" ? options.signal : undefined;
				const removed = removals.mock.calls.some(([removedType, removedListener]) =>
					removedType === type && removedListener === listener,
				);
				expect(removed || signal?.aborted === true).toBe(true);
			}
		};
		assertDisposed(registered);

		getMenu(root, "servicePresetId").trigger.click();
		const nextRegistered = [...additions.mock.calls];
		expect(nextRegistered.length).toBeGreaterThan(0);
		requireElement<HTMLButtonElement>(root, ".pet-ai-config-dialog__close").click();
		requireElement<HTMLButtonElement>(root, '[data-ai-settings-choice="discard"]').click();
		await Promise.resolve();
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		assertDisposed(nextRegistered);
	});
});

describe("AI per-model select menus", () => {
	afterEach(() => {
		for (const cleanup of cleanups.splice(0).reverse()) {
			cleanup();
		}
		defaultAiChatTraceStore.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	function seedTwoModelAccount() {
		const aiSettingsStore = createMemoryAiSettingsStore();
		aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			serviceName: "Account A",
			modelId: "A1",
			modelIds: ["A1", "shared"],
			baseURL: "https://account-a.example/v1",
			authPolicy: "optional",
			apiFormat: "openai-chat-completions",
			models: [
				{ id: "A1", enabled: true, source: "manual" },
				{ id: "shared", enabled: true, source: "remote", supportsVision: true, apiFormat: "anthropic-messages" },
			],
		});
		return aiSettingsStore;
	}

	function openModelEditor(root: HTMLElement, modelId: string): void {
		root.querySelector<HTMLButtonElement>('[data-ai-settings-page-open="models"]')?.click();
		requireElement<HTMLButtonElement>(root, `[data-ai-model-action="edit"][data-model-id="${modelId}"]`).click();
	}

	function getModelMenu(root: HTMLElement, attribute: string, value: string) {
		const menu = requireElement<HTMLElement>(root, `[${attribute}="${value}"]`);
		return {
			menu,
			trigger: requireElement<HTMLButtonElement>(menu, "[data-select-menu-trigger]"),
			list: requireElement<HTMLElement>(menu, '[role="listbox"]'),
		};
	}

	it("drives the per-model compatibility mode through the shared menu and keeps focus across the redraw", async () => {
		const aiSettingsStore = seedTwoModelAccount();
		const { root } = await mountConsole({ aiSettingsStore });
		openModelEditor(root, "shared");

		const select = requireElement<HTMLSelectElement>(root, '[data-ai-model-list-api-format="shared"]');
		expect(select.value).toBe("anthropic-messages");
		expect(select.classList.contains("pet-ui-native-select-proxy")).toBe(true);
		expect(select.getAttribute("aria-hidden")).toBe("true");
		expect(select.tabIndex).toBe(-1);
		const { menu, trigger, list } = getModelMenu(root, "data-ai-model-api-format-menu", "shared");
		expect(trigger.textContent).toContain("Anthropic Messages");
		expect(trigger.getAttribute("aria-describedby")).toBe(`${select.id}-help`);
		// 空值首项“跟随服务商”保留，扩展兼容模式不丢。
		expect(Array.from(menu.querySelectorAll<HTMLButtonElement>("[data-select-menu-option]"), (option) => option.dataset.selectMenuValue))
			.toEqual(["", "openai-responses", "openai-chat-completions", "anthropic-messages", "gemini-generate-content"]);

		trigger.click();
		expect(list.hidden).toBe(false);
		requireElement<HTMLButtonElement>(menu, '[data-select-menu-option][data-select-menu-value="gemini-generate-content"]').click();

		expect(requireElement<HTMLSelectElement>(root, '[data-ai-model-list-api-format="shared"]').value).toBe("gemini-generate-content");
		const next = getModelMenu(root, "data-ai-model-api-format-menu", "shared");
		expect(next.menu).not.toBe(menu);
		expect(next.list.hidden).toBe(true);
		expect(document.activeElement).toBe(next.trigger);
		expect(next.trigger.textContent).toContain("Gemini GenerateContent");

		requireElement<HTMLButtonElement>(root, "[data-ai-configuration-save]").click();
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		expect(aiSettingsStore.getConfigurations()[0].models.find((model) => model.id === "shared"))
			.toMatchObject({ apiFormat: "gemini-generate-content", supportsVision: true });
	});

	it("drives vision and tool-call capability menus without flattening the unknown state", async () => {
		const aiSettingsStore = seedTwoModelAccount();
		const { root } = await mountConsole({ aiSettingsStore });
		openModelEditor(root, "A1");

		const visionSelect = requireElement<HTMLSelectElement>(root, 'select[data-ai-model-metadata="supportsVision"]');
		const toolsSelect = requireElement<HTMLSelectElement>(root, 'select[data-ai-model-metadata="supportsToolCalls"]');
		expect(visionSelect.value).toBe("");
		expect(toolsSelect.value).toBe("");
		const vision = getModelMenu(root, "data-ai-model-metadata-menu", "supportsVision");
		expect(vision.trigger.textContent).toContain("未知");

		vision.trigger.click();
		requireElement<HTMLButtonElement>(vision.menu, '[data-select-menu-option][data-select-menu-value="true"]').click();

		expect(visionSelect.value).toBe("true");
		// 能力字段不触发整段重绘：菜单节点保持，选择后已关闭并就地同步。
		expect(getModelMenu(root, "data-ai-model-metadata-menu", "supportsVision").menu).toBe(vision.menu);
		expect(vision.list.hidden).toBe(true);
		expect(vision.trigger.textContent).toContain("支持");

		requireElement<HTMLButtonElement>(root, "[data-ai-configuration-save]").click();
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		const saved = aiSettingsStore.getConfigurations()[0].models.find((model) => model.id === "A1");
		expect(saved).toMatchObject({ supportsVision: true });
		expect(saved?.supportsToolCalls).toBeUndefined();
	});

	it("keeps per-model menus mutually exclusive in the manage list and remounts cleanly after redraw", async () => {
		const aiSettingsStore = seedTwoModelAccount();
		const { root } = await mountConsole({ aiSettingsStore });
		requireElement<HTMLButtonElement>(root, "[data-ai-configuration-edit]").click();

		const menus = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-api-format-menu]"));
		expect(menus.map((menu) => menu.dataset.aiModelApiFormatMenu)).toEqual(["A1", "shared"]);
		menus.forEach((menu) => {
			const details = menu.closest("details");
			if (details) details.open = true;
		});
		const first = getModelMenu(root, "data-ai-model-api-format-menu", "A1");
		const second = getModelMenu(root, "data-ai-model-api-format-menu", "shared");
		const observedChanges: string[] = [];
		root.addEventListener("change", (event) => {
			const target = event.target;
			if (target instanceof HTMLSelectElement && target.dataset.aiModelListApiFormat) {
				observedChanges.push(`${target.dataset.aiModelListApiFormat}=${target.value}`);
			}
		});

		first.trigger.click();
		expect(first.list.hidden).toBe(false);
		second.trigger.click();
		expect(first.list.hidden).toBe(true);
		expect(second.list.hidden).toBe(false);

		requireElement<HTMLButtonElement>(second.menu, '[data-select-menu-option][data-select-menu-value="openai-chat-completions"]').click();
		expect(observedChanges).toEqual(["shared=openai-chat-completions"]);
		expect(requireElement<HTMLSelectElement>(root, '[data-ai-model-list-api-format="shared"]').value).toBe("openai-chat-completions");
		expect(requireElement<HTMLSelectElement>(root, '[data-ai-model-list-api-format="A1"]').value).toBe("");

		// 重绘后旧菜单节点移除、新节点重新可用（监听随挂载重新安装）。
		expect(first.menu.isConnected).toBe(false);
		const rebuilt = getModelMenu(root, "data-ai-model-api-format-menu", "shared");
		expect(document.activeElement).toBe(rebuilt.trigger);
		rebuilt.trigger.click();
		expect(rebuilt.list.hidden).toBe(false);
		const selected = requireElement<HTMLButtonElement>(rebuilt.menu, '[data-select-menu-option][aria-selected="true"]');
		expect(pressKey(selected, "Escape").defaultPrevented).toBe(true);
		expect(rebuilt.list.hidden).toBe(true);
		expect(document.activeElement).toBe(rebuilt.trigger);
		// 重复当前值不重复派发 change。
		rebuilt.trigger.click();
		requireElement<HTMLButtonElement>(rebuilt.menu, '[data-select-menu-option][data-select-menu-value="openai-chat-completions"]').click();
		expect(observedChanges).toEqual(["shared=openai-chat-completions"]);
	});

	it("saves and restores a manually declared reasoning profile for the current endpoint", async () => {
		const aiSettingsStore = seedTwoModelAccount();
		const { root } = await mountConsole({ aiSettingsStore });
		openModelEditor(root, "A1");

		const capability = getModelMenu(root, "data-ai-model-reasoning-menu", "capability");
		expect(capability.trigger.textContent).toContain("未知");
		capability.trigger.click();
		requireElement<HTMLButtonElement>(capability.menu, '[data-select-menu-option][data-select-menu-value="supported"]').click();
		const levels = requireElement<HTMLInputElement>(root, '[data-ai-model-reasoning="levels"]');
		levels.value = "low, medium, high";
		levels.dispatchEvent(new Event("change", { bubbles: true }));
		const mapping = requireElement<HTMLTextAreaElement>(root, '[data-ai-model-reasoning="request-mapping"]');
		mapping.value = JSON.stringify({ path: "reasoning.custom_effort", values: { light: "balanced", high: "deep" } });
		mapping.dispatchEvent(new Event("change", { bubbles: true }));

		requireElement<HTMLButtonElement>(root, "[data-ai-configuration-save]").click();
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		expect(aiSettingsStore.getConfigurations()[0].models.find((model) => model.id === "A1")?.reasoningProfile).toEqual({
			source: "manual",
			modelId: "A1",
			capability: "supported",
			control: "effort",
			apiFormat: "openai-chat-completions",
			servicePresetId: "custom-openai-compatible",
			endpointProfile: "custom-compatible",
			baseURL: "https://account-a.example/v1",
			thinkingLevelMap: { low: "low", medium: "medium", high: "high" },
			requestMapping: { intensity: { path: "reasoning.custom_effort", values: { light: "balanced", high: "deep" } } },
		});

		openModelEditor(root, "A1");
		expect(requireElement<HTMLInputElement>(root, '[data-ai-model-reasoning="levels"]').value).toBe("low, medium, high");
		expect(getModelMenu(root, "data-ai-model-reasoning-menu", "capability").trigger.textContent).toContain("支持");
	});

	it("requires a new reasoning declaration after the model protocol changes", async () => {
		const aiSettingsStore = seedTwoModelAccount();
		const [configuration] = aiSettingsStore.getConfigurations();
		aiSettingsStore.saveConfiguration({
			...configuration,
			models: configuration.models.map((model) => model.id === "shared" ? {
				...model, thinkingIntensity: "high",
				reasoningProfile: {
					source: "manual", modelId: "shared", capability: "supported", control: "effort",
					apiFormat: "anthropic-messages", servicePresetId: "custom-openai-compatible",
					endpointProfile: "custom-compatible", baseURL: configuration.baseURL,
					thinkingLevelMap: { high: "high" },
					requestMapping: { intensity: { path: "output_config.effort", values: { high: "high" } } },
				},
			} : model),
		});
		const { root } = await mountConsole({ aiSettingsStore });
		openModelEditor(root, "shared");
		const format = requireElement<HTMLSelectElement>(root, '[data-ai-model-list-api-format="shared"]');
		format.value = "openai-chat-completions";
		format.dispatchEvent(new Event("change", { bubbles: true }));
		const capability = requireElement<HTMLSelectElement>(root, '[data-ai-model-reasoning="capability"]');
		expect(capability.value).toBe("unknown");
		expect(root.textContent).toContain("请为当前路线重新填写能力和映射");
		requireElement<HTMLButtonElement>(root, "[data-ai-configuration-save]").click();
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		expect(root.querySelector('[data-ai-model-row][data-model-id="shared"]')?.textContent).toContain("思考 · 自动");
	});

	it("saves a token budget range and request body path for one model", async () => {
		const aiSettingsStore = seedTwoModelAccount();
		const { root } = await mountConsole({ aiSettingsStore });
		openModelEditor(root, "A1");
		const min = requireElement<HTMLInputElement>(root, '[data-ai-model-reasoning="budget-min"]');
		const max = requireElement<HTMLInputElement>(root, '[data-ai-model-reasoning="budget-max"]');
		const path = requireElement<HTMLInputElement>(root, '[data-ai-model-reasoning="budget-path"]');
		min.value = "1024";
		max.value = "8192";
		path.value = "reasoning.budget_tokens";
		for (const input of [min, max, path]) input.dispatchEvent(new Event("change", { bubbles: true }));

		const control = getModelMenu(root, "data-ai-model-reasoning-menu", "control");
		control.trigger.click();
		requireElement<HTMLButtonElement>(control.menu, '[data-select-menu-option][data-select-menu-value="token-budget"]').click();
		const capability = getModelMenu(root, "data-ai-model-reasoning-menu", "capability");
		capability.trigger.click();
		requireElement<HTMLButtonElement>(capability.menu, '[data-select-menu-option][data-select-menu-value="supported"]').click();
		requireElement<HTMLButtonElement>(root, "[data-ai-configuration-save]").click();
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		expect(aiSettingsStore.getConfigurations()[0].models.find((model) => model.id === "A1")?.reasoningProfile).toMatchObject({
			control: "token-budget",
			tokenBudget: { min: 1024, max: 8192 },
			requestMapping: { budget: { path: "reasoning.budget_tokens" } },
		});
	});
});
