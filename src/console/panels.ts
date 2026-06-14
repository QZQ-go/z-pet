import {
	getPetSlotBindings,
	type PetAppearanceConfig,
	type PetVisualSlot,
	resolveAssetForSlot,
} from "../asset-store/pet-appearance";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import {
	type GalleryAssetUsageMap,
	type GalleryAssetUsageReference,
	type GalleryAssetUsageState,
	resolveGalleryItemUsage,
} from "../gallery/pet-gallery-usage";
import type { OpenPetGalleryPreviewWindowOptions } from "../shell/pet-gallery-preview-window";
import {
	isTemplateSeededSuite,
	type PetGalleryItem,
	type PetPreferences,
	type PetSuite,
	type PetSuiteLibrary,
	projectPetSuitePolicy,
} from "../state/pet-preferences";
import {
	DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	type InstalledAssetStoreIndex,
} from "../asset-store/pet-installed-asset-store";
import { DEFAULT_SYSTEM_ASSET_IDS } from "../asset-store/pet-asset-registry";
import { renderPetMotionLayerStack } from "../runtime/pet-stage";
import { getPetActionEditorActionGroupDefinition } from "../suite/pet-action-editor-model";
import { escapeHtml } from "./rendering";
import {
	formatSuiteSizeLabel,
	projectPetSuiteCardSummary,
	type PetSuiteCardSummary,
} from "./suite-card-summary";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

type PetGalleryOrigin = "system" | "user";

function resolveGalleryUsageSlotLabel(slot: PetVisualSlot): string {
	return getPetActionEditorActionGroupDefinition(slot)?.name ?? slot;
}

function formatGalleryUsageReference(
	reference: GalleryAssetUsageReference,
): string {
	const suitePrefix = reference.suiteName.trim()
		? `${reference.suiteName.trim()}的`
		: "";

	if (reference.kind === "action-group") {
		const actionGroupName = reference.actionGroupName?.trim() ||
			resolveGalleryUsageSlotLabel(reference.slot);
		return `${suitePrefix}${actionGroupName}`;
	}

	return `${suitePrefix}${resolveGalleryUsageSlotLabel(reference.slot)}外观`;
}

function formatGalleryLockedReason(
	itemUsage: GalleryAssetUsageState | null,
): string {
	if (!itemUsage?.locked) {
		return "";
	}

	const referenceLabels = itemUsage.references
		.map(formatGalleryUsageReference)
		.filter((label) => label.length > 0);

	if (referenceLabels.length === 0) {
		return "当前有动作或外观正在使用，解除引用后可删除";
	}

	const visibleReferenceLabels = referenceLabels.slice(0, 2);
	const overflowCount = referenceLabels.length - visibleReferenceLabels.length;
	const referenceSummary = overflowCount > 0
		? `${visibleReferenceLabels.join("、")}等 ${referenceLabels.length} 处`
		: visibleReferenceLabels.join("、");

	return `正在被${referenceSummary}引用，先到动作编辑解除引用后可删除`;
}

export const PET_CONSOLE_SECTIONS = [
	{
		id: "traits",
		group: "regular",
		title: "桌宠属性",
		eyebrow: "Traits",
		summary: "定义名字、性格与个人偏好。",
	},
	{
		id: "suite",
		group: "regular",
		title: "桌宠套组",
		eyebrow: "Suite",
		summary: "查看本机套组，并切换当前正在使用的桌宠。",
	},
	{
		id: "ai",
		group: "regular",
		title: "AI 设置",
		eyebrow: "AI",
		summary: "连接 provider、选择模型并保存本机凭据。",
	},
	{
		id: "assets",
		group: "regular",
		title: "动作编辑",
		eyebrow: "Assets",
		summary: "平铺查看并编辑动作组。",
	},
	{
		id: "gallery",
		group: "regular",
		title: "图片库",
		eyebrow: "Gallery",
		summary: "浏览系统图片，并管理上传图库。",
	},
	{
		id: "advanced",
		group: "maintenance",
		title: "诊断",
		eyebrow: "Diagnostics",
		summary: "复制脱敏排障摘要，清除本机诊断记录。",
	},
] as const;

export type PetConsoleSection = (typeof PET_CONSOLE_SECTIONS)[number]["id"];
type PetConsoleSectionGroup = (typeof PET_CONSOLE_SECTIONS)[number]["group"];

const PET_CONSOLE_SECTION_GROUPS: readonly {
	id: PetConsoleSectionGroup;
	title: string;
}[] = [
	{ id: "regular", title: "常规" },
	{ id: "maintenance", title: "维护" },
];

export interface PetSystemGalleryItem {
	id: string;
	assetId?: string;
	title: string;
	description: string;
	src: string;
}

