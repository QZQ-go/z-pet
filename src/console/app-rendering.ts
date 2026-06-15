import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type { ConsoleLocalDiagnosticSummary } from "../diagnostics/local-diagnostics-copy";
import type {
	AiSettingsConfiguration,
	AiTitleTaskModelConfig,
} from "../ai/ai-settings-store";
import type { AiFailureDiagnosticSummary } from "../chat/conversation-store";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormMode,
	ConsoleAiSettingsFormStage,
	ConsoleAiSettingsPage,
} from "./ai-settings-state";
import type { ConsoleAiChatActionDiagnostic } from "./ai-chat-action-diagnostic";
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
import { collectGalleryAssetUsage } from "../gallery/pet-gallery-usage";
import type {
	PetActionGroupMaterialPool,
	PetSuiteLibrary,
} from "../state/pet-preferences";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import type { PetTriggerBindings } from "../state/pet-trigger-bindings";
import {
	renderActionEditorActionCardList,
	renderActionEditorMaterialPoolPage,
	renderActionEditorPickerPage,
	renderCustomActionGroupForm,
	renderCustomActionGroupImagePickerPage,
	type CustomActionGroupDraft,
	type PetActionEditorActionGroupFilter,
} from "./action-editor";
import type { PetActionEditorAssetsPage } from "./action-editor-panel";
import {
	renderAiChatActionDiagnostic,
	renderAiConnectionDiagnostic,
	renderAiSettingsPanel,
	renderSavedAiConfigurationDiagnostics,
	renderRecentAiFailureDiagnostic,
} from "./ai-settings";
import {
	createSuiteScopedBundledGalleryItems,
	createSuiteScopedGalleryItems,
	createSystemGalleryItems,
	isDefaultPetSuite,
	getPetConsoleSectionMeta,
	renderConsoleCompactNav,
	renderConsoleSidebar,
	renderGalleryPanel,
	renderPetSuitePanel,
	renderSuiteDeleteConfirmation,
	resolveActivePetSuite,
	shouldHideUserGalleryDuplicateSystemItem,
	type PetConsoleSection,
} from "./panels";
import {
	renderPetTraitsPanel,
	type PetTraitsDraft,
} from "./persona";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export interface RenderConsoleMarkupOptions {
	petScale?: number;
	dividerPercent: number;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<
		Record<PetVisualSlot, PetActionGroupSetting>
	>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups: PetActionEditorCreatedActionGroupInput[];
	actionGroupMaterialPools?: PetActionGroupMaterialPool[];
	removedActionEditorActionGroupIds: string[];
	triggerBindings: PetTriggerBindings;
	activeSection: PetConsoleSection;
	openGalleryMenuId: string | null;
	openSuiteMenuId: string | null;
	openActionGroupMenuId: string | null;
	pendingDeleteSuiteId: string | null;
	activeActionEditorAssetsPage: PetActionEditorAssetsPage;
	activeActionEditorPickerActionGroupId: string | null;
	activeActionEditorMaterialManagerActionGroupId: string | null;
	activeActionEditorActionGroupFilter: PetActionEditorActionGroupFilter;
	activeActionEditorActionGroupPage: number;
	actionEditorPickerSearchQuery: string;
	actionEditorPickerCurrentItemId: string | null;
	customActionGroupDraft: CustomActionGroupDraft | null;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	gallerySystemItemNames: Record<string, string>;
	suiteLibrary: PetSuiteLibrary;
	installedAssetStoreIndex: InstalledAssetStoreIndex;
	traitsDraft: PetTraitsDraft;
	aiSettingsFormDraft: ConsoleAiSettingsFormDraft;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsFormStage: ConsoleAiSettingsFormStage;
	aiSettingsPage: ConsoleAiSettingsPage;
	aiSettingsEditingConfigurationId: string | null;
	aiSettingsFormHasDraftApiKey: boolean;
	aiModelOptions: readonly string[];
	aiConfigurations: AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	titleTaskModel: AiTitleTaskModelConfig | null;
	aiCredentialStore: AiCredentialStore;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	aiChatActionDiagnostic: ConsoleAiChatActionDiagnostic;
	aiFailureDiagnostics: readonly AiFailureDiagnosticSummary[] | null;
	localDiagnosticSummary: ConsoleLocalDiagnosticSummary;
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isTestingAiConnection: boolean;
	isDiscoveringAiModels: boolean;
}

function renderActionEditorListWorkspace({
	actionGroupCount,
	visiblePage,
	listMarkup,
}: {
	actionGroupCount: number;
	visiblePage: number;
	listMarkup: string;
}): string {
	return `
		<div class="pet-action-editor-workspace" data-action-editor-workspace>
			<div class="pet-action-editor-workspace__main" data-action-editor-list-workspace>
				<div class="pet-ui-status-strip pet-action-editor-status" data-action-editor-status>
					<span class="${PET_CONSOLE_UI_CLASSES.tag}">素材画廊</span>
					<p>动作组列表、素材池入口和触发绑定集中在当前工作区。</p>
				</div>
				${listMarkup}
			</div>
			<aside class="pet-action-editor-inspector" data-action-editor-inspector aria-label="动作编辑摘要">
				<p class="pet-console-section__eyebrow">Inspector</p>
				<strong>${actionGroupCount} 个动作组</strong>
				<span>第 ${visiblePage} 页 · 详情按钮进入完整素材管理。</span>
			</aside>
		</div>
	`.trim();
}

