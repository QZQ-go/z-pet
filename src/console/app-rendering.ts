import { projectPetSuitePolicy } from "../state/pet-preferences";
import type { PetTouchBouncePreferences } from "../runtime/pet-runtime-contract";
import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import { renderAiSettingsIcon } from "./ai-settings-model-overview";
import packageMetadata from "../../package.json";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type {
	AiModelSelection,
	AiSettingsConfiguration,
	AiTitleTaskModelConfig,
} from "../ai/ai-settings-store";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormMode,
	ConsoleAiSettingsFormStage,
	ConsoleAiSettingsPage,
	ConsoleAiFirstRunSetupView,
} from "./ai-settings-state";
import {
	createDesktopPetActionEditorModel,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorSuiteActionGroupInput,
	type PetActionGroupSetting,
} from "../suite/pet-action-editor-model";
import {
	type PetAppearanceConfig,
	type PetVisualSlot,
} from "../asset-store/pet-appearance";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import { collectGalleryAssetUsage } from "../state/pet-gallery-usage";
import type {
	PetActionGroupMaterialPool,
	PetPreferences,
	PetSuite,
	PetSuiteLibrary,
	PetThemePreference,
} from "../state/pet-preferences";
import {
	MAX_PET_REPLY_BUBBLE_DURATION_SECONDS,
	MIN_PET_REPLY_BUBBLE_DURATION_SECONDS,
	MIN_FREE_ACTIVITY_INTERVAL_SECONDS,
	MAX_FREE_ACTIVITY_INTERVAL_SECONDS,
	type PetGlobalShortcuts,
} from "../state/pet-preferences-types";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { PetTriggerBindings } from "../state/pet-trigger-bindings";
import { resolveSuiteIdleMotionStyle } from "../state/pet-builtin-idle-motion";
import type { PetIdleMotionStyle } from "../runtime/pet-idle-motion-style";
import { createPetPerformanceProfile, type PetPerformanceProfile, type PetPerformancePowerMode } from "../runtime/pet-performance-profile";
import { resolvePlatformOs } from "../pet-app/runtime-environment";
import { createActionWorkflowPreviewData } from "../action-authoring/pet-action-workflow-preview";
import { renderActionWorkflowWorkspace } from "../action-authoring/action-workflow-workspace";
import type { ActionWorkflowWorkspaceState } from "../action-authoring/action-workflow-workspace";
import {
	renderActionEditorActionCardList,
	renderActionEditorAdvancedWorkspace,
	renderActionEditorMaterialPoolPage,
	renderActionEditorMaterialPoolSecondaryWindow,
	renderActionEditorPickerPage,
	renderActionEditorPickerSecondaryWindow,
	renderCustomActionGroupForm,
	renderCustomActionGroupImagePickerPage,
	type CustomActionGroupDraft,
	type PetActionEditorActionGroupFilter,
} from "./action-editor";
import type { PetActionEditorAssetsPage } from "./action-editor-panel";
import type { ActionTemplatePanelState } from "./action-editor-assets-state";
import { renderSpaceManagementWindow, type ConsoleSpaceManagementSnapshot } from "./space-management";
import type { SuiteSpaceProbeState } from "../assistant/assistant-space-client";
import { renderActionTemplatesPage } from "./action-templates-page";
import { createActionTemplatesViewModel } from "./action-templates-view-model";
import { createActionEditorPickerCatalog, createGalleryPanelCatalog } from "./action-editor-gallery-catalog-adapter";
import {
	APP_UPDATE_ACTION_ATTRIBUTES,
	describeAppUpdateSettings,
} from "./app-update-settings";
import { renderAiPersistenceFailureSurface, renderAiSettingsPanel } from "./ai-settings";
import { renderAssistantSkillsHeaderStatus, renderAssistantSkillsPanel } from "./assistant-skills-panel";
import { renderBackupSettingsGroup } from "./backup-panel";
import { renderDividerSettingsGroup } from "./divider-panel";
import {
	createSuiteScopedGalleryItems,
	createSystemGalleryItems,
	renderConsoleSidebar,
	renderGalleryPanel,
	renderPetSuitePanel,
	renderSuiteDeleteConfirmation,
	resolveActivePetSuite,
} from "./panels";
import { getPetConsoleSectionMeta, type PetConsoleSection } from "./section-contract";
import type {
	GalleryDeleteRequest,
	PetGalleryMediaFilter,
	PetGallerySourceFilter,
	PetGalleryUsageFilter,
} from "./gallery-contract";
import {
	renderPetTraitsPanel,
	renderPetTraitsHeaderStatus,
	type PetTraitsDraft,
} from "./persona";
import { escapeHtml } from "./rendering";
import { renderSelectMenu } from "./select-menu";
import { renderShortcutSettingsRows } from "./shortcut-settings";
import { renderPetInteractionSettings } from "./pet-interaction-settings";
import { desktopPetSettings } from "../state/pet-interaction-settings";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import { renderConsoleWorkspaceHeaderAction } from "./workspace-header-actions";

import { renderConsoleWindowToolbar, type ConsoleWindowShellSnapshot } from "./window-shell";
import type { AppUpdateSnapshot } from "../update/app-update-service";

