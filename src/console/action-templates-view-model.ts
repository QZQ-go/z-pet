import {
	adaptAppliedPetActionForMode,
	getRuntimeActionTemplateCatalogEntries,
	type PetRuntimeActionTemplateCatalogEntry,
} from "../runtime/pet-applied-actions";
import { resolveAppliedActionLivePlaybackMode, resolveAppliedActionMotionDurationMs } from "../runtime/pet-motion-lifecycle";
import { PET_VISUAL_SLOTS, type PetVisualSlot } from "../asset-store/pet-visual-slots";
import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import { getRequiredMotionDurationMsForPresets } from "../runtime/pet-motion-contract";
import type {
	PetActionEditorActionGroup,
	PetActionEditorModel,
	PetActionEditorStateGroupId,
	PetActionGroupAuthoringPolicy,
} from "../suite/pet-action-editor-model";
import {
	createPetActionTemplateRegistry,
	type PetActionTemplateRegistryEntry,
	type PetActionTemplateDefinitionV1,
	type PetActionTemplateTimingPolicy,
} from "../runtime/pet-action-template-registry";
import {
	createPetActionDurationPresentation,
	createPetActionEffectComposition,
	createPetActionEffectTechnicalDisclosure,
	formatPetActionDurationText,
	getPetActionPlaybackSemantics,
	type PetActionDurationPresentationView,
	type PetActionEffectCompositionView,
	type PetActionEffectTechnicalDisclosure,
	type PetActionPlaybackSemanticsView,
	type PetActionPlaybackType,
} from "./action-effect-presentation";

export type ActionTemplateUnavailableReasonCode =
	| "missing-template"
	| "not-runtime-registered"
	| "runtime-once-unsafe-preset"
	| "missing-handoff-metadata"
	| "duration-too-short";

export type ActionTemplateRuntimeAvailability =
	| {
			readonly status: "available";
			readonly requiredDurationMs: number;
			readonly reasonCode: null;
			readonly message: null;
			readonly repairDirection: null;
	  }
	| {
			readonly status: "unavailable";
			readonly requiredDurationMs: number;
			readonly reasonCode: ActionTemplateUnavailableReasonCode;
			readonly message: string;
			readonly repairDirection: string;
	  };

export type ActionTemplatePreviewAssetSource =
	| "current-suite-material"
	| "catalog-base"
	| "default-pet-material"
	| "temporary-override";

/** A same-slot bundled material available to the template library. */
export interface ActionTemplatePreviewMaterial {
	readonly id: string;
	readonly slot: PetVisualSlot;
	readonly src: string;
	readonly label: string | null;
	readonly source: "default-pet-material";
	readonly isDefault: boolean;
}

/** Page-local material replacement. It is never persisted to suite state. */
export interface ActionTemplatePreviewMaterialOverride {
	readonly id: string;
	readonly assetKey: string;
	readonly src: string;
	readonly label: string | null;
	readonly source: "gallery";
}

export interface ActionTemplatePreviewAssetView {
	readonly source: ActionTemplatePreviewAssetSource;
	readonly src: string | null;
	/** Preview-only sample material does not represent saved suite configuration. */
	readonly isSampleAsset: boolean;
	readonly materialLabel: string | null;
	readonly note: string | null;
}

export type ActionGroupAssetStatus =
	| {
			readonly status: "ready";
			readonly enabledMaterialCount: number;
			readonly previewableMaterialCount: number;
			readonly coverSrc: string;
			readonly reasonCode: null;
			readonly message: null;
			readonly repairDirection: null;
	  }
	| {
			readonly status: "missing";
			readonly enabledMaterialCount: number;
			readonly previewableMaterialCount: number;
			readonly coverSrc: null;
			readonly reasonCode: "missing-action-group-material";
			readonly message: string;
			readonly repairDirection: string;
	  };

export interface ActionTemplateSelectionView {
	/** 当前实际生效的模板 id（显式选择，或回落/系统默认后的结果）。 */
	readonly templateId: string | null;
	readonly label: string | null;
	/** 用户显式保存的模板选择；使用系统默认时为 null。 */
	readonly explicitSelectedTemplateId: string | null;
	readonly usesSystemDefault: boolean;
	readonly selectionNote: string | null;
	readonly compatibility: "system-default" | "compatible" | "fallback";
	readonly failureReason: string | null;
}