function renderAdvancedDiagnosticsWorkspace({
	localDiagnosticCopy,
	aiDiagnosticsMarkup,
}: {
	localDiagnosticCopy: string;
	aiDiagnosticsMarkup: string;
}): string {
	return `
		<section class="pet-console-panel" data-console-panel="advanced">
			<div class="pet-console-diagnostics-workspace" data-diagnostics-workspace>
				<div class="pet-console-diagnostics-workspace__main" data-diagnostics-main>
					<div class="pet-ui-status-strip pet-console-diagnostics-status" data-diagnostics-status>
						<span class="${PET_CONSOLE_UI_CLASSES.tag}">低频排障</span>
						<p>这里只保留低频排障摘要、脱敏复制和清除动作；完整事件不会作为常驻日志墙展示。</p>
					</div>
					<div class="pet-console-section__summary" data-local-diagnostic-summary>
						<p><strong>本机诊断摘要</strong></p>
						<p>${escapeHtml(localDiagnosticCopy)}</p>
						<div class="pet-ai-diagnostic-copy">
							<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-local-diagnostic-copy>导出诊断</button>
							<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-local-diagnostic-clear>清除诊断记录</button>
						</div>
					</div>
					<div class="pet-console-section__summary" data-ai-diagnostic-summary>
						<p><strong>AI 诊断</strong></p>
						<p>连接测试、聊天动作 trace 和最近聊天失败只显示脱敏摘要；技术细节默认折叠。</p>
					</div>
					${aiDiagnosticsMarkup}
				</div>
				<aside class="pet-console-diagnostics-inspector" data-diagnostics-inspector aria-label="诊断摘要">
					<p class="pet-console-section__eyebrow">Diagnostics</p>
					<strong>脱敏报告</strong>
					<span>导出会合并本机 diagnostics、AI trace 和最近失败摘要。</span>
				</aside>
			</div>
		</section>
	`.trim();
}

function renderConsoleWorkspace({
	activeSection,
	panelMarkup,
}: {
	activeSection: PetConsoleSection;
	panelMarkup: string;
}): string {
	const sectionMeta = getPetConsoleSectionMeta(activeSection);

	return `
		<section class="pet-console-workspace" data-console-workspace="${sectionMeta.id}" aria-labelledby="pet-console-workspace-title">
			<header class="pet-console-workspace__header" data-console-workspace-header>
				<div class="pet-console-workspace__heading">
					<p class="pet-console-section__eyebrow">${escapeHtml(sectionMeta.eyebrow)}</p>
					<h1 id="pet-console-workspace-title">${escapeHtml(sectionMeta.title)}</h1>
					<p>${escapeHtml(sectionMeta.summary)}</p>
				</div>
			</header>
			<div class="pet-console-workspace__status pet-console-workspace__status--empty" data-console-workspace-status aria-hidden="true"></div>
			<div class="pet-console-workspace__body" data-console-workspace-body>
				${panelMarkup}
			</div>
		</section>
	`.trim();
}

