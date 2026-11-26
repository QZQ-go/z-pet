import type { CompanionMemoryClient } from "../assistant/companion-memory";
import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type { AiSettingsSnapshot, AiSettingsStore } from "../ai/ai-settings-store";
import { resolveAssetForSlot, type PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import type { PetConsoleToastController } from "./pet-console-toast";
import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	clampIdleRestDelayMs,
	clampRestDurationMs,
	MAX_IDLE_REST_DELAY_MS,
	type PetPreferences,
	type PetTriggerToken,
} from "../state/pet-preferences";
import { DEFAULT_PET_SCHEDULER_CONFIG } from "../runtime/pet-runtime-contract";
import { updateSuiteById } from "../state/pet-preferences-service-state";
import { PetPreferencesMutationConflictError, type PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import {
	MAX_PET_REPLY_BUBBLE_DURATION_SECONDS,
	MIN_PET_REPLY_BUBBLE_DURATION_SECONDS,
} from "../state/pet-preferences-types";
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
import {
	createSelectMenuController,
	syncSelectMenuFromSelect,
} from "./select-menu";
import { mountAiSettingsPanelInteractions } from "./ai-settings-panel";
import { syncConsoleMainScrolled } from "./console-main-scroll";
import { mountAiModelOverviewInteractions } from "./ai-settings-model-overview-interactions";
import { createActionWorkflowPreviewData } from "../playground/pet-action-workflow-preview";
import {
	ACTION_WORKFLOW_BEHAVIOR_EVENT,
	ACTION_WORKFLOW_DELETE_EVENT,
	ACTION_WORKFLOW_NAVIGATE_EVENT,
	ACTION_WORKFLOW_SCHEDULER_EVENT,
	ACTION_WORKFLOW_TRIGGER_EVENT,
	mountActionWorkflowWorkspace,
	type ActionWorkflowBehaviorUpdateDetail,
	type ActionWorkflowSchedulerUpdateDetail,
	type ActionWorkflowTriggerUpdateDetail,
} from "../playground/pet-playground-action-orchestration-workflow-demo";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormStage,
	ConsoleAiSettingsStateController,
} from "./ai-settings-state";
import { mountDividerPanelInteractions } from "./divider-panel";
import { mountGalleryPanelInteractions } from "./gallery-panel";
import {
	resolveActivePetSuite,
	type PetConsoleSection,
	type PetGallerySourceFilter,
	type PetGalleryUsageFilter,
} from "./panels";
import { mountSuitePanelInteractions } from "./suite-panel";
import { mountSuitePreviewMotion } from "./suite-preview-lifecycle";
import { createAppDataAssetGeometryResolver } from "../asset-store/pet-app-data-asset-geometry";
import { PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD } from "../asset-store/pet-asset-geometry";
import type {
	PetSuitePackageExporter,
	PetSuitePackageImporter,
} from "./suite-package-actions";
import { mountTraitsPanelInteractions } from "./traits-panel";
import { createDefaultBackupService } from "../backup/backup-service";
import { mountBackupPanelInteractions } from "./backup-panel";
import { mountAssistantSkillsPanelInteractions } from "./assistant-skills-panel";
import { createTauriSkillRegistryClient, type PetSkillRegistryClient } from "../skills/pet-skill-registry-client";
import type { AiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import { hasAddedAiChatModel } from "../ai/ai-first-run-setup";
import type { PetConsoleAiAuthStatusRunner } from "./ai-settings-wiring";
import type { GalleryDeleteRequest } from "./surface-state";
import type {
	AssistantSpaceAdminClient,
	SuiteSpaceProbeState,
} from "../assistant/assistant-space-client";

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
	advancedRootEventsController: AbortController | null;
	dividerPanelCleanup: (() => void) | null;
	traitsPanelCleanup: (() => void) | null;
	labCleanup: (() => void) | null;
	actionBlueprintCleanup: (() => void) | null;
	actionTemplatesCleanup: (() => void) | null;
	backupPanelCleanup: (() => void) | null;
	assistantSkillsCleanup: (() => void) | null;
}

