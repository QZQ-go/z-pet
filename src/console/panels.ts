import {
	getPetSlotBindings,
	type PetAppearanceConfig,
	type PetVisualSlot,
	resolveAssetForSlot,
} from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	resolveBundledSystemGalleryItemAssetId,
	type BundledSystemGalleryItem,
} from "../asset-store/pet-bundled-assets";
import {
	type GalleryAssetUsageMap,
	type GalleryAssetUsageReference,
	type GalleryAssetUsageState,
	resolveGalleryItemUsage,
} from "../state/pet-gallery-usage";
import type { OpenPetGalleryPreviewWindowOptions } from "../shell/pet-gallery-preview-window";
import type { SuiteSpaceProbeState } from "../assistant/assistant-space-client";
import {
	isBuiltinPetSuite,
	isBuiltinPetSuiteId,
	type PetGalleryItem,
	type PetPreferences,
	type PetSuite,
	type PetSuiteLibrary,
	type SuiteAppearanceRefs,
	projectPetSuitePolicy,
} from "../state/pet-preferences";
import {
	DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	type InstalledAssetStoreIndex,
} from "../asset-store/pet-installed-asset-store";
import {
	BUILT_IN_ASSET_REGISTRY,
} from "../asset-store/pet-asset-registry";
import { getPetActionEditorActionGroupDefinition } from "../suite/pet-action-editor-model";
import type { GalleryPortrait } from "./action-editor-gallery-catalog-adapter";
import { formatSuiteAssetRefKey } from "./action-editor-material-pool-actions";
import { clipDurationLabel, filterGalleryClips, type GalleryClip } from "./clip-catalog";
import { collectSuiteAssetRefs } from "../state/pet-suite-asset-catalog";
import { filterPetActionEffectPresets, PET_ACTION_EFFECT_PRESET_SEMANTICS, type PetActionEffectPreset } from "../runtime/pet-motion-contract";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { PetIdleMotionStyle } from "../runtime/pet-idle-motion-style";
import { resolveSuiteIdleMotionStyle } from "../state/pet-builtin-idle-motion";
import { escapeHtml } from "./rendering";
import { renderPetUiSearchFieldIcon } from "./search-field";
import {
	SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE,
	SUITE_PREVIEW_MOTION_STYLE_ATTRIBUTE,
} from "./suite-preview-lifecycle";
import {
	formatSuiteSizeLabel,
	projectPetSuiteCardSummary,
	type PetSuiteCardSummary,
} from "./suite-card-summary";
import {
	renderConsolePetPreviewStage,
	type ConsolePetStageVariant,
} from "./pet-preview-stage";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import { renderSelectMenu } from "./select-menu";
import {
	GALLERY_ITEMS_PER_PAGE,
	PET_GALLERY_SOURCE_FILTER_OPTIONS,
	PET_GALLERY_USAGE_FILTER_OPTIONS,
	type GalleryDeleteRequest,
	type PetGalleryMediaFilter,
	type PetGallerySourceFilter,
	type PetGalleryUsageFilter,
} from "./gallery-contract";
import {
	isConsoleNavigationSectionActive,
	PET_CONSOLE_NAV_GROUPS,
	PET_CONSOLE_NAV_SECTIONS,
	type PetConsoleSection,
} from "./section-contract";
import {
	formatPaginatedListRangeLabel,
	getPaginatedListPageTokens,
	paginateListItems,
} from "./paginated-list";

type PetGalleryOrigin = "system" | "user";

