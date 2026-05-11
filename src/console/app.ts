import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import {
	type AiCredentialStore,
	createMemoryAiCredentialStore,
} from "../ai/ai-credential-store";
import { createAiGatewayService } from "../ai/ai-gateway-service";
import {
	type AiTextStreamProviderId,
	listAiProviders,
} from "../ai/ai-provider-registry";
import {
	type AiSettingsSnapshot,
	type AiSettingsStore,
	createStorageAiSettingsStore,
} from "../ai/ai-settings-store";
import { createTauriAiTextStreamRunner } from "../ai/ai-tauri-text-chat-runner";
import { createDefaultPetAiPersona } from "../ai/pet-ai-persona";
import type { PetAppearanceConfig } from "../pet-appearance";
import {
	applySavedAppearanceSources,
	createSuiteScopedAppearanceSources,
} from "../state/pet-appearance-preferences";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import { createPetConsoleToastController } from "../pet-console-toast";
import { loadPetPreferences, PREFERENCES_KEY } from "../state/pet-preferences";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { renderConsoleMarkup } from "./app-rendering";
import { type PetConsoleSection, isPetConsoleSection } from "./panels";
import { createActionEditorOncePreviewLifecycleController } from "./action-editor";
import {
	createActionEditorGalleryCatalog,
	createDefaultActionEditorPanelState,
} from "./action-editor-panel";
import {
	type MountedConsoleSectionInteractions,
	mountActiveConsoleSectionInteractions,
} from "./app-section-interactions";
import { createPetTraitsDraftFromPersona } from "./persona";
import { syncConsoleMetrics as syncConsoleMetricsDisplay } from "./metrics";
import { mountConsoleNavigation } from "./navigation";
import { resolveConsolePreferencesStorage } from "./preferences-storage";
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

