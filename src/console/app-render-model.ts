import { getConsoleGalleryPreferences } from "./preferences-projection";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { desktopPetSettings } from "../state/pet-interaction-settings";
import { resolvePetTouchBouncePreferences } from "../state/pet-touch-bounce-preferences";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import { inspectAiModelPoolReadiness } from "../ai/ai-chat-readiness";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { ActionEditorPanelState } from "./action-editor-panel";
import type { ConsoleAiSettingsStateController } from "./ai-settings-state";
import { getConsoleAiModelOptions } from "./ai-settings-wiring";
import type { RenderConsoleMarkupOptions } from "./app-rendering";
import type { ConsolePreferencesStateController } from "./preferences-state";
import type { ConsoleSurfaceStateController } from "./surface-state";
import type { ConsoleSpaceManagementController } from "./space-management";
import type { AppUpdateService } from "../update/app-update-service";
import { normalizeAiModelOverviewFilters } from "./ai-settings-model-overview";

/**
 * degraded 占位：AI 持久化不可用时 render 模型仍需要满足类型，
 * 但该分支只渲染失败表面，不会消费任何凭据状态。
 */
function createNoopAiCredentialStore(): AiCredentialStore {
	return {
		getCredential: () => undefined,
		setCredential: () => undefined,
		deleteCredential: () => undefined,
		getCredentialStatus: () => ({ status: "missing" }),
		getSnapshot: () => ({}),
	};
}

export interface CreateConsoleRenderModelOptions {
	preferencesState: ConsolePreferencesStateController;
	aiSettingsState: ConsoleAiSettingsStateController;
	surfaceState: ConsoleSurfaceStateController;
	spaceManagementState: ConsoleSpaceManagementController;
	spaceManagementAvailable: boolean;
	actionEditorPanelState: ActionEditorPanelState;
	/** AI 持久化 ready 时必有；degraded 时缺省并传 aiPersistenceFailureReason。 */
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore?: AiCredentialStore;
	aiPersistenceFailureReason?: string;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetStoreIndex: InstalledAssetStoreIndex;
	installedAssetRegistry?: InstalledAssetRegistry;
	appUpdateService?: AppUpdateService;
}