export interface RenderConsoleMarkupOptions {
	windowShell?: ConsoleWindowShellSnapshot;
	petScale?: number;
	dividerPercent: number;
	touchBounce: PetTouchBouncePreferences;
	performancePowerMode: PetPerformancePowerMode;
	themePreference: PetThemePreference;
	replyBubbleDurationSeconds: number;
	freeActivityIntervalSeconds: number;
	interactionSettings?: ReturnType<typeof desktopPetSettings>;
	globalShortcuts: PetGlobalShortcuts;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<
		Record<PetVisualSlot, PetActionGroupSetting>
	>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	actionTemplates?: import("../runtime/pet-action-template-registry").PetActionTemplateDefinitionV1[];
	createdActionGroups: PetActionEditorCreatedActionGroupInput[];
	actionGroupMaterialPools?: PetActionGroupMaterialPool[];
	removedActionEditorActionGroupIds: string[];
	triggerBindings: PetTriggerBindings;
	activeSection: PetConsoleSection;
	returnToBlueprint: boolean;
	blueprintWorkspaceState: ActionWorkflowWorkspaceState;
	actionTemplateState: ActionTemplatePanelState;
	openGalleryMenuId: string | null;
	galleryMediaFilter: PetGalleryMediaFilter;
	gallerySourceFilter: PetGallerySourceFilter;
	gallerySearchQuery: string;
	galleryUsageFilter: PetGalleryUsageFilter;
	galleryPage: number;
	gallerySelectionMode: boolean;
	gallerySelectionSuiteId: string | null;
	gallerySelectedItemIds: readonly string[];
	pendingGalleryDeleteRequest: GalleryDeleteRequest | null;
	isDeletingGalleryItems: boolean;
	openSuiteMenuId: string | null;
	openActionGroupMenuId: string | null;
	openActionEditorMaterialMenuId: string | null;
	activeActionEditorPreviewActionGroupId: string | null;
	activeActionEditorPreviewMaterialId: string | null;
	activeActionEditorTriggerToken: string | null;
	pendingDeleteSuiteId: string | null;
	spaceManagement: ConsoleSpaceManagementSnapshot;
	spaceManagementAvailable: boolean;
	pendingDeleteSpaceProbe: SuiteSpaceProbeState | null;
	activeActionEditorAssetsPage: PetActionEditorAssetsPage;
	activeActionEditorPickerActionGroupId: string | null;
	activeActionEditorMaterialManagerActionGroupId: string | null;
	activeActionEditorMaterialManagerReturnPage: "list" | "advanced-editor";
	activeActionEditorActionGroupFilter: PetActionEditorActionGroupFilter;
	activeActionEditorActionGroupPage: number;
	actionEditorPickerSearchQuery: string;
	actionEditorPickerCurrentItemId: string | null;
	customActionGroupDraft: CustomActionGroupDraft | null;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	gallerySystemItemNames: Record<string, string>;
	suiteLibrary: PetSuiteLibrary;
	suiteRecoverySlots: PetPreferences["suiteRecoverySlots"];
	suiteRecoveryCorruptSuiteIds: PetPreferences["suiteRecoveryCorruptSuiteIds"];
	builtinIdleMotionOverride?: PetIdleMotionStyle;
	installedAssetStoreIndex: InstalledAssetStoreIndex;
	installedAssetRegistry?: InstalledAssetRegistry;
	traitsDraft: PetTraitsDraft;
	aiSettingsFormDraft: ConsoleAiSettingsFormDraft;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsFormStage: ConsoleAiSettingsFormStage;
	aiSettingsPage: ConsoleAiSettingsPage;
	aiModelSearchQuery?: string;
	aiModelServiceFilter?: string | null;
	aiModelConfigurationFilter?: string | null;
	aiSettingsEditingModelId?: string | null;
	pendingAiModelTest?: import("../ai/ai-settings-store").AiModelSelection | null;
	aiFirstRunSetupView: ConsoleAiFirstRunSetupView | null;
	pendingDeleteAiConfigurationId: string | null;
	aiSettingsEditingConfigurationId: string | null;
	aiSettingsFormHasDraftApiKey: boolean;
	aiSettingsFormEditingApiAddress: boolean;
	aiModelOptions: readonly string[];
	aiConfigurations: AiSettingsConfiguration[];
	modelPoolOrder?: readonly AiModelSelection[];
	defaultModel?: AiModelSelection | null;
	titleTaskModel: AiTitleTaskModelConfig | null;
	/** ZP-2026-0159 C：图像理解用途选择；仅显式 supportsVision 的启用模型。 */
	imageUnderstandingModel: AiModelSelection | null;
	aiCredentialStore: AiCredentialStore;
	/** AI 持久化 degraded（ZP-2026-0084）：AI 面板替换为只读失败表面。 */
	aiPersistenceFailureReason?: string;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isTestingAiConnection: boolean;
	isDiscoveringAiModels: boolean;
	appUpdateSnapshot?: AppUpdateSnapshot;
}

function renderActionEditorListWorkspace({
	listMarkup,
	toolbarMarkup = "",
	advancedStripAnchor = false,
}: {
	listMarkup: string;
	toolbarMarkup?: string;
	advancedStripAnchor?: boolean;
}): string {
	return `
		<div class="pet-action-editor-workspace" data-action-editor-workspace>
			<div class="pet-action-editor-workspace__main" data-action-editor-list-workspace${advancedStripAnchor ? " data-action-editor-advanced-strip" : ""}>
				${toolbarMarkup}
				${listMarkup}
			</div>
		</div>
	`.trim();
}

