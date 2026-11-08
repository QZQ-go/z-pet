// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { mountPetConsoleApp } from "./app";
import type { PetConsoleToastOptions } from "./pet-console-toast";
import { createStorageStub, createTestAppearance, openAiPanel } from "./test-helpers";

const { showToast } = vi.hoisted(() => ({
	showToast: vi.fn((_options: PetConsoleToastOptions) => "provider-delete-toast"),
}));
vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: () => ({ show: showToast, dismiss: vi.fn(), clear: vi.fn(), destroy: vi.fn() }),
}));

const cleanups: Array<() => void> = [];

async function mountAccounts(sameProvider: boolean) {
	const settings = createMemoryAiSettingsStore();
	const removed = settings.saveConfiguration({
		id: "personal-account", credentialRef: "ai-connection:personal-account",
		providerId: "openai-compatible", servicePresetId: "custom-openai-compatible",
		serviceName: "Personal account", baseURL: "https://example.com/v1", modelId: "shared-model",
	});
	const remaining = settings.saveConfiguration({
		id: "work-account", credentialRef: "ai-connection:work-account",
		providerId: sameProvider ? "openai-compatible" : "openai",
		servicePresetId: sameProvider ? "custom-openai-compatible" : "openai",
		serviceName: "Work account", baseURL: "https://example.com/v1", modelId: "shared-model",
	});
	const credentials = createMemoryAiCredentialStore({
		[removed.credentialRef]: "personal-fixture-key",
		[remaining.credentialRef]: "work-fixture-key",
		"openai-compatible": "legacy-fixture-key",
	});
	const deleteCredential = vi.spyOn(credentials, "deleteCredential");
	const root = document.createElement("div");
	document.body.append(root);
	cleanups.push(await mountPetConsoleApp(root, {
		appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: settings, aiCredentialStore: credentials,
	}));
	openAiPanel(root);
	const confirmDelete = (clearCredential = true) => {
		const card = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"))
			.find((element) => element.dataset.aiConfigurationCard === removed.id)!;
		card.querySelector<HTMLButtonElement>("[data-ai-configuration-menu-trigger]")?.click();
		Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-delete]"))
			.find((button) => button.dataset.aiConfigurationDelete === removed.id)!.click();
		root.querySelector<HTMLInputElement>("[data-ai-configuration-delete-credential]")!.checked = clearCredential;
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-delete-confirm]")!.click();
	};
	return { root, settings, credentials, removed, remaining, deleteCredential, confirmDelete };
}

describe("individual AI provider configuration deletion", () => {
	afterEach(() => {
		cleanups.splice(0).forEach((cleanup) => cleanup());
		document.body.replaceChildren();
		vi.restoreAllMocks();
		showToast.mockClear();
	});

	it("preserves another account and the provider fallback while clearing deleted default and title references", async () => {
		const { settings, credentials, removed, remaining, deleteCredential, confirmDelete } = await mountAccounts(true);
		const deletedSelection = { configurationId: removed.id, modelId: removed.modelId };
		const survivingSelection = { configurationId: remaining.id, modelId: remaining.modelId };
		settings.setDefaultChatModel(deletedSelection);
		settings.setTitleTaskModel(deletedSelection);
		settings.setLastUsedModel(survivingSelection);
		confirmDelete();
		await vi.waitFor(() => expect(deleteCredential).toHaveBeenCalledExactlyOnceWith(removed.credentialRef));
		expect(settings.getConfigurations()).toEqual([remaining]);
		expect(credentials.getCredential(removed.credentialRef)).toBeUndefined();
		expect(credentials.getCredential(remaining.credentialRef)).toBe("work-fixture-key");
		expect(credentials.getCredential("openai-compatible")).toBe("legacy-fixture-key");
		expect(settings.getDefaultChatModel()).toBeNull();
		expect(settings.getTitleTaskModel()).toBeNull();
		expect(settings.getLastUsedModel()).toEqual(survivingSelection);
		expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("其他配置及旧版共享 Key 保留") }));
	});

	it("clears the legacy fallback with the final provider account and preserves unrelated references", async () => {
		const { settings, credentials, removed, remaining, deleteCredential, confirmDelete } = await mountAccounts(false);
		const survivingSelection = { configurationId: remaining.id, modelId: remaining.modelId };
		settings.setDefaultChatModel(survivingSelection);
		settings.setTitleTaskModel(survivingSelection);
		settings.setLastUsedModel({ configurationId: removed.id, modelId: removed.modelId });
		confirmDelete();
		await vi.waitFor(() => expect(deleteCredential).toHaveBeenCalledExactlyOnceWith(removed.credentialRef, removed.providerId));
		expect(credentials.getCredential(removed.credentialRef)).toBeUndefined();
		expect(credentials.getCredential("openai-compatible")).toBeUndefined();
		expect(credentials.getCredential(remaining.credentialRef)).toBe("work-fixture-key");
		expect(settings.getDefaultChatModel()).toEqual(survivingSelection);
		expect(settings.getTitleTaskModel()).toEqual(survivingSelection);
		expect(settings.getLastUsedModel()).toBeNull();
		expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("旧版共享 Key 也已清理") }));
	});

	it("keeps retry scoped to the original account even after the sibling configuration is removed", async () => {
		const { settings, credentials, removed, remaining, deleteCredential, confirmDelete } = await mountAccounts(true);
		deleteCredential.mockImplementationOnce(() => Promise.reject(new Error("fixture write failure")));
		confirmDelete();
		await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "连接已删除，本机 Key 清理失败" })));
		settings.deleteConfiguration(remaining.id);
		const retry = showToast.mock.calls.find(([toast]) => toast.action)?.[0].action;
		expect(retry?.label).toBe("重试清理 Key");
		retry!.onClick();
		await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "本机 Key 已清理" })));
		expect(deleteCredential.mock.calls).toEqual([[removed.credentialRef], [removed.credentialRef]]);
		expect(credentials.getCredential(removed.credentialRef)).toBeUndefined();
		expect(credentials.getCredential(remaining.credentialRef)).toBe("work-fixture-key");
		expect(credentials.getCredential("openai-compatible")).toBe("legacy-fixture-key");
	});

	it("narrows retry cleanup when a new account starts using the provider fallback", async () => {
		const { settings, credentials, removed, deleteCredential, confirmDelete } = await mountAccounts(false);
		deleteCredential.mockImplementationOnce(() => Promise.reject(new Error("fixture write failure")));
		confirmDelete();
		await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "连接已删除，本机 Key 清理失败" })));
		settings.saveConfiguration({ id: "new-account", credentialRef: "ai-connection:new-account", providerId: removed.providerId, modelId: "shared-model" });
		showToast.mock.calls.find(([toast]) => toast.action)![0].action!.onClick();
		await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "本机 Key 已清理" })));
		expect(deleteCredential.mock.calls).toEqual([[removed.credentialRef, removed.providerId], [removed.credentialRef]]);
		expect(credentials.getCredential("openai-compatible")).toBe("legacy-fixture-key");
	});

	it("retains the independent key by explicit choice without claiming another account can reuse it", async () => {
		const { credentials, removed, deleteCredential, confirmDelete } = await mountAccounts(true);
		confirmDelete(false);
		await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("不会自动分配给其他配置") })));
		expect(deleteCredential).not.toHaveBeenCalled();
		expect(credentials.getCredential(removed.credentialRef)).toBe("personal-fixture-key");
		expect(credentials.getCredential("openai-compatible")).toBe("legacy-fixture-key");
	});
});
