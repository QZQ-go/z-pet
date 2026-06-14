import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetGalleryItem, PetSuiteLibrary } from "../state/pet-preferences";

export interface GalleryAssetUsageState {
	active: boolean;
	locked: boolean;
	references: GalleryAssetUsageReference[];
}

export interface GalleryAssetUsageReference {
	suiteId: string;
	suiteName: string;
	kind: "appearance" | "action-group";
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

			Object.entries(suite.appearanceRefs).forEach(([slot, ref]) => {
				if (!ref) {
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

				usage.bySrc[src] = mergeGalleryAssetUsageState(
					usage.bySrc[src],
					createLockedGalleryAssetUsageState({
						active: isActiveSuite,
						suiteId: suite.id,
						suiteName: suite.name,
						kind: "appearance",
						slot: slot as PetVisualSlot,
					}),
				);
			});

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

export function resolveGalleryItemUsage(
	item: PetGalleryItem,
	usage: GalleryAssetUsageMap,
): GalleryAssetUsageState {
	const assetUsage = item.assetId ? usage.byAssetId[item.assetId] : undefined;
	const srcUsage = usage.bySrc[item.src];

	if (assetUsage || srcUsage) {
		return mergeGalleryAssetUsageState(assetUsage, srcUsage ?? UNLOCKED_GALLERY_ASSET_USAGE);
	}

	return UNLOCKED_GALLERY_ASSET_USAGE;
}
