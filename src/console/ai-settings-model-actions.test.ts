// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import { createMemoryAiSettingsStore, type AiSettingsSnapshot } from "../ai/ai-settings-store";
import { flushMicrotasks } from "../pet-app/test-helpers";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance } from "./test-helpers";

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: () => ({ show: showToast, dismiss: vi.fn(), clear: vi.fn(), destroy: vi.fn() }),
}));

const cleanups: (() => void)[] = [];
afterEach(() => {
	cleanups.splice(0).forEach((cleanup) => cleanup());
	document.body.replaceChildren();
	showToast.mockClear();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

async function mountModelPage(aiConnectionTester?: (input: AiSettingsSnapshot) => Promise<AiConnectionDiagnostic>) {
	const root = document.createElement("div");
	document.body.append(root);
	const storage = createStorageStub();
	vi.stubGlobal("localStorage", storage);
	const store = createMemoryAiSettingsStore();
	const credentials = createMemoryAiCredentialStore();
	const a = store.saveConfiguration({
		providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", serviceName: "Account A", modelId: "A1", modelIds: ["A1", "shared"],
		baseURL: "https://account-a.example/v1", authPolicy: "optional", apiFormat: "openai-chat-completions",
		models: [{ id: "A1", enabled: true, source: "manual" }, { id: "shared", enabled: true, source: "remote", supportsVision: true, apiFormat: "anthropic-messages" }],
	});
	const b = store.saveConfiguration({
		providerId: "openai-compatible", serviceName: "Account B", modelId: "shared", baseURL: "https://account-b.example/v1",
	});
	credentials.setCredential(a.credentialRef, "key-a");
	credentials.setCredential(b.credentialRef, "key-b");
	store.setDefaultChatModel({ configurationId: a.id, modelId: "A1" });
	store.setLastUsedModel({ configurationId: a.id, modelId: "A1" });
	store.setTitleTaskModel({ configurationId: a.id, modelId: "A1" });
	const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage, aiSettingsStore: store, aiCredentialStore: credentials, aiConnectionTester });
	cleanups.push(cleanup);
	root.querySelector<HTMLButtonElement>('[data-console-nav="ai"]')!.click();
	root.querySelector<HTMLButtonElement>('[data-ai-settings-page-open="models"]')?.click();
	const action = (kind: string, configurationId = a.id, modelId = "shared") => Array.from(root.querySelectorAll<HTMLButtonElement>(`[data-ai-model-action="${kind}"]`))
		.find((button) => button.dataset.configurationId === configurationId && button.dataset.modelId === modelId)!;
	const add = () => {
		const button = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-model-add][data-configuration-id]"))
			.find((candidate) => candidate.dataset.configurationId === a.id);
		expect(button).toBeDefined();
		button!.click();
	};
	return { root, store, credentials, a, b, action, add, cleanup };
}

function diagnostic(input: AiSettingsSnapshot): AiConnectionDiagnostic {
	return { ok: true, providerId: input.providerId, modelId: input.modelId, apiFormat: "anthropic-messages", endpointKind: "messages", credentialSource: "stored" };
}

