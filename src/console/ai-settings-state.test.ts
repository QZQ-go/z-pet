import { describe, expect, it } from "vitest";
import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import { createDefaultAiSettingsSnapshot } from "../ai/ai-settings-store";
import {
	createConsoleAiSettingsFormDraft,
	createConsoleAiSettingsState,
} from "./ai-settings-state";

describe("console AI settings state", () => {
	it("tracks settings, form draft, diagnostic, and testing state", () => {
		const initialAiSettings = createDefaultAiSettingsSnapshot();
		const controller = createConsoleAiSettingsState(initialAiSettings);

		expect(controller.getSnapshot()).toEqual({
			aiSettings: initialAiSettings,
			aiSettingsFormDraft: createConsoleAiSettingsFormDraft(initialAiSettings),
			aiSettingsFormMode: "closed",
			aiSettingsFormStage: "connection-form",
			aiSettingsPage: "models",
			aiModelSearchQuery: "",
			aiModelServiceFilter: null,
			aiModelConfigurationFilter: null,
			aiSettingsEditingModelId: null,
			pendingAiModelTest: null,
			aiFirstRunSetupView: null,
			openAiConfigurationMenuId: null,
			aiConfigurationOverviewId: null,
			pendingDeleteAiConfigurationId: null,
			aiSettingsEditingConfigurationId: null,
			aiSettingsFormHasDraftApiKey: false,
			aiSettingsFormEditingApiAddress: false,
			aiConnectionDiagnostic: null,
			aiFailureDiagnostics: null,
			aiModelDiscoveryResult: null,
			aiAuthStatuses: {},
			isTestingAiConnection: false,
			isDiscoveringAiModels: false,
		});

		const nextAiSettings = {
			...initialAiSettings,
			modelId: "model-next",
		};
		const nextFormDraft = {
			...createConsoleAiSettingsFormDraft(nextAiSettings),
			baseURL: "https://example.test/v1",
		};
		const diagnostic: AiConnectionDiagnostic = {
			ok: true,
			providerId: nextFormDraft.providerId,
			modelId: nextFormDraft.modelId,
			baseURL: "https://example.test/v1",
			apiFormat: "openai-responses",
			endpointKind: "responses",
			credentialSource: "stored",
		};

		controller.setAiSettings(nextAiSettings);
		controller.setAiSettingsFormDraft(nextFormDraft);
		controller.setAiSettingsFormMode("create");
		expect(controller.getSnapshot()).toMatchObject({
			aiSettingsFormMode: "create",
			aiSettingsFormStage: "provider-selection",
		});

		controller.setAiSettingsFormStage("connection-form");
		expect(controller.getSnapshot()).toMatchObject({
			aiSettingsFormMode: "create",
			aiSettingsFormStage: "connection-form",
		});

		controller.setAiSettingsFormMode("edit", "configuration-1");
		controller.setAiSettingsPage("advanced");
		controller.setAiSettingsFormHasDraftApiKey(true);
		controller.setAiSettingsFormEditingApiAddress(true);
		controller.setAiConnectionDiagnostic(diagnostic);
		controller.setAiFailureDiagnostics([
			{
				errorCode: "model-unavailable",
				count: 1,
				latestCreatedAt: "2026-06-02T01:02:03.000Z",
			},
		]);
		controller.setIsTestingAiConnection(true);

		expect(controller.getSnapshot()).toEqual({
			aiSettings: nextAiSettings,
			aiSettingsFormDraft: nextFormDraft,
			aiSettingsFormMode: "edit",
			aiSettingsFormStage: "connection-form",
			aiSettingsPage: "advanced",
			aiModelSearchQuery: "",
			aiModelServiceFilter: null,
			aiModelConfigurationFilter: null,
			aiSettingsEditingModelId: null,
			pendingAiModelTest: null,
			aiFirstRunSetupView: null,
			openAiConfigurationMenuId: null,
			aiConfigurationOverviewId: null,
			pendingDeleteAiConfigurationId: null,
			aiSettingsEditingConfigurationId: "configuration-1",
			aiSettingsFormHasDraftApiKey: true,
			aiSettingsFormEditingApiAddress: true,
			aiConnectionDiagnostic: diagnostic,
			aiFailureDiagnostics: [
				{
					errorCode: "model-unavailable",
					count: 1,
					latestCreatedAt: "2026-06-02T01:02:03.000Z",
				},
			],
			aiModelDiscoveryResult: null,
			aiAuthStatuses: {},
			isTestingAiConnection: true,
			isDiscoveringAiModels: false,
		});

		controller.setAiSettingsFormMode("add-model", "configuration-1");

		expect(controller.getSnapshot()).toMatchObject({
			aiSettingsFormMode: "add-model",
			aiSettingsFormStage: "connection-form",
			aiSettingsEditingConfigurationId: "configuration-1",
			// 表单模式切换会复位地址编辑态。
			aiSettingsFormEditingApiAddress: false,
		});

		controller.setOpenAiConfigurationMenuId("configuration-1");
		expect(controller.getSnapshot()).toMatchObject({
			openAiConfigurationMenuId: "configuration-1",
			aiConfigurationOverviewId: null,
		});

		controller.setAiConfigurationOverviewId("configuration-1");
		expect(controller.getSnapshot()).toMatchObject({
			openAiConfigurationMenuId: null,
			aiConfigurationOverviewId: "configuration-1",
		});

		controller.setPendingDeleteAiConfigurationId("configuration-1");
		expect(controller.getSnapshot()).toMatchObject({
			openAiConfigurationMenuId: null,
			pendingDeleteAiConfigurationId: "configuration-1",
		});

		controller.setAiSettingsPage("connections");
		expect(controller.getSnapshot()).toMatchObject({
			aiSettingsPage: "connections",
			openAiConfigurationMenuId: null,
			aiConfigurationOverviewId: null,
			pendingDeleteAiConfigurationId: null,
		});
	});
});