function renderActionEditorPanelMarkup({
	section,
	performanceProfile,
	returnToBlueprint,
	appearance,
	actionEditorModel,
	actionEditorActionGroupSettings,
	actionTemplates,
	triggerBindings,
	systemGalleryItems,
	scopedGalleryItems,
	gallerySystemItemNames,
	activeActionEditorAssetsPage,
	activeActionEditorPickerActionGroupId,
	activeActionEditorMaterialManagerActionGroupId,
	activeActionEditorMaterialManagerReturnPage,
	activeActionEditorActionGroupFilter,
	activeActionEditorActionGroupPage,
	openActionGroupMenuId,
	openActionEditorMaterialMenuId,
	activeActionEditorPreviewActionGroupId,
	activeActionEditorPreviewMaterialId,
	activeActionEditorTriggerToken,
	actionEditorPickerSearchQuery,
	actionEditorPickerCurrentItemId,
	customActionGroupDraft,
}: {
	section: "assets" | "action-editor" | "action-create";
	performanceProfile: PetPerformanceProfile;
	returnToBlueprint: boolean;
	appearance: PetAppearanceConfig;
	actionEditorModel: ReturnType<typeof createDesktopPetActionEditorModel>;
	actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	actionTemplates?: import("../runtime/pet-action-template-registry").PetActionTemplateDefinitionV1[];
	triggerBindings: PetTriggerBindings;
	systemGalleryItems: ReturnType<typeof createSystemGalleryItems>;
	scopedGalleryItems: ReturnType<typeof createSuiteScopedGalleryItems>;
	gallerySystemItemNames: Record<string, string>;
	activeActionEditorAssetsPage: PetActionEditorAssetsPage;
	activeActionEditorPickerActionGroupId: string | null;
	activeActionEditorMaterialManagerActionGroupId: string | null;
	activeActionEditorMaterialManagerReturnPage: "list" | "advanced-editor";
	activeActionEditorActionGroupFilter: PetActionEditorActionGroupFilter;
	activeActionEditorActionGroupPage: number;
	openActionGroupMenuId: string | null;
	openActionEditorMaterialMenuId: string | null;
	activeActionEditorPreviewActionGroupId: string | null;
	activeActionEditorPreviewMaterialId: string | null;
	activeActionEditorTriggerToken: string | null;
	actionEditorPickerSearchQuery: string;
	actionEditorPickerCurrentItemId: string | null;
	customActionGroupDraft: CustomActionGroupDraft | null;
}): string {
	const isAdvancedSection = section === "action-editor";
	const activeActionEditorPickerActionGroup =
		activeActionEditorPickerActionGroupId === null
			? null
			: (actionEditorModel.actionGroups.find(
					(actionGroup) =>
						actionGroup.id === activeActionEditorPickerActionGroupId,
				) ?? null);
	const activeActionEditorMaterialManagerActionGroup =
		activeActionEditorMaterialManagerActionGroupId === null
			? null
			: (actionEditorModel.actionGroups.find(
					(actionGroup) =>
						actionGroup.id ===
						activeActionEditorMaterialManagerActionGroupId,
					) ?? null);
	const pickerModalMarkup =
		activeActionEditorPickerActionGroup &&
		(activeActionEditorAssetsPage === "list" ||
			activeActionEditorAssetsPage === "advanced-editor")
			? renderActionEditorPickerSecondaryWindow({
					actionGroup: activeActionEditorPickerActionGroup,
					slot: activeActionEditorPickerActionGroup.slot,
					appearance,
					systemItems: systemGalleryItems,
					galleryItems: scopedGalleryItems,
					searchQuery: actionEditorPickerSearchQuery,
					currentItemId: actionEditorPickerCurrentItemId,
					preferencesSnapshot: { gallerySystemItemNames },
				})
			: "";
	const bodyMarkup =
		activeActionEditorPickerActionGroup &&
		activeActionEditorAssetsPage === "picker"
			? renderActionEditorPickerPage({
					actionGroup: activeActionEditorPickerActionGroup,
					slot: activeActionEditorPickerActionGroup.slot,
					appearance,
					systemItems: systemGalleryItems,
					galleryItems: scopedGalleryItems,
					searchQuery: actionEditorPickerSearchQuery,
					currentItemId: actionEditorPickerCurrentItemId,
					preferencesSnapshot: { gallerySystemItemNames },
				})
			: activeActionEditorMaterialManagerActionGroup &&
				  activeActionEditorAssetsPage === "material-manager"
				? renderActionEditorMaterialPoolPage({
						actionGroup: activeActionEditorMaterialManagerActionGroup,
						showBackAction: !returnToBlueprint,
						systemItems: systemGalleryItems,
						galleryItems: scopedGalleryItems,
						preferencesSnapshot: { gallerySystemItemNames },
						triggerBindings,
						showAdvancedInspector:
							activeActionEditorMaterialManagerReturnPage ===
							"advanced-editor",
					})
				: activeActionEditorAssetsPage === "create-group-picker" &&
					  customActionGroupDraft
					? renderCustomActionGroupImagePickerPage({
							draft: customActionGroupDraft,
							systemItems: systemGalleryItems,
							galleryItems: scopedGalleryItems,
							searchQuery: actionEditorPickerSearchQuery,
							currentItemId: actionEditorPickerCurrentItemId,
							preferencesSnapshot: { gallerySystemItemNames },
						})
						: activeActionEditorAssetsPage === "create-group"
			? renderCustomActionGroupForm({
					actionGroups: actionEditorModel.actionGroups,
					actionGroupSettings: actionEditorActionGroupSettings,
					actionTemplates: actionTemplates ?? [],
									imageItems: [
										...scopedGalleryItems,
										...systemGalleryItems,
									],
									draft: customActionGroupDraft,
									initialStateGroupId: activeActionEditorActionGroupFilter === "all"
										? undefined : activeActionEditorActionGroupFilter,
								})
							: renderActionEditorListWorkspace({
									listMarkup: isAdvancedSection
										? renderActionEditorAdvancedWorkspace({
											performanceProfile,
												actionGroups: actionEditorModel.actionGroups,
												triggerBindings,
												openMenuId: openActionGroupMenuId,
												openMaterialMenuId:
													openActionEditorMaterialMenuId,
												activeActionGroupId:
													activeActionEditorPreviewActionGroupId,
													activeMaterialId:
													activeActionEditorPreviewMaterialId,
													activeTriggerToken: activeActionEditorTriggerToken,
											})
										: renderActionEditorActionCardList({
											performanceProfile,
												actionGroups: actionEditorModel.actionGroups,
												triggerBindings,
												activeFilter:
													activeActionEditorActionGroupFilter,
												activePage: activeActionEditorActionGroupPage,
												openMenuId: openActionGroupMenuId,
												openMaterialMenuId:
													openActionEditorMaterialMenuId,
												activePreviewActionGroupId:
													activeActionEditorPreviewActionGroupId,
												activePreviewMaterialId:
													activeActionEditorPreviewMaterialId,
												mode: "materials",
											}),
									advancedStripAnchor: isAdvancedSection,
								});

	return `
		<section class="pet-console-panel" data-console-panel="${section}">
			${bodyMarkup}
			${pickerModalMarkup}
		</section>
	`.trim();
}

