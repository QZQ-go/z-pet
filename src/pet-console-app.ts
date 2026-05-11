import type { AiConnectionDiagnostic } from "./ai/ai-connection-diagnostic";
import {
	type AiCredentialStore,
	createMemoryAiCredentialStore,
} from "./ai/ai-credential-store";
import { createAiGatewayService } from "./ai/ai-gateway-service";
import {
	type AiTextStreamProviderId,
	listAiProviders,
} from "./ai/ai-provider-registry";
import {
	type AiSettingsConfiguration,
	type AiSettingsSnapshot,
	type AiSettingsStore,
	createStorageAiSettingsStore,
} from "./ai/ai-settings-store";
import { createTauriAiTextStreamRunner } from "./ai/ai-tauri-text-chat-runner";
import {
	createDesktopPetActionEditorModel,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorSuiteActionGroupInput,
	type PetActionGroupSetting,
} from "./pet-action-editor-model";
import {
	createDefaultPetAiPersona,
} from "./pet-ai-persona";
import {
	type PetAppearanceConfig,
	type PetVisualSlot,
	resolveAssetForSlot,
} from "./pet-appearance";
import {
	applySavedAppearanceSources,
	createSuiteScopedAppearanceSources,
} from "./pet-appearance-preferences";
import type { InstalledAssetRegistry } from "./pet-asset-registry";
import type { BundledSystemGalleryItem } from "./pet-bundled-assets";
import { createPetConsoleToastController } from "./pet-console-toast";
import { collectGalleryAssetUsage } from "./pet-gallery-usage";
import {
	loadPetPreferences,
	type PetSuiteLibrary,
	PREFERENCES_KEY,
} from "./pet-preferences";
import { createPetPreferencesService } from "./pet-preferences-service";
import {
	createSuiteScopedBundledGalleryItems,
	createSuiteScopedGalleryItems,
	createSystemGalleryItems,
	isDefaultPetSuite,
	isPetConsoleSection,
	PET_CONSOLE_SECTIONS,
	renderConsoleMetrics,
	renderConsoleSidebar,
	renderGalleryPanel,
	renderPetSuitePanel,
	renderSuiteDeleteConfirmation,
	resolveActivePetSuite,
	shouldHideUserGalleryDuplicateSystemItem,
	type PetConsoleSection,
} from "./console/panels";
import {
	createActionEditorOncePreviewLifecycleController,
	renderActionEditorActionCardList,
	renderActionEditorPickerPage,
	renderCustomActionGroupForm,
	renderCustomActionGroupImagePickerPage,
	type CustomActionGroupDraft,
	type PetActionEditorActionGroupFilter,
} from "./console/action-editor";
import {
	createActionEditorGalleryCatalog,
	createDefaultActionEditorPanelState,
	mountActionEditorPanelInteractions,
	resetActionEditorPickerState,
	type PetActionEditorAssetsPage,
} from "./console/action-editor-panel";
import { renderAiSettingsPanel } from "./console/ai-settings";
import { mountAiSettingsPanelInteractions } from "./console/ai-settings-panel";
import {
	mountDividerPanelInteractions,
	syncDividerPanel as syncConsoleDividerPanel,
} from "./console/divider-panel";
import { mountGalleryPanelInteractions } from "./console/gallery-panel";
import { mountParametersPanelInteractions } from "./console/parameters-panel";
import { mountTraitsPanelInteractions } from "./console/traits-panel";
import { mountSuitePanelInteractions } from "./console/suite-panel";
import {
	createPetTraitsDraftFromPersona,
	renderPetTraitsPanel,
	resolvePetTraitsDisplayName,
	resolvePetTraitsDominantSummary,
	type PetTraitsDraft,
} from "./console/persona";
import { escapeHtml, formatDuration } from "./console/rendering";
import {
	createDefaultSuitePackageExporter,
	createDefaultSuitePackageImporter,
	type PetSuitePackageExporter,
	type PetSuitePackageImporter,
} from "./console/suite-package-actions";

export { downloadSuitePackageArchive } from "./console/suite-package-actions";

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

function createFallbackStorage(): Pick<Storage, "getItem" | "setItem"> {
	const map = new Map<string, string>();

	return {
		getItem(key: string): string | null {
			return map.get(key) ?? null;
		},
		setItem(key: string, value: string): void {
			map.set(key, value);
		},
	};
}

