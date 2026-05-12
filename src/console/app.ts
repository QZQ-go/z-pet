import {
	type AiCredentialStore,
	createMemoryAiCredentialStore,
} from "../ai/ai-credential-store";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import { createPetConsoleToastController } from "./pet-console-toast";
import { loadPetPreferences, PREFERENCES_KEY } from "../state/pet-preferences";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { renderConsoleMarkup } from "./app-rendering";
import { createConsoleAiSettingsState } from "./ai-settings-state";
import { createActionEditorOncePreviewLifecycleController } from "./action-editor";
import {
	createActionEditorGalleryCatalog,
	createDefaultActionEditorPanelState,
} from "./action-editor-panel";
import {
	cleanupMountedConsoleSectionInteractions,
	createEmptyMountedConsoleSectionInteractions,
	type MountedConsoleSectionInteractions,
	mountActiveConsoleSectionInteractions,
} from "./app-section-interactions";
import { syncConsoleMetrics as syncConsoleMetricsDisplay } from "./metrics";
import { mountConsoleNavigation } from "./navigation";
import { resolveConsolePreferencesStorage } from "./preferences-storage";
import { createConsolePreferencesState } from "./preferences-state";
import { createConsoleSurfaceState } from "./surface-state";
import {
	getConsoleAiModelOptions,
	resolveConsoleAiSettingsWiring,
	type PetConsoleAiConnectionTester,
} from "./ai-settings-wiring";
import {
	createDefaultSuitePackageExporter,
	createDefaultSuitePackageImporter,
	type PetSuitePackageExporter,
	type PetSuitePackageImporter,
} from "./suite-package-actions";

export { downloadSuitePackageArchive } from "./suite-package-actions";

interface MountPetConsoleAppOptions {
	appearance: PetAppearanceConfig;
	storage?: Storage;
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore?: AiCredentialStore;
	aiConnectionTester?: PetConsoleAiConnectionTester;
	bundledGalleryItems?: readonly BundledSystemGalleryItem[];
	suitePackageExporter?: PetSuitePackageExporter;
	suitePackageImporter?: PetSuitePackageImporter;
	installedAssetRegistry?: InstalledAssetRegistry;
}

