import {
	type AiCredentialStore,
	createMemoryAiCredentialStore,
} from "../ai/ai-credential-store";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import { createPetConsoleToastController } from "./pet-console-toast";
import { PREFERENCES_KEY } from "../state/pet-preferences";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { renderConsoleMarkup } from "./app-rendering";
import { createConsoleRenderModel } from "./app-render-model";
import { createConsoleSectionInteractionMountOptions } from "./app-section-interaction-context";
import { createConsoleAiSettingsState } from "./ai-settings-state";
import { createActionEditorOncePreviewLifecycleController } from "./action-editor";
import {
	createDefaultActionEditorPanelState,
} from "./action-editor-panel";
import {
	cleanupMountedConsoleSectionInteractions,
	createEmptyMountedConsoleSectionInteractions,
	type MountedConsoleSectionInteractions,
	mountActiveConsoleSectionInteractions,
} from "./app-section-interactions";
import { mountConsoleNavigation } from "./navigation";
import { resolveConsolePreferencesStorage } from "./preferences-storage";
import { createConsolePreferencesState } from "./preferences-state";
import { createConsoleSurfaceState } from "./surface-state";
import {
	resolveConsoleAiSettingsWiring,
	type PetConsoleAiConnectionTester,
	type PetConsoleAiModelDiscoverer,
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
	aiModelDiscoverer?: PetConsoleAiModelDiscoverer;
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
		aiModelDiscoverer: aiModelDiscovererOption,
		bundledGalleryItems = [],
		suitePackageExporter = createDefaultSuitePackageExporter(),
		suitePackageImporter = createDefaultSuitePackageImporter(),
		installedAssetRegistry,
	}: MountPetConsoleAppOptions,
): () => void {
	const url = new URL(window.location.href);
	const preferencesStorage = resolveConsolePreferencesStorage(storage);
	const { aiSettingsStore, aiConnectionTester, aiModelDiscoverer } =
		resolveConsoleAiSettingsWiring({
			preferencesStorage,
			aiSettingsStore: aiSettingsStoreOption,
			aiCredentialStore,
			aiConnectionTester: aiConnectionTesterOption,
			aiModelDiscoverer: aiModelDiscovererOption,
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

	function syncMarkup(): void {
		cleanupMountedConsoleSectionInteractions(mountedSectionInteractions);
		actionEditorOncePreviewLifecycle.clear();

		consoleMarkupHost.innerHTML = renderConsoleMarkup(
			createConsoleRenderModel({
				preferencesState,
				aiSettingsState,
				surfaceState,
				actionEditorPanelState,
				aiSettingsStore,
				aiCredentialStore,
				bundledGalleryItems,
			}),
		);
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

		mountedSectionInteractions = mountActiveConsoleSectionInteractions(
			createConsoleSectionInteractionMountOptions({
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
			}),
		);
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
