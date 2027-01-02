import { isPetHeadPatClipSlot, isPetMaterialClipRef, type PetMaterialClipRef } from "./pet-material-clip";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import {
	createDefaultPetActionEditorSuiteActionGroups,
	getPetActionEditorActionGroupDefinition,
	isBuiltInActionEditorActionGroupId,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorStateGroupId,
	type PetActionEditorSuiteActionGroupInput,
	type PetActionGroupSetting,
} from "./pet-action-editor-model";
import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	PET_TRIGGER_TOKENS,
	SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
	type PetTriggerBindings,
	type PetTriggerToken,
} from "./pet-trigger-bindings";
import type {
	PetActionGroupMaterialPool,
	PetSuiteProvenance,
	SuiteAppearanceRefs,
	SuiteAssetRef,
} from "./pet-suite-model";
import { SUPPORTED_PET_VISUAL_SLOTS } from "./pet-suite-model";
import {
	clonePetActionDescriptions,
	clonePetActionLines,
	findPetActionTextReferenceIssue,
	sanitizePetActionDescriptions,
	sanitizePetActionLines,
	type PetActionDescription,
	type PetActionLine,
} from "./pet-action-lines";
import { sanitizePetSuiteClip } from "./pet-suite-clips";

export interface PetSuiteActionGroupsV2 {
	version: 2;
	groups: PetSuiteActionGroupV2[];
}

export interface PetSuiteActionGroupV2 {
	id: string;
	source: "system" | "user" | "imported";
	lifecycle: PetActionGroupLifecycleV2;
	display: PetActionGroupDisplayV2;
	lines?: PetActionLine[];
	descriptions?: PetActionDescription[];
	behavior: PetActionGroupBehaviorV2;
	visual: PetActionGroupVisualV2;
}

export interface PetActionGroupLifecycleV2 {
	state: "active" | "removed";
}

export interface PetActionGroupDisplayV2 {
	name?: string;
	description?: string;
}

export interface PetActionGroupBehaviorV2 {
	stateGroupId: PetActionEditorStateGroupId;
	trigger: PetActionGroupTriggerV2;
	motion: PetActionGroupMotionV2;
	duration: PetActionGroupDurationV2;
	returnTarget: PetActionGroupReturnTargetV2;
}

export interface PetActionGroupTriggerV2 {
	triggerRef: PetTriggerToken | null;
	eligibilityRef?: string;
}

export interface PetActionGroupMotionV2 {
	selectedAppliedActionId: string | null;
}

export type PetActionGroupDurationV2 = {
	type: "fixed";
	durationMs: number;
};

export type PetActionGroupReturnTargetV2 =
	| { type: "idle" }
	| { type: "previous" };

export interface PetActionGroupVisualV2 {
	slotRef: PetVisualSlot;
	materialPool: PetActionGroupMaterialPoolV2;
}

export interface PetActionGroupMaterialPoolV2 {
	coverMaterialId?: string;
	materials: PetActionGroupMaterialV2[];
}

export interface PetActionGroupMaterialV2 {
	id: string;
	clipRef?: PetMaterialClipRef;
	assetRef: SuiteAssetRef;
	enabled: boolean;
	label?: string;
	weight?: number;
	tags?: string[];
}

export interface ProjectPetSuiteActionGroupsV2Input {
	provenance?: PetSuiteProvenance;
	appearanceRefs: SuiteAppearanceRefs;
	actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
	actionGroupMaterialPools?: PetActionGroupMaterialPool[];
	removedActionEditorActionGroupIds?: string[];
	triggerBindings?: PetTriggerBindings;
}

export interface MergePetSuiteActionGroupsV2FromLegacyInput extends ProjectPetSuiteActionGroupsV2Input {
	existingActionGroupsV2?: PetSuiteActionGroupsV2;
	materializeLegacyMaterialIds?: boolean;
	preserveExistingTriggers?: boolean;
}

const DEFAULT_ACTION_GROUP_DURATION_MS = 5_000;
const ACTION_GROUP_V2_STATE_GROUP_IDS = [
	"idle",
	"free-activity",
	"user-feedback",
	"expression",
	"working",
] as const satisfies readonly PetActionEditorStateGroupId[];

function isActionEditorStateGroupId(value: unknown): value is PetActionEditorStateGroupId {
	return typeof value === "string" && ACTION_GROUP_V2_STATE_GROUP_IDS.includes(value as PetActionEditorStateGroupId);
}

