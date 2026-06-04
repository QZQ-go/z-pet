import {
	deleteAppDataAsset,
	installImportedAppDataAsset,
	loadAppDataAssetStoreIndex,
	type AppDataAssetStoreDriver,
} from "../asset-store/pet-app-data-asset-store";
import {
	precomputeAppDataAssetTransparentBounds,
	type PrecomputeAppDataAssetTransparentBounds,
} from "../asset-store/pet-app-data-asset-geometry";
import type {
	PetActionEditorCreatedActionGroupInput,
	PetActionEditorSuiteActionGroupInput,
} from "./pet-action-editor-model";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	importPetSuitePackage,
	sanitizePetPreferences,
	type PetGalleryItem,
	type PetPreferences,
	type SuiteAppearanceRefs,
	type SuiteAssetRef,
} from "../state/pet-preferences";
import { parsePetSuitePackageArchive } from "./pet-suite-package-archive";
import type {
	PetSuitePackageAppearanceRefs,
	PetSuitePackageAssetRef,
	PetSuitePackageManifestCreatedActionGroup,
	PetSuitePackageManifestAssets,
	PetSuitePackageManifestGalleryItem,
	PetSuitePackageManifestSuiteActionGroup,
} from "./pet-suite-package-manifest";

export interface ImportPetSuitePackageArchiveOptions {
	packageId: string;
	precomputeTransparentBounds?: PrecomputeAppDataAssetTransparentBounds;
	requiredAppearanceSlots?: readonly PetVisualSlot[];
}

export interface ImportedPetSuitePackageSummary {
	suiteName: string;
	assetCount: number;
	galleryItemCount: number;
	hasPreview: boolean;
}

export type ImportPetSuitePackageArchiveFailureReason =
	"required-appearance-missing";

export type ImportPetSuitePackageArchiveResult =
	| {
			status: "imported";
			preferences: PetPreferences;
			summary: ImportedPetSuitePackageSummary;
	  }
	| {
			status: "duplicate";
			preferences: PetPreferences;
			summary: ImportedPetSuitePackageSummary;
	  }
	| {
			status: "failed";
			reason?: ImportPetSuitePackageArchiveFailureReason;
	  };

export async function importPetSuitePackageArchive(
	preferences: PetPreferences,
	archiveBytes: Uint8Array,
	driver: AppDataAssetStoreDriver,
	options: ImportPetSuitePackageArchiveOptions,
): Promise<PetPreferences | null> {
	const result = await importPetSuitePackageArchiveWithResult(
		preferences,
		archiveBytes,
		driver,
		options,
	);

	return result.status === "failed" ? null : result.preferences;
}