export interface ActionTemplatePlaybackProjectionView {
	readonly templatePlaybackType: PetActionPlaybackType | null;
	/** runtime projection 的实际播放语义，可能与模板声明不同（如反馈槽位的单次动作按循环反馈执行）。 */
	readonly runtimeLivePlaybackType: PetActionPlaybackType | null;
	readonly playback: PetActionPlaybackSemanticsView | null;
	readonly differsFromRuntime: boolean;
}

/** Resolved group-scoped entry for the page-local, read-only material browser. */
export interface ActionTemplateCurrentSuiteMaterialView {
	/** Group-local entry identity, never derived from its URL. */
	readonly id: string;
	readonly src: string;
	readonly label: string | null;
	readonly enabled: boolean;
	readonly previewOnly: boolean;
}

export interface ActionTemplateCurrentSuiteGroupView {
	readonly actionGroupId: string;
	/** Preserve editor groups filtered out of normal runtime due to missing material. */
	readonly previewActionGroup: PetActionEditorActionGroup;
	readonly name: string;
	readonly description: string;
	readonly slotId: string;
	readonly slotLabel: string | null;
	readonly isFallbackAnchor: boolean;
	readonly stateGroup: {
		readonly id: PetActionEditorStateGroupId;
		readonly name: string;
		readonly tag: string;
		readonly ruleSummary: string;
	};
	readonly returnTargetLabel: string | null;
	readonly selectedTemplate: ActionTemplateSelectionView;
	readonly templatePlayback: ActionTemplatePlaybackProjectionView;
	readonly duration: PetActionDurationPresentationView;
	readonly asset: ActionGroupAssetStatus;
	readonly previewAsset: ActionTemplatePreviewAssetView;
	/** Includes resolved disabled entries without changing the runtime material pool. */
	readonly materials: readonly ActionTemplateCurrentSuiteMaterialView[];
	readonly authoringPolicy: PetActionGroupAuthoringPolicy;
}

/** One effective template with its previewable action-group usages in editor order. */
export interface ActionTemplateCurrentSuiteTemplateView {
	readonly templateId: string;
	readonly template: ActionTemplateView;
	readonly usages: readonly ActionTemplateCurrentSuiteGroupView[];
	/** Number of usages visible after a state-group filter. */
	readonly usageCount: number;
	/** Number of previewable usages before a state-group filter. */
	readonly totalUsageCount: number;
}

export interface ActionTemplateView {
	readonly id: string;
	/** Registry ownership used to keep builtin/user/imported projections distinct. */
	readonly source: "builtin" | "user" | "imported";
	/** canonical 模板名，是模板身份的主标题。 */
	readonly label: string;
	/** runtime 展示名，与 canonical 不同时提供（如 soft-breath 显示为「静息」）。 */
	readonly runtimeLabel: string | null;
	readonly displayLabel: string;
	readonly englishName: string | null;
	readonly description: string;
	readonly canonicalRole: "action-template" | "system-baseline";
	readonly templateGroup: {
		readonly id: string;
		readonly label: string;
	};
	readonly baseSlot: {
		readonly id: string;
		readonly label: string | null;
	};
	readonly playbackType: PetActionPlaybackType;
	readonly playback: PetActionPlaybackSemanticsView;
	readonly effectComposition: PetActionEffectCompositionView;
	readonly templateMotionCycleMs: number;
	readonly timingPolicy: PetActionTemplateTimingPolicy;
	readonly duration: PetActionDurationPresentationView;
	readonly runtime: {
		readonly registered: boolean;
		readonly availability: ActionTemplateRuntimeAvailability;
		readonly playbackBySlot: Readonly<Partial<Record<PetVisualSlot, PetActionPlaybackType>>>;
		readonly motionDurationBySlot: Readonly<Partial<Record<PetVisualSlot, number>>>;
	};
	readonly previewAsset: ActionTemplatePreviewAssetView;
	/** Stable default-pet material used by the template-library preview. */
	readonly templateLibraryPreviewAsset: ActionTemplatePreviewAssetView;
	/** Same-slot default-pet materials offered to the library picker. */
	readonly templateLibraryMaterials: readonly ActionTemplatePreviewMaterial[];
	/** Catalog base asset used only when a selected action group has no material. */
	readonly catalogBaseAssetSrc: string | null;
	readonly currentSuiteUsage: {
		readonly selectedByActionGroupIds: readonly string[];
		readonly isSelectedInCurrentSuite: boolean;
	};
	readonly requiresNewArt: boolean;
	readonly notes: string;
	readonly technical: PetActionEffectTechnicalDisclosure;
}