const PET_GALLERY_SYSTEM_COPY: Record<
	PetVisualSlot,
	{ title: string; description: string }
> = {
	idle: {
		title: "待机默认",
		description: "系统默认的静息姿态。",
	},
	working: {
		title: "工作状态",
		description: "系统工作中的展示素材。",
	},
	"rest-phone": {
		title: "自由活动 · 手机",
		description: "系统自由活动中的拿手机动作。",
	},
	"rest-tiptoe": {
		title: "自由活动 · 踮脚",
		description: "系统自由活动中的踮脚动作。",
	},
	"rest-popsicle": {
		title: "自由活动 · 冰棍",
		description: "系统自由活动中的吃冰棍动作。",
	},
	"rest-looking": {
		title: "自由活动 · 张望",
		description: "系统自由活动中的张望动作。",
	},
	"feedback-head-pat": {
		title: "交互反馈 · 摸头",
		description: "系统保留的摸头反馈素材。",
	},
	"feedback-shy": {
		title: "交互反馈 · 害羞",
		description: "系统保留的害羞反馈素材。",
	},
	"feedback-phone-call": {
		title: "交互反馈 · 电话",
		description: "系统保留的电话反馈素材。",
	},
	"feedback-thinking": {
		title: "交互反馈 · 思考",
		description: "聊天等待模型回复时使用的思考反馈素材。",
	},
	expression: {
		title: "表情 · 星星眼",
		description: "LLM 受控触发的基础表情素材。",
	},
	"expression-singing": {
		title: "表情 · 唱歌",
		description: "LLM 受控触发的唱歌表情素材。",
	},
	"expression-crying": {
		title: "表情 · 大哭",
		description: "LLM 受控触发的大哭表情素材。",
	},
	"expression-angry": {
		title: "表情 · 生气",
		description: "LLM 受控触发的生气表情素材。",
	},
	"expression-happy": {
		title: "表情 · 开心",
		description: "LLM 受控触发的开心表情素材。",
	},
	"expression-sleepy": {
		title: "表情 · 困倦",
		description: "LLM 受控触发的困倦表情素材。",
	},
	"expression-smug": {
		title: "表情 · 得意",
		description: "LLM 受控触发的得意表情素材。",
	},
	"expression-confused": {
		title: "表情 · 疑惑",
		description: "LLM 受控触发的疑惑表情素材。",
	},
};

export function resolveActivePetSuite(suiteLibrary: PetSuiteLibrary): PetSuite {
	return (
		suiteLibrary.suites.find(
			(suite) => suite.id === suiteLibrary.activeSuiteId,
		) ?? suiteLibrary.suites[0]
	);
}

export function formatSuiteCardMeta(suite: PetSuite): string {
	const overrideCount = new Set([
		...Object.keys(suite.appearanceRefs),
		...Object.keys(suite.appearanceSources),
	]).size;
	const createdActionGroupCount = suite.createdActionGroups.length;

	return `${overrideCount} 个图片覆盖 · ${createdActionGroupCount} 个新增动作组`;
}

function renderSuitePreview(summary: PetSuiteCardSummary): string {
	const previewSources = summary.previewSources.slice(0, 6);

	if (
		summary.configuredSlotCount === 0 &&
		summary.galleryItemCount > 1 &&
		previewSources.length > 1
	) {
		const cycleSources = [...previewSources, previewSources[0]];
		const cycleStyle = formatSuitePreviewCycleStyle(
			previewSources.length,
			cycleSources.length,
		);

		return `
			<div class="pet-console-suite-card__preview pet-console-suite-card__preview--sheet pet-console-suite-card__preview--cycle" data-suite-preview data-suite-preview-cycle="${previewSources.length}" style="${cycleStyle}">
				<div class="pet-console-suite-card__preview-sheet" aria-hidden="true">
					${previewSources
					.slice(0, 4)
					.map((src, index) => `
						<img src="${escapeHtml(src)}" alt="" loading="lazy" data-suite-preview-sheet-frame="${index + 1}">
					`.trim())
					.join("")}
				</div>
				<div class="pet-console-suite-card__preview-track" aria-label="${escapeHtml(summary.name)} 动态预览">
					${cycleSources
						.map((src, index) => renderSuitePreviewFrame({
							src,
							alt: `${summary.name} 预览 ${(index % previewSources.length) + 1}`,
							index,
							isCycleDuplicate: index === cycleSources.length - 1,
						}))
						.join("")}
				</div>
			</div>
		`.trim();
	}

	if (previewSources.length > 1) {
		const cycleSources = [...previewSources, previewSources[0]];
		const cycleStyle = formatSuitePreviewCycleStyle(
			previewSources.length,
			cycleSources.length,
		);

		return `
			<div class="pet-console-suite-card__preview pet-console-suite-card__preview--cycle" data-suite-preview data-suite-preview-cycle="${previewSources.length}" style="${cycleStyle}">
				<div class="pet-console-suite-card__preview-track" aria-label="${escapeHtml(summary.name)} 动态预览">
					${cycleSources
						.map((src, index) => renderSuitePreviewFrame({
							src,
							alt: `${summary.name} 预览 ${(index % previewSources.length) + 1}`,
							index,
							isCycleDuplicate: index === cycleSources.length - 1,
						}))
						.join("")}
				</div>
			</div>
		`.trim();
	}

	if (previewSources[0]) {
		return `
			<div class="pet-console-suite-card__preview" data-suite-preview>
				${renderSuitePreviewFrame({
					src: previewSources[0],
					alt: `${summary.name} 预览`,
					index: 0,
					isCycleDuplicate: false,
				})}
			</div>
		`.trim();
	}

	return `
		<div class="pet-console-suite-card__preview pet-console-suite-card__preview--empty" data-suite-preview>
			<span>无预览</span>
		</div>
	`.trim();
}