export async function importPetSuitePackageArchiveWithResult(
	preferences: PetPreferences,
	archiveBytes: Uint8Array,
	driver: AppDataAssetStoreDriver,
	options: ImportPetSuitePackageArchiveOptions,
): Promise<ImportPetSuitePackageArchiveResult> {
	const bundle = await parsePetSuitePackageArchive(archiveBytes);
	if (!bundle || !isSafePackageId(options.packageId)) {
		return { status: "failed" };
	}
	if (
		options.requiredAppearanceSlots &&
		!hasRequiredPackageAppearanceSlots(
			bundle.manifest.suite.appearanceRefs,
			options.requiredAppearanceSlots,
		)
	) {
		return { status: "failed", reason: "required-appearance-missing" };
	}
	const precomputeTransparentBounds =
		options.precomputeTransparentBounds ??
		precomputeAppDataAssetTransparentBounds;

	const existingInstalledAssets = await findExistingImportedPackageAssets(
		driver,
		bundle.manifest.assets,
	);
	if (
		existingInstalledAssets &&
		hasMatchingImportedSuite(
			preferences,
			bundle.manifest.suite.appearanceRefs,
			existingInstalledAssets,
		)
	) {
		return {
			status: "duplicate",
			preferences,
			summary: createImportedPetSuitePackageSummary({
				suiteName: bundle.manifest.suite.name,
				assetCount: Object.keys(bundle.manifest.assets).length,
				galleryItemCount: resolveImportedPackageGalleryItemCount(
					bundle.manifest.suite.galleryItems,
					bundle.manifest.assets,
				),
				hasPreview: Boolean(bundle.preview),
			}),
		};
	}

	const installedAssets: Record<string, { assetId: string; src: string }> = {};

	for (const [packageAssetId, payload] of Object.entries(bundle.assets)) {
		const installedAsset = await tryInstallImportedAsset(driver, {
			packageId: options.packageId,
			packageAssetId,
			bytes: payload.bytes,
			mime: payload.mime,
			sha256: payload.sha256,
		});

		if (!installedAsset) {
			await rollbackImportedAssets(driver, installedAssets);
			return { status: "failed" };
		}

		installedAssets[packageAssetId] = {
			assetId: installedAsset.assetId,
			src: installedAsset.src,
		};

		await tryPrecomputeTransparentBounds(precomputeTransparentBounds, driver, {
			assetId: installedAsset.assetId,
			src: installedAsset.src,
		});
	}

	const installedAssetIds = createInstalledAssetIdMap(installedAssets);
	const importedPreferences = importPetSuitePackage(
		preferences,
		{
			format: bundle.manifest.format,
			version: bundle.manifest.version,
			suite: {
				...bundle.manifest.suite,
				appearanceSources: {},
				appearanceRefs: Object.fromEntries(
					Object.entries(bundle.manifest.suite.appearanceRefs).flatMap(
						([slot, ref]) => {
							const rewrittenRef = rewritePackageAssetRef(
								ref,
								installedAssetIds,
							);
							return rewrittenRef ? [[slot, rewrittenRef]] : [];
						},
					),
				),
				actionGroups: rewritePackageActionGroups(
					bundle.manifest.suite.actionGroups,
					installedAssetIds,
				),
				createdActionGroups: rewritePackageActionGroups(
					bundle.manifest.suite.createdActionGroups,
					installedAssetIds,
				),
			},
		},
		{
			installedAssetRegistry:
				createImportedInstalledAssetRegistry(installedAssets),
		},
	);

	if (!importedPreferences) {
		await rollbackImportedAssets(driver, installedAssets);
		return { status: "failed" };
	}

	const importedSuite =
		importedPreferences.suiteLibrary.suites[
			importedPreferences.suiteLibrary.suites.length - 1
		];
	const importedGalleryItems = createImportedSuiteGalleryItems({
		installedAssets,
		manifestGalleryItems: bundle.manifest.suite.galleryItems,
		packageAssets: bundle.manifest.assets,
		suiteId: importedSuite.id,
	});

	return {
		status: "imported",
		summary: createImportedPetSuitePackageSummary({
			suiteName: importedSuite.name,
			assetCount: Object.keys(bundle.manifest.assets).length,
			galleryItemCount: importedGalleryItems.length,
			hasPreview: Boolean(bundle.preview),
		}),
		preferences: sanitizePetPreferences({
			...importedPreferences,
			suiteLibrary: {
				...importedPreferences.suiteLibrary,
				suites: importedPreferences.suiteLibrary.suites.map((suite) =>
					suite.id === importedSuite.id
						? { ...suite, galleryItems: importedGalleryItems }
						: suite,
				),
			},
		}),
	};
}

function hasRequiredPackageAppearanceSlots(
	appearanceRefs: PetSuitePackageAppearanceRefs,
	requiredSlots: readonly PetVisualSlot[],
): boolean {
	return requiredSlots.every((slot) => appearanceRefs[slot]?.type === "package");
}

function createImportedPetSuitePackageSummary({
	suiteName,
	assetCount,
	galleryItemCount,
	hasPreview,
}: ImportedPetSuitePackageSummary): ImportedPetSuitePackageSummary {
	return {
		suiteName,
		assetCount,
		galleryItemCount,
		hasPreview,
	};
}

function resolveImportedPackageGalleryItemCount(
	manifestGalleryItems: PetSuitePackageManifestGalleryItem[],
	packageAssets: PetSuitePackageManifestAssets,
): number {
	return manifestGalleryItems.length > 0
		? manifestGalleryItems.length
		: Object.keys(packageAssets).length;
}