export interface PetGalleryRenderableItem {
	item: PetGalleryItem | PetSystemGalleryItem;
	origin: PetGalleryOrigin;
	usage: GalleryAssetUsageState | null;
}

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
	"free-activity": {
		title: "自由活动素材",
		description: "角色空闲时可播放的动作素材。",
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

function renderSuitePreview(
	summary: PetSuiteCardSummary,
	previewControlsMarkup: string,
	idleMotionStyle: PetIdleMotionStyle,
): string {
	if (summary.primaryPreviewSrc) {
		return `
			<div class="pet-console-image-preview pet-console-suite-card__preview" data-suite-preview>
				${previewControlsMarkup}
				${renderConsolePetPreviewStage({
					slot: "idle",
					name: `${summary.name} 静息状态预览`,
					previewSrc: summary.primaryPreviewSrc,
					stageClassName: "pet-console-suite-card__preview-stage",
					stageAttributes: {
						"data-suite-preview-stage": summary.suiteId,
						[SUITE_PREVIEW_MOTION_STYLE_ATTRIBUTE]: idleMotionStyle,
						// 默认静止：只有 controller 判定可见后才启用基础静息驱动。
						[SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE]: "paused",
					},
					imageClassName: "pet-console-suite-card__preview-image",
					imageAttributes: {
						"data-suite-preview-frame": true,
						"data-suite-preview-frame-index": "0",
					},
				})}
			</div>
		`.trim();
	}

	return `
		<div class="pet-console-image-preview pet-console-suite-card__preview pet-console-suite-card__preview--empty" data-suite-preview>
			${previewControlsMarkup}
			<span>无预览</span>
		</div>
	`.trim();
}

const SUITE_IDLE_MOTION_OPTIONS = [
	{ value: "sway", label: "呼吸轻摆" },
	{ value: "vertical", label: "上下呼吸" },
] as const;

function renderSuiteIdleMotionMenu(suiteId: string, style: PetIdleMotionStyle): string {
	return `
		<div class="pet-console-suite-menu__idle-motion" role="group" aria-label="静息动效">
			<div class="pet-console-suite-menu__group-label" aria-hidden="true">静息动效</div>
			${SUITE_IDLE_MOTION_OPTIONS.map(({ value, label }) => `
				<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitemradio" aria-checked="${style === value}" data-suite-action="idle-motion-style" data-suite-id="${suiteId}" data-suite-idle-motion-style="${value}">
					${label}
					${style === value ? '<span class="pet-console-suite-menu__check" aria-hidden="true">✓</span>' : ""}
				</button>
			`).join("")}
		</div>
	`.trim();
}

function renderSuiteMetadata(summary: PetSuiteCardSummary): string {
	return `
		<p class="pet-console-suite-card__metrics" aria-label="${escapeHtml(summary.name)} 套组摘要">
			${isBuiltinPetSuiteId(summary.suiteId) ? "官方内置 · " : ""}${summary.clipCount
				? `${summary.imageCount} 张图 · ${summary.clipCount} 段短片 · ${summary.actionGroupCount} 组动作`
				: `${summary.imageCount} 张图片 · ${summary.actionGroupCount} 个动作组`}
		</p>
	`.trim();
}

function renderSuiteDetailsDialog(summary: PetSuiteCardSummary): string {
	const detailItems = [
		...(isBuiltinPetSuiteId(summary.suiteId)
			? [["更新方式", "随应用更新。可从官网导入小 Z 桌宠包，编辑独立副本。"]]
			: [["导入时间", summary.importedAt ?? "未记录"]]),
		["图片", `${summary.imageCount} 张`],
		["短片", `${summary.clipCount} 段`],
		["收录图片", `${summary.galleryItemCount} 张`],
		["核心状态", summary.completeness.label],
		["新动作", `${summary.createdActionGroupCount} 个`],
		["估算大小", formatSuiteSizeLabel(summary.totalAssetBytes)],
		["来源", summary.provenanceLabel],
		...(summary.hasKnowledgeSkill ? [["角色知识", "已包含"]] : []),
		...(summary.formatLabels.length > 0 ? [["格式", summary.formatLabels.join("、")]] : []),
		...(summary.maxImageSizeLabel ? [["最大尺寸", summary.maxImageSizeLabel]] : []),
	] as const;

	return `
		<div class="pet-ui-modal pet-console-suite-details-modal" data-suite-details-dialog="${escapeHtml(summary.suiteId)}" hidden>
			<div class="pet-ui-modal__scrim pet-console-suite-details-scrim" data-suite-details-close></div>
			<section class="pet-ui-dialog pet-console-suite-details-dialog" role="dialog" aria-modal="true" aria-labelledby="suite-details-title-${escapeHtml(summary.suiteId)}" tabindex="-1">
				<div class="pet-ui-dialog__header">
					<div class="pet-ui-dialog__copy">
						<p class="pet-ui-dialog__eyebrow">桌宠详情</p>
						<h3 id="suite-details-title-${escapeHtml(summary.suiteId)}" class="pet-ui-dialog__title">${escapeHtml(summary.name)}</h3>
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-suite-details-close>关闭</button>
				</div>
				<div class="pet-ui-dialog__body">
					<dl class="pet-ui-description-list">
						${detailItems.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}
					</dl>
				</div>
			</section>
		</div>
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
	spaceProbe,
}: {
	suiteLibrary: PetSuiteLibrary;
	pendingDeleteSuiteId: string | null;
	spaceProbe?: SuiteSpaceProbeState | null;
}): string {
	const pendingSuite = suiteLibrary.suites.find(
		(suite) => suite.id === pendingDeleteSuiteId,
	);

	if (!pendingSuite || !canShowSuiteDeleteAction(pendingSuite, suiteLibrary)) {
		return "";
	}

	const suiteName = escapeHtml(pendingSuite.name);
	const isDeletingActiveSuite = pendingSuite.id === suiteLibrary.activeSuiteId;
	const probe =
		spaceProbe && spaceProbe.suiteId === pendingSuite.id ? spaceProbe : null;
	// ZP-2026-0181：工作区默认共享。共享工作区不属于任何一只桌宠，删除桌宠不影响它；
	// 只有专属工作区会在桌宠删除后成为保留项。
	const usesSharedWorkspace = probe?.binding === "shared";
	const spaceMessage =
		probe?.status === "exists"
			? usesSharedWorkspace
				? "这只桌宠使用共享工作区，其中的文件会保留并继续供其他桌宠使用。"
				: "这只桌宠的专属工作区会保留在本机，可在「空间管理 → 已保留」查看。"
			: probe?.status === "absent"
				? usesSharedWorkspace
					? "还没有共享工作区，不会产生保留项。"
					: "这只桌宠还没有专属工作区，不会产生保留项。"
				: probe?.status === "unknown"
					? "暂时无法确认助理工作区状态；可在空间管理中查看是否仍有资料。"
					: probe?.status === "loading" || !probe
						? "正在确认助理工作区状态…"
						: "";
	const secondaryActions = [
		probe?.status === "exists"
			? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-suite-open-workspace="${escapeHtml(pendingSuite.id)}" data-suite-space-action="view">${usesSharedWorkspace ? "查看共享工作区" : "查看空间"}</button>`
			: "",
		probe?.status === "unknown"
			? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-suite-space-action="retry">重新确认</button>`
			: "",
		probe?.location
			? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-suite-space-action="copy">复制位置</button>`
			: "",
	]
		.filter(Boolean)
		.join("");

	return `
		<div class="pet-ui-modal pet-console-suite-delete-modal" data-suite-delete-modal>
			<div class="pet-ui-modal__scrim pet-console-suite-delete-scrim" data-suite-delete-cancel></div>
			<div class="pet-ui-dialog pet-console-suite-delete-dialog" data-suite-delete-dialog role="dialog" aria-modal="true" aria-labelledby="suite-delete-title" tabindex="-1">
				<div class="pet-ui-dialog__copy">
					<p class="pet-ui-dialog__eyebrow">Delete Suite</p>
					<h3 id="suite-delete-title" class="pet-ui-dialog__title">删除「${suiteName}」？</h3>
					<p class="pet-ui-dialog__body">桌宠将从套组列表移除。${spaceMessage}新桌宠不会继承这些资料或权限。</p>
					${isDeletingActiveSuite ? '<p class="pet-ui-dialog__body">删除后会自动切换到其他套组。</p>' : ""}
					${probe?.error ? `<p class="pet-ui-dialog__body pet-console-suite-delete__error" role="status">${escapeHtml(probe.error)}</p>` : ""}
					${secondaryActions ? `<div class="pet-console-suite-delete__secondary">${secondaryActions}</div>` : ""}
				</div>
				<div class="pet-ui-dialog__actions pet-ui-dialog__actions--comfortable">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-suite-delete-cancel>取消</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonDanger}" type="button" data-suite-delete-confirm="${escapeHtml(pendingSuite.id)}">删除桌宠</button>
				</div>
			</div>
		</div>
	`.trim();
}

