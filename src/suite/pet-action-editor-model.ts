import type { PetMaterialClipRef } from "./pet-material-clip";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import { resolveSuiteAssetRef } from "./pet-suite-asset-resolver";
import type { PetActionGroupMaterialPool } from "./pet-suite-model";
import {
	adaptAppliedPetActionForMode,
	adaptAppliedPetActionForModeResult,
	getAppliedPetActionsForMode,
	getSlotLocalAppliedPetActionsForMode,
	getRuntimeActionTemplateCatalogEntries,
	getRuntimeActionTemplateCatalog,
	type PetAppliedPetAction,
	resolveDefaultAppliedActionIdForMode,
} from "../runtime/pet-applied-actions";
import { getRequiredMotionDurationMsForPresets } from "../runtime/pet-motion-contract";
import { resolveAppliedActionLivePlaybackMode, resolveAppliedActionMotionDurationMs } from "../runtime/pet-motion-lifecycle";
import type { PetActionTemplateDefinitionV1 } from "../runtime/pet-action-template-registry";

export interface PetActionGroupSetting {
	durationMs: number;
	selectedAppliedActionId: string | null;
}

export type PetActionEditorAssetRef =
	| { type: "system"; assetId: string }
	| { type: "user"; assetId: string };

export interface PetActionEditorModelInput {
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	actionTemplates?: readonly PetActionTemplateDefinitionV1[];
	createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
	actionGroupMaterialPools?: PetActionEditorResolvedActionGroupMaterialPool[];
	removedActionEditorActionGroupIds?: string[];
}

export interface PetActionEditorCreatedActionGroupInput {
	id: string;
	name?: string;
	description?: string;
	stateGroupId: PetActionEditorStateGroupId;
	visualSlot: PetVisualSlot;
	assetRef?: PetActionEditorAssetRef;
	imageSrc?: string;
	durationMs: number;
	selectedAppliedActionId: string | null;
}

export interface PetActionEditorSuiteActionGroupInput
	extends PetActionEditorCreatedActionGroupInput {
	source?: "user";
}

const ACTION_EDITOR_STATE_GROUP_IDS = [
	"idle",
	"free-activity",
	"user-feedback",
	"expression",
	"working",
] as const;

const FREE_ACTIVITY_VISUAL_SLOTS: readonly PetVisualSlot[] = ["free-activity"];

export type PetActionEditorStateGroupId =
	(typeof ACTION_EDITOR_STATE_GROUP_IDS)[number];
export type PetActionEditorActionGroupId = string;

export interface PetActionEditorActionGroupDefinition {
	id: PetActionEditorActionGroupId;
	behaviorState: PetActionEditorStateGroupId;
	visualSlot: PetVisualSlot;
	name: string;
	description: string;
	systemRole: "baseline-fallback" | null;
	isFallbackAnchor: boolean;
	stateGroupName: string;
	stateGroupTag: string;
	stateGroupRuleSummary: string;
}

export interface PetActionEditorActionGroupEditableProjection {
	durationMs: number;
	selectedAppliedActionId: string | null;
	imageSrc?: string;
	isCustomized: boolean;
}

export type PetActionTemplateCandidateScope =
	| "slot-local"
	| "shared-representative"
	| "cross-slot";

const ACTION_TEMPLATE_CANDIDATE_GROUP_LABELS: Record<
	PetActionTemplateCandidateScope,
	string
> = {
	"slot-local": "当前动作组模板",
	"shared-representative": "共享代表模板",
	"cross-slot": "其他动作组模板",
};

export interface PetActionEditorActionGroupResolvedVisual {
	src: string;
	hitTestSrc: string;
	assetKey: string;
}

export interface PetActionGroupMaterialProjection {
	clipRef?: PetMaterialClipRef;
	id: string;
	assetRef: PetActionEditorAssetRef | null;
	src: string | null;
	enabled: boolean;
	label?: string;
	isLegacySingleMaterial: boolean;
}

export interface PetActionGroupMaterialPoolProjection {
	actionGroupId: PetActionEditorActionGroupId;
	coverMaterial: PetActionGroupMaterialProjection | null;
	enabledMaterials: PetActionGroupMaterialProjection[];
	materials: PetActionGroupMaterialProjection[];
	usesLegacySingleMaterial: boolean;
}

export interface PetActionEditorResolvedActionGroupMaterialPool
	extends PetActionGroupMaterialPool {
	resolvedMaterialSources?: Partial<Record<string, string>>;
}

export interface PetActionEditorActionGroupSummary {
	templateCatalogEntries: Array<{
		id: string;
		label: string;
		baseSlot: PetVisualSlot;
		playbackMode: "once" | "loop";
		compatible: boolean;
		reasonCode?: string;
		message?: string;
	}>;
	availableAppliedActions: Array<{ id: string; label: string }>;
	templateCandidateGroups: Array<{
		scope: PetActionTemplateCandidateScope;
		label: string;
		options: Array<{
			id: string;
			label: string;
			baseSlot: PetVisualSlot;
		}>;
	}>;
	defaultAppliedActionId: string | null;
	selectedAppliedActionId: string | null;
	runtimeSelectedAppliedActionId: string | null;
	previewAppliedActionId: string | null;
	systemRole: "baseline-fallback" | null;
	usesSystemDefault: boolean;
	selectedAppliedActionLabel: string | null;
	runtimeActionLabels: string[];
	runtimeActionSummary: string;
	canSwitchAction: boolean;
	selectedTemplatePlaybackType: "once" | "loop" | null;
	selectedTemplatePlaybackLabel: string | null;
	selectedTemplateCompatibility: "system-default" | "compatible" | "fallback";
	selectedTemplateFailureReason: string | null;
	selectedAppliedActionEffectPresets: string;
	previewTemplatePlaybackType: "once" | "loop" | null;
	previewRuntimePlaybackType: "once" | "loop" | null;
	previewAppliedActionEffectPresets: string;
	previewAppliedActionMotionCycleMs: number | null;
	previewAppliedActionMotionDurationMs: number | null;
	requiredMotionDurationMs: number | null;
	hasRuntimeAction: boolean;
	stateGroupId: PetActionEditorStateGroupId;
	stateGroupName: string;
	stateGroupTag: string;
	stateGroupRuleSummary: string;
}