function formatSuitePreviewCycleStyle(sourceCount: number, frameCount: number): string {
	const cycleDistance = -((sourceCount / frameCount) * 100);

	return [
		`--suite-preview-frame-count: ${frameCount}`,
		`--suite-preview-track-width: ${frameCount * 100}%`,
		`--suite-preview-frame-width: ${(100 / frameCount).toFixed(4)}%`,
		`--suite-preview-cycle-distance: ${cycleDistance.toFixed(4)}%`,
		`--suite-preview-cycle-steps: ${sourceCount}`,
	].join("; ");
}

function renderSuitePreviewFrame({
	src,
	alt,
	index,
	isCycleDuplicate,
}: {
	src: string;
	alt: string;
	index: number;
	isCycleDuplicate: boolean;
}): string {
	const duplicateAttribute = isCycleDuplicate ? ' aria-hidden="true"' : "";
	const escapedAlt = isCycleDuplicate ? "" : escapeHtml(alt);

	return `<img src="${escapeHtml(src)}" alt="${escapedAlt}" loading="lazy" data-suite-preview-frame data-suite-preview-frame-index="${index}"${duplicateAttribute}>`;
}

function renderSuiteCardTags(summary: PetSuiteCardSummary): string {
	const tags = summary.configuredCoreSlotLabels.slice(0, 3);

	if (tags.length === 0) {
		return `<span class="pet-console-suite-card__muted">核心素材待配置</span>`;
	}

	return tags
		.map((label) => `<span class="${PET_CONSOLE_UI_CLASSES.tag} pet-console-suite-card__chip">${escapeHtml(label)}</span>`)
		.join("");
}

function renderSuiteMetadata(summary: PetSuiteCardSummary): string {
	const sizeLabel = formatSuiteSizeLabel(summary.totalAssetBytes);
	const secondaryItems = [
		summary.provenanceLabel,
		...summary.formatLabels,
		summary.maxImageSizeLabel,
	].filter((item): item is string => Boolean(item));

	return `
		<p class="pet-console-suite-card__meta">
			${summary.imageCount} 张图片 · ${summary.galleryItemCount} 个图库项 · ${summary.createdActionGroupCount} 个新增动作组 · ${escapeHtml(sizeLabel)}
		</p>
		<p class="pet-console-suite-card__meta pet-console-suite-card__meta--secondary">
			${escapeHtml(secondaryItems.length > 0 ? secondaryItems.join(" · ") : summary.provenanceLabel)}
		</p>
	`.trim();
}

export function canShowSuiteDeleteAction(
	suite: PetSuite,
	suiteLibrary: PetSuiteLibrary,
): boolean {
	return projectPetSuitePolicy(suite, suiteLibrary).canDelete;
}

export function renderSuiteDeleteConfirmation({
	suiteLibrary,
	pendingDeleteSuiteId,
}: {
	suiteLibrary: PetSuiteLibrary;
	pendingDeleteSuiteId: string | null;
}): string {
	const pendingSuite = suiteLibrary.suites.find(
		(suite) => suite.id === pendingDeleteSuiteId,
	);

	if (!pendingSuite || !canShowSuiteDeleteAction(pendingSuite, suiteLibrary)) {
		return "";
	}

	const suiteName = escapeHtml(pendingSuite.name);
	const isDeletingActiveSuite = pendingSuite.id === suiteLibrary.activeSuiteId;

	return `
		<div class="pet-ui-modal pet-console-suite-delete-modal" data-suite-delete-modal>
			<div class="pet-ui-modal__scrim pet-console-suite-delete-scrim" data-suite-delete-cancel></div>
			<div class="pet-ui-dialog pet-console-suite-delete-dialog" data-suite-delete-dialog role="dialog" aria-modal="true" aria-labelledby="suite-delete-title" tabindex="-1">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Delete Suite</p>
					<h3 id="suite-delete-title">删除「${suiteName}」？</h3>
					<p>此操作会从本机套组列表移除「${suiteName}」。</p>
					${isDeletingActiveSuite ? "<p>删除后会自动切换到其他套组。</p>" : ""}
				</div>
				<div class="pet-console-suite-hero__actions">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-suite-delete-cancel>取消</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-suite-delete-confirm="${escapeHtml(pendingSuite.id)}">确认删除</button>
				</div>
			</div>
		</div>
	`.trim();
}