export function renderPetSuitePanel({
	suiteLibrary,
	suiteRecoverySlots = {},
	suiteRecoveryCorruptSuiteIds = [],
	installedAssetStoreIndex = DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	installedAssetRegistry,
	openMenuId,
	builtinIdleMotionOverride,
}: {
	suiteLibrary: PetSuiteLibrary;
	suiteRecoverySlots?: PetPreferences["suiteRecoverySlots"];
	suiteRecoveryCorruptSuiteIds?: readonly string[];
	installedAssetStoreIndex?: InstalledAssetStoreIndex;
	installedAssetRegistry?: InstalledAssetRegistry;
	openMenuId: string | null;
	/** Profile-local choice for the bundled pet, whose suite record is read-only. */
	builtinIdleMotionOverride?: PetIdleMotionStyle;
}): string {
	const activeSuite = resolveActivePetSuite(suiteLibrary);
	const orderedSuites = [
		activeSuite,
		...suiteLibrary.suites.filter((suite) => suite.id !== activeSuite.id),
	];

	return `
		<section class="pet-console-panel" data-console-panel="suite">
			<div class="pet-console-suite-workspace" data-suite-workspace>
				<div class="pet-hub-local" data-hub-local role="tabpanel" aria-labelledby="pet-hub-mine" id="pet-hub-local">
				<div class="pet-hub-heading" data-hub-owned hidden><h2>已拥有</h2></div>
				<div class="pet-console-suite-list" data-suite-list aria-label="我的桌宠">
					${orderedSuites
						.map((suite) => {
							const isActiveSuite = suite.id === activeSuite.id;
							const summary = projectPetSuiteCardSummary({
								suite,
								activeSuiteId: activeSuite.id,
								installedAssetStoreIndex,
								installedAssetRegistry,
							});
							const suiteId = escapeHtml(suite.id);
							const suiteName = escapeHtml(suite.name);
							const suitePolicy = projectPetSuitePolicy(suite, suiteLibrary);
							const recoverySuite = suiteRecoverySlots[suite.id]?.suite;
							const recoveryCorrupt = suiteRecoveryCorruptSuiteIds.includes(suite.id);
							const isMenuOpen = openMenuId === suite.id;
							const idleMotionStyle = resolveSuiteIdleMotionStyle(suite, { builtinIdleMotionOverride });
							const previewControlsMarkup = `
								<div class="pet-console-suite-card__toolbar">
									${isActiveSuite ? `<span class="${PET_CONSOLE_UI_CLASSES.tag} pet-ui-tag--selected pet-console-suite-card__status">当前使用</span>` : ""}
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
								</div>
								<div
									class="${PET_CONSOLE_UI_CLASSES.menu} pet-console-suite-menu"
									id="suite-menu-${suiteId}"
									data-suite-menu="${suiteId}"
									role="menu"
									${isMenuOpen ? "" : "hidden"}
								>
									${suitePolicy.canEdit ? `
										<button
											class="${PET_CONSOLE_UI_CLASSES.menuItem}"
											type="button"
											data-suite-action="upgrade"
											data-suite-id="${suiteId}"
											role="menuitem"
										>
											升级桌宠
										</button>
										${recoverySuite ? `
											<button
												class="${PET_CONSOLE_UI_CLASSES.menuItem}"
												type="button"
												data-suite-action="restore-package"
												data-suite-id="${suiteId}"
												data-suite-recovery-corrupt="false"
												role="menuitem"
												title="${escapeHtml(recoverySuite.name)}${recoverySuite.packageMetadata?.version ? ` ${escapeHtml(recoverySuite.packageMetadata.version)}` : ""}"
											>
												恢复上一版本
											</button>
										`.trim() : ""}
										${!recoverySuite && recoveryCorrupt ? `
											<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" disabled data-suite-recovery-corrupt="true" data-suite-id="${suiteId}" data-suite-action="restore-package" title="恢复快照无法读取">
												上一版本损坏
											</button>
										`.trim() : ""}
									` : ""}
									<button
										class="${PET_CONSOLE_UI_CLASSES.menuItem}"
										type="button"
										data-suite-action="view-space"
										data-suite-id="${suiteId}"
										role="menuitem"
									>
										查看空间
									</button>
									<button
										class="${PET_CONSOLE_UI_CLASSES.menuItem}"
										type="button"
										data-suite-action="export"
										data-suite-id="${suiteId}"
										role="menuitem"
									>
										导出套组
									</button>
									${suitePolicy.canChooseIdleMotion ? renderSuiteIdleMotionMenu(suiteId, idleMotionStyle) : ""}
									${
										suitePolicy.canDelete
											? `
												<button
													class="${PET_CONSOLE_UI_CLASSES.menuItemDanger}"
													type="button"
													data-suite-action="delete"
													data-suite-id="${suiteId}"
													data-destructive="true"
													role="menuitem"
												>
													删除套组
												</button>
											`.trim()
											: ""
									}
								</div>
							`.trim();

							return `
								<article class="${PET_CONSOLE_UI_CLASSES.surfaceCard} pet-ui-surface-card--selectable pet-console-suite-card" data-suite-card="${suiteId}" data-suite-active="${isActiveSuite ? "true" : "false"}" aria-current="${isActiveSuite ? "true" : "false"}">
									${renderSuitePreview(summary, previewControlsMarkup, idleMotionStyle)}
									<div class="pet-console-suite-card__content">
										<h3 title="${suiteName}" ${isActiveSuite ? "data-suite-active-name" : ""}>${suiteName}</h3>
										${renderSuiteMetadata(summary)}
									</div>
									<div class="pet-console-suite-card__actions">
										<button
											class="${PET_CONSOLE_UI_CLASSES.buttonGhost} pet-console-suite-card__details"
											type="button"
											data-suite-details="${suiteId}"
											aria-label="查看${suiteName}桌宠详情"
										>
											桌宠详情
										</button>
										${isActiveSuite ? `
											<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost} pet-console-suite-card__active-action" type="button" disabled aria-label="${suiteName}正在使用">
												正在使用
											</button>
										` : `
											<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-suite-switch="${suiteId}">
												切换
											</button>
										`}
									</div>
									${renderSuiteDetailsDialog(summary)}
								</article>
							`;
						})
						.join("")}
				</div>
				</div>
				<div class="pet-hub-online" id="pet-hub-online" data-hub-online hidden></div>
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
	previewAppliedActionMotionCycleMs,
	previewAppliedActionMotionDurationMs,
	performanceProfile,
	imageMarkerAttribute,
	stageVariant = "authoring-compact",
}: {
	slot: PetVisualSlot;
	name: string;
	previewSrc: string;
	usesSystemDefault: boolean;
	previewAppliedActionId: string | null;
	previewRuntimePlaybackType: "once" | "loop" | null;
	previewAppliedActionEffectPresets: string;
	previewAppliedActionMotionCycleMs?: number | null;
	previewAppliedActionMotionDurationMs?: number | null;
	performanceProfile?: PetPerformanceProfile;
	imageMarkerAttribute?: "data-action-editor-create-group-image-preview";
	stageVariant?: ConsolePetStageVariant;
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
			stageVariant,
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
				stageVariant,
			}),
			stageVariant,
		);
	}

	if (previewAppliedActionId === null || previewRuntimePlaybackType === null) {
		return renderActionEditorPreviewStage(
			"runtime-idle",
			`<img class="pet-console-asset-card__preview pet-action-editor-action-card__preview" data-settings-preview="${escapedSlot}"${imageMarkerAttributeMarkup} src="${escapedPreviewSrc}" alt="${escapedName}" />`,
			stageVariant,
		);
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
			motionCycleMs: previewAppliedActionMotionCycleMs,
			motionDurationMs: previewAppliedActionMotionDurationMs,
			performanceProfile,
			imageMarkerAttribute,
			stageVariant,
		}),
		stageVariant,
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
	stageVariant: ConsolePetStageVariant = "authoring-compact",
): string {
	return `
		<span
			class="pet-action-editor-action-card__preview-stage"
			data-console-pet-stage-frame="${stageVariant}"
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
	motionCycleMs,
	motionDurationMs,
	performanceProfile,
	imageMarkerAttribute,
	stageVariant = "authoring-compact",
}: {
	slot: string;
	name: string;
	previewSrc: string;
	appliedActionId: string | null;
	playbackMode: "once" | "loop" | null;
	effectPresets: string;
	motionCycleMs?: number | null;
	motionDurationMs?: number | null;
	performanceProfile?: PetPerformanceProfile;
	imageMarkerAttribute?: "data-action-editor-create-group-image-preview";
	stageVariant?: ConsolePetStageVariant;
}): string {
	const runtimePreviewType = appliedActionId !== null ? "action" : "idle";
	const displayedEffectPresets = filterPetActionEffectPresets(
		effectPresets.split(/\s+/u).filter(
			(preset): preset is PetActionEffectPreset => preset in PET_ACTION_EFFECT_PRESET_SEMANTICS,
		),
		{ playbackMode, disabledLoopEffectPresets: performanceProfile?.visualEffects.disabledLoopEffectPresets },
	).join(" ");

	if (previewSrc.trim().length === 0) {
		return renderActionEditorEmptyPreview({ slot, label: name });
	}

	return renderConsolePetPreviewStage({
		slot,
		name,
		previewSrc,
		stageClassName: "pet-action-editor-action-card__runtime-preview-stage",
		stageVariant,
		stageAttributes: {
			"data-action-editor-runtime-preview": runtimePreviewType,
			"data-pet-motion-cycle-ms": motionCycleMs == null ? null : String(motionCycleMs),
			style: motionCycleMs == null ? null : `--pet-action-motion-cycle: ${motionCycleMs}ms`,
			"data-action-editor-preview-motion-cycle-ms":
				appliedActionId === null || playbackMode !== "once" || motionCycleMs == null
					? null : String(motionCycleMs),
			"data-action-editor-preview-motion-duration-ms":
				appliedActionId === null || playbackMode !== "once" || motionDurationMs == null
					? null : String(motionDurationMs),
			"data-action-editor-preview-action-id":
				appliedActionId === null || playbackMode !== "once"
					? null
					: appliedActionId,
			"data-action-editor-preview-effect-presets":
				appliedActionId === null ||
				playbackMode !== "once" ||
				displayedEffectPresets.length === 0
					? null
					: displayedEffectPresets,
		},
		imageClassName:
			"pet-console-asset-card__preview pet-action-editor-action-card__preview",
		imageAttributes: {
			...(imageMarkerAttribute ? { [imageMarkerAttribute]: true } : {}),
		},
		appliedActionId,
		playbackMode,
		effectPresets: displayedEffectPresets,
	});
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
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames"> & { suiteId: string },
): OpenPetGalleryPreviewWindowOptions {
	return {
		suiteId: preferencesSnapshot.suiteId,
		itemId: item.id,
		src: item.src,
		title: resolveGalleryItemLabel(item, preferencesSnapshot),
		fallbackTitle: resolveGalleryFallbackTitle(item),
		originalImageName: resolveGalleryOriginalImageName(item),
		editable: !isBuiltinPetSuiteId(preferencesSnapshot.suiteId),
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
	appearanceRefs?: SuiteAppearanceRefs,
): PetSystemGalleryItem[] {
	const slotItems = Object.keys(getPetSlotBindings(appearance)).flatMap((slot) => {
		const visualSlot = slot as PetVisualSlot;
		const ref = appearanceRefs?.[visualSlot];
		// A slot name is not an asset identity. Only an explicit system ref or
		// a known built-in source can identify a system asset.
		const entry = ref?.type === "system"
			? BUILT_IN_ASSET_REGISTRY[ref.assetId]
			: appearanceRefs === undefined
				? Object.values(BUILT_IN_ASSET_REGISTRY).find(
					(asset) => asset.src === resolveAssetForSlot(appearance, visualSlot).src,
				)
				: undefined;
		if (!entry || entry.type !== "system") return [];
		const copy = PET_GALLERY_SYSTEM_COPY[visualSlot];
		return [{
			id: visualSlot,
			assetId: `system:${entry.assetId}`,
			title: copy.title,
			description: copy.description,
			src: entry.src,
		}];
	});
	const seenAssetIds = new Set<string>();
	const seenSources = new Set<string>();
	return [
		...slotItems,
		...bundledGalleryItems.map((item) => ({
			...item,
			assetId: resolveBundledSystemGalleryItemAssetId(item),
		})),
	].filter((item) => {
		if (seenAssetIds.has(item.assetId) || seenSources.has(item.src)) return false;
		seenAssetIds.add(item.assetId);
		seenSources.add(item.src);
		return true;
	});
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
	const avatarRef = activeSuite.avatar?.assetRef;
	const sourceRef = activeSuite.avatar?.source?.assetRef;
	const avatarDerivedAssetIds = new Set<string>();
	if (avatarRef?.type === "user") avatarDerivedAssetIds.add(avatarRef.assetId);
	if (sourceRef?.type === "user") {
		// A crop can reference the original idle or action material directly.
		const visualUsages = collectSuiteAssetRefs({ ...activeSuite, avatar: undefined, galleryItems: [] });
		if (!visualUsages.some(({ ref }) => ref?.type === "user" && ref.assetId === sourceRef.assetId)) {
			avatarDerivedAssetIds.add(sourceRef.assetId);
		}
	}
	return activeSuite.galleryItems
		.filter((item) => !isSystemSuiteGalleryItem(item))
		.filter((item) => !item.assetId || !avatarDerivedAssetIds.has(item.assetId))
		.map((item) => ({
			...item,
			suiteId: activeSuite.id,
		}));
}

function isSystemSuiteGalleryItem(item: PetGalleryItem): boolean {
	return item.assetRef?.type === "system" || isSystemGalleryAsset(item.assetId);
}

function isSystemGalleryAsset(assetId: string | undefined): boolean {
	return typeof assetId === "string" &&
		(assetId.startsWith("system:") || BUILT_IN_ASSET_REGISTRY[assetId]?.type === "system");
}

export function createSuiteScopedBundledGalleryItems(
	bundledGalleryItems: readonly BundledSystemGalleryItem[],
	activeSuite: PetSuite,
): readonly BundledSystemGalleryItem[] {
	return isBuiltinPetSuite(activeSuite) ? bundledGalleryItems : [];
}

function renderConsoleNavigationIcon(section: PetConsoleSection): string {
	const icons: Partial<Record<PetConsoleSection, string>> = {
		general: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5v.1h-2.6v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H6v-2.6h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1L9 6.6l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5v-.1h2.6v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.1V14h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
		traits: '<circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
		suite: '<rect x="4" y="3" width="12" height="14" rx="2"/><path d="M9 21h9a2 2 0 0 0 2-2V8"/>',
		ai: '<rect x="5" y="5" width="14" height="14" rx="4"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3M9 10h.01M15 10h.01M9 14h6"/>',
		"assistant-skills": '<path d="M12 3l7 4v5c0 4.4-3 8.5-7 9-4-.5-7-4.6-7-9V7z"/><path d="M9.5 12l1.8 1.8L15 10"/>',
		blueprint: '<rect x="3" y="3" width="6" height="6" rx="1.5"/><rect x="15" y="15" width="6" height="6" rx="1.5"/><path d="M6 9v6a3 3 0 0 0 3 3h6M9 6h6a3 3 0 0 1 3 3v2"/>',
		"action-templates": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15.5 5v14"/><path d="m10 9.5 4.5 2.5-4.5 2.5z"/>',
		gallery: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 2h10M10 10l5 3-5 3z"/>',
		advanced: '<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
	};
	return `<svg class="pet-console-nav__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[section] ?? icons.blueprint}</svg>`;
}

export function renderConsoleNav({
	activeSection,
}: {
	activeSection: PetConsoleSection;
}): string {
	return `
		<nav class="pet-console-nav" aria-label="控制台导航">
			${PET_CONSOLE_NAV_GROUPS.map((group) => {
				const sections = PET_CONSOLE_NAV_SECTIONS.filter(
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
									aria-current="${isConsoleNavigationSectionActive(activeSection, section.id) ? "page" : "false"}"
								>
									${renderConsoleNavigationIcon(section.id)}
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
	activeSuite,
	appearance,
}: {
	activeSection: PetConsoleSection;
	activeSuite: PetSuite;
	appearance: PetAppearanceConfig;
}): string {
	const suiteName = escapeHtml(activeSuite.name);
	const previewSrc = escapeHtml(resolveAssetForSlot(appearance, "idle").src);
	return `
		<aside class="pet-console-sidebar" id="pet-console-sidebar" aria-label="控制台导航">
			<div class="pet-console-sidebar__content">
				<div class="pet-console-sidebar__intro" data-tauri-drag-region>
					<span class="pet-console-sidebar__brand">z-pet</span>
					<span class="pet-console-sidebar__label">控制台</span>
				</div>
				<button class="pet-console-sidebar__suite" type="button" data-console-current-suite data-console-target="suite" aria-label="当前桌宠：${suiteName}，查看我的桌宠" title="${suiteName}">
					<span class="pet-console-sidebar__preview" aria-hidden="true"><img src="${previewSrc}" alt="" draggable="false"></span>
					<span class="pet-console-sidebar__suite-copy"><small>当前桌宠</small><strong>${suiteName}</strong></span>
					<svg class="pet-console-sidebar__chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m6 4 4 4-4 4"/></svg>
				</button>
				${renderConsoleNav({ activeSection })}
			</div>
		</aside>
	`.trim();
}

export function renderGalleryCards({
	items,
	origin,
	usage,
	openMenuId,
	preferencesSnapshot,
	selectionMode = false,
	selectedItemIds = [],
	imagePortraits,
}: {
	items: readonly (PetGalleryItem | PetSystemGalleryItem)[];
	origin: PetGalleryOrigin;
	usage?: GalleryAssetUsageMap;
	openMenuId: string | null;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
	selectionMode?: boolean;
	selectedItemIds?: readonly string[];
	imagePortraits?: ReadonlyMap<string, GalleryPortrait>;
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
			const isSystemItem = origin === "system" || isSystemGalleryAsset(item.assetId);
			const lockedReason =
				isSystemItem
					? "系统内置图片，不能删除"
					: formatGalleryLockedReason(itemUsage);
			const isDeleteLocked = isSystemItem || (itemUsage?.locked ?? false);
			const deleteTitle = isDeleteLocked ? lockedReason : "";
			const isMenuOpen = openMenuId === item.id;
			const src = escapeHtml(item.src);
			const lockHintId = lockedReason ? `gallery-lock-hint-${itemId}` : "";
			const lockHint = escapeHtml(lockedReason);
			const isSelected = selectedItemIds.includes(item.id);
			const canSelect = origin === "user" && !isDeleteLocked;
			const linked = imagePortraits?.get(item.id)?.clips;
			const relatedClips = linked?.length && !selectionMode
				? `<button type="button" class="pet-gallery-card__clips" data-gallery-portrait="${itemId}" aria-label="查看 ${title} 关联的 ${linked.length} 段短片">${linked.length} 段短片</button>`
				: "";
			// 选择态使用整卡高亮 + 左上角圆形勾选；锁定 / 系统卡不出选择控件，
			// 只保留锁定徽标并降不透明度，仍可预览。
			const selectionIndicator = selectionMode && canSelect
				? `<span class="pet-gallery-card__check" data-gallery-selection-check aria-hidden="true"></span>`
				: "";
			const lockBadgeLabel = isSystemItem ? "系统" : "使用中";
			const lockBadge = lockedReason
				? `
					<span
						class="pet-gallery-card__lock-badge"
						data-gallery-lock-badge
						tabindex="0"
						aria-describedby="${lockHintId}"
					>${lockBadgeLabel}</span>
					<span
						class="pet-gallery-card__lock-hint"
						id="${lockHintId}"
						data-gallery-lock-hint
					>${lockHint}</span>
				`.trim()
				: "";
			const previewMarkup = selectionMode
				? canSelect
					? `<button class="pet-gallery-card__preview-button pet-gallery-card__preview-button--selectable" type="button" data-gallery-selection-toggle="${itemId}" aria-pressed="${isSelected ? "true" : "false"}" aria-label="${isSelected ? "取消选择" : "选择"} ${title}"><img class="pet-gallery-card__image" src="${src}" alt="${title}" /></button>`
					: `<button class="pet-gallery-card__preview-button" type="button" data-gallery-preview-open="${itemId}" data-gallery-item-src="${src}" data-gallery-item-title="${title}" aria-label="预览 ${title}"><img class="pet-gallery-card__image" src="${src}" alt="${title}" /></button>`
				: `<button class="pet-gallery-card__preview-button" type="button" data-gallery-preview-open="${itemId}" data-gallery-item-src="${src}" data-gallery-item-title="${title}" aria-label="预览 ${title}"><img class="pet-gallery-card__image" src="${src}" alt="${title}" /></button>`;
			const cardStateClass = selectionMode
				? `${canSelect ? " pet-gallery-card--selectable" : " pet-gallery-card--locked"}${isSelected ? " pet-gallery-card--selected" : ""}`
				: "";
			const menuMarkup = selectionMode
				? ""
				: `
					<button
						class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-console-image-preview__menu-trigger pet-gallery-card__menu-trigger"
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
							class="${PET_CONSOLE_UI_CLASSES.menuItem}"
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
									class="${PET_CONSOLE_UI_CLASSES.menuItemDanger}"
									type="button"
									data-gallery-action="delete"
									data-gallery-item-id="${itemId}"
									data-destructive="true"
									role="menuitem"
									${isDeleteLocked ? "disabled" : ""}
									${deleteTitle ? `title="${escapeHtml(deleteTitle)}"` : ""}
								>
									移出当前套组
								</button>
							`.trim()
								: ""
						}
					</div>
				`.trim();

			return `
				<article
					class="pet-gallery-card${cardStateClass}"
					data-gallery-card
					data-gallery-origin="${origin}"
					data-gallery-item-id="${itemId}"
				>
					<div class="pet-console-image-preview pet-gallery-card__preview">
						${selectionIndicator}
						${lockBadge}
						${previewMarkup}
						${relatedClips}
						${menuMarkup}
					</div>
					<p class="pet-gallery-card__caption" data-gallery-caption title="${title}">${title}</p>
				</article>
			`.trim();
		})
		.join("");
}

