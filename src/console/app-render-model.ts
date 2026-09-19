import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { ActionEditorPanelState } from "./action-editor-panel";
import type { ConsoleAiSettingsStateController } from "./ai-settings-state";
import { getConsoleAiModelOptions } from "./ai-settings-wiring";
import type { RenderConsoleMarkupOptions } from "./app-rendering";
import type { ConsolePreferencesStateController } from "./preferences-state";
import type { ConsoleSurfaceStateController } from "./surface-state";

export interface CreateConsoleRenderModelOptions {
	preferencesState: ConsolePreferencesStateController;
	aiSettingsState: ConsoleAiSettingsStateController;
	surfaceState: ConsoleSurfaceStateController;
	actionEditorPanelState: ActionEditorPanelState;
	aiSettingsStore: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetStoreIndex: InstalledAssetStoreIndex;
	installedAssetRegistry?: InstalledAssetRegistry;
}

export function createConsoleRenderModel({
	preferencesState,
	aiSettingsState,
	surfaceState,
	actionEditorPanelState,
	aiSettingsStore,
	aiCredentialStore,
	bundledGalleryItems,
	installedAssetStoreIndex,
	installedAssetRegistry,
}: CreateConsoleRenderModelOptions): RenderConsoleMarkupOptions {
	const preferences = preferencesState.getPreferences();
	const aiState = aiSettingsState.getSnapshot();
	const surfaceSnapshot = surfaceState.getSnapshot();

	return {
		dividerPercent: preferences.dividerPercent,
		performancePowerMode: preferences.performancePowerMode,
		appearance: preferencesState.getAppearanceConfig(),
		appearanceSources: preferences.appearanceSources,
		gallerySystemItemNames: preferences.gallerySystemItemNames,
		suiteLibrary: preferences.suiteLibrary,
		installedAssetStoreIndex,
		installedAssetRegistry,
		actionEditorActionGroupSettings:
			preferences.actionEditorActionGroupSettings,
		actionGroups: preferences.actionGroups,
		createdActionGroups: preferences.createdActionGroups,
		actionGroupMaterialPools: preferences.actionGroupMaterialPools,
		removedActionEditorActionGroupIds:
			preferences.removedActionEditorActionGroupIds ?? [],
		triggerBindings: preferences.triggerBindings,
		traitsDraft: preferencesState.getTraitsDraft(),
		aiSettingsFormDraft: aiState.aiSettingsFormDraft,
		aiSettingsFormMode: aiState.aiSettingsFormMode,
		aiSettingsFormStage: aiState.aiSettingsFormStage,
		aiSettingsPage: aiState.aiSettingsPage,
		openAiConfigurationMenuId: aiState.openAiConfigurationMenuId,
		aiConfigurationOverviewId: aiState.aiConfigurationOverviewId,
		aiSettingsEditingConfigurationId: aiState.aiSettingsEditingConfigurationId,
		aiSettingsFormHasDraftApiKey: aiState.aiSettingsFormHasDraftApiKey,
		aiModelOptions: getConsoleAiModelOptions(
			aiState.aiSettingsFormDraft.providerId,
			aiState.aiSettingsFormDraft.apiFormat,
			aiState.aiSettingsFormDraft.servicePresetId,
		),
		aiConfigurations: aiSettingsStore.getConfigurations(),
		defaultChatModel: aiSettingsStore.getDefaultChatModel(),
		titleTaskModel: aiSettingsStore.getTitleTaskModel(),
		aiCredentialStore,
		aiConnectionDiagnostic: aiState.aiConnectionDiagnostic,
		aiModelDiscoveryResult: aiState.aiModelDiscoveryResult,
		isTestingAiConnection: aiState.isTestingAiConnection,
		isDiscoveringAiModels: aiState.isDiscoveringAiModels,
		bundledGalleryItems,
		activeSection: surfaceSnapshot.activeSection,
		openGalleryMenuId: surfaceSnapshot.openGalleryMenuId,
		galleryUsageFilter: surfaceSnapshot.galleryUsageFilter,
		galleryPage: surfaceSnapshot.galleryPage,
		openSuiteMenuId: surfaceSnapshot.openSuiteMenuId,
		openActionGroupMenuId: actionEditorPanelState.openActionGroupMenuId,
		openActionEditorMaterialMenuId: actionEditorPanelState.openMaterialMenuId,
		activeActionEditorPreviewActionGroupId:
			actionEditorPanelState.activePreviewActionGroupId,
		activeActionEditorPreviewMaterialId:
			actionEditorPanelState.activePreviewMaterialId,
		activeActionEditorTriggerToken: actionEditorPanelState.activeTriggerToken,
		returnToBlueprint: actionEditorPanelState.returnToBlueprint,
		blueprintWorkspaceState: actionEditorPanelState.blueprintWorkspaceState,
		pendingDeleteSuiteId: surfaceSnapshot.pendingDeleteSuiteId,
		activeActionEditorAssetsPage: actionEditorPanelState.activeAssetsPage,
		activeActionEditorPickerActionGroupId:
			actionEditorPanelState.activePickerActionGroupId,
		activeActionEditorMaterialManagerActionGroupId:
			actionEditorPanelState.activeMaterialManagerActionGroupId,
		activeActionEditorMaterialManagerReturnPage:
			actionEditorPanelState.activeMaterialManagerReturnPage,
		activeActionEditorActionGroupFilter:
			actionEditorPanelState.activeActionGroupFilter,
		activeActionEditorActionGroupPage:
			actionEditorPanelState.activeActionGroupPage,
		actionEditorPickerSearchQuery: actionEditorPanelState.pickerSearchQuery,
		actionEditorPickerCurrentItemId: actionEditorPanelState.pickerCurrentItemId,
		customActionGroupDraft: actionEditorPanelState.customActionGroupDraft,
	};
}