export function renderPetSuitePanel({
	suiteLibrary,
	installedAssetStoreIndex = DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	openMenuId,
}: {
	suiteLibrary: PetSuiteLibrary;
	installedAssetStoreIndex?: InstalledAssetStoreIndex;
	openMenuId: string | null;
}): string {
	const activeSuite = resolveActivePetSuite(suiteLibrary);
	const suiteCountLabel = `${suiteLibrary.suites.length} 个本机套组`;
	const activeSummary = projectPetSuiteCardSummary({
		suite: activeSuite,
		activeSuiteId: activeSuite.id,
		installedAssetStoreIndex,
	});
	const activeSizeLabel = formatSuiteSizeLabel(activeSummary.totalAssetBytes);

	return `
		<section class="pet-console-panel" data-console-panel="suite">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Suite Library</p>
					<h2>桌宠套组</h2>
					<p class="pet-console-section__caption">切换当前正在使用的完整桌宠；窗口状态、图库浏览习惯和本机凭据不会跟随套组切换。</p>
				</div>
			</div>
			<div class="pet-console-suite-toolbar" data-suite-library>
				<div class="pet-console-suite-toolbar__summary">
					<p class="pet-console-section__eyebrow">Active Suite</p>
					<h3 data-suite-active-name>${escapeHtml(activeSuite.name)}</h3>
					<p>当前使用：${escapeHtml(activeSuite.name)} · ${suiteCountLabel} · ${activeSummary.imageCount} 张图片 · ${escapeHtml(activeSizeLabel)}</p>
				</div>
				<div class="pet-console-suite-toolbar__actions">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-suite-add-default>添加默认套组</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-suite-import>导入文件</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-suite-import-directory>导入目录</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-suite-hatch-import>安装 Hatch 结果</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-suite-export>导出套组</button>
				</div>
			</div>
			<div class="pet-console-suite-grid" aria-label="桌宠套组列表">
				${suiteLibrary.suites
					.map((suite) => {
						const isActiveSuite = suite.id === activeSuite.id;
						const summary = projectPetSuiteCardSummary({
							suite,
							activeSuiteId: activeSuite.id,
							installedAssetStoreIndex,
						});
						const suiteId = escapeHtml(suite.id);
						const suiteName = escapeHtml(suite.name);
						const switchCopy = isActiveSuite ? "当前使用" : "切换到此套组";
						const canDeleteSuite = canShowSuiteDeleteAction(
							suite,
							suiteLibrary,
						);
						const suitePolicy = projectPetSuitePolicy(suite, suiteLibrary);
						const canResetSuite = isActiveSuite && suitePolicy.canResetFromTemplate;
						const hasMenuActions = canDeleteSuite || canResetSuite;
						const isMenuOpen = openMenuId === suite.id;

						return `
							<article class="${PET_CONSOLE_UI_CLASSES.surfaceCard} pet-console-suite-card" data-suite-card="${suiteId}" data-suite-active="${isActiveSuite ? "true" : "false"}">
								${renderSuitePreview(summary)}
								<div class="pet-console-suite-card__content">
									<div class="pet-console-suite-card__title-row">
										<h3>${suiteName}</h3>
										${isActiveSuite ? `<span class="${PET_CONSOLE_UI_CLASSES.tag} pet-console-suite-card__status">当前使用</span>` : ""}
									</div>
									${renderSuiteMetadata(summary)}
									<div class="pet-console-suite-card__footer">
										<div class="pet-console-suite-card__chips" aria-label="核心素材槽位">
											${renderSuiteCardTags(summary)}
										</div>
										<span class="pet-console-suite-card__completeness" data-suite-completeness-tone="${summary.completeness.tone}">
											${escapeHtml(summary.completeness.label)}
										</span>
									</div>
								</div>
								<div class="pet-console-suite-card__actions">
									<button
										class="${isActiveSuite ? PET_CONSOLE_UI_CLASSES.buttonGhost : PET_CONSOLE_UI_CLASSES.buttonPrimary}"
										type="button"
										data-suite-switch="${suiteId}"
										${isActiveSuite ? "disabled" : ""}
									>
										${switchCopy}
									</button>
									${
										hasMenuActions
											? `
												<span class="pet-console-suite-menu-wrap">
													<button
														class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-console-suite-menu-trigger"
														type="button"
														data-suite-menu-trigger="${suiteId}"
														aria-haspopup="menu"
														aria-controls="suite-menu-${suiteId}"
														aria-expanded="${isMenuOpen ? "true" : "false"}"
														aria-label="更多操作"
													>
														⋯
													</button>
													<div
														class="${PET_CONSOLE_UI_CLASSES.menu} pet-console-suite-menu"
														id="suite-menu-${suiteId}"
														data-suite-menu="${suiteId}"
														role="menu"
														${isMenuOpen ? "" : "hidden"}
													>
														${
															canResetSuite
																? `
																	<button
																		class="pet-context-menu__action"
																		type="button"
																		data-suite-action="reset-from-template"
																		data-suite-id="${suiteId}"
																		role="menuitem"
																	>
																		恢复默认
																	</button>
																`.trim()
																: ""
														}
														${
															canDeleteSuite
																? `
														<button
															class="pet-context-menu__action"
															type="button"
															data-suite-action="delete"
															data-suite-id="${suiteId}"
															role="menuitem"
														>
															删除套组
														</button>
																`.trim()
																: ""
														}
													</div>
												</span>
											`.trim()
											: ""
									}
								</div>
							</article>
						`;
					})
					.join("")}
			</div>
		</section>
	`.trim();
}

