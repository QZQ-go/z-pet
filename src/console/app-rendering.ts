import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type { ConsoleLocalDiagnosticSummary } from "../diagnostics/local-diagnostics-copy";
import type {
	AiSettingsConfiguration,
	AiSettingsSnapshot,
	AiTitleTaskModelConfig,
} from "../ai/ai-settings-store";
import type { AiFailureDiagnosticSummary } from "../chat/conversation-store";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormMode,
	ConsoleAiSettingsFormStage,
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
import type { PetSuiteLibrary } from "../state/pet-preferences";
import type { PetTriggerBindings } from "../state/pet-trigger-bindings";
import {
	renderActionEditorActionCardList,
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
	PET_CONSOLE_SECTIONS,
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
	resolvePetTraitsDisplayName,
	resolvePetTraitsIdentitySummary,
	type PetTraitsDraft,
} from "./persona";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export interface RenderConsoleMarkupOptions {
	petScale: number;
	dividerPercent: number;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<
		Record<PetVisualSlot, PetActionGroupSetting>
	>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups: PetActionEditorCreatedActionGroupInput[];
	removedActionEditorActionGroupIds: string[];
	triggerBindings: PetTriggerBindings;
	activeSection: PetConsoleSection;
	openGalleryMenuId: string | null;
	openSuiteMenuId: string | null;
	openActionGroupMenuId: string | null;
	pendingDeleteSuiteId: string | null;
	activeActionEditorAssetsPage: PetActionEditorAssetsPage;
	activeActionEditorPickerActionGroupId: string | null;
	activeActionEditorActionGroupFilter: PetActionEditorActionGroupFilter;
	activeActionEditorActionGroupPage: number;
	actionEditorPickerSearchQuery: string;
	actionEditorPickerCurrentItemId: string | null;
	customActionGroupDraft: CustomActionGroupDraft | null;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	gallerySystemItemNames: Record<string, string>;
	suiteLibrary: PetSuiteLibrary;
	traitsDraft: PetTraitsDraft;
	aiSettings: AiSettingsSnapshot;
	aiSettingsFormDraft: ConsoleAiSettingsFormDraft;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsFormStage: ConsoleAiSettingsFormStage;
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

export function renderConsoleMarkup({
	petScale,
	dividerPercent,
	appearance,
	appearanceSources,
	actionEditorActionGroupSettings,
	actionGroups,
	createdActionGroups,
	removedActionEditorActionGroupIds,
	triggerBindings,
	bundledGalleryItems,
	gallerySystemItemNames,
	suiteLibrary,
	traitsDraft,
	aiSettings,
	aiSettingsFormDraft,
	aiSettingsFormMode,
	aiSettingsFormStage,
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
	activeActionEditorActionGroupFilter,
	activeActionEditorActionGroupPage,
	actionEditorPickerSearchQuery,
	actionEditorPickerCurrentItemId,
	customActionGroupDraft,
}: RenderConsoleMarkupOptions): string {
	const customizedCount = Object.keys(appearanceSources).length;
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
		removedActionEditorActionGroupIds,
	});
	const actionEditorOverrideSummary = `${actionEditorModel.actionGroups.length} 个动作组 · ${customizedCount} 个图片覆盖`;
	const activeActionEditorPickerActionGroup =
		activeActionEditorPickerActionGroupId === null
			? null
			: (actionEditorModel.actionGroups.find(
					(actionGroup) =>
						actionGroup.id === activeActionEditorPickerActionGroupId,
				) ?? null);
	const activeAiConfiguration = aiConfigurations.find(
		(configuration) => configuration.id === activeConfigurationId,
	);
	const overrideSummary =
		customizedCount === 0
			? "Ready with default kit"
			: actionEditorOverrideSummary;
	const overviewSummaryRows = PET_CONSOLE_SECTIONS.filter(
		(section) => section.id !== "advanced",
	).map((section) => {
		const summaryMeta =
			section.id === "suite"
				? `${activeSuite.name} · ${suiteLibrary.suites.length} 个套组`
				: section.id === "traits"
					? `${resolvePetTraitsDisplayName(traitsDraft)} · ${resolvePetTraitsIdentitySummary(traitsDraft)}`
					: section.id === "ai"
						? `${activeAiConfiguration?.serviceName ?? aiSettings.providerId}/${aiSettings.modelId}`
						: section.id === "assets"
							? overrideSummary
							: section.id === "gallery"
								? `System ${galleryPanelSystemItems.length} · User ${scopedGalleryItems.length}`
								: `Scale ${petScale.toFixed(2)}x`;

		return `
			<button
				class="pet-console-summary-row"
				type="button"
				data-console-target="${section.id}"
				data-console-summary-row
			>
				<span class="pet-console-summary-row__copy">
					<strong>${escapeHtml(section.title)}</strong>
					<small>${escapeHtml(section.summary)}</small>
				</span>
				<span class="pet-console-summary-row__meta">${escapeHtml(summaryMeta)}</span>
			</button>
		`;
	}).join("");
	const localDiagnosticCopy =
		localDiagnosticSummary.eventCount > 0
			? `最近 ${localDiagnosticSummary.eventCount} 条 renderer 诊断；native 诊断会在复制时读取。`
			: "当前窗口还没有 renderer 诊断；复制时仍会尝试读取 native 诊断。";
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
		activeSection === "overview"
			? `
				<section class="pet-console-panel pet-console-panel--overview" data-console-panel="overview">
					<div class="pet-console-summary-hero" data-console-summary="hero">
						<p class="pet-console-section__eyebrow">Overview</p>
						<h2>Control Panel</h2>
						<p class="pet-console-section__caption">先看当前状态，再进入桌宠属性、动作编辑、AI 设置或图库。</p>
					</div>
						<div class="pet-console-summary-list" aria-label="Current configuration summary">
							${overviewSummaryRows}
						</div>
					</section>
				`.trim()
			: activeSection === "suite"
				? renderPetSuitePanel({
						suiteLibrary,
						openMenuId: openSuiteMenuId,
					})
				: activeSection === "traits"
					? renderPetTraitsPanel({ dividerPercent, traitsDraft })
					: activeSection === "ai"
						? renderAiSettingsPanel({
								aiSettings: aiSettingsFormDraft,
								aiSettingsFormMode,
								aiSettingsFormStage,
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
								<p class="pet-console-section__caption">默认直接展示动作组平铺卡片；图片覆盖继续即时写入偏好并同步到当前桌宠外观，选择器返回后回到同一平铺列表。</p>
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
										: renderActionEditorActionCardList({
												actionGroups: actionEditorModel.actionGroups,
												appearance,
												triggerBindings,
												activeFilter: activeActionEditorActionGroupFilter,
												activePage: activeActionEditorActionGroupPage,
												openMenuId: openActionGroupMenuId,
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
									? `
					<section class="pet-console-panel" data-console-panel="advanced">
						<div class="pet-console-section__header">
							<div class="pet-console-section__heading">
								<p class="pet-console-section__eyebrow">Advanced</p>
								<h2>高级</h2>
								<p class="pet-console-section__caption">低频排障入口集中放在这里，普通设置区只保留用户需要持续理解的配置。</p>
							</div>
						</div>
						<div class="pet-console-section__summary" data-local-diagnostic-summary>
							<p><strong>诊断与排障</strong></p>
							<p>${escapeHtml(localDiagnosticCopy)}</p>
							<div class="pet-ai-diagnostic-copy">
								<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-local-diagnostic-copy>复制本机诊断</button>
								<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-local-diagnostic-clear>清除本机诊断</button>
							</div>
						</div>
						<div class="pet-console-section__summary" data-ai-diagnostic-summary>
							<p><strong>AI 诊断</strong></p>
							<p>这里集中放置连接测试、聊天动作 trace 和最近聊天失败等脱敏排障信息。</p>
						</div>
						${aiDiagnosticsMarkup}
					</section>
				`.trim()
									: "";

	return `
	    <div class="pet-console-shell">
	      <div class="pet-shell-titlebar-drag-region" data-tauri-drag-region aria-hidden="true"></div>
	      ${renderConsoleSidebar({ activeSection })}
	      <main class="pet-console-main">
	        ${panelMarkup}
	      </main>
	      ${renderSuiteDeleteConfirmation({ suiteLibrary, pendingDeleteSuiteId })}
	    </div>
	  `.trim();
}
