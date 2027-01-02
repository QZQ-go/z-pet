import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import type { PetDiscovery } from "./pet-discovery";
import type { CompanionMemoryClient } from "../assistant/companion-memory";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { ActionEditorOncePreviewLifecycleController } from "./action-editor";
import {
	createActionEditorGalleryCatalog,
	type ActionEditorPanelState,
} from "./action-editor-panel";
import type { ConsoleAiSettingsStateController } from "./ai-settings-state";
import type { AiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import type {
	PetConsoleAiConnectionTester,
	PetConsoleAiModelDiscoverer,
} from "./ai-settings-wiring";
import type { AiModelCatalogRunner } from "../ai/ai-tauri-model-catalog-runner";
import type { MountActiveConsoleSectionInteractionsOptions } from "./app-section-interactions";
import type { PetConsoleToastController } from "./pet-console-toast";
import type { AssistantSpaceAdminClient } from "../assistant/assistant-space-client";
import type { PetSkillRegistryClient } from "../skills/pet-skill-registry-client";
import type { ConsolePreferencesStateController } from "./preferences-state";
import type { ConsoleSurfaceStateController } from "./surface-state";
import { resolvePlatformOs } from "../pet-app/runtime-environment";
import { createPetPerformanceProfile } from "../runtime/pet-performance-profile";
import type {
	PetSuitePackageExporter,
	PetSuitePackageImporter,
} from "./suite-package-actions";

export interface CreateConsoleSectionInteractionMountOptionsOptions {
	root: HTMLElement;
	appearance: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetRegistry?: InstalledAssetRegistry;
	installedAssetStoreIndex?: InstalledAssetStoreIndex;
	appDataAssetStoreDriver?: AppDataAssetStoreDriver | null;
	memoryClient?: CompanionMemoryClient | null;
	preferencesService: PetPreferencesOperations;
	preferencesRepositoryService: PetPreferencesRepositoryService;
	preferencesStorage: Pick<Storage, "getItem" | "setItem">;
	preferencesState: ConsolePreferencesStateController;
	/** AI 持久化 ready 时必有；degraded 时缺省并传 aiPersistenceFailure。 */
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore?: AiCredentialStore;
	aiConnectionTester?: PetConsoleAiConnectionTester;
	aiModelDiscoverer?: PetConsoleAiModelDiscoverer;
	aiModelCatalogLoader?: AiModelCatalogRunner;
	/** degraded（timeout / load-failed）时提供，AI 分支挂只读失败表面与重试。 */
	aiPersistenceFailure?: {
		reason: string;
		retry: () => void;
	};
	aiSettingsState: ConsoleAiSettingsStateController;
	aiFirstRunSetupRecordStore?: AiFirstRunSetupRecordStore;
	surfaceState: ConsoleSurfaceStateController;
	actionEditorPanelState: ActionEditorPanelState;
	petDiscovery: PetDiscovery;
	suitePackageExporter: PetSuitePackageExporter;
	suitePackageImporter: PetSuitePackageImporter;
	syncMarkup: () => void;
	actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
	toastController: PetConsoleToastController;
	spaceAdminClient?: AssistantSpaceAdminClient;
	skillRegistryClient?: PetSkillRegistryClient | null;
	refreshSpaceManagement?: () => void;
}

export function createConsoleSectionInteractionMountOptions({
	root,
	appearance,
	bundledGalleryItems,
	installedAssetRegistry,
	installedAssetStoreIndex,
	appDataAssetStoreDriver,
	memoryClient,
	preferencesService,
	preferencesRepositoryService,
	preferencesStorage,
	preferencesState,
	aiSettingsStore,
	aiCredentialStore,
	aiConnectionTester,
	aiModelDiscoverer,
	aiModelCatalogLoader,
	aiPersistenceFailure,
	aiSettingsState,
	aiFirstRunSetupRecordStore,
	surfaceState,
	actionEditorPanelState,
	petDiscovery,
	suitePackageExporter,
	suitePackageImporter,
	syncMarkup,
	actionEditorOncePreviewLifecycle,
	toastController,
	spaceAdminClient,
	skillRegistryClient,
	refreshSpaceManagement,
}: CreateConsoleSectionInteractionMountOptionsOptions): MountActiveConsoleSectionInteractionsOptions {
	const aiState = aiSettingsState.getSnapshot();
	const surfaceSnapshot = surfaceState.getSnapshot();

	return {
		root,
		activeSection: surfaceSnapshot.activeSection,
		appearance,
		appearanceConfig: preferencesState.getAppearanceConfig(),
		bundledGalleryItems,
		installedAssetRegistry,
		installedAssetStoreIndex,
		appDataAssetStoreDriver,
		memoryClient,
		preferencesService,
		preferencesRepositoryService,
		applyLocalPreferenceUpdate: preferencesState.applyLocalPreferenceUpdate,
		duringLocalPreferenceWrite: preferencesState.duringLocalPreferenceWrite,
		getPreferences: () => preferencesState.getPreferences(),
		getPerformanceProfile: () => createPetPerformanceProfile(resolvePlatformOs(), {
			powerMode: preferencesState.getPreferences().performancePowerMode,
		}),
		syncMarkup,
		toastController,
		traitsDraft: preferencesState.getTraitsDraft(),
		setTraitsDraft: (nextTraitsDraft) => {
			preferencesState.setTraitsDraft(nextTraitsDraft);
		},
		aiSettingsStore,
		aiCredentialStore,
		aiConnectionTester,
		aiModelDiscoverer,
		aiModelCatalogLoader,
		aiPersistenceFailure,
		aiSettingsFormDraft: aiState.aiSettingsFormDraft,
		aiFirstRunSetupView: aiState.aiFirstRunSetupView,
		setAiFirstRunSetupView: aiSettingsState.setAiFirstRunSetupView,
		aiFirstRunSetupRecordStore,
		aiSettingsFormStage: aiState.aiSettingsFormStage,
		aiSettingsEditingModelId: aiState.aiSettingsEditingModelId,
		pendingAiModelTest: aiState.pendingAiModelTest,
		pendingDeleteAiConfigurationId: aiState.pendingDeleteAiConfigurationId,
		aiModelDiscoveryResult: aiState.aiModelDiscoveryResult,
		isTestingAiConnection: aiState.isTestingAiConnection,
		isDiscoveringAiModels: aiState.isDiscoveringAiModels,
		initialAiSettingsFormEditingApiAddress: aiState.aiSettingsFormEditingApiAddress,
		setAiSettings: aiSettingsState.setAiSettings,
		setAiSettingsFormDraft: aiSettingsState.setAiSettingsFormDraft,
		setAiSettingsFormMode: aiSettingsState.setAiSettingsFormMode,
		setAiSettingsFormStage: aiSettingsState.setAiSettingsFormStage,
		setAiSettingsPage: aiSettingsState.setAiSettingsPage,
		setAiModelSearchQuery: aiSettingsState.setAiModelSearchQuery,
		setAiModelServiceFilter: aiSettingsState.setAiModelServiceFilter,
		setAiModelConfigurationFilter: aiSettingsState.setAiModelConfigurationFilter,
		setAiSettingsEditingModelId: aiSettingsState.setAiSettingsEditingModelId,
		setPendingAiModelTest: aiSettingsState.setPendingAiModelTest,
		setPendingDeleteAiConfigurationId: aiSettingsState.setPendingDeleteAiConfigurationId,
		setAiSettingsFormHasDraftApiKey: aiSettingsState.setAiSettingsFormHasDraftApiKey,
		setAiSettingsFormEditingApiAddress: aiSettingsState.setAiSettingsFormEditingApiAddress,
		setAiConnectionDiagnostic: aiSettingsState.setAiConnectionDiagnostic,
		setAiModelDiscoveryResult: aiSettingsState.setAiModelDiscoveryResult,
		setIsTestingAiConnection: aiSettingsState.setIsTestingAiConnection,
		setIsDiscoveringAiModels: aiSettingsState.setIsDiscoveringAiModels,
		createGalleryCatalog(preferencesSnapshot = preferencesState.getPreferences()) {
			return createActionEditorGalleryCatalog({
				appearance,
				bundledGalleryItems,
				preferencesSnapshot,
			});
		},
		getOpenGalleryMenuId: () =>
			surfaceState.getSnapshot().openGalleryMenuId,
		setOpenGalleryMenuId: surfaceState.setOpenGalleryMenuId,
		setGalleryMediaFilter: surfaceState.setGalleryMediaFilter,
		getGallerySourceFilter: () =>
			surfaceState.getSnapshot().gallerySourceFilter,
		setGallerySourceFilter: surfaceState.setGallerySourceFilter,
		getGallerySearchQuery: () =>
			surfaceState.getSnapshot().gallerySearchQuery,
		setGallerySearchQuery: surfaceState.setGallerySearchQuery,
		getGalleryUsageFilter: () =>
			surfaceState.getSnapshot().galleryUsageFilter,
		setGalleryUsageFilter: surfaceState.setGalleryUsageFilter,
		getGalleryPage: () => surfaceState.getSnapshot().galleryPage,
		setGalleryPage: surfaceState.setGalleryPage,
		getGallerySelectionMode: () => surfaceState.getSnapshot().gallerySelectionMode,
		setGallerySelectionMode: surfaceState.setGallerySelectionMode,
		getGallerySelectedItemIds: () => surfaceState.getSnapshot().gallerySelectedItemIds,
		setGallerySelectedItemIds: surfaceState.setGallerySelectedItemIds,
		toggleGallerySelectedItemId: surfaceState.toggleGallerySelectedItemId,
		clearGallerySelection: surfaceState.clearGallerySelection,
		getPendingGalleryDeleteRequest: () => surfaceState.getSnapshot().pendingGalleryDeleteRequest,
		setPendingGalleryDeleteRequest: surfaceState.setPendingGalleryDeleteRequest,
		getIsDeletingGalleryItems: () => surfaceState.getSnapshot().isDeletingGalleryItems,
		setIsDeletingGalleryItems: surfaceState.setIsDeletingGalleryItems,
		getOpenSuiteMenuId: () => surfaceState.getSnapshot().openSuiteMenuId,
		setOpenSuiteMenuId: surfaceState.setOpenSuiteMenuId,
		getPendingDeleteSuiteId: () =>
			surfaceState.getSnapshot().pendingDeleteSuiteId,
		setPendingDeleteSuiteId: surfaceState.setPendingDeleteSuiteId,
		getPendingDeleteSpaceProbe: () =>
			surfaceState.getSnapshot().pendingDeleteSpaceProbe,
		setPendingDeleteSpaceProbe: surfaceState.setPendingDeleteSpaceProbe,
		spaceAdminClient,
		skillRegistryClient,
		refreshSpaceManagement,
		setActiveSection: surfaceState.setActiveSection,
		getRecentlyImportedSuiteId: () =>
			surfaceState.getSnapshot().recentlyImportedSuiteId,
		setRecentlyImportedSuiteId: surfaceState.setRecentlyImportedSuiteId,
		actionEditorPanelState,
		petDiscovery,
		suitePackageExporter,
		suitePackageImporter,
		getIsImportingSuitePackage: () =>
			surfaceState.getSnapshot().isImportingSuitePackage,
		setIsImportingSuitePackage: surfaceState.setIsImportingSuitePackage,
		getIsExportingSuitePackage: () =>
			surfaceState.getSnapshot().isExportingSuitePackage,
		setIsExportingSuitePackage: surfaceState.setIsExportingSuitePackage,
		refreshPreferences: async () => {
			try {
				await preferencesRepositoryService.reload();
			} catch {
				// The repository reports the failure and keeps its last-good snapshot.
				// Console consumers continue from that snapshot until a later refresh.
			}
			return preferencesState.getPreferences();
		},
		actionEditorOncePreviewLifecycle,
		preferencesStorage,
	};
}