function renderActionTemplatesPanelMarkup({
	actionEditorModel,
	activeSuite,
	installedAssetRegistry,
	actionTemplateState,
	idleMotionStyle,
}: {
	actionEditorModel: ReturnType<typeof createDesktopPetActionEditorModel>;
	activeSuite: PetSuite;
	installedAssetRegistry?: InstalledAssetRegistry;
	actionTemplateState: ActionTemplatePanelState;
	idleMotionStyle?: PetIdleMotionStyle;
}): string {
	return `
		<section class="pet-console-panel" data-console-panel="action-templates">
			<div class="pet-console-action-templates-host" data-action-templates-page-host>
				${renderActionTemplatesPage({
					viewModel: createActionTemplatesViewModel({ actionEditorModel }),
					previewData: createActionWorkflowPreviewData(
						activeSuite,
						installedAssetRegistry,
						undefined,
						{ idleMotionStyle },
					),
					initialTemplateId: actionTemplateState.initialTemplateId,
					initialActionGroupId: actionTemplateState.initialActionGroupId,
					initialViewMode: actionTemplateState.viewMode,
					initialStateFilter: actionTemplateState.stateFilter,
				})}
			</div>
		</section>
	`.trim();
}

function renderGeneralWorkspace(
	themePreference: PetThemePreference,
	replyBubbleDurationSeconds: number,
	freeActivityIntervalSeconds: number,
	shortcuts: PetGlobalShortcuts,
	interactionSettings: ReturnType<typeof desktopPetSettings>,
): string {
	return `
		<section class="pet-console-panel" data-console-panel="general">
			<div class="pet-console-advanced-workspace pet-console-general-workspace" data-general-workspace>
				<section class="pet-ui-settings-group pet-console-general-group" data-global-shortcuts-workspace>
					<div class="pet-ui-settings-group__header pet-console-general-group__header"><h2>全局快捷键</h2></div>
					<div class="pet-ui-settings-block pet-console-advanced-block">
						${renderShortcutSettingsRows(shortcuts)}
					</div>
				</section>
				<section class="pet-ui-settings-group pet-console-general-group" data-free-activity-workspace>
					<div class="pet-ui-settings-group__header pet-console-general-group__header"><h2>自由活动</h2></div>
					<div class="pet-ui-settings-block pet-console-advanced-block pet-console-advanced-block--allow-overlay">
						<div class="pet-ui-settings-row pet-console-general-row" data-free-activity-settings-row>
							<div class="pet-ui-settings-row__copy">
								<div class="pet-console-interval-label">
									<label for="pet-console-free-activity-interval"><strong>自由活动间隔</strong></label>
									<span class="pet-console-setting-help">
										<button class="pet-console-setting-help__icon" type="button" aria-label="自由活动间隔说明" aria-describedby="pet-console-interval-help">!</button>
										<span id="pet-console-interval-help" class="pet-console-setting-help__tooltip" role="tooltip">所有桌宠共用此间隔。桌宠静息约这么久后会尝试下一次自由活动。</span>
									</span>
								</div>
								<span data-free-activity-interval-status role="status"></span>
							</div>
							<div class="pet-ui-settings-row__actions pet-console-general-row__actions pet-console-setting-slider-actions">
								<input id="pet-console-free-activity-interval" class="pet-console-setting-slider" type="range" min="${MIN_FREE_ACTIVITY_INTERVAL_SECONDS}" max="${MAX_FREE_ACTIVITY_INTERVAL_SECONDS}" step="1" value="${freeActivityIntervalSeconds}" aria-valuetext="${freeActivityIntervalSeconds} 秒" data-free-activity-interval>
								<output data-free-activity-interval-value>${freeActivityIntervalSeconds} 秒</output>
							</div>
						</div>
					</div>
				</section>
				${renderPetInteractionSettings(interactionSettings)}
				<section class="pet-ui-settings-group ${PET_CONSOLE_UI_CLASSES.compactControls} pet-console-general-group" data-theme-preference-workspace>
					<div class="pet-ui-settings-group__header pet-console-general-group__header"><h2>外观与提示</h2></div>
					<div class="pet-ui-settings-block pet-console-advanced-block pet-console-advanced-block--allow-overlay">
						<div class="pet-ui-settings-row pet-console-general-row">
							<div class="pet-ui-settings-row__copy">
								<label for="pet-console-theme-preference"><strong>界面主题</strong></label>
								<span>应用于所有窗口</span>
							</div>
							<div class="pet-ui-settings-row__actions pet-console-general-row__actions">
								<span class="pet-console-advanced__theme-field">
									<select id="pet-console-theme-preference" class="${PET_CONSOLE_UI_CLASSES.select} pet-ui-native-select-proxy" data-theme-preference-select aria-hidden="true" tabindex="-1">
										<option value="light"${themePreference === "light" ? " selected" : ""}>浅色</option>
										<option value="dark"${themePreference === "dark" ? " selected" : ""}>深色</option>
									</select>
									${renderSelectMenu({
										id: "pet-console-theme-preference-trigger",
										options: [{ value: "light", label: "浅色" }, { value: "dark", label: "深色" }],
										currentValue: themePreference,
										ariaLabel: "界面主题",
										menuAttribute: "data-theme-preference-menu",
										className: "pet-console-advanced__theme-menu",
									})}
								</span>
							</div>
						</div>
						<div class="pet-ui-settings-row pet-console-general-row" data-reply-bubble-settings>
							<div class="pet-ui-settings-row__copy">
								<label for="pet-console-reply-bubble-duration"><strong>桌面回复气泡时长</strong></label>
								<span>覆盖快捷输入回复与完整聊天收起后的桌面预览</span>
							</div>
							<div class="pet-ui-settings-row__actions pet-console-general-row__actions pet-console-advanced__duration-field">
								<input id="pet-console-reply-bubble-duration" class="${PET_CONSOLE_UI_CLASSES.textInput} pet-console-advanced__duration-input" type="number" min="${MIN_PET_REPLY_BUBBLE_DURATION_SECONDS}" max="${MAX_PET_REPLY_BUBBLE_DURATION_SECONDS}" step="1" inputmode="numeric" value="${replyBubbleDurationSeconds}" data-reply-bubble-duration aria-label="桌面回复气泡时长（秒）">
								<span aria-hidden="true">秒</span>
							</div>
						</div>
						<div class="pet-ui-settings-row pet-console-general-row">
							<div class="pet-ui-settings-row__copy"><strong>小 Z 的初次见面</strong></div>
							<div class="pet-ui-settings-row__actions pet-console-general-row__actions">
								<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-first-meeting-replay>重看初次见面</button>
							</div>
						</div>
					</div>
				</section>
			</div>
		</section>`;
}