export function createConsoleRenderModel({
	preferencesState,
	aiSettingsState,
	surfaceState,
	spaceManagementState,
	spaceManagementAvailable,
	actionEditorPanelState,
	aiSettingsStore,
	aiCredentialStore,
	aiPersistenceFailureReason,
	bundledGalleryItems,
	installedAssetStoreIndex,
	installedAssetRegistry,
	appUpdateService,
}: CreateConsoleRenderModelOptions): RenderConsoleMarkupOptions {
	const preferences = preferencesState.getPreferences();
	const aiState = aiSettingsState.getSnapshot();
	const aiConfigurations = aiSettingsStore?.getConfigurations() ?? [];
	const modelPoolOrder = aiSettingsStore?.getModelPoolOrder() ?? [];
	const poolDefault = inspectAiModelPoolReadiness(aiSettingsStore, (configuration) => {
		const credential = aiCredentialStore?.getCredentialStatus(configuration.credentialRef, configuration.providerId);
		return credential?.status === "configured" ? "available" : "missing";
	});
	const defaultModel = poolDefault.readiness.status === "ready" ? poolDefault.configuration : undefined;
	const filters = normalizeAiModelOverviewFilters(aiConfigurations, {
		query: aiState.aiModelSearchQuery, service: aiState.aiModelServiceFilter,
		configurationId: aiState.aiModelConfigurationFilter,
	});
	aiSettingsState.setAiModelServiceFilter(filters.service);
	aiSettingsState.setAiModelConfigurationFilter(filters.configurationId);
	const activeSuite = preferences.suiteLibrary.suites.find(
		(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
	) ?? preferences.suiteLibrary.suites[0];
	if (activeSuite) {
		surfaceState.reconcileGallerySelection(
			activeSuite.id,
			activeSuite.galleryItems.map((item) => item.id),
		);
	}
	const surfaceSnapshot = surfaceState.getSnapshot();

	return {
		dividerPercent: preferences.dividerPercent,
		touchBounce: resolvePetTouchBouncePreferences(preferences),
		performancePowerMode: preferences.performancePowerMode,
		themePreference: preferences.themePreference,
		replyBubbleDurationSeconds: preferences.replyBubbleDurationSeconds,
		freeActivityIntervalSeconds: preferences.freeActivityIntervalSeconds,
		interactionSettings: desktopPetSettings(preferences),
		globalShortcuts: preferences.globalShortcuts,
		appearance: preferencesState.getAppearanceConfig(),
		appearanceSources: preferences.appearanceSources,
		gallerySystemItemNames: getConsoleGalleryPreferences(preferences).gallerySystemItemNames,
		suiteLibrary: preferences.suiteLibrary,
		suiteRecoverySlots: preferences.suiteRecoverySlots,
		suiteRecoveryCorruptSuiteIds: preferences.suiteRecoveryCorruptSuiteIds,
		builtinIdleMotionOverride: preferences.builtinIdleMotionOverride,
		installedAssetStoreIndex,
		installedAssetRegistry,
		actionEditorActionGroupSettings:
			preferences.actionEditorActionGroupSettings,
		actionGroups: preferences.actionGroups,
		actionTemplates: preferences.actionTemplates,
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
		aiModelSearchQuery: filters.query,
		aiModelServiceFilter: filters.service,
		aiModelConfigurationFilter: filters.configurationId,
		aiSettingsEditingModelId: aiState.aiSettingsEditingModelId,
		pendingAiModelTest: aiState.pendingAiModelTest,
		aiFirstRunSetupView: aiState.aiFirstRunSetupView,
		pendingDeleteAiConfigurationId: aiState.pendingDeleteAiConfigurationId,
		aiSettingsEditingConfigurationId: aiState.aiSettingsEditingConfigurationId,
		aiSettingsFormHasDraftApiKey: aiState.aiSettingsFormHasDraftApiKey,
		aiSettingsFormEditingApiAddress: aiState.aiSettingsFormEditingApiAddress,
		aiModelOptions: getConsoleAiModelOptions(
			aiState.aiSettingsFormDraft.providerId,
			aiState.aiSettingsFormDraft.apiFormat,
			aiState.aiSettingsFormDraft.servicePresetId,
		),
		aiConfigurations,
		modelPoolOrder,
		defaultModel: defaultModel ? { configurationId: defaultModel.id, modelId: defaultModel.modelId } : null,
		titleTaskModel: aiSettingsStore?.getTitleTaskModel() ?? null,
		imageUnderstandingModel: aiSettingsStore?.getImageUnderstandingModel() ?? null,
		aiCredentialStore: aiCredentialStore ?? createNoopAiCredentialStore(),
		aiPersistenceFailureReason,
		aiConnectionDiagnostic: aiState.aiConnectionDiagnostic,
		aiModelDiscoveryResult: aiState.aiModelDiscoveryResult,
		appUpdateSnapshot: appUpdateService?.getSnapshot(),
		isTestingAiConnection: aiState.isTestingAiConnection,
		isDiscoveringAiModels: aiState.isDiscoveringAiModels,
		bundledGalleryItems,
		activeSection: surfaceSnapshot.activeSection,
		openGalleryMenuId: surfaceSnapshot.openGalleryMenuId,
		galleryMediaFilter: surfaceSnapshot.galleryMediaFilter,
		gallerySourceFilter: surfaceSnapshot.gallerySourceFilter,
		gallerySearchQuery: surfaceSnapshot.gallerySearchQuery,
		galleryUsageFilter: surfaceSnapshot.galleryUsageFilter,
		galleryPage: surfaceSnapshot.galleryPage,
		gallerySelectionMode: surfaceSnapshot.gallerySelectionMode,
		gallerySelectionSuiteId: surfaceSnapshot.gallerySelectionSuiteId,
		gallerySelectedItemIds: surfaceSnapshot.gallerySelectedItemIds,
		pendingGalleryDeleteRequest: surfaceSnapshot.pendingGalleryDeleteRequest,
		isDeletingGalleryItems: surfaceSnapshot.isDeletingGalleryItems,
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
		actionTemplateState: actionEditorPanelState.actionTemplateState,
		pendingDeleteSuiteId: surfaceSnapshot.pendingDeleteSuiteId,
		spaceManagement: spaceManagementState.getSnapshot(),
		spaceManagementAvailable,
		pendingDeleteSpaceProbe: surfaceSnapshot.pendingDeleteSpaceProbe,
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