function isPetTriggerToken(value: unknown): value is PetTriggerToken {
	return typeof value === "string" && PET_TRIGGER_TOKENS.includes(value as PetTriggerToken);
}

function isPetVisualSlot(value: unknown): value is PetVisualSlot {
	return typeof value === "string" && SUPPORTED_PET_VISUAL_SLOTS.includes(value as PetVisualSlot);
}

export function clonePetSuiteActionGroupsV2(
	actionGroupsV2: PetSuiteActionGroupsV2 | undefined,
): PetSuiteActionGroupsV2 | undefined {
	if (!actionGroupsV2) {
		return undefined;
	}

	return {
		version: 2,
		groups: actionGroupsV2.groups.map((group) => ({
			id: group.id,
			source: group.source,
			lifecycle: { ...group.lifecycle },
			display: { ...group.display },
			...(group.lines ? { lines: clonePetActionLines(group.lines) } : {}),
			...(group.descriptions ? { descriptions: clonePetActionDescriptions(group.descriptions) } : {}),
			behavior: {
				stateGroupId: group.behavior.stateGroupId,
				trigger: { ...group.behavior.trigger },
				motion: { ...group.behavior.motion },
				duration: { ...group.behavior.duration },
				returnTarget: { ...group.behavior.returnTarget },
			},
			visual: {
				slotRef: group.visual.slotRef,
				materialPool: {
					...(group.visual.materialPool.coverMaterialId
						? { coverMaterialId: group.visual.materialPool.coverMaterialId }
						: {}),
					materials: group.visual.materialPool.materials.map((material) => ({
						id: material.id,
						assetRef: { ...material.assetRef },
						enabled: material.enabled,
						...(material.clipRef ? { clipRef: { ...material.clipRef } } : {}),
						...(material.label ? { label: material.label } : {}),
						...(typeof material.weight === "number" ? { weight: material.weight } : {}),
						...(material.tags ? { tags: [...material.tags] } : {}),
					})),
				},
			},
		})),
	};
}

export function sanitizePetSuiteActionGroupsV2(
	value: unknown,
	options?: { clips: unknown },
): PetSuiteActionGroupsV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetSuiteActionGroupsV2>;
	if (candidate.version !== 2 || !Array.isArray(candidate.groups)) {
		return undefined;
	}

	const seenIds = new Set<string>();
	const groups = candidate.groups.reduce<PetSuiteActionGroupV2[]>((nextGroups, groupCandidate) => {
		const group = sanitizePetSuiteActionGroupV2(groupCandidate, options);
		if (!group || seenIds.has(group.id)) {
			return nextGroups;
		}

		seenIds.add(group.id);
		nextGroups.push(group);
		return nextGroups;
	}, []);

	return {
		version: 2,
		groups,
	};
}

function sanitizePetSuiteActionGroupV2(value: unknown, options?: { clips: unknown }): PetSuiteActionGroupV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetSuiteActionGroupV2>;
	const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
	const source = candidate.source;
	const lifecycle = sanitizeActionGroupLifecycleV2(candidate.lifecycle);
	const behavior = sanitizeActionGroupBehaviorV2(candidate.behavior);
	const visual = sanitizeActionGroupVisualV2(candidate.visual);

	if (
		id.length === 0 ||
		(source !== "system" && source !== "user" && source !== "imported") ||
		!lifecycle ||
		!behavior ||
		!visual
	) {
		return undefined;
	}

	const display = typeof candidate.display === "object" && candidate.display !== null
		? candidate.display
		: {};
	const name = typeof display.name === "string" ? display.name.trim() : "";
	const description = typeof display.description === "string"
		? display.description.trim()
		: "";
	const materials = visual.materialPool.materials;
	const headPat = isPetHeadPatClipSlot(behavior.stateGroupId, visual.slotRef);
	const validTextReference = (entry: PetActionLine | PetActionDescription): boolean => {
		if (entry.materialId === undefined) return true;
		const material = materials.find((candidate) => candidate.id === entry.materialId);
		if (!material) return false;
		if (!("cues" in entry)) return true;
		if (headPat) return false;
		if (material.clipRef?.id !== entry.clipId) return false;
		if (!options) return true;
		const input = options.clips;
		if (!input || typeof input !== "object" || !Object.prototype.hasOwnProperty.call(input, entry.clipId)) return false;
		const clip = sanitizePetSuiteClip((input as Record<string, unknown>)[entry.clipId]);
		return Boolean(clip && !findPetActionTextReferenceIssue(entry, materials, { [entry.clipId]: clip }));
	};
	const validLines = sanitizePetActionLines(candidate.lines, { accepts: validTextReference });
	const validDescriptions = sanitizePetActionDescriptions(candidate.descriptions, { accepts: validTextReference });

	return {
		id,
		source,
		lifecycle,
		display: {
			...(name.length > 0 ? { name } : {}),
			...(description.length > 0 ? { description } : {}),
		},
		...(validLines && validLines.length > 0 ? { lines: validLines } : {}),
		...(validDescriptions && validDescriptions.length > 0 ? { descriptions: validDescriptions } : {}),
		behavior,
		visual,
	};
}

