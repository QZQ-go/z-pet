import { getCurrentWindow } from "@tauri-apps/api/window";
import { getConsoleGalleryPreferences } from "./preferences-projection";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import type { PetDiscovery } from "./pet-discovery";
import type { CompanionMemoryClient } from "../assistant/companion-memory";
import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type { AiModelCatalogRunner } from "../ai/ai-tauri-model-catalog-runner";
import type { AiSettingsSnapshot, AiSettingsStore } from "../ai/ai-settings-store";
import { resolveAssetForSlot, type PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import type { PetConsoleToastController } from "./pet-console-toast";
import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	projectPetSuitePolicy,
	clampRestDurationMs,
	type PetPreferences,
	type PetTriggerToken,
} from "../state/pet-preferences";
import { updateSuiteById } from "../state/pet-preferences-service-state";
import { resolveSuiteIdleMotionStyle } from "../state/pet-builtin-idle-motion";
import { mountBlueprintActionText } from "./blueprint-action-text";
import { PetPreferencesMutationConflictError, type PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import {
	MAX_PET_REPLY_BUBBLE_DURATION_SECONDS,
	MIN_PET_REPLY_BUBBLE_DURATION_SECONDS,
} from "../state/pet-preferences-types";
import type { ActionEditorOncePreviewLifecycleController } from "./action-editor";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import {
	DEFAULT_PET_SPEECH_POSE_FREQUENCY,
	isSamePetSpeechPoseConfig,
	PET_SPEECH_POSE_FREQUENCY_LABELS,
	type PetSpeechPoseConfig,
} from "../suite/pet-speech-pose";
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
import { createActionWorkflowPreviewData } from "../action-authoring/pet-action-workflow-preview";
import { resolvePetScaleForScreen } from "../pet-app/layout";
import { isFirstMeetingPet, requestFirstMeetingReplay } from "../shell/pet-first-meeting";
import { tauriPetVisibilityReasonController } from "../shell/pet-visibility-reason";
import {
	ACTION_WORKFLOW_BEHAVIOR_EVENT,
	ACTION_WORKFLOW_DELETE_EVENT,
	ACTION_WORKFLOW_NAVIGATE_EVENT,
	ACTION_WORKFLOW_SPEECH_POSE_EVENT,
	ACTION_WORKFLOW_TRIGGER_EVENT,
	mountActionWorkflowWorkspace,
	type ActionWorkflowBehaviorUpdateDetail,
	type ActionWorkflowSpeechPoseUpdateDetail,
	type ActionWorkflowTriggerUpdateDetail,
} from "../action-authoring/action-workflow-workspace";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormStage,
	ConsoleAiSettingsStateController,
} from "./ai-settings-state";
import { mountDividerPanelInteractions } from "./divider-panel";
import { mountGalleryPanelInteractions } from "./gallery-panel";
import { resolveActivePetSuite } from "./panels";
import type { PetConsoleSection } from "./section-contract";
import type { PetGalleryMediaFilter, PetGallerySourceFilter, PetGalleryUsageFilter } from "./gallery-contract";
import type { ActionEditorBlueprintSelection } from "./action-editor-assets-state";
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
import { mountConsoleShortcutSettings } from "./shortcut-settings";
import { mountPetInteractionSettings } from "./pet-interaction-settings";
import { mountBackupPanelInteractions } from "./backup-panel";
import { mountAssistantSkillsPanelInteractions } from "./assistant-skills-panel";
import { createTauriSkillRegistryClient, type PetSkillRegistryClient } from "../skills/pet-skill-registry-client";
import type { AiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import { hasAddedAiChatModel } from "../ai/ai-first-run-setup";
import type { GalleryDeleteRequest } from "./gallery-contract";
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
	generalRootEventsController: AbortController | null;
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
		generalRootEventsController: null,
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
	mounted.generalRootEventsController?.abort();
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
	mounted.generalRootEventsController = null;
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

/**
 * ZP-2026-0229：蓝图说话池控件得到的下一份套组 `speechPose`。成员变更加入 / 移除候选
 * 并沿用当前频率；移除最后一个成员后保留空列表，那是用户显式解除说话，与从未配置不同。
 * 频率变更只在已有配置时生效。返回同一引用表示无需提交。
 */
export function resolveNextSpeechPose(
	current: PetSpeechPoseConfig | undefined,
	detail: ActionWorkflowSpeechPoseUpdateDetail,
): PetSpeechPoseConfig | undefined {
	if (detail.frequency !== undefined) {
		if (!current) return current;
		return isSamePetSpeechPoseConfig(current, { ...current, frequency: detail.frequency })
			? current
			: { ...current, frequency: detail.frequency };
	}
	const actionGroupId = detail.actionGroupId;
	if (!actionGroupId) return current;
	const currentIds = current?.actionGroupIds ?? [];
	const actionGroupIds = detail.member
		? [...currentIds, actionGroupId].filter((id, index, ids) => ids.indexOf(id) === index)
		: currentIds.filter((id) => id !== actionGroupId);
	const next: PetSpeechPoseConfig = {
		version: 1,
		actionGroupIds,
		frequency: current?.frequency ?? DEFAULT_PET_SPEECH_POSE_FREQUENCY,
	};
	return isSamePetSpeechPoseConfig(current, next) ? current : next;
}

/** 成员变更的 toast 文案：频率显示选项标签，成员显示加入 / 退出说话池。 */
export function describeSpeechPoseUpdate(detail: ActionWorkflowSpeechPoseUpdateDetail): string {
	if (detail.frequency !== undefined) return PET_SPEECH_POSE_FREQUENCY_LABELS[detail.frequency];
	return detail.member ? "已加入快捷回复说话池" : "已退出快捷回复说话池";
}

export interface MountActiveConsoleSectionInteractionsOptions {
	root: HTMLElement;
	activeSection: PetConsoleSection;
	appearance: PetAppearanceConfig;
	appearanceConfig: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetRegistry?: InstalledAssetRegistry;
	installedAssetStoreIndex?: InstalledAssetStoreIndex;
	appDataAssetStoreDriver?: AppDataAssetStoreDriver | null;
	memoryClient?: CompanionMemoryClient | null;
	preferencesService: PetPreferencesOperations;
	duringLocalPreferenceWrite: <T>(update: () => Promise<T>) => Promise<T>;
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
	aiModelCatalogLoader?: AiModelCatalogRunner;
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
	setGalleryMediaFilter: (filter: PetGalleryMediaFilter) => void;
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
	petDiscovery: PetDiscovery;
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
	installedAssetStoreIndex,
	appDataAssetStoreDriver,
	memoryClient,
	preferencesService,
	duringLocalPreferenceWrite,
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
	aiModelCatalogLoader,
	aiPersistenceFailure,
	aiFirstRunSetupRecordStore,
	aiFirstRunSetupView,
	setAiFirstRunSetupView,
	aiSettingsFormDraft,
	aiSettingsFormStage,
	aiSettingsEditingModelId,
	pendingAiModelTest,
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
	setGalleryMediaFilter,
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
	petDiscovery,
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
	const { suiteLibrary } = getPreferences();
	const { canEdit } = projectPetSuitePolicy(resolveActivePetSuite(suiteLibrary), suiteLibrary);
	function navigateToBlueprint(selection?: ActionEditorBlueprintSelection): void {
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
		if (selection) {
			root.querySelector<HTMLElement>('[data-action-workflow-node][aria-pressed="true"]')?.focus({ preventScroll: true });
		}
	}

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

	if (activeSection === "general") {
		mounted.generalRootEventsController = new AbortController();
		const signal = mounted.generalRootEventsController.signal;
		const replayButton = root.querySelector<HTMLButtonElement>("[data-first-meeting-replay]");
		replayButton?.addEventListener("click", async () => {
			if (replayButton.getAttribute("aria-busy") === "true") return;
			const showUnavailable = (message: string) => {
				if (!signal.aborted) toastController.show({ title: "暂时无法重看", message });
			};
			if (!isFirstMeetingPet(getPreferences())) {
				showUnavailable("请先切回内置小 Z。");
				return;
			}
			const native = hasTauriRuntime();
			let started = false;
			replayButton.setAttribute("aria-busy", "true");
			try {
				if (native) {
					const presence = await tauriPetVisibilityReasonController.readPresenceSnapshot();
					if (signal.aborted) return;
					if (!isFirstMeetingPet(getPreferences())) {
						showUnavailable("请先切回内置小 Z。");
						return;
					}
					if (presence.chatWindowOpen) {
						showUnavailable("请先收起聊天窗口。");
						return;
					}
					if (presence.activePresence !== "desktop" || presence.visibilityReason !== "visible" || presence.mainWindowVisible !== true) {
						showUnavailable("请先显示桌面上的小 Z。");
						return;
					}
				}
				started = await requestFirstMeetingReplay(signal);
				if (signal.aborted) return;
				if (!started) {
					showUnavailable("请等小 Z 空闲后再试。");
					return;
				}
				if (native) await getCurrentWindow().close();
			} catch {
				if (signal.aborted) return;
				if (started) {
					toastController.show({ title: "无法关闭控制台", message: "请手动关闭控制台，回到桌面查看小 Z。" });
				} else {
					showUnavailable("无法连接桌宠，请稍后重试。");
				}
			} finally {
				replayButton.removeAttribute("aria-busy");
			}
		}, { signal });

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
		}, { signal: mounted.generalRootEventsController.signal });

		// 主题选择只经 confirmed commit 生效，失败不乐观切换。
		// 原生 select 是隐藏状态代理；可见交互与可访问名称由共享紧凑菜单触发器承担。
		const themePreferenceMenu = root.querySelector<HTMLElement>(
			"[data-theme-preference-menu]",
		);
		const themePreferenceSelect = root.querySelector<HTMLSelectElement>(
			"[data-theme-preference-select]",
		);
		if (!themePreferenceMenu || !themePreferenceSelect) {
			throw new Error("Console general controls failed to mount");
		}

		const themeSelectMenuController = createSelectMenuController({
			menus: [themePreferenceMenu],
			signal: mounted.generalRootEventsController.signal,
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

		const interval = root.querySelector<HTMLInputElement>("[data-free-activity-interval]")!;
		const intervalValue = root.querySelector<HTMLOutputElement>("[data-free-activity-interval-value]")!;
		const intervalStatus = root.querySelector<HTMLElement>("[data-free-activity-interval-status]")!;
		const syncInterval = (): void => {
			const text = `${interval.value} 秒`;
			intervalValue.value = text;
			interval.setAttribute("aria-valuetext", text);
		};
		interval.addEventListener("input", syncInterval, { signal });
		interval.addEventListener("change", async () => {
			if (interval.disabled) return;
			interval.disabled = true;
			intervalStatus.textContent = "";
			try {
				const result = await applyLocalPreferenceUpdate(() =>
					preferencesService.setFreeActivityIntervalSeconds(interval.valueAsNumber),
				);
				if (!signal.aborted && result.status !== "committed" && result.status !== "unchanged") {
					intervalStatus.textContent = "保存失败，请重试。";
				}
			} catch {
				if (!signal.aborted) intervalStatus.textContent = "保存失败，请重试。";
			} finally {
				if (!signal.aborted) {
					interval.disabled = false;
					interval.value = String(getPreferences().freeActivityIntervalSeconds);
					syncInterval();
				}
			}
		}, { signal });
		mountPetInteractionSettings({
			root, signal, getPreferences,
			save: (suiteId, key, enabled) => applyLocalPreferenceUpdate(() => key === "actionLinesEnabled"
				? preferencesService.setActionLinesEnabled(enabled)
				: preferencesService.setPetInteraction(suiteId, key, enabled)),
			saveActivityLineChance: (chance) => applyLocalPreferenceUpdate(() => preferencesService.setFreeActivityLineChancePercent(chance)),
			onError: () => toastController.show({ title: "保存失败", message: "桌宠互动设置未更改，请重试。" }),
		});
		mountConsoleShortcutSettings({
			root,
			signal,
			native: hasTauriRuntime(),
			getPreferences,
			duringLocalPreferenceWrite,
			refreshPreferences,
			savePreviewShortcuts: (shortcuts) => applyLocalPreferenceUpdate(() => preferencesService.setGlobalShortcuts(shortcuts)),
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
				aiModelCatalogLoader,
				initialAiSettingsFormDraft: aiSettingsFormDraft,
				initialAiSettingsFormStage: aiSettingsFormStage,
				initialAiSettingsEditingModelId: aiSettingsEditingModelId ?? null,
				initialPendingAiModelTest: pendingAiModelTest ?? null,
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
				syncMarkup, toastController, aiSettingsStore, setAiSettingsPage, setAiModelSearchQuery, setAiModelServiceFilter, setAiModelConfigurationFilter });
		}
	}

	if (activeSection === "suite") {
		const suitePanel = root.querySelector<HTMLElement>(
			'[data-console-panel="suite"]',
		);
		const importAction = root.querySelector<HTMLButtonElement>(
			"[data-suite-import]",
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

		if (!suitePanel || !importAction) {
			throw new Error("Console pet suite controls failed to mount");
		}

		mounted.suiteRootEventsController = new AbortController();
		mountSuitePanelInteractions({
			root,
			signal: mounted.suiteRootEventsController.signal,
			importAction,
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
			petDiscovery,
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
			installedAssetRegistry,
			installedAssetStoreIndex,
			autoplay: getPerformanceProfile().powerMode !== "low-power",
			setGalleryMediaFilter,
			navigateToBlueprint,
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
			createActionWorkflowPreviewData(activeSuite, installedAssetRegistry, getPerformanceProfile(), {
				petScale: resolvePetScaleForScreen(getPreferences().petScale, window.screen).effectivePetScale,
				idleMotionStyle: resolveSuiteIdleMotionStyle(activeSuite, getPreferences()),
			}),
			actionEditorPanelState.blueprintWorkspaceState,
			{ behaviorEditable: canEdit, showActivitySettings: true, showClipTimeline: true },
		);
		const blueprintRoot = root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]");
		if (blueprintRoot) {
			const persistBlueprintCreatedActionGroup = createPersistCreatedActionGroup({
				applyLocalPreferenceUpdate,
				getPreferences,
				preferencesService,
			});
			const handleNavigate = (event: Event): void => {
				const detail = (event as CustomEvent<{ section: "general" | "assets" | "action-editor" | "action-create" | "action-templates"; actionGroupId?: string; templateId?: string | null; stateGroupId?: string; triggerToken?: string }>).detail;
				if (!detail) return;
				if (detail.section === "general") {
					setActiveSection("general");
					syncMarkup();
					root.querySelector<HTMLInputElement>("[data-free-activity-interval]")?.focus();
					return;
				}
				if (!canEdit && detail.section !== "action-templates") return;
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
			// 说话池与触发映射一样按蓝图正在编辑的套组保存；说话是套组字段，不走 triggerBindings。
			const handleSpeechPoseUpdate = (event: Event): void => {
				const detail = (event as CustomEvent<ActionWorkflowSpeechPoseUpdateDetail>).detail;
				if (!detail) return;
				const targetSuiteId = getPreferences().suiteLibrary.activeSuiteId;
				void applyLocalPreferenceUpdate(() =>
					preferencesService.submitPlan({
						kind: "suite-field",
						targetSuiteId,
						fingerprintSource: {
							operation: "set-speech-pose",
							actionGroupId: detail.actionGroupId ?? null,
							member: detail.member ?? null,
							frequency: detail.frequency ?? null,
						},
						recompute(current) {
							const suite = current.suiteLibrary.suites.find(
								(candidate) => candidate.id === targetSuiteId,
							);
							if (!suite) {
								throw new PetPreferencesMutationConflictError("target-suite-missing");
							}
							const nextSpeechPose = resolveNextSpeechPose(suite.speechPose, detail);
							if (nextSpeechPose === undefined || nextSpeechPose === suite.speechPose) {
								return current;
							}
							return updateSuiteById(current, targetSuiteId, {
								speechPose: nextSpeechPose,
							});
						},
					}),
				).then((outcome) => {
					// 菜单已先显示新频率。无论写入结果，都从最后确认的套组重绘并恢复当前控件。
					const focused = blueprintRoot.contains(document.activeElement) ? document.activeElement : null;
					const focusSelector = focused?.closest("[data-action-workflow-speech-pose-frequency-menu]")
						? "[data-action-workflow-speech-pose-frequency-menu] [data-select-menu-trigger]"
						: focused?.matches("[data-action-workflow-speech-pool]") ? "[data-action-workflow-speech-pool]" : null;
					syncMarkup();
					if (focusSelector) root.querySelector<HTMLButtonElement>(focusSelector)?.focus({ preventScroll: true });
					if (outcome.status === "committed" || outcome.status === "unchanged") {
						// 无变化（例如没有配置时改频率）不报成功，避免把 no-op 说成已保存。
						if (outcome.status === "committed") {
							toastController.show({
								title: "说话姿态已保存",
								message: describeSpeechPoseUpdate(detail),
								tone: "success",
							});
						}
					} else {
						toastController.show({
							title: "保存失败",
							message: "说话姿态未更改，请重试。",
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
			const cleanupText = mountBlueprintActionText({
				root, blueprintRoot, activeSuite, canEdit, installedAssetRegistry, installedAssetStoreIndex, appDataAssetStoreDriver,
				getPerformanceProfile, createGalleryCatalog, preferencesService, preferencesRepositoryService,
				applyLocalPreferenceUpdate, getPreferences, syncMarkup, toastController,
			});
			if (canEdit) {
				blueprintRoot.addEventListener(ACTION_WORKFLOW_DELETE_EVENT, handleDelete);
				blueprintRoot.addEventListener(ACTION_WORKFLOW_BEHAVIOR_EVENT, handleBehaviorUpdate);
				blueprintRoot.addEventListener(ACTION_WORKFLOW_TRIGGER_EVENT, handleTriggerUpdate);
				blueprintRoot.addEventListener(ACTION_WORKFLOW_SPEECH_POSE_EVENT, handleSpeechPoseUpdate);
			}
			const previousCleanup = mounted.actionBlueprintCleanup;
			mounted.actionBlueprintCleanup = () => {
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_NAVIGATE_EVENT, handleNavigate);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_DELETE_EVENT, handleDelete);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_BEHAVIOR_EVENT, handleBehaviorUpdate);
				cleanupText();
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_TRIGGER_EVENT, handleTriggerUpdate);
				blueprintRoot.removeEventListener(ACTION_WORKFLOW_SPEECH_POSE_EVENT, handleSpeechPoseUpdate);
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
						{ idleMotionStyle: resolveSuiteIdleMotionStyle(activeSuite, getPreferences()) },
					),
					initialTemplateId: actionTemplateState.initialTemplateId,
					initialActionGroupId: actionTemplateState.initialActionGroupId,
					initialViewMode: actionTemplateState.viewMode,
					initialStateFilter: actionTemplateState.stateFilter,
					getGalleryCatalog: () => createGalleryCatalog(getPreferences()),
					getGalleryPreferences: () => getConsoleGalleryPreferences(getPreferences()),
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

	if (canEdit && (
		activeSection === "assets" ||
		activeSection === "action-editor" ||
		activeSection === "action-create" ||
		(activeSection === "blueprint" &&
			actionEditorPanelState.activeAssetsPage === "material-manager" &&
			Boolean(actionEditorPanelState.activeMaterialManagerActionGroupId))
	)) {
		mounted.actionEditorPanelRootEventsController = new AbortController();
		mountActionEditorPanelInteractions({
			root,
			signal: mounted.actionEditorPanelRootEventsController.signal,
			state: actionEditorPanelState,
			navigateToBlueprint,
			navigateToActionEditor: () => {
				setActiveSection("action-editor");
				actionEditorPanelState.activeAssetsPage = "advanced-editor";
				syncMarkup();
			},
			appearance,
			getAppearanceConfig: () => appearanceConfig,
			getPerformanceProfile,
			installedAssetRegistry,
			installedAssetStoreIndex,
			appDataAssetStoreDriver,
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