export interface ActionTemplatesViewModel {
	/** 全部模板（含系统基线和缺失引用占位），逐项携带 runtime 注册与兼容性事实。 */
	readonly allTemplates: readonly ActionTemplateView[];
	/** runtime 已注册且通过运动契约检查的模板，作为展览页「全部模板」默认列表。 */
	readonly exhibitTemplates: readonly ActionTemplateView[];
	/** Semantic alias for the template-library section. */
	readonly templateLibraryItems: readonly ActionTemplateView[];
	/** 当前套组的动作组视图，保留编辑模型顺序与状态组上下文。 */
	readonly currentSuiteGroups: readonly ActionTemplateCurrentSuiteGroupView[];
	/** Semantic alias for the current-pet section. */
	readonly currentPetActionGroups: readonly ActionTemplateCurrentSuiteGroupView[];
	/** Current-pet browser projection; excludes usages without resolved material. */
	readonly currentSuiteTemplates: readonly ActionTemplateCurrentSuiteTemplateView[];
	/** 当前套组显式选择或系统默认生效的模板 id（按动作组顺序去重）。 */
	readonly currentSuiteSelectedTemplateIds: readonly string[];
}

export interface CreateActionTemplatesViewModelInput {
	/** 当前套组的动作编辑模型；素材解析（asset resolver）结果已内嵌在 materialPool 中。 */
	readonly actionEditorModel: PetActionEditorModel;
}

interface ActionTemplateGroupContext {
	readonly group: PetActionEditorActionGroup;
	readonly effectiveTemplateId: string | null;
	readonly canonicalTemplate: ActionTemplateRegistryProjection | undefined;
	readonly previewMaterial: {
		readonly src: string;
		readonly label: string | null;
	} | null;
	readonly asset: ActionGroupAssetStatus;
}

interface ActionTemplateRegistryProjection {
	readonly id: string;
	readonly source: "builtin" | "user" | "imported";
	readonly label: string;
	readonly englishName: string;
	readonly description: string;
	readonly baseSlot: PetVisualSlot;
	readonly baseAssetSrc: string;
	readonly effectPresets: PetActionTemplateDefinitionV1["motion"]["effectPresets"];
	readonly durationMs: number;
	readonly playbackType: PetActionTemplateDefinitionV1["motion"]["playbackType"];
	readonly role: "action-template" | "system-baseline";
	readonly runtimeRegistered: boolean;
	readonly deletable: boolean;
	readonly isFallbackAnchor: boolean;
	readonly group: string;
	readonly requiresNewArt: boolean;
	readonly notes: string;
	readonly definition: PetActionTemplateDefinitionV1;
}

function projectRegistryEntry(entry: PetActionTemplateRegistryEntry): ActionTemplateRegistryProjection {
	const definition = entry.definition;
	const slot = PET_VISUAL_SLOTS[definition.baseSlot];
	const metadata = entry.metadata;
	return {
		id: definition.id,
		source: entry.source,
		label: definition.display.label,
		englishName: definition.display.englishName ?? definition.id,
		description: definition.display.description ?? "",
		baseSlot: definition.baseSlot,
		baseAssetSrc: metadata?.baseAssetSrc ?? slot.assetSrc,
		effectPresets: definition.motion.effectPresets,
		durationMs: definition.motion.motionCycleMs,
		playbackType: definition.motion.playbackType,
		role: metadata?.role ?? entry.role ?? "action-template",
		runtimeRegistered: entry.runtimeRegistered,
		deletable: entry.deletable,
		isFallbackAnchor: entry.isFallbackAnchor,
		group: metadata?.group ?? entry.group ?? deriveTemplateGroupFromBaseSlot(definition.baseSlot),
		requiresNewArt: metadata?.requiresNewArt ?? entry.requiresNewArt ?? false,
		notes: definition.notes ?? "",
		definition,
	};
}

function deriveTemplateGroupFromBaseSlot(baseSlot: PetVisualSlot): string {
	if (baseSlot === "idle" || baseSlot === "working") return "work-interruption";
	if (baseSlot.startsWith("rest-")) return "healing";
	if (baseSlot.startsWith("feedback-")) return "interaction";
	return "interaction";
}

function normalizeMaterialSrc(src: string | null | undefined): string | null {
	const normalizedSrc = typeof src === "string" ? src.trim() : "";

	return normalizedSrc.length > 0 ? normalizedSrc : null;
}