export function resolveFirstNonEmptyGalleryLabel(...values: unknown[]): string | null {
	for (const value of values) {
		if (typeof value !== "string") {
			continue;
		}

		const normalizedValue = value.trim();

		if (normalizedValue.length > 0) {
			return normalizedValue;
		}
	}

	return null;
}

export function renderActionEditorActionGroupPreviewMedia({
	slot,
	name,
	previewSrc,
	usesSystemDefault,
	previewAppliedActionId,
	previewRuntimePlaybackType,
	previewAppliedActionEffectPresets,
	imageMarkerAttribute,
}: {
	slot: PetVisualSlot;
	name: string;
	previewSrc: string;
	usesSystemDefault: boolean;
	previewAppliedActionId: string | null;
	previewRuntimePlaybackType: "once" | "loop" | null;
	previewAppliedActionEffectPresets: string;
	imageMarkerAttribute?: "data-action-editor-create-group-image-preview";
}): string {
	const escapedSlot = escapeHtml(slot);
	const escapedName = escapeHtml(name);
	const escapedPreviewSrc = escapeHtml(previewSrc);
	const hasPreviewSource = previewSrc.trim().length > 0;
	const imageMarkerAttributeMarkup = imageMarkerAttribute
		? ` ${imageMarkerAttribute}`
		: "";

	if (!hasPreviewSource) {
		return renderActionEditorPreviewStage(
			"runtime-idle",
			renderActionEditorEmptyPreview({ slot, label: name }),
		);
	}

	if (
		slot === "idle" &&
		(usesSystemDefault || previewAppliedActionId === "soft-breath")
	) {
		return renderActionEditorPreviewStage(
			"runtime-idle",
			renderActionEditorRuntimePreview({
				slot,
				name,
				previewSrc,
				appliedActionId: null,
				playbackMode: null,
				effectPresets: "",
			}),
		);
	}

	if (previewAppliedActionId === null || previewRuntimePlaybackType === null) {
		return `<img class="pet-console-asset-card__preview pet-action-editor-action-card__preview" data-settings-preview="${escapedSlot}"${imageMarkerAttributeMarkup} src="${escapedPreviewSrc}" alt="${escapedName}" />`;
	}

	return renderActionEditorPreviewStage(
		"runtime-action",
		renderActionEditorRuntimePreview({
			slot,
			name,
			previewSrc,
			appliedActionId: previewAppliedActionId,
			playbackMode: previewRuntimePlaybackType,
			effectPresets: previewAppliedActionEffectPresets,
			imageMarkerAttribute,
		}),
	);
}

export function renderActionEditorEmptyPreview({
	slot,
	label,
}: {
	slot: string;
	label: string;
}): string {
	return `
		<span
			class="pet-action-editor-empty-preview"
			data-action-editor-empty-preview="${escapeHtml(slot)}"
			role="img"
			aria-label="${escapeHtml(label)} 未配置素材"
		>
			<span class="pet-action-editor-empty-preview__text">未配置素材</span>
		</span>
	`.trim();
}

export function renderActionEditorPreviewStage(
	previewStageType: "runtime-action" | "runtime-idle",
	previewContent: string,
): string {
	return `
		<span
			class="pet-action-editor-action-card__preview-stage"
			data-action-editor-preview-stage="${previewStageType}"
		>
			${previewContent}
		</span>
	`.trim();
}

