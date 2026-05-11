import {
	type AiConnectionDiagnostic,
	getAiConnectionEndpointKind,
	redactAiConnectionBaseURL,
} from "./ai/ai-connection-diagnostic";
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
	sanitizeAiSettingsSnapshot,
} from "./ai/ai-settings-store";
import { createTauriAiTextStreamRunner } from "./ai/ai-tauri-text-chat-runner";
import {
	createDefaultPetActionEditorSuiteActionGroups,
	createDesktopPetActionEditorModel,
	type PetActionEditorActionGroup,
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
import { getFreeActivityActionTemplateCatalog } from "./pet-applied-actions";
import type { InstalledAssetRegistry } from "./pet-asset-registry";
import type { BundledSystemGalleryItem } from "./pet-bundled-assets";
import { createPetConsoleToastController } from "./pet-console-toast";
import { openPetGalleryPreviewWindow } from "./pet-gallery-preview-window";
import { collectGalleryAssetUsage } from "./pet-gallery-usage";
import {
	getRequiredMotionDurationMsForPresets,
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	type PetActionEffectPreset,
} from "./pet-motion-contract";
import {
	clampDividerPercent,
	clampIdleRestDelayMs,
	clampRestDurationMs,
	loadPetPreferences,
	type PetGalleryItem,
	type PetPreferences,
	type PetSuiteLibrary,
	PREFERENCES_KEY,
	savePetPreferences,
} from "./pet-preferences";
import { createPetPreferencesService } from "./pet-preferences-service";
import { exportActivePetSuitePackageArchive } from "./pet-suite-package-export";
import { importPetSuitePackageArchive } from "./pet-suite-package-import";
import { openPetSuitePackageArchive } from "./pet-suite-package-open";
import { savePetSuitePackageArchive } from "./pet-suite-package-save";
import { createTauriAppDataAssetStoreDriver } from "./pet-tauri-app-data-asset-store";
import {
	canShowSuiteDeleteAction,
	createGalleryDetailWindowOptions,
	createGalleryItemId,
	createSuiteScopedBundledGalleryItems,
	createSuiteScopedGalleryItems,
	createSystemGalleryItems,
	formatGalleryItemName,
	isDefaultPetSuite,
	isPetConsoleSection,
	PET_CONSOLE_SECTIONS,
	renderConsoleMetrics,
	renderConsoleSidebar,
	renderGalleryPanel,
	renderPetSuitePanel,
	renderSuiteDeleteConfirmation,
	resolveActivePetSuite,
	resolveGalleryItemLabel,
	shouldHideUserGalleryDuplicateSystemItem,
	type PetConsoleSection,
	type PetSystemGalleryItem,
} from "./console/panels";
import {
	createActionEditorCreatedActionGroupId,
	createActionEditorPickerItems,
	findActionEditorPickerItemById,
	formatActionEditorActionSummaryMeta,
	getActionEditorActionGroupPageCount,
	getCustomActionGroupSlotOptions,
	renderActionEditorActionCardList,
	renderActionEditorPickerItemsMarkup,
	renderActionEditorPickerPage,
	renderCustomActionGroupForm,
	renderCustomActionGroupImagePickerPage,
	resolveActionEditorActionGroupPanelState,
	resolveActionEditorPickerAppliedItemIdBySrc,
	resolveActionEditorPickerDefaultCurrentItemId,
	resolveActionEditorPickerGalleryMembership,
	resolveActionEditorPickerItemAssetRef,
	resolveActionEditorPickerViewModel,
	type ActionEditorPickerViewModel,
	type CustomActionGroupDraft,
	type PetActionEditorActionGroupFilter,
} from "./console/action-editor";
import { renderAiSettingsPanel } from "./console/ai-settings";
import {
	clampPetTraitScore,
	createPetAiPersonaFromTraitsDraft,
	createPetTraitsDraftFromPersona,
	PET_TRAIT_DIMENSIONS,
	renderPetTraitsPanel,
	resolvePetTraitsDisplayName,
	resolvePetTraitsDominantSummary,
	resolvePetTraitsPreferencePreview,
	type PetTraitDimension,
	type PetTraitsDraft,
} from "./console/persona";
import { escapeHtml, formatDuration } from "./console/rendering";

type PetActionEditorAssetsPage =
	| "list"
	| "picker"
	| "create-group"
	| "create-group-picker";

const ACTION_EDITOR_ACTION_GROUPS_PER_PAGE = 5;
const ACTION_EDITOR_ONCE_PREVIEW_CYCLE_DURATION_MS = 4000;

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

type PetSuitePackageExportResult =
	| { status: "saved"; path: string }
	| { status: "cancelled" }
	| { status: "failed" };

interface PetSuitePackageExporter {
	exportActiveSuite(
		preferences: PetPreferences,
	): Promise<PetSuitePackageExportResult>;
}

type PetSuitePackageImportResult =
	| { status: "imported"; preferences: PetPreferences }
	| { status: "cancelled" }
	| { status: "failed" };

interface PetSuitePackageImporter {
	importSuitePackage(
		preferences: PetPreferences,
	): Promise<PetSuitePackageImportResult>;
}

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
function readFileAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();

		reader.addEventListener(
			"load",
			() => {
				if (typeof reader.result === "string") {
					resolve(reader.result);
					return;
				}

				reject(new Error("Unsupported file reader result"));
			},
			{ once: true },
		);
		reader.addEventListener(
			"error",
			() => reject(reader.error ?? new Error("Failed to read image file")),
			{ once: true },
		);
		reader.readAsDataURL(file);
	});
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

function createDefaultSuitePackageExporter(): PetSuitePackageExporter {
	const driver = createTauriAppDataAssetStoreDriver();

	return {
		async exportActiveSuite(preferences) {
			const archiveBytes = await exportActivePetSuitePackageArchive(
				preferences,
				driver,
			);
			if (!archiveBytes) {
				return { status: "failed" };
			}

			const activeSuite = resolveActivePetSuite(preferences.suiteLibrary);
			const savedPath = await savePetSuitePackageArchive(
				archiveBytes,
				`${sanitizeSuitePackageFileName(activeSuite.name)}.zpet`,
			);

			return savedPath
				? { status: "saved", path: savedPath }
				: { status: "cancelled" };
		},
	};
}

function createDefaultSuitePackageImporter(): PetSuitePackageImporter {
	const driver = createTauriAppDataAssetStoreDriver();

	return {
		async importSuitePackage(preferences) {
			const openedPackage = await openPetSuitePackageArchive();
			if (!openedPackage) {
				return { status: "cancelled" };
			}

			const importedPreferences = await importPetSuitePackageArchive(
				preferences,
				openedPackage.bytes,
				driver,
				{ packageId: openedPackage.packageId },
			);

			return importedPreferences
				? { status: "imported", preferences: importedPreferences }
				: { status: "failed" };
		},
	};
}

