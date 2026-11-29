import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetGalleryItem } from "../suite/pet-suite-model";
import {
	getPetActionEditorActionGroupDefinition,
	type PetActionEditorActionGroupId,
} from "../suite/pet-action-editor-model";
import type { PetSuiteLibrary } from "./pet-preferences-types";

export interface GalleryAssetUsageState {
	active: boolean;
	locked: boolean;
	references: GalleryAssetUsageReference[];
}

export interface GalleryAssetUsageReference {
	suiteId: string;
	suiteName: string;
	kind: "appearance" | "action-group" | "avatar";
	slot: PetVisualSlot;
	actionGroupId?: string;
	actionGroupName?: string;
}

export interface GalleryAssetUsageMap {
	byAssetId: Record<string, GalleryAssetUsageState>;
	bySrc: Record<string, GalleryAssetUsageState>;
}

const UNLOCKED_GALLERY_ASSET_USAGE: GalleryAssetUsageState = {
	active: false,
	locked: false,
	references: [],
};

function mergeGalleryAssetUsageState(
	current: GalleryAssetUsageState | undefined,
	next: GalleryAssetUsageState,
): GalleryAssetUsageState {
	return {
		active: (current?.active ?? false) || next.active,
		locked: (current?.locked ?? false) || next.locked,
		references: dedupeGalleryAssetUsageReferences([
			...(current?.references ?? []),
			...next.references,
		]),
	};
}

function dedupeGalleryAssetUsageReferences(
	references: GalleryAssetUsageReference[],
): GalleryAssetUsageReference[] {
	const seen = new Set<string>();
	return references.filter((reference) => {
		const key = [
			reference.suiteId,
			reference.kind,
			reference.slot,
			reference.actionGroupId ?? "",
			reference.actionGroupName ?? "",
		].join("\u0000");

		if (seen.has(key)) {
			return false;
		}

		seen.add(key);
		return true;
	});
}

export function collectGalleryAssetUsage(
	suiteLibrary: PetSuiteLibrary,
): GalleryAssetUsageMap {
	return suiteLibrary.suites.reduce<GalleryAssetUsageMap>(
		(usage, suite) => {
			const isActiveSuite = suite.id === suiteLibrary.activeSuiteId;
			const canonicalAppearanceGroup = (slot: string) => {
				const ref = suite.appearanceRefs[slot as PetVisualSlot];
				return ref && suite.actionGroupsV2?.groups.find((group) =>
					group.visual.slotRef === slot && group.visual.materialPool.materials.some((material) =>
						material.assetRef.type === ref.type && material.assetRef.assetId === ref.assetId));
			};

			Object.entries(suite.appearanceRefs).forEach(([slot, ref]) => {
				if (!ref || canonicalAppearanceGroup(slot)) {
					return;
				}

				const lockedState = createLockedGalleryAssetUsageState({
					active: isActiveSuite,
					suiteId: suite.id,
					suiteName: suite.name,
					kind: "appearance",
					slot: slot as PetVisualSlot,
				});

				usage.byAssetId[ref.assetId] = mergeGalleryAssetUsageState(
					usage.byAssetId[ref.assetId],
					lockedState,
				);
			});

			Object.entries(suite.appearanceSources).forEach(([slot, src]) => {
				if (!src) {
					return;
				}

				const canonicalGroup = canonicalAppearanceGroup(slot);
				usage.bySrc[src] = mergeGalleryAssetUsageState(
					usage.bySrc[src],
					createLockedGalleryAssetUsageState({
						active: isActiveSuite,
						suiteId: suite.id,
						suiteName: suite.name,
						kind: canonicalGroup ? "action-group" : "appearance",
						slot: slot as PetVisualSlot,
						...(canonicalGroup ? { actionGroupId: canonicalGroup.id, actionGroupName: canonicalGroup.display.name } : {}),
					}),
				);
			});

			if (suite.avatar) {
				const avatarUsage = createLockedGalleryAssetUsageState({
					active: isActiveSuite,
					suiteId: suite.id,
					suiteName: suite.name,
					kind: "avatar",
					slot: "idle",
				});
				for (const ref of [suite.avatar.assetRef, suite.avatar.source?.assetRef]) {
					if (ref) {
						usage.byAssetId[ref.assetId] = mergeGalleryAssetUsageState(
							usage.byAssetId[ref.assetId],
							avatarUsage,
						);
					}
				}
			}

			for (const group of [
				...(suite.createdActionGroups ?? []),
				...(suite.actionGroups ?? []),
			]) {
				const lockedState = createLockedGalleryAssetUsageState({
					active: isActiveSuite,
					suiteId: suite.id,
					suiteName: suite.name,
					kind: "action-group",
					slot: group.visualSlot,
					actionGroupId: group.id,
					actionGroupName: group.name,
				});

				if (group.assetRef) {
					usage.byAssetId[group.assetRef.assetId] = mergeGalleryAssetUsageState(
						usage.byAssetId[group.assetRef.assetId],
						lockedState,
					);
				}

				if (group.imageSrc) {
					usage.bySrc[group.imageSrc] = mergeGalleryAssetUsageState(
						usage.bySrc[group.imageSrc],
						lockedState,
					);
				}
			}

			for (const group of suite.actionGroupsV2?.groups ?? []) {
				const lockedState = createLockedGalleryAssetUsageState({
					active: isActiveSuite,
					suiteId: suite.id,
					suiteName: suite.name,
					kind: "action-group",
					slot: group.visual.slotRef,
					actionGroupId: group.id,
					actionGroupName: group.display.name,
				});

				for (const material of group.visual.materialPool.materials) {
					usage.byAssetId[material.assetRef.assetId] = mergeGalleryAssetUsageState(
						usage.byAssetId[material.assetRef.assetId],
						lockedState,
					);
				}
			}

			for (const pool of suite.actionGroupMaterialPools ?? []) {
				const lockedState = createLockedGalleryAssetUsageState(
					resolveActionGroupUsageReference({
						suite,
						actionGroupId: pool.actionGroupId,
						active: isActiveSuite,
					}),
				);

				for (const materialRef of pool.materialRefs) {
					usage.byAssetId[materialRef.assetRef.assetId] =
						mergeGalleryAssetUsageState(
							usage.byAssetId[materialRef.assetRef.assetId],
							lockedState,
						);
				}
				if (pool.coverAssetRef) {
					usage.byAssetId[pool.coverAssetRef.assetId] = mergeGalleryAssetUsageState(
						usage.byAssetId[pool.coverAssetRef.assetId],
						lockedState,
					);
				}
			}

			return usage;
		},
		{ byAssetId: {}, bySrc: {} },
	);
}

