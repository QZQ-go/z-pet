// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance, openAiPanel, openAiSettingsFormForPreset } from "./test-helpers";

describe("continuous AI model editor", () => {
	afterEach(() => { document.body.replaceChildren(); });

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