export interface PetActionGroupAuthoringPolicy {
	canEditAsset: boolean;
	canEditDuration: boolean;
	canEditTemplate: boolean;
	canDelete: boolean;
	canBindToTriggers: boolean;
	templateCatalogScope:
		| "fallback-only"
		| "compatible-runtime-templates"
		| "all-runtime-templates";
	protectedReason?: "idle-fallback";
}

export interface PetActionEditorActionGroup {
	id: PetActionEditorActionGroupId;
	slot: PetVisualSlot;
	definition: PetActionEditorActionGroupDefinition;
	editable: PetActionEditorActionGroupEditableProjection;
	materialPool: PetActionGroupMaterialPoolProjection;
	resolvedVisual?: PetActionEditorActionGroupResolvedVisual;
	summary: PetActionEditorActionGroupSummary;
	authoringPolicy: PetActionGroupAuthoringPolicy;
	source?: "user";
}

export interface PetActionEditorModel {
	actionGroups: PetActionEditorActionGroup[];
	actionTemplates?: readonly PetActionTemplateDefinitionV1[];
}

const DEFAULT_ACTION_DURATION_MS = 5_000;

const ACTION_EDITOR_ACTION_GROUP_DEFINITIONS = [
	{
		id: "idle",
		behaviorState: "idle",
		visualSlot: "idle",
		name: "默认动作组",
		description: "静息状态的默认展示动作。",
		systemRole: "baseline-fallback",
		isFallbackAnchor: true,
		stateGroupName: "静息状态组",
		stateGroupTag: "静息",
		stateGroupRuleSummary: "其他状态结束后默认回到这里。",
	},
	{
		id: "rest-phone",
		behaviorState: "free-activity",
		visualSlot: "free-activity",
		name: "自由活动动作组",
		description: "属于自由活动动作池，按当前套组配置播放。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "自由活动状态组",
		stateGroupTag: "自由活动",
		stateGroupRuleSummary: "空闲后触发，随机选择动作组，再回到静息态。",
	},
	{
		id: "rest-tiptoe",
		behaviorState: "free-activity",
		visualSlot: "free-activity",
		name: "自由活动动作组",
		description: "属于自由活动动作池，按当前套组配置播放。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "自由活动状态组",
		stateGroupTag: "自由活动",
		stateGroupRuleSummary: "空闲后触发，随机选择动作组，再回到静息态。",
	},
	{
		id: "rest-popsicle",
		behaviorState: "free-activity",
		visualSlot: "free-activity",
		name: "自由活动动作组",
		description: "属于自由活动动作池，按当前套组配置播放。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "自由活动状态组",
		stateGroupTag: "自由活动",
		stateGroupRuleSummary: "空闲后触发，随机选择动作组，再回到静息态。",
	},
	{
		id: "feedback-head-pat",
		behaviorState: "user-feedback",
		visualSlot: "feedback-head-pat",
		name: "摸头反馈组",
		description: "用户触发摸头反馈时使用的动作。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "用户反馈状态组",
		stateGroupTag: "用户反馈",
		stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
	},
	{
		id: "feedback-shy",
		behaviorState: "user-feedback",
		visualSlot: "feedback-shy",
		name: "害羞反馈组",
		description: "用户触发害羞反馈时使用的动作。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "用户反馈状态组",
		stateGroupTag: "用户反馈",
		stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
	},
	{
		id: "feedback-phone-call",
		behaviorState: "user-feedback",
		visualSlot: "feedback-phone-call",
		name: "电话反馈组",
		description: "用户触发电话反馈时使用的动作。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "用户反馈状态组",
		stateGroupTag: "用户反馈",
		stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
	},
	{
		id: "feedback-thinking",
		behaviorState: "user-feedback",
		visualSlot: "feedback-thinking",
		name: "思考反馈组",
		description: "聊天等待模型回复时使用的思考动作。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "用户反馈状态组",
		stateGroupTag: "用户反馈",
		stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
	},
	{
		id: "expression",
		behaviorState: "expression",
		visualSlot: "expression",
		name: "星星眼表情组",
		description: "由 LLM 受控触发的星星眼表情表现。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "表情状态组",
		stateGroupTag: "表情",
		stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
	},
	{
		id: "expression-singing",
		behaviorState: "expression",
		visualSlot: "expression-singing",
		name: "唱歌表情组",
		description: "由 LLM 受控触发的唱歌表情表现。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "表情状态组",
		stateGroupTag: "表情",
		stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
	},
	{
		id: "expression-crying",
		behaviorState: "expression",
		visualSlot: "expression-crying",
		name: "大哭表情组",
		description: "由 LLM 受控触发的大哭表情表现。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "表情状态组",
		stateGroupTag: "表情",
		stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
	},
	{
		id: "expression-angry",
		behaviorState: "expression",
		visualSlot: "expression-angry",
		name: "生气表情组",
		description: "由 LLM 受控触发的生气表情表现。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "表情状态组",
		stateGroupTag: "表情",
		stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
	},
	{
		id: "expression-happy",
		behaviorState: "expression",
		visualSlot: "expression-happy",
		name: "开心表情组",
		description: "由 LLM 受控触发的开心表情表现。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "表情状态组",
		stateGroupTag: "表情",
		stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
	},
	{
		id: "expression-sleepy",
		behaviorState: "expression",
		visualSlot: "expression-sleepy",
		name: "困倦表情组",
		description: "由 LLM 受控触发的困倦表情表现。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "表情状态组",
		stateGroupTag: "表情",
		stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
	},
	{
		id: "expression-smug",
		behaviorState: "expression",
		visualSlot: "expression-smug",
		name: "得意表情组",
		description: "由 LLM 受控触发的得意表情表现。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "表情状态组",
		stateGroupTag: "表情",
		stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
	},
	{
		id: "expression-confused",
		behaviorState: "expression",
		visualSlot: "expression-confused",
		name: "疑惑表情组",
		description: "由 LLM 受控触发的疑惑表情表现。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "表情状态组",
		stateGroupTag: "表情",
		stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
	},
	{
		id: "working",
		behaviorState: "working",
		visualSlot: "working",
		name: "工作动作组",
		description: "桌宠进入工作状态时使用的展示动作。",
		systemRole: null,
		isFallbackAnchor: false,
		stateGroupName: "工作状态组",
		stateGroupTag: "工作",
		stateGroupRuleSummary: "由外部工作信号驱动。",
	},
] as const satisfies readonly PetActionEditorActionGroupDefinition[];

