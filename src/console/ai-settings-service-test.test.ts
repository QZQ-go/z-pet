// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore, type AiConnectionModel, type AiSettingsSnapshot } from "../ai/ai-settings-store";
import { mountPetConsoleApp } from "./app";
import type { PetConsoleToastOptions } from "./pet-console-toast";
import { createStorageStub, createTestAppearance, openAiPanel } from "./test-helpers";

const { showToast } = vi.hoisted(() => ({
	showToast: vi.fn((_options: PetConsoleToastOptions) => "service-test-toast"),
}));
vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: () => ({ show: showToast, dismiss: vi.fn(), clear: vi.fn(), destroy: vi.fn() }),
}));

const cleanups: Array<() => void> = [];

async function mountService(models: AiConnectionModel[], modelId = "previous-model") {
	const settings = createMemoryAiSettingsStore();
	const configuration = settings.saveConfiguration({
		id: "service-under-test", credentialRef: "ai-connection:service-under-test",
		providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", authPolicy: "none",
		serviceName: "Service under test", baseURL: "https://example.com/v1", modelId, models,
	});
	const tester = vi.fn(async (input: AiSettingsSnapshot): Promise<AiConnectionDiagnostic> => ({
		ok: true, providerId: input.providerId, modelId: input.modelId, apiFormat: "openai-chat-completions",
		endpointKind: "chat-completions", credentialSource: "not-required",
	}));
	const root = document.createElement("div");
	document.body.append(root);
	cleanups.push(await mountPetConsoleApp(root, {
		appearance: createTestAppearance(), storage: createStorageStub(), aiSettingsStore: settings,
		aiCredentialStore: createMemoryAiCredentialStore(), aiConnectionTester: tester,
	}));
	openAiPanel(root);
	const action = root.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")!;
	return { settings, configuration, tester, action };
}

describe("service connection test model selection", () => {
	afterEach(() => {
		cleanups.splice(0).forEach((cleanup) => cleanup());
		document.body.replaceChildren();
		showToast.mockClear();
	});

	it("uses the first enabled added member when the saved test model was disabled", async () => {
		const { settings, configuration, tester, action } = await mountService([
			{ id: "previous-model", added: true, enabled: false, source: "manual" },
			{ id: "available-model", added: true, enabled: true, source: "manual" },
		]);
		expect(configuration.modelId).toBe("previous-model");
		action.click();
		await vi.waitFor(() => expect(settings.getConfigurations()[0].modelTests).toEqual([expect.objectContaining({ modelId: "available-model", ok: true })]));
		expect(tester).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ modelId: "available-model", credentialRef: configuration.credentialRef }));
		expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "正在测试 AI 连接", message: expect.stringContaining("/ available-model ·") }));
		expect(settings.getConfigurations()[0].modelId).toBe("previous-model");
	});

	it("retains an eligible current test model even when another enabled member comes first", async () => {
		const { settings, tester, action } = await mountService([
			{ id: "another-model", added: true, enabled: true, source: "manual" },
			{ id: "previous-model", added: true, enabled: true, source: "manual" },
		]);
		action.click();
		await vi.waitFor(() => expect(settings.getConfigurations()[0].modelTests).toEqual([expect.objectContaining({ modelId: "previous-model", ok: true })]));
		expect(tester).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ modelId: "previous-model" }));
	});

	it("records a thrown probe failure against the same eligible model that was requested", async () => {
		const { settings, tester, action } = await mountService([
			{ id: "previous-model", added: true, enabled: false, source: "manual" },
			{ id: "available-model", added: true, enabled: true, source: "manual" },
		]);
		tester.mockRejectedValueOnce(new Error("fixture unavailable"));
		action.click();
		await vi.waitFor(() => expect(settings.getConfigurations()[0].modelTests).toEqual([expect.objectContaining({ modelId: "available-model", ok: false, errorKind: "provider-unavailable" })]));
		expect(tester).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ modelId: "available-model" }));
		expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "正在测试 AI 连接", message: expect.stringContaining("/ available-model ·") }));
	});

	it.each([
		["empty", []],
		["disabled", [{ id: "previous-model", added: true, enabled: false, source: "manual" }]],
	] as const)("does not probe a service whose model membership is %s", async (_state, models) => {
		const { settings, tester, action } = await mountService([...models]);
		// A dispatched event also verifies the handler guard independently of disabled markup.
		action.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await Promise.resolve();
		expect(tester).not.toHaveBeenCalled();
		expect(showToast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "正在测试 AI 连接" }));
		expect(settings.getConfigurations()[0].modelTests).toBeUndefined();
	});
});