function createLockedGalleryAssetUsageState(
	reference: GalleryAssetUsageReference & { active: boolean },
): GalleryAssetUsageState {
	const { active, actionGroupId, actionGroupName, ...usageReference } = reference;
	const normalizedReference: GalleryAssetUsageReference = {
		...usageReference,
		...(actionGroupId ? { actionGroupId } : {}),
		...(actionGroupName ? { actionGroupName } : {}),
	};

	return {
		active,
		locked: true,
		references: [normalizedReference],
	};
}

function getBuiltInActionGroupDefinition(actionGroupId: string):
	| ReturnType<typeof getPetActionEditorActionGroupDefinition>
	| undefined {
	try {
		return getPetActionEditorActionGroupDefinition(
			actionGroupId as PetActionEditorActionGroupId,
		);
	} catch {
		return undefined;
	}
}

function resolveActionGroupUsageReference({
	suite,
	actionGroupId,
	active,
}: {
	suite: PetSuiteLibrary["suites"][number];
	actionGroupId: string;
	active: boolean;
}): GalleryAssetUsageReference & { active: boolean } {
	const legacyGroup = [
		...(suite.createdActionGroups ?? []),
		...(suite.actionGroups ?? []),
	].find((group) => group.id === actionGroupId);
	const v2Group = suite.actionGroupsV2?.groups.find(
		(group) => group.id === actionGroupId,
	);
	const builtInDefinition = getBuiltInActionGroupDefinition(actionGroupId);
	const slot =
		legacyGroup?.visualSlot ??
		v2Group?.visual.slotRef ??
		builtInDefinition?.visualSlot ??
		"idle";
	const actionGroupName =
		legacyGroup?.name ??
		v2Group?.display.name ??
		builtInDefinition?.name;

	return {
		active,
		suiteId: suite.id,
		suiteName: suite.name,
		kind: "action-group",
		slot,
		actionGroupId,
		...(actionGroupName ? { actionGroupName } : {}),
	};
}

export function resolveGalleryItemUsage(
	item: PetGalleryItem,
	usage: GalleryAssetUsageMap,
): GalleryAssetUsageState {
	const canonicalAssetId = item.assetRef?.assetId ?? item.assetId;
	const assetIds = canonicalAssetId
		? [canonicalAssetId, canonicalAssetId.startsWith("system:") ? canonicalAssetId.slice("system:".length) : undefined]
		: [];
	const assetUsage = assetIds.reduce<GalleryAssetUsageState | undefined>(
		(current, assetId) => current ?? (assetId ? usage.byAssetId[assetId] : undefined),
		undefined,
	);
	const srcUsage = usage.bySrc[item.src];

	if (assetUsage || srcUsage) {
		return mergeGalleryAssetUsageState(assetUsage, srcUsage ?? UNLOCKED_GALLERY_ASSET_USAGE);
	}

	return UNLOCKED_GALLERY_ASSET_USAGE;
}