function sanitizeActionGroupLifecycleV2(value: unknown): PetActionGroupLifecycleV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const state = (value as Partial<PetActionGroupLifecycleV2>).state;
	return state === "active" || state === "removed" ? { state } : undefined;
}

function sanitizeActionGroupBehaviorV2(value: unknown): PetActionGroupBehaviorV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionGroupBehaviorV2>;
	const stateGroupId = candidate.stateGroupId;
	const trigger = sanitizeActionGroupTriggerV2(candidate.trigger);
	const motion = sanitizeActionGroupMotionV2(candidate.motion);
	const duration = sanitizeActionGroupDurationV2(candidate.duration);
	const returnTarget = sanitizeActionGroupReturnTargetV2(candidate.returnTarget);

	if (
		!isActionEditorStateGroupId(stateGroupId) ||
		!trigger ||
		!motion ||
		!duration ||
		!returnTarget
	) {
		return undefined;
	}

	return {
		stateGroupId,
		trigger,
		motion,
		duration,
		returnTarget,
	};
}

function sanitizeActionGroupTriggerV2(value: unknown): PetActionGroupTriggerV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionGroupTriggerV2>;
	if (candidate.triggerRef !== null && !isPetTriggerToken(candidate.triggerRef)) {
		return undefined;
	}

	const eligibilityRef = typeof candidate.eligibilityRef === "string"
		? candidate.eligibilityRef.trim()
		: "";

	return {
		triggerRef: candidate.triggerRef,
		...(eligibilityRef.length > 0 ? { eligibilityRef } : {}),
	};
}

function sanitizeActionGroupMotionV2(value: unknown): PetActionGroupMotionV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const selectedAppliedActionId = (value as Partial<PetActionGroupMotionV2>).selectedAppliedActionId;
	return selectedAppliedActionId === null || typeof selectedAppliedActionId === "string"
		? { selectedAppliedActionId }
		: undefined;
}

function sanitizeActionGroupDurationV2(value: unknown): PetActionGroupDurationV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionGroupDurationV2>;
	if (
		candidate.type !== "fixed" ||
		typeof candidate.durationMs !== "number" ||
		!Number.isFinite(candidate.durationMs)
	) {
		return undefined;
	}

	return {
		type: "fixed",
		durationMs: Math.max(0, Math.round(candidate.durationMs)),
	};
}

function sanitizeActionGroupReturnTargetV2(value: unknown): PetActionGroupReturnTargetV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const type = (value as Partial<PetActionGroupReturnTargetV2>).type;
	return type === "idle" || type === "previous" ? { type } : undefined;
}

function sanitizeActionGroupVisualV2(value: unknown): PetActionGroupVisualV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionGroupVisualV2>;
	if (!isPetVisualSlot(candidate.slotRef)) {
		return undefined;
	}

	const materialPool = sanitizeActionGroupMaterialPoolV2(candidate.materialPool);
	if (!materialPool) {
		return undefined;
	}

	return {
		slotRef: candidate.slotRef,
		materialPool,
	};
}

