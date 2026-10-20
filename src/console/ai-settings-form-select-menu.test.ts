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
		requireElement<HTMLButtonElement>(root, '[data-ai-settings-choice="discard"]').click();
		await Promise.resolve();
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
		openAiSettingsFormForPreset(root, "openrouter");
		const select = requireElement<HTMLSelectElement>(root, '[data-ai-setting="apiFormat"]');
		const { trigger, list } = getMenu(root, "apiFormat");
		expect(select.options).toHaveLength(1);
		expect(select.disabled).toBe(true);
		expect(trigger.disabled).toBe(true);
		trigger.click();
		pressKey(trigger, "ArrowDown");
		expect(list.hidden).toBe(true);
		expect(select.value).toBe("ai-sdk-adapter-fallback");
	});

	it("lets OpenAI explicitly choose Responses and Chat while retaining the SDK default", async () => {
		const { root, aiSettingsStore } = await mountConsole();
		openAiSettingsFormForPreset(root, "openai");
		const select = requireElement<HTMLSelectElement>(root, '[data-ai-setting="apiFormat"]');
		expect(select.value).toBe("ai-sdk-adapter-fallback");
		expect(Array.from(select.options, (option) => option.value)).toEqual([
			"ai-sdk-adapter-fallback", "openai-responses", "openai-chat-completions",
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