async function findExistingImportedPackageAssets(
	driver: Pick<AppDataAssetStoreDriver, "readIndexJson">,
	packageAssets: PetSuitePackageManifestAssets,
): Promise<Record<string, { assetId: string; src: string }> | null> {
	try {
		const index = await loadAppDataAssetStoreIndex(driver);
		const packageAssetEntries = Object.entries(packageAssets);
		const packageIds = new Set(
			index.assets.flatMap((asset) =>
				asset.source === "imported" && asset.packageId ? [asset.packageId] : [],
			),
		);

		for (const packageId of packageIds) {
			const packageEntries = index.assets.filter(
				(asset) => asset.source === "imported" && asset.packageId === packageId,
			);

			if (packageEntries.length !== packageAssetEntries.length) {
				continue;
			}

			const installedAssets: Record<string, { assetId: string; src: string }> =
				{};
			const isSamePackage = packageAssetEntries.every(
				([packageAssetId, packageAsset]) => {
					const assetId = `user:imported/${packageId}/${packageAssetId}`;
					const matchingEntry = packageEntries.find(
						(entry) => entry.assetId === assetId,
					);

					if (
						!matchingEntry ||
						matchingEntry.mime !== packageAsset.mime ||
						matchingEntry.size !== packageAsset.size ||
						matchingEntry.sha256?.toLowerCase() !==
							packageAsset.sha256.toLowerCase()
					) {
						return false;
					}

					installedAssets[packageAssetId] = {
						assetId: matchingEntry.assetId,
						src: matchingEntry.src,
					};

					return true;
				},
			);

			if (isSamePackage) {
				return installedAssets;
			}
		}
	} catch {
		return null;
	}

	return null;
}

function hasMatchingImportedSuite(
	preferences: PetPreferences,
	packageAppearanceRefs: PetSuitePackageAppearanceRefs,
	installedAssets: Record<string, { assetId: string; src: string }>,
): boolean {
	const rewrittenRefs = rewritePackageAppearanceRefs(
		packageAppearanceRefs,
		Object.fromEntries(
			Object.entries(installedAssets).map(([assetId, installedAsset]) => [
				assetId,
				installedAsset.assetId,
			]),
		),
	);

	return preferences.suiteLibrary.suites.some((suite) =>
		areSuiteAppearanceRefsEqual(suite.appearanceRefs, rewrittenRefs),
	);
}

function rewritePackageAppearanceRefs(
	appearanceRefs: PetSuitePackageAppearanceRefs,
	installedAssetIds: Record<string, string>,
): SuiteAppearanceRefs {
	return Object.entries(appearanceRefs).reduce<SuiteAppearanceRefs>(
		(refs, [slot, ref]) => {
			const rewrittenRef = rewritePackageAssetRef(ref, installedAssetIds);

			if (rewrittenRef) {
				refs[slot as PetVisualSlot] = rewrittenRef;
			}

			return refs;
		},
		{},
	);
}

function areSuiteAppearanceRefsEqual(
	left: SuiteAppearanceRefs,
	right: SuiteAppearanceRefs,
): boolean {
	const leftEntries = Object.entries(left);
	const rightEntries = Object.entries(right);

	return (
		leftEntries.length === rightEntries.length &&
		leftEntries.every(([slot, leftRef]) => {
			const rightRef = right[slot as PetVisualSlot];
			return areSuiteAssetRefsEqual(leftRef, rightRef);
		})
	);
}

function areSuiteAssetRefsEqual(
	left: SuiteAssetRef | undefined,
	right: SuiteAssetRef | undefined,
): boolean {
	return left?.type === right?.type && left?.assetId === right?.assetId;
}

function createImportedInstalledAssetRegistry(
	installedAssets: Record<string, { assetId: string; src: string }>,
): InstalledAssetRegistry {
	return Object.values(installedAssets).reduce<InstalledAssetRegistry>(
		(registry, asset) => {
			registry[asset.assetId] = {
				type: "user",
				assetId: asset.assetId,
				src: asset.src,
				hitTestSrc: asset.src,
			};

			return registry;
		},
		{},
	);
}

