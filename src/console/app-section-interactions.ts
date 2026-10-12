import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type { AiSettingsSnapshot, AiSettingsStore } from "../ai/ai-settings-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import type { PetConsoleToastController } from "./pet-console-toast";
import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	clampRestDurationMs,
	type PetTriggerBindings,
	type PetPreferences,
	type PetTriggerToken,
} from "../state/pet-preferences";
import { updateActiveSuite } from "../state/pet-preferences-service-state";
import { PetPreferencesMutationConflictError, type PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { ActionEditorOncePreviewLifecycleController } from "./action-editor";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import { mountActionTemplatesPage } from "./action-templates-page";
import { createActionTemplatesViewModel } from "./action-templates-view-model";
import {
	type ActionEditorPanelState,
	createActionEditorGalleryCatalog,
	mountActionEditorPanelInteractions,
	resetActionEditorPickerState,
} from "./action-editor-panel";
import { createPersistCreatedActionGroup } from "./action-editor-card-settings-actions";
import { formatDuration } from "./rendering";
import { mountAiSettingsPanelInteractions } from "./ai-settings-panel";
import { mountAiModelOverviewInteractions } from "./ai-settings-model-overview-interactions";
import { createActionWorkflowPreviewData } from "../playground/pet-action-workflow-preview";
import {
	bindPetActionRoute,
	derivePetActionRoutesFromLegacy,
	unbindPetActionRoute,
} from "../suite/pet-action-routes";
import {
	ACTION_WORKFLOW_BEHAVIOR_EVENT,
	ACTION_WORKFLOW_DELETE_EVENT,
	ACTION_WORKFLOW_NAVIGATE_EVENT,
	ACTION_WORKFLOW_TRIGGER_EVENT,
	mountActionWorkflowWorkspace,
	type ActionWorkflowBehaviorUpdateDetail,
	type ActionWorkflowTriggerUpdateDetail,
} from "../playground/pet-playground-action-orchestration-workflow-demo";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormStage,
	ConsoleAiSettingsStateController,
	ConsoleAiSettingsPage,
} from "./ai-settings-state";
import { mountDividerPanelInteractions } from "./divider-panel";
import { mountGalleryPanelInteractions } from "./gallery-panel";
import {
	resolveActivePetSuite,
	type PetConsoleSection,
	type PetGalleryUsageFilter,
} from "./panels";
import { mountSuitePanelInteractions } from "./suite-panel";
import type {
	PetSuitePackageExporter,
	PetSuitePackageImporter,
} from "./suite-package-actions";
import { mountTraitsPanelInteractions } from "./traits-panel";
import { createDefaultBackupService } from "../backup/backup-service";
import { mountBackupPanelInteractions } from "./backup-panel";
import { mountLegacyRecoveryPanelInteractions } from "./legacy-recovery-panel";
import { mountAssistantSkillsPanelInteractions } from "./assistant-skills-panel";
import { createTauriSkillRegistryClient } from "../skills/pet-skill-registry-client";
import type { AiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import { hasAnyAiConnection } from "../ai/ai-first-run-setup";
import type { GalleryDeleteRequest } from "./surface-state";

type PetConsoleAiConnectionTester = (
	input: AiSettingsSnapshot,
) => Promise<AiConnectionDiagnostic>;

type PetConsoleAiModelDiscoverer = (
	input: AiSettingsSnapshot,
) => Promise<AiModelDiscoveryResult>;

export interface MountedConsoleSectionInteractions {
	aiRootEventsController: AbortController | null;
	galleryRootEventsController: AbortController | null;
	suiteRootEventsController: AbortController | null;
	actionEditorPanelRootEventsController: AbortController | null;
	dividerPanelCleanup: (() => void) | null;
	traitsPanelCleanup: (() => void) | null;
	labCleanup: (() => void) | null;
	actionBlueprintCleanup: (() => void) | null;
	actionTemplatesCleanup: (() => void) | null;
	backupPanelCleanup: (() => void) | null;
	legacyRecoveryCleanup: (() => void) | null;
	assistantSkillsCleanup: (() => void) | null;
}

export function createEmptyMountedConsoleSectionInteractions(): MountedConsoleSectionInteractions {
	return {
		aiRootEventsController: null,
		galleryRootEventsController: null,
		suiteRootEventsController: null,
		actionEditorPanelRootEventsController: null,
		dividerPanelCleanup: null,
		traitsPanelCleanup: null,
		labCleanup: null,
		actionBlueprintCleanup: null,
		actionTemplatesCleanup: null,
		backupPanelCleanup: null,
		legacyRecoveryCleanup: null,
		assistantSkillsCleanup: null,
	};
}

export function cleanupMountedConsoleSectionInteractions(
	mounted: MountedConsoleSectionInteractions,
): void {
	mounted.aiRootEventsController?.abort();
	mounted.galleryRootEventsController?.abort();
	mounted.suiteRootEventsController?.abort();
	mounted.actionEditorPanelRootEventsController?.abort();
	mounted.dividerPanelCleanup?.();
	mounted.traitsPanelCleanup?.();
	mounted.labCleanup?.();
	mounted.actionBlueprintCleanup?.();
	mounted.actionTemplatesCleanup?.();
	mounted.backupPanelCleanup?.();
	mounted.legacyRecoveryCleanup?.();
	mounted.assistantSkillsCleanup?.();

	mounted.aiRootEventsController = null;
	mounted.galleryRootEventsController = null;
	mounted.suiteRootEventsController = null;
	mounted.actionEditorPanelRootEventsController = null;
	mounted.dividerPanelCleanup = null;
	mounted.traitsPanelCleanup = null;
	mounted.labCleanup = null;
	mounted.actionBlueprintCleanup = null;
	mounted.actionTemplatesCleanup = null;
	mounted.backupPanelCleanup = null;
	mounted.legacyRecoveryCleanup = null;
	mounted.assistantSkillsCleanup = null;
}

export interface MountActiveConsoleSectionInteractionsOptions {
	root: HTMLElement;
	activeSection: PetConsoleSection;
	appearance: PetAppearanceConfig;
	appearanceConfig: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetRegistry?: InstalledAssetRegistry;
	appDataAssetStoreDriver?: AppDataAssetStoreDriver | null;
	preferencesService: PetPreferencesOperations;
	applyLocalPreferenceUpdate: (
		update: () => Promise<PetPreferencesSubmitOutcome>,
	) => Promise<PetPreferencesSubmitOutcome>;
	getPreferences: () => PetPreferences;
	getPerformanceProfile: () => PetPerformanceProfile;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
	traitsDraft: ReturnType<typeof import("./persona").createPetTraitsDraftFromPersona>;
	setTraitsDraft: (
		traitsDraft: ReturnType<
			typeof import("./persona").createPetTraitsDraftFromPersona
		>,
	) => void;
	/** AI 持久化 ready 时必有；degraded 时缺省并挂载 aiPersistenceFailure 重试表面。 */
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore?: AiCredentialStore;
	aiConnectionTester?: PetConsoleAiConnectionTester;
	aiModelDiscoverer?: PetConsoleAiModelDiscoverer;
	/** degraded（timeout / load-failed）时提供，AI 分支挂只读失败表面与重试。 */
	aiPersistenceFailure?: {
		reason: string;
		retry: () => void;
	};
	aiFirstRunSetupRecordStore?: AiFirstRunSetupRecordStore;
	aiFirstRunSetupView: import("./ai-settings-state").ConsoleAiFirstRunSetupView | null;
	setAiFirstRunSetupView: (view: import("./ai-settings-state").ConsoleAiFirstRunSetupView | null) => void;
	aiSettingsFormDraft: ConsoleAiSettingsFormDraft;
	aiSettingsFormStage: ConsoleAiSettingsFormStage;
	aiSettingsPage: ConsoleAiSettingsPage;
	aiSettingsEditingModelId?: string | null;
	pendingAiModelTest?: import("../ai/ai-settings-store").AiModelSelection | null;
	openAiConfigurationMenuId: string | null;
	aiConfigurationOverviewId: string | null;
	pendingDeleteAiConfigurationId: string | null;
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isTestingAiConnection: boolean;
	isDiscoveringAiModels: boolean;
	initialAiSettingsFormEditingApiAddress: boolean;
	setAiSettings: (aiSettings: AiSettingsSnapshot) => void;
	setAiSettingsFormDraft: (aiSettingsFormDraft: ConsoleAiSettingsFormDraft) => void;
	setAiSettingsFormMode: ConsoleAiSettingsStateController["setAiSettingsFormMode"];
	setAiSettingsFormStage: ConsoleAiSettingsStateController["setAiSettingsFormStage"];
	setAiSettingsPage: ConsoleAiSettingsStateController["setAiSettingsPage"];
	setAiModelSearchQuery: ConsoleAiSettingsStateController["setAiModelSearchQuery"];
	setAiModelServiceFilter: ConsoleAiSettingsStateController["setAiModelServiceFilter"];
	setAiModelConfigurationFilter: ConsoleAiSettingsStateController["setAiModelConfigurationFilter"];
	setAiSettingsEditingModelId: ConsoleAiSettingsStateController["setAiSettingsEditingModelId"];
	setPendingAiModelTest: ConsoleAiSettingsStateController["setPendingAiModelTest"];
	setOpenAiConfigurationMenuId: ConsoleAiSettingsStateController["setOpenAiConfigurationMenuId"];
	setAiConfigurationOverviewId: ConsoleAiSettingsStateController["setAiConfigurationOverviewId"];
	setPendingDeleteAiConfigurationId: ConsoleAiSettingsStateController["setPendingDeleteAiConfigurationId"];
	setAiSettingsFormHasDraftApiKey: ConsoleAiSettingsStateController["setAiSettingsFormHasDraftApiKey"];
	setAiSettingsFormEditingApiAddress: ConsoleAiSettingsStateController["setAiSettingsFormEditingApiAddress"];
	setAiConnectionDiagnostic: (
		aiConnectionDiagnostic: AiConnectionDiagnostic | null,
	) => void;
	setAiModelDiscoveryResult: (
		aiModelDiscoveryResult: AiModelDiscoveryResult | null,
	) => void;
	setIsTestingAiConnection: (isTestingAiConnection: boolean) => void;
	setIsDiscoveringAiModels: (isDiscoveringAiModels: boolean) => void;
	createGalleryCatalog: (
		preferencesSnapshot?: PetPreferences,
	) => ReturnType<typeof createActionEditorGalleryCatalog>;
	getOpenGalleryMenuId: () => string | null;
	setOpenGalleryMenuId: (menuId: string | null) => void;
	getGalleryUsageFilter: () => PetGalleryUsageFilter;
	setGalleryUsageFilter: (filter: PetGalleryUsageFilter) => void;
	getGalleryPage: () => number;
	setGalleryPage: (page: number) => void;
	getGallerySelectionMode: () => boolean;
	setGallerySelectionMode: (enabled: boolean) => void;
	getGallerySelectedItemIds: () => readonly string[];
	setGallerySelectedItemIds: (itemIds: readonly string[]) => void;
	toggleGallerySelectedItemId: (itemId: string) => void;
	clearGallerySelection: () => void;
	getPendingGalleryDeleteRequest: () => GalleryDeleteRequest | null;
	setPendingGalleryDeleteRequest: (request: GalleryDeleteRequest | null) => void;
	getIsDeletingGalleryItems: () => boolean;
	setIsDeletingGalleryItems: (isDeleting: boolean) => void;
	getOpenSuiteMenuId: () => string | null;
	setOpenSuiteMenuId: (menuId: string | null) => void;
	getPendingDeleteSuiteId: () => string | null;
	setPendingDeleteSuiteId: (suiteId: string | null) => void;
	setActiveSection: (section: PetConsoleSection) => void;
	getRecentlyImportedSuiteId: () => string | null;
	setRecentlyImportedSuiteId: (suiteId: string | null) => void;
	actionEditorPanelState: ActionEditorPanelState;
	suitePackageExporter: PetSuitePackageExporter;
	suitePackageImporter: PetSuitePackageImporter;
	getIsImportingSuitePackage: () => boolean;
	setIsImportingSuitePackage: (isImportingSuitePackage: boolean) => void;
	getIsExportingSuitePackage: () => boolean;
	setIsExportingSuitePackage: (isExportingSuitePackage: boolean) => void;
	refreshPreferences: () => Promise<PetPreferences>;
	preferencesRepositoryService?: Pick<PetPreferencesRepositoryService, "getRevision">;
	actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
	preferencesStorage: Pick<Storage, "getItem" | "setItem">;
}

export function mountActiveConsoleSectionInteractions({
	root,
	activeSection,
	appearance,
	appearanceConfig,
	bundledGalleryItems,
	installedAssetRegistry,
	appDataAssetStoreDriver,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	getPerformanceProfile,
	syncMarkup,
	toastController,
	traitsDraft,
	setTraitsDraft,
	aiSettingsStore,
	aiCredentialStore,
	aiConnectionTester,
	aiModelDiscoverer,
	aiPersistenceFailure,
	aiFirstRunSetupRecordStore,
	aiFirstRunSetupView,
	setAiFirstRunSetupView,
	aiSettingsFormDraft,
	aiSettingsFormStage,
	aiSettingsPage,
	aiSettingsEditingModelId,
	pendingAiModelTest,
	openAiConfigurationMenuId,
	aiConfigurationOverviewId,
	pendingDeleteAiConfigurationId,
	aiModelDiscoveryResult,
	isTestingAiConnection,
	isDiscoveringAiModels,
	initialAiSettingsFormEditingApiAddress,
	setAiSettings,
	setAiSettingsFormDraft,
	setAiSettingsFormMode,
	setAiSettingsFormStage,
	setAiSettingsPage,
	setAiModelSearchQuery,
	setAiModelServiceFilter,
	setAiModelConfigurationFilter,
	setAiSettingsEditingModelId,
	setPendingAiModelTest,
	setOpenAiConfigurationMenuId,
	setAiConfigurationOverviewId,
	setPendingDeleteAiConfigurationId,
	setAiSettingsFormHasDraftApiKey,
	setAiSettingsFormEditingApiAddress,
	setAiConnectionDiagnostic,
	setAiModelDiscoveryResult,
	setIsTestingAiConnection,
	setIsDiscoveringAiModels,
	createGalleryCatalog,
	getOpenGalleryMenuId,
	setOpenGalleryMenuId,
	getGalleryUsageFilter,
	setGalleryUsageFilter,
	getGalleryPage,
	setGalleryPage,
	getGallerySelectionMode,
	setGallerySelectionMode,
	getGallerySelectedItemIds,
	setGallerySelectedItemIds,
	toggleGallerySelectedItemId,
	clearGallerySelection,
	getPendingGalleryDeleteRequest,
	setPendingGalleryDeleteRequest,
	getIsDeletingGalleryItems,
	setIsDeletingGalleryItems,
	getOpenSuiteMenuId,
	setOpenSuiteMenuId,
	getPendingDeleteSuiteId,
	setPendingDeleteSuiteId,
	setActiveSection,
	getRecentlyImportedSuiteId,
	setRecentlyImportedSuiteId,
	actionEditorPanelState,
	suitePackageExporter,
	suitePackageImporter,
	getIsImportingSuitePackage,
	setIsImportingSuitePackage,
	getIsExportingSuitePackage,
	setIsExportingSuitePackage,
	refreshPreferences,
	preferencesRepositoryService,
	actionEditorOncePreviewLifecycle,
	preferencesStorage,
}: MountActiveConsoleSectionInteractionsOptions): MountedConsoleSectionInteractions {
	const mounted = createEmptyMountedConsoleSectionInteractions();

	if (activeSection === "assistant-skills") {
		mounted.assistantSkillsCleanup = mountAssistantSkillsPanelInteractions({
			root,
			client: createTauriSkillRegistryClient(),
			toastController,
			getActiveSuiteId: () => {
				const preferences = getPreferences();
				return preferences.suiteLibrary.suites.find(
					(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
				)?.id;
			},
			getActiveSuiteName: () => {
				const preferences = getPreferences();
				return preferences.suiteLibrary.suites.find(
					(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
				)?.name;
			},
		});
	}

	if (activeSection === "advanced") {
		mounted.backupPanelCleanup = mountBackupPanelInteractions({
			root,
			service: createDefaultBackupService({
				preferencesPort: {
					getSnapshot: () => getPreferences(),
					getRevision: () => preferencesRepositoryService?.getRevision() ?? null,
					replacePreferences: (next) => preferencesService.replacePreferences(next),
					reload: refreshPreferences,
				},
				aiSettingsStore,
				aiCredentialStore,
				installedAssetRegistry,
			}),
			toastController,
			onImported: () => {
				void refreshPreferences().then(() => {
					syncMarkup();
					root.querySelector<HTMLElement>("[data-backup-import]")?.focus();
				});
			},
		});
		mounted.legacyRecoveryCleanup = mountLegacyRecoveryPanelInteractions({
			root,
			toastController,
			operations: preferencesService,
			onRestored: () => {
				void refreshPreferences().then(() => {
					syncMarkup();
					root.querySelector<HTMLElement>("[data-legacy-recovery-open]")?.focus();
				});
			},
		});
		const performancePowerModeToggle = root.querySelector<HTMLButtonElement>(
			"[data-performance-power-mode-toggle]",
		);
		if (!performancePowerModeToggle) {
			throw new Error("Console advanced controls failed to mount");
		}

		performancePowerModeToggle.addEventListener("click", () => {
			const nextPowerMode =
				getPreferences().performancePowerMode === "low-power"
					? "default"
					: "low-power";
			void applyLocalPreferenceUpdate(() =>
				preferencesService.setPerformancePowerMode(nextPowerMode),
			).then(() => {
				syncMarkup();
			});
		});

		// 主题选择只经 confirmed commit 生效，失败不乐观切换。
		const themePreferenceSelect = root.querySelector<HTMLSelectElement>(
			"[data-theme-preference-select]",
		);
		if (!themePreferenceSelect) {
			throw new Error("Console advanced controls failed to mount");
		}

		themePreferenceSelect.addEventListener("change", () => {
			void (async () => {
				const nextThemePreference = themePreferenceSelect.value;
				if (nextThemePreference !== "light" && nextThemePreference !== "dark") {
					themePreferenceSelect.value = getPreferences().themePreference;
					return;
				}

				// pending 期间禁用，避免并行选择造成值错序。
				themePreferenceSelect.disabled = true;
				let saveFailed = false;
				try {
					const outcome = await applyLocalPreferenceUpdate(() =>
						preferencesService.setThemePreference(nextThemePreference),
					);
					saveFailed =
						outcome.status !== "committed" && outcome.status !== "unchanged";
				} catch {
					saveFailed = true;
				}

				// 提交期间切页 / 卸载会让旧 select 脱离当前 root：
				// 过期回调不再 toast、重绘或抢焦点；提交本身仍按 confirmed 结果落地。
				if (
					!root.contains(themePreferenceSelect) ||
					!themePreferenceSelect.isConnected
				) {
					return;
				}

				if (saveFailed) {
					toastController.show({
						title: "保存失败",
						message: "界面主题未更改，请重试。",
					});
				}

				// 主题由订阅切换，只更新选择器；不重建页面而丢失其他控件的焦点。
				const shouldRestoreFocus =
					document.activeElement === themePreferenceSelect ||
					document.activeElement === document.body;
				themePreferenceSelect.value = getPreferences().themePreference;
				themePreferenceSelect.disabled = false;
				if (shouldRestoreFocus) themePreferenceSelect.focus();
			})();
		});
	}

	if (activeSection === "traits") {
		mounted.traitsPanelCleanup = mountTraitsPanelInteractions({
			root,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			initialTraitsDraft: traitsDraft,
			setTraitsDraft,
			toastController,
			appDataAssetStoreDriver,
			appearanceConfig,
			installedAssetRegistry,
		});
		const dividerPreviewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);
		const dividerEditor = root.querySelector<HTMLElement>(
			"[data-divider-editor]",
		);
		const menuTrigger = root.querySelector<HTMLButtonElement>(
			"[data-traits-preview-menu-trigger]",
		);
		const menu = root.querySelector<HTMLElement>("[data-traits-preview-menu]");
		const openAction = root.querySelector<HTMLButtonElement>(
			"[data-traits-divider-open]",
		);
		const cancelAction = root.querySelector<HTMLButtonElement>(
			"[data-divider-cancel]",
		);
		const saveAction = root.querySelector<HTMLButtonElement>(
			"[data-divider-save]",
		);

		if (
			!dividerPreviewFrame ||
			!dividerHandle ||
			!dividerEditor ||
			!menuTrigger ||
			!menu ||
			!openAction ||
			!cancelAction ||
			!saveAction
		) {
			throw new Error("Console divider controls failed to mount");
		}

		mounted.dividerPanelCleanup = mountDividerPanelInteractions({
			dividerPreviewFrame,
			dividerHandle,
			dividerEditor,
			menuTrigger,
			menu,
			openAction,
			cancelAction,
			saveAction,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			toastController,
		});
	}

	if (activeSection === "ai") {
		mounted.aiRootEventsController = new AbortController();
		if (aiPersistenceFailure || !aiSettingsStore || !aiCredentialStore) {
			// degraded：AI 设置保持只读，只提供重试，不装配任何编辑交互。
			const retryAction = root.querySelector<HTMLButtonElement>(
				"[data-ai-persistence-retry]",
			);
			retryAction?.addEventListener(
				"click",
				() => {
					aiPersistenceFailure?.retry();
				},
				{ signal: mounted.aiRootEventsController.signal },
			);
		} else {
			mountAiSettingsPanelInteractions({
				root,
				signal: mounted.aiRootEventsController.signal,
				aiSettingsStore,
				aiCredentialStore,
				aiConnectionTester: aiConnectionTester!,
				aiModelDiscoverer: aiModelDiscoverer!,
				initialAiSettingsFormDraft: aiSettingsFormDraft,
				initialAiSettingsFormStage: aiSettingsFormStage,
				initialAiSettingsPage: aiSettingsPage,
				initialAiSettingsEditingModelId: aiSettingsEditingModelId ?? null,
				initialPendingAiModelTest: pendingAiModelTest ?? null,
				initialOpenAiConfigurationMenuId: openAiConfigurationMenuId,
				initialAiConfigurationOverviewId: aiConfigurationOverviewId,
				initialPendingDeleteAiConfigurationId: pendingDeleteAiConfigurationId,
				initialAiModelDiscoveryResult: aiModelDiscoveryResult,
				initialIsTestingAiConnection: isTestingAiConnection,
				initialIsDiscoveringAiModels: isDiscoveringAiModels,
				initialAiSettingsFormEditingApiAddress,
				aiFirstRunSetupView,
				aiFirstRunSetupRecordStore,
				setAiFirstRunSetupView,
				setAiSettings,
				setAiSettingsFormDraft,
				setAiSettingsFormMode,
				setAiSettingsFormStage,
				setAiSettingsPage,
				setAiModelConfigurationFilter,
				setAiModelServiceFilter,
				setAiModelSearchQuery,
				setAiSettingsEditingModelId,
				setPendingAiModelTest,
				setOpenAiConfigurationMenuId,
				setAiConfigurationOverviewId,
				setPendingDeleteAiConfigurationId,
				setAiSettingsFormHasDraftApiKey,
				setAiSettingsFormEditingApiAddress,
				setAiConnectionDiagnostic,
				setAiModelDiscoveryResult,
				setIsTestingAiConnection,
				setIsDiscoveringAiModels,
				syncMarkup,
				toastController,
			});
			mountAiModelOverviewInteractions({ root, signal: mounted.aiRootEventsController.signal,
				syncMarkup, toastController, setAiSettingsPage, setAiModelSearchQuery, setAiModelServiceFilter, setAiModelConfigurationFilter });
		}
	}

	if (activeSection === "suite") {
		const suitePanel = root.querySelector<HTMLElement>(
			'[data-console-panel="suite"]',
		);
		const addDefaultAction = root.querySelector<HTMLButtonElement>(
			"[data-suite-add-default]",
		);
		const importAction = root.querySelector<HTMLButtonElement>(
			"[data-suite-import]",
		);
		const importDirectoryAction = root.querySelector<HTMLButtonElement>(
			"[data-suite-import-directory]",
		);
		const hatchImportAction = root.querySelector<HTMLButtonElement>(
			"[data-suite-hatch-import]",
		);
		const toolbarMenuTrigger = root.querySelector<HTMLButtonElement>(
			"[data-suite-toolbar-menu-trigger]",
		);
		const toolbarMenu = root.querySelector<HTMLElement>(
			"[data-suite-toolbar-menu]",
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

		if (
			!suitePanel ||
			!addDefaultAction ||
			!importAction ||
			!importDirectoryAction ||
			!hatchImportAction ||
			!toolbarMenuTrigger ||
			!toolbarMenu
		) {
			throw new Error("Console pet suite controls failed to mount");
		}

		mounted.suiteRootEventsController = new AbortController();
		mountSuitePanelInteractions({
			root,
			signal: mounted.suiteRootEventsController.signal,
			addDefaultAction,
			importAction,
			importDirectoryAction,
			hatchImportAction,
			toolbarMenuTrigger,
			toolbarMenu,
			switchActions,
			suiteMenuTriggers,
			suiteMenus,
			suiteMenuActions,
			deleteCancelActions,
			deleteConfirmAction,
			deleteDialog,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			getOpenSuiteMenuId,
			setOpenSuiteMenuId,
			getPendingDeleteSuiteId,
			setPendingDeleteSuiteId,
			getRecentlyImportedSuiteId,
			setRecentlyImportedSuiteId,
			clearGalleryMenu: () => {
				setOpenGalleryMenuId(null);
			},
			resetActionEditorPickerState: () => {
				resetActionEditorPickerState(actionEditorPanelState);
			},
			syncMarkup,
			toastController,
			suitePackageExporter,
			suitePackageImporter,
			getIsImportingSuitePackage,
			setIsImportingSuitePackage,
			getIsExportingSuitePackage,
			setIsExportingSuitePackage,
			refreshPreferences,
			openAiSetup: () => {
				void import("../shell/pet-console-window").then(({ openPetConsoleWindow }) =>
					openPetConsoleWindow({ section: "ai", aiSetup: "first-run" }),
				);
			},
			shouldOfferAiSetup: () => !hasAnyAiConnection(aiSettingsStore),
			installedAssetRegistry,
			appDataAssetStoreDriver,
		});
	}

	if (activeSection === "gallery") {
		const galleryPanel = root.querySelector<HTMLElement>(
			'[data-console-panel="gallery"]',
		);
		const galleryUploadInput = root.querySelector<HTMLInputElement>(
			"[data-gallery-upload]",
		);
		const galleryToolbarMenuTrigger = root.querySelector<HTMLButtonElement>(
			"[data-gallery-toolbar-menu-trigger]",
		);
		const galleryToolbarMenu = root.querySelector<HTMLElement>(
			"[data-gallery-toolbar-menu]",
		);
		const galleryToolbarUploadAction = root.querySelector<HTMLButtonElement>(
			"[data-gallery-toolbar-upload]",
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
		const usageFilterSelect = root.querySelector<HTMLSelectElement>(
			"[data-gallery-usage-filter]",
		);
		const previousPageAction = root.querySelector<HTMLButtonElement>(
			'[data-gallery-pagination="previous"]',
		);
		const nextPageAction = root.querySelector<HTMLButtonElement>(
			'[data-gallery-pagination="next"]',
		);
		if (!galleryPanel) {
			throw new Error("Console gallery controls failed to mount");
		}

		mounted.galleryRootEventsController = new AbortController();
		mountGalleryPanelInteractions({
			root,
			signal: mounted.galleryRootEventsController.signal,
			previewActions,
			uploadInput: galleryUploadInput,
			toolbarMenuTrigger: galleryToolbarMenuTrigger,
			toolbarMenu: galleryToolbarMenu,
			toolbarUploadAction: galleryToolbarUploadAction,
			menuTriggers,
			menus,
			menuActions,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			createGalleryCatalog,
			getOpenGalleryMenuId,
			setOpenGalleryMenuId,
			usageFilterSelect,
			previousPageAction,
			nextPageAction,
			getGalleryUsageFilter,
			setGalleryUsageFilter,
			getGalleryPage,
			setGalleryPage,
			getGallerySelectionMode,
			setGallerySelectionMode,
			getGallerySelectedItemIds,
			setGallerySelectedItemIds,
			toggleGallerySelectedItemId,
			clearGallerySelection,
			getPendingGalleryDeleteRequest,
			setPendingGalleryDeleteRequest,
			getIsDeletingGalleryItems,
			setIsDeletingGalleryItems,
			syncMarkup,
			toastController,
		});
	}

	if (activeSection === "blueprint") {
		const activeSuite = resolveActivePetSuite(getPreferences().suiteLibrary);
		mounted.actionBlueprintCleanup = mountActionWorkflowWorkspace(
			root,
			createActionWorkflowPreviewData(activeSuite, installedAssetRegistry, getPerformanceProfile()),
			actionEditorPanelState.blueprintWorkspaceState,
			{ behaviorEditable: true },
		);
		const blueprintRoot = root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]");
		if (blueprintRoot) {
			const persistBlueprintCreatedActionGroup = createPersistCreatedActionGroup({
				applyLocalPreferenceUpdate,
				getPreferences,
				preferencesService,
			});
			const handleNavigate = (event: Event): void => {
				const detail = (event as CustomEvent<{ section: "assets" | "action-editor" | "action-create" | "action-templates"; actionGroupId?: string; templateId?: string | null; stateGroupId?: string; triggerToken?: string }>).detail;
				if (!detail) return;
				let actionGroupId = detail.actionGroupId;
				if (detail.section === "action-editor" && detail.triggerToken && !actionGroupId) {
					const activeSuite = resolveActivePetSuite(getPreferences().suiteLibrary);
					const workflowData = createActionWorkflowPreviewData(activeSuite, installedAssetRegistry);
					const workflowGroup = workflowData.viewModel.stateGroups.find(
						(group) => group.id === detail.stateGroupId,
					);
					const preferredActionGroupId = DEFAULT_PET_TRIGGER_BINDINGS[
						detail.triggerToken as PetTriggerToken
					];
					const preferredAction = workflowData.projection.actionGroups.find(
						(actionGroup) => actionGroup.id === preferredActionGroupId,
					);
					const fallbackAction = workflowGroup?.chains.find(
						(chain) => !chain.action.id.startsWith("unbound-"),
					);
					actionGroupId = preferredAction?.id ?? fallbackAction?.action.id;
				}
					if (detail.section === "assets" && !actionGroupId) {
						actionEditorPanelState.activeActionGroupFilter = "all";
						actionEditorPanelState.activeActionGroupPage = 1;
					}
					if (
						detail.stateGroupId &&
						(detail.section === "action-create" ||
							(detail.section === "action-editor" && !actionGroupId))
					) {
						actionEditorPanelState.activeActionGroupFilter = detail.stateGroupId as typeof actionEditorPanelState.activeActionGroupFilter;
						actionEditorPanelState.activeActionGroupPage = 1;
					}
					actionEditorPanelState.activeTriggerToken = detail.triggerToken ?? null;
					if (detail.section === "action-templates") {
						actionEditorPanelState.actionTemplateState = {
							initialTemplateId: detail.templateId ?? null,
							initialActionGroupId: actionGroupId ?? null,
							source: "blueprint",
							fromBlueprint: true,
							viewMode: "current-suite",
							stateFilter: detail.stateGroupId as typeof actionEditorPanelState.actionTemplateState.stateFilter ?? "all",
						};
					} else if (detail.section === "assets") {
						actionEditorPanelState.returnToBlueprint = true;
						actionEditorPanelState.activeAssetsPage = actionGroupId
							? "material-manager"
							: "list";
						actionEditorPanelState.activeMaterialManagerActionGroupId =
							actionGroupId ?? null;
						actionEditorPanelState.activeMaterialManagerReturnPage = "list";
						actionEditorPanelState.activePickerActionGroupId = null;
				} else if (detail.section === "action-editor") {
					actionEditorPanelState.returnToBlueprint = true;
					actionEditorPanelState.activeAssetsPage = "advanced-editor";
					actionEditorPanelState.activePreviewActionGroupId = actionGroupId ?? null;
					actionEditorPanelState.activeMaterialManagerActionGroupId = null;
				} else if (detail.section === "action-create") {
					actionEditorPanelState.returnToBlueprint = true;
					actionEditorPanelState.activeAssetsPage = "create-group";
					actionEditorPanelState.customActionGroupDraft = null;
					resetActionEditorPickerState(actionEditorPanelState);
				}
				actionEditorPanelState.openActionGroupMenuId = null;
				actionEditorPanelState.openMaterialMenuId = null;
				const opensBlueprintMaterialManager =
					detail.section === "assets" && Boolean(actionGroupId);
				setActiveSection(
					opensBlueprintMaterialManager ? "blueprint" : detail.section,
				);
				syncMarkup();
			};
			const handleBehaviorUpdate = (event: Event): void => {
				const detail = (event as CustomEvent<ActionWorkflowBehaviorUpdateDetail>).detail;
				if (!detail) return;
				const currentSuite = resolveActivePetSuite(getPreferences().suiteLibrary);
				const createdActionGroup = currentSuite.createdActionGroups.find(
					(actionGroup) => actionGroup.id === detail.actionGroupId,
				);
				const suiteActionGroup = currentSuite.actionGroups?.find(
					(actionGroup) => actionGroup.id === detail.actionGroupId,
				);
				const durationMs = detail.patch.durationMs !== undefined
					? clampRestDurationMs(detail.patch.durationMs)
					: undefined;
				if (createdActionGroup) {
					persistBlueprintCreatedActionGroup(detail.actionGroupId, (created) => ({
						...created,
						...(durationMs !== undefined ? { durationMs } : {}),
						...(detail.patch.selectedAppliedActionId !== undefined
							? { selectedAppliedActionId: detail.patch.selectedAppliedActionId }
							: {}),
					}));
				} else if (suiteActionGroup) {
					const previousSetting = currentSuite.actionEditorActionGroupSettings?.[
						suiteActionGroup.visualSlot
					] ?? { durationMs: 5000, selectedAppliedActionId: null };
					void applyLocalPreferenceUpdate(() =>
						preferencesService.setActionEditorActionGroupSetting(suiteActionGroup.visualSlot, {
							durationMs: durationMs ?? previousSetting.durationMs,
							selectedAppliedActionId:
								detail.patch.selectedAppliedActionId !== undefined
									? detail.patch.selectedAppliedActionId
									: previousSetting.selectedAppliedActionId,
						}),
					).then((outcome) => {
						if (detail.phase !== "commit") return;
						if (outcome.status === "committed" || outcome.status === "unchanged") {
							syncMarkup();
							toastController.show(
								detail.kind === "template"
									? {
											title: "动作模板已保存",
											message: detail.templateLabel ?? detail.actionName,
											tone: "success",
										}
									: {
											title: detail.corrected ? "停留时长已修正" : "停留时长已保存",
											message: `${detail.actionName} · ${formatDuration(clampRestDurationMs(detail.patch.durationMs ?? 0))}`,
											tone: "success",
										},
							);
						} else {
							toastController.show({
								title: "保存失败",
								message: "动作设置未更改，请重试。",
							});
						}
					});
				} else {
					return;
				}
			};
			const handleTriggerUpdate = (event: Event): void => {
				const detail = (event as CustomEvent<ActionWorkflowTriggerUpdateDetail>).detail;
				if (!detail) return;
				const targetSuiteId = getPreferences().suiteLibrary.activeSuiteId;
				const suiteBeforeUpdate = resolveActivePetSuite(getPreferences().suiteLibrary);
				const previousActionRoutes = suiteBeforeUpdate.actionRoutes ?? derivePetActionRoutesFromLegacy({
					actionGroupsV2: suiteBeforeUpdate.actionGroupsV2,
					triggerBindings: suiteBeforeUpdate.triggerBindings,
				});
				const submitUndo = (): void => {
					void applyLocalPreferenceUpdate(() =>
						preferencesService.submitPlan({
							kind: "suite-field",
							targetSuiteId,
							fingerprintSource: { operation: "undo-action-route" },
							recompute(current) {
								if (!current.suiteLibrary.suites.some((suite) => suite.id === targetSuiteId)) {
									throw new PetPreferencesMutationConflictError("target-suite-missing");
								}
								return updateActiveSuite(current, { actionRoutes: previousActionRoutes });
							},
						}),
					).then((undoOutcome) => {
						if (undoOutcome.status === "committed" || undoOutcome.status === "unchanged") {
							syncMarkup();
							toastController.show({ title: "已撤销触发映射", tone: "success" });
						} else {
							toastController.show({ title: "撤销失败", message: "当前套组已发生变化，请检查触发线路。" });
						}
					});
				};
				void applyLocalPreferenceUpdate(() =>
					preferencesService.submitPlan({
						kind: "suite-field",
						targetSuiteId,
						fingerprintSource: {
							operation: "set-action-route",
							previousToken: detail.previousToken ?? null,
							nextToken: detail.nextToken ?? null,
							nextActionGroupId: detail.nextActionGroupId,
						},
						recompute(current) {
							const activeSuite = current.suiteLibrary.suites.find((suite) => suite.id === targetSuiteId);
							if (!activeSuite) {
								throw new PetPreferencesMutationConflictError("target-suite-missing");
							}
							// The scheduler pool remains on its dedicated Inspector path. A
							// canvas drop always arrives as an ordinary single route.
							if (detail.nextToken === "scheduler.free-activity") {
								const nextTriggerBindings = { ...activeSuite.triggerBindings } as PetTriggerBindings;
								if (detail.previousToken) nextTriggerBindings[detail.previousToken] = null;
								if (detail.nextToken) nextTriggerBindings[detail.nextToken] = detail.nextActionGroupId;
								return updateActiveSuite(current, { triggerBindings: nextTriggerBindings });
							}

							let nextRoutes = activeSuite.actionRoutes ?? derivePetActionRoutesFromLegacy({
								actionGroupsV2: activeSuite.actionGroupsV2,
								triggerBindings: activeSuite.triggerBindings,
							});
							if (detail.previousToken && detail.previousToken !== detail.nextToken) {
								const removed = unbindPetActionRoute(nextRoutes, { token: detail.previousToken });
								if (removed.status === "conflict" || removed.status === "failed") {
									throw new PetPreferencesMutationConflictError(`route-${removed.reason ?? "unbind-failed"}`);
								}
								nextRoutes = removed.actionRoutes;
							}
							if (detail.nextToken) {
								if (!detail.nextActionGroupId) {
									throw new PetPreferencesMutationConflictError("route-target-missing");
								}
								const bound = bindPetActionRoute(nextRoutes, {
									token: detail.nextToken,
									actionGroupId: detail.nextActionGroupId,
									replace: Boolean(detail.previousToken),
								});
								if (bound.status === "conflict" || bound.status === "failed") {
									throw new PetPreferencesMutationConflictError(`route-${bound.reason ?? "bind-failed"}`);
								}
								nextRoutes = bound.actionRoutes;
							}
							return updateActiveSuite(current, { actionRoutes: nextRoutes });
						},
					}),
				).then((outcome) => {
					if (outcome.status === "committed" || outcome.status === "unchanged") {
						syncMarkup();
						toastController.show({
							title: "触发映射已保存",
							message: detail.nextToken === null ? "触发映射已解除" : detail.label,
							tone: "success",
							action: { label: "撤销", onClick: submitUndo },
						});
					} else {
						toastController.show({
							title: "保存失败",
							message: "触发映射未更改，请重试。",
						});
					}
				});
			};
			const handleDelete = (event: Event): void => {
				const id = (event as CustomEvent<{ actionGroupId: string }>).detail?.actionGroupId;
				const suite = resolveActivePetSuite(getPreferences().suiteLibrary);
				const action = createActionWorkflowPreviewData(suite, installedAssetRegistry).viewModel.stateGroups
					.flatMap((group) => group.actions).find((candidate) => candidate.id === id);
				if (!action?.canDelete) return;
				void applyLocalPreferenceUpdate(() =>
					preferencesService.deleteActionEditorActionGroup(action.id),
				)
					.then((outcome) => {
						if (outcome.status === "committed" || outcome.status === "unchanged") {
							syncMarkup();
							toastController.show({ title: "动作组已删除", message: action.name, tone: "success" });
						} else {
							toastController.show({ title: "删除失败", message: "动作组未更改，请重试。" });
						}
					})
					.catch(() => {
						toastController.show({ title: "删除失败", message: "动作组未更改，请重试。" });
					});
			};
			blueprintRoot.addEventListener(ACTION_WORKFLOW_NAVIGATE_EVENT, handleNavigate);
			blueprintRoot.addEventListener(ACTION_WORKFLOW_DELETE_EVENT, handleDelete);
			blueprintRoot.addEventListener(ACTION_WORKFLOW_BEHAVIOR_EVENT, handleBehaviorUpdate);
			blueprintRoot.addEventListener(ACTION_WORKFLOW_TRIGGER_EVENT, handleTriggerUpdate);
			const previousCleanup = mounted.actionBlueprintCleanup;
			mounted.actionBlueprintCleanup = () => {
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_NAVIGATE_EVENT, handleNavigate);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_DELETE_EVENT, handleDelete);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_BEHAVIOR_EVENT, handleBehaviorUpdate);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_TRIGGER_EVENT, handleTriggerUpdate);
				previousCleanup?.();
			};
		}
	}

	if (activeSection === "action-templates") {
		const actionTemplatesHost = root.querySelector<HTMLElement>(
			"[data-action-templates-page-host]",
		);
		if (actionTemplatesHost) {
			const preferences = getPreferences();
			const activeSuite = resolveActivePetSuite(preferences.suiteLibrary);
			const actionEditorModel = createDesktopPetActionEditorModel({
				appearanceSources: preferences.appearanceSources,
				actionGroupSettings: preferences.actionEditorActionGroupSettings,
				actionGroups: preferences.actionGroups,
				actionTemplates: preferences.actionTemplates,
				createdActionGroups: preferences.createdActionGroups,
				actionGroupMaterialPools: preferences.actionGroupMaterialPools,
				removedActionEditorActionGroupIds:
					preferences.removedActionEditorActionGroupIds ?? [],
			});
			const actionTemplateState = actionEditorPanelState.actionTemplateState;
			mounted.actionTemplatesCleanup = mountActionTemplatesPage(
				actionTemplatesHost,
				{
					viewModel: createActionTemplatesViewModel({ actionEditorModel }),
					previewData: createActionWorkflowPreviewData(
						activeSuite,
						installedAssetRegistry,
						getPerformanceProfile(),
					),
					initialTemplateId: actionTemplateState.initialTemplateId,
					initialActionGroupId: actionTemplateState.initialActionGroupId,
					initialViewMode: actionTemplateState.viewMode,
					initialStateFilter: actionTemplateState.stateFilter,
					getGalleryCatalog: () => createGalleryCatalog(getPreferences()),
					getGalleryPreferences: getPreferences,
					// 从蓝图跳入时保留返回蓝图的接入点；直接 sidebar 进入不建立该关系。
					...(actionTemplateState.fromBlueprint
						? {
								onReturnToBlueprint: () => {
									actionEditorPanelState.actionTemplateState = {
										...actionEditorPanelState.actionTemplateState,
										source: "console",
										fromBlueprint: false,
									};
									setActiveSection("blueprint");
									syncMarkup();
								},
							}
						: {}),
				},
			);
		}
	}

	if (
		activeSection === "assets" ||
		activeSection === "action-editor" ||
		activeSection === "action-create" ||
		(activeSection === "blueprint" &&
			actionEditorPanelState.activeAssetsPage === "material-manager" &&
			Boolean(actionEditorPanelState.activeMaterialManagerActionGroupId))
	) {
		mounted.actionEditorPanelRootEventsController = new AbortController();
		mountActionEditorPanelInteractions({
			root,
			signal: mounted.actionEditorPanelRootEventsController.signal,
			state: actionEditorPanelState,
			navigateToBlueprint: (selection) => {
				actionEditorPanelState.activeAssetsPage = "list";
				resetActionEditorPickerState(actionEditorPanelState);
				if (selection) {
					const workspace = actionEditorPanelState.blueprintWorkspaceState;
					workspace.selectedActionGroupId = selection.actionGroupId;
					workspace.stateGroupId = selection.stateGroupId;
					workspace.revealSelectedAction = true;
					workspace.canvasPanY = 0;
					workspace.inspectorScrollTop = 0;
				}
				setActiveSection("blueprint");
				syncMarkup();
			},
			navigateToActionEditor: () => {
				setActiveSection("action-editor");
				actionEditorPanelState.activeAssetsPage = "advanced-editor";
				syncMarkup();
			},
			appearance,
			getAppearanceConfig: () => appearanceConfig,
			getPerformanceProfile,
			bundledGalleryItems,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			refreshPreferences,
			syncMarkup,
			toastController,
			actionEditorOncePreviewLifecycle,
			preferencesStorage,
		});
	}

	return mounted;
}