function createCurrentSuiteMaterials(
	group: PetActionEditorActionGroup,
): readonly ActionTemplateCurrentSuiteMaterialView[] {
	const materials: ActionTemplateCurrentSuiteMaterialView[] = [];
	const usedIds = new Set<string>();
	group.materialPool.materials.forEach((material, index) => {
		const src = normalizeMaterialSrc(material.src);
		if (src === null) return;
		const baseId = material.id?.trim() || `${group.id}:preview-material-${index + 1}`;
		let id = baseId;
		let duplicate = 1;
		while (usedIds.has(id)) id = `${baseId}:entry-${++duplicate}`;
		usedIds.add(id);
		materials.push({
			id,
			src,
			label: material.label ?? null,
			enabled: material.enabled,
			previewOnly: !material.enabled,
		});
	});
	return materials;
}

function aggregateCurrentSuiteTemplates(
	groups: readonly ActionTemplateCurrentSuiteGroupView[],
	templates: readonly ActionTemplateView[],
): readonly ActionTemplateCurrentSuiteTemplateView[] {
	const templatesById = new Map(templates.map((template) => [template.id, template]));
	const usagesByTemplateId = new Map<string, ActionTemplateCurrentSuiteGroupView[]>();
	for (const group of groups) {
		const templateId = group.selectedTemplate.templateId;
		if (templateId === null || group.materials.length === 0) continue;
		const usages = usagesByTemplateId.get(templateId) ?? [];
		usages.push(group);
		usagesByTemplateId.set(templateId, usages);
	}
	return [...usagesByTemplateId].flatMap(([templateId, usages]) => {
		const template = templatesById.get(templateId);
		return template ? [{ templateId, template, usages, usageCount: usages.length, totalUsageCount: usages.length }] : [];
	});
}

/** Filter usages before counting; no empty template rows or source mutations. */
export function filterCurrentSuiteTemplates(
	templates: readonly ActionTemplateCurrentSuiteTemplateView[],
	stateGroupId: PetActionEditorStateGroupId | null,
): readonly ActionTemplateCurrentSuiteTemplateView[] {
	if (stateGroupId === null) return templates;
	return templates.flatMap((entry) => {
		const usages = entry.usages.filter((usage) => usage.stateGroup.id === stateGroupId);
		return usages.length > 0 ? [{ ...entry, usages, usageCount: usages.length }] : [];
	});
}

/**
 * Build the default-pet material candidates without consulting the active
 * suite. The first item is always the stable bundled source used initially;
 * additional items are same-slot bundled variants for the picker.
 */
export function getDefaultPetPreviewMaterials(
	slot: PetVisualSlot,
	defaultSrc: string | null | undefined,
): readonly ActionTemplatePreviewMaterial[] {
	const candidates: ActionTemplatePreviewMaterial[] = [];
	const normalizedDefaultSrc = normalizeMaterialSrc(defaultSrc);
	if (normalizedDefaultSrc) {
		candidates.push({
			id: `default-pet:${slot}`,
			slot,
			src: normalizedDefaultSrc,
			label: "默认桌宠",
			source: "default-pet-material",
			isDefault: true,
		});
	}
	const defaultItem = BUNDLED_SYSTEM_GALLERY_ITEMS.find((item) => item.src === normalizedDefaultSrc);
	for (const item of BUNDLED_SYSTEM_GALLERY_ITEMS) {
		if (!defaultItem || !item.id.startsWith(`${defaultItem.id}-`)) continue;
		if (candidates.some((candidate) => candidate.src === item.src)) continue;
		candidates.push({
			id: item.id,
			slot,
			src: item.src,
			label: item.title,
			source: "default-pet-material",
			isDefault: false,
		});
	}
	return candidates;
}

function resolveGroupPreviewMaterial(group: PetActionEditorActionGroup): {
	previewMaterial: { src: string; label: string | null } | null;
	enabledMaterialCount: number;
	previewableMaterialCount: number;
} {
	const enabledMaterials = group.materialPool.enabledMaterials;
	const previewableMaterials = enabledMaterials.filter(
		(material) => normalizeMaterialSrc(material.src) !== null,
	);
	const coverSrc = normalizeMaterialSrc(group.materialPool.coverMaterial?.src);
	const coverIsPreviewable =
		coverSrc !== null &&
		previewableMaterials.some((material) => normalizeMaterialSrc(material.src) === coverSrc);
	const chosenMaterial = coverIsPreviewable
		? group.materialPool.coverMaterial
		: previewableMaterials[0] ?? null;
	const chosenSrc = normalizeMaterialSrc(chosenMaterial?.src);

	return {
		previewMaterial:
			chosenSrc !== null
				? { src: chosenSrc, label: chosenMaterial?.label ?? null }
				: null,
		enabledMaterialCount: enabledMaterials.length,
		previewableMaterialCount: previewableMaterials.length,
	};
}