function createImportedSuiteGalleryItems({
	installedAssets,
	manifestGalleryItems,
	packageAssets,
	suiteId,
}: {
	installedAssets: Record<string, { assetId: string; src: string }>;
	manifestGalleryItems: PetSuitePackageManifestGalleryItem[];
	packageAssets: Record<string, { path: string }>;
	suiteId: string;
}): PetGalleryItem[] {
  if (manifestGalleryItems.length > 0) {
    return manifestGalleryItems.flatMap((item) => {
      const galleryItem = createImportedSuiteGalleryItemFromManifest({
        item,
        installedAssets,
        suiteId,
      });
      return galleryItem ? [galleryItem] : [];
    });
  }

	return Object.entries(installedAssets).map(
		([packageAssetId, installedAsset]) => {
			const originalImageName =
				packageAssets[packageAssetId]?.path.split("/").pop() ??
				`${packageAssetId}.webp`;

			return {
				id: `${suiteId}-gallery-${packageAssetId}`,
				name: packageAssetId,
				originalImageName,
				userImageName: "",
				src: installedAsset.src,
				assetId: installedAsset.assetId,
				suiteId,
			};
		},
	);
}

function createImportedSuiteGalleryItemFromManifest({
  item,
  installedAssets,
  suiteId,
}: {
  item: PetSuitePackageManifestGalleryItem;
  installedAssets: Record<string, { assetId: string; src: string }>;
  suiteId: string;
}): PetGalleryItem | null {
  if (item.assetRef?.type === "package") {
    const installedAsset = installedAssets[item.assetRef.assetId];
    if (!installedAsset) {
      return null;
    }

    return {
      id: item.id,
      name: item.name,
      originalImageName: item.originalImageName,
      userImageName: item.userImageName,
      src: installedAsset.src,
      assetId: installedAsset.assetId,
      suiteId,
    };
  }

  return {
    id: item.id,
    name: item.name,
    originalImageName: item.originalImageName,
    userImageName: item.userImageName,
    src: item.src,
    ...(item.assetId ? { assetId: item.assetId } : {}),
    suiteId,
  };
}

async function tryInstallImportedAsset(
	driver: AppDataAssetStoreDriver,
	request: Parameters<typeof installImportedAppDataAsset>[1],
) {
	try {
		return await installImportedAppDataAsset(driver, request);
	} catch {
		return null;
	}
}

async function tryPrecomputeTransparentBounds(
	precomputeTransparentBounds: PrecomputeAppDataAssetTransparentBounds,
	driver: AppDataAssetStoreDriver,
	request: Parameters<PrecomputeAppDataAssetTransparentBounds>[1],
): Promise<void> {
	try {
		await precomputeTransparentBounds(driver, request);
	} catch {
		// Geometry cache writes are best effort; the runtime can recompute later.
	}
}

async function rollbackImportedAssets(
	driver: AppDataAssetStoreDriver,
	installedAssets: Record<string, { assetId: string; src: string }>,
): Promise<void> {
	for (const asset of Object.values(installedAssets).reverse()) {
		try {
			await deleteAppDataAsset(driver, asset.assetId);
		} catch {
			// Best effort cleanup; import still fails without appending a suite.
		}
	}
}

function rewritePackageAssetRef(
	ref: PetSuitePackageAssetRef | undefined,
	installedAssetIds: Record<string, string>,
) {
	if (!ref) {
		return undefined;
	}

	if (ref.type === "package") {
		const assetId = installedAssetIds[ref.assetId];
		return assetId ? { type: "user" as const, assetId } : undefined;
	}

	return ref.type === "system" ? ref : undefined;
}

function createInstalledAssetIdMap(
	installedAssets: Record<string, { assetId: string; src: string }>,
): Record<string, string> {
	return Object.fromEntries(
		Object.entries(installedAssets).map(([assetId, installedAsset]) => [
			assetId,
			installedAsset.assetId,
		]),
	);
}

function rewritePackageActionGroups<
	T extends PetSuitePackageManifestCreatedActionGroup | PetSuitePackageManifestSuiteActionGroup,
>(
	actionGroups: T[] | undefined,
	installedAssetIds: Record<string, string>,
): Array<PetActionEditorCreatedActionGroupInput | PetActionEditorSuiteActionGroupInput> | undefined {
	if (!actionGroups) {
		return undefined;
	}

	return actionGroups.map((actionGroup) => {
		const rewrittenRef = rewritePackageAssetRef(actionGroup.assetRef, installedAssetIds);

		if (!rewrittenRef) {
			const { assetRef: _assetRef, ...withoutAssetRef } = actionGroup;
			return withoutAssetRef;
		}

		return {
			...actionGroup,
			assetRef: rewrittenRef,
		};
	});
}

function isSafePackageId(packageId: string): boolean {
	return /^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(packageId);
}