function sanitizeActionGroupMaterialPoolV2(value: unknown): PetActionGroupMaterialPoolV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionGroupMaterialPoolV2>;
	if (!Array.isArray(candidate.materials)) {
		return undefined;
	}

	const seenMaterialIds = new Set<string>();
	const materials = candidate.materials.reduce<PetActionGroupMaterialV2[]>((nextMaterials, materialCandidate) => {
		const material = sanitizeActionGroupMaterialV2(materialCandidate);
		if (!material || seenMaterialIds.has(material.id)) {
			return nextMaterials;
		}

		seenMaterialIds.add(material.id);
		nextMaterials.push(material);
		return nextMaterials;
	}, []);
	const coverMaterialId = typeof candidate.coverMaterialId === "string"
		? candidate.coverMaterialId.trim()
		: "";

	return {
		...(coverMaterialId.length > 0 && seenMaterialIds.has(coverMaterialId)
			? { coverMaterialId }
			: {}),
		materials,
	};
}

function sanitizeActionGroupMaterialV2(value: unknown): PetActionGroupMaterialV2 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionGroupMaterialV2>;
	const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
	const assetRef = sanitizeActionGroupSuiteAssetRef(candidate.assetRef);
	if (id.length === 0 || !assetRef || typeof candidate.enabled !== "boolean") {
		return undefined;
	}

	const label = typeof candidate.label === "string" ? candidate.label.trim() : "";
	const weight = typeof candidate.weight === "number" && Number.isFinite(candidate.weight)
		? Math.max(0, candidate.weight)
		: undefined;
	const tags = Array.isArray(candidate.tags)
		? candidate.tags
				.filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0)
				.map((tag) => tag.trim())
		: undefined;

	return {
		id,
		assetRef,
		enabled: candidate.enabled,
		...(isPetMaterialClipRef(candidate.clipRef) ? { clipRef: { ...candidate.clipRef } } : {}),
		...(label.length > 0 ? { label } : {}),
		...(weight !== undefined ? { weight } : {}),
		...(tags && tags.length > 0 ? { tags } : {}),
	};
}

function sanitizeActionGroupSuiteAssetRef(value: unknown): SuiteAssetRef | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<SuiteAssetRef>;
	if (
		(candidate.type !== "system" && candidate.type !== "user") ||
		typeof candidate.assetId !== "string" ||
		candidate.assetId.trim().length === 0
	) {
		return undefined;
	}

	return {
		type: candidate.type,
		assetId: candidate.assetId.trim(),
	};
}

export function projectPetSuiteActionGroupsV2({
	provenance,
	appearanceRefs,
	actionEditorActionGroupSettings,
	actionGroups,
	createdActionGroups = [],
	actionGroupMaterialPools = [],
	removedActionEditorActionGroupIds = [],
	triggerBindings = DEFAULT_PET_TRIGGER_BINDINGS,
}: ProjectPetSuiteActionGroupsV2Input): PetSuiteActionGroupsV2 {
	const activeGroups = actionGroups ?? createDefaultPetActionEditorSuiteActionGroups({
		actionGroupSettings: actionEditorActionGroupSettings,
		createdActionGroups,
		removedActionEditorActionGroupIds,
	});
	const activeGroupIds = new Set(activeGroups.map((group) => group.id));
	const removedGroups = removedActionEditorActionGroupIds
		.filter((actionGroupId) => !activeGroupIds.has(actionGroupId))
		.flatMap((actionGroupId) => createRemovedBuiltInActionGroup(actionGroupId, actionEditorActionGroupSettings));
	const materialPoolsByActionGroupId = new Map(
		actionGroupMaterialPools.map((pool) => [pool.actionGroupId, pool]),
	);
	const createdGroupsById = new Map(
		createdActionGroups.map((group) => [group.id, group]),
	);

	return {
		version: 2,
		groups: [...activeGroups, ...removedGroups].map((group) =>
			projectActionGroupV2({
				group,
				provenance,
				appearanceRefs: !isBuiltInActionEditorActionGroupId(group.id) && group.imageSrc && !group.assetRef
					? {}
					: appearanceRefs,
				triggerBindings,
				materialPool: materialPoolsByActionGroupId.get(group.id),
				createdGroup: createdGroupsById.get(group.id),
				lifecycleState: activeGroupIds.has(group.id) ? "active" : "removed",
			}),
		),
	};
}