export function renderConsoleMarkup({
	dividerPercent,
	appearance,
	appearanceSources,
	actionEditorActionGroupSettings,
	actionGroups,
	createdActionGroups,
	actionGroupMaterialPools,
	removedActionEditorActionGroupIds,
	triggerBindings,
	bundledGalleryItems,
	gallerySystemItemNames,
	suiteLibrary,
	installedAssetStoreIndex,
	traitsDraft,
	aiSettingsFormDraft,
	aiSettingsFormMode,
	aiSettingsFormStage,
	aiSettingsPage,
	aiSettingsEditingConfigurationId,
	aiSettingsFormHasDraftApiKey,
	aiModelOptions,
	aiConfigurations,
	activeConfigurationId,
	titleTaskModel,
	aiCredentialStore,
	aiConnectionDiagnostic,
	aiChatActionDiagnostic,
	aiFailureDiagnostics,
	localDiagnosticSummary,
	aiModelDiscoveryResult,
	isTestingAiConnection,
	isDiscoveringAiModels,
	activeSection,
	openGalleryMenuId,
	openSuiteMenuId,
	openActionGroupMenuId,
	pendingDeleteSuiteId,
	activeActionEditorAssetsPage,
	activeActionEditorPickerActionGroupId,
	activeActionEditorMaterialManagerActionGroupId,
	activeActionEditorActionGroupFilter,
	activeActionEditorActionGroupPage,
	actionEditorPickerSearchQuery,
	actionEditorPickerCurrentItemId,
	customActionGroupDraft,
}: RenderConsoleMarkupOptions): string {
	const activeSuite = resolveActivePetSuite(suiteLibrary);
	const scopedGalleryItems = createSuiteScopedGalleryItems(activeSuite);
	const galleryUsage = collectGalleryAssetUsage(suiteLibrary);
	const systemGalleryItems = createSystemGalleryItems(
		appearance,
		createSuiteScopedBundledGalleryItems(bundledGalleryItems, activeSuite),
	).filter(
		(item) =>
			!shouldHideUserGalleryDuplicateSystemItem({
				item,
				galleryItems: scopedGalleryItems,
			}),
	);
	const galleryPanelSystemItems = isDefaultPetSuite(activeSuite)
		? systemGalleryItems
		: [];
	const actionEditorModel = createDesktopPetActionEditorModel({
		appearanceSources,
		actionGroupSettings: actionEditorActionGroupSettings,
		actionGroups,
		createdActionGroups,
		actionGroupMaterialPools,
		removedActionEditorActionGroupIds,
	});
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
						actionGroup.id === activeActionEditorMaterialManagerActionGroupId,
				) ?? null);
	const localDiagnosticCopy =
		localDiagnosticSummary.eventCount > 0
			? `最近 ${localDiagnosticSummary.eventCount} 条 renderer 诊断；导出时会合并 diagnostics SQLite、AI trace 与最近失败摘要。`
			: "当前窗口还没有 renderer 诊断；导出时仍会读取 diagnostics SQLite、AI trace 与最近失败摘要。";
	const aiDiagnosticsMarkup = [
		renderSavedAiConfigurationDiagnostics({
			aiConfigurations,
			activeConfigurationId,
			aiCredentialStore,
		}),
		renderAiChatActionDiagnostic(aiChatActionDiagnostic),
		renderRecentAiFailureDiagnostic(aiFailureDiagnostics),
		renderAiConnectionDiagnostic(aiConnectionDiagnostic),
	].filter(Boolean).join("");
	const panelMarkup =
		activeSection === "suite"
			? renderPetSuitePanel({
					suiteLibrary,
					installedAssetStoreIndex,
					openMenuId: openSuiteMenuId,
				})
			: activeSection === "traits"
				? renderPetTraitsPanel({ appearance, dividerPercent, traitsDraft })
				: activeSection === "ai"
					? renderAiSettingsPanel({
							aiSettings: aiSettingsFormDraft,
							aiSettingsFormMode,
							aiSettingsFormStage,
							aiSettingsPage,
							aiSettingsEditingConfigurationId,
							aiSettingsFormHasDraftApiKey,
							aiModelOptions,
							aiConfigurations,
							activeConfigurationId,
							titleTaskModel,
							aiCredentialStore,
							aiConnectionDiagnostic,
							aiModelDiscoveryResult,
							isTestingAiConnection,
							isDiscoveringAiModels,
						})
						: activeSection === "assets"
							? `
					<section class="pet-console-panel" data-console-panel="assets">
						<div class="pet-console-section__header">
							<div class="pet-console-section__heading">
								<p class="pet-console-section__eyebrow">Assets</p>
								<h2>动作编辑</h2>
								<p class="pet-console-section__caption">默认展示动作组素材画廊；从每行动作组末尾添加素材会加入当前素材池，详情页承接行为参数和完整素材管理。</p>
							</div>
							<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-action-editor-create-group-open>增加动作组</button>
						</div>
						${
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
											systemItems: systemGalleryItems,
											galleryItems: scopedGalleryItems,
											preferencesSnapshot: { gallerySystemItemNames },
											triggerBindings,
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
												imageItems: [
													...scopedGalleryItems,
													...systemGalleryItems,
												],
												draft: customActionGroupDraft,
											})
										: renderActionEditorListWorkspace({
												actionGroupCount: actionEditorModel.actionGroups.length,
												visiblePage: activeActionEditorActionGroupPage,
												listMarkup: renderActionEditorActionCardList({
													actionGroups: actionEditorModel.actionGroups,
													triggerBindings,
													activeFilter: activeActionEditorActionGroupFilter,
													activePage: activeActionEditorActionGroupPage,
													openMenuId: openActionGroupMenuId,
												}),
											})
						}
					</section>
				`.trim()
							: activeSection === "gallery"
								? renderGalleryPanel({
										systemItems: galleryPanelSystemItems,
										galleryItems: scopedGalleryItems,
										usage: galleryUsage,
										openMenuId: openGalleryMenuId,
										preferencesSnapshot: { gallerySystemItemNames },
									})
								: activeSection === "advanced"
									? renderAdvancedDiagnosticsWorkspace({
											localDiagnosticCopy,
											aiDiagnosticsMarkup,
										})
									: "";

	return `
	    <div class="pet-console-shell">
	      <div class="pet-shell-titlebar-drag-region" data-tauri-drag-region aria-hidden="true"></div>
	      ${renderConsoleSidebar({ activeSection })}
	      ${renderConsoleCompactNav({ activeSection })}
	      <main class="pet-console-main" data-console-main-scroll>
	        ${renderConsoleWorkspace({ activeSection, panelMarkup })}
	      </main>
	      ${renderSuiteDeleteConfirmation({ suiteLibrary, pendingDeleteSuiteId })}
	    </div>
	  `.trim();
}
