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
import { isPetConsoleSection, type PetConsoleSection } from "./panels";
import { createActionEditorOncePreviewLifecycleController } from "./action-editor";
import {
	createActionEditorGalleryCatalog,
	createDefaultActionEditorPanelState,
	mountActionEditorPanelInteractions,
	resetActionEditorPickerState,
} from "./action-editor-panel";
import { mountAiSettingsPanelInteractions } from "./ai-settings-panel";
import {
	mountDividerPanelInteractions,
	syncDividerPanel as syncConsoleDividerPanel,
} from "./divider-panel";
import { mountGalleryPanelInteractions } from "./gallery-panel";
import { mountParametersPanelInteractions } from "./parameters-panel";
import { mountTraitsPanelInteractions } from "./traits-panel";
import { mountSuitePanelInteractions } from "./suite-panel";
import { createPetTraitsDraftFromPersona } from "./persona";
import { syncConsoleMetrics as syncConsoleMetricsDisplay } from "./metrics";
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
	let galleryRootEventsController: AbortController | null = null;
	let suiteRootEventsController: AbortController | null = null;
	let actionEditorPanelRootEventsController: AbortController | null = null;
	let isExportingSuitePackage = false;
	let isImportingSuitePackage = false;
	const actionEditorOncePreviewLifecycle =
		createActionEditorOncePreviewLifecycleController(root);
	let isApplyingLocalPreferenceWrite = false;
	let dividerPanelCleanup: (() => void) | null = null;

	function cleanupDividerPanel(): void {
		dividerPanelCleanup?.();
		dividerPanelCleanup = null;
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
		galleryRootEventsController?.abort();
		galleryRootEventsController = null;
		suiteRootEventsController?.abort();
		suiteRootEventsController = null;
		actionEditorPanelRootEventsController?.abort();
		actionEditorPanelRootEventsController = null;
		cleanupDividerPanel();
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

		const sectionActions = Array.from(
			root.querySelectorAll<HTMLElement>("[data-console-target]"),
		);

		sectionActions.forEach((action) => {
			action.addEventListener("click", () => {
				const target = action.dataset.consoleTarget;

				if (!isPetConsoleSection(target) || target === activeSection) {
					return;
				}

				activeSection = target;
				openGalleryMenuId = null;
				openSuiteMenuId = null;
				actionEditorPanelState.openActionGroupMenuId = null;
				pendingDeleteSuiteId = null;
				resetActionEditorPickerState(actionEditorPanelState);
				if (target === "assets") {
					actionEditorPanelState.activeAssetsPage = "list";
				}
				syncMarkup();
			});
		});

		if (activeSection === "traits") {
			mountTraitsPanelInteractions({
				root,
				preferencesService,
				applyLocalPreferenceUpdate,
				getPreferences: () => preferences,
				initialTraitsDraft: traitsDraft,
				setTraitsDraft: (nextTraitsDraft) => {
					traitsDraft = nextTraitsDraft;
				},
			});
		}

		if (activeSection === "ai") {
			mountAiSettingsPanelInteractions({
				root,
				aiSettingsStore,
				aiCredentialStore,
				aiConnectionTester,
				initialAiSettingsFormDraft: aiSettingsFormDraft,
				initialIsTestingAiConnection: isTestingAiConnection,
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
				syncMarkup,
				toastController,
			});
		}

		if (activeSection === "suite") {
			const suitePanel = root.querySelector<HTMLElement>(
				'[data-console-panel="suite"]',
			);
			const importAction = root.querySelector<HTMLButtonElement>(
				"[data-suite-import]",
			);
			const exportAction = root.querySelector<HTMLButtonElement>(
				"[data-suite-export]",
			);
			const switchActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-suite-switch]"),
			);
			const suiteMenuTriggers = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-suite-menu-trigger]"),
			);
			const suiteMenus = Array.from(
				root.querySelectorAll<HTMLElement>("[data-suite-menu]"),
			);
			const suiteMenuActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-suite-action]"),
			);
			const deleteCancelActions = Array.from(
				root.querySelectorAll<HTMLElement>("[data-suite-delete-cancel]"),
			);
			const deleteConfirmAction = root.querySelector<HTMLButtonElement>(
				"[data-suite-delete-confirm]",
			);
			const deleteDialog = root.querySelector<HTMLElement>(
				"[data-suite-delete-dialog]",
			);

			if (!suitePanel || !exportAction || !importAction) {
				throw new Error("Console pet suite controls failed to mount");
			}

			suiteRootEventsController = new AbortController();
			mountSuitePanelInteractions({
				root,
				signal: suiteRootEventsController.signal,
				importAction,
				exportAction,
				switchActions,
				suiteMenuTriggers,
				suiteMenus,
				suiteMenuActions,
				deleteCancelActions,
				deleteConfirmAction,
				deleteDialog,
				preferencesService,
				applyLocalPreferenceUpdate,
				getPreferences: () => preferences,
				getOpenSuiteMenuId: () => openSuiteMenuId,
				setOpenSuiteMenuId: (menuId) => {
					openSuiteMenuId = menuId;
				},
				getPendingDeleteSuiteId: () => pendingDeleteSuiteId,
				setPendingDeleteSuiteId: (suiteId) => {
					pendingDeleteSuiteId = suiteId;
				},
				clearGalleryMenu: () => {
					openGalleryMenuId = null;
				},
				resetActionEditorPickerState: () => {
					resetActionEditorPickerState(actionEditorPanelState);
				},
				syncMarkup,
				toastController,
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
			});
		}

		if (activeSection === "parameters") {
			const idleRestDelayInput = root.querySelector<HTMLInputElement>(
				'[data-setting="idle-rest-delay"]',
			);
			const restDurationInput = root.querySelector<HTMLInputElement>(
				'[data-setting="rest-duration"]',
			);
			const resetAllAction = root.querySelector<HTMLElement>(
				'[data-action="reset-all"]',
			);

			if (!idleRestDelayInput || !restDurationInput || !resetAllAction) {
				throw new Error("Console parameter controls failed to mount");
			}

			mountParametersPanelInteractions({
				root,
				idleRestDelayInput,
				restDurationInput,
				resetAllAction,
				preferencesService,
				applyLocalPreferenceUpdate,
				getPreferences: () => preferences,
				syncConsoleMetrics,
				syncMarkup,
				toastController,
			});
		}

		if (activeSection === "gallery") {
			const galleryPanel = root.querySelector<HTMLElement>(
				'[data-console-panel="gallery"]',
			);
			const galleryUploadInput = root.querySelector<HTMLInputElement>(
				"[data-gallery-upload]",
			);
			const previewActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-gallery-preview-open]"),
			);
			const menuTriggers = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-gallery-menu-trigger]"),
			);
			const menus = Array.from(
				root.querySelectorAll<HTMLElement>("[data-gallery-menu]"),
			);
			const menuActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-gallery-action]"),
			);
			if (!galleryPanel) {
				throw new Error("Console gallery controls failed to mount");
			}

			galleryRootEventsController = new AbortController();
			mountGalleryPanelInteractions({
				root,
				signal: galleryRootEventsController.signal,
				previewActions,
				uploadInput: galleryUploadInput,
				menuTriggers,
				menus,
				menuActions,
				preferencesService,
				applyLocalPreferenceUpdate,
				getPreferences: () => preferences,
				createGalleryCatalog,
				getOpenGalleryMenuId: () => openGalleryMenuId,
				setOpenGalleryMenuId: (menuId) => {
					openGalleryMenuId = menuId;
				},
				syncMarkup,
			});
		}

		if (activeSection === "divider") {
			const dividerPreviewFrame = root.querySelector<HTMLElement>(
				"[data-divider-preview-frame]",
			);
			const dividerHandle = root.querySelector<HTMLElement>(
				"[data-divider-handle]",
			);

			if (!dividerPreviewFrame || !dividerHandle) {
				throw new Error("Console divider controls failed to mount");
			}

			dividerPanelCleanup = mountDividerPanelInteractions({
				dividerPreviewFrame,
				dividerHandle,
				preferencesService,
				applyLocalPreferenceUpdate,
				getPreferences: () => preferences,
				syncDividerPanel: () =>
					syncConsoleDividerPanel({
						root,
						preferences,
					}),
				toastController,
			});
		}

		if (activeSection === "assets") {
			actionEditorPanelRootEventsController = new AbortController();
			mountActionEditorPanelInteractions({
				root,
				signal: actionEditorPanelRootEventsController.signal,
				state: actionEditorPanelState,
				appearance,
				getAppearanceConfig: () => appearanceConfig,
				bundledGalleryItems,
				preferencesService,
				applyLocalPreferenceUpdate,
				getPreferences: () => preferences,
				refreshPreferences: () => {
					const latestPreferences = loadPetPreferences(preferencesStorage, {
						installedAssetRegistry,
					});
					syncPreferencesSnapshot(latestPreferences);
					return latestPreferences;
				},
				syncMarkup,
				toastController,
				actionEditorOncePreviewLifecycle,
				preferencesStorage,
			});
		}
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
		galleryRootEventsController?.abort();
		suiteRootEventsController?.abort();
		if (actionEditorPanelRootEventsController) {
			actionEditorPanelRootEventsController.abort();
		}
		suiteRootEventsController = null;
		actionEditorPanelRootEventsController = null;
		cleanupDividerPanel();
		actionEditorOncePreviewLifecycle.clear();
		unsubscribePreferences();
		window.removeEventListener("storage", handleStorage);
		toastController.destroy();
	};
}