export function projectPetActionEditorInputsFromActionGroupsV2(
	actionGroupsV2: PetSuiteActionGroupsV2 | undefined,
): {
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups: PetActionEditorCreatedActionGroupInput[];
	actionGroupMaterialPools: PetActionGroupMaterialPool[];
	removedActionEditorActionGroupIds: string[];
} | undefined {
	if (!actionGroupsV2) {
		return undefined;
	}

	const actionGroups = actionGroupsV2.groups
		.filter((group) => group.lifecycle.state === "active")
		.map((group) => ({
			id: group.id,
			...(group.display.name ? { name: group.display.name } : {}),
			...(group.display.description ? { description: group.display.description } : {}),
			stateGroupId: group.behavior.stateGroupId,
			visualSlot: group.visual.slotRef,
			durationMs: group.behavior.duration.durationMs,
			selectedAppliedActionId: group.behavior.motion.selectedAppliedActionId,
			...(!isBuiltInActionEditorActionGroupId(group.id)
				? {
						source: "user" as const,
						...(group.visual.materialPool.materials[0]
							? { assetRef: group.visual.materialPool.materials[0].assetRef }
							: {}),
					}
				: {}),
		}));
	const createdActionGroups = actionGroupsV2.groups
		.filter((group) => group.lifecycle.state === "active" && !isBuiltInActionEditorActionGroupId(group.id))
		.map((group) => ({
			id: group.id,
			...(group.display.name ? { name: group.display.name } : {}),
			...(group.display.description ? { description: group.display.description } : {}),
			stateGroupId: group.behavior.stateGroupId,
			visualSlot: group.visual.slotRef,
			...(group.visual.materialPool.materials[0]
				? { assetRef: group.visual.materialPool.materials[0].assetRef }
				: {}),
			durationMs: group.behavior.duration.durationMs,
			selectedAppliedActionId: group.behavior.motion.selectedAppliedActionId,
		}));

	return {
		actionGroups,
		createdActionGroups,
		actionGroupMaterialPools: actionGroupsV2.groups.map((group) => ({
			actionGroupId: group.id,
			...(group.visual.materialPool.coverMaterialId
				? { coverMaterialId: group.visual.materialPool.coverMaterialId } : {}),
			coverAssetRef: group.visual.materialPool.materials.find(
				(material) => material.id === group.visual.materialPool.coverMaterialId,
			)?.assetRef ?? null,
			materialRefs: group.visual.materialPool.materials.map((material) => ({
				materialId: material.id,
				assetRef: { ...material.assetRef },
				enabled: material.enabled,
				...(material.clipRef ? { clipRef: { ...material.clipRef } } : {}),
				...(material.label ? { label: material.label } : {}),
				...(typeof material.weight === "number" ? { weight: material.weight } : {}),
				...(material.tags ? { tags: [...material.tags] } : {}),
			})),
		})),
		removedActionEditorActionGroupIds: actionGroupsV2.groups
			.filter((group) => group.lifecycle.state === "removed" && isBuiltInActionEditorActionGroupId(group.id))
			.map((group) => group.id),
	};
}

export function projectPetTriggerBindingsFromActionGroupsV2(
	actionGroupsV2: PetSuiteActionGroupsV2 | undefined,
	fallbackBindings: PetTriggerBindings = DEFAULT_PET_TRIGGER_BINDINGS,
): PetTriggerBindings | undefined {
	if (!actionGroupsV2) {
		return undefined;
	}

	const nextBindings: PetTriggerBindings = { ...fallbackBindings };
	for (const token of PET_TRIGGER_TOKENS) {
		const activeGroups = actionGroupsV2.groups.filter(
			(group) =>
				group.lifecycle.state === "active" &&
				group.behavior.trigger.triggerRef === token,
		);

		if (activeGroups.length === 0) {
			const fallbackActionGroupId = fallbackBindings[token];
			if (
				token === "ai.presence.working" &&
				fallbackActionGroupId &&
				actionGroupsV2.groups.some((group) =>
					group.lifecycle.state === "active" && group.id === fallbackActionGroupId,
				)
			) {
				nextBindings[token] = fallbackActionGroupId;
				continue;
			}
			nextBindings[token] = null;
			continue;
		}

		nextBindings[token] =
			token === "scheduler.free-activity"
				? SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
				: activeGroups[0].id;
	}

	return nextBindings;
}