function resolveGroupAssetStatus(
	previewMaterial: { src: string; label: string | null } | null,
	enabledMaterialCount: number,
	previewableMaterialCount: number,
): ActionGroupAssetStatus {
	if (previewMaterial) {
		return {
			status: "ready",
			enabledMaterialCount,
			previewableMaterialCount,
			coverSrc: previewMaterial.src,
			reasonCode: null,
			message: null,
			repairDirection: null,
		};
	}

	return {
		status: "missing",
		enabledMaterialCount,
		previewableMaterialCount,
		coverSrc: null,
		reasonCode: "missing-action-group-material",
		message: `当前动作组没有可用的启用素材，无法用套组素材预览；可改用示例素材预览。`,
		repairDirection: "若要查看当前套组效果，请导入并启用至少一份动作组素材；也可以继续使用示例素材预览。",
	};
}

function createActionTemplateGroupContext(
	group: PetActionEditorActionGroup,
	canonicalItemsById: ReadonlyMap<string, ActionTemplateRegistryProjection>,
): ActionTemplateGroupContext {
	const effectiveTemplateId =
		group.summary.previewAppliedActionId ?? group.summary.selectedAppliedActionId ?? null;
	const { previewMaterial, enabledMaterialCount, previewableMaterialCount } =
		resolveGroupPreviewMaterial(group);

	return {
		group,
		effectiveTemplateId,
		canonicalTemplate:
			effectiveTemplateId !== null ? canonicalItemsById.get(effectiveTemplateId) : undefined,
		previewMaterial,
		asset: resolveGroupAssetStatus(
			previewMaterial,
			enabledMaterialCount,
			previewableMaterialCount,
		),
	};
}

function resolveTemplateRuntimeAvailability(
	item: ActionTemplateRegistryProjection,
	runtimeEntry: PetRuntimeActionTemplateCatalogEntry | undefined,
): ActionTemplateRuntimeAvailability {
	if (!item.runtimeRegistered || !runtimeEntry) {
		return {
			status: "unavailable",
			reasonCode: "not-runtime-registered",
			message: `动作模板 ${item.label}（${item.id}）未注册到运行时模板目录，仅存在于 canonical 目录。`,
			requiredDurationMs: getRequiredMotionDurationMsForPresets(item.effectPresets),
			repairDirection: "改选已注册模板，或先将该模板加入 runtime 模板目录并通过运动契约检查。",
		};
	}

	const compatibility = runtimeEntry.compatibility;

	if (!compatibility.ok) {
		return {
			status: "unavailable",
			reasonCode: compatibility.reasonCode,
			message: compatibility.message,
			requiredDurationMs: compatibility.requiredDurationMs,
			repairDirection: resolveRuntimeRepairDirection(
				compatibility.reasonCode,
				compatibility.requiredDurationMs,
			),
		};
	}

	return {
		status: "available",
		reasonCode: null,
		message: null,
		repairDirection: null,
		requiredDurationMs: compatibility.requiredDurationMs,
	};
}

function resolveRuntimeRepairDirection(
	reasonCode: Exclude<ActionTemplateUnavailableReasonCode, "not-runtime-registered" | "missing-template">,
	requiredDurationMs: number,
): string {
	switch (reasonCode) {
		case "runtime-once-unsafe-preset":
			return "改为循环播放，或移除该动效后补齐运行时单次播放契约。";
		case "missing-handoff-metadata":
			return "为该动效补齐 handoff 元数据，或改为循环播放。";
		case "duration-too-short":
			return `将动作组停留时长调至至少 ${formatPetActionDurationText(requiredDurationMs)}，再重新检查。`;
	}
}

function resolveTemplateGroupLabel(group: string): string {
	if (group === "system") {
		return "系统基线";
	}

	const labels: Readonly<Record<string, string>> = {
		healing: "治愈",
		mischievous: "搞怪",
		interaction: "互动",
		"work-interruption": "工作打断",
		"edge-behavior": "边缘行为",
	};
	return labels[group] ?? group;
}