function renderGalleryClipCard(entry: GalleryClip, portraits?: ReadonlyMap<string, GalleryPortrait>): string {
	const title = escapeHtml(entry.name);
	const duration = clipDurationLabel(entry.clip);
	const portrait = portraits?.get(formatSuiteAssetRefKey(entry.bindings[0].material.assetRef));
	return `
		<article class="pet-gallery-card" data-gallery-clip="${escapeHtml(entry.id)}">
			<div class="pet-console-image-preview pet-gallery-card__preview">
				<button class="pet-gallery-card__preview-button" type="button" data-gallery-clip-open aria-label="播放 ${title}，${duration}">
					<canvas class="pet-gallery-card__image" data-gallery-poster hidden aria-hidden="true"></canvas>
					${portrait ? `<img class="pet-gallery-card__image" src="${escapeHtml(portrait.src)}" alt="" />` : '<span>暂无封面</span>'}
					<span class="pet-gallery-card__duration">${duration}</span>
				</button>
			</div>
			<p class="pet-gallery-card__caption" title="${title}">${title}</p>
		</article>`;
}

function isGalleryItemReferenced(item: PetGalleryRenderableItem): boolean {
	// 系统素材始终视为正在使用：它属于套组的内置内容，不进入「未被引用」。
	if (item.origin === "system") {
		return true;
	}

	return (item.usage?.references.length ?? 0) > 0;
}