function renderAdvancedWorkspace(
	performancePowerMode: PetPerformancePowerMode,
	dividerPercent: number,
	touchBounce: PetTouchBouncePreferences,
	appUpdateSnapshot?: AppUpdateSnapshot,
): string {
	const isLowPower = performancePowerMode === "low-power";
	const updateModel = describeAppUpdateSettings(appUpdateSnapshot);
	const updateAction = updateModel.actionKind
		? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" ${APP_UPDATE_ACTION_ATTRIBUTES[updateModel.actionKind]}>${escapeHtml(updateModel.actionLabel)}</button>`
		: "";

	return `
			<section class="pet-console-panel" data-console-panel="advanced">
				<div class="pet-console-advanced-workspace" data-advanced-workspace>
					${renderDividerSettingsGroup({ dividerPercent, touchBounce })}
					<section class="pet-ui-settings-group pet-console-advanced-group" data-performance-power-mode-workspace>
						<div class="pet-ui-settings-group__header pet-console-advanced-group__header">
							<h2>性能</h2>
						</div>
						<div class="pet-ui-settings-block pet-console-advanced-block">
							<div class="pet-ui-settings-row pet-console-advanced-row">
								<div class="pet-ui-settings-row__copy pet-console-advanced-row__copy">
									<strong>省电模式</strong>
									<span>降低待机动画刷新率与视觉效果，减少资源占用</span>
								</div>
								<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions">
									<button
										class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}"
										type="button"
										role="switch"
										data-performance-power-mode-toggle
										aria-label="省电模式"
										aria-checked="${isLowPower ? "true" : "false"}"
									>${isLowPower ? "已开启" : "已关闭"}</button>
								</div>
							</div>
						</div>
					</section>
					${renderBackupSettingsGroup()}
					<section class="pet-ui-settings-group pet-console-advanced-group" data-diagnostics-workspace>
						<div class="pet-ui-settings-group__header pet-console-advanced-group__header" data-diagnostics-export>
							<h2>诊断</h2>
						</div>
						<div class="pet-ui-settings-block pet-console-advanced-block">
							<div class="pet-ui-settings-row pet-console-advanced-row">
								<div class="pet-ui-settings-row__copy pet-console-advanced-row__copy">
									<strong>诊断报告</strong>
									<span>导出本机诊断摘要，用于排查问题；不会自动上传。</span>
									<span class="pet-diagnostic-previous-run-note" data-previous-run-notice role="status" hidden></span>
								</div>
								<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions">
									<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-local-diagnostic-export>导出诊断报告</button>
								</div>
							</div>
						</div>
					</section>
					<section class="pet-ui-settings-group pet-console-advanced-group" data-license-notices-workspace>
						<div class="pet-ui-settings-group__header pet-console-advanced-group__header">
							<h2>关于</h2>
						</div>
						<div class="pet-ui-settings-block pet-console-advanced-block">
							<div class="pet-ui-settings-row pet-console-advanced-row">
								<div class="pet-ui-settings-row__copy pet-console-advanced-row__copy">
									<strong>z-pet</strong>
									<span>轻量桌面伴侣与本地助理</span>
								</div>
								<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions">
									<span class="pet-console-license-version">版本 ${packageMetadata.version}</span>
								</div>
							</div>
							<div class="pet-ui-settings-row pet-console-advanced-row">
								<div class="pet-ui-settings-row__copy pet-console-advanced-row__copy">
									<strong>许可证</strong>
									<span>代码与文档采用 MIT；角色素材由 qzq / z-pet 以 CC BY-NC-SA 4.0 授权</span>
								</div>
								<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions">
									<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-license-notices-reveal>打开许可证目录</button>
								</div>
							</div>
							<div class="pet-ui-settings-row pet-console-advanced-row" data-app-update-workspace>
								<div class="pet-ui-settings-row__copy pet-console-advanced-row__copy">
									<strong>应用更新</strong>
									<span data-app-update-status>${escapeHtml(updateModel.statusLabel)}</span>
									${updateModel.details ? `<span data-app-update-details>${escapeHtml(updateModel.details)}</span>` : ""}
								</div>
								<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions" data-app-update-actions>
									${updateAction}
								</div>
							</div>
							<div class="pet-ui-settings-row pet-console-advanced-row">
								<div class="pet-ui-settings-row__copy pet-console-advanced-row__copy">
									<strong>自动检查更新</strong>
									<span id="pet-update-auto-check-hint" data-app-update-auto-check-hint role="status">${escapeHtml(updateModel.autoCheckHint)}</span>
								</div>
								<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions">
									<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" role="switch" data-app-update-auto-check aria-label="自动检查更新" aria-describedby="pet-update-auto-check-hint" aria-checked="${updateModel.autoCheckEnabled ? "true" : "false"}"${updateModel.autoCheckDisabled ? " disabled" : ""}>${escapeHtml(updateModel.autoCheckLabel)}</button>
								</div>
							</div>
						</div>
					</section>
				</div>
			</section>
		`.trim();
}