function createTemplatePreviewAsset(
	item: ActionTemplateRegistryProjection,
	readySelections: ReadonlyArray<{ src: string; label: string | null }>,
	selectedByActionGroupIds: readonly string[],
): ActionTemplatePreviewAssetView {
	const readySelection = readySelections[0];

	if (readySelection) {
		return {
			source: "current-suite-material",
			src: readySelection.src,
			isSampleAsset: false,
			materialLabel: readySelection.label,
			note: null,
		};
	}

	return {
		source: "catalog-base",
		src: item.baseAssetSrc,
		isSampleAsset: true,
		materialLabel: null,
		note:
			selectedByActionGroupIds.length > 0
				? "示例素材：当前套组选择了该模板，但没有可用素材。"
				: "示例素材 · 当前套组未选择。",
	};
}

function createActionTemplateView(
	item: ActionTemplateRegistryProjection,
	options: {
		runtimeEntry: PetRuntimeActionTemplateCatalogEntry | undefined;
		selectedByActionGroupIds: readonly string[];
		readySelections: ReadonlyArray<{ src: string; label: string | null }>;
		definition: PetActionTemplateDefinitionV1 | undefined;
		actionTemplates: readonly PetActionTemplateDefinitionV1[];
	},
): ActionTemplateView {
	const availability = resolveTemplateRuntimeAvailability(item, options.runtimeEntry);
	const runtimeLabel = options.runtimeEntry?.label ?? null;
	const playbackBySlot: Partial<Record<PetVisualSlot, PetActionPlaybackType>> = {};
	const motionDurationBySlot: Partial<Record<PetVisualSlot, number>> = {};
	if (availability.status === "available") {
		for (const slot of Object.keys(PET_VISUAL_SLOTS) as PetVisualSlot[]) {
			const action = adaptAppliedPetActionForMode(item.id, slot, options.actionTemplates);
			const playback = resolveAppliedActionLivePlaybackMode(action);
			if (playback) playbackBySlot[slot] = playback;
			if (action) motionDurationBySlot[slot] = resolveAppliedActionMotionDurationMs(action);
		}
	}
	const templateLibraryMaterials = getDefaultPetPreviewMaterials(item.baseSlot as PetVisualSlot, item.baseAssetSrc);
	const templateLibraryPreviewAsset: ActionTemplatePreviewAssetView = templateLibraryMaterials[0]
		? {
			source: "default-pet-material",
			src: templateLibraryMaterials[0].src,
			isSampleAsset: true,
			materialLabel: templateLibraryMaterials[0].label,
			note: "默认桌宠素材：仅用于模板库预览。",
		}
		: {
			source: "default-pet-material",
			src: null,
			isSampleAsset: true,
			materialLabel: null,
			note: "默认桌宠素材不可用。",
		};

	return {
		id: item.id,
		source: item.source,
		label: item.label,
		runtimeLabel: runtimeLabel !== null && runtimeLabel !== item.label ? runtimeLabel : null,
		displayLabel: item.label,
		englishName: item.englishName,
		description: item.description,
		canonicalRole: item.role,
		templateGroup: {
			id: item.group,
			label: resolveTemplateGroupLabel(item.group),
		},
		baseSlot: {
			id: item.baseSlot,
			label: PET_VISUAL_SLOTS[item.baseSlot].label,
		},
		playbackType: item.playbackType,
		playback: getPetActionPlaybackSemantics(item.playbackType),
		effectComposition: createPetActionEffectComposition(item.effectPresets),
		templateMotionCycleMs: item.durationMs,
		timingPolicy: options.definition?.motion.timingPolicy ?? "uniform",
		duration: createPetActionDurationPresentation({
			templateMotionCycleMs: item.durationMs,
		}),
		runtime: {
			registered: item.runtimeRegistered,
			availability,
			playbackBySlot,
			motionDurationBySlot,
		},
		previewAsset: createTemplatePreviewAsset(
			item,
			options.readySelections,
			options.selectedByActionGroupIds,
		),
		templateLibraryPreviewAsset,
		templateLibraryMaterials,
		catalogBaseAssetSrc: item.baseAssetSrc,
		currentSuiteUsage: {
			selectedByActionGroupIds: [...options.selectedByActionGroupIds],
			isSelectedInCurrentSuite: options.selectedByActionGroupIds.length > 0,
		},
		requiresNewArt: item.requiresNewArt,
		notes: item.notes,
		technical: createPetActionEffectTechnicalDisclosure({
			actionId: item.id,
			baseSlotId: item.baseSlot,
			playbackType: item.playbackType,
			effectPresets: item.effectPresets,
		}),
	};
}