const ACTION_EDITOR_ACTION_GROUP_DEFINITION_BY_ID = Object.fromEntries(
	ACTION_EDITOR_ACTION_GROUP_DEFINITIONS.map((definition) => [
		definition.id,
		definition,
	]),
) as Record<PetActionEditorActionGroupId, PetActionEditorActionGroupDefinition>;

const ACTION_EDITOR_ACTION_GROUP_SLOT_BY_ID = Object.fromEntries(
	ACTION_EDITOR_ACTION_GROUP_DEFINITIONS.map((definition) => [
		definition.id,
		definition.visualSlot,
	]),
) as Record<PetActionEditorActionGroupId, PetVisualSlot>;

const CREATED_ACTION_GROUP_STATE_GROUP_INSERTION_ORDER =
	ACTION_EDITOR_STATE_GROUP_IDS.filter((stateGroupId) => stateGroupId !== "idle");

const PROTECTED_ACTION_EDITOR_ACTION_GROUP_IDS = new Set<string>(
	ACTION_EDITOR_ACTION_GROUP_DEFINITIONS
		.filter(
			(definition) =>
				definition.systemRole === "baseline-fallback" ||
				definition.isFallbackAnchor,
		)
		.map((definition) => definition.id),
);

const REMOVABLE_BUILT_IN_ACTION_EDITOR_ACTION_GROUP_IDS = new Set<string>(
	ACTION_EDITOR_ACTION_GROUP_DEFINITIONS
		.filter(
			(definition) =>
				!PROTECTED_ACTION_EDITOR_ACTION_GROUP_IDS.has(definition.id),
		)
		.map((definition) => definition.id),
);

export function isProtectedActionEditorActionGroupId(
	actionGroupId: string,
): boolean {
	return PROTECTED_ACTION_EDITOR_ACTION_GROUP_IDS.has(actionGroupId);
}

export function isRemovableBuiltInActionEditorActionGroupId(
	actionGroupId: string,
): boolean {
	return REMOVABLE_BUILT_IN_ACTION_EDITOR_ACTION_GROUP_IDS.has(actionGroupId);
}

export function isBuiltInActionEditorActionGroupId(
	actionGroupId: string,
): boolean {
	return actionGroupId in ACTION_EDITOR_ACTION_GROUP_DEFINITION_BY_ID;
}

export function createDefaultPetActionEditorSuiteActionGroups({
	actionGroupSettings,
	createdActionGroups = [],
	removedActionEditorActionGroupIds = [],
}: {
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
	removedActionEditorActionGroupIds?: string[];
}): PetActionEditorSuiteActionGroupInput[] {
	const removedActionGroupIds = new Set(
		removedActionEditorActionGroupIds.filter((id) =>
			isRemovableBuiltInActionEditorActionGroupId(id),
		),
	);
	const builtInActionGroups: PetActionEditorSuiteActionGroupInput[] =
		ACTION_EDITOR_ACTION_GROUP_DEFINITIONS
		.filter((definition) => !removedActionGroupIds.has(definition.id))
		.map((definition) => {
			const setting = actionGroupSettings[definition.visualSlot];

			return {
				id: definition.id,
				stateGroupId: definition.behaviorState,
				visualSlot: definition.visualSlot,
				durationMs: setting?.durationMs ?? DEFAULT_ACTION_DURATION_MS,
				selectedAppliedActionId: setting?.selectedAppliedActionId ?? null,
			} satisfies PetActionEditorSuiteActionGroupInput;
		});
	const approvedCreatedActionGroups = createdActionGroups
		.filter(isApprovedCreatedActionGroup)
		.map((createdActionGroup) => ({
			...createdActionGroup,
			source: "user" as const,
		}));
	const idleGroupCount = builtInActionGroups.filter(
		(actionGroup) => actionGroup.stateGroupId === "idle",
	).length;

	if (approvedCreatedActionGroups.length === 0) {
		return builtInActionGroups;
	}

	return insertCreatedActionGroupsByStateGroup(
		builtInActionGroups,
		approvedCreatedActionGroups,
		idleGroupCount,
		(actionGroup) => actionGroup.stateGroupId,
	);
}