function resolveStorage(
	candidate: Storage | undefined,
): Pick<Storage, "getItem" | "setItem"> {
	if (
		candidate &&
		typeof candidate.getItem === "function" &&
		typeof candidate.setItem === "function"
	) {
		return candidate;
	}

	if (
		window.localStorage &&
		typeof window.localStorage.getItem === "function"
	) {
		return window.localStorage;
	}

	return createFallbackStorage();
}
function renderConsoleMarkup({
	petScale,
	idleRestDelayMs,
	restDurationMs,
	dividerPercent,
	appearance,
	appearanceSources,
	actionEditorActionGroupSettings,
	actionGroups,
	createdActionGroups,
	removedActionEditorActionGroupIds,
	bundledGalleryItems,
	gallerySystemItemNames,
	suiteLibrary,
	traitsDraft,
	aiSettings,
	aiSettingsFormDraft,
	aiModelOptions,
	aiConfigurations,
	activeConfigurationId,
	aiCredentialStore,
	aiConnectionDiagnostic,
	isTestingAiConnection,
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
}: {
	petScale: number;
	idleRestDelayMs: number;
	restDurationMs: number;
	dividerPercent: number;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<
		Record<PetVisualSlot, PetActionGroupSetting>
	>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups: PetActionEditorCreatedActionGroupInput[];
	removedActionEditorActionGroupIds: string[];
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
	aiSettingsFormDraft: AiSettingsSnapshot;
	aiModelOptions: readonly string[];
	aiConfigurations: AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	isTestingAiConnection: boolean;
}): string {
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
	const overrideSummary =
		customizedCount === 0
			? "Ready with default kit"
			: actionEditorOverrideSummary;
	const metricsMarkup = renderConsoleMetrics({
		petScale,
		idleRestDelayMs,
		restDurationMs,
		customizedCount,
	});
	const idlePreviewSrc = resolveAssetForSlot(appearance, "idle").src;
	const shyAreaPercent = 100 - dividerPercent;
	const overviewSummaryRows = PET_CONSOLE_SECTIONS.map((section) => {
		const summaryMeta =
			section.id === "suite"
				? `${activeSuite.name} · ${suiteLibrary.suites.length} 个套组`
				: section.id === "traits"
					? `${resolvePetTraitsDisplayName(traitsDraft)} · ${resolvePetTraitsDominantSummary(traitsDraft)}`
					: section.id === "ai"
						? `${aiSettings.providerId}/${aiSettings.modelId}`
						: section.id === "assets"
							? overrideSummary
							: section.id === "gallery"
								? `System ${galleryPanelSystemItems.length} · User ${scopedGalleryItems.length}`
								: section.id === "parameters"
									? `Idle ${formatDuration(idleRestDelayMs)} · Break ${formatDuration(restDurationMs)}`
									: section.id === "divider"
										? `Head ${dividerPercent}% · Other ${100 - dividerPercent}%`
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
	const panelMarkup =
		activeSection === "overview"
			? `
				<section class="pet-console-panel pet-console-panel--overview" data-console-panel="overview">
					<div class="pet-console-summary-hero" data-console-summary="hero">
						<p class="pet-console-section__eyebrow">Overview</p>
						<h2>Control Panel</h2>
						<p class="pet-console-section__caption">先看当前状态，再进入动作编辑、图库、节奏或高级设置。</p>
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
					? renderPetTraitsPanel({ traitsDraft })
					: activeSection === "ai"
						? renderAiSettingsPanel({
								aiSettings: aiSettingsFormDraft,
								aiModelOptions,
								aiConfigurations,
								activeConfigurationId,
								aiCredentialStore,
								aiConnectionDiagnostic,
								isTestingAiConnection,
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
							<button class="pet-console-button pet-console-button--primary" type="button" data-action-editor-create-group-open>增加动作组</button>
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
								: activeSection === "parameters"
									? `
					<section class="pet-console-panel" data-console-panel="parameters">
						<div class="pet-console-section__header">
							<div class="pet-console-section__heading">
								<p class="pet-console-section__eyebrow">Rhythm</p>
								<h2>节奏控制</h2>
								<p class="pet-console-section__caption">微调桌宠何时进入摸鱼状态，以及每次停留多久后回到待机。</p>
							</div>
						</div>
						${metricsMarkup}
						<div class="pet-console-section__summary" data-console-summary="parameters">
							<p>先调整两条核心节奏滑杆；重置全部属于低频操作，收纳在下方高级设置中。</p>
						</div>
						<div class="pet-console-slider-grid" data-console-primary-controls="parameters">
							<label class="pet-console-field" for="console-idle-rest-delay">
								<div class="pet-console-field__header">
									<span class="pet-console-field__title">空闲切换频率</span>
									<output data-setting-output="idle-rest-delay">${formatDuration(idleRestDelayMs)}</output>
								</div>
								<input id="console-idle-rest-delay" data-setting="idle-rest-delay" type="range" min="5000" max="60000" step="1000" value="${idleRestDelayMs}" />
								<span class="pet-console-field__hint">控制桌宠从待机切换到休息循环的节奏。</span>
							</label>
							<label class="pet-console-field" for="console-rest-duration">
								<div class="pet-console-field__header">
									<span class="pet-console-field__title">摸鱼停留时长</span>
									<output data-setting-output="rest-duration">${formatDuration(restDurationMs)}</output>
								</div>
								<input id="console-rest-duration" data-setting="rest-duration" type="range" min="2000" max="20000" step="500" value="${restDurationMs}" />
								<span class="pet-console-field__hint">决定每次摸鱼动作维持多久后再回到待机姿态。</span>
							</label>
						</div>
						<details data-console-advanced="parameters">
							<summary>高级操作</summary>
							<p>恢复默认会清空当前运行中的素材覆盖，并将休息节奏恢复为预设值，同时保留当前缩放、分割线与图库内容。</p>
							<button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-all">恢复默认</button>
						</details>
					</section>
				`.trim()
									: `
						<section class="pet-console-panel" data-console-panel="divider" data-console-panel-tone="advanced">
							<div class="pet-console-section__header">
								<div class="pet-console-section__heading">
									<p class="pet-console-section__eyebrow">Advanced</p>
									<h2>高级设置</h2>
									<p class="pet-console-section__caption">这里收纳低频技术项。现在可以直接拖动待机预览里的分割线，并继续提供实时标签与本地持久化。</p>
								</div>
							</div>
							<div class="pet-console-divider-grid">
								<div class="pet-console-divider-preview" data-divider-preview style="--divider-percent: ${dividerPercent}">
									<span class="pet-console-divider-preview__help" data-divider-help tabindex="0" aria-label="查看分割线拖动说明" aria-describedby="console-divider-help-tooltip"><svg data-divider-help-icon viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10 8.7v5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="10" cy="5.9" r="1" fill="currentColor"/></svg></span>
									<span class="pet-console-divider-preview__tooltip" id="console-divider-help-tooltip" data-divider-help-tooltip role="tooltip">把鼠标放到预览中的横线上拖动；键盘用户可聚焦横线后用 ↑ / ↓ 或 PageUp / PageDown 调整。</span>
									<p class="pet-console-asset-card__preview-label">Idle preview</p>
									<div class="pet-console-divider-preview__frame" data-divider-preview-frame>
										<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--head" aria-hidden="true"></div>
										<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--body" aria-hidden="true"></div>
										<img
											class="pet-console-divider-preview__image"
											data-divider-preview-image
											src="${idlePreviewSrc}"
											alt="Idle divider preview"
										/>
										<div
											class="pet-console-divider-preview__line"
											data-divider-handle
											role="slider"
											tabindex="0"
											aria-label="调整桌宠分割线"
											aria-orientation="vertical"
											aria-valuemin="0"
											aria-valuemax="100"
											aria-valuenow="${dividerPercent}"
											aria-valuetext="Head area ${dividerPercent}%, Shy area ${shyAreaPercent}%"
											aria-grabbed="false"
										></div>
										<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--head" data-divider-preview-head>
											<span>Head pat</span>
											<strong>${dividerPercent}%</strong>
										</div>
										<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--body" data-divider-preview-body>
											<span>Shy zone</span>
											<strong>${shyAreaPercent}%</strong>
										</div>
									</div>
								</div>
							</div>
						</section>
					`.trim();

	return `
	    <div class="pet-console-shell">
	      ${renderConsoleSidebar({ activeSection })}
	      <main class="pet-console-main">
	        ${panelMarkup}
	      </main>
	      ${renderSuiteDeleteConfirmation({ suiteLibrary, pendingDeleteSuiteId })}
	    </div>
	  `.trim();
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
	const preferencesStorage = resolveStorage(storage);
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
		const scaleMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="scale"]',
		);
		const idleRestDelayMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="idle-rest-delay"]',
		);
		const restDurationMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="rest-duration"]',
		);
		const overrideCountMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="override-count"]',
		);

		if (scaleMetric) {
			scaleMetric.textContent = `${preferences.petScale.toFixed(2)}x`;
		}

		if (idleRestDelayMetric) {
			idleRestDelayMetric.textContent = formatDuration(
				preferences.restConfig.idleRestDelayMs,
			);
		}

		if (restDurationMetric) {
			restDurationMetric.textContent = formatDuration(
				preferences.restConfig.restDurationMs,
			);
		}

		if (overrideCountMetric) {
			overrideCountMetric.textContent = String(
				Object.keys(preferences.appearanceSources).length,
			);
		}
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
