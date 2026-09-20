import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import { loadPetPreferences } from "../state/pet-preferences";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import type { ActionEditorOncePreviewLifecycleController } from "./action-editor";
import {
	createActionEditorGalleryCatalog,
	type ActionEditorPanelState,
} from "./action-editor-panel";
import type { ConsoleAiSettingsStateController } from "./ai-settings-state";
import type {
	PetConsoleAiConnectionTester,
	PetConsoleAiModelDiscoverer,
} from "./ai-settings-wiring";
import type { MountActiveConsoleSectionInteractionsOptions } from "./app-section-interactions";
import type { PetConsoleToastController } from "./pet-console-toast";
import type { ConsolePreferencesStateController } from "./preferences-state";
import type { ConsoleSurfaceStateController } from "./surface-state";
import type {
	PetSuitePackageExporter,
	PetSuitePackageImporter,
} from "./suite-package-actions";

export interface CreateConsoleSectionInteractionMountOptionsOptions {
	root: HTMLElement;
	appearance: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetRegistry?: InstalledAssetRegistry;
	preferencesService: PetPreferencesService;
	preferencesStorage: Pick<Storage, "getItem" | "setItem">;
	preferencesState: ConsolePreferencesStateController;
	aiSettingsStore: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	aiConnectionTester: PetConsoleAiConnectionTester;
	aiModelDiscoverer: PetConsoleAiModelDiscoverer;
	aiSettingsState: ConsoleAiSettingsStateController;
	surfaceState: ConsoleSurfaceStateController;
	actionEditorPanelState: ActionEditorPanelState;
	suitePackageExporter: PetSuitePackageExporter;
	suitePackageImporter: PetSuitePackageImporter;
	syncMarkup: () => void;
	actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
	toastController: PetConsoleToastController;
}

export function createConsoleSectionInteractionMountOptions({
	root,
	appearance,
	bundledGalleryItems,
	installedAssetRegistry,
	preferencesService,
	preferencesStorage,
	preferencesState,
	aiSettingsStore,
	aiCredentialStore,
	aiConnectionTester,
	aiModelDiscoverer,
	aiSettingsState,
	surfaceState,
	actionEditorPanelState,
	suitePackageExporter,
	suitePackageImporter,
	syncMarkup,
	actionEditorOncePreviewLifecycle,
	toastController,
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
		preferencesService,
		applyLocalPreferenceUpdate: preferencesState.applyLocalPreferenceUpdate,
		getPreferences: () => preferencesState.getPreferences(),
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
		aiSettingsFormDraft: aiState.aiSettingsFormDraft,
		aiSettingsFormStage: aiState.aiSettingsFormStage,
		aiSettingsPage: aiState.aiSettingsPage,
		openAiConfigurationMenuId: aiState.openAiConfigurationMenuId,
		aiConfigurationOverviewId: aiState.aiConfigurationOverviewId,
		aiModelDiscoveryResult: aiState.aiModelDiscoveryResult,
		isTestingAiConnection: aiState.isTestingAiConnection,
		isDiscoveringAiModels: aiState.isDiscoveringAiModels,
		setAiSettings: aiSettingsState.setAiSettings,
		setAiSettingsFormDraft: aiSettingsState.setAiSettingsFormDraft,
		setAiSettingsFormMode: aiSettingsState.setAiSettingsFormMode,
		setAiSettingsFormStage: aiSettingsState.setAiSettingsFormStage,
		setAiSettingsPage: aiSettingsState.setAiSettingsPage,
		setOpenAiConfigurationMenuId: aiSettingsState.setOpenAiConfigurationMenuId,
		setAiConfigurationOverviewId: aiSettingsState.setAiConfigurationOverviewId,
		setAiSettingsFormHasDraftApiKey: aiSettingsState.setAiSettingsFormHasDraftApiKey,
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
		getGalleryUsageFilter: () =>
			surfaceState.getSnapshot().galleryUsageFilter,
		setGalleryUsageFilter: surfaceState.setGalleryUsageFilter,
		getGalleryPage: () => surfaceState.getSnapshot().galleryPage,
		setGalleryPage: surfaceState.setGalleryPage,
		getOpenSuiteMenuId: () => surfaceState.getSnapshot().openSuiteMenuId,
		setOpenSuiteMenuId: surfaceState.setOpenSuiteMenuId,
		getPendingDeleteSuiteId: () =>
			surfaceState.getSnapshot().pendingDeleteSuiteId,
		setPendingDeleteSuiteId: surfaceState.setPendingDeleteSuiteId,
		setActiveSection: surfaceState.setActiveSection,
		getRecentlyImportedSuiteId: () =>
			surfaceState.getSnapshot().recentlyImportedSuiteId,
		setRecentlyImportedSuiteId: surfaceState.setRecentlyImportedSuiteId,
		actionEditorPanelState,
		suitePackageExporter,
		suitePackageImporter,
		getIsImportingSuitePackage: () =>
			surfaceState.getSnapshot().isImportingSuitePackage,
		setIsImportingSuitePackage: surfaceState.setIsImportingSuitePackage,
		getIsExportingSuitePackage: () =>
			surfaceState.getSnapshot().isExportingSuitePackage,
		setIsExportingSuitePackage: surfaceState.setIsExportingSuitePackage,
		refreshPreferences: () => {
			const latestPreferences = loadPetPreferences(preferencesStorage, {
				installedAssetRegistry,
				onDiagnostic: (event) => {
					recordRendererDiagnostic({
						surface: "console",
						category: event.category,
						severity: "warn",
						message: event.message,
						error: event.reason,
						payload: event.payload,
					});
				},
			});
			preferencesState.syncSnapshot(latestPreferences);
			return latestPreferences;
		},
		actionEditorOncePreviewLifecycle,
		preferencesStorage,
	};
}