export function materializePetSuiteActionGroupsV2(
	actionGroupsV2: PetSuiteActionGroupsV2,
): PetSuiteActionGroupsV2 {
	return {
		version: 2,
		groups: actionGroupsV2.groups.map((group) => {
			const materialIdMap = new Map<string, string>();
			const materials = group.visual.materialPool.materials.map((material, index) => {
				const id = material.id === createLegacyMaterialId(group.id, material.assetRef)
					? createPersistedMaterialId(group.id, material.assetRef, index)
					: material.id;
				materialIdMap.set(material.id, id);
				return {
					...material,
					id,
					assetRef: { ...material.assetRef },
					...(material.clipRef ? { clipRef: { ...material.clipRef } } : {}),
					...(material.tags ? { tags: [...material.tags] } : {}),
				};
			});
			const coverMaterialId = group.visual.materialPool.coverMaterialId
				? materialIdMap.get(group.visual.materialPool.coverMaterialId) ??
					group.visual.materialPool.coverMaterialId
				: undefined;

			return {
				...group,
				lifecycle: { ...group.lifecycle },
				display: { ...group.display },
				behavior: {
					stateGroupId: group.behavior.stateGroupId,
					trigger: { ...group.behavior.trigger },
					motion: { ...group.behavior.motion },
					duration: { ...group.behavior.duration },
					returnTarget: { ...group.behavior.returnTarget },
				},
				visual: {
					slotRef: group.visual.slotRef,
					materialPool: {
						...(coverMaterialId ? { coverMaterialId } : {}),
						materials,
					},
				},
			};
		}),
	};
}

export function mergePetSuiteActionGroupsV2FromLegacy({
	existingActionGroupsV2,
	materializeLegacyMaterialIds = false,
	preserveExistingTriggers = false,
	...legacyInput
}: MergePetSuiteActionGroupsV2FromLegacyInput): PetSuiteActionGroupsV2 {
	const projectedActionGroupsV2 = projectPetSuiteActionGroupsV2(legacyInput);
	const existingGroupsById = new Map(
		(existingActionGroupsV2?.groups ?? []).map((group) => [group.id, group]),
	);
	const projectedPools = new Map(legacyInput.actionGroupMaterialPools?.map(pool => [pool.actionGroupId, pool]));
	return {
		version: 2,
		groups: projectedActionGroupsV2.groups.map((projectedGroup) => {
			const existingGroup = existingGroupsById.get(projectedGroup.id);
			if (!existingGroup) {
				return materializeLegacyMaterialIds
					? materializePetSuiteActionGroupsV2({ version: 2, groups: [projectedGroup] }).groups[0]
					: projectedGroup;
			}
			return mergePetSuiteActionGroupV2(existingGroup, projectedGroup, {
				preserveExistingTriggers,
				inputPool: projectedPools.get(projectedGroup.id),
			});
		}),
	};
}

function createRemovedBuiltInActionGroup(
	actionGroupId: string,
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): PetActionEditorSuiteActionGroupInput[] {
	if (!isBuiltInActionEditorActionGroupId(actionGroupId)) {
		return [];
	}

	const definition = getPetActionEditorActionGroupDefinition(actionGroupId);
	const setting = actionGroupSettings[definition.visualSlot];

	return [{
		id: definition.id,
		stateGroupId: definition.behaviorState,
		visualSlot: definition.visualSlot,
		durationMs: setting?.durationMs ?? DEFAULT_ACTION_GROUP_DURATION_MS,
		selectedAppliedActionId: setting?.selectedAppliedActionId ?? null,
	}];
}

function projectActionGroupV2({
	group,
	provenance,
	appearanceRefs,
	triggerBindings,
	materialPool,
	createdGroup,
	lifecycleState,
}: {
	group: PetActionEditorSuiteActionGroupInput;
	provenance?: PetSuiteProvenance;
	appearanceRefs: SuiteAppearanceRefs;
	triggerBindings: PetTriggerBindings;
	materialPool?: PetActionGroupMaterialPool;
	createdGroup?: PetActionEditorCreatedActionGroupInput;
	lifecycleState: PetActionGroupLifecycleV2["state"];
}): PetSuiteActionGroupV2 {
	const definition = isBuiltInActionEditorActionGroupId(group.id)
		? getPetActionEditorActionGroupDefinition(group.id)
		: null;

	return {
		id: group.id,
		source: resolveActionGroupSource(group, provenance),
		lifecycle: { state: lifecycleState },
		display: {
			...(group.name ? { name: group.name } : definition ? { name: definition.name } : {}),
			...(group.description
				? { description: group.description }
				: definition?.description
					? { description: definition.description }
					: {}),
		},
		behavior: {
			stateGroupId: group.stateGroupId,
			trigger: {
				triggerRef: resolveActionGroupTriggerRef(group, triggerBindings),
			},
			motion: {
				selectedAppliedActionId: group.selectedAppliedActionId,
			},
			duration: {
				type: "fixed",
				durationMs: group.durationMs,
			},
			returnTarget: resolveActionGroupReturnTarget(group.stateGroupId),
		},
		visual: {
			slotRef: group.visualSlot,
			materialPool: projectActionGroupMaterialPoolV2({
				actionGroupId: group.id,
				visualSlot: group.visualSlot,
				actionGroupAssetRef: group.assetRef ?? createdGroup?.assetRef,
				appearanceRefs,
				materialPool,
				fallbackLabel: group.name ?? definition?.name,
			}),
		},
	};
}