export interface GalleryItemFilterOptions {
	usageFilter?: PetGalleryUsageFilter;
	sourceFilter?: PetGallerySourceFilter;
	searchQuery?: string;
	preferencesSnapshot?: Pick<PetPreferences, "gallerySystemItemNames">;
}

function matchesGallerySearchQuery(
	entry: PetGalleryRenderableItem,
	searchQuery: string,
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">,
): boolean {
	const query = searchQuery.trim().toLowerCase();
	if (query.length === 0) {
		return true;
	}

	const label = resolveGalleryItemLabel(entry.item, preferencesSnapshot);
	return (
		label.toLowerCase().includes(query) ||
		resolveGalleryOriginalImageName(entry.item).toLowerCase().includes(query)
	);
}

function filterGalleryRenderableItems(
	items: readonly PetGalleryRenderableItem[],
	{
		usageFilter = "all",
		sourceFilter = "all",
		searchQuery = "",
		preferencesSnapshot = { gallerySystemItemNames: {} },
	}: GalleryItemFilterOptions = {},
): PetGalleryRenderableItem[] {
	return items.filter((entry) => {
		if (sourceFilter !== "all" && entry.origin !== sourceFilter) {
			return false;
		}
		if (usageFilter === "action-group-used" && !isGalleryItemReferenced(entry)) {
			return false;
		}
		if (usageFilter === "action-group-unused" && isGalleryItemReferenced(entry)) {
			return false;
		}
		return matchesGallerySearchQuery(entry, searchQuery, preferencesSnapshot);
	});
}

