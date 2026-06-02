import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import { createConsoleLocalDiagnosticSummary } from "../diagnostics/local-diagnostics-copy";
import { createConsoleAiChatActionDiagnostic } from "./ai-chat-action-diagnostic";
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
}

export function createConsoleRenderModel({
	preferencesState,
	aiSettingsState,
	surfaceState,
	actionEditorPanelState,
	aiSettingsStore,
	aiCredentialStore,
	bundledGalleryItems,
}: CreateConsoleRenderModelOptions): RenderConsoleMarkupOptions {
	const preferences = preferencesState.getPreferences();
	const aiState = aiSettingsState.getSnapshot();
	const surfaceSnapshot = surfaceState.getSnapshot();

	return {
		petScale: preferences.petScale,
		dividerPercent: preferences.dividerPercent,
		appearance: preferencesState.getAppearanceConfig(),
		appearanceSources: preferences.appearanceSources,
		gallerySystemItemNames: preferences.gallerySystemItemNames,
		suiteLibrary: preferences.suiteLibrary,
		actionEditorActionGroupSettings:
			preferences.actionEditorActionGroupSettings,
		actionGroups: preferences.actionGroups,
		createdActionGroups: preferences.createdActionGroups,
		removedActionEditorActionGroupIds:
			preferences.removedActionEditorActionGroupIds ?? [],
		triggerBindings: preferences.triggerBindings,
		traitsDraft: preferencesState.getTraitsDraft(),
		aiSettings: aiState.aiSettings,
		aiSettingsFormDraft: aiState.aiSettingsFormDraft,
		aiSettingsFormMode: aiState.aiSettingsFormMode,
		aiSettingsFormStage: aiState.aiSettingsFormStage,
		aiSettingsEditingConfigurationId: aiState.aiSettingsEditingConfigurationId,
		aiSettingsFormHasDraftApiKey: aiState.aiSettingsFormHasDraftApiKey,
		aiModelOptions: getConsoleAiModelOptions(
			aiState.aiSettingsFormDraft.providerId,
			aiState.aiSettingsFormDraft.apiFormat,
			aiState.aiSettingsFormDraft.servicePresetId,
		),
		aiConfigurations: aiSettingsStore.getConfigurations(),
		activeConfigurationId: aiSettingsStore.getActiveConfigurationId(),
		titleTaskModel: aiSettingsStore.getTitleTaskModel(),
		aiCredentialStore,
		aiConnectionDiagnostic: aiState.aiConnectionDiagnostic,
		aiChatActionDiagnostic: createConsoleAiChatActionDiagnostic({
			preferences,
		}),
		aiFailureDiagnostics: aiState.aiFailureDiagnostics,
		localDiagnosticSummary: createConsoleLocalDiagnosticSummary(),
		aiModelDiscoveryResult: aiState.aiModelDiscoveryResult,
		isTestingAiConnection: aiState.isTestingAiConnection,
		isDiscoveringAiModels: aiState.isDiscoveringAiModels,
		bundledGalleryItems,
		activeSection: surfaceSnapshot.activeSection,
		openGalleryMenuId: surfaceSnapshot.openGalleryMenuId,
		openSuiteMenuId: surfaceSnapshot.openSuiteMenuId,
		openActionGroupMenuId: actionEditorPanelState.openActionGroupMenuId,
		pendingDeleteSuiteId: surfaceSnapshot.pendingDeleteSuiteId,
		activeActionEditorAssetsPage: actionEditorPanelState.activeAssetsPage,
		activeActionEditorPickerActionGroupId:
			actionEditorPanelState.activePickerActionGroupId,
		activeActionEditorActionGroupFilter:
			actionEditorPanelState.activeActionGroupFilter,
		activeActionEditorActionGroupPage:
			actionEditorPanelState.activeActionGroupPage,
		actionEditorPickerSearchQuery: actionEditorPanelState.pickerSearchQuery,
		actionEditorPickerCurrentItemId: actionEditorPanelState.pickerCurrentItemId,
		customActionGroupDraft: actionEditorPanelState.customActionGroupDraft,
	};
}