export function renderActionEditorRuntimePreview({
	slot,
	name,
	previewSrc,
	appliedActionId,
	playbackMode,
	effectPresets,
	imageMarkerAttribute,
}: {
	slot: string;
	name: string;
	previewSrc: string;
	appliedActionId: string | null;
	playbackMode: "once" | "loop" | null;
	effectPresets: string;
	imageMarkerAttribute?: "data-action-editor-create-group-image-preview";
}): string {
	const runtimePreviewType = appliedActionId !== null ? "action" : "idle";
	const escapedSlot = escapeHtml(slot);
	const escapedName = escapeHtml(name);
	const escapedPreviewSrc = escapeHtml(previewSrc);

	if (previewSrc.trim().length === 0) {
		return renderActionEditorEmptyPreview({ slot, label: name });
	}

	const appliedActionAttribute =
		appliedActionId === null
			? ""
			: `data-pet-applied-action-id="${escapeHtml(appliedActionId)}"`;
	const playbackModeAttribute =
		playbackMode === null
			? ""
			: `data-pet-playback-mode="${escapeHtml(playbackMode)}"`;
	const effectPresetsAttribute =
		effectPresets.length === 0
			? ""
			: `data-pet-effect-presets="${escapeHtml(effectPresets)}"`;
	const previewActionAttribute =
		appliedActionId === null || playbackMode !== "once"
			? ""
			: `data-action-editor-preview-action-id="${escapeHtml(appliedActionId)}"`;
	const previewEffectPresetsAttribute =
		appliedActionId === null ||
		playbackMode !== "once" ||
		effectPresets.length === 0
			? ""
			: `data-action-editor-preview-effect-presets="${escapeHtml(effectPresets)}"`;
	const imageMarkerAttributeMarkup = imageMarkerAttribute
		? ` ${imageMarkerAttribute}`
		: "";

	return `
		<span
			class="pet-stage pet-action-editor-action-card__runtime-preview-stage"
			data-action-editor-runtime-preview="${runtimePreviewType}"
			${appliedActionAttribute}
			${playbackModeAttribute}
			${effectPresetsAttribute}
			${previewActionAttribute}
			${previewEffectPresetsAttribute}
		>
			<span class="pet-card pet-card--idle pet-card--front-visible">
				<span class="pet-card__flip-layer">
					<span
						class="pet-card__face pet-card__face--front pet-card__face--idle"
						data-pet-face-visibility="visible"
					>
						${renderPetMotionLayerStack(
							`
							<img
								class="pet-image pet-console-asset-card__preview pet-action-editor-action-card__preview pet-card__image pet-card__image--front"
								data-settings-preview="${escapedSlot}"
								${imageMarkerAttributeMarkup}
								src="${escapedPreviewSrc}"
								alt="${escapedName}"
								draggable="false"
							/>
						`.trim(),
						)}
					</span>
				</span>
			</span>
		</span>
	`.trim();
}

export function resolveUserGalleryItemLabel(item: PetGalleryItem): string {
	const candidate = item as PetGalleryItem & {
		imageName?: unknown;
		userImageName?: unknown;
		originalImageName?: unknown;
	};

	return (
		resolveFirstNonEmptyGalleryLabel(
			candidate.userImageName,
			candidate.imageName,
			candidate.name,
			candidate.originalImageName,
		) ?? "Uploaded image"
	);
}

export function resolveSystemGalleryItemLabel(
	item: PetSystemGalleryItem,
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">,
): string {
	return (
		resolveFirstNonEmptyGalleryLabel(
			preferencesSnapshot.gallerySystemItemNames[item.id],
			item.title,
		) ?? item.title
	);
}

export function resolveGalleryItemLabel(
	item: PetGalleryItem | PetSystemGalleryItem,
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">,
): string {
	return "title" in item
		? resolveSystemGalleryItemLabel(item, preferencesSnapshot)
		: resolveUserGalleryItemLabel(item);
}

export function resolveGalleryFallbackTitle(
	item: PetGalleryItem | PetSystemGalleryItem,
): string {
	if ("title" in item) {
		return item.title;
	}

	return (
		resolveFirstNonEmptyGalleryLabel(item.name, item.originalImageName) ??
		"Uploaded image"
	);
}