export function createEmptyMountedConsoleSectionInteractions(): MountedConsoleSectionInteractions {
	return {
		aiRootEventsController: null,
		galleryRootEventsController: null,
		suiteRootEventsController: null,
		actionEditorPanelRootEventsController: null,
		advancedRootEventsController: null,
		dividerPanelCleanup: null,
		traitsPanelCleanup: null,
		labCleanup: null,
		actionBlueprintCleanup: null,
		actionTemplatesCleanup: null,
		backupPanelCleanup: null,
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
	mounted.advancedRootEventsController?.abort();
	mounted.dividerPanelCleanup?.();
	mounted.traitsPanelCleanup?.();
	mounted.labCleanup?.();
	mounted.actionBlueprintCleanup?.();
	mounted.actionTemplatesCleanup?.();
	mounted.backupPanelCleanup?.();
	mounted.assistantSkillsCleanup?.();

	mounted.aiRootEventsController = null;
	mounted.galleryRootEventsController = null;
	mounted.suiteRootEventsController = null;
	mounted.actionEditorPanelRootEventsController = null;
	mounted.advancedRootEventsController = null;
	mounted.dividerPanelCleanup = null;
	mounted.traitsPanelCleanup = null;
	mounted.labCleanup = null;
	mounted.actionBlueprintCleanup = null;
	mounted.actionTemplatesCleanup = null;
	mounted.backupPanelCleanup = null;
	mounted.assistantSkillsCleanup = null;
}

function hasTauriRuntime(): boolean {
	return typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);
}

