import { describe, expect, it, vi } from "vitest";
import { createMemoryAiSettingsStore, type AiSettingsConfiguration } from "../ai/ai-settings-store";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import { createConsoleAiSettingsFormDraft } from "./ai-settings-state";
import { createDraftFromConfiguration } from "./ai-settings-form-draft";
import { createAiSettingsConfigurationSaveFlowController } from "./ai-settings-configuration-save-flow";

function setup(existing?: AiSettingsConfiguration) {
	const store = createMemoryAiSettingsStore();
	const current = existing ? store.saveConfiguration(existing) : undefined;
	let draft = current ? createDraftFromConfiguration(current) : createConsoleAiSettingsFormDraft({ providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", modelId: "first", authPolicy: "none", baseURL: "http://127.0.0.1:9999/v1" }, ["first", "second"], [{ id: "first", added: true, enabled: true, source: "manual" }, { id: "second", added: true, enabled: true, source: "manual" }]);
	const tester = vi.fn(async (input): Promise<AiConnectionDiagnostic> => ({ ok: true, providerId: input.providerId, modelId: input.modelId, apiFormat: "openai-chat-completions", endpointKind: "chat-completions", credentialSource: "not-required" }));
	const credentials = createMemoryAiCredentialStore();
	let apiKey = "";
	const committed = vi.fn();
	const toast = vi.fn();
	const closed = vi.fn();
	const controller = createAiSettingsConfigurationSaveFlowController({
		initialIsTestingAiConnection: false, editingConfigurationId: current?.id ?? null,
		aiSettingsStore: store, aiCredentialStore: credentials, aiConnectionTester: tester,
		readDraft: () => draft, readApiKey: () => apiKey, clearApiKeyInput: vi.fn(), readSaveValidationError: () => null,
		refreshDraftFromSettings: () => draft, hasTestSaveBlocker: () => false, updateTestSaveControls: vi.fn(),
		setAiSettings: vi.fn(), setAiSettingsFormDraft: vi.fn(), setAiSettingsFormHasDraftApiKey: vi.fn(),
		setAiModelDiscoveryResult: vi.fn(), setAiConnectionDiagnostic: vi.fn(), setAiSettingsFormModeClosed: closed,
		setIsTestingAiConnection: vi.fn(), syncMarkup: vi.fn(), syncMarkupPreservingDialogScroll: vi.fn(),
		onConfigurationCommitted: committed,
		toastController: { show: toast, dismiss: vi.fn(), clear: vi.fn(), destroy: vi.fn() },
	});
	return { controller, store, credentials, committed, tester, toast, closed, setApiKey: (value: string) => { apiKey = value; }, setDraft: (next: typeof draft) => { draft = next; } };
}

describe("AI settings save flow", () => {
	it("only saves selected members and sends no validation request", async () => {
		const { controller, store, tester } = setup();
		expect(await controller.saveConfiguration({ closeForm: true, showToast: true })).not.toBeNull();
		expect(store.getConfigurations()[0].modelIds).toEqual(["first", "second"]);
		expect(tester).not.toHaveBeenCalled();
	});

	it("verifies models sequentially after commit and cancels requests not yet sent", async () => {
		const { controller, store, tester, closed } = setup();
		let finish: ((diagnostic: AiConnectionDiagnostic) => void) | undefined;
		tester.mockImplementationOnce((input) => new Promise((resolve) => {
			expect(store.getConfigurations()[0].modelIds).toEqual(["first", "second"]);
			finish = resolve;
			expect(input.modelId).toBe("first");
		}));
		controller.testAndSaveConfiguration();
		await vi.waitFor(() => expect(tester).toHaveBeenCalledTimes(1));
		controller.cancelPendingTests();
		finish?.({ ok: true, providerId: "openai-compatible", modelId: "first", apiFormat: "openai-chat-completions", endpointKind: "chat-completions", credentialSource: "not-required" });
		await vi.waitFor(() => expect(closed).toHaveBeenCalled());
		expect(tester).toHaveBeenCalledTimes(1);
		expect(store.getConfigurations()[0].models).toHaveLength(2);
	});

	it("does not verify a display-name-only edit", async () => {
		const base = createMemoryAiSettingsStore().saveConfiguration({ providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", modelId: "first", authPolicy: "none", baseURL: "http://127.0.0.1:9999/v1", models: [{ id: "first", added: true, enabled: true, source: "manual" }] });
		const { controller, tester, closed, setDraft } = setup(base);
		setDraft({ ...createDraftFromConfiguration(base), models: base.models.map((model) => ({ ...model, displayName: "My model" })) });
		controller.testAndSaveConfiguration();
		await vi.waitFor(() => expect(closed).toHaveBeenCalled());
		expect(tester).not.toHaveBeenCalled();
	});

	it("clears only the edited account when another account depends on the legacy key", async () => {
		const original = createMemoryAiSettingsStore().saveConfiguration({ providerId: "openai", modelId: "first" });
		const { controller, store, credentials, setDraft, setApiKey } = setup(original);
		const other = store.saveConfiguration({ providerId: "openai", serviceName: "Other", modelId: "other" });
		await credentials.setCredential("openai", "shared-fixture");
		setDraft({ ...createDraftFromConfiguration(original), clearStoredCredential: true });
		expect(await controller.saveConfiguration({ closeForm: true, showToast: false })).not.toBeNull();
		expect(credentials.getCredentialStatus(original.credentialRef, "openai").status).toBe("missing");
		expect(credentials.getCredentialStatus(other.credentialRef, "openai").status).toBe("configured");
		setApiKey("replacement-fixture");
		expect(await controller.saveConfiguration({ closeForm: true, showToast: false })).not.toBeNull();
		expect(credentials.getCredential(original.credentialRef, "openai")).toBe("replacement-fixture");
		expect(credentials.getCredential(other.credentialRef, "openai")).toBe("shared-fixture");
	});

	it("creates a distinct account even when provider, name and endpoint match", async () => {
		const { controller, store } = setup();
		const first = store.saveConfiguration({ providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", modelId: "first", authPolicy: "none", baseURL: "http://127.0.0.1:9999/v1" });
		const second = await controller.saveConfiguration({ closeForm: true, showToast: true });
		expect(store.getConfigurations()).toHaveLength(2);
		expect(second?.id).not.toBe(first.id);
		expect(second?.credentialRef).not.toBe(first.credentialRef);
	});

	it("does not resurrect a service deleted while its credential write was pending", async () => {
		const existing = createMemoryAiSettingsStore().saveConfiguration({ providerId: "openai-compatible", modelId: "first", authPolicy: "none", models: [{ id: "first", added: true, enabled: true, source: "manual" }] });
		const { controller, store, credentials, setApiKey, toast } = setup(existing);
		let rejectWrite: ((reason: Error) => void) | undefined;
		vi.spyOn(credentials, "setCredential").mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectWrite = reject; }));
		setApiKey("new-key");
		const save = controller.saveConfiguration({ closeForm: true, showToast: true });
		store.deleteConfiguration(existing.id);
		rejectWrite?.(new Error("credential storage failed"));
		expect(await save).toBeNull();
		expect(store.getConfigurations()).toHaveLength(0);
		expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("配置冲突") }));
	});

	it("reports interrupted verification without claiming untested models passed", async () => {
		const { controller, store, tester, toast, closed } = setup();
		let finish: ((diagnostic: AiConnectionDiagnostic) => void) | undefined;
		tester.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
		controller.testAndSaveConfiguration();
		await vi.waitFor(() => expect(tester).toHaveBeenCalledTimes(1));
		store.saveConfiguration({ ...store.getConfigurations()[0], baseURL: "http://127.0.0.1:9998/v1" });
		finish?.({ ok: true, providerId: "openai-compatible", modelId: "first", apiFormat: "openai-chat-completions", endpointKind: "chat-completions", credentialSource: "not-required" });
		await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("已停止后续验证") })));
		expect(tester).toHaveBeenCalledTimes(1);
		expect(closed).not.toHaveBeenCalled();
		expect(JSON.stringify(toast.mock.calls)).not.toContain("全部通过");
	});

	it("rejects a stale result from the final in-flight probe", async () => {
		const { controller, store, tester, toast, closed } = setup();
		let finish: ((diagnostic: AiConnectionDiagnostic) => void) | undefined;
		tester.mockImplementationOnce(async (input) => ({ ok: true, providerId: input.providerId, modelId: input.modelId, apiFormat: "openai-chat-completions", endpointKind: "chat-completions", credentialSource: "not-required" }));
		tester.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
		controller.testAndSaveConfiguration();
		await vi.waitFor(() => expect(tester).toHaveBeenCalledTimes(2));
		store.deleteConfiguration(store.getConfigurations()[0].id);
		finish?.({ ok: true, providerId: "openai-compatible", modelId: "second", apiFormat: "openai-chat-completions", endpointKind: "chat-completions", credentialSource: "not-required" });
		await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("已停止后续验证") })));
		expect(closed).not.toHaveBeenCalled();
		expect(JSON.stringify(toast.mock.calls)).not.toContain("全部通过");
	});
});