function resolveActionGroupSource(
	group: PetActionEditorSuiteActionGroupInput,
	provenance?: PetSuiteProvenance,
): PetSuiteActionGroupV2["source"] {
	if (isBuiltInActionEditorActionGroupId(group.id)) {
		return "system";
	}

	return provenance?.type === "imported" ? "imported" : "user";
}

function resolveActionGroupTriggerRef(
	group: PetActionEditorSuiteActionGroupInput,
	triggerBindings: PetTriggerBindings,
): PetTriggerToken | null {
	const explicitTriggerRef = PET_TRIGGER_TOKENS.find(
		(token) => triggerBindings[token] === group.id,
	);
	if (explicitTriggerRef) {
		return explicitTriggerRef;
	}

	if (
		group.stateGroupId === "free-activity" &&
		triggerBindings["scheduler.free-activity"] === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
	) {
		return "scheduler.free-activity";
	}

	return null;
}

function resolveActionGroupReturnTarget(
	stateGroupId: PetActionEditorStateGroupId,
): PetActionGroupReturnTargetV2 {
	return stateGroupId === "user-feedback"
		? { type: "previous" }
		: { type: "idle" };
}

function projectActionGroupMaterialPoolV2({
	actionGroupId,
	visualSlot,
	actionGroupAssetRef,
	appearanceRefs,
	materialPool,
	fallbackLabel,
}: {
	actionGroupId: string;
	visualSlot: PetVisualSlot;
	actionGroupAssetRef?: SuiteAssetRef;
	appearanceRefs: SuiteAppearanceRefs;
	materialPool?: PetActionGroupMaterialPool;
	fallbackLabel?: string;
}): PetActionGroupMaterialPoolV2 {
	if (materialPool) {
		const materials = materialPool.materialRefs.map((materialRef) => ({
			id: materialRef.materialId ?? createLegacyMaterialId(actionGroupId, materialRef.assetRef),
			...(materialRef.clipRef ? { clipRef: { ...materialRef.clipRef } } : {}),
			assetRef: { ...materialRef.assetRef },
			enabled: materialRef.enabled,
			...(materialRef.label ? { label: materialRef.label } : {}),
			...(typeof materialRef.weight === "number" ? { weight: materialRef.weight } : {}),
			...(materialRef.tags ? { tags: [...materialRef.tags] } : {}),
		}));
		const coverAssetRef = materialPool.coverAssetRef;
		const coverMaterial = materialPool.coverMaterialId
			? materials.find(material => material.id === materialPool.coverMaterialId)
			: coverAssetRef && materials.find(material => areSuiteAssetRefsEqual(material.assetRef, coverAssetRef));

		return {
			...(coverMaterial ? { coverMaterialId: coverMaterial.id } : materials[0] ? { coverMaterialId: materials[0].id } : {}),
			materials,
		};
	}

	const assetRef = actionGroupAssetRef ?? appearanceRefs[visualSlot];
	if (!assetRef) {
		return { materials: [] };
	}

	const material = {
		id: createLegacyMaterialId(actionGroupId, assetRef),
		assetRef: { ...assetRef },
		enabled: true,
		...(fallbackLabel ? { label: fallbackLabel } : {}),
	};

	return {
		coverMaterialId: material.id,
		materials: [material],
	};
}

function areSuiteAssetRefsEqual(
	left: SuiteAssetRef,
	right: SuiteAssetRef,
): boolean {
	return left.type === right.type && left.assetId === right.assetId;
}

function createLegacyMaterialId(
	actionGroupId: string,
	assetRef: SuiteAssetRef,
): string {
	return `legacy:${actionGroupId}:${hashStableString(`${assetRef.type}:${assetRef.assetId}`)}`;
}