export interface MountActiveConsoleSectionInteractionsOptions {
	root: HTMLElement;
	activeSection: PetConsoleSection;
	appearance: PetAppearanceConfig;
	appearanceConfig: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetRegistry?: InstalledAssetRegistry;
	appDataAssetStoreDriver?: AppDataAssetStoreDriver | null;
	memoryClient?: CompanionMemoryClient | null;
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
	aiAuthStatusRunner?: PetConsoleAiAuthStatusRunner;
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
	setAiAuthStatus: (configurationId: string, status: import("../ai/ai-auth-status").AiAuthStatusValue) => void;
	setIsTestingAiConnection: (isTestingAiConnection: boolean) => void;
	setIsDiscoveringAiModels: (isDiscoveringAiModels: boolean) => void;
	createGalleryCatalog: (
		preferencesSnapshot?: PetPreferences,
	) => ReturnType<typeof createActionEditorGalleryCatalog>;
	getOpenGalleryMenuId: () => string | null;
	setOpenGalleryMenuId: (menuId: string | null) => void;
	getGallerySourceFilter: () => PetGallerySourceFilter;
	setGallerySourceFilter: (filter: PetGallerySourceFilter) => void;
	getGallerySearchQuery: () => string;
	setGallerySearchQuery: (query: string) => void;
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
	getPendingDeleteSpaceProbe: () => SuiteSpaceProbeState | null;
	setPendingDeleteSpaceProbe: (probe: SuiteSpaceProbeState | null) => void;
	spaceAdminClient?: AssistantSpaceAdminClient;
	skillRegistryClient?: PetSkillRegistryClient | null;
	refreshSpaceManagement?: () => void;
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
	preferencesRepositoryService?: Pick<PetPreferencesRepositoryService, "getRevision" | "readSnapshot">;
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
	memoryClient,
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
	aiAuthStatusRunner,
	aiPersistenceFailure,
	aiFirstRunSetupRecordStore,
	aiFirstRunSetupView,
	setAiFirstRunSetupView,
	aiSettingsFormDraft,
	aiSettingsFormStage,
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
	setAiAuthStatus,
	setIsTestingAiConnection,
	setIsDiscoveringAiModels,
	createGalleryCatalog,
	getOpenGalleryMenuId,
	setOpenGalleryMenuId,
	getGallerySourceFilter,
	setGallerySourceFilter,
	getGallerySearchQuery,
	setGallerySearchQuery,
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
	getPendingDeleteSpaceProbe,
	setPendingDeleteSpaceProbe,
	spaceAdminClient,
	skillRegistryClient,
	refreshSpaceManagement,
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
			client: skillRegistryClient ?? (hasTauriRuntime() ? createTauriSkillRegistryClient() : null),
			toastController,
			getActiveSuiteId: () => {
				const preferences = getPreferences();
				return preferences.suiteLibrary.suites.find(
					(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
				)?.id;
			},
		});
	}

	if (activeSection === "advanced") {
		mounted.backupPanelCleanup = mountBackupPanelInteractions({
			root,
			service: createDefaultBackupService({
				preferencesPort: {
					readSnapshot: () => preferencesRepositoryService?.readSnapshot() ?? null,
					getRevision: () => preferencesRepositoryService?.getRevision() ?? null,
					replacePreferences: (next, options) =>
						preferencesService.replacePreferences(next, options),
					reload: async () => {
						await refreshPreferences();
					},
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
		// 点击区域划分是 app 级低频设置：入口留在高级页，校准在二级窗口里完成。
		let dividerIdlePreviewSrc = "";
		try {
			dividerIdlePreviewSrc = resolveAssetForSlot(appearanceConfig, "idle").src;
		} catch {
			// 取不到 idle 素材时窗口只显示分区，不阻断校准。
		}
		mounted.dividerPanelCleanup = mountDividerPanelInteractions({
			root,
			idlePreviewSrc: dividerIdlePreviewSrc,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			onSaved: () => {
				syncMarkup();
				root.querySelector<HTMLButtonElement>("[data-divider-open]")?.focus();
			},
			toastController,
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
		mounted.advancedRootEventsController = new AbortController();

		const replyBubbleDurationInput = root.querySelector<HTMLInputElement>(
			"[data-reply-bubble-duration]",
		);
		if (!replyBubbleDurationInput) {
			throw new Error("Console reply bubble duration control failed to mount");
		}
		replyBubbleDurationInput.addEventListener("change", () => {
			void (async () => {
				const nextDuration = replyBubbleDurationInput.valueAsNumber;
				if (
					!Number.isInteger(nextDuration) ||
					nextDuration < MIN_PET_REPLY_BUBBLE_DURATION_SECONDS ||
					nextDuration > MAX_PET_REPLY_BUBBLE_DURATION_SECONDS
				) {
					replyBubbleDurationInput.value = String(getPreferences().replyBubbleDurationSeconds);
					return;
				}

				replyBubbleDurationInput.disabled = true;
				let saveFailed = false;
				try {
					const outcome = await applyLocalPreferenceUpdate(() =>
						preferencesService.setReplyBubbleDurationSeconds(nextDuration),
					);
					saveFailed = outcome.status !== "committed" && outcome.status !== "unchanged";
				} catch {
					saveFailed = true;
				}

				if (!root.contains(replyBubbleDurationInput) || !replyBubbleDurationInput.isConnected) return;
				replyBubbleDurationInput.value = String(getPreferences().replyBubbleDurationSeconds);
				replyBubbleDurationInput.disabled = false;
				if (saveFailed) {
					toastController.show({
						title: "保存失败",
						message: "回复气泡时长未更改，请重试。",
					});
				}
			})();
		}, { signal: mounted.advancedRootEventsController.signal });

		// 主题选择只经 confirmed commit 生效，失败不乐观切换。
		// 原生 select 是隐藏状态代理；可见交互与可访问名称由共享紧凑菜单触发器承担。
		const themePreferenceMenu = root.querySelector<HTMLElement>(
			"[data-theme-preference-menu]",
		);
		const themePreferenceSelect = root.querySelector<HTMLSelectElement>(
			"[data-theme-preference-select]",
		);
		if (!themePreferenceMenu || !themePreferenceSelect) {
			throw new Error("Console advanced controls failed to mount");
		}

		const themeSelectMenuController = createSelectMenuController({
			menus: [themePreferenceMenu],
			signal: mounted.advancedRootEventsController.signal,
			dismissOnOutsidePointerDown: true,
			dismissOnScroll: true,
		});
		themeSelectMenuController.mountSelectMenu({
			menu: themePreferenceMenu,
			select: themePreferenceSelect,
		});
		const syncThemePreferenceMenu = (): void =>
			syncSelectMenuFromSelect({
				menu: themePreferenceMenu,
				select: themePreferenceSelect,
			});

		themePreferenceSelect.addEventListener("change", () => {
			void (async () => {
				const nextThemePreference = themePreferenceSelect.value;
				if (nextThemePreference !== "light" && nextThemePreference !== "dark") {
					themePreferenceSelect.value = getPreferences().themePreference;
					syncThemePreferenceMenu();
					return;
				}

				// pending 期间禁用，避免并行选择造成值错序。
				themePreferenceSelect.disabled = true;
				syncThemePreferenceMenu();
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
				// 可见焦点落点是菜单触发器，不是隐藏代理。
				const themePreferenceTrigger = root.querySelector<HTMLButtonElement>(
					"[data-theme-preference-menu] [data-select-menu-trigger]",
				);
				const shouldRestoreFocus =
					document.activeElement === themePreferenceTrigger ||
					document.activeElement === document.body;
				themePreferenceSelect.value = getPreferences().themePreference;
				themePreferenceSelect.disabled = false;
				syncThemePreferenceMenu();
				if (shouldRestoreFocus) themePreferenceTrigger?.focus();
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
			memoryClient,
			installedAssetRegistry,
		});
	}

	if (activeSection === "ai") {
		mounted.aiRootEventsController = new AbortController();
		// AI 页头是滚动固定的：主滚动域滚动后给页头补一条底边，让滑到页头下方的卡片行
		// 明确落在页头下面，而不是和页头里的「添加模型」读成重复操作。
		const mainScrollHost = root.querySelector<HTMLElement>("[data-console-main-scroll]");
		if (mainScrollHost) {
			const syncMainScrolled = (): void => syncConsoleMainScrolled(mainScrollHost);
			mainScrollHost.addEventListener("scroll", syncMainScrolled, {
				passive: true,
				signal: mounted.aiRootEventsController.signal,
			});
			syncMainScrolled();
		}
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
				aiAuthStatusRunner: aiAuthStatusRunner!,
				initialAiSettingsFormDraft: aiSettingsFormDraft,
				initialAiSettingsFormStage: aiSettingsFormStage,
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
				setAiAuthStatus,
				setIsTestingAiConnection,
				setIsDiscoveringAiModels,
				syncMarkup,
				toastController,
			});
			mountAiModelOverviewInteractions({ root, signal: mounted.aiRootEventsController.signal,
				syncMarkup, toastController, aiSettingsStore, setAiSettingsPage, setAiModelSearchQuery, setAiModelServiceFilter, setAiModelConfigurationFilter });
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
			preferencesRepositoryService,
			applyLocalPreferenceUpdate,
			getPreferences,
			getOpenSuiteMenuId,
			setOpenSuiteMenuId,
			getPendingDeleteSuiteId,
			setPendingDeleteSuiteId,
			getPendingDeleteSpaceProbe,
			setPendingDeleteSpaceProbe,
			spaceAdminClient,
			refreshSpaceManagement,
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
			shouldOfferAiSetup: () => !hasAddedAiChatModel(aiSettingsStore),
			installedAssetRegistry,
			appDataAssetStoreDriver,
		});
		const geometryResolver = createAppDataAssetGeometryResolver(appDataAssetStoreDriver);
		const previewMetadataBySrc = new Map(
			Object.values(installedAssetRegistry ?? {}).map((entry) => [entry.src, entry.geometryMetadata]),
		);
		mountSuitePreviewMotion({
			root,
			signal: mounted.suiteRootEventsController.signal,
			performancePowerMode: getPreferences().performancePowerMode,
			idleAnimationPolicy: getPerformanceProfile().idleAnimation,
			resolveGeometry: (imageUrl, stageBaseSize) => geometryResolver.resolve({
				imageUrl,
				stageBaseSize,
				alphaThreshold: PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
				metadata: previewMetadataBySrc.get(imageUrl),
			}),
		});
	}

	if (activeSection === "gallery") {
		const galleryPanel = root.querySelector<HTMLElement>(
			'[data-console-panel="gallery"]',
		);
		const galleryUploadInput = root.querySelector<HTMLInputElement>(
			"[data-gallery-upload]",
		);
		const galleryUploadTriggers = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-gallery-upload-trigger]"),
		);
		const gallerySearchInput = root.querySelector<HTMLInputElement>(
			"[data-gallery-search]",
		);
		const sourceFilterSelect = root.querySelector<HTMLSelectElement>(
			"[data-gallery-source-filter]",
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
		const pageActions = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-gallery-pagination-page]"),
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
			uploadTriggers: galleryUploadTriggers,
			searchInput: gallerySearchInput,
			sourceFilterSelect,
			menuTriggers,
			menus,
			menuActions,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			createGalleryCatalog,
			getOpenGalleryMenuId,
			setOpenGalleryMenuId,
			getGallerySourceFilter,
			setGallerySourceFilter,
			getGallerySearchQuery,
			setGallerySearchQuery,
			usageFilterSelect,
			previousPageAction,
			nextPageAction,
			pageActions,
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
						...(detail.kind === 'display'
							? {
									name: detail.patch.name?.trim() || created.name,
									...(detail.patch.description !== undefined
										? { description: detail.patch.description.trim() }
										: {}),
								}
								: {}),
						...(durationMs !== undefined ? { durationMs } : {}),
						...(detail.patch.selectedAppliedActionId !== undefined
							? { selectedAppliedActionId: detail.patch.selectedAppliedActionId }
							: {}),
					}));
				} else if (suiteActionGroup && detail.kind === 'display') {
					const nextActionGroups = (currentSuite.actionGroups ?? []).map((group) =>
						group.id === detail.actionGroupId
							? {
									...group,
									...(detail.patch.name?.trim() ? { name: detail.patch.name.trim() } : {}),
									...(detail.patch.description !== undefined
										? { description: detail.patch.description.trim() }
										: {}),
								}
							: group,
					);
					void applyLocalPreferenceUpdate(() =>
						preferencesService.submitPlan({
							kind: 'suite-field',
							targetSuiteId: currentSuite.id,
							fingerprintSource: { operation: 'set-action-group-display', actionGroupId: detail.actionGroupId },
							recompute(current) {
								return updateSuiteById(current, currentSuite.id, { actionGroups: nextActionGroups });
							},
						}),
					).then((outcome) => {
						if (detail.phase !== 'commit') return;
						if (outcome.status === 'committed' || outcome.status === 'unchanged') {
							syncMarkup();
							toastController.show({ title: '动作组资料已保存', message: detail.patch.name ?? detail.actionName, tone: 'success' });
						}
					});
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
				void applyLocalPreferenceUpdate(() =>
					preferencesService.submitPlan({
						kind: "suite-field",
						targetSuiteId,
						fingerprintSource: {
							operation: "set-trigger-bindings",
							previousToken: detail.previousToken ?? null,
							nextToken: detail.nextToken ?? null,
							nextActionGroupId: detail.nextActionGroupId,
						},
						recompute(current) {
							const suite = current.suiteLibrary.suites.find(
								(candidate) => candidate.id === targetSuiteId,
							);
							if (!suite) {
								throw new PetPreferencesMutationConflictError("target-suite-missing");
							}
							const nextTriggerBindings = {
								...(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
							};
							if (detail.previousToken) {
								nextTriggerBindings[detail.previousToken] = null;
							}
							if (detail.nextToken) {
								nextTriggerBindings[detail.nextToken] = detail.nextActionGroupId;
							}
							return updateSuiteById(current, targetSuiteId, {
								triggerBindings: nextTriggerBindings,
							});
						},
					}),
				).then((outcome) => {
					if (outcome.status === "committed" || outcome.status === "unchanged") {
						syncMarkup();
						toastController.show({
							title: "触发映射已保存",
							message: detail.nextToken === null ? "触发映射已解除" : detail.label,
							tone: "success",
						});
					} else {
						toastController.show({
							title: "保存失败",
							message: "触发映射未更改，请重试。",
						});
					}
				});
			};
			const restoreActivityFrequencyControl = (): void => {
				const currentConfig = getPreferences().schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG;
				const slider = blueprintRoot.querySelector<HTMLInputElement>("[data-action-workflow-frequency-slider]");
				const value = blueprintRoot.querySelector<HTMLOutputElement>("[data-action-workflow-frequency-value]");
				if (!slider || !value) return;
				slider.value = String(Math.round((MAX_IDLE_REST_DELAY_MS - currentConfig.freeActivityDelayMs) / 1_000));
				const delayLabel = `${Math.round(currentConfig.freeActivityDelayMs / 1_000)} 秒`;
				value.value = delayLabel;
				slider.setAttribute("aria-valuetext", `静息约 ${delayLabel}后开始自由活动`);
			};
			const handleSchedulerUpdate = (event: Event): void => {
				const detail = (event as CustomEvent<ActionWorkflowSchedulerUpdateDetail>).detail;
				if (!detail || !Number.isFinite(detail.freeActivityDelayMs)) return;
				const currentConfig = getPreferences().schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG;
				const freeActivityDelayMs = clampIdleRestDelayMs(detail.freeActivityDelayMs);
				void applyLocalPreferenceUpdate(() => preferencesService.setSchedulerConfig({
					...currentConfig,
					freeActivityDelayMs,
				})).then((outcome) => {
					if (outcome.status === "committed" || outcome.status === "unchanged") {
						toastController.show({
							title: "自由活动频率已保存",
							message: `静息约 ${Math.round(freeActivityDelayMs / 1_000)} 秒后开始活动`,
							tone: "success",
						});
						return;
					}
					restoreActivityFrequencyControl();
					toastController.show({ title: "保存失败", message: "自由活动频率未更改，请重试。" });
				}).catch(() => {
					restoreActivityFrequencyControl();
					toastController.show({ title: "保存失败", message: "自由活动频率未更改，请重试。" });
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
			blueprintRoot.addEventListener(ACTION_WORKFLOW_SCHEDULER_EVENT, handleSchedulerUpdate);
			const previousCleanup = mounted.actionBlueprintCleanup;
			mounted.actionBlueprintCleanup = () => {
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_NAVIGATE_EVENT, handleNavigate);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_DELETE_EVENT, handleDelete);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_BEHAVIOR_EVENT, handleBehaviorUpdate);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_TRIGGER_EVENT, handleTriggerUpdate);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_SCHEDULER_EVENT, handleSchedulerUpdate);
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