function renderConsoleWorkspace({
	activeSection,
	panelMarkup,
	aiPersistenceFailureReason,
	activeActionEditorAssetsPage,
	returnToBlueprint,
	actionTemplateState,
	galleryMediaFilter,
	gallerySelectionMode,
	canEditSuite,
}: {
	activeSection: PetConsoleSection;
	returnToBlueprint: boolean;
	panelMarkup: string;
	aiPersistenceFailureReason?: string;
	activeActionEditorAssetsPage: PetActionEditorAssetsPage;
	actionTemplateState: ActionTemplatePanelState;
	galleryMediaFilter: PetGalleryMediaFilter;
	gallerySelectionMode: boolean;
	canEditSuite: boolean;
}): string {
	const sectionMeta = getPetConsoleSectionMeta(activeSection);
	const workspaceMeta =
		activeSection === "action-create" &&
		activeActionEditorAssetsPage === "create-group-picker"
				? {
						...sectionMeta,
						title: "选择初始图片",
					}
				: sectionMeta;
	const headerActions = renderConsoleWorkspaceHeaderActions({
		activeSection,
		aiPersistenceFailureReason,
		returnToBlueprint,
		actionTemplateState,
		galleryMediaFilter,
		gallerySelectionMode,
		canEditSuite,
	});
	const isImmersiveWorkspace = activeSection === "blueprint";
	// AI 设置 workspace 消费共享紧凑控件密度；弹窗另在自身 class 上显式声明。
	const workspaceDensityClass = activeSection === "ai"
		? ` ${PET_CONSOLE_UI_CLASSES.compactControls}`
		: "";

	return `
		<section class="pet-console-workspace${isImmersiveWorkspace ? " pet-console-workspace--immersive" : ""}${workspaceDensityClass}" data-console-workspace="${sectionMeta.id}"${isImmersiveWorkspace ? ' data-console-workspace-mode="immersive"' : ""} aria-labelledby="pet-console-workspace-title">
			<header class="pet-console-workspace__header" data-console-workspace-header>
				<div class="pet-console-workspace__heading">
					${activeSection === "suite" ? `
						<h1 class="sr-only" id="pet-console-workspace-title">${escapeHtml(workspaceMeta.title)}</h1>
						<div class="pet-hub-tabs" role="tablist" aria-label="桌宠">
							<button type="button" role="tab" id="pet-hub-mine" aria-selected="true" aria-controls="pet-hub-local" data-hub-tab="mine">我的桌宠</button>
							<button type="button" role="tab" id="pet-hub-discover" aria-selected="false" aria-controls="pet-hub-online" tabindex="-1" data-hub-tab="discover">发现桌宠</button>
						</div>
					` : `<h1 id="pet-console-workspace-title">${escapeHtml(workspaceMeta.title)}</h1>`}
				</div>
				${headerActions}
			</header>
			<div class="pet-console-workspace__status pet-console-workspace__status--empty" data-console-workspace-status aria-hidden="true"></div>
			<div class="pet-console-workspace__body" data-console-workspace-body>
				${panelMarkup}
			</div>
		</section>
	`.trim();
}

function renderConsoleWorkspaceHeaderActions({
	activeSection,
	aiPersistenceFailureReason,
	returnToBlueprint,
	actionTemplateState,
	galleryMediaFilter,
	gallerySelectionMode,
	canEditSuite,
}: {
	activeSection: PetConsoleSection;
	aiPersistenceFailureReason?: string;
	returnToBlueprint: boolean;
	actionTemplateState: ActionTemplatePanelState;
	galleryMediaFilter: PetGalleryMediaFilter;
	gallerySelectionMode: boolean;
	canEditSuite: boolean;
}): string {
	if (!canEditSuite && (activeSection === "traits" || activeSection === "gallery")) {
		return `<span class="${PET_CONSOLE_UI_CLASSES.tag}" title="从官网导入小 Z 桌宠包后，可编辑独立副本。">官方内置 · ${activeSection === "traits" ? "公开资料只读" : "只读"}</span>`;
	}

	if (activeSection === "traits") {
		return renderPetTraitsHeaderStatus();
	}

	if (
		returnToBlueprint &&
		(activeSection === "assets" ||
			activeSection === "action-editor" ||
			activeSection === "action-create")
	) {
		return renderConsoleWorkspaceHeaderAction({
			label: "返回交互蓝图",
			title: "返回交互蓝图",
			icon: "back",
			attributes: {
				"data-console-target": "blueprint",
			},
		});
	}

	// 从交互蓝图跳入动作模板时提供返回入口；直接 sidebar 进入没有这层关系。
	if (activeSection === "action-templates" && actionTemplateState.fromBlueprint) {
		return renderConsoleWorkspaceHeaderAction({
			label: "返回交互蓝图",
			title: "返回交互蓝图",
			icon: "back",
			attributes: {
				"data-console-target": "blueprint",
			},
		});
	}

	if (activeSection === "ai" && !aiPersistenceFailureReason) {
		return `<div class="pet-console-workspace-actions" data-console-workspace-actions>
			<button class="pet-ui-button pet-ui-button--primary pet-ui-button--header-pill pet-console-workspace-actions__button" type="button" data-ai-settings-form-open="create" data-ai-add-model>${renderAiSettingsIcon("Plus")}添加模型</button>
		</div>`;
	}

	if (activeSection === "gallery") {
		if (galleryMediaFilter === "clip") return "";
		// 页头一级入口：浏览态为「批量选择」+ 主色「上传图片」；选择态只保留退出。
		if (gallerySelectionMode) {
			return `<div class="pet-console-workspace-actions" data-console-workspace-actions>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostHeaderPill} pet-console-workspace-actions__button" type="button" data-gallery-selection-action="exit" data-gallery-selection-exit>退出选择</button>
			</div>`;
		}
		return `<div class="pet-console-workspace-actions" data-console-workspace-actions>
			<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostHeaderPill} pet-console-workspace-actions__button" type="button" data-gallery-selection-action="enter">批量选择</button>
			<button class="pet-ui-button pet-ui-button--primary pet-ui-button--header-pill pet-console-button pet-console-button--primary pet-console-workspace-actions__button" type="button" data-gallery-upload-trigger>上传图片</button>
		</div>`;
	}

	if (activeSection === "assistant-skills") {
		return renderAssistantSkillsHeaderStatus();
	}

	if (activeSection !== "suite") {
		return "";
	}

	return `
		<button type="button" class="${PET_CONSOLE_UI_CLASSES.buttonGhostHeaderPill}" data-hub-refresh hidden>刷新</button>
		<div class="pet-console-workspace-actions" data-suite-library data-console-workspace-actions>
			${renderConsoleWorkspaceHeaderAction({
				label: "导入桌宠包",
				title: "导入桌宠包",
				icon: null,
				attributes: {
					"data-suite-import": null,
				},
			})}
			<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostHeaderPill} pet-console-workspace-actions__button" type="button" data-space-management-open>空间管理</button>
		</div>
	`.trim();
}