type PetConsoleAiConnectionTester = (
	input: AiSettingsSnapshot,
) => Promise<AiConnectionDiagnostic>;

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
	const aiSettingsStore =
		aiSettingsStoreOption ?? createStorageAiSettingsStore(preferencesStorage);
	const aiConnectionTester =
		aiConnectionTesterOption ??
		createAiGatewayService({
			env: {},
			credentialStore: aiCredentialStore,
			runTextStream: createTauriAiTextStreamRunner(),
		}).testConnection;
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
	let preferences = preferencesService.getSnapshot();
	let aiSettings = aiSettingsStore.getSnapshot();
	let aiSettingsFormDraft: AiSettingsSnapshot = { ...aiSettings };
	let aiConnectionDiagnostic: AiConnectionDiagnostic | null = null;
	let isTestingAiConnection = false;
	let appearanceConfig = applySavedAppearanceSources(
		appearance,
		createSuiteScopedAppearanceSources({
			appearanceSources: preferences.appearanceSources,
			suiteLibrary: preferences.suiteLibrary,
		}),
	);
	let activeSection: PetConsoleSection = isPetConsoleSection(initialSection)
		? initialSection
		: "overview";
	const actionEditorPanelState = createDefaultActionEditorPanelState();
	let openGalleryMenuId: string | null = null;
	let openSuiteMenuId: string | null = null;
	let pendingDeleteSuiteId: string | null = null;
	let traitsDraft = createPetTraitsDraftFromPersona(
		preferences.aiPersona ?? createDefaultPetAiPersona(),
	);
	let mountedSectionInteractions: MountedConsoleSectionInteractions = {
		galleryRootEventsController: null,
		suiteRootEventsController: null,
		actionEditorPanelRootEventsController: null,
		dividerPanelCleanup: null,
	};
	let isExportingSuitePackage = false;
	let isImportingSuitePackage = false;
	const actionEditorOncePreviewLifecycle =
		createActionEditorOncePreviewLifecycleController(root);
	let isApplyingLocalPreferenceWrite = false;

	function cleanupDividerPanel(): void {
		mountedSectionInteractions.dividerPanelCleanup?.();
		mountedSectionInteractions.dividerPanelCleanup = null;
	}

	function syncPreferencesSnapshot(nextPreferences: typeof preferences): void {
		preferences = nextPreferences;
		traitsDraft = createPetTraitsDraftFromPersona(
			preferences.aiPersona ?? createDefaultPetAiPersona(),
		);
		appearanceConfig = applySavedAppearanceSources(
			appearance,
			createSuiteScopedAppearanceSources({
				appearanceSources: preferences.appearanceSources,
				suiteLibrary: preferences.suiteLibrary,
			}),
		);
	}

	const unsubscribePreferences = preferencesService.subscribe(
		(nextPreferences) => {
			syncPreferencesSnapshot(nextPreferences);

			if (isApplyingLocalPreferenceWrite) {
				return;
			}

			syncMarkup();
		},
	);

	function applyLocalPreferenceUpdate(
		update: () => typeof preferences,
	): typeof preferences {
		isApplyingLocalPreferenceWrite = true;
		try {
			const nextPreferences = update();
			syncPreferencesSnapshot(nextPreferences);
			return nextPreferences;
		} finally {
			isApplyingLocalPreferenceWrite = false;
		}
	}

	function getAiModelOptions(
		providerId: AiTextStreamProviderId,
	): readonly string[] {
		return (
			listAiProviders().find((provider) => provider.id === providerId)
				?.recommendedModelIds ?? []
		);
	}

	function createGalleryCatalog(
		preferencesSnapshot: typeof preferences = preferences,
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
		syncConsoleMetricsDisplay({ root, preferences });
	}

	function syncMarkup(): void {
		mountedSectionInteractions.galleryRootEventsController?.abort();
		mountedSectionInteractions.suiteRootEventsController?.abort();
		mountedSectionInteractions.actionEditorPanelRootEventsController?.abort();
		cleanupDividerPanel();
		mountedSectionInteractions = {
			galleryRootEventsController: null,
			suiteRootEventsController: null,
			actionEditorPanelRootEventsController: null,
			dividerPanelCleanup: null,
		};
		actionEditorOncePreviewLifecycle.clear();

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
			aiSettings,
			aiSettingsFormDraft,
			aiModelOptions: getAiModelOptions(aiSettingsFormDraft.providerId),
			aiConfigurations: aiSettingsStore.getConfigurations(),
			activeConfigurationId: aiSettingsStore.getActiveConfigurationId(),
			aiCredentialStore,
			aiConnectionDiagnostic,
			isTestingAiConnection,
			bundledGalleryItems,
			activeSection,
			openGalleryMenuId,
			openSuiteMenuId,
			openActionGroupMenuId: actionEditorPanelState.openActionGroupMenuId,
			pendingDeleteSuiteId,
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
			getActiveSection: () => activeSection,
			setActiveSection: (nextSection) => {
				activeSection = nextSection;
			},
			setOpenGalleryMenuId: (menuId) => {
				openGalleryMenuId = menuId;
			},
			setOpenSuiteMenuId: (menuId) => {
				openSuiteMenuId = menuId;
			},
			setPendingDeleteSuiteId: (suiteId) => {
				pendingDeleteSuiteId = suiteId;
			},
			actionEditorPanelState,
			syncMarkup,
		});

		mountedSectionInteractions = mountActiveConsoleSectionInteractions({
			root,
			activeSection,
			appearance,
			appearanceConfig,
			bundledGalleryItems,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences: () => preferences,
			syncMarkup,
			syncConsoleMetrics,
			toastController,
			traitsDraft,
			setTraitsDraft: (nextTraitsDraft) => {
				traitsDraft = nextTraitsDraft;
			},
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester,
			aiSettingsFormDraft,
			isTestingAiConnection,
			setAiSettings: (nextAiSettings) => {
				aiSettings = nextAiSettings;
			},
			setAiSettingsFormDraft: (nextAiSettingsFormDraft) => {
				aiSettingsFormDraft = nextAiSettingsFormDraft;
			},
			setAiConnectionDiagnostic: (nextAiConnectionDiagnostic) => {
				aiConnectionDiagnostic = nextAiConnectionDiagnostic;
			},
			setIsTestingAiConnection: (nextIsTestingAiConnection) => {
				isTestingAiConnection = nextIsTestingAiConnection;
			},
			createGalleryCatalog,
			getOpenGalleryMenuId: () => openGalleryMenuId,
			setOpenGalleryMenuId: (menuId) => {
				openGalleryMenuId = menuId;
			},
			getOpenSuiteMenuId: () => openSuiteMenuId,
			setOpenSuiteMenuId: (menuId) => {
				openSuiteMenuId = menuId;
			},
			getPendingDeleteSuiteId: () => pendingDeleteSuiteId,
			setPendingDeleteSuiteId: (suiteId) => {
				pendingDeleteSuiteId = suiteId;
			},
			actionEditorPanelState,
			suitePackageExporter,
			suitePackageImporter,
			getIsImportingSuitePackage: () => isImportingSuitePackage,
			setIsImportingSuitePackage: (nextValue) => {
				isImportingSuitePackage = nextValue;
			},
			getIsExportingSuitePackage: () => isExportingSuitePackage,
			setIsExportingSuitePackage: (nextValue) => {
				isExportingSuitePackage = nextValue;
			},
			refreshPreferences: () => {
				const latestPreferences = loadPetPreferences(preferencesStorage, {
					installedAssetRegistry,
				});
				syncPreferencesSnapshot(latestPreferences);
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
		mountedSectionInteractions.galleryRootEventsController?.abort();
		mountedSectionInteractions.suiteRootEventsController?.abort();
		mountedSectionInteractions.actionEditorPanelRootEventsController?.abort();
		mountedSectionInteractions.suiteRootEventsController = null;
		mountedSectionInteractions.actionEditorPanelRootEventsController = null;
		cleanupDividerPanel();
		actionEditorOncePreviewLifecycle.clear();
		unsubscribePreferences();
		window.removeEventListener("storage", handleStorage);
		toastController.destroy();
	};
}