/**
 * 媒体库中图片的结果集：图片卡片、空态判断和详情窗口的浏览序列
 * 都从这里取同序列表，避免“看到的顺序”和“上一张 / 下一张的顺序”分叉。
 */
export function resolveGalleryPanelItems({
	systemItems,
	galleryItems,
	usage,
	...filterOptions
}: {
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
	usage: GalleryAssetUsageMap;
} & GalleryItemFilterOptions): {
	sourceItems: PetGalleryRenderableItem[];
	filteredItems: PetGalleryRenderableItem[];
} {
	const combinedItems: PetGalleryRenderableItem[] = [
		...galleryItems.map((item) => ({
			item,
			origin: "user" as const,
			usage: resolveGalleryItemUsage(item, usage),
		})),
		...systemItems.map((item) => ({
			item,
			origin: "system" as const,
			usage: null,
		})),
	];

	return {
		sourceItems: filterGalleryRenderableItems(combinedItems, {
			sourceFilter: filterOptions.sourceFilter,
			preferencesSnapshot: filterOptions.preferencesSnapshot,
		}),
		filteredItems: filterGalleryRenderableItems(combinedItems, filterOptions),
	};
}

export function getGallerySourceFilterLabel(
	filter: PetGallerySourceFilter,
): string {
	return (
		PET_GALLERY_SOURCE_FILTER_OPTIONS.find((option) => option.value === filter)
			?.label ?? "全部来源"
	);
}

export function getGallerySelectableItemIds(
	galleryItems: readonly PetGalleryItem[],
	usage: GalleryAssetUsageMap,
	options: GalleryItemFilterOptions = {},
): string[] {
	return filterGalleryRenderableItems(
		galleryItems.map((item) => ({
			item,
			origin: "user" as const,
			usage: resolveGalleryItemUsage(item, usage),
		})),
		options,
	)
					.filter((entry) => !isSystemGalleryAsset(entry.item.assetId) && !entry.usage?.locked)
		.map((entry) => entry.item.id);
}

function renderGallerySelectionToolbar({
	selectedCount = 0,
	selectableCount = 0,
	selectedOutsideFilterCount = 0,
	isDeleting = false,
}: {
	selectedCount?: number;
	selectableCount?: number;
	selectedOutsideFilterCount?: number;
	isDeleting?: boolean;
}): string {
	const selectedOutsideLabel = selectedOutsideFilterCount > 0
		? `<span class="pet-gallery-library__selection-outside"> · ${selectedOutsideFilterCount} 项不在当前筛选</span>`
		: "";
	return `
		<div class="pet-gallery-library__selection-toolbar" data-gallery-selection-toolbar>
			<strong class="pet-gallery-library__selection-count" data-gallery-selection-count>已选 ${selectedCount} 项${selectedOutsideLabel}</strong>
			<div class="pet-gallery-library__selection-actions">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-gallery-selection-action="select-all" data-gallery-selection-select-all data-gallery-selection-all-current${selectableCount === 0 ? " disabled" : ""}>全选当前结果</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-gallery-selection-action="clear" data-gallery-selection-clear${selectedCount === 0 ? " disabled" : ""}>清空</button>
			</div>
			<span class="pet-gallery-library__selection-hint">单击选择 · 双击 / Enter 预览 · Esc 退出</span>
			<button class="${PET_CONSOLE_UI_CLASSES.buttonDanger} pet-gallery-library__selection-delete" type="button" data-gallery-selection-action="delete" data-gallery-selection-delete${selectedCount === 0 || isDeleting ? " disabled" : ""}>${isDeleting ? "移出中…" : "移出当前套组"}</button>
		</div>
	`.trim();
}

