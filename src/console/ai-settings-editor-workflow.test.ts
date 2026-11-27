// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import { mountPetConsoleApp } from "./app";
import { chooseAiServicePreset, createStorageStub, createTestAppearance, openAiPanel, openAiProviderSelection, openAiSettingsFormForPreset } from "./test-helpers";

describe("continuous AI model editor", () => {
	afterEach(() => { document.body.replaceChildren(); });

	it("keeps the service protocol when saving a service with a model override", async () => {
		const root = document.createElement("div");
		const store = createMemoryAiSettingsStore();
		store.saveConfiguration({
			providerId: "openai-compatible", servicePresetId: "custom-openai-compatible",
			baseURL: "https://example.test/v1", apiFormat: "openai-chat-completions", modelId: "overridden",
			models: [
				{ id: "overridden", enabled: true, source: "manual", apiFormat: "openai-responses" },
				{ id: "inherited", enabled: true, source: "manual" },
			],
		});
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store });
		try {
			openAiPanel(root);
			root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")!.click();
			expect(root.querySelector<HTMLSelectElement>('[data-ai-setting="apiFormat"]')?.value).toBe("openai-chat-completions");
			root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
			await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
			expect(store.getConfigurations()[0]).toMatchObject({
				apiFormat: "openai-chat-completions",
				models: [{ id: "overridden", apiFormat: "openai-responses" }, { id: "inherited" }],
			});
			expect(store.getConfigurations()[0].models[1].apiFormat).toBeUndefined();
		} finally { cleanup(); }
	});

	it("fills unknown metadata on refresh and preserves saved capability choices and image understanding", async () => {
		const root = document.createElement("div");
		const store = createMemoryAiSettingsStore();
		const config = store.saveConfiguration({
			providerId: "openai", modelId: "vision",
			models: [
				{ id: "vision", enabled: true, source: "remote", displayName: "自用视觉", supportsVision: true, supportsToolCalls: false, maxOutputTokens: 1000 },
				{ id: "candidate", added: false, enabled: false, source: "remote", displayName: "Old" },
			],
		});
		const imageSelection = { configurationId: config.id, modelId: "vision" };
		store.setImageUnderstandingModel(imageSelection);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store,
			aiModelDiscoverer: async () => ({
				ok: true, providerId: "openai", apiFormat: "openai-responses",
				models: [
					{ id: "vision", source: "remote", displayName: "Provider name", supportsToolCalls: true, contextWindowTokens: 2000 },
					{ id: "candidate", source: "remote", displayName: "New" },
				],
			}),
		});
		try {
			openAiPanel(root);
			root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")!.click();
			root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")!.click();
			await vi.waitFor(() => expect(root.querySelector("[data-ai-model-discovery]")?.textContent).toContain("New"));
			root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
			await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
			expect(store.getConfigurations()[0].models).toMatchObject([
				{ id: "vision", displayName: "自用视觉", supportsVision: true, supportsToolCalls: false, contextWindowTokens: 2000, maxOutputTokens: 1000 },
				{ id: "candidate", displayName: "New", added: false, enabled: false },
			]);
			expect(store.getImageUnderstandingModel()).toEqual(imageSelection);
		} finally { cleanup(); }
	});

	it("uses the destination preset's model discovery after changing providers", async () => {
		const root = document.createElement("div");
		const store = createMemoryAiSettingsStore();
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store });
		try {
			openAiPanel(root, "models");
			openAiSettingsFormForPreset(root, "deepseek");
			const preset = root.querySelector<HTMLSelectElement>('[data-ai-setting="servicePresetId"]')!;
			preset.value = "moonshot-kimi";
			preset.dispatchEvent(new Event("change", { bubbles: true }));
			expect(root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")?.disabled).toBe(false);
			root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
			await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
			expect(store.getConfigurations()[0]).toMatchObject({
				servicePresetId: "moonshot-kimi", modelDiscovery: { type: "openai-models" },
			});
		} finally { cleanup(); }
	});

	it("keeps associated models expanded and restores the active candidate after redraw", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryAiSettingsStore({ providerId: "openai", modelId: "saved-model" });
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store });
		try {
			openAiPanel(root);
			root.querySelector<HTMLButtonElement>("[data-ai-service-edit]")!.click();
			const models = root.querySelector<HTMLDetailsElement>("details[data-ai-model-management-section]")!;
			expect(models.open).toBe(false);
			models.open = true;
			root.querySelector<HTMLElement>(".pet-ai-config-dialog__body")!.scrollTop = 165;
			const candidate = root.querySelector<HTMLInputElement>("[data-ai-recommended-model]:not(:checked)")!;
			const modelId = candidate.dataset.aiRecommendedModel;
			candidate.focus();
			candidate.checked = true;
			candidate.dispatchEvent(new Event("change", { bubbles: true }));
			const nextModels = root.querySelector<HTMLDetailsElement>("details[data-ai-model-management-section]")!;
			const nextCandidate = Array.from(root.querySelectorAll<HTMLInputElement>("[data-ai-recommended-model]"))
				.find((input) => input.dataset.aiRecommendedModel === modelId)!;
			expect(nextModels.open).toBe(true);
			expect(nextCandidate.checked).toBe(true);
			expect(document.activeElement).toBe(nextCandidate);
			expect(root.querySelector<HTMLElement>(".pet-ai-config-dialog__body")?.scrollTop).toBe(165);
			expect(store.getConfigurations()[0].modelIds).toEqual(["saved-model"]);
		} finally { cleanup(); }
	});

	it("keeps a model failure on the pool row instead of a service-row repair action", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryAiSettingsStore({ providerId: "openai", modelId: "saved-model" });
		const configuration = store.getConfigurations()[0];
		store.recordConnectionTest(configuration.id, { modelId: configuration.modelId, testedAt: new Date().toISOString(), ok: false, errorKind: "model-unavailable" }, configuration.testRevision);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store });
		try {
			openAiPanel(root);
			// ZP-2026-0182：服务商行不再提供修复动作；失败状态留在模型池行，修复经「编辑」进入表单。
			expect(root.querySelector("[data-ai-configuration-repair]")).toBeNull();
			expect(root.querySelector("[data-ai-connection-repair-hint]")).toBeNull();
			expect(root.querySelector('[data-ai-model-row] [data-ai-model-status="failure"]')).not.toBeNull();
			root.querySelector<HTMLButtonElement>('[data-ai-services-dialog] [data-ai-service-edit]')!.click();
			expect(root.querySelector<HTMLElement>("[data-ai-settings-dialog]")?.dataset.aiEditingConfiguration).toBe(configuration.id);
			// 关联模型默认折叠，由用户按需展开。
			expect(root.querySelector<HTMLDetailsElement>("details[data-ai-model-management-section]")?.open).toBe(false);
		} finally { cleanup(); }
	});

	it.each(["cancel", "save"] as const)("returns focus to the service management edit button after %s", async (action) => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryAiSettingsStore({ providerId: "openai", modelId: "saved-model" });
		const configuration = store.getConfigurations()[0];
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store });
		try {
			openAiPanel(root);
			expect(root.querySelector("[data-ai-model-source][data-ai-configuration-edit]")).not.toBeNull();
			root.querySelector<HTMLButtonElement>("[data-ai-services-dialog] [data-ai-service-edit]")!.click();
			if (action === "save") {
				const name = root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')!;
				name.value = "Renamed service";
				name.dispatchEvent(new Event("input", { bubbles: true }));
				root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
				await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
			} else {
				root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
			}
			const expected = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-services-dialog] [data-ai-service-edit]"))
				.find((button) => button.dataset.aiConfigurationEdit === configuration.id);
			expect(expected).toBeDefined();
			expect(document.activeElement).toBe(expected);
			expect(document.activeElement?.closest("[data-ai-services-dialog]")).not.toBeNull();
		} finally { cleanup(); }
	});

	it("closes a new service form without confirmation when only preset defaults are present", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryAiSettingsStore();
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store });
		try {
			openAiPanel(root, "models");
			openAiSettingsFormForPreset(root, "custom-openai-compatible");
			expect(root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')?.value).toBe("自定义 OpenAI 兼容服务");

			root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();

			expect(root.querySelector("[data-ai-settings-choice-dialog]")).toBeNull();
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
			expect(root.querySelector("[data-ai-retained-draft]")).toBeNull();
			expect(store.getConfigurations()).toHaveLength(0);
		} finally { cleanup(); }
	});

	it("keeps a secret draft only in this console and supports resume and discard", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryAiSettingsStore();
		const credentials = createMemoryAiCredentialStore();
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store, aiCredentialStore: credentials });
		openAiPanel(root, "models");
		openAiSettingsFormForPreset(root, "custom-openai-compatible");
		const name = root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')!;
		name.value = "Draft account";
		name.dispatchEvent(new Event("input", { bubbles: true }));
		const key = root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!;
		key.value = "memory-only-draft-secret";
		key.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
		root.querySelector<HTMLButtonElement>('[data-ai-settings-choice="preserve"]')!.click();
		await Promise.resolve();
		expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
		expect(store.getConfigurations()).toHaveLength(0);
		expect(credentials.getSnapshot()).toEqual({});
		root.querySelector<HTMLButtonElement>("[data-ai-settings-draft-resume]")!.click();
		expect(root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')!.value).toBe("Draft account");
		expect(root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!.value).toBe("memory-only-draft-secret");
		expect(root.innerHTML).not.toContain("memory-only-draft-secret");
		root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
		root.querySelector<HTMLButtonElement>('[data-ai-settings-choice="discard"]')!.click();
		await Promise.resolve();
		expect(root.querySelector("[data-ai-retained-draft]")).toBeNull();
		expect(store.getConfigurations()).toHaveLength(0);
		expect(credentials.getSnapshot()).toEqual({});
		cleanup();
	});

	// ZP-2026-0182：管理窗口标题栏的「添加模型」沿用既有保留草稿提示，不破坏表单生命周期。
	it("routes the services window add-model entry through the retained draft prompt", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryAiSettingsStore();
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store });
		try {
			openAiPanel(root, "models");
			// 先造一个保留草稿：改动服务商名称后选择「保留并关闭」。
			openAiProviderSelection(root);
			chooseAiServicePreset(root, "custom-openai-compatible");
			const name = root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')!;
			name.value = "Draft account";
			name.dispatchEvent(new Event("input", { bubbles: true }));
			root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
			root.querySelector<HTMLButtonElement>('[data-ai-settings-choice="preserve"]')!.click();
			await Promise.resolve();
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();

			// 取消：草稿提示叠在管理窗口上，窗口原样保留。
			root.querySelector<HTMLButtonElement>('[data-ai-settings-page-open="connections"]')!.click();
			expect(root.querySelector("[data-ai-services-dialog]")).not.toBeNull();
			root.querySelector<HTMLButtonElement>("[data-ai-services-add-model]")!.click();
			expect(root.querySelector('[data-ai-settings-choice-dialog]')?.textContent).toContain("已有未保存的草稿");
			root.querySelector<HTMLButtonElement>('[data-ai-settings-choice="continue"]')!.click();
			await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-choice-dialog]")).toBeNull());
			expect(root.querySelector("[data-ai-services-dialog]")).not.toBeNull();

			// 继续编辑：恢复保留的草稿，管理窗口退出，关闭表单后回到主页而不是窗口。
			root.querySelector<HTMLButtonElement>("[data-ai-services-add-model]")!.click();
			root.querySelector<HTMLButtonElement>('[data-ai-settings-choice="resume"]')!.click();
			await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull());
			expect(root.querySelector("[data-ai-services-dialog]")).toBeNull();
			expect(root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')?.value).toBe("Draft account");
			root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
			root.querySelector<HTMLButtonElement>('[data-ai-settings-choice="preserve"]')!.click();
			await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
			expect(root.querySelector("[data-ai-services-dialog]")).toBeNull();

			// 放弃草稿并添加：退出管理窗口，进入新的服务商选择；取消后落回「管理服务商」。
			root.querySelector<HTMLButtonElement>('[data-ai-settings-page-open="connections"]')!.click();
			root.querySelector<HTMLButtonElement>("[data-ai-services-add-model]")!.click();
			root.querySelector<HTMLButtonElement>('[data-ai-settings-choice="discard"]')!.click();
			await vi.waitFor(() => expect(root.querySelector("[data-ai-service-preset-chooser]")).not.toBeNull());
			expect(root.querySelector("[data-ai-services-dialog]")).toBeNull();
			expect(root.querySelector("[data-ai-retained-draft]")).toBeNull();
			root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
			expect(document.activeElement?.hasAttribute("data-ai-manage-services")).toBe(true);
			expect(store.getConfigurations()).toHaveLength(0);
		} finally { cleanup(); root.remove(); }
	});

	it("discards discovery results from an earlier credential version", async () => {
		const root = document.createElement("div");
		let resolveOld: ((result: AiModelDiscoveryResult) => void) | undefined;
		let requests = 0;
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: createMemoryAiSettingsStore(), aiModelDiscoverer: () => {
			requests += 1;
			return requests === 1 ? new Promise((resolve) => { resolveOld = resolve; }) : Promise.resolve({ ok: true, providerId: "openai-compatible", apiFormat: "openai-responses", models: [{ id: "new-key-model", source: "remote" }] });
		} });
		openAiPanel(root, "models");
		openAiSettingsFormForPreset(root, "custom-openai-compatible");
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")!.click();
		const key = root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!;
		key.value = "new-key";
		key.dispatchEvent(new Event("input", { bubbles: true }));
		expect(root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")!.disabled).toBe(false);
		root.querySelector<HTMLButtonElement>("[data-ai-model-discovery-refresh]")!.click();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(root.querySelector('[data-ai-discovered-model="new-key-model"]')).not.toBeNull();
		resolveOld?.({ ok: true, providerId: "openai-compatible", apiFormat: "openai-responses", models: [{ id: "old-key-model", source: "remote" }] });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(root.querySelector('[data-ai-discovered-model="old-key-model"]')).toBeNull();
		expect(root.querySelector('[data-ai-discovered-model="new-key-model"]')).not.toBeNull();
		cleanup();
	});

	it("stages credential removal until save and leaves the saved key intact on discard", async () => {
		const root = document.createElement("div");
		const store = createMemoryAiSettingsStore({ providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", modelId: "saved-model", baseURL: "http://127.0.0.1:9999/v1" });
		const configuration = store.getConfigurations()[0];
		const credentials = createMemoryAiCredentialStore();
		await credentials.setCredential(configuration.credentialRef, "saved-secret");
		store.recordConnectionTest(configuration.id, { modelId: "saved-model", testedAt: new Date().toISOString(), ok: true }, configuration.testRevision);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store, aiCredentialStore: credentials });
		openAiPanel(root, "models");
		root.querySelector<HTMLButtonElement>('[data-ai-model-action="edit"]')!.click();
		root.querySelector<HTMLButtonElement>("[data-ai-credential-clear]")!.click();
		expect(credentials.getCredential(configuration.credentialRef, configuration.providerId)).toBe("saved-secret");
		expect(store.getConfigurations()[0].modelTests).toHaveLength(1);
		root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
		root.querySelector<HTMLButtonElement>('[data-ai-settings-choice="discard"]')!.click();
		await Promise.resolve();
		expect(credentials.getCredential(configuration.credentialRef, configuration.providerId)).toBe("saved-secret");
		root.querySelector<HTMLButtonElement>('[data-ai-model-action="edit"]')!.click();
		root.querySelector<HTMLButtonElement>("[data-ai-credential-clear]")!.click();
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		expect(credentials.getCredential(configuration.credentialRef, configuration.providerId)).toBeUndefined();
		expect(store.getConfigurations()[0].modelTests ?? []).toHaveLength(0);
		cleanup();
	});

	it("keeps another editor's secret draft when a delayed service deletion completes", async () => {
		const root = document.createElement("div");
		const store = createMemoryAiSettingsStore();
		const removed = store.saveConfiguration({ id: "removed-service", providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", modelId: "removed-model", serviceName: "Removed service", baseURL: "http://127.0.0.1:9999/v1" });
		store.saveConfiguration({ id: "remaining-service", providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", modelId: "remaining-model", serviceName: "Remaining service", baseURL: "http://127.0.0.1:9998/v1" });
		const credentials = createMemoryAiCredentialStore();
		await credentials.setCredential(removed.credentialRef, "removed-service-key");
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store, aiCredentialStore: credentials });
		let finishFlush: (() => void) | undefined;
		store.flush = vi.fn(() => new Promise<void>((resolve) => { finishFlush = resolve; }));
		let finishDelete: (() => void) | undefined;
		const deleteKey = vi.spyOn(credentials, "deleteCredential").mockImplementationOnce(() => new Promise<void>((resolve) => { finishDelete = resolve; }));
		openAiPanel(root);
		Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-delete]"))
			.find((action) => action.dataset.aiConfigurationDelete === removed.id)!.click();
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-delete-confirm]")!.click();
		openAiPanel(root, "models");
		root.querySelector<HTMLButtonElement>('[data-ai-model-action="edit"]')!.click();
		const key = root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!;
		key.value = "another-editor-draft-key";
		key.dispatchEvent(new Event("input", { bubbles: true }));
		finishFlush?.();
		await vi.waitFor(() => expect(deleteKey).toHaveBeenCalled());
		expect(root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!.value).toBe("another-editor-draft-key");
		finishDelete?.();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(root.querySelector<HTMLInputElement>("[data-ai-credential-input]")!.value).toBe("another-editor-draft-key");
		expect(root.querySelector<HTMLInputElement>('[data-ai-setting="serviceName"]')!.value).toBe("Remaining service");
		cleanup();
	});

	it("names a manual model before saving the new service", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryAiSettingsStore();
		const tester = vi.fn();
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: store, aiConnectionTester: tester });
		openAiPanel(root, "models");
		openAiSettingsFormForPreset(root, "custom-openai-compatible");
		expect(document.activeElement).toBe(root.querySelector("[data-ai-credential-input]"));
		const address = root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]')!;
		address.value = "http://127.0.0.1:9999/v1";
		address.dispatchEvent(new Event("input", { bubbles: true }));
		const entry = root.querySelector<HTMLTextAreaElement>("[data-ai-model-list-input]")!;
		entry.value = "manual-named-model";
		root.querySelector<HTMLButtonElement>("[data-ai-model-list-add]")!.click();
		const name = root.querySelector<HTMLInputElement>('[data-ai-model-display-name="manual-named-model"]')!;
		name.value = "My manual model";
		name.dispatchEvent(new Event("input", { bubbles: true }));
		expect(store.getConfigurations()).toHaveLength(0);
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		expect(store.getConfigurations()[0].models.find((model) => model.id === "manual-named-model")).toMatchObject({ displayName: "My manual model", source: "manual", added: true });
		expect(tester).not.toHaveBeenCalled();
		cleanup();
	});
});