function createPersistedMaterialId(
	actionGroupId: string,
	assetRef: SuiteAssetRef,
	index: number,
): string {
	return `mat_${hashStableString(`${actionGroupId}:${assetRef.type}:${assetRef.assetId}:${index}`)}`;
}

function mergePetSuiteActionGroupV2(
	existingGroup: PetSuiteActionGroupV2,
	projectedGroup: PetSuiteActionGroupV2,
	options: { preserveExistingTriggers: boolean; inputPool?: PetActionGroupMaterialPool },
): PetSuiteActionGroupV2 {
	return {
		...projectedGroup,
		source: projectedGroup.source,
		display: {
			...existingGroup.display,
			...projectedGroup.display,
		},
		...(existingGroup.lines ? { lines: clonePetActionLines(existingGroup.lines) } : {}),
		...(existingGroup.descriptions ? { descriptions: clonePetActionDescriptions(existingGroup.descriptions) } : {}),
		behavior: {
			...projectedGroup.behavior,
			trigger: {
				...(options.preserveExistingTriggers
					? existingGroup.behavior.trigger
					: projectedGroup.behavior.trigger),
				...(existingGroup.behavior.trigger.eligibilityRef
					? { eligibilityRef: existingGroup.behavior.trigger.eligibilityRef }
					: {}),
			},
			returnTarget: existingGroup.behavior.returnTarget,
		},
		visual: {
			slotRef: projectedGroup.visual.slotRef,
			materialPool: mergeActionGroupMaterialPoolV2(
				existingGroup.visual.materialPool,
				projectedGroup.visual.materialPool,
				projectedGroup.id,
				options.inputPool,
			),
		},
	};
}

function mergeActionGroupMaterialPoolV2(
	existingPool: PetActionGroupMaterialPoolV2,
	projectedPool: PetActionGroupMaterialPoolV2,
	actionGroupId: string,
	inputPool?: PetActionGroupMaterialPool,
): PetActionGroupMaterialPoolV2 {
	// V2 IDs are scoped to the group. Only pre-ID inputs can use the
	// compatibility lookup, and only when there is exactly one old owner.
	const byId = new Map(existingPool.materials.map(material => [material.id, material]));
	const byAsset = new Map<string, PetActionGroupMaterialV2 | null>();
	for (const material of existingPool.materials) {
		const key = createAssetRefKey(material.assetRef);
		byAsset.set(key, byAsset.has(key) ? null : material);
	}

	const seen = new Set<string>();
	let coverMaterialId: string | undefined;
	const materials = projectedPool.materials.map((projected, index) => {
		const key = createAssetRefKey(projected.assetRef);
		// The projection is a 1:1 map of the edit. Never infer whether a
		// caller supplied an ID from its format (even "legacy:" can be authored).
		const explicit = inputPool?.materialRefs[index]?.materialId;
		const previous = explicit ? byId.get(explicit) : byAsset.get(key);
		if (previous === null) {
			throw new Error(`Ambiguous material in ${actionGroupId}: ${key} requires a material ID`);
		}
		const id = explicit ?? previous?.id ?? createPersistedMaterialId(actionGroupId, projected.assetRef, index);
		if (seen.has(id)) {
			throw new Error(`Duplicate material in ${actionGroupId}: ${id}`);
		}
		seen.add(id);
		if (projected.id === projectedPool.coverMaterialId) coverMaterialId = id;
		// A legacy command may omit metadata it cannot edit. Unbinding a
		// clip is an explicit canonical edit, never a side effect of a toggle.
		const clipRef = projected.clipRef ?? previous?.clipRef;
		return {
			...projected,
			id,
			...(clipRef ? { clipRef: { ...clipRef } } : {}),
			...(previous?.weight !== undefined ? { weight: previous.weight } : {}),
			...(previous?.tags ? { tags: [...previous.tags] } : {}),
		};
	});
	coverMaterialId ??= materials[0]?.id;
	return { ...(coverMaterialId ? { coverMaterialId } : {}), materials };
}

function createAssetRefKey(assetRef: SuiteAssetRef): string {
	return `${assetRef.type}:${assetRef.assetId}`;
}

function hashStableString(value: string): string {
	let hash = 0x811c9dc5;

	for (const character of value) {
		hash ^= character.charCodeAt(0);
		hash = Math.imul(hash, 0x01000193);
	}

	return (hash >>> 0).toString(36);
}