function isApprovedCreatedActionGroup(
	createdActionGroup: PetActionEditorCreatedActionGroupInput,
): boolean {
	return (
		createdActionGroup.stateGroupId !== "idle" &&
		(createdActionGroup.stateGroupId === "free-activity"
			? FREE_ACTIVITY_VISUAL_SLOTS.includes(createdActionGroup.visualSlot)
			: ACTION_EDITOR_ACTION_GROUP_DEFINITIONS.some(
			(definition) =>
				definition.behaviorState === createdActionGroup.stateGroupId &&
				definition.visualSlot === createdActionGroup.visualSlot,
			))
	);
}

function createCreatedActionGroupDefinition(
	createdActionGroup: PetActionEditorCreatedActionGroupInput,
	fallbackName?: string,
): PetActionEditorActionGroupDefinition {
	const template = ACTION_EDITOR_ACTION_GROUP_DEFINITIONS.find(
		(definition) =>
			definition.behaviorState === createdActionGroup.stateGroupId &&
			definition.visualSlot === createdActionGroup.visualSlot,
	) ?? ACTION_EDITOR_ACTION_GROUP_DEFINITIONS.find(
		(definition) => definition.behaviorState === createdActionGroup.stateGroupId,
	);

	if (!template) {
		throw new Error(
			`Unsupported created action group slot: ${createdActionGroup.visualSlot}`,
		);
	}

	return {
		...template,
		id: createdActionGroup.id,
		name: createdActionGroup.name?.trim() || fallbackName || template.name,
		description: createdActionGroup.description?.trim() || template.description,
		behaviorState: createdActionGroup.stateGroupId,
		visualSlot: createdActionGroup.visualSlot,
	};
}

function createFreeActivityFallbackNames(
	actionGroups: readonly PetActionEditorSuiteActionGroupInput[],
): Map<string, string> {
	let index = 0;
	const names = new Map<string, string>();
	for (const actionGroup of actionGroups) {
		if (actionGroup.stateGroupId !== "free-activity") continue;
		index += 1;
		if (!actionGroup.name?.trim()) {
			names.set(actionGroup.id, `随机动作组 ${index}`);
		}
	}
	return names;
}

