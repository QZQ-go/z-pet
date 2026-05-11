import type { PetGalleryItem, PetSuiteLibrary } from "../state/pet-preferences";

export interface GalleryAssetUsageState {
	active: boolean;
	locked: boolean;
}

export interface GalleryAssetUsageMap {
	byAssetId: Record<string, GalleryAssetUsageState>;
	bySrc: Record<string, GalleryAssetUsageState>;
}

const UNLOCKED_GALLERY_ASSET_USAGE: GalleryAssetUsageState = {
	active: false,
	locked: false,
};

function mergeGalleryAssetUsageState(
	current: GalleryAssetUsageState | undefined,
	next: GalleryAssetUsageState,
): GalleryAssetUsageState {
	return {
		active: (current?.active ?? false) || next.active,
		locked: (current?.locked ?? false) || next.locked,
	};
}

export function collectGalleryAssetUsage(
	suiteLibrary: PetSuiteLibrary,
): GalleryAssetUsageMap {
	return suiteLibrary.suites.reduce<GalleryAssetUsageMap>(
		(usage, suite) => {
			const isActiveSuite = suite.id === suiteLibrary.activeSuiteId;
			const lockedState = {
				active: isActiveSuite,
				locked: true,
			};

			Object.values(suite.appearanceRefs).forEach((ref) => {
				if (!ref) {
					return;
				}

				usage.byAssetId[ref.assetId] = mergeGalleryAssetUsageState(
					usage.byAssetId[ref.assetId],
					lockedState,
				);
			});

			Object.values(suite.appearanceSources).forEach((src) => {
				if (!src) {
					return;
				}

				usage.bySrc[src] = mergeGalleryAssetUsageState(usage.bySrc[src], {
					active: isActiveSuite,
					locked: true,
				});
			});

			for (const group of [
				...(suite.createdActionGroups ?? []),
				...(suite.actionGroups ?? []),
			]) {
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

			return usage;
		},
		{ byAssetId: {}, bySrc: {} },
	);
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