export function resolveGalleryOriginalImageName(
	item: PetGalleryItem | PetSystemGalleryItem,
): string {
	if ("title" in item) {
		const path = item.src.split(/[?#]/u, 1)[0] ?? item.src;
		const fileName = path.split("/").pop()?.trim() ?? "";

		return fileName.length > 0 ? fileName : item.title;
	}

	return item.originalImageName.trim().length > 0
		? item.originalImageName
		: resolveGalleryFallbackTitle(item);
}

export function createGalleryDetailWindowOptions(
	item: PetGalleryItem | PetSystemGalleryItem,
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">,
): OpenPetGalleryPreviewWindowOptions {
	return {
		itemId: item.id,
		src: item.src,
		title: resolveGalleryItemLabel(item, preferencesSnapshot),
		fallbackTitle: resolveGalleryFallbackTitle(item),
		originalImageName: resolveGalleryOriginalImageName(item),
		editable: true,
	};
}

export function createGalleryItemId(): string {
	return `gallery-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function formatGalleryItemName(fileName: string): string {
	const normalizedName = fileName.replace(/\.[^.]+$/, "").trim();

	return normalizedName.length > 0 ? normalizedName : "Uploaded image";
}

export function createSystemGalleryItems(
	appearance: PetAppearanceConfig,
	bundledGalleryItems: readonly BundledSystemGalleryItem[] = [],
): PetSystemGalleryItem[] {
	const slotBindings = getPetSlotBindings(appearance);

	const slotItems = Object.keys(slotBindings).map((slot) => {
		const visualSlot = slot as PetVisualSlot;
		const copy = PET_GALLERY_SYSTEM_COPY[visualSlot];

			return {
				id: visualSlot,
				assetId: `system:${DEFAULT_SYSTEM_ASSET_IDS[visualSlot]}`,
				title: copy.title,
				description: copy.description,
				src: resolveAssetForSlot(appearance, visualSlot).src,
		};
	});

	return [...slotItems, ...bundledGalleryItems.map((item) => ({ ...item }))];
}

export function isDefaultPetSuite(suite: PetSuite): boolean {
	return isTemplateSeededSuite(suite);
}

export function shouldHideUserGalleryDuplicateSystemItem({
	item,
	galleryItems,
}: {
	item: PetSystemGalleryItem;
	galleryItems: readonly PetGalleryItem[];
}): boolean {
	const systemItemSource = item.src.trim();

	return galleryItems.some(
		(galleryItem) => galleryItem.src.trim() === systemItemSource,
	);
}

export function createSuiteScopedGalleryItems(
	activeSuite: PetSuite,
): PetGalleryItem[] {
	return activeSuite.galleryItems.map((item) => ({
		...item,
		suiteId: activeSuite.id,
	}));
}

export function createSuiteScopedBundledGalleryItems(
	bundledGalleryItems: readonly BundledSystemGalleryItem[],
	activeSuite: PetSuite,
): readonly BundledSystemGalleryItem[] {
	return isDefaultPetSuite(activeSuite) ? bundledGalleryItems : [];
}

export function isPetConsoleSection(
	value: string | undefined,
): value is PetConsoleSection {
	return PET_CONSOLE_SECTIONS.some((section) => section.id === value);
}

export function renderConsoleNav({
	activeSection,
}: {
	activeSection: PetConsoleSection;
}): string {
	return `
		<nav class="pet-console-nav" aria-label="Control panel sections">
			${PET_CONSOLE_SECTION_GROUPS.map((group) => {
				const sections = PET_CONSOLE_SECTIONS.filter(
					(section) => section.group === group.id,
				);

				return `
					<div class="pet-console-nav__group" data-console-nav-group="${group.id}">
						<p class="pet-console-nav__group-title">${group.title}</p>
						${sections.map(
							(section) => `
								<button
									class="pet-console-nav__action"
									type="button"
									data-console-nav="${section.id}"
									data-console-target="${section.id}"
									aria-current="${activeSection === section.id ? "page" : "false"}"
								>
									<span data-console-nav-label>${section.title}</span>
								</button>
							`,
						).join("")}
					</div>
				`;
			}).join("")}
		</nav>
	`.trim();
}

export function renderConsoleSidebar({
	activeSection,
}: {
	activeSection: PetConsoleSection;
}): string {
	return `
		<aside class="pet-console-sidebar">
			<div class="pet-console-sidebar__intro" data-tauri-drag-region>
				<p class="pet-console-sidebar__eyebrow">z-pet</p>
				<h1 class="pet-console-sidebar__title">Control Panel</h1>
				<p class="pet-console-sidebar__lead">轻量导航，只负责在各设置区之间跳转。</p>
			</div>
			${renderConsoleNav({ activeSection })}
		</aside>
	`.trim();
}

export function renderGalleryCards({
	items,
	origin,
	usage,
	openMenuId,
	preferencesSnapshot,
}: {
	items: readonly (PetGalleryItem | PetSystemGalleryItem)[];
	origin: PetGalleryOrigin;
	usage?: GalleryAssetUsageMap;
	openMenuId: string | null;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
	return items
		.map((item) => {
			const itemId = escapeHtml(item.id);
			const title = escapeHtml(
				resolveGalleryItemLabel(item, preferencesSnapshot),
			);
			const itemUsage =
				origin === "user" && usage
					? resolveGalleryItemUsage(item as PetGalleryItem, usage)
					: null;
			const lockedReason =
				origin === "system"
					? "系统内置图片，不能删除"
					: formatGalleryLockedReason(itemUsage);
			const isDeleteLocked = itemUsage?.locked ?? false;
			const deleteTitle = isDeleteLocked ? lockedReason : "";
			const isMenuOpen = openMenuId === item.id;
			const src = escapeHtml(item.src);
			const lockHintId = lockedReason ? `gallery-lock-hint-${itemId}` : "";
			const lockHint = escapeHtml(lockedReason);

			return `
				<article
					class="pet-gallery-card"
					data-gallery-card
					data-gallery-origin="${origin}"
					data-gallery-item-id="${itemId}"
				>
					<div class="pet-gallery-card__preview">
						${
							lockedReason
								? `
									<span
										class="pet-gallery-card__lock-badge"
										data-gallery-lock-badge
										tabindex="0"
										aria-describedby="${lockHintId}"
									>locked</span>
									<span
										class="pet-gallery-card__lock-hint"
										id="${lockHintId}"
										data-gallery-lock-hint
									>${lockHint}</span>
								`.trim()
								: ""
						}
						<button
							class="pet-gallery-card__preview-button"
							type="button"
							data-gallery-preview-open="${itemId}"
							data-gallery-item-src="${src}"
							data-gallery-item-title="${title}"
							aria-label="预览 ${title}"
						>
							<img class="pet-gallery-card__image" src="${src}" alt="${title}" />
						</button>
						<button
							class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-gallery-card__menu-trigger"
							type="button"
							data-gallery-menu-trigger="${itemId}"
							aria-haspopup="menu"
							aria-controls="gallery-menu-${itemId}"
							aria-expanded="${isMenuOpen ? "true" : "false"}"
							aria-label="更多操作"
						>
							⋯
						</button>
						<div
							class="${PET_CONSOLE_UI_CLASSES.menu} pet-gallery-card__menu"
							id="gallery-menu-${itemId}"
							data-gallery-menu="${itemId}"
							role="menu"
							${isMenuOpen ? "" : "hidden"}
						>
							<button
								class="pet-context-menu__action"
								type="button"
								data-gallery-action="details"
								data-gallery-item-id="${itemId}"
								role="menuitem"
							>
								查看详情
							</button>
							${
								origin === "user"
									? `
									<button
										class="pet-context-menu__action"
										type="button"
										data-gallery-action="delete"
										data-gallery-item-id="${itemId}"
										role="menuitem"
										${isDeleteLocked ? "disabled" : ""}
										${deleteTitle ? `title="${escapeHtml(deleteTitle)}"` : ""}
									>
										删除
									</button>
								`.trim()
									: ""
							}
						</div>
					</div>
					<p class="pet-gallery-card__caption" data-gallery-caption title="${title}">${title}</p>
				</article>
			`.trim();
		})
		.join("");
}

export function renderGalleryPanel({
	systemItems,
	galleryItems,
	usage,
	openMenuId,
	preferencesSnapshot,
}: {
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
	usage: GalleryAssetUsageMap;
	openMenuId: string | null;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
	const combinedItems = [
		...galleryItems.map((item) => ({ item, origin: "user" as const })),
		...systemItems.map((item) => ({ item, origin: "system" as const })),
	];
	const countsLabel = `System ${systemItems.length} · User ${galleryItems.length}`;
	const caption =
		"系统图片和用户图片都支持独立命名；预览与详情统一进入独立详情窗口。";
	const metaSummary = "统一平铺浏览 · 预览与详情共用独立窗口";

	return `
		<section class="pet-console-panel" data-console-panel="gallery">
			<div class="pet-gallery-panel__toolbar" data-gallery-toolbar>
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Gallery</p>
					<h2>图片库</h2>
					<p class="pet-console-section__caption">${caption}</p>
				</div>
				<label class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}"><span>上传图片</span><input data-gallery-upload type="file" accept="image/*" multiple /></label>
			</div>
			<div class="pet-gallery-panel__meta" data-gallery-meta>
				<span>${countsLabel}</span>
				<span>${metaSummary}</span>
			</div>
			<div class="pet-gallery-grid" data-gallery-grid>
				${combinedItems
					.map(({ item, origin }) =>
						renderGalleryCards({
							items: [item],
							origin,
							usage,
							openMenuId,
							preferencesSnapshot,
						}),
					)
					.join("")}
			</div>
		</section>
	`.trim();
}