function createCreatedActionEditorActionGroup(
	createdActionGroup: PetActionEditorCreatedActionGroupInput,
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
	materialPoolsByActionGroupId: ReadonlyMap<string, PetActionEditorResolvedActionGroupMaterialPool>,
	fallbackName?: string,
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetActionEditorActionGroup {
	const definition = createCreatedActionGroupDefinition(createdActionGroup, fallbackName);
	const imageSrc = createdActionGroup.imageSrc?.trim();
	const editableProjection = {
		durationMs: createdActionGroup.durationMs,
		selectedAppliedActionId: createdActionGroup.selectedAppliedActionId,
		imageSrc: createdActionGroup.imageSrc,
		isCustomized:
			(createdActionGroup.imageSrc?.trim().length ?? 0) > 0 ||
			typeof appearanceSources[createdActionGroup.visualSlot] === "string",
	} satisfies PetActionEditorActionGroupEditableProjection;
	const summary = createActionGroupSummary(
		createdActionGroup.visualSlot,
		definition,
		editableProjection,
		{ useRuntimeActionTemplateCatalog: true, templateDefinitions },
	);
	const editable = {
		...editableProjection,
		selectedAppliedActionId: summary.selectedAppliedActionId,
	};
	const materialPool = createLegacySingleMaterialPoolProjection({
		actionGroupId: createdActionGroup.id,
		src: imageSrc || null,
		assetRef: createdActionGroup.assetRef ?? null,
		label: createdActionGroup.name,
	});
	const resolvedMaterialPool = createMaterialPoolProjection(
		createdActionGroup.id,
		materialPoolsByActionGroupId,
		materialPool,
	);

	return {
		id: createdActionGroup.id,
		slot: createdActionGroup.visualSlot,
		definition,
		editable,
		materialPool: resolvedMaterialPool,
		...(imageSrc
			? {
					resolvedVisual: {
						src: imageSrc,
						hitTestSrc: imageSrc,
						assetKey: createdActionGroup.id,
					},
		}
			: {}),
		summary,
		authoringPolicy: createActionGroupAuthoringPolicy(definition, {
			source: "user",
			useRuntimeActionTemplateCatalog: true,
		}),
		source: "user",
	};
}

function createBuiltInSuiteActionEditorActionGroup(
	suiteActionGroup: PetActionEditorSuiteActionGroupInput,
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
	materialPoolsByActionGroupId: ReadonlyMap<string, PetActionEditorResolvedActionGroupMaterialPool>,
	fallbackName?: string,
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetActionEditorActionGroup | null {
	const baseDefinition = ACTION_EDITOR_ACTION_GROUP_DEFINITION_BY_ID[suiteActionGroup.id];

	if (!baseDefinition || isProtectedActionEditorActionGroupId(baseDefinition.id) && baseDefinition.id !== "idle") {
		return null;
	}
	const definition = {
		...baseDefinition,
		name: suiteActionGroup.name?.trim() || fallbackName || baseDefinition.name,
		description: suiteActionGroup.description?.trim() || baseDefinition.description,
	};

	const editableProjection = {
		durationMs: suiteActionGroup.durationMs,
		selectedAppliedActionId: suiteActionGroup.selectedAppliedActionId,
		isCustomized: typeof appearanceSources[definition.visualSlot] === "string",
	} satisfies PetActionEditorActionGroupEditableProjection;
	const summary = createActionGroupSummary(
		definition.visualSlot,
		definition,
		editableProjection,
		{ templateDefinitions },
	);
	const editable = {
		...editableProjection,
		selectedAppliedActionId: summary.usesSystemDefault
			? null
			: summary.selectedAppliedActionId,
	};
	const materialPool = createLegacySingleMaterialPoolProjection({
		actionGroupId: definition.id,
		src: appearanceSources[definition.visualSlot] ?? null,
		assetRef: suiteActionGroup.assetRef ?? null,
		label: definition.name,
	});
	const resolvedMaterialPool = createMaterialPoolProjection(
		definition.id,
		materialPoolsByActionGroupId,
		materialPool,
	);

	return {
		id: definition.id,
		slot: definition.visualSlot,
		definition,
		editable,
		materialPool: resolvedMaterialPool,
		summary,
		authoringPolicy: createActionGroupAuthoringPolicy(definition),
	};
}

function createSuiteActionEditorActionGroup(
	suiteActionGroup: PetActionEditorSuiteActionGroupInput,
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
	materialPoolsByActionGroupId: ReadonlyMap<string, PetActionEditorResolvedActionGroupMaterialPool>,
	fallbackName?: string,
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetActionEditorActionGroup | null {
	if (isBuiltInActionEditorActionGroupId(suiteActionGroup.id)) {
		return createBuiltInSuiteActionEditorActionGroup(
			suiteActionGroup,
			appearanceSources,
			materialPoolsByActionGroupId,
			fallbackName,
			templateDefinitions,
		);
	}

	if (!isApprovedCreatedActionGroup(suiteActionGroup)) {
		return null;
	}

	return createCreatedActionEditorActionGroup(
		suiteActionGroup,
		appearanceSources,
		materialPoolsByActionGroupId,
		fallbackName,
		templateDefinitions,
	);
}

export function resolvePetActionEditorActionGroupSlot(
	actionGroupId: PetActionEditorActionGroupId,
): PetVisualSlot {
	return ACTION_EDITOR_ACTION_GROUP_SLOT_BY_ID[actionGroupId];
}

export function getPetActionEditorActionGroupDefinition(
	actionGroupId: PetActionEditorActionGroupId,
): PetActionEditorActionGroupDefinition {
	return ACTION_EDITOR_ACTION_GROUP_DEFINITION_BY_ID[actionGroupId];
}

function createRuntimeActionSummary(
	runtimeActionLabels: string[],
	selectedAppliedActionLabel: string | null,
): string {
	if (selectedAppliedActionLabel !== null) {
		return `当前模板：${selectedAppliedActionLabel}`;
	}

	if (runtimeActionLabels.length === 0) {
		return "该动作组尚未注册模板";
	}

	return `可选模板：${runtimeActionLabels.join(" / ")}`;
}

function usesSystemDefaultSelection(
	definition: PetActionEditorActionGroupDefinition,
	selectedAppliedActionId: string | null,
): boolean {
	return (
		definition.systemRole === "baseline-fallback" &&
		selectedAppliedActionId === null
	);
}

function resolveActionEditorAppliedActionLabel(
	_slot: PetVisualSlot,
	label: string,
): string {
	return label;
}

function getTemplatePlaybackLabel(playbackType: "once" | "loop"): string {
	return playbackType === "once" ? "单次播放" : "循环播放";
}

function createEditableProjection(
	slot: PetVisualSlot,
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): PetActionEditorActionGroupEditableProjection {
	const setting = actionGroupSettings[slot];

	return {
		durationMs: setting?.durationMs ?? DEFAULT_ACTION_DURATION_MS,
		selectedAppliedActionId: setting?.selectedAppliedActionId ?? null,
		isCustomized: typeof appearanceSources[slot] === "string",
	};
}

function createLegacySingleMaterialPoolProjection({
	actionGroupId,
	src,
	assetRef,
	label,
}: {
	actionGroupId: PetActionEditorActionGroupId;
	src: string | null;
	assetRef: PetActionEditorAssetRef | null;
	label?: string;
}): PetActionGroupMaterialPoolProjection {
	const normalizedSrc = typeof src === "string" && src.trim().length > 0
		? src.trim()
		: null;
	const material: PetActionGroupMaterialProjection = {
		id: `${actionGroupId}:legacy-single`,
		assetRef,
		src: normalizedSrc,
		enabled: normalizedSrc !== null || assetRef !== null,
		...(label ? { label } : {}),
		isLegacySingleMaterial: true,
	};

	return {
		actionGroupId,
		coverMaterial: material,
		enabledMaterials: material.enabled ? [material] : [],
		materials: [material],
		usesLegacySingleMaterial: true,
	};
}

function createMaterialPoolsByActionGroupId(
	pools: PetActionEditorResolvedActionGroupMaterialPool[] | undefined,
): ReadonlyMap<string, PetActionEditorResolvedActionGroupMaterialPool> {
	return new Map((pools ?? []).map((pool) => [pool.actionGroupId, pool]));
}

function createMaterialPoolProjection(
	actionGroupId: PetActionEditorActionGroupId,
	materialPoolsByActionGroupId: ReadonlyMap<string, PetActionEditorResolvedActionGroupMaterialPool>,
	legacyProjection: PetActionGroupMaterialPoolProjection,
): PetActionGroupMaterialPoolProjection {
	const pool = materialPoolsByActionGroupId.get(actionGroupId);
	if (!pool) {
		return legacyProjection;
	}

	const materials = pool.materialRefs.map((materialRef, index) => ({
		id: materialRef.materialId ?? `${actionGroupId}:material-${index + 1}`,
		...(materialRef.clipRef ? { clipRef: { ...materialRef.clipRef } } : {}),
		assetRef: { ...materialRef.assetRef },
		src: resolveMaterialProjectionSrc(pool, materialRef.assetRef),
		enabled: materialRef.enabled,
		...(materialRef.label ? { label: materialRef.label } : {}),
		isLegacySingleMaterial: false,
	}));
	const coverMaterial = pool.coverMaterialId
		? materials.find(material => material.id === pool.coverMaterialId)
		: materials.find(material =>
			material.assetRef.type === pool.coverAssetRef?.type &&
			material.assetRef.assetId === pool.coverAssetRef.assetId,
		);

	return {
		actionGroupId,
		coverMaterial: coverMaterial ?? materials[0] ?? null,
		enabledMaterials: materials.filter((material) => material.enabled),
		materials,
		usesLegacySingleMaterial: false,
	};
}

function resolveMaterialProjectionSrc(
	pool: PetActionEditorResolvedActionGroupMaterialPool,
	assetRef: PetActionEditorAssetRef,
): string | null {
	const resolvedSource = pool.resolvedMaterialSources?.[assetRef.assetId]?.trim();
	if (resolvedSource) {
		return resolvedSource;
	}

	const normalizedAssetRef = normalizeMaterialProjectionAssetRef(assetRef);
	const entry = resolveSuiteAssetRef(normalizedAssetRef);
	return entry?.src ?? null;
}

function normalizeMaterialProjectionAssetRef(
	assetRef: PetActionEditorAssetRef,
): PetActionEditorAssetRef {
	if (assetRef.type === "system" && assetRef.assetId.startsWith("system:")) {
		return {
			type: "system",
			assetId: assetRef.assetId.slice("system:".length),
		};
	}

	return assetRef;
}

function resolveActionTemplateCandidateScope(
	slot: PetVisualSlot,
	localCandidateIds: ReadonlySet<string>,
	action: PetAppliedPetAction,
): PetActionTemplateCandidateScope {
	if (action.definition.baseSlot === slot) {
		return "slot-local";
	}

	return localCandidateIds.has(action.reviewActionId)
		? "shared-representative"
		: "cross-slot";
}

function createActionGroupSummary(
	slot: PetVisualSlot,
	definition: PetActionEditorActionGroupDefinition,
	editable: PetActionEditorActionGroupEditableProjection,
	options: { useRuntimeActionTemplateCatalog?: boolean; templateDefinitions?: readonly PetActionTemplateDefinitionV1[] } = {},
): PetActionEditorActionGroupSummary {
	const appliedActions =
		options.useRuntimeActionTemplateCatalog || definition.behaviorState !== "idle"
		? getRuntimeActionTemplateCatalog(options.templateDefinitions)
				.map((action) =>
					adaptAppliedPetActionForMode(action.reviewActionId, slot, options.templateDefinitions),
				)
				.filter((action): action is PetAppliedPetAction => action !== null)
		: getAppliedPetActionsForMode(slot, options.templateDefinitions);
	const templateCatalogEntries =
		options.useRuntimeActionTemplateCatalog || definition.behaviorState !== "idle"
					? getRuntimeActionTemplateCatalogEntries(options.templateDefinitions).map((entry) => {
					const adaptation = adaptAppliedPetActionForModeResult(entry.id, slot, options.templateDefinitions);

					return {
						id: entry.id,
						label: resolveActionEditorAppliedActionLabel(slot, entry.label),
						baseSlot: entry.baseSlot as PetVisualSlot,
						playbackMode: entry.playbackMode,
						compatible: adaptation.ok,
						...(!adaptation.ok
							? {
									reasonCode: adaptation.reasonCode,
									message: adaptation.message,
								}
							: {}),
					};
				})
			: getAppliedPetActionsForMode(slot, options.templateDefinitions).map((action) => ({
					id: action.reviewActionId,
					label: resolveActionEditorAppliedActionLabel(slot, action.label),
					baseSlot: action.definition.baseSlot as PetVisualSlot,
					playbackMode: action.playbackMode,
					compatible: true,
				}));
	const availableAppliedActions = appliedActions.map((action) => ({
		id: action.reviewActionId,
		label: resolveActionEditorAppliedActionLabel(slot, action.label),
	}));
	const localCandidateIds = new Set(
		getSlotLocalAppliedPetActionsForMode(slot, options.templateDefinitions).map(
			(action) => action.reviewActionId,
		),
	);
	const templateCandidateGroups = (
		[
			"slot-local",
			"shared-representative",
			"cross-slot",
		] as const
	)
		.map((scope) => ({
			scope,
			label: ACTION_TEMPLATE_CANDIDATE_GROUP_LABELS[scope],
			options: appliedActions
				.filter(
					(action) =>
						resolveActionTemplateCandidateScope(
							slot,
							localCandidateIds,
							action,
						) === scope,
				)
				.map((action) => ({
					id: action.reviewActionId,
					label: resolveActionEditorAppliedActionLabel(slot, action.label),
					baseSlot: action.definition.baseSlot as PetVisualSlot,
				})),
		}))
		.filter((group) => group.options.length > 0);
	const defaultAppliedActionId = resolveDefaultAppliedActionIdForMode(slot);
	const defaultAppliedAction = defaultAppliedActionId
		? (appliedActions.find(
				(action) => action.reviewActionId === defaultAppliedActionId,
			) ??
			appliedActions[0] ??
			null)
		: (appliedActions[0] ?? null);
	const shouldKeepNullSelection = usesSystemDefaultSelection(
		definition,
		editable.selectedAppliedActionId,
	);
	const hasExplicitSelection =
		!shouldKeepNullSelection &&
		editable.selectedAppliedActionId !== null &&
		editable.selectedAppliedActionId !== undefined;
	const selectedTemplateAdaptation = hasExplicitSelection
		? adaptAppliedPetActionForModeResult(editable.selectedAppliedActionId!, slot, options.templateDefinitions)
		: null;
	const selectedAppliedAction = shouldKeepNullSelection
		? null
		: hasExplicitSelection
			? (appliedActions.find(
					(action) => action.reviewActionId === editable.selectedAppliedActionId,
				) ?? null)
			: defaultAppliedAction;
	const selectedTemplateFailureReason =
		selectedTemplateAdaptation && !selectedTemplateAdaptation.ok
			? selectedTemplateAdaptation.message
			: null;
	const selectedTemplateCompatibility = shouldKeepNullSelection
		? "system-default"
		: selectedTemplateFailureReason
			? "fallback"
			: "compatible";
	const previewAppliedAction = hasExplicitSelection
		? selectedAppliedAction
		: shouldKeepNullSelection
			? defaultAppliedAction
			: selectedAppliedAction ?? defaultAppliedAction;
	const requiredMotionDurationMs = previewAppliedAction
		? getRequiredMotionDurationMsForPresets(previewAppliedAction.effectPresets)
		: null;
	const runtimeActionLabels = availableAppliedActions.map(
		(action) => action.label,
	);
	const selectedAppliedActionLabel = selectedAppliedAction
		? resolveActionEditorAppliedActionLabel(slot, selectedAppliedAction.label)
		: null;
	const selectedTemplatePlaybackType =
		selectedAppliedAction?.playbackMode ?? null;
	const previewTemplatePlaybackType =
		previewAppliedAction?.playbackMode ?? null;
	const previewRuntimePlaybackType =
		resolveAppliedActionLivePlaybackMode(previewAppliedAction);
	const runtimeSelectedAppliedActionId = shouldKeepNullSelection
		? null
		: (selectedAppliedAction?.reviewActionId ?? null);
	const selectedAppliedActionId = hasExplicitSelection
		? editable.selectedAppliedActionId
		: selectedAppliedAction?.reviewActionId ?? null;

	return {
		templateCatalogEntries,
		availableAppliedActions,
		templateCandidateGroups,
		defaultAppliedActionId: defaultAppliedAction?.reviewActionId ?? null,
		selectedAppliedActionId,
		runtimeSelectedAppliedActionId,
		previewAppliedActionId: previewAppliedAction?.reviewActionId ?? null,
		systemRole: definition.systemRole,
		usesSystemDefault: shouldKeepNullSelection,
		selectedAppliedActionLabel,
		runtimeActionLabels,
		runtimeActionSummary: createRuntimeActionSummary(
			runtimeActionLabels,
			selectedAppliedActionLabel,
		),
		canSwitchAction: availableAppliedActions.length > 1,
		selectedTemplatePlaybackType,
		selectedTemplatePlaybackLabel:
			selectedTemplatePlaybackType === null
				? null
				: getTemplatePlaybackLabel(selectedTemplatePlaybackType),
		selectedTemplateCompatibility,
		selectedTemplateFailureReason,
		selectedAppliedActionEffectPresets:
			selectedAppliedAction?.effectPresets.join(" ") ?? "",
		previewTemplatePlaybackType,
		previewRuntimePlaybackType,
		previewAppliedActionEffectPresets:
			previewAppliedAction?.effectPresets.join(" ") ?? "",
		previewAppliedActionMotionCycleMs: previewAppliedAction?.motionCycleMs ?? null,
		previewAppliedActionMotionDurationMs: previewAppliedAction
			? resolveAppliedActionMotionDurationMs(previewAppliedAction)
			: null,
		requiredMotionDurationMs,
		hasRuntimeAction: runtimeActionLabels.length > 0,
		stateGroupId: definition.behaviorState,
		stateGroupName: definition.stateGroupName,
		stateGroupTag: definition.stateGroupTag,
		stateGroupRuleSummary: definition.stateGroupRuleSummary,
	};
}

function createActionGroupAuthoringPolicy(
	definition: PetActionEditorActionGroupDefinition,
	options: {
		source?: "user";
		useRuntimeActionTemplateCatalog?: boolean;
	} = {},
): PetActionGroupAuthoringPolicy {
	if (definition.behaviorState === "idle" || definition.isFallbackAnchor) {
		return {
			canEditAsset: true,
			canEditDuration: true,
			canEditTemplate: false,
			canDelete: false,
			canBindToTriggers: false,
			templateCatalogScope: "fallback-only",
			protectedReason: "idle-fallback",
		};
	}

	return {
		canEditAsset: true,
		canEditDuration: true,
		canEditTemplate: true,
		canDelete:
			options.source === "user" ||
			isRemovableBuiltInActionEditorActionGroupId(definition.id),
		canBindToTriggers: true,
		templateCatalogScope: "all-runtime-templates",
	};
}

function insertCreatedActionGroupsByStateGroup<T>(
	builtInActionGroups: readonly T[],
	createdActionGroups: readonly T[],
	idleGroupCount: number,
	resolveStateGroupId: (actionGroup: T) => PetActionEditorStateGroupId,
): T[] {
	let nextActionGroups = [...builtInActionGroups];

	for (const stateGroupId of CREATED_ACTION_GROUP_STATE_GROUP_INSERTION_ORDER) {
		const createdForStateGroup = createdActionGroups.filter(
			(actionGroup) => resolveStateGroupId(actionGroup) === stateGroupId,
		);

		if (createdForStateGroup.length === 0) {
			continue;
		}

		let lastBuiltInIndex = -1;
		for (let index = nextActionGroups.length - 1; index >= 0; index -= 1) {
			if (resolveStateGroupId(nextActionGroups[index]) === stateGroupId) {
				lastBuiltInIndex = index;
				break;
			}
		}
		const insertionIndex =
			lastBuiltInIndex === -1 ? idleGroupCount : lastBuiltInIndex + 1;
		nextActionGroups = [
			...nextActionGroups.slice(0, insertionIndex),
			...createdForStateGroup,
			...nextActionGroups.slice(insertionIndex),
		];
	}

	return nextActionGroups;
}

function createActionEditorActionGroup(
	definition: PetActionEditorActionGroupDefinition,
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
	materialPoolsByActionGroupId: ReadonlyMap<string, PetActionEditorResolvedActionGroupMaterialPool>,
	templateDefinitions?: readonly PetActionTemplateDefinitionV1[],
): PetActionEditorActionGroup {
	const slot = resolvePetActionEditorActionGroupSlot(definition.id);
	const editableProjection = createEditableProjection(
		slot,
		appearanceSources,
		actionGroupSettings,
	);
	const summary = createActionGroupSummary(
		slot,
		definition,
		editableProjection,
		{ templateDefinitions },
	);
	const editable = {
		...editableProjection,
		selectedAppliedActionId: summary.usesSystemDefault
			? null
			: summary.selectedAppliedActionId,
	};
	const materialPool = createLegacySingleMaterialPoolProjection({
		actionGroupId: definition.id,
		src: appearanceSources[slot] ?? null,
		assetRef: null,
		label: definition.name,
	});
	const resolvedMaterialPool = createMaterialPoolProjection(
		definition.id,
		materialPoolsByActionGroupId,
		materialPool,
	);

	return {
		id: definition.id,
		slot,
		definition,
		editable,
		materialPool: resolvedMaterialPool,
		summary,
		authoringPolicy: createActionGroupAuthoringPolicy(definition),
	};
}

export function createDesktopPetActionEditorModel({
	appearanceSources,
	actionGroupSettings,
	actionGroups,
	actionTemplates,
	createdActionGroups = [],
	actionGroupMaterialPools = [],
	removedActionEditorActionGroupIds = [],
}: PetActionEditorModelInput): PetActionEditorModel {
	const materialPoolsByActionGroupId = createMaterialPoolsByActionGroupId(
		actionGroupMaterialPools,
	);

	if (actionGroups) {
		const suiteActionGroups = actionGroups.some((actionGroup) => actionGroup.id === "idle")
			? actionGroups
			: [
					...createDefaultPetActionEditorSuiteActionGroups({
						actionGroupSettings: {},
					}).filter((actionGroup) => actionGroup.id === "idle"),
					...actionGroups,
				];
		const freeActivityFallbackNames = createFreeActivityFallbackNames(suiteActionGroups);

		return {
			actionGroups: suiteActionGroups.flatMap((suiteActionGroup) => {
				const actionGroup = createSuiteActionEditorActionGroup(
					suiteActionGroup,
					appearanceSources,
					materialPoolsByActionGroupId,
					freeActivityFallbackNames.get(suiteActionGroup.id),
					actionTemplates,
				);
				return actionGroup ? [actionGroup] : [];
			}),
			actionTemplates: actionTemplates ?? [],
		};
	}

	const removedActionGroupIds = new Set(
		removedActionEditorActionGroupIds.filter((id) =>
			isRemovableBuiltInActionEditorActionGroupId(id),
		),
	);
	const visibleActionGroupDefinitions = ACTION_EDITOR_ACTION_GROUP_DEFINITIONS.filter(
		(definition) => !removedActionGroupIds.has(definition.id),
	);
	let freeActivityIndex = 0;
	const visibleDefinitionsWithFallbackNames = visibleActionGroupDefinitions.map((definition) => {
		if (definition.behaviorState !== "free-activity") return definition;
		freeActivityIndex += 1;
		return { ...definition, name: `随机动作组 ${freeActivityIndex}` };
	});
	const builtInActionGroups = visibleDefinitionsWithFallbackNames.map(
		(definition) =>
			createActionEditorActionGroup(
				definition,
				appearanceSources,
				actionGroupSettings,
				materialPoolsByActionGroupId,
				actionTemplates,
			),
	);
	const idleGroupCount = visibleActionGroupDefinitions.filter(
		(definition) => definition.behaviorState === "idle",
	).length;
	let nextFreeActivityIndex = freeActivityIndex;
	const approvedCreatedActionGroups = createdActionGroups
		.filter(isApprovedCreatedActionGroup)
		.map((createdActionGroup) => {
			const fallbackName = createdActionGroup.stateGroupId === "free-activity"
				? `随机动作组 ${++nextFreeActivityIndex}`
				: undefined;
			return createCreatedActionEditorActionGroup(
				createdActionGroup,
				appearanceSources,
				materialPoolsByActionGroupId,
				fallbackName,
				actionTemplates,
			);
		});

	if (approvedCreatedActionGroups.length === 0) {
		return {
			actionGroups: builtInActionGroups,
			actionTemplates: actionTemplates ?? [],
		};
	}

	return {
		actionGroups: insertCreatedActionGroupsByStateGroup(
			builtInActionGroups,
			approvedCreatedActionGroups,
			idleGroupCount,
			(actionGroup) => actionGroup.definition.behaviorState,
		),
		actionTemplates: actionTemplates ?? [],
	};
}