/** Keep unresolved references inspectable without inventing runnable motion. */
export function createMissingActionTemplateView(
	templateId: string,
	groups: readonly ActionTemplateCurrentSuiteGroupView[] = [],
): ActionTemplateView {
	const selectedGroups = groups.filter((group) => group.selectedTemplate.templateId === templateId);
	const group = selectedGroups[0];
	const label = templateId || "空模板引用";
	return {
		id: templateId,
		source: "user",
		label,
		runtimeLabel: null,
		displayLabel: label,
		englishName: null,
		description: "模板定义缺失，请返回交互蓝图重新选择模板。",
		canonicalRole: "action-template",
		templateGroup: { id: "interaction", label: "缺失模板" },
		baseSlot: { id: group?.slotId ?? "unknown", label: group?.slotLabel ?? null },
		// Placeholder fields are never used for playback or shown as known motion.
		playbackType: "once",
		playback: getPetActionPlaybackSemantics("once"),
		effectComposition: createPetActionEffectComposition([]),
		templateMotionCycleMs: 0,
		timingPolicy: "uniform",
		duration: createPetActionDurationPresentation({ templateMotionCycleMs: 0 }),
		runtime: {
			registered: false,
			playbackBySlot: {},
			motionDurationBySlot: {},
			availability: {
				status: "unavailable",
				reasonCode: "missing-template",
				message: `找不到动作模板 ${label}，无法播放。`,
				requiredDurationMs: 0,
				repairDirection: "返回交互蓝图重新选择模板，或恢复缺失的模板定义。",
			},
		},
		previewAsset: group?.previewAsset ?? {
			source: "catalog-base", src: null, isSampleAsset: true, materialLabel: null, note: "模板定义缺失，暂无预览素材。",
		},
		templateLibraryPreviewAsset: {
			source: "default-pet-material",
			src: null,
			isSampleAsset: true,
			materialLabel: null,
			note: "模板定义缺失，暂无默认桌宠素材。",
		},
		templateLibraryMaterials: [],
		catalogBaseAssetSrc: null,
		currentSuiteUsage: {
			selectedByActionGroupIds: selectedGroups.map((entry) => entry.actionGroupId),
			isSelectedInCurrentSuite: selectedGroups.length > 0,
		},
		requiresNewArt: false,
		notes: "",
		technical: createPetActionEffectTechnicalDisclosure({ actionId: templateId, baseSlotId: group?.slotId, effectPresets: [] }),
	};
}

function resolveReturnTargetLabel(group: PetActionEditorActionGroup): string | null {
	if (group.definition.isFallbackAnchor) {
		return "其他状态结束后回到这里";
	}

	switch (group.definition.behaviorState) {
		case "free-activity":
			return "结束后回到静息";
		case "user-feedback":
			return "结束后回到触发前的状态";
		case "expression":
			return "短暂表达后回到静息";
		case "working":
			return "由外部工作信号决定何时离开";
		default:
			return null;
	}
}

function createGroupPreviewAssetView(context: ActionTemplateGroupContext): ActionTemplatePreviewAssetView {
	if (context.previewMaterial) {
		return {
			source: "current-suite-material",
			src: context.previewMaterial.src,
			isSampleAsset: false,
			materialLabel: context.previewMaterial.label,
			note: null,
		};
	}

	return {
		source: "catalog-base",
		src: context.canonicalTemplate?.baseAssetSrc ?? null,
		isSampleAsset: true,
		materialLabel: null,
		note: context.canonicalTemplate
			? "当前动作组缺少可用素材，预览使用示例素材。"
			: "当前动作组未选择模板，暂无预览素材。",
	};
}