export function renderConsoleMarkup({
	windowShell,
	dividerPercent,
	touchBounce,
	performancePowerMode,
	themePreference,
	replyBubbleDurationSeconds,
	freeActivityIntervalSeconds,
	interactionSettings,
	globalShortcuts,
	appearance,
	appearanceSources,
	actionEditorActionGroupSettings,
	actionGroups,
	actionTemplates,
	createdActionGroups,
	actionGroupMaterialPools,
	removedActionEditorActionGroupIds,
	triggerBindings,
	bundledGalleryItems,
	gallerySystemItemNames,
	suiteLibrary,
	suiteRecoverySlots,
	suiteRecoveryCorruptSuiteIds,
	builtinIdleMotionOverride,
	installedAssetStoreIndex,
	installedAssetRegistry,
	traitsDraft,
	aiSettingsFormDraft,
	aiSettingsFormMode,
	aiSettingsFormStage,
	aiSettingsPage,
	aiFirstRunSetupView,
	aiModelSearchQuery,
	aiModelServiceFilter,
	aiModelConfigurationFilter,
	aiSettingsEditingModelId,
	pendingAiModelTest,
	pendingDeleteAiConfigurationId,
	aiSettingsEditingConfigurationId,
	aiSettingsFormHasDraftApiKey,
	aiSettingsFormEditingApiAddress,
	aiModelOptions,
	aiConfigurations,
	modelPoolOrder,
	defaultModel,
	titleTaskModel,
	imageUnderstandingModel,
	aiCredentialStore,
	aiPersistenceFailureReason,
	aiConnectionDiagnostic,
	aiModelDiscoveryResult,
	isTestingAiConnection,
	isDiscoveringAiModels,
	appUpdateSnapshot,
	activeSection,
	returnToBlueprint,
	blueprintWorkspaceState,
	actionTemplateState,
	openGalleryMenuId,
	galleryMediaFilter,
	gallerySourceFilter,
	gallerySearchQuery,
	galleryUsageFilter,
	galleryPage,
	gallerySelectionMode,
	gallerySelectionSuiteId,
	gallerySelectedItemIds,
	pendingGalleryDeleteRequest,
	isDeletingGalleryItems,
	openSuiteMenuId,
	openActionGroupMenuId,
	openActionEditorMaterialMenuId,
	activeActionEditorPreviewActionGroupId,
	activeActionEditorPreviewMaterialId,
	activeActionEditorTriggerToken,
	pendingDeleteSuiteId,
	spaceManagement,
	spaceManagementAvailable,
	pendingDeleteSpaceProbe,
	activeActionEditorAssetsPage,
	activeActionEditorPickerActionGroupId,
	activeActionEditorMaterialManagerActionGroupId,
	activeActionEditorMaterialManagerReturnPage,
	activeActionEditorActionGroupFilter,
	activeActionEditorActionGroupPage,
	actionEditorPickerSearchQuery,
	actionEditorPickerCurrentItemId,
	customActionGroupDraft,
}: RenderConsoleMarkupOptions): string {
	const activeSuite = resolveActivePetSuite(suiteLibrary);
	const { canEdit: canEditSuite } = projectPetSuitePolicy(activeSuite, suiteLibrary);
	const activeSuiteIdleMotionStyle = resolveSuiteIdleMotionStyle(activeSuite, { builtinIdleMotionOverride });
	const galleryUsage = collectGalleryAssetUsage(suiteLibrary);
	const actionEditorCatalog = createActionEditorPickerCatalog({
		appearance,
		bundledGalleryItems,
		preferencesSnapshot: { suiteLibrary, appearanceSources },
	});
	const systemGalleryItems = actionEditorCatalog.systemItems;
	const actionEditorModel = createDesktopPetActionEditorModel({
		appearanceSources,
		actionGroupSettings: actionEditorActionGroupSettings,
		actionGroups,
		actionTemplates,
		createdActionGroups,
		actionGroupMaterialPools,
		removedActionEditorActionGroupIds,
	});
	const activeActionEditorMaterialManagerActionGroup =
		activeActionEditorMaterialManagerActionGroupId === null
			? null
			: (actionEditorModel.actionGroups.find(
					(actionGroup) =>
						actionGroup.id === activeActionEditorMaterialManagerActionGroupId,
					) ?? null);
	const panelMarkup =
		activeSection === "suite"
			? renderPetSuitePanel({
					suiteLibrary,
					suiteRecoverySlots,
					suiteRecoveryCorruptSuiteIds,
					installedAssetStoreIndex,
					installedAssetRegistry,
					openMenuId: openSuiteMenuId,
					builtinIdleMotionOverride,
				})
			: activeSection === "general"
				? renderGeneralWorkspace(themePreference, replyBubbleDurationSeconds, freeActivityIntervalSeconds,
					globalShortcuts, interactionSettings ?? desktopPetSettings({ suiteLibrary }))
			: activeSection === "traits"
				? renderPetTraitsPanel({ traitsDraft, canEdit: canEditSuite })
				: activeSection === "ai"
					? aiPersistenceFailureReason
						? `
							<section class="pet-console-panel" data-console-panel="ai">
								${renderAiPersistenceFailureSurface(aiPersistenceFailureReason)}
							</section>
						`.trim()
						: renderAiSettingsPanel({
							aiSettings: aiSettingsFormDraft,
							aiSettingsFormMode,
							aiSettingsFormStage,
							aiSettingsPage,
							aiModelSearchQuery,
							aiModelServiceFilter,
							aiModelConfigurationFilter,
							aiSettingsEditingModelId,
							pendingAiModelTest,
							aiFirstRunSetupView,
							pendingDeleteAiConfigurationId,
							aiSettingsEditingConfigurationId,
							aiSettingsFormHasDraftApiKey,
							aiSettingsFormEditingApiAddress,
							aiModelOptions,
							aiConfigurations,
							modelPoolOrder,
							defaultModel,
							titleTaskModel,
							imageUnderstandingModel,
							aiCredentialStore,
							aiConnectionDiagnostic,
							aiModelDiscoveryResult,
							isTestingAiConnection,
							isDiscoveringAiModels,
						})
						: activeSection === "assets" ||
							  activeSection === "blueprint" ||
							  activeSection === "action-editor" ||
							  activeSection === "action-create"
						? activeSection === "blueprint"
							? renderActionWorkflowWorkspace(
									createActionWorkflowPreviewData(activeSuite, installedAssetRegistry, undefined, {
										idleMotionStyle: activeSuiteIdleMotionStyle,
									}),
									blueprintWorkspaceState,
									{ behaviorEditable: canEditSuite, showActivitySettings: true, showClipTimeline: true },
								)
								: renderActionEditorPanelMarkup({
									section: activeSection,
									performanceProfile: createPetPerformanceProfile(resolvePlatformOs(), { powerMode: performancePowerMode }),
									returnToBlueprint,
									appearance,
									actionEditorModel,
									actionEditorActionGroupSettings,
									actionTemplates,
									triggerBindings,
									systemGalleryItems,
									scopedGalleryItems: actionEditorCatalog.galleryItems,
									gallerySystemItemNames,
									activeActionEditorAssetsPage,
									activeActionEditorPickerActionGroupId,
									activeActionEditorMaterialManagerActionGroupId,
									activeActionEditorMaterialManagerReturnPage,
									activeActionEditorActionGroupFilter,
									activeActionEditorActionGroupPage,
									openActionGroupMenuId,
									openActionEditorMaterialMenuId,
									activeActionEditorPreviewActionGroupId,
									activeActionEditorPreviewMaterialId,
									activeActionEditorTriggerToken,
									actionEditorPickerSearchQuery,
									actionEditorPickerCurrentItemId,
									customActionGroupDraft,
								})
							: activeSection === "action-templates"
								? renderActionTemplatesPanelMarkup({
										actionEditorModel,
										activeSuite,
										installedAssetRegistry,
										actionTemplateState,
										idleMotionStyle: activeSuiteIdleMotionStyle,
									})
								: activeSection === "assistant-skills"
									? renderAssistantSkillsPanel()
							: activeSection === "gallery"
								? renderGalleryPanel({
										...createGalleryPanelCatalog(activeSuite, systemGalleryItems, installedAssetRegistry, { gallerySystemItemNames }),
										mediaFilter: galleryMediaFilter,
										canEdit: canEditSuite,
										usage: galleryUsage,
										openMenuId: openGalleryMenuId,
										sourceFilter: gallerySourceFilter,
										usageFilter: galleryUsageFilter,
										searchQuery: gallerySearchQuery,
										activePage: galleryPage,
										selectionMode: gallerySelectionMode,
										selectionSuiteId: gallerySelectionSuiteId,
										selectedItemIds: gallerySelectedItemIds,
										pendingDeleteRequest: pendingGalleryDeleteRequest,
										isDeletingGalleryItems,
										activeSuiteName: activeSuite.name,
										preferencesSnapshot: { gallerySystemItemNames },
								})
						: activeSection === "advanced"
										? renderAdvancedWorkspace(performancePowerMode, dividerPercent, touchBounce, appUpdateSnapshot)
								: "";
	const materialManagerModalMarkup =
		canEditSuite &&
		activeSection === "blueprint" &&
		activeActionEditorAssetsPage === "material-manager" &&
		activeActionEditorMaterialManagerActionGroup
			? renderActionEditorMaterialPoolSecondaryWindow({
					actionGroup: activeActionEditorMaterialManagerActionGroup,
					systemItems: systemGalleryItems,
					galleryItems: actionEditorCatalog.galleryItems,
					preferencesSnapshot: { gallerySystemItemNames },
					triggerBindings,
				})
			: "";

	return `
	    <div class="pet-console-shell" data-console-sidebar-collapsed="${windowShell?.sidebarCollapsed ?? false}" data-console-sidebar-overlay="${windowShell?.sidebarOverlay ?? false}">
	      <div class="pet-shell-titlebar-drag-region" data-tauri-drag-region aria-hidden="true"></div>
	      ${renderConsoleWindowToolbar(windowShell ?? { sidebarCollapsed: false, sidebarOverlay: false })}
	      ${renderConsoleSidebar({ activeSection, activeSuite, appearance })}
		  <div class="pet-console-sidebar-scrim" data-console-sidebar-dismiss aria-hidden="true"></div>
	      <main class="pet-console-main" data-console-main-scroll>
	        ${renderConsoleWorkspace({
						activeSection,
						panelMarkup,
						aiPersistenceFailureReason,
						activeActionEditorAssetsPage,
						returnToBlueprint,
						actionTemplateState,
						galleryMediaFilter,
						gallerySelectionMode,
						canEditSuite,
	        })}
	      </main>
	      ${materialManagerModalMarkup}
	      ${activeSection === "suite" ? renderSpaceManagementWindow({ snapshot: spaceManagement, available: spaceManagementAvailable, fileManagerName: resolveFileManagerName() }) : ""}
	      ${renderSuiteDeleteConfirmation({ suiteLibrary, pendingDeleteSuiteId, spaceProbe: pendingDeleteSpaceProbe })}
	    </div>
	  `.trim();
}

function resolveFileManagerName(): string {
	return typeof navigator !== "undefined" && /mac/i.test(navigator.userAgent) ? "Finder" : "文件管理器";
}