describe("AI model overview actions", () => {
	it("tests the clicked non-default model with its account and metadata without changing selections", async () => {
		let resolveTest!: (result: AiConnectionDiagnostic) => void;
		const tester = vi.fn<(input: AiSettingsSnapshot) => Promise<AiConnectionDiagnostic>>(() => new Promise((resolve) => { resolveTest = resolve; }));
		const { store, a, b, action } = await mountModelPage(tester);
		const previous = store.getConfigurations();
		action("test").click();
		await vi.waitFor(() => expect(tester).toHaveBeenCalledOnce());
		const input = tester.mock.calls[0][0];
		expect(input).toMatchObject({ modelId: "shared", credentialRef: a.credentialRef, baseURL: a.baseURL, authPolicy: "optional", models: expect.arrayContaining([expect.objectContaining({ id: "shared", apiFormat: "anthropic-messages" })]) });
		expect(action("test").closest("[data-ai-model-row]")?.querySelector("[data-ai-model-status]")?.getAttribute("data-ai-model-status")).toBe("pending");
		expect(action("test", b.id).closest("[data-ai-model-row]")?.querySelector("[data-ai-model-status]")?.getAttribute("data-ai-model-status")).toBe("untested");
		resolveTest(diagnostic(input));
		await vi.waitFor(() => expect(store.getConfigurations()[0].connectionTest?.modelId).toBe("shared"));
		expect(store.getConfigurations().map(({ connectionTest: _test, ...configuration }) => configuration)).toEqual(previous);
		expect(store.getDefaultChatModel()).toEqual({ configurationId: a.id, modelId: "A1" });
		expect(store.getLastUsedModel()).toEqual({ configurationId: a.id, modelId: "A1" });
		expect(store.getTitleTaskModel()).toEqual({ configurationId: a.id, modelId: "A1" });
	});

	it("rejects late test results after the connection is edited", async () => {
		let finish!: (result: AiConnectionDiagnostic) => void;
		const tester = vi.fn<(input: AiSettingsSnapshot) => Promise<AiConnectionDiagnostic>>(() => new Promise((resolve) => { finish = resolve; }));
		const { store, a, action } = await mountModelPage(tester);
		action("test").click();
		await vi.waitFor(() => expect(tester).toHaveBeenCalledOnce());
		store.saveConfiguration({ ...a, serviceName: "Changed account" });
		showToast.mockClear();
		finish(diagnostic(tester.mock.calls[0][0]));
		await vi.waitFor(() => expect(action("test").disabled).toBe(false));
		expect(store.getConfigurations()[0].connectionTest).toBeUndefined();
		expect(showToast).not.toHaveBeenCalled();
	});

	it("edits one model, keeps connection fields and the other account, and restores its row focus", async () => {
		const { root, store, credentials, a, b, action } = await mountModelPage();
		const before = store.getConfigurations();
		action("edit").click();
		expect(Array.from(root.querySelectorAll("[data-ai-model-list-item]")).map((element) => element.getAttribute("data-ai-model-list-item"))).toEqual(["shared"]);
		const name = root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")!;
		name.value = "Shared renamed";
		name.dispatchEvent(new Event("input", { bubbles: true }));
		const format = root.querySelector<HTMLSelectElement>("[data-ai-model-list-api-format]")!;
		format.value = "gemini-generate-content";
		format.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
		expect(store.getConfigurations()).toEqual(before);
		expect(document.activeElement).toBe(action("edit"));
		action("edit").click();
		const nextName = root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")!;
		nextName.value = "Shared renamed";
		nextName.dispatchEvent(new Event("input", { bubbles: true }));
		const nextFormat = root.querySelector<HTMLSelectElement>("[data-ai-model-list-api-format]")!;
		nextFormat.value = "gemini-generate-content";
		nextFormat.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLFormElement>("[data-ai-settings-form]")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		const saved = store.getConfigurations()[0];
		expect(saved).toMatchObject({ credentialRef: a.credentialRef, baseURL: a.baseURL, authPolicy: "optional", apiFormat: a.apiFormat, modelId: "A1" });
		expect(saved.models.find((model) => model.id === "shared")).toMatchObject({ displayName: "Shared renamed", apiFormat: "gemini-generate-content", source: "remote", supportsVision: true });
		expect(saved.models.find((model) => model.id === "A1")).toEqual(a.models[0]);
		expect(store.getConfigurations()[1]).toEqual(b);
		expect(credentials.getCredential(a.credentialRef)).toBe("key-a");
		expect(document.activeElement).toBe(action("edit"));
	});

	it("adds models as a draft, cancels without saving, and keeps the saved test model and credentials", async () => {
		const { root, store, credentials, a, add } = await mountModelPage();
		const before = store.getConfigurations();
		add();
		const entry = root.querySelector<HTMLTextAreaElement>("[data-ai-model-list-input]")!;
		entry.value = "new-one\nnew-two";
		root.querySelector<HTMLButtonElement>("[data-ai-model-list-add]")!.click();
		expect(store.getConfigurations()).toEqual(before);
		root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
		expect(store.getConfigurations()).toEqual(before);
		expect(document.activeElement).toBe(root.querySelector("[data-ai-model-add-menu] [data-select-menu-trigger]"));
		add();
		root.querySelector<HTMLTextAreaElement>("[data-ai-model-list-input]")!.value = "new-one\nnew-two";
		root.querySelector<HTMLButtonElement>("[data-ai-model-list-add]")!.click();
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
		await vi.waitFor(() => expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull());
		expect(store.getConfigurations()[0]).toMatchObject({ modelId: "A1", modelIds: ["A1", "shared", "new-one", "new-two"], authPolicy: "optional", baseURL: a.baseURL, credentialRef: a.credentialRef });
		expect(credentials.getCredential(a.credentialRef)).toBe("key-a");
		expect(store.getDefaultChatModel()).toEqual({ configurationId: a.id, modelId: "A1" });
	});

	it("removes only the target model, clears invalid defaults, and protects each connection's last model", async () => {
		const { store, credentials, a, b, action } = await mountModelPage();
		expect(action("remove", b.id).disabled).toBe(true);
		action("remove", a.id, "A1").click();
		await vi.waitFor(() => expect(store.getConfigurations()[0].modelIds).toEqual(["shared"]));
		expect(store.getConfigurations()[0].modelId).toBe("shared");
		expect(store.getConfigurations()[1]).toEqual(b);
		expect(store.getDefaultChatModel()).toBeNull();
		expect(store.getLastUsedModel()).toBeNull();
		expect(store.getTitleTaskModel()).toBeNull();
		expect(credentials.getCredential(a.credentialRef)).toBe("key-a");
		await vi.waitFor(() => expect(action("remove").disabled).toBe(true));
	});

	it("keeps the model editor and draft after disk persistence fails without reporting success", async () => {
		const { root, store, credentials, a, action } = await mountModelPage();
		store.flush = vi.fn(() => Promise.reject(new Error("disk unavailable")));
		action("edit").click();
		const name = root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")!;
		name.value = "Unsaved on disk";
		name.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
		await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "AI 配置未能写入本机磁盘" })));
		expect(root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")?.value).toBe("Unsaved on disk");
		expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
		expect(showToast).not.toHaveBeenCalledWith(expect.objectContaining({ tone: "success" }));
		expect(credentials.getCredential(a.credentialRef)).toBe("key-a");
	});

	it("does not repaint or reattach listeners when a model test resolves after cleanup", async () => {
		let finish!: (result: AiConnectionDiagnostic) => void;
		const tester = vi.fn<(input: AiSettingsSnapshot) => Promise<AiConnectionDiagnostic>>(() => new Promise((resolve) => {
			finish = resolve;
		}));
		const { root, action, cleanup } = await mountModelPage(tester);
		action("test").click();
		await vi.waitFor(() => expect(tester).toHaveBeenCalledOnce());
		const input = tester.mock.calls[0][0];
		const markupHost = root.querySelector<HTMLElement>("[data-console-markup-host]")!;
		const cleanupIndex = cleanups.indexOf(cleanup);
		if (cleanupIndex >= 0) cleanups.splice(cleanupIndex, 1);
		cleanup();
		const sentinel = document.createElement("span");
		sentinel.dataset.reviewSentinel = "true";
		markupHost.append(sentinel);
		finish(diagnostic(input));
		await flushMicrotasks(24);
		expect(markupHost.querySelector("[data-review-sentinel]")).toBe(sentinel);
		expect(root.querySelector("[data-ai-model-row]")).not.toBeNull();
		const connectionsPage = root.querySelector<HTMLButtonElement>("[data-ai-settings-page-open=connections]")!;
		connectionsPage.click();
		expect(connectionsPage.getAttribute("aria-current")).toBe("false");
	});

	it.each(["save", "remove"] as const)("does not repaint or reattach listeners when a model %s flush finishes after cleanup", async (operation) => {
		let finishFlush!: () => void;
		const { root, store, action, cleanup } = await mountModelPage();
		store.flush = vi.fn(() => new Promise<void>((resolve) => {
			finishFlush = resolve;
		}));
		if (operation === "save") {
			action("edit").click();
			const name = root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")!;
			name.value = "Pending save";
			name.dispatchEvent(new Event("input", { bubbles: true }));
			root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
		} else action("remove").click();
		await vi.waitFor(() => expect(store.flush).toHaveBeenCalledOnce());
		const markupHost = root.querySelector<HTMLElement>("[data-console-markup-host]")!;
		const cleanupIndex = cleanups.indexOf(cleanup);
		if (cleanupIndex >= 0) cleanups.splice(cleanupIndex, 1);
		cleanup();
		const sentinel = document.createElement("span");
		sentinel.dataset.reviewSentinel = "true";
		markupHost.append(sentinel);
		const connectionsPage = root.querySelector<HTMLButtonElement>("[data-ai-settings-page-open=connections]")!;
		finishFlush();
		await flushMicrotasks(24);
		expect(markupHost.querySelector("[data-review-sentinel]")).toBe(sentinel);
		expect(root.querySelector("[data-ai-settings-page-open=connections]")).toBe(connectionsPage);
		connectionsPage.click();
		expect(connectionsPage.getAttribute("aria-current")).toBe("false");
	});

	it("keeps a newly opened different model draft when an earlier save finishes", async () => {
		let finishFlush!: () => void;
		const { root, store, a, action } = await mountModelPage();
		store.flush = vi.fn(() => new Promise<void>((resolve) => {
			finishFlush = resolve;
		}));
		action("edit", a.id, "shared").click();
		const firstName = root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")!;
		firstName.value = "First pending save";
		firstName.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
		await vi.waitFor(() => expect(store.flush).toHaveBeenCalledOnce());
		root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
		action("edit", a.id, "A1").click();
		const secondName = root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")!;
		secondName.value = "Second draft stays";
		secondName.dispatchEvent(new Event("input", { bubbles: true }));
		finishFlush();
		await flushMicrotasks(24);
		expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
		expect(root.querySelector<HTMLElement>("[data-ai-model-list-item]")?.getAttribute("data-ai-model-list-item")).toBe("A1");
		expect(root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")?.value).toBe("Second draft stays");
	});

	it("keeps a reopened same-model draft when the cancelled editor's save finishes", async () => {
		let finishFlush!: () => void;
		const { root, store, a, action } = await mountModelPage();
		store.flush = vi.fn(() => new Promise<void>((resolve) => {
			finishFlush = resolve;
		}));
		action("edit", a.id, "shared").click();
		root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")!.value = "First pending save";
		root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")!.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]")!.click();
		await vi.waitFor(() => expect(store.flush).toHaveBeenCalledOnce());
		root.querySelector<HTMLButtonElement>("[data-ai-settings-form-cancel]")!.click();
		action("edit", a.id, "shared").click();
		const reopenedName = root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")!;
		reopenedName.value = "Reopened draft stays";
		reopenedName.dispatchEvent(new Event("input", { bubbles: true }));
		finishFlush();
		await flushMicrotasks(24);
		expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
		expect(root.querySelector<HTMLElement>("[data-ai-model-list-item]")?.getAttribute("data-ai-model-list-item")).toBe("shared");
		expect(root.querySelector<HTMLInputElement>("[data-ai-model-display-name]")?.value).toBe("Reopened draft stays");
	});

	it("refuses a stale remove click when an external update leaves only one enabled model", async () => {
		const { store, a, action } = await mountModelPage();
		const staleRemove = action("remove", a.id, "shared");
		store.saveConfiguration({
			...a,
			models: a.models.map((model) => model.id === "A1" ? { ...model, enabled: false } : model),
		});
		staleRemove.click();
		await flushMicrotasks(12);
		const current = store.getConfigurations()[0];
		expect(current.models.find((model) => model.id === "shared")?.enabled).toBe(true);
		expect(current.models.filter((model) => model.enabled).map((model) => model.id)).toEqual(["shared"]);
	});

	it("removes a model with a disabled primary and keeps the fallback enabled model selected", async () => {
		const { store, a, action } = await mountModelPage();
		store.saveConfiguration({
			...a,
			modelId: "A1",
			modelIds: ["A1", "shared", "third"],
			models: [
				{ id: "A1", enabled: false, source: "manual" },
				{ id: "shared", enabled: true, source: "manual" },
				{ id: "third", enabled: true, source: "manual" },
			],
		});
		await vi.waitFor(() => expect(action("remove", a.id, "shared")).toBeTruthy());
		action("remove", a.id, "shared").click();
		await vi.waitFor(() => expect(store.getConfigurations()[0].modelId).toBe("third"));
		expect(store.getConfigurations()[0].models.filter((model) => model.enabled).map((model) => model.id)).toEqual(["third"]);
	});
});