function createCurrentSuiteGroupView(
	context: ActionTemplateGroupContext,
): ActionTemplateCurrentSuiteGroupView {
	const { group, canonicalTemplate } = context;
	const summary = group.summary;
	const templatePlaybackType = summary.previewTemplatePlaybackType;
	const runtimeLivePlaybackType = summary.previewRuntimePlaybackType;

	return {
		actionGroupId: group.id,
		previewActionGroup: group,
		name: group.definition.name,
		description: group.definition.description,
		slotId: group.slot,
		slotLabel: PET_VISUAL_SLOTS[group.slot].label,
		isFallbackAnchor: group.definition.isFallbackAnchor,
		stateGroup: {
			id: group.definition.behaviorState,
			name: group.definition.stateGroupName,
			tag: group.definition.stateGroupTag,
			ruleSummary: group.definition.stateGroupRuleSummary,
		},
		returnTargetLabel: resolveReturnTargetLabel(group),
		selectedTemplate: {
			templateId: context.effectiveTemplateId,
			label: canonicalTemplate?.label ?? summary.selectedAppliedActionLabel,
			explicitSelectedTemplateId: summary.selectedAppliedActionId,
			usesSystemDefault: summary.usesSystemDefault,
			selectionNote: summary.usesSystemDefault ? "使用系统默认模板" : null,
			compatibility: summary.selectedTemplateCompatibility,
			failureReason: summary.selectedTemplateFailureReason,
		},
		templatePlayback: {
			templatePlaybackType,
			runtimeLivePlaybackType,
			playback: templatePlaybackType === null ? null : getPetActionPlaybackSemantics(templatePlaybackType),
			differsFromRuntime:
				templatePlaybackType !== null &&
				runtimeLivePlaybackType !== null &&
				templatePlaybackType !== runtimeLivePlaybackType,
		},
		duration: createPetActionDurationPresentation({
			templateMotionCycleMs:
				canonicalTemplate?.durationMs ?? summary.requiredMotionDurationMs ?? 0,
			actionGroupStayMs: group.editable.durationMs,
		}),
		asset: context.asset,
		previewAsset: createGroupPreviewAssetView(context),
		materials: createCurrentSuiteMaterials(group),
		authoringPolicy: group.authoringPolicy,
	};
}

export function createActionTemplatesViewModel({
	actionEditorModel,
}: CreateActionTemplatesViewModelInput): ActionTemplatesViewModel {
	const actionTemplates = actionEditorModel.actionTemplates ?? [];
	const registry = createPetActionTemplateRegistry({ userTemplates: actionTemplates });
	const registryItems = registry.entries.map(projectRegistryEntry);
	const canonicalItemsById = new Map(registryItems.map((item) => [item.id, item]));
	const runtimeEntriesById = new Map(
		getRuntimeActionTemplateCatalogEntries(actionTemplates).map((entry) => [entry.id, entry]),
	);
	const groupContexts = actionEditorModel.actionGroups.map((group) =>
		createActionTemplateGroupContext(group, canonicalItemsById),
	);
	const selectedGroupIdsByTemplateId = new Map<string, string[]>();
	const readySelectionsByTemplateId = new Map<string, Array<{ src: string; label: string | null }>>();

	for (const context of groupContexts) {
		if (context.effectiveTemplateId === null) {
			continue;
		}

		const selectedGroupIds = selectedGroupIdsByTemplateId.get(context.effectiveTemplateId) ?? [];
		selectedGroupIds.push(context.group.id);
		selectedGroupIdsByTemplateId.set(context.effectiveTemplateId, selectedGroupIds);

		if (context.previewMaterial) {
			const readySelections = readySelectionsByTemplateId.get(context.effectiveTemplateId) ?? [];
			readySelections.push({
				src: context.previewMaterial.src,
				label: context.previewMaterial.label,
			});
			readySelectionsByTemplateId.set(context.effectiveTemplateId, readySelections);
		}
	}

	const allTemplates = registryItems.map((item) =>
		createActionTemplateView(item, {
			runtimeEntry: runtimeEntriesById.get(item.id),
			selectedByActionGroupIds: selectedGroupIdsByTemplateId.get(item.id) ?? [],
			readySelections: readySelectionsByTemplateId.get(item.id) ?? [],
			definition: item.definition,
			actionTemplates,
		}),
	);
	const currentSuiteSelectedTemplateIds = [
		...new Set(
			groupContexts
				.map((context) => context.effectiveTemplateId)
				.filter((templateId): templateId is string => templateId !== null),
		),
	];
	const currentSuiteGroups = groupContexts.map(createCurrentSuiteGroupView);
	for (const templateId of currentSuiteSelectedTemplateIds) {
		if (!canonicalItemsById.has(templateId)) {
			allTemplates.push(createMissingActionTemplateView(templateId, currentSuiteGroups));
		}
	}

	const templateLibraryItems = allTemplates.filter(
		(template) => template.runtime.availability.status === "available",
	);
	return {
		allTemplates,
		exhibitTemplates: templateLibraryItems,
		templateLibraryItems,
		currentSuiteGroups,
		currentPetActionGroups: currentSuiteGroups,
		currentSuiteTemplates: aggregateCurrentSuiteTemplates(currentSuiteGroups, allTemplates),
		currentSuiteSelectedTemplateIds,
	};
}