export function mountPetConsoleApp(
	root: HTMLElement,
	{
		appearance,
		storage,
		aiSettingsStore: aiSettingsStoreOption,
		aiCredentialStore = createMemoryAiCredentialStore(),
		aiConnectionTester: aiConnectionTesterOption,
		bundledGalleryItems = [],
		suitePackageExporter = createDefaultSuitePackageExporter(),
		suitePackageImporter = createDefaultSuitePackageImporter(),
		installedAssetRegistry,
	}: MountPetConsoleAppOptions,
): () => void {
	const url = new URL(window.location.href);
	const preferencesStorage = resolveConsolePreferencesStorage(storage);
	const { aiSettingsStore, aiConnectionTester } =
		resolveConsoleAiSettingsWiring({
			preferencesStorage,
			aiSettingsStore: aiSettingsStoreOption,
			aiCredentialStore,
			aiConnectionTester: aiConnectionTesterOption,
		});
	const preferencesService = createPetPreferencesService({
		installedAssetRegistry,
		storage: preferencesStorage,
	});
	const consoleMarkupHost = document.createElement("div");
	const consoleToastHost = document.createElement("div");
	consoleMarkupHost.dataset.consoleMarkupHost = "true";
	consoleToastHost.dataset.consoleToastHost = "true";
	root.replaceChildren(consoleMarkupHost, consoleToastHost);
	const toastController = createPetConsoleToastController(consoleToastHost);
	const initialSection = url.searchParams.get("section") ?? undefined;
	const preferencesState = createConsolePreferencesState({
		appearance,
		preferences: preferencesService.getSnapshot(),
	});
	const aiSettingsState = createConsoleAiSettingsState(
		aiSettingsStore.getSnapshot(),
	);
	const surfaceState = createConsoleSurfaceState({ initialSection });
	const actionEditorPanelState = createDefaultActionEditorPanelState();
	let mountedSectionInteractions: MountedConsoleSectionInteractions =
		createEmptyMountedConsoleSectionInteractions();
	const actionEditorOncePreviewLifecycle =
		createActionEditorOncePreviewLifecycleController(root);

	const unsubscribePreferences = preferencesService.subscribe(
		(nextPreferences) => {
			preferencesState.syncSnapshot(nextPreferences);

			if (preferencesState.isApplyingLocalPreferenceWrite()) {
				return;
			}

			syncMarkup();
		},
	);

	function createGalleryCatalog(
		preferencesSnapshot = preferencesState.getPreferences(),
	): {
		systemItems: ReturnType<typeof createActionEditorGalleryCatalog>["systemItems"];
		galleryItems: ReturnType<typeof createActionEditorGalleryCatalog>["galleryItems"];
		allItems: ReturnType<typeof createActionEditorGalleryCatalog>["allItems"];
	} {
		return createActionEditorGalleryCatalog({
			appearance,
			bundledGalleryItems,
			preferencesSnapshot,
		});
	}

	function syncConsoleMetrics(): void {
		syncConsoleMetricsDisplay({
			root,
			preferences: preferencesState.getPreferences(),
		});
	}

	function syncMarkup(): void {
		cleanupMountedConsoleSectionInteractions(mountedSectionInteractions);
		actionEditorOncePreviewLifecycle.clear();
		const preferences = preferencesState.getPreferences();
		const appearanceConfig = preferencesState.getAppearanceConfig();
		const traitsDraft = preferencesState.getTraitsDraft();
		const aiState = aiSettingsState.getSnapshot();
		const surfaceSnapshot = surfaceState.getSnapshot();

		consoleMarkupHost.innerHTML = renderConsoleMarkup({
			petScale: preferences.petScale,
			idleRestDelayMs: preferences.restConfig.idleRestDelayMs,
			restDurationMs: preferences.restConfig.restDurationMs,
			dividerPercent: preferences.dividerPercent,
			appearance: appearanceConfig,
			appearanceSources: preferences.appearanceSources,
			gallerySystemItemNames: preferences.gallerySystemItemNames,
			suiteLibrary: preferences.suiteLibrary,
			actionEditorActionGroupSettings:
				preferences.actionEditorActionGroupSettings,
			actionGroups: preferences.actionGroups,
			createdActionGroups: preferences.createdActionGroups,
			removedActionEditorActionGroupIds:
				preferences.removedActionEditorActionGroupIds ?? [],
			traitsDraft,
			aiSettings: aiState.aiSettings,
			aiSettingsFormDraft: aiState.aiSettingsFormDraft,
			aiModelOptions: getConsoleAiModelOptions(
				aiState.aiSettingsFormDraft.providerId,
			),
			aiConfigurations: aiSettingsStore.getConfigurations(),
			activeConfigurationId: aiSettingsStore.getActiveConfigurationId(),
			aiCredentialStore,
			aiConnectionDiagnostic: aiState.aiConnectionDiagnostic,
			isTestingAiConnection: aiState.isTestingAiConnection,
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
		});
		actionEditorOncePreviewLifecycle.arm();

		mountConsoleNavigation({
			root,
			getActiveSection: () => surfaceState.getSnapshot().activeSection,
			setActiveSection: surfaceState.setActiveSection,
			setOpenGalleryMenuId: surfaceState.setOpenGalleryMenuId,
			setOpenSuiteMenuId: surfaceState.setOpenSuiteMenuId,
			setPendingDeleteSuiteId: surfaceState.setPendingDeleteSuiteId,
			actionEditorPanelState,
			syncMarkup,
		});

		mountedSectionInteractions = mountActiveConsoleSectionInteractions({
			root,
			activeSection: surfaceSnapshot.activeSection,
			appearance,
			appearanceConfig,
			bundledGalleryItems,
			preferencesService,
			applyLocalPreferenceUpdate: preferencesState.applyLocalPreferenceUpdate,
			getPreferences: () => preferencesState.getPreferences(),
			syncMarkup,
			syncConsoleMetrics,
			toastController,
			traitsDraft,
			setTraitsDraft: (nextTraitsDraft) => {
				preferencesState.setTraitsDraft(nextTraitsDraft);
			},
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester,
			aiSettingsFormDraft: aiState.aiSettingsFormDraft,
			isTestingAiConnection: aiState.isTestingAiConnection,
			setAiSettings: aiSettingsState.setAiSettings,
			setAiSettingsFormDraft: aiSettingsState.setAiSettingsFormDraft,
			setAiConnectionDiagnostic: aiSettingsState.setAiConnectionDiagnostic,
			setIsTestingAiConnection: aiSettingsState.setIsTestingAiConnection,
			createGalleryCatalog,
			getOpenGalleryMenuId: () =>
				surfaceState.getSnapshot().openGalleryMenuId,
			setOpenGalleryMenuId: surfaceState.setOpenGalleryMenuId,
			getOpenSuiteMenuId: () => surfaceState.getSnapshot().openSuiteMenuId,
			setOpenSuiteMenuId: surfaceState.setOpenSuiteMenuId,
			getPendingDeleteSuiteId: () =>
				surfaceState.getSnapshot().pendingDeleteSuiteId,
			setPendingDeleteSuiteId: surfaceState.setPendingDeleteSuiteId,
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
				});
				preferencesState.syncSnapshot(latestPreferences);
				return latestPreferences;
			},
			actionEditorOncePreviewLifecycle,
			preferencesStorage,
		});
	}

	syncMarkup();

	const handleStorage = (event: StorageEvent): void => {
		if (event.key && event.key !== PREFERENCES_KEY) {
			return;
		}

		preferencesService.reloadFromStorage();
	};

	window.addEventListener("storage", handleStorage);

	return () => {
		cleanupMountedConsoleSectionInteractions(mountedSectionInteractions);
		actionEditorOncePreviewLifecycle.clear();
		unsubscribePreferences();
		window.removeEventListener("storage", handleStorage);
		toastController.destroy();
	};
}