function renderGalleryLibraryToolbar({
	mediaFilter,
	imageCount,
	clipCount,
	selectionMode,
	sourceFilter,
	usageFilter,
	searchQuery,
	selectableIds = [],
}: {
	mediaFilter: PetGalleryMediaFilter;
	imageCount: number;
	clipCount: number;
	selectionMode: boolean;
	sourceFilter: PetGallerySourceFilter;
	usageFilter: PetGalleryUsageFilter;
	searchQuery: string;
	selectableIds?: readonly string[];
}): string {
	const kinds = [
		["all", "全部", imageCount + clipCount],
		["image", "图片", imageCount],
		["clip", "短片", clipCount],
	] as const;
	return `
		<div class="pet-ui-list-toolbar pet-gallery-library__toolbar" data-gallery-toolbar data-gallery-selectable-ids="${escapeHtml(selectableIds.join(","))}">
			${selectionMode ? "" : `<div class="pet-ui-segmented-control pet-gallery-library__kinds" role="group" aria-label="素材类型">
				${kinds.map(([value, label, count]) => `<button type="button" class="pet-ui-segmented-control__item" data-gallery-media-filter="${value}" aria-pressed="${mediaFilter === value}">${label} <span>${count}</span></button>`).join("")}
			</div>`}
			<label class="${PET_CONSOLE_UI_CLASSES.searchField} pet-gallery-library__search">
				${renderPetUiSearchFieldIcon()}
				<input
					type="search"
					class="${PET_CONSOLE_UI_CLASSES.searchInput}"
					data-gallery-search
					placeholder="名称、动作或文件名"
					aria-label="搜索素材"
					value="${escapeHtml(searchQuery)}"
				/>
			</label>
			<div class="pet-gallery-library__filters">
				<label class="pet-gallery-library__filter" for="gallery-source-filter">
					<span>来源</span>
					<select id="gallery-source-filter" class="${PET_CONSOLE_UI_CLASSES.select} pet-ui-native-select-proxy" data-gallery-source-filter aria-label="素材来源筛选" aria-hidden="true" tabindex="-1">
						${PET_GALLERY_SOURCE_FILTER_OPTIONS
							.map(
								(option) =>
									`<option value="${option.value}"${sourceFilter === option.value ? " selected" : ""}>${escapeHtml(option.label)}</option>`,
							)
							.join("")}
					</select>
					${renderSelectMenu({
						options: PET_GALLERY_SOURCE_FILTER_OPTIONS,
						currentValue: sourceFilter,
						ariaLabel: "素材来源筛选",
						menuAttribute: "data-gallery-source-filter-menu",
						className: "pet-gallery-library__filter-menu",
					})}
				</label>
				<label class="pet-gallery-library__filter" for="gallery-usage-filter">
					<span>引用状态</span>
					<select id="gallery-usage-filter" class="${PET_CONSOLE_UI_CLASSES.select} pet-ui-native-select-proxy" data-gallery-usage-filter aria-label="引用状态筛选" aria-hidden="true" tabindex="-1">
						${PET_GALLERY_USAGE_FILTER_OPTIONS
							.map(
								(option) =>
									`<option value="${option.value}"${usageFilter === option.value ? " selected" : ""}>${escapeHtml(option.label)}</option>`,
							)
							.join("")}
					</select>
					${renderSelectMenu({
						options: PET_GALLERY_USAGE_FILTER_OPTIONS,
						currentValue: usageFilter,
						ariaLabel: "引用状态筛选",
						menuAttribute: "data-gallery-usage-filter-menu",
						className: "pet-gallery-library__filter-menu",
					})}
				</label>
			</div>
		</div>
	`.trim();
}

/* 结果摘要与分页固定在网格下方状态行：工具栏只承接筛选控件，浏览状态不再随
   窗口宽度折回工具栏形成两行割裂。分页是带边界的整体控件：chevron 翻页 +
   可点击页码（窗口化 + 省略号），当前页用共享选中态表达。 */
function renderGalleryLibraryPagination({
	pagination,
}: {
	pagination: ReturnType<typeof paginateListItems<unknown>>;
}): string {
	const pageTokens = getPaginatedListPageTokens({
		page: pagination.page,
		pageCount: pagination.pageCount,
	});
	const pages = pageTokens
		.map((token) => {
			if (token === "ellipsis") {
				return `<span class="pet-ui-pagination__ellipsis" aria-hidden="true">…</span>`;
			}
			const isCurrent = token === pagination.page;
			return `<button class="pet-ui-pagination__page" type="button" data-gallery-pagination-page="${token}" aria-label="第 ${token} 页"${isCurrent ? ' aria-current="page"' : ""}>${token}</button>`;
		})
		.join("");
	return `
		<div class="pet-ui-pagination" data-gallery-pagination-controls>
			<button class="pet-ui-pagination__action" type="button" data-gallery-pagination="previous" aria-label="上一页" title="上一页"${pagination.page <= 1 ? " disabled" : ""}>
				<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 4-4 4 4 4"/></svg>
			</button>
			<div class="pet-ui-pagination__pages" role="group" aria-label="页码">
				${pages}
			</div>
			<button class="pet-ui-pagination__action" type="button" data-gallery-pagination="next" aria-label="下一页" title="下一页"${pagination.page >= pagination.pageCount ? " disabled" : ""}>
				<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 4 4 4-4 4"/></svg>
			</button>
		</div>
	`.trim();
}

function renderGalleryLibraryFooter({
	sourceFilter,
	mediaFilter,
	pagination,
}: {
	sourceFilter: PetGallerySourceFilter;
	mediaFilter: PetGalleryMediaFilter;
	pagination: ReturnType<typeof paginateListItems<unknown>>;
}): string {
	const label = sourceFilter === "all"
		? { all: "全部素材", image: "全部图片", clip: "全部短片" }[mediaFilter]
		: getGallerySourceFilterLabel(sourceFilter);
	return `
		<div class="pet-gallery-library__footer" data-gallery-footer>
			<span data-gallery-list-summary role="status">${escapeHtml(label)} · ${formatPaginatedListRangeLabel(pagination)}</span>
			${renderGalleryLibraryPagination({ pagination })}
		</div>
	`.trim();
}

function renderGalleryEmptyState({
	suiteName,
	mediaFilter,
	sourceFilter,
	isFiltered,
	sourceHasItems,
	canEdit,
}: {
	suiteName: string;
	mediaFilter: PetGalleryMediaFilter;
	sourceFilter: PetGallerySourceFilter;
	isFiltered: boolean;
	sourceHasItems: boolean;
	canEdit: boolean;
}): string {
	if (mediaFilter === "clip") {
		const empty = !isFiltered && sourceFilter === "all";
		return `<div class="pet-gallery-library__empty pet-gallery-library__empty--quiet" data-gallery-empty>
			<p class="pet-gallery-library__empty-title">${empty ? "当前桌宠还没有短片" : "没有匹配的短片"}</p>
			${empty && canEdit ? '<p class="pet-gallery-library__empty-hint">在交互蓝图的自由活动或摸头动作中添加短片。</p>' : ""}
		</div>`;
	}
	if (canEdit && !sourceHasItems && !isFiltered && sourceFilter !== "system") {
		return `
			<div class="pet-gallery-library__empty" data-gallery-empty>
				<div class="pet-gallery-library__empty-icon" aria-hidden="true">
					<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4.5 18l5-5 3.5 3.5L17 12l2.5 2.5"/></svg>
				</div>
				<p class="pet-gallery-library__empty-title">「${escapeHtml(suiteName)}」还没有图片</p>
				<p class="pet-gallery-library__empty-hint">上传的图片只属于当前套组，可作为外观或动作素材使用。</p>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary} pet-gallery-library__empty-upload" type="button" data-gallery-upload-trigger>上传图片</button>
			</div>
		`.trim();
	}

	const message = sourceHasItems || isFiltered || !canEdit
		? (mediaFilter === "image" ? "没有匹配的图片" : "没有匹配的素材")
		: "当前套组没有系统素材";
	return `
		<div class="pet-gallery-library__empty pet-gallery-library__empty--quiet" data-gallery-empty>
			${escapeHtml(message)}
		</div>
	`.trim();
}