function sanitizeSuitePackageFileName(name: string): string {
	const normalizedName = name
		.trim()
		.replace(/[\\/:*?"<>|]+/gu, "-")
		.replace(/\s+/gu, " ")
		.slice(0, 80)
		.trim();

	return normalizedName.length > 0 ? normalizedName : "z-pet-suite";
}

export function downloadSuitePackageArchive(
	bytes: Uint8Array,
	fileName: string,
): void {
	const blob = new Blob([bytes], { type: "application/octet-stream" });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = fileName;
	anchor.rel = "noopener";
	document.body.append(anchor);
	anchor.click();
	anchor.remove();
	setTimeout(() => {
		URL.revokeObjectURL(url);
	}, 0);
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
	let activeActionEditorAssetsPage: PetActionEditorAssetsPage = "list";
	let activeActionEditorPickerActionGroupId: string | null = null;
	let activeActionEditorActionGroupFilter: PetActionEditorActionGroupFilter =
		"all";
	let activeActionEditorActionGroupPage = 1;
	let actionEditorPickerSearchQuery = "";
	let actionEditorPickerCurrentItemId: string | null = null;
	let customActionGroupDraft: CustomActionGroupDraft | null = null;
	let openGalleryMenuId: string | null = null;
	let openSuiteMenuId: string | null = null;
	let openActionGroupMenuId: string | null = null;
	let pendingDeleteSuiteId: string | null = null;
	let traitsDraft = createPetTraitsDraftFromPersona(
		preferences.aiPersona ?? createDefaultPetAiPersona(),
	);
	let galleryRootEventsController: AbortController | null = null;
	let suiteRootEventsController: AbortController | null = null;
	let actionGroupMenuRootEventsController: AbortController | null = null;
	let isExportingSuitePackage = false;
	let isImportingSuitePackage = false;
	const actionEditorOncePreviewTimers = new Set<
		ReturnType<typeof setTimeout>
	>();
	let isApplyingLocalPreferenceWrite = false;
	let detachDividerDragListeners: (() => void) | null = null;

	function clearActionEditorOncePreviewTimers(): void {
		actionEditorOncePreviewTimers.forEach((timerId) => {
			clearTimeout(timerId);
		});
		actionEditorOncePreviewTimers.clear();
	}

	function clearDividerDragListeners(): void {
		detachDividerDragListeners?.();
		detachDividerDragListeners = null;
	}

	function setActionEditorPreviewActionState(preview: HTMLElement): void {
		const actionId = preview.dataset.actionEditorPreviewActionId;

		if (!actionId) {
			return;
		}

		preview.dataset.actionEditorRuntimePreview = "action";
		preview.dataset.petAppliedActionId = actionId;
		preview.dataset.petPlaybackMode = "once";

		const effectPresets = preview.dataset.actionEditorPreviewEffectPresets;
		if (effectPresets && effectPresets.trim().length > 0) {
			preview.dataset.petEffectPresets = effectPresets;
		} else {
			delete preview.dataset.petEffectPresets;
		}

		preview
			.closest<HTMLElement>("[data-action-editor-preview-stage]")
			?.setAttribute("data-action-editor-preview-stage", "runtime-action");
	}

	function setActionEditorPreviewIdleState(preview: HTMLElement): void {
		preview.dataset.actionEditorRuntimePreview = "idle";
		delete preview.dataset.petAppliedActionId;
		delete preview.dataset.petPlaybackMode;
		delete preview.dataset.petEffectPresets;
		preview
			.closest<HTMLElement>("[data-action-editor-preview-stage]")
			?.setAttribute("data-action-editor-preview-stage", "runtime-idle");
	}

	function parseActionEditorPreviewEffectPresets(
		effectPresets: string | undefined,
	): PetActionEffectPreset[] {
		if (!effectPresets) {
			return [];
		}

		return effectPresets
			.split(/\s+/u)
			.filter(
				(preset): preset is PetActionEffectPreset =>
					preset in PET_ACTION_EFFECT_PRESET_SEMANTICS,
			);
	}

	function getActionEditorPreviewOnceDurationMs(preview: HTMLElement): number {
		return Math.max(
			1,
			getRequiredMotionDurationMsForPresets(
				parseActionEditorPreviewEffectPresets(
					preview.dataset.actionEditorPreviewEffectPresets,
				),
			),
		);
	}

	function scheduleActionEditorOncePreviewCycle(preview: HTMLElement): void {
		if (!root.contains(preview)) {
			return;
		}

		const onceDurationMs = getActionEditorPreviewOnceDurationMs(preview);
		const actionTimerId = setTimeout(() => {
			actionEditorOncePreviewTimers.delete(actionTimerId);

			if (!root.contains(preview)) {
				return;
			}

			setActionEditorPreviewIdleState(preview);

			const idleHoldMs = Math.max(
				0,
				ACTION_EDITOR_ONCE_PREVIEW_CYCLE_DURATION_MS - onceDurationMs,
			);
			const restartTimerId = setTimeout(() => {
				actionEditorOncePreviewTimers.delete(restartTimerId);

				if (!root.contains(preview)) {
					return;
				}

				setActionEditorPreviewActionState(preview);
				scheduleActionEditorOncePreviewCycle(preview);
			}, idleHoldMs);

			actionEditorOncePreviewTimers.add(restartTimerId);
		}, onceDurationMs);

		actionEditorOncePreviewTimers.add(actionTimerId);
	}

	function armActionEditorOncePreviewLifecycles(): void {
		Array.from(
			root.querySelectorAll<HTMLElement>(
				'[data-action-editor-runtime-preview="action"][data-pet-playback-mode="once"][data-action-editor-preview-action-id]',
			),
		).forEach((preview) => {
			scheduleActionEditorOncePreviewCycle(preview);
		});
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

	function resetActionEditorPickerState(): void {
		activeActionEditorPickerActionGroupId = null;
		actionEditorPickerSearchQuery = "";
		actionEditorPickerCurrentItemId = null;
	}

	function getAiModelOptions(
		providerId: AiTextStreamProviderId,
	): readonly string[] {
		return (
			listAiProviders().find((provider) => provider.id === providerId)
				?.recommendedModelIds ?? []
		);
	}

	function createDefaultCustomActionGroupDraft(): CustomActionGroupDraft {
		const actionEditorModel = createDesktopPetActionEditorModel({
			appearanceSources: preferences.appearanceSources,
			actionGroupSettings: preferences.actionEditorActionGroupSettings,
			actionGroups: preferences.actionGroups,
			createdActionGroups: preferences.createdActionGroups,
			removedActionEditorActionGroupIds:
				preferences.removedActionEditorActionGroupIds ?? [],
		});
		const slotOptions = getCustomActionGroupSlotOptions(
			actionEditorModel.actionGroups,
			preferences.actionEditorActionGroupSettings,
		);
		const initialActionGroup = slotOptions[0];
		const visualSlot = initialActionGroup?.slot ?? "rest-phone";
		const pickerCatalog = createActionEditorPickerCatalog();
		const initialImageItem = pickerCatalog.allItems[0] ?? null;
		const selectedAppliedActionId =
			initialActionGroup?.editable.selectedAppliedActionId ??
			getFreeActivityActionTemplateCatalog()[0]?.reviewActionId ??
			null;

		return {
			name: initialActionGroup
				? `${initialActionGroup.definition.name} 副本`
				: "新增动作组",
			visualSlot,
			imageItemId: initialImageItem?.id ?? null,
			imageSrc: initialImageItem?.src ?? "",
			durationMs: initialActionGroup?.editable.durationMs ?? 5_000,
			selectedAppliedActionId,
		};
	}

	function openActionEditorPickerForActionGroup(actionGroupId: string): void {
		activeActionEditorAssetsPage = "picker";
		activeActionEditorPickerActionGroupId = actionGroupId;
		actionEditorPickerSearchQuery = "";
		actionEditorPickerCurrentItemId = null;
		openGalleryMenuId = null;
		syncMarkup();
	}

	function createActionEditorPickerCatalog(
		preferencesSnapshot: typeof preferences = preferences,
	): {
		systemItems: PetSystemGalleryItem[];
		galleryItems: PetGalleryItem[];
		allItems: (PetGalleryItem | PetSystemGalleryItem)[];
	} {
		const activeSuite = resolveActivePetSuite(preferencesSnapshot.suiteLibrary);
		const systemItems = createSystemGalleryItems(
			applySavedAppearanceSources(
				appearance,
				createSuiteScopedAppearanceSources({
					appearanceSources: preferencesSnapshot.appearanceSources,
					suiteLibrary: preferencesSnapshot.suiteLibrary,
				}),
			),
			createSuiteScopedBundledGalleryItems(bundledGalleryItems, activeSuite),
		);
		const galleryItems = createSuiteScopedGalleryItems(activeSuite);
		const visibleSystemItems = systemItems.filter(
			(item) =>
				!shouldHideUserGalleryDuplicateSystemItem({
					item,
					galleryItems,
				}),
		);

		return {
			systemItems: visibleSystemItems,
			galleryItems,
			allItems: [...galleryItems, ...visibleSystemItems],
		};
	}

	function refreshActionEditorPickerCatalog(): {
		systemItems: PetSystemGalleryItem[];
		galleryItems: PetGalleryItem[];
		allItems: (PetGalleryItem | PetSystemGalleryItem)[];
	} {
		const latestPreferences = loadPetPreferences(preferencesStorage, {
			installedAssetRegistry,
		});
		syncPreferencesSnapshot(latestPreferences);
		return createActionEditorPickerCatalog(latestPreferences);
	}

	function createGalleryCatalog(
		preferencesSnapshot: typeof preferences = preferences,
	): {
		systemItems: PetSystemGalleryItem[];
		galleryItems: PetGalleryItem[];
		allItems: (PetGalleryItem | PetSystemGalleryItem)[];
	} {
		const catalog = createActionEditorPickerCatalog(preferencesSnapshot);
		const userItemSources = new Set(
			catalog.galleryItems.map((item) => item.src.trim()),
		);
		const systemItems = catalog.systemItems.filter(
			(item) => !userItemSources.has(item.src.trim()),
		);

		return {
			systemItems,
			galleryItems: catalog.galleryItems,
			allItems: [...catalog.galleryItems, ...systemItems],
		};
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

	function syncParameterPanel(): void {
		const idleRestDelayOutput = root.querySelector<HTMLOutputElement>(
			'[data-setting-output="idle-rest-delay"]',
		);
		const restDurationOutput = root.querySelector<HTMLOutputElement>(
			'[data-setting-output="rest-duration"]',
		);

		if (idleRestDelayOutput) {
			idleRestDelayOutput.textContent = formatDuration(
				preferences.restConfig.idleRestDelayMs,
			);
		}

		if (restDurationOutput) {
			restDurationOutput.textContent = formatDuration(
				preferences.restConfig.restDurationMs,
			);
		}

		syncConsoleMetrics();
	}

	function syncActionEditorActionGroupPanel(actionGroupId: string): void {
		const panelState = resolveActionEditorActionGroupPanelState({
			actionGroupId,
			appearance: appearanceConfig,
			appearanceSources: preferences.appearanceSources,
			actionGroupSettings: preferences.actionEditorActionGroupSettings,
			createdActionGroups: preferences.createdActionGroups,
			removedActionEditorActionGroupIds:
				preferences.removedActionEditorActionGroupIds ?? [],
		});

		if (!panelState) {
			return;
		}

		const {
			durationMs,
			statusLabel,
			runtimeActionSummary,
			selectedAppliedActionId,
			selectedTemplatePlaybackLabel,
			previewMediaMarkup,
		} = panelState;
		const summaryMeta = root.querySelector<HTMLElement>(
			`[data-action-editor-summary-meta="${actionGroupId}"]`,
		);
		const statusOutput = root.querySelector<HTMLElement>(
			`[data-settings-status="${actionGroupId}"]`,
		);
		const durationOutput = root.querySelector<HTMLOutputElement>(
			`[data-action-editor-duration-output="${actionGroupId}"]`,
		);
		const durationInput = root.querySelector<HTMLInputElement>(
			`[data-action-editor-duration="${actionGroupId}"]`,
		);
		const actionTemplateSelect = root.querySelector<HTMLSelectElement>(
			`[data-action-editor-action-template="${actionGroupId}"]`,
		);
		const templatePlaybackOutput = root.querySelector<HTMLOutputElement>(
			`[data-action-editor-template-playback="${actionGroupId}"]`,
		);
		const previewWrap = root.querySelector<HTMLElement>(
			`[data-action-editor-preview-trigger="${actionGroupId}"] .pet-console-asset-card__preview-wrap`,
		);

		if (summaryMeta) {
			summaryMeta.setAttribute(
				"data-action-editor-runtime-action-summary",
				runtimeActionSummary,
			);
			summaryMeta.textContent = formatActionEditorActionSummaryMeta({
				durationMs,
				runtimeActionSummary,
				statusLabel,
			});
		}

		if (statusOutput) {
			statusOutput.textContent = statusLabel;
		}

		if (durationOutput) {
			durationOutput.textContent = formatDuration(durationMs);
		}

		if (durationInput) {
			durationInput.value = String(durationMs);
		}

		if (actionTemplateSelect) {
			actionTemplateSelect.value = selectedAppliedActionId ?? "";
		}

		if (templatePlaybackOutput) {
			templatePlaybackOutput.textContent = selectedTemplatePlaybackLabel ?? "";
		}

		if (previewWrap) {
			clearActionEditorOncePreviewTimers();
			previewWrap.innerHTML = `
				<span class="pet-console-asset-card__preview-label">Preview</span>
				${previewMediaMarkup}
				<span
					class="pet-action-editor-action-card__preview-overlay"
					data-action-editor-preview-overlay="${actionGroupId}"
					aria-hidden="true"
				>更换图片</span>
			`.trim();
			armActionEditorOncePreviewLifecycles();
		}
	}

	function syncDividerPanel(): void {
		const dividerPreview = root.querySelector<HTMLElement>(
			"[data-divider-preview]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);
		const dividerHeadLabel = root.querySelector<HTMLElement>(
			"[data-divider-preview-head] strong",
		);
		const dividerBodyLabel = root.querySelector<HTMLElement>(
			"[data-divider-preview-body] strong",
		);
		const shyAreaPercent = 100 - preferences.dividerPercent;

		dividerPreview?.style.setProperty(
			"--divider-percent",
			String(preferences.dividerPercent),
		);
		dividerHandle?.setAttribute(
			"aria-valuenow",
			String(preferences.dividerPercent),
		);
		dividerHandle?.setAttribute(
			"aria-valuetext",
			`Head area ${preferences.dividerPercent}%, Shy area ${shyAreaPercent}%`,
		);

		if (dividerHeadLabel) {
			dividerHeadLabel.textContent = `${preferences.dividerPercent}%`;
		}

		if (dividerBodyLabel) {
			dividerBodyLabel.textContent = `${shyAreaPercent}%`;
		}
	}

	function syncMarkup(): void {
		galleryRootEventsController?.abort();
		galleryRootEventsController = null;
		suiteRootEventsController?.abort();
		suiteRootEventsController = null;
		actionGroupMenuRootEventsController?.abort();
		actionGroupMenuRootEventsController = null;
		clearDividerDragListeners();
		clearActionEditorOncePreviewTimers();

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
			openActionGroupMenuId,
			pendingDeleteSuiteId,
			activeActionEditorAssetsPage,
			activeActionEditorPickerActionGroupId,
			activeActionEditorActionGroupFilter,
			activeActionEditorActionGroupPage,
			actionEditorPickerSearchQuery,
			actionEditorPickerCurrentItemId,
			customActionGroupDraft,
		});
		armActionEditorOncePreviewLifecycles();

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
				openActionGroupMenuId = null;
				pendingDeleteSuiteId = null;
				resetActionEditorPickerState();
				if (target === "assets") {
					activeActionEditorAssetsPage = "list";
				}
				syncMarkup();
			});
		});

		if (activeSection === "traits") {
			const nameInput = root.querySelector<HTMLInputElement>(
				'[data-traits-setting="name"]',
			);
			const speciesInput = root.querySelector<HTMLInputElement>(
				'[data-traits-setting="species"]',
			);
			const roleInput = root.querySelector<HTMLInputElement>(
				'[data-traits-setting="role"]',
			);
			const shortDescriptionInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="shortDescription"]',
			);
			const relationshipInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="relationshipToUser"]',
			);
			const boundariesInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="boundaries"]',
			);
			const speechToneInput = root.querySelector<HTMLInputElement>(
				'[data-traits-setting="speechTone"]',
			);
			const catchphrasesInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="catchphrases"]',
			);
			const exampleLinesInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="exampleLines"]',
			);
			const memorySummaryInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="memorySummary"]',
			);
			const preferredEmotionsInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="preferredEmotions"]',
			);
			const actionBiasesInput = root.querySelector<HTMLTextAreaElement>(
				'[data-traits-setting="actionBiases"]',
			);
			const responseLengthSelect = root.querySelector<HTMLSelectElement>(
				'[data-traits-setting="responseLength"]',
			);
			const personalityInputs = Object.fromEntries(
				PET_TRAIT_DIMENSIONS.map((trait) => [
					trait.id,
					root.querySelector<HTMLInputElement>(
						`[data-traits-setting="${trait.id}"]`,
					),
				]),
			) as Record<PetTraitDimension, HTMLInputElement | null>;

			if (
				!nameInput ||
				!speciesInput ||
				!roleInput ||
				!shortDescriptionInput ||
				!relationshipInput ||
				!boundariesInput ||
				!speechToneInput ||
				!catchphrasesInput ||
				!exampleLinesInput ||
				!memorySummaryInput ||
				!preferredEmotionsInput ||
				!actionBiasesInput ||
				!responseLengthSelect ||
				PET_TRAIT_DIMENSIONS.some((trait) => !personalityInputs[trait.id])
			) {
				throw new Error("Console pet traits controls failed to mount");
			}

			const syncTraitsPanel = (): void => {
				traitsDraft = {
					name: nameInput.value,
					species: speciesInput.value,
					role: roleInput.value,
					shortDescription: shortDescriptionInput.value,
					relationshipToUser: relationshipInput.value,
					boundaries: boundariesInput.value,
					speechTone: speechToneInput.value,
					catchphrases: catchphrasesInput.value,
					exampleLines: exampleLinesInput.value,
					memorySummary: memorySummaryInput.value,
					preferredEmotions: preferredEmotionsInput.value,
					actionBiases: actionBiasesInput.value,
					responseLength:
						responseLengthSelect.value === "short" ||
						responseLengthSelect.value === "medium" ||
						responseLengthSelect.value === "long"
							? responseLengthSelect.value
							: "",
					personality: PET_TRAIT_DIMENSIONS.reduce<
						Record<PetTraitDimension, number>
					>(
						(nextPersonality, trait) => {
							nextPersonality[trait.id] = clampPetTraitScore(
								Number(personalityInputs[trait.id]?.value ?? 50),
							);
							return nextPersonality;
						},
						{
							gentle: 50,
							sharp: 50,
							humor: 50,
							talkative: 50,
						},
					),
				};
				applyLocalPreferenceUpdate(() =>
					preferencesService.setActiveSuitePersona(
						createPetAiPersonaFromTraitsDraft(
							traitsDraft,
							preferences.aiPersona ?? createDefaultPetAiPersona(),
						),
					),
				);

				const nameDisplay = root.querySelector<HTMLElement>(
					'[data-traits-display="name"]',
				);
				const toneDisplay = root.querySelector<HTMLElement>(
					'[data-traits-display="tone"]',
				);
				const preferenceDisplay = root.querySelector<HTMLElement>(
					'[data-traits-display="preference"]',
				);

				if (nameDisplay) {
					nameDisplay.textContent = resolvePetTraitsDisplayName(traitsDraft);
				}

				if (toneDisplay) {
					toneDisplay.textContent =
						resolvePetTraitsDominantSummary(traitsDraft);
				}

				if (preferenceDisplay) {
					preferenceDisplay.textContent =
						resolvePetTraitsPreferencePreview(traitsDraft);
				}

				PET_TRAIT_DIMENSIONS.forEach((trait) => {
					const output = root.querySelector<HTMLOutputElement>(
						`[data-traits-output="${trait.id}"]`,
					);

					if (output) {
						output.textContent = String(traitsDraft.personality[trait.id]);
					}
				});
			};

			nameInput.addEventListener("input", syncTraitsPanel);
			speciesInput.addEventListener("input", syncTraitsPanel);
			roleInput.addEventListener("input", syncTraitsPanel);
			shortDescriptionInput.addEventListener("input", syncTraitsPanel);
			relationshipInput.addEventListener("input", syncTraitsPanel);
			boundariesInput.addEventListener("input", syncTraitsPanel);
			speechToneInput.addEventListener("input", syncTraitsPanel);
			catchphrasesInput.addEventListener("input", syncTraitsPanel);
			exampleLinesInput.addEventListener("input", syncTraitsPanel);
			memorySummaryInput.addEventListener("input", syncTraitsPanel);
			preferredEmotionsInput.addEventListener("input", syncTraitsPanel);
			actionBiasesInput.addEventListener("input", syncTraitsPanel);
			responseLengthSelect.addEventListener("input", syncTraitsPanel);
			responseLengthSelect.addEventListener("change", syncTraitsPanel);
			PET_TRAIT_DIMENSIONS.forEach((trait) => {
				personalityInputs[trait.id]?.addEventListener("input", syncTraitsPanel);
			});
		}

		if (activeSection === "ai") {
			const providerSelect = root.querySelector<HTMLSelectElement>(
				'[data-ai-setting="providerId"]',
			);
			const modelInput = root.querySelector<HTMLInputElement>(
				'[data-ai-setting="modelId"]',
			);
			const baseUrlInput = root.querySelector<HTMLInputElement>(
				'[data-ai-setting="baseURL"]',
			);
			const apiKeyInput = root.querySelector<HTMLInputElement>(
				"[data-ai-credential-input]",
			);
			const saveConfigurationAction = root.querySelector<HTMLButtonElement>(
				"[data-ai-configuration-save]",
			);
			const activateConfigurationActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>(
					"[data-ai-configuration-activate]",
				),
			);
			const deleteConfigurationActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>(
					"[data-ai-configuration-delete]",
				),
			);
			const testConfigurationActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>(
					"[data-ai-configuration-test]",
				),
			);

			if (
				!providerSelect ||
				!modelInput ||
				!apiKeyInput ||
				!saveConfigurationAction
			) {
				throw new Error("Console AI settings controls failed to mount");
			}

			const readAiSettingsFormDraft = (): AiSettingsSnapshot =>
				sanitizeAiSettingsSnapshot({
					providerId: providerSelect.value,
					modelId: modelInput.value,
					baseURL: baseUrlInput?.value,
				});

			const syncAiSettingsFormDraft = (): void => {
				aiSettingsFormDraft = readAiSettingsFormDraft();
				aiConnectionDiagnostic = null;
			};

			providerSelect.addEventListener("change", () => {
				const nextProvider = listAiProviders().find(
					(candidate) => candidate.id === providerSelect.value,
				);

				if (
					nextProvider &&
					nextProvider.id !== aiSettingsFormDraft.providerId
				) {
					modelInput.value = nextProvider.defaultModelId;
				}

				syncAiSettingsFormDraft();
				syncMarkup();
			});
			modelInput.addEventListener("input", syncAiSettingsFormDraft);
			baseUrlInput?.addEventListener("input", syncAiSettingsFormDraft);

			saveConfigurationAction.addEventListener("click", () => {
				const showSaveFailureToast = (): void => {
					toastController.show({
						title: "AI 配置保存失败",
						message: "本机 key 暂时无法写入，请检查凭据存储权限后重试。",
					});
				};

				let savedConfiguration: AiSettingsConfiguration;
				let saveCredential: Promise<void>;

				try {
					savedConfiguration = aiSettingsStore.saveConfiguration(
						readAiSettingsFormDraft(),
					);
					const apiKey = apiKeyInput.value.trim();
					saveCredential =
						apiKey.length > 0
							? Promise.resolve(
									aiCredentialStore.setCredential(
										savedConfiguration.providerId,
										apiKey,
									),
								)
							: Promise.resolve();
				} catch {
					showSaveFailureToast();
					return;
				}

				void saveCredential
					.then(() => {
						aiSettings = aiSettingsStore.getSnapshot();
						aiSettingsFormDraft = { ...aiSettings };
						apiKeyInput.value = "";
						aiConnectionDiagnostic = null;
						syncMarkup();
						toastController.show({
							title: "AI 配置已保存",
							message: "已更新默认 provider、模型和本机 key 状态。",
							tone: "success",
						});
					})
					.catch(showSaveFailureToast);
			});

			activateConfigurationActions.forEach((action) => {
				action.addEventListener("click", () => {
					const configurationId = action.dataset.aiConfigurationActivate;

					if (!configurationId) {
						return;
					}

					aiSettingsStore.activateConfiguration(configurationId);
					aiSettings = aiSettingsStore.getSnapshot();
					aiSettingsFormDraft = { ...aiSettings };
					aiConnectionDiagnostic = null;
					syncMarkup();
				});
			});

			deleteConfigurationActions.forEach((action) => {
				action.addEventListener("click", () => {
					const configurationId = action.dataset.aiConfigurationDelete;

					if (!configurationId) {
						return;
					}

					aiSettingsStore.deleteConfiguration(configurationId);
					aiSettings = aiSettingsStore.getSnapshot();
					aiSettingsFormDraft = { ...aiSettings };
					aiConnectionDiagnostic = null;
					syncMarkup();
				});
			});

			testConfigurationActions.forEach((action) => {
				action.addEventListener("click", () => {
					if (isTestingAiConnection) {
						return;
					}

					const configurationId = action.dataset.aiConfigurationTest;
					const configuration = aiSettingsStore
						.getConfigurations()
						.find((candidate) => candidate.id === configurationId);

					if (!configuration) {
						return;
					}

					isTestingAiConnection = true;
					syncMarkup();
					const connectionTestSnapshot: AiSettingsSnapshot = {
						providerId: configuration.providerId,
						modelId: configuration.modelId,
					};

					if (configuration.baseURL) {
						connectionTestSnapshot.baseURL = configuration.baseURL;
					}

					void aiConnectionTester(connectionTestSnapshot)
						.then((diagnostic) => {
							aiConnectionDiagnostic = diagnostic;
						})
						.catch(() => {
							aiConnectionDiagnostic = {
								ok: false,
								providerId: configuration.providerId,
								modelId: configuration.modelId,
								baseURL: redactAiConnectionBaseURL(configuration.baseURL),
								endpointKind: getAiConnectionEndpointKind(
									configuration.providerId,
									configuration.modelId,
								),
								credentialSource: "missing",
								errorKind: "provider-unavailable",
							};
						})
						.finally(() => {
							isTestingAiConnection = false;
							syncMarkup();
						});
				});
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

			const syncSuiteMenuState = (): void => {
				suiteMenuTriggers.forEach((trigger) => {
					const targetId = trigger.dataset.suiteMenuTrigger;
					trigger.setAttribute(
						"aria-expanded",
						targetId && openSuiteMenuId === targetId ? "true" : "false",
					);
				});

				suiteMenus.forEach((menu) => {
					menu.hidden = menu.dataset.suiteMenu !== openSuiteMenuId;
				});
			};

			suiteRootEventsController = new AbortController();
			const suiteRootSignal = suiteRootEventsController.signal;

			root.addEventListener(
				"click",
				(event) => {
					const target = event.target;

					if (!(target instanceof Element) || openSuiteMenuId === null) {
						return;
					}

					if (
						target.closest("[data-suite-menu]") ||
						target.closest("[data-suite-menu-trigger]")
					) {
						return;
					}

					openSuiteMenuId = null;
					syncSuiteMenuState();
				},
				{ signal: suiteRootSignal },
			);

			root.addEventListener(
				"keydown",
				(event) => {
					if (event.key !== "Escape") {
						return;
					}

					if (pendingDeleteSuiteId !== null) {
						pendingDeleteSuiteId = null;
						syncMarkup();
						return;
					}

					if (openSuiteMenuId === null) {
						return;
					}

					openSuiteMenuId = null;
					syncSuiteMenuState();
				},
				{ signal: suiteRootSignal },
			);

			importAction.addEventListener("click", async () => {
				if (isImportingSuitePackage) {
					return;
				}

				isImportingSuitePackage = true;
				importAction.disabled = true;

				try {
					const importResult =
						await suitePackageImporter.importSuitePackage(preferences);
					if (importResult.status === "cancelled") {
						return;
					}

					if (importResult.status === "failed") {
						toastController.show({
							title: "导入失败",
							message: "导入套组失败，请确认文件完整后重试。",
						});
						return;
					}

					applyLocalPreferenceUpdate(() =>
						preferencesService.replacePreferences(importResult.preferences),
					);
					resetActionEditorPickerState();
					openGalleryMenuId = null;
					openSuiteMenuId = null;
					pendingDeleteSuiteId = null;
					syncMarkup();
					toastController.show({
						title: "套组已导入",
						message: "已导入套组，当前桌宠未切换。",
						tone: "success",
					});
				} catch {
					toastController.show({
						title: "导入失败",
						message: "导入套组失败，请确认文件完整后重试。",
					});
				} finally {
					isImportingSuitePackage = false;
					if (root.contains(importAction)) {
						importAction.disabled = false;
					}
				}
			});

			exportAction.addEventListener("click", async () => {
				if (isExportingSuitePackage) {
					return;
				}

				isExportingSuitePackage = true;
				exportAction.disabled = true;

				try {
					const exportResult =
						await suitePackageExporter.exportActiveSuite(preferences);
					if (exportResult.status === "failed") {
						toastController.show({
							title: "导出失败",
							message: "当前套组素材暂时无法打包，请稍后重试。",
						});
						return;
					}

					if (exportResult.status === "cancelled") {
						toastController.show({
							title: "已取消导出",
							message: "没有写入 .zpet 文件。",
						});
						return;
					}

					toastController.show({
						title: "套组已导出",
						message: exportResult.path,
						tone: "success",
					});
				} catch {
					toastController.show({
						title: "导出失败",
						message: "当前套组素材暂时无法打包，请稍后重试。",
					});
				} finally {
					isExportingSuitePackage = false;
					if (root.contains(exportAction)) {
						exportAction.disabled = false;
					}
				}
			});

			switchActions.forEach((action) => {
				action.addEventListener("click", () => {
					const suiteId = action.dataset.suiteSwitch;

					if (!suiteId || suiteId === preferences.suiteLibrary.activeSuiteId) {
						return;
					}

					const nextPreferences = applyLocalPreferenceUpdate(() =>
						preferencesService.setActiveSuiteId(suiteId),
					);
					const nextSuite = resolveActivePetSuite(nextPreferences.suiteLibrary);

					resetActionEditorPickerState();
					openGalleryMenuId = null;
					openSuiteMenuId = null;
					pendingDeleteSuiteId = null;
					syncMarkup();
					toastController.show({
						title: "桌宠套组已切换",
						message: nextSuite.name,
						tone: "success",
					});
				});
			});

			suiteMenuTriggers.forEach((trigger) => {
				trigger.addEventListener("click", () => {
					const targetId = trigger.dataset.suiteMenuTrigger;

					if (!targetId) {
						return;
					}

					openSuiteMenuId = openSuiteMenuId === targetId ? null : targetId;
					syncSuiteMenuState();
				});
			});

			suiteMenuActions.forEach((action) => {
				action.addEventListener("click", () => {
					const actionType = action.dataset.suiteAction;
					const suiteId = action.dataset.suiteId;

					if (actionType !== "delete" || !suiteId) {
						return;
					}

					const suite = preferences.suiteLibrary.suites.find(
						(candidate) => candidate.id === suiteId,
					);

					if (
						!suite ||
						!canShowSuiteDeleteAction(suite, preferences.suiteLibrary)
					) {
						return;
					}

					openSuiteMenuId = null;
					pendingDeleteSuiteId = suiteId;
					syncMarkup();
				});
			});

			deleteCancelActions.forEach((action) => {
				action.addEventListener("click", () => {
					pendingDeleteSuiteId = null;
					syncMarkup();
				});
			});

			deleteConfirmAction?.addEventListener("click", () => {
				const suiteId = deleteConfirmAction.dataset.suiteDeleteConfirm;
				if (!suiteId) {
					return;
				}

				const suite = preferences.suiteLibrary.suites.find(
					(candidate) => candidate.id === suiteId,
				);

				if (
					!suite ||
					!canShowSuiteDeleteAction(suite, preferences.suiteLibrary)
				) {
					pendingDeleteSuiteId = null;
					syncMarkup();
					return;
				}

				applyLocalPreferenceUpdate(() =>
					preferencesService.deleteSuite(suiteId),
				);
				openSuiteMenuId = null;
				pendingDeleteSuiteId = null;
				resetActionEditorPickerState();
				syncMarkup();
				toastController.show({
					title: "套组已删除",
					message: suite.name,
					tone: "success",
				});
			});

			deleteDialog?.focus();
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

			let lastCommittedIdleRestDelayToastMs =
				preferences.restConfig.idleRestDelayMs;
			let lastCommittedRestDurationToastMs =
				preferences.restConfig.restDurationMs;

			const handleRestConfigChange = (): void => {
				applyLocalPreferenceUpdate(() =>
					preferencesService.setRestConfig({
						...preferences.restConfig,
						idleRestDelayMs: clampIdleRestDelayMs(
							Number(idleRestDelayInput.value),
						),
						restDurationMs: clampRestDurationMs(
							Number(restDurationInput.value),
						),
					}),
				);
				syncParameterPanel();
			};

			idleRestDelayInput.addEventListener("input", handleRestConfigChange);
			restDurationInput.addEventListener("input", handleRestConfigChange);
			idleRestDelayInput.addEventListener("change", () => {
				const nextIdleRestDelayMs = clampIdleRestDelayMs(
					Number(idleRestDelayInput.value),
				);

				if (nextIdleRestDelayMs === lastCommittedIdleRestDelayToastMs) {
					return;
				}

				lastCommittedIdleRestDelayToastMs = nextIdleRestDelayMs;
				toastController.show({
					title: "休息前等待已保存",
					message: formatDuration(nextIdleRestDelayMs),
					tone: "success",
				});
			});
			restDurationInput.addEventListener("change", () => {
				const nextRestDurationMs = clampRestDurationMs(
					Number(restDurationInput.value),
				);

				if (nextRestDurationMs === lastCommittedRestDurationToastMs) {
					return;
				}

				lastCommittedRestDurationToastMs = nextRestDurationMs;
				toastController.show({
					title: "休息时长已保存",
					message: formatDuration(nextRestDurationMs),
					tone: "success",
				});
			});

			resetAllAction.addEventListener("click", () => {
				applyLocalPreferenceUpdate(() =>
					preferencesService.resetSurfaceEditablePreferences(),
				);
				syncMarkup();
			});
		}

		if (activeSection === "gallery") {
			const galleryPanel = root.querySelector<HTMLElement>(
				'[data-console-panel="gallery"]',
			);
			const galleryUploadInput = root.querySelector<HTMLInputElement>(
				"[data-gallery-upload]",
			);
			const galleryPreviewActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-gallery-preview-open]"),
			);
			const galleryMenuTriggers = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-gallery-menu-trigger]"),
			);
			const galleryMenus = Array.from(
				root.querySelectorAll<HTMLElement>("[data-gallery-menu]"),
			);
			const galleryMenuActions = Array.from(
				root.querySelectorAll<HTMLButtonElement>("[data-gallery-action]"),
			);
			if (!galleryPanel) {
				throw new Error("Console gallery controls failed to mount");
			}

			const syncGalleryMenuState = (): void => {
				galleryMenuTriggers.forEach((trigger) => {
					const targetId = trigger.dataset.galleryMenuTrigger;
					trigger.setAttribute(
						"aria-expanded",
						targetId && openGalleryMenuId === targetId ? "true" : "false",
					);
				});

				galleryMenus.forEach((menu) => {
					menu.hidden = menu.dataset.galleryMenu !== openGalleryMenuId;
				});
			};

			galleryRootEventsController = new AbortController();
			const galleryRootSignal = galleryRootEventsController.signal;
			const openGalleryDetailWindow = async (
				itemId: string | null,
			): Promise<void> => {
				const galleryItem = findActionEditorPickerItemById(
					createGalleryCatalog().allItems,
					itemId,
				);

				if (!galleryItem) {
					return;
				}

				openGalleryMenuId = null;
				syncGalleryMenuState();
				await openPetGalleryPreviewWindow(
					createGalleryDetailWindowOptions(galleryItem, {
						gallerySystemItemNames: preferences.gallerySystemItemNames,
					}),
				);
			};

			root.addEventListener(
				"click",
				(event) => {
					const target = event.target;

					if (!(target instanceof Element) || openGalleryMenuId === null) {
						return;
					}

					if (
						target.closest("[data-gallery-menu]") ||
						target.closest("[data-gallery-menu-trigger]")
					) {
						return;
					}

					openGalleryMenuId = null;
					syncGalleryMenuState();
				},
				{ signal: galleryRootSignal },
			);

			root.addEventListener(
				"keydown",
				(event) => {
					if (event.key !== "Escape" || openGalleryMenuId === null) {
						return;
					}

					openGalleryMenuId = null;
					syncGalleryMenuState();
				},
				{ signal: galleryRootSignal },
			);

			galleryPreviewActions.forEach((action) => {
				action.addEventListener("click", async () => {
					await openGalleryDetailWindow(
						action.dataset.galleryPreviewOpen ?? null,
					);
				});
			});

			galleryUploadInput?.addEventListener("change", async () => {
				const files = Array.from(galleryUploadInput.files ?? []);

				if (files.length === 0) {
					return;
				}

				const nextGalleryItems = await Promise.all(
					files.map(async (file) => ({
						id: createGalleryItemId(),
						name: formatGalleryItemName(file.name),
						originalImageName:
							file.name.trim().length > 0 ? file.name.trim() : "Uploaded image",
						userImageName: "",
						src: await readFileAsDataUrl(file),
					})),
				);

				applyLocalPreferenceUpdate(() =>
					preferencesService.setGalleryItems([
						...preferences.galleryItems,
						...nextGalleryItems,
					]),
				);
				openGalleryMenuId = null;
				galleryUploadInput.value = "";
				syncMarkup();
			});

			galleryMenuTriggers.forEach((trigger) => {
				trigger.addEventListener("click", () => {
					const targetId = trigger.dataset.galleryMenuTrigger;

					if (!targetId) {
						return;
					}

					openGalleryMenuId = openGalleryMenuId === targetId ? null : targetId;
					syncGalleryMenuState();
				});
			});

			galleryMenuActions.forEach((action) => {
				action.addEventListener("click", async () => {
					const actionType = action.dataset.galleryAction;
					if (actionType === "details") {
						await openGalleryDetailWindow(action.dataset.galleryItemId ?? null);
						return;
					}

					if (actionType === "delete") {
						applyLocalPreferenceUpdate(() =>
							preferencesService.deleteGalleryItem(
								action.dataset.galleryItemId ?? "",
							),
						);
						openGalleryMenuId = null;
						syncMarkup();
						return;
					}

					openGalleryMenuId = null;
					syncGalleryMenuState();
				});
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

			let lastCommittedDividerPercentToast = preferences.dividerPercent;
			let isDraggingDivider = false;

			const getDividerPercentFromClientY = (clientY: number): number => {
				const rect = dividerPreviewFrame.getBoundingClientRect();

				if (rect.height <= 0) {
					return preferences.dividerPercent;
				}

				return clampDividerPercent(
					Math.round(((clientY - rect.top) / rect.height) * 100),
				);
			};

			const applyDividerPercent = (nextDividerPercent: number): void => {
				const clampedDividerPercent = clampDividerPercent(nextDividerPercent);

				if (clampedDividerPercent === preferences.dividerPercent) {
					return;
				}

				applyLocalPreferenceUpdate(() =>
					preferencesService.setDividerPercent(clampedDividerPercent),
				);
				syncDividerPanel();
			};

			const commitDividerPercentToast = (): void => {
				const nextDividerPercent = preferences.dividerPercent;

				if (nextDividerPercent === lastCommittedDividerPercentToast) {
					return;
				}

				lastCommittedDividerPercentToast = nextDividerPercent;
				toastController.show({
					title: "分区比例已保存",
					message: `Head area ${nextDividerPercent}%`,
					tone: "success",
				});
			};

			const stopDividerDrag = (): void => {
				if (!isDraggingDivider) {
					return;
				}

				isDraggingDivider = false;
				delete dividerPreviewFrame.dataset.dividerDragging;
				dividerHandle.setAttribute("aria-grabbed", "false");
				clearDividerDragListeners();
				commitDividerPercentToast();
			};

			const handleDividerMouseMove = (event: MouseEvent): void => {
				if (!isDraggingDivider) {
					return;
				}

				event.preventDefault();
				applyDividerPercent(getDividerPercentFromClientY(event.clientY));
			};

			const handleDividerMouseUp = (event: MouseEvent): void => {
				if (!isDraggingDivider) {
					return;
				}

				event.preventDefault();
				stopDividerDrag();
			};

			const startDividerDrag = (event: MouseEvent): void => {
				if (event.button !== 0) {
					return;
				}

				event.preventDefault();
				event.stopPropagation();
				clearDividerDragListeners();
				isDraggingDivider = true;
				dividerPreviewFrame.dataset.dividerDragging = "true";
				dividerHandle.setAttribute("aria-grabbed", "true");
				applyDividerPercent(getDividerPercentFromClientY(event.clientY));
				window.addEventListener("mousemove", handleDividerMouseMove);
				window.addEventListener("mouseup", handleDividerMouseUp);
				detachDividerDragListeners = () => {
					window.removeEventListener("mousemove", handleDividerMouseMove);
					window.removeEventListener("mouseup", handleDividerMouseUp);
				};
			};

			const handleDividerKeydown = (event: KeyboardEvent): void => {
				const step = event.shiftKey ? 10 : 1;
				let nextDividerPercent: number | null = null;

				if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
					nextDividerPercent = preferences.dividerPercent - step;
				} else if (event.key === "ArrowDown" || event.key === "ArrowRight") {
					nextDividerPercent = preferences.dividerPercent + step;
				} else if (event.key === "PageUp") {
					nextDividerPercent = preferences.dividerPercent - 10;
				} else if (event.key === "PageDown") {
					nextDividerPercent = preferences.dividerPercent + 10;
				} else if (event.key === "Home") {
					nextDividerPercent = 0;
				} else if (event.key === "End") {
					nextDividerPercent = 100;
				}

				if (nextDividerPercent === null) {
					return;
				}

				event.preventDefault();
				applyDividerPercent(nextDividerPercent);
				commitDividerPercentToast();
			};

			dividerHandle.addEventListener("mousedown", startDividerDrag);
			dividerHandle.addEventListener("keydown", handleDividerKeydown);
		}

		if (activeSection === "assets") {
			const actionEditorModel = createDesktopPetActionEditorModel({
				appearanceSources: preferences.appearanceSources,
				actionGroupSettings: preferences.actionEditorActionGroupSettings,
				actionGroups: preferences.actionGroups,
				createdActionGroups: preferences.createdActionGroups,
				removedActionEditorActionGroupIds:
					preferences.removedActionEditorActionGroupIds ?? [],
			});
			const persistCreatedActionGroups = (
				nextCreatedActionGroups: PetActionEditorCreatedActionGroupInput[],
			): void => {
				applyLocalPreferenceUpdate(() => {
					const nextActionGroups =
						createDefaultPetActionEditorSuiteActionGroups({
							actionGroupSettings: preferences.actionEditorActionGroupSettings,
							createdActionGroups: nextCreatedActionGroups,
							removedActionEditorActionGroupIds:
								preferences.removedActionEditorActionGroupIds ?? [],
						});
					const nextPreferences = {
						...preferences,
						actionGroups: nextActionGroups,
						createdActionGroups: nextCreatedActionGroups,
					};

					savePetPreferences(preferencesStorage, nextPreferences);
					return nextPreferences;
				});
			};
			const persistCreatedActionGroup = (
				actionGroupId: string,
				updateCreatedActionGroup: (
					createdActionGroup: PetActionEditorCreatedActionGroupInput,
				) => PetActionEditorCreatedActionGroupInput,
			): void => {
				const nextCreatedActionGroups = preferences.createdActionGroups.map(
					(createdActionGroup) =>
						createdActionGroup.id === actionGroupId
							? updateCreatedActionGroup(createdActionGroup)
							: createdActionGroup,
				);

				if (nextCreatedActionGroups === preferences.createdActionGroups) {
					return;
				}

				persistCreatedActionGroups(nextCreatedActionGroups);
			};
			const createGroupOpenButton = root.querySelector<HTMLButtonElement>(
				"[data-action-editor-create-group-open]",
			);

			if (!createGroupOpenButton) {
				throw new Error(
					"Console actionEditor create group entry failed to mount",
				);
			}

			createGroupOpenButton.addEventListener("click", () => {
				customActionGroupDraft = createDefaultCustomActionGroupDraft();
				activeActionEditorAssetsPage = "create-group";
				activeActionEditorPickerActionGroupId = null;
				actionEditorPickerSearchQuery = "";
				actionEditorPickerCurrentItemId = null;
				syncMarkup();
			});

			if (activeActionEditorAssetsPage === "create-group") {
				const createGroupForm = root.querySelector<HTMLFormElement>(
					"[data-action-editor-create-group-form]",
				);
				const nameInput = root.querySelector<HTMLInputElement>(
					"[data-action-editor-create-group-name]",
				);
				const imagePreviewTrigger = root.querySelector<HTMLButtonElement>(
					"[data-action-editor-create-group-image-preview-trigger]",
				);
				const stateGroupSelect = root.querySelector<HTMLSelectElement>(
					"[data-action-editor-create-group-state-group]",
				);
				const templateSelect = root.querySelector<HTMLSelectElement>(
					"[data-action-editor-create-group-template]",
				);
				const durationInput = root.querySelector<HTMLInputElement>(
					"[data-action-editor-create-group-duration]",
				);
				const durationOutput = root.querySelector<HTMLOutputElement>(
					"[data-action-editor-create-group-duration-output]",
				);
				const submitButton = root.querySelector<HTMLButtonElement>(
					"[data-action-editor-create-group-submit]",
				);
				const cancelButtons = Array.from(
					root.querySelectorAll<HTMLButtonElement>(
						"[data-action-editor-create-group-cancel]",
					),
				);
				const slotOptions = getCustomActionGroupSlotOptions(
					actionEditorModel.actionGroups,
					preferences.actionEditorActionGroupSettings,
				);

				if (
					!createGroupForm ||
					!nameInput ||
					!imagePreviewTrigger ||
					!stateGroupSelect ||
					!templateSelect ||
					!durationInput ||
					!durationOutput ||
					!submitButton ||
					cancelButtons.length === 0
				) {
					throw new Error(
						"Console actionEditor create group form failed to mount",
					);
				}

				const resolveSelectedActionGroup =
					(): PetActionEditorActionGroup | null => {
						const selectedSlot =
							customActionGroupDraft?.visualSlot ?? slotOptions[0]?.slot;

						return (
							slotOptions.find(
								(actionGroup) => actionGroup.slot === selectedSlot,
							) ?? null
						);
					};

				const returnToActionEditorList = (): void => {
					customActionGroupDraft = null;
					activeActionEditorAssetsPage = "list";
					syncMarkup();
				};
				const syncCustomActionGroupDraftFromControls =
					(): CustomActionGroupDraft | null => {
						const selectedActionGroup = resolveSelectedActionGroup();

						if (!selectedActionGroup) {
							return null;
						}

						const selectedTemplateId = templateSelect.value.trim();
						const availableTemplates = getFreeActivityActionTemplateCatalog();
						const selectedAppliedActionId = availableTemplates.some(
							(action) => action.reviewActionId === selectedTemplateId,
						)
							? selectedTemplateId
							: (availableTemplates[0]?.reviewActionId ?? null);
						const existingDraft =
							customActionGroupDraft ?? createDefaultCustomActionGroupDraft();

						customActionGroupDraft = {
							...existingDraft,
							name:
								nameInput.value.trim() ||
								`${selectedActionGroup.definition.name} 副本`,
							visualSlot: selectedActionGroup.slot,
							durationMs: clampRestDurationMs(Number(durationInput.value)),
							selectedAppliedActionId,
						};

						return customActionGroupDraft;
					};

				nameInput.addEventListener("input", () => {
					syncCustomActionGroupDraftFromControls();
				});
				templateSelect.addEventListener("change", () => {
					syncCustomActionGroupDraftFromControls();
					syncMarkup();
				});
				imagePreviewTrigger.addEventListener("click", () => {
					if (!syncCustomActionGroupDraftFromControls()) {
						return;
					}

					activeActionEditorAssetsPage = "create-group-picker";
					activeActionEditorPickerActionGroupId = null;
					actionEditorPickerSearchQuery = "";
					actionEditorPickerCurrentItemId = null;
					syncMarkup();
				});
				durationInput.addEventListener("input", () => {
					durationOutput.textContent = formatDuration(
						clampRestDurationMs(Number(durationInput.value)),
					);
					syncCustomActionGroupDraftFromControls();
				});
				cancelButtons.forEach((cancelButton) => {
					cancelButton.addEventListener("click", returnToActionEditorList);
				});
				const submitCustomActionGroup = (): void => {
					const selectedActionGroup = resolveSelectedActionGroup();

					if (!selectedActionGroup) {
						return;
					}

					const draft = syncCustomActionGroupDraftFromControls();

					if (!draft) {
						return;
					}

					persistCreatedActionGroups([
						...preferences.createdActionGroups,
						{
							id: createActionEditorCreatedActionGroupId(),
							name: draft.name,
							stateGroupId: "free-activity",
							visualSlot: draft.visualSlot,
							...(draft.assetRef ? { assetRef: draft.assetRef } : {}),
							imageSrc: draft.imageSrc,
							durationMs: draft.durationMs,
							selectedAppliedActionId: draft.selectedAppliedActionId,
						},
					]);
					customActionGroupDraft = null;
					activeActionEditorActionGroupFilter = "free-activity";
					activeActionEditorActionGroupPage = 1;
					returnToActionEditorList();
				};

				createGroupForm.addEventListener("submit", (event) => {
					event.preventDefault();
					submitCustomActionGroup();
				});
				submitButton.addEventListener("click", (event) => {
					event.preventDefault();
					submitCustomActionGroup();
				});
			} else if (activeActionEditorAssetsPage === "create-group-picker") {
				const pickerRoot = root.querySelector<HTMLElement>(
					"[data-action-editor-picker]",
				);
				const backAction = root.querySelector<HTMLElement>(
					"[data-action-editor-picker-back]",
				);
				const pickerSearchInput = root.querySelector<HTMLInputElement>(
					"[data-action-editor-picker-search]",
				);

				if (
					!pickerRoot ||
					!backAction ||
					!pickerSearchInput ||
					!customActionGroupDraft
				) {
					throw new Error(
						"Console custom action-group image picker failed to mount",
					);
				}

				const resolveCreateGroupPickerState =
					(): ActionEditorPickerViewModel => {
						const pickerCatalog = createActionEditorPickerCatalog();
						const pickerItems = createActionEditorPickerItems({
							systemItems: pickerCatalog.systemItems,
							galleryItems: pickerCatalog.galleryItems,
							searchQuery: actionEditorPickerSearchQuery,
							preferencesSnapshot: preferences,
						});
						const appliedItemId = resolveActionEditorPickerAppliedItemIdBySrc({
							imageSrc: customActionGroupDraft?.imageSrc ?? "",
							systemItems: pickerCatalog.systemItems,
							galleryItems: pickerCatalog.galleryItems,
						});

						return {
							pickerItems,
							appliedItemId,
							activeCurrentItemId:
								actionEditorPickerCurrentItemId ??
								resolveActionEditorPickerDefaultCurrentItemId({
									pickerItems,
									galleryItems: pickerCatalog.galleryItems,
									appliedItemId,
								}),
						};
					};

				const syncCreateGroupPickerSubtree = ({
					replaceGrid,
				}: {
					replaceGrid: boolean;
				}): void => {
					const pickerGrid = pickerRoot.querySelector<HTMLElement>(
						".pet-action-editor-picker__grid",
					);
					const pickerState = resolveCreateGroupPickerState();

					pickerRoot.dataset.actionEditorPickerAppliedItem =
						pickerState.appliedItemId ?? "";

					if (pickerSearchInput.value !== actionEditorPickerSearchQuery) {
						pickerSearchInput.value = actionEditorPickerSearchQuery;
					}

					if (!pickerGrid) {
						return;
					}

					if (replaceGrid) {
						pickerGrid.innerHTML = renderActionEditorPickerItemsMarkup({
							...pickerState,
							preferencesSnapshot: preferences,
						});
						attachCreateGroupPickerItemListeners();
						return;
					}

					Array.from(
						pickerGrid.querySelectorAll<HTMLButtonElement>(
							"[data-action-editor-picker-item]",
						),
					).forEach((item) => {
						const itemId = item.dataset.actionEditorPickerItem;

						item.dataset.actionEditorPickerItemCurrent =
							itemId === pickerState.activeCurrentItemId ? "true" : "false";
						item.dataset.actionEditorPickerItemApplied =
							itemId === pickerState.appliedItemId ? "true" : "false";
					});
				};

				const setCreateGroupPickerCurrentItem = (
					itemId: string | null,
				): void => {
					if (actionEditorPickerCurrentItemId === itemId) {
						return;
					}

					actionEditorPickerCurrentItemId = itemId;
					syncCreateGroupPickerSubtree({ replaceGrid: false });
				};

				const attachCreateGroupPickerItemListeners = (): void => {
					Array.from(
						pickerRoot.querySelectorAll<HTMLButtonElement>(
							"[data-action-editor-picker-item]",
						),
					).forEach((item) => {
						const itemId = item.dataset.actionEditorPickerItem;

						if (!itemId) {
							return;
						}

						item.addEventListener("mouseenter", () => {
							setCreateGroupPickerCurrentItem(itemId);
						});
						item.addEventListener("mouseleave", () => {
							setCreateGroupPickerCurrentItem(null);
						});
						item.addEventListener("focus", () => {
							setCreateGroupPickerCurrentItem(itemId);
						});
						item.addEventListener("blur", () => {
							setCreateGroupPickerCurrentItem(null);
						});
						item.addEventListener("click", () => {
							const pickerCatalog = refreshActionEditorPickerCatalog();
							const resolvedItem = findActionEditorPickerItemById(
								pickerCatalog.allItems,
								itemId,
							);

							if (!resolvedItem || !customActionGroupDraft) {
								actionEditorPickerCurrentItemId = null;
								syncMarkup();
								toastController.show({
									title: "选择失败",
									message: "所选图片已无法解析，请重新选择。",
								});
								return;
							}

							customActionGroupDraft = {
								...customActionGroupDraft,
								imageItemId: resolvedItem.id,
								assetRef: resolveActionEditorPickerItemAssetRef(resolvedItem),
								imageSrc: resolvedItem.src,
							};
							activeActionEditorAssetsPage = "create-group";
							resetActionEditorPickerState();
							syncMarkup();
						});
					});
				};

				backAction.addEventListener("click", () => {
					activeActionEditorAssetsPage = "create-group";
					resetActionEditorPickerState();
					syncMarkup();
				});
				pickerSearchInput.addEventListener("input", () => {
					actionEditorPickerSearchQuery = pickerSearchInput.value;
					actionEditorPickerCurrentItemId = null;
					syncCreateGroupPickerSubtree({ replaceGrid: true });
				});

				attachCreateGroupPickerItemListeners();
			} else if (activeActionEditorAssetsPage === "list") {
				const actionCards = Array.from(
					root.querySelectorAll<HTMLElement>(
						"[data-action-editor-action-card]",
					),
				);
				const filterActions = Array.from(
					root.querySelectorAll<HTMLButtonElement>(
						"[data-action-editor-state-filter]",
					),
				);
				const previousPageAction = root.querySelector<HTMLButtonElement>(
					'[data-action-editor-pagination="previous"]',
				);
				const nextPageAction = root.querySelector<HTMLButtonElement>(
					'[data-action-editor-pagination="next"]',
				);
				const resultSummary = root.querySelector<HTMLElement>(
					"[data-action-editor-list-summary]",
				);
				const paginationStatus = root.querySelector<HTMLElement>(
					"[data-action-editor-pagination-status]",
				);
				const actionGroupMenuTriggers = Array.from(
					root.querySelectorAll<HTMLButtonElement>(
						"[data-action-editor-action-group-menu-trigger]",
					),
				);
				const actionGroupMenus = Array.from(
					root.querySelectorAll<HTMLElement>(
						"[data-action-editor-action-group-menu]",
					),
				);
				const actionGroupMenuActions = Array.from(
					root.querySelectorAll<HTMLButtonElement>(
						"[data-action-editor-action-group-menu-action]",
					),
				);

				const syncActionGroupMenuState = (): void => {
					actionGroupMenuTriggers.forEach((trigger) => {
						const targetId = trigger.dataset.actionEditorActionGroupMenuTrigger;
						trigger.setAttribute(
							"aria-expanded",
							targetId && openActionGroupMenuId === targetId ? "true" : "false",
						);
					});

					actionGroupMenus.forEach((menu) => {
						menu.hidden =
							menu.dataset.actionEditorActionGroupMenu !==
							openActionGroupMenuId;
					});
				};

				const getActiveFilterLabel = (): string => {
					const activeAction = filterActions.find(
						(action) =>
							action.dataset.actionEditorStateFilter ===
							activeActionEditorActionGroupFilter,
					);

					return activeAction?.textContent?.trim() ?? "全部";
				};

				const getVisibleCardCandidates = (): HTMLElement[] =>
					actionCards.filter(
						(card) =>
							activeActionEditorActionGroupFilter === "all" ||
							card.dataset.actionEditorStateGroup ===
								activeActionEditorActionGroupFilter,
					);

				const syncActionEditorActionGroupListView = (): void => {
					const candidates = getVisibleCardCandidates();
					const pageCount = getActionEditorActionGroupPageCount(
						candidates.length,
					);
					activeActionEditorActionGroupPage = Math.min(
						Math.max(activeActionEditorActionGroupPage, 1),
						pageCount,
					);
					const startIndex =
						(activeActionEditorActionGroupPage - 1) *
						ACTION_EDITOR_ACTION_GROUPS_PER_PAGE;
					const visibleCards = new Set(
						candidates.slice(
							startIndex,
							startIndex + ACTION_EDITOR_ACTION_GROUPS_PER_PAGE,
						),
					);

					actionCards.forEach((card) => {
						card.hidden = !visibleCards.has(card);
					});

					filterActions.forEach((action) => {
						action.setAttribute(
							"aria-pressed",
							action.dataset.actionEditorStateFilter ===
								activeActionEditorActionGroupFilter
								? "true"
								: "false",
						);
					});

					if (resultSummary) {
						resultSummary.textContent = `${getActiveFilterLabel()} · ${candidates.length} 项`;
					}

					if (paginationStatus) {
						paginationStatus.textContent = `第 ${activeActionEditorActionGroupPage}/${pageCount} 页`;
					}

					if (previousPageAction) {
						previousPageAction.disabled =
							activeActionEditorActionGroupPage <= 1;
					}

					if (nextPageAction) {
						nextPageAction.disabled =
							activeActionEditorActionGroupPage >= pageCount;
					}

					if (openActionGroupMenuId !== null) {
						const openMenuCard = actionCards.find((card) =>
							card.querySelector(
								`[data-action-editor-action-group-menu="${openActionGroupMenuId}"]`,
							),
						);

						if (openMenuCard?.hidden !== false) {
							openActionGroupMenuId = null;
						}
					}

					syncActionGroupMenuState();
				};

				actionGroupMenuRootEventsController = new AbortController();
				const actionGroupMenuRootSignal =
					actionGroupMenuRootEventsController.signal;

				root.addEventListener(
					"click",
					(event) => {
						const target = event.target;

						if (
							!(target instanceof Element) ||
							openActionGroupMenuId === null
						) {
							return;
						}

						if (
							target.closest("[data-action-editor-action-group-menu]") ||
							target.closest("[data-action-editor-action-group-menu-trigger]")
						) {
							return;
						}

						openActionGroupMenuId = null;
						syncActionGroupMenuState();
					},
					{ signal: actionGroupMenuRootSignal },
				);

				root.addEventListener(
					"keydown",
					(event) => {
						if (event.key !== "Escape" || openActionGroupMenuId === null) {
							return;
						}

						openActionGroupMenuId = null;
						syncActionGroupMenuState();
					},
					{ signal: actionGroupMenuRootSignal },
				);

				actionGroupMenuTriggers.forEach((trigger) => {
					trigger.addEventListener("click", () => {
						const targetId = trigger.dataset.actionEditorActionGroupMenuTrigger;

						if (!targetId) {
							return;
						}

						openActionGroupMenuId =
							openActionGroupMenuId === targetId ? null : targetId;
						syncActionGroupMenuState();
					});
				});

				actionGroupMenuActions.forEach((action) => {
					action.addEventListener("click", () => {
						if (action.dataset.actionEditorActionGroupMenuAction !== "delete") {
							openActionGroupMenuId = null;
							syncActionGroupMenuState();
							return;
						}

						const actionGroupId = action.dataset.actionEditorDeleteActionGroup;

						if (!actionGroupId) {
							return;
						}

						applyLocalPreferenceUpdate(() =>
							preferencesService.deleteActionEditorActionGroup(actionGroupId),
						);
						openActionGroupMenuId = null;
						syncMarkup();
					});
				});

				filterActions.forEach((action) => {
					action.addEventListener("click", () => {
						const nextFilter = action.dataset.actionEditorStateFilter;

						if (!nextFilter) {
							return;
						}

						activeActionEditorActionGroupFilter =
							nextFilter as PetActionEditorActionGroupFilter;
						activeActionEditorActionGroupPage = 1;
						syncActionEditorActionGroupListView();
					});
				});

				previousPageAction?.addEventListener("click", () => {
					activeActionEditorActionGroupPage -= 1;
					syncActionEditorActionGroupListView();
				});

				nextPageAction?.addEventListener("click", () => {
					activeActionEditorActionGroupPage += 1;
					syncActionEditorActionGroupListView();
				});

				syncActionEditorActionGroupListView();

				actionCards.forEach((actionCard) => {
					const actionGroupId = actionCard.dataset.actionEditorActionCardId;
					const actionGroup = actionEditorModel.actionGroups.find(
						(candidate) => candidate.id === actionGroupId,
					);

					if (!actionGroupId || !actionGroup) {
						return;
					}
					const slot = actionGroup.slot;

					const chooseLibraryAction =
						actionCard.querySelector<HTMLButtonElement>(
							`[data-action-editor-choose-library="${actionGroupId}"]`,
						);
					const previewTrigger = actionCard.querySelector<HTMLButtonElement>(
						`[data-action-editor-preview-trigger="${actionGroupId}"]`,
					);
					const resetAction = actionCard.querySelector<HTMLButtonElement>(
						`[data-action-editor-reset-action-group-image="${actionGroupId}"]`,
					);
					const durationInput = actionCard.querySelector<HTMLInputElement>(
						`[data-action-editor-duration="${actionGroupId}"]`,
					);
					const actionTemplateSelect =
						actionCard.querySelector<HTMLSelectElement>(
							`[data-action-editor-action-template="${actionGroupId}"]`,
						);

					if (
						!chooseLibraryAction ||
						!previewTrigger ||
						!resetAction ||
						!durationInput ||
						!actionTemplateSelect
					) {
						throw new Error(
							`Console actionEditor controls for ${slot} failed to mount`,
						);
					}

					const persistActionGroupSettings = (): void => {
						if (actionGroup.source === "user") {
							persistCreatedActionGroup(
								actionGroup.id,
								(createdActionGroup) => ({
									...createdActionGroup,
									durationMs: clampRestDurationMs(Number(durationInput.value)),
									selectedAppliedActionId: actionTemplateSelect.value || null,
								}),
							);
							return;
						}

						applyLocalPreferenceUpdate(() =>
							preferencesService.setActionEditorActionGroupSetting(slot, {
								durationMs: clampRestDurationMs(Number(durationInput.value)),
								selectedAppliedActionId: actionTemplateSelect.value || null,
							}),
						);
					};

					const persistDurationSettings = (): void => {
						persistActionGroupSettings();
						syncActionEditorActionGroupPanel(actionGroup.id);
					};

					const persistSelectedAction = (): void => {
						persistActionGroupSettings();
						syncActionEditorActionGroupPanel(actionGroup.id);
					};
					const actionGroupTitle =
						actionCard.querySelector<HTMLElement>("h3")?.textContent?.trim() ??
						slot;
					let lastCommittedDurationToastMs = clampRestDurationMs(
						Number(durationInput.value),
					);

					chooseLibraryAction.addEventListener("click", () => {
						openActionEditorPickerForActionGroup(actionGroup.id);
					});

					previewTrigger.addEventListener("click", () => {
						openActionEditorPickerForActionGroup(actionGroup.id);
					});

					resetAction.addEventListener("click", () => {
						if (actionGroup.source === "user") {
								persistCreatedActionGroup(
									actionGroup.id,
									(createdActionGroup) => {
										const {
											assetRef: _removedAssetRef,
											imageSrc: _removedImageSrc,
											...nextCreatedActionGroup
										} =
											createdActionGroup;
										return nextCreatedActionGroup;
									},
								);
						} else {
							applyLocalPreferenceUpdate(() =>
								preferencesService.resetAppearanceSource(slot),
							);
						}
						actionEditorPickerCurrentItemId = null;
						syncMarkup();
						toastController.show({
							title: "已恢复默认图片",
							message: actionGroupTitle,
							tone: "success",
						});
					});

					durationInput.addEventListener("input", persistDurationSettings);
					durationInput.addEventListener("change", () => {
						const nextDurationMs = clampRestDurationMs(
							Number(durationInput.value),
						);

						if (nextDurationMs === lastCommittedDurationToastMs) {
							return;
						}

						lastCommittedDurationToastMs = nextDurationMs;
						toastController.show({
							title: "停留时长已保存",
							message: `${actionGroupTitle} · ${formatDuration(nextDurationMs)}`,
							tone: "success",
						});
					});
					actionTemplateSelect.addEventListener("change", () => {
						persistSelectedAction();
						toastController.show({
							title: "动作模板已保存",
							message:
								actionTemplateSelect.selectedOptions[0]?.textContent?.trim() ??
								actionGroupTitle,
							tone: "success",
						});
					});
				});
			} else if (
				activeActionEditorAssetsPage === "picker" &&
				activeActionEditorPickerActionGroupId
			) {
				const actionGroup = actionEditorModel.actionGroups.find(
					(candidate) => candidate.id === activeActionEditorPickerActionGroupId,
				);

				if (!actionGroup) {
					activeActionEditorAssetsPage = "list";
					resetActionEditorPickerState();
					syncMarkup();
					return;
				}

				const slot = actionGroup.slot;
	const appliedImageSrc =
		actionGroup.source === "user"
			? (actionGroup.resolvedVisual?.src ??
				resolveAssetForSlot(appearanceConfig, slot).src)
			: undefined;
				const backAction = root.querySelector<HTMLElement>(
					"[data-action-editor-picker-back]",
				);
				const pickerSearchInput = root.querySelector<HTMLInputElement>(
					"[data-action-editor-picker-search]",
				);
				const pickerRoot = root.querySelector<HTMLElement>(
					"[data-action-editor-picker]",
				);

				if (!backAction || !pickerSearchInput || !pickerRoot) {
					throw new Error(
						`Console actionEditor picker page for ${slot} failed to mount`,
					);
				}

				const resolveActionEditorPickerState =
					(): ActionEditorPickerViewModel => {
						const pickerCatalog = createActionEditorPickerCatalog();

						return resolveActionEditorPickerViewModel({
							slot,
							appearance: appearanceConfig,
							appliedImageSrc,
							systemItems: pickerCatalog.systemItems,
							galleryItems: pickerCatalog.galleryItems,
							searchQuery: actionEditorPickerSearchQuery,
							preferencesSnapshot: preferences,
							currentItemId: actionEditorPickerCurrentItemId,
						});
					};

				const syncActionEditorPickerSubtree = ({
					replaceGrid,
				}: {
					replaceGrid: boolean;
				}): void => {
					const pickerGrid = pickerRoot.querySelector<HTMLElement>(
						".pet-action-editor-picker__grid",
					);
					const pickerState = resolveActionEditorPickerState();

					pickerRoot.dataset.actionEditorPickerAppliedItem =
						pickerState.appliedItemId ?? "";

					if (pickerSearchInput.value !== actionEditorPickerSearchQuery) {
						pickerSearchInput.value = actionEditorPickerSearchQuery;
					}

					if (!pickerGrid) {
						return;
					}

					if (replaceGrid) {
						pickerGrid.innerHTML = renderActionEditorPickerItemsMarkup({
							...pickerState,
							preferencesSnapshot: preferences,
						});
						attachActionEditorPickerItemListeners();
						return;
					}

					Array.from(
						pickerGrid.querySelectorAll<HTMLButtonElement>(
							"[data-action-editor-picker-item]",
						),
					).forEach((item) => {
						const itemId = item.dataset.actionEditorPickerItem;

						item.dataset.actionEditorPickerItemCurrent =
							itemId === pickerState.activeCurrentItemId ? "true" : "false";
						item.dataset.actionEditorPickerItemApplied =
							itemId === pickerState.appliedItemId ? "true" : "false";
					});
				};

				const setActionEditorPickerCurrentItem = (
					itemId: string | null,
				): void => {
					if (actionEditorPickerCurrentItemId === itemId) {
						return;
					}

					actionEditorPickerCurrentItemId = itemId;
					syncActionEditorPickerSubtree({ replaceGrid: false });
				};

				const attachActionEditorPickerItemListeners = (): void => {
					Array.from(
						pickerRoot.querySelectorAll<HTMLButtonElement>(
							"[data-action-editor-picker-item]",
						),
					).forEach((item) => {
						const itemId = item.dataset.actionEditorPickerItem;

						if (!itemId) {
							return;
						}

						item.addEventListener("mouseenter", () => {
							setActionEditorPickerCurrentItem(itemId);
						});

						item.addEventListener("mouseleave", () => {
							setActionEditorPickerCurrentItem(null);
						});

						item.addEventListener("focus", () => {
							setActionEditorPickerCurrentItem(itemId);
						});

						item.addEventListener("blur", () => {
							setActionEditorPickerCurrentItem(null);
						});

						item.addEventListener("click", () => {
							const pickerCatalog = refreshActionEditorPickerCatalog();
							const resolvedItem = findActionEditorPickerItemById(
								pickerCatalog.allItems,
								itemId,
							);

							if (!resolvedItem) {
								actionEditorPickerCurrentItemId = null;
								syncMarkup();
								toastController.show({
									title: "应用失败",
									message: "所选图片已无法解析，请重新选择。",
								});
								return;
							}

							const resolvedItemTitle = resolveGalleryItemLabel(resolvedItem, {
								gallerySystemItemNames: preferences.gallerySystemItemNames,
								});
								if (actionGroup.source === "user") {
									applyLocalPreferenceUpdate(() =>
										preferencesService.setCreatedActionGroupAsset(
											actionGroup.id,
											{
												assetRef: resolveActionEditorPickerItemAssetRef(resolvedItem),
												imageSrc: resolvedItem.src,
												galleryItem:
													resolveActionEditorPickerGalleryMembership(resolvedItem),
											},
										),
									);
								} else {
								applyLocalPreferenceUpdate(() =>
									preferencesService.setAppearanceSource(
										slot,
										resolvedItem.src,
									),
								);
							}
							activeActionEditorAssetsPage = "list";
							resetActionEditorPickerState();
							syncMarkup();
							toastController.show({
								title: "图片已应用",
								message: resolvedItemTitle,
								tone: "success",
							});
						});
					});
				};

				backAction.addEventListener("click", () => {
					activeActionEditorAssetsPage = "list";
					resetActionEditorPickerState();
					syncMarkup();
				});

				pickerSearchInput.addEventListener("input", () => {
					actionEditorPickerSearchQuery = pickerSearchInput.value;
					actionEditorPickerCurrentItemId = null;
					syncActionEditorPickerSubtree({ replaceGrid: true });
				});

				attachActionEditorPickerItemListeners();
			}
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
		actionGroupMenuRootEventsController?.abort();
		suiteRootEventsController = null;
		actionGroupMenuRootEventsController = null;
		clearDividerDragListeners();
		clearActionEditorOncePreviewTimers();
		unsubscribePreferences();
		window.removeEventListener("storage", handleStorage);
		toastController.destroy();
	};
}
