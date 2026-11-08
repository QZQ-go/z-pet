import { describe, expect, it } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { DEFAULT_INSTALLED_ASSET_STORE_INDEX } from "../asset-store/pet-installed-asset-store";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import { savePetPreferences } from "../state/pet-preferences";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import {
	createConsoleAiSettingsFormDraft,
	createConsoleAiSettingsState,
} from "./ai-settings-state";
import { createDefaultActionEditorPanelState } from "./action-editor-panel";
import {
	createDefaultActionTemplatePanelState,
	type ActionTemplatePanelState,
} from "./action-editor-assets-state";
import { createConsoleRenderModel } from "./app-render-model";
import { createConsolePreferencesState } from "./preferences-state";
import { createConsoleSpaceManagementState } from "./space-management";
import { createConsoleSurfaceState } from "./surface-state";
import { createStorageStub, createTestAppearance } from "./test-helpers";

describe("console app render model", () => {
	it("projects current console controllers into markup options", () => {
		const appearance = createTestAppearance();
		const storage = createStorageStub();
		savePetPreferences(storage, {
			petScale: 1.4,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 15_000,
				restDurationMs: 6_000,
			},
			appearanceSources: {
				idle: "data:image/png;base64,idle",
			},
			actionEditorActionGroupSettings: {},
			dividerPercent: 42,
		});
		const preferencesService = createPetPreferencesService({ storage });
		const preferencesState = createConsolePreferencesState({
			appearance,
			preferences: preferencesService.getSnapshot(),
		});
		const aiSettingsStore = createMemoryAiSettingsStore();
		const activeConfiguration = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			modelId: "active-model",
			baseURL: "https://active.example.test/v1",
		});
		aiSettingsStore.activateConfiguration(activeConfiguration.id);
		aiSettingsStore.setTitleTaskModel({
			configurationId: activeConfiguration.id,
			modelId: "active-model",
		});
		const aiSettingsState = createConsoleAiSettingsState(
			aiSettingsStore.getSnapshot(),
		);
		aiSettingsState.setAiSettingsFormDraft(createConsoleAiSettingsFormDraft({
			providerId: "openai-compatible",
			modelId: "draft-model",
			baseURL: "https://draft.example.test/v1",
		}));
		aiSettingsState.setAiSettingsFormMode("create");
		aiSettingsState.setIsTestingAiConnection(true);
		aiSettingsState.setIsDiscoveringAiModels(true);
		aiSettingsState.setAiAuthStatus(activeConfiguration.id, "configured");
		aiSettingsState.setAiModelDiscoveryResult({
			ok: true,
			providerId: "openai-compatible",
			baseURL: "https://draft.example.test",
			apiFormat: "openai-responses",
			models: [{ id: "remote-model", source: "remote" }],
		});
		const surfaceState = createConsoleSurfaceState({
			initialSection: "gallery",
		});
		surfaceState.setOpenGalleryMenuId("gallery-item-1");
		surfaceState.setGallerySourceFilter("system");
		surfaceState.setGallerySearchQuery("手机");
		surfaceState.setGalleryUsageFilter("action-group-unused");
		surfaceState.setGalleryPage(2);
		const actionEditorPanelState = createDefaultActionEditorPanelState();
		actionEditorPanelState.activeAssetsPage = "picker";
		actionEditorPanelState.activePickerActionGroupId = "rest-phone";
		actionEditorPanelState.openActionGroupMenuId = "rest-phone";
		actionEditorPanelState.pickerSearchQuery = "phone";
		actionEditorPanelState.pickerCurrentItemId = "system-phone";
		const actionTemplateState: ActionTemplatePanelState = {
			...createDefaultActionTemplatePanelState(),
			initialTemplateId: "rest-phone-loop",
			initialActionGroupId: "rest-phone",
			source: "blueprint",
			fromBlueprint: true,
			viewMode: "current-suite",
			stateFilter: "free-activity",
		};
		actionEditorPanelState.actionTemplateState = actionTemplateState;

		const model = createConsoleRenderModel({
			preferencesState,
			aiSettingsState,
			surfaceState,
			spaceManagementState: createConsoleSpaceManagementState(),
			spaceManagementAvailable: false,
			actionEditorPanelState,
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
			bundledGalleryItems: [],
			installedAssetStoreIndex: DEFAULT_INSTALLED_ASSET_STORE_INDEX,
		});

		expect(model.dividerPercent).toBe(42);
		expect(model.appearance).toEqual(preferencesState.getAppearanceConfig());
		expect(model.appearanceSources).toEqual({
			...DEFAULT_BUNDLED_PET_ASSET_SOURCES,
			idle: "data:image/png;base64,idle",
		});
		expect(model.installedAssetStoreIndex).toBe(
			DEFAULT_INSTALLED_ASSET_STORE_INDEX,
		);
		expect(model.activeSection).toBe("gallery");
		expect(model.openGalleryMenuId).toBe("gallery-item-1");
		expect(model.gallerySourceFilter).toBe("system");
		expect(model.gallerySearchQuery).toBe("手机");
		expect(model.galleryUsageFilter).toBe("action-group-unused");
		expect(model.galleryPage).toBe(2);
		expect(model.gallerySelectionMode).toBe(false);
		expect(model.gallerySelectionSuiteId).toBeNull();
		expect(model.gallerySelectedItemIds).toEqual([]);
		expect(model.pendingGalleryDeleteRequest).toBeNull();
		expect(model.isDeletingGalleryItems).toBe(false);
		expect(model.openActionGroupMenuId).toBe("rest-phone");
		expect(model.activeActionEditorAssetsPage).toBe("picker");
		expect(model.activeActionEditorPickerActionGroupId).toBe("rest-phone");
		expect(model.actionEditorPickerSearchQuery).toBe("phone");
		expect(model.actionEditorPickerCurrentItemId).toBe("system-phone");
		expect(model.actionTemplateState).toEqual(actionTemplateState);
		expect(model.removedActionEditorActionGroupIds).toEqual([]);
		expect(model.aiSettingsFormDraft.modelId).toBe("draft-model");
		expect(model.aiSettingsFormMode).toBe("create");
		expect(model.aiSettingsFormStage).toBe("provider-selection");
		expect(model.aiSettingsEditingConfigurationId).toBeNull();
		expect(model.aiSettingsFormHasDraftApiKey).toBe(false);
		expect(model.aiModelOptions).toContain("gpt-4o-mini");
		expect(model.defaultChatModel).toBeNull();
		expect(model.titleTaskModel).toEqual({
			configurationId: activeConfiguration.id,
			modelId: "active-model",
		});
		expect(model.aiConfigurations).toEqual(
			aiSettingsStore.getConfigurations(),
		);
		expect(model.aiModelDiscoveryResult?.models[0]?.id).toBe("remote-model");
		expect(model.isDiscoveringAiModels).toBe(true);
		expect(model.isTestingAiConnection).toBe(true);
		expect(model.aiAuthStatuses).toEqual({ [activeConfiguration.id]: "configured" });
	});
});
