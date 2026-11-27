// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore, type AiConnectionModel, type AiSettingsSnapshot } from "../ai/ai-settings-store";
import { mountPetConsoleApp } from "./app";
import type { PetConsoleToastOptions } from "./pet-console-toast";
import { createStorageStub, createTestAppearance, openAiPanel } from "./test-helpers";

const { showToast } = vi.hoisted(() => ({
	showToast: vi.fn((_options: PetConsoleToastOptions) => "model-test-toast"),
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
	// ZP-2026-0182：服务商级测试已下线，测试动作只挂在模型池的对应模型行上。
	expect(root.querySelector("[data-ai-configuration-test]")).toBeNull();
	const action = (model: string): HTMLButtonElement => {
		const button = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-ai-model-action="test"]'))
			.find((candidate) => candidate.dataset.configurationId === configuration.id && candidate.dataset.modelId === model);
		if (!button) throw new Error(`Expected the ${model} test action to mount`);
		return button;
	};
	return { root, settings, configuration, tester, action };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("model row test targeting", () => {
	afterEach(() => {
		cleanups.splice(0).forEach((cleanup) => cleanup());
		document.body.replaceChildren();
		showToast.mockClear();
	});

	it("tests the clicked member, records the result against it and keeps the saved test model", async () => {
		const { settings, configuration, tester, action } = await mountService([
			{ id: "previous-model", added: true, enabled: false, source: "manual" },
			{ id: "available-model", added: true, enabled: true, source: "manual" },
		]);
		expect(configuration.modelId).toBe("previous-model");
		// 停用成员仍留在池内，但不可测试。
		expect(action("previous-model").disabled).toBe(true);
		action("available-model").click();
		await vi.waitFor(() => expect(settings.getConfigurations()[0].modelTests).toEqual([expect.objectContaining({ modelId: "available-model", ok: true })]));
		expect(tester).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ modelId: "available-model", credentialRef: configuration.credentialRef }));
		expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "正在测试模型", message: expect.stringContaining("available-model ·") }));
		expect(settings.getConfigurations()[0].modelId).toBe("previous-model");
	});

	it("records a thrown probe failure against the same model that was requested", async () => {
		const { settings, tester, action } = await mountService([
			{ id: "previous-model", added: true, enabled: false, source: "manual" },
			{ id: "available-model", added: true, enabled: true, source: "manual" },
		]);
		tester.mockRejectedValueOnce(new Error("fixture unavailable"));
		action("available-model").click();
		await vi.waitFor(() => expect(settings.getConfigurations()[0].modelTests).toEqual([expect.objectContaining({ modelId: "available-model", ok: false, errorKind: "provider-unavailable" })]));
		expect(tester).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ modelId: "available-model" }));
		expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "正在测试模型", message: expect.stringContaining("available-model ·") }));
	});

	it.each([
		["empty", []],
		["disabled", [{ id: "previous-model", added: true, enabled: false, source: "manual" }]],
	] as const)("does not probe a service whose model membership is %s", async (_state, models) => {
		const { root, settings, tester, action } = await mountService([...models]);
		if (models.length === 0) {
			// 空池没有可测成员：模型池不渲染任何测试按钮。
			expect(root.querySelector('[data-ai-model-action="test"]')).toBeNull();
		} else {
			// A dispatched event also verifies the handler guard independently of disabled markup.
			action(models[0].id).dispatchEvent(new MouseEvent("click", { bubbles: true }));
		}
		await settle();
		expect(tester).not.toHaveBeenCalled();
		expect(showToast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "正在测试模型" }));
		expect(settings.getConfigurations()[0].modelTests).toBeUndefined();
	});
});