export function renderGalleryDeleteConfirmation({
	request,
	activeSuiteName,
	isDeleting = false,
}: {
	request: GalleryDeleteRequest;
	activeSuiteName: string;
	isDeleting?: boolean;
}): string {
	const itemCount = request.itemIds.length;
	return `
		<div class="pet-ui-modal pet-gallery-delete-modal" data-gallery-delete-modal>
				<div class="pet-ui-modal__scrim pet-gallery-delete-modal__scrim" data-gallery-selection-action="cancel" data-gallery-delete-cancel></div>
			<section class="pet-ui-dialog pet-gallery-delete-dialog" data-gallery-delete-dialog role="dialog" aria-modal="true" aria-labelledby="gallery-delete-title" aria-describedby="gallery-delete-description" tabindex="-1">
				<div class="pet-ui-dialog__copy">
					<p class="pet-ui-dialog__eyebrow">媒体库</p>
					<h3 id="gallery-delete-title" class="pet-ui-dialog__title">移出 ${itemCount} 项图片？</h3>
					<p id="gallery-delete-description" class="pet-ui-dialog__body">将从套组「${escapeHtml(activeSuiteName)}」移出这些图片。底层图片文件会保留，其他套组不受影响。确认时会再次检查最新引用。</p>
				</div>
				<div class="pet-ui-dialog__actions pet-ui-dialog__actions--comfortable">
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-gallery-selection-action="cancel" data-gallery-delete-cancel${isDeleting ? " disabled" : ""}>取消</button>
						<button class="${PET_CONSOLE_UI_CLASSES.buttonDanger}" type="button" data-gallery-selection-action="confirm" data-gallery-delete-confirm data-gallery-delete-suite-id="${escapeHtml(request.suiteId)}"${isDeleting ? " disabled" : ""}>${isDeleting ? "移出中…" : "确认移出"}</button>
				</div>
			</section>
		</div>
	`.trim();
}

export function renderGalleryPanel({
	clips = [],
	portraits,
	imagePortraits,
	mediaFilter = "all",
	systemItems,
	canEdit = true,
	galleryItems,
	usage,
	openMenuId,
	sourceFilter = "user",
	usageFilter,
	searchQuery = "",
	activePage,
	preferencesSnapshot,
	selectionMode = false,
	selectionSuiteId = null,
	selectedItemIds = [],
	pendingDeleteRequest = null,
	isDeletingGalleryItems = false,
	activeSuiteName = "当前套组",
}: {
	clips?: readonly GalleryClip[];
	portraits?: ReadonlyMap<string, GalleryPortrait>;
	imagePortraits?: ReadonlyMap<string, GalleryPortrait>;
	mediaFilter?: PetGalleryMediaFilter;
	systemItems: readonly PetSystemGalleryItem[];
	canEdit?: boolean;
	galleryItems: readonly PetGalleryItem[];
	usage: GalleryAssetUsageMap;
	openMenuId: string | null;
	sourceFilter?: PetGallerySourceFilter;
	usageFilter: PetGalleryUsageFilter;
	searchQuery?: string;
	activePage: number;
	selectionSuiteId?: string | null;
	preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
	selectionMode?: boolean;
	selectedItemIds?: readonly string[];
	pendingDeleteRequest?: GalleryDeleteRequest | null;
	isDeletingGalleryItems?: boolean;
	activeSuiteName?: string;
}): string {
	const filterOptions: GalleryItemFilterOptions = {
		usageFilter,
		sourceFilter,
		searchQuery,
		preferencesSnapshot,
	};
	const { sourceItems, filteredItems } = resolveGalleryPanelItems({
		systemItems,
		galleryItems,
		usage,
		...filterOptions,
	});
	const visibleClips = filterGalleryClips(clips, { sourceFilter, usageFilter, searchQuery });
	const kind = selectionMode ? "image" : mediaFilter;
	const pagination = paginateListItems<GalleryClip | PetGalleryRenderableItem>({
		items: kind === "image" ? filteredItems : kind === "clip" ? visibleClips : [...visibleClips, ...filteredItems],
		page: activePage,
		itemsPerPage: GALLERY_ITEMS_PER_PAGE,
	});
	const selectedSet = new Set(selectedItemIds);
	const selectableIds = getGallerySelectableItemIds(galleryItems, usage, filterOptions);
	const selectedOutsideFilterCount = selectedItemIds.filter((itemId) => !selectableIds.includes(itemId)).length;
	const isFiltered = searchQuery.trim().length > 0 || usageFilter !== "all";

	return `
		<section class="pet-console-panel" data-console-panel="gallery">
			<div class="pet-gallery-library" data-gallery-library data-gallery-selection-mode="${selectionMode ? "true" : "false"}"${selectionSuiteId ? ` data-gallery-selection-suite-id="${escapeHtml(selectionSuiteId)}"` : ""}>
				${renderGalleryLibraryToolbar({
					mediaFilter: kind,
					imageCount: filteredItems.length,
					clipCount: visibleClips.length,
					selectionMode,
					sourceFilter,
					usageFilter,
					searchQuery,
					selectableIds,
				})}
				${selectionMode ? renderGallerySelectionToolbar({
					selectedCount: selectedItemIds.length,
					selectableCount: selectableIds.length,
					selectedOutsideFilterCount,
					isDeleting: isDeletingGalleryItems,
				}) : ""}
				<div class="pet-gallery-library__main" data-gallery-library-main>
					${
						pagination.pageItems.length === 0
							? renderGalleryEmptyState({
								suiteName: activeSuiteName,
								mediaFilter: kind,
								sourceFilter,
								isFiltered,
								sourceHasItems: sourceItems.length > 0,
								canEdit,
							})
							: `
								<div class="pet-gallery-grid" data-gallery-grid>
									${pagination.pageItems
										.map(entry => "clip" in entry ? renderGalleryClipCard(entry, portraits)
											: renderGalleryCards({
												items: [entry.item],
												origin: entry.origin,
												imagePortraits,
												usage,
												openMenuId,
												preferencesSnapshot,
												selectionMode,
												selectedItemIds: [...selectedSet],
											}),
										)
										.join("")}
								</div>
							`.trim()
					}
				</div>
				${renderGalleryLibraryFooter({
					sourceFilter,
					mediaFilter: kind,
					pagination,
				})}
				${pendingDeleteRequest ? renderGalleryDeleteConfirmation({
					request: pendingDeleteRequest,
					activeSuiteName,
					isDeleting: isDeletingGalleryItems,
				}) : ""}
				${canEdit && kind !== "clip" ? `<input
					class="pet-gallery-library__upload-input"
					data-gallery-upload
					type="file"
					accept="image/*"
					multiple
					hidden
				/>` : ""}
			</div>
		</section>
	`.trim();
}
