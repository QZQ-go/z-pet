import {
	deleteAppDataAsset,
	installImportedAppDataAsset,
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
} from "../state/pet-preferences";
import { parsePetSuitePackageArchive } from "./pet-suite-package-archive";
import type { PetSuitePackageBundle } from "./pet-suite-package-bundle";
import type {
	PetSuitePackageAppearanceRefs,
	PetSuitePackageAssetRef,
	PetSuitePackageManifestCreatedActionGroup,
	PetSuitePackageManifestActionGroupMaterialPool,
	PetSuitePackageManifestActionGroupMaterialRef,
	PetSuitePackageManifestGalleryItem,
	PetSuitePackageManifestSuiteActionGroup,
} from "./pet-suite-package-manifest";

export interface ImportPetSuitePackageBundleOptions {
	createPackageInstanceId?: () => string;
	precomputeTransparentBounds?: PrecomputeAppDataAssetTransparentBounds;
	requiredAppearanceSlots?: readonly PetVisualSlot[];
	sourceKind?: "zpet" | "zip" | "directory";
	trustImportedPersona?: boolean;
}

export interface ImportPetSuitePackageArchiveOptions extends ImportPetSuitePackageBundleOptions {}

export interface ImportedPetSuitePackageSummary {
	suiteName: string;
	assetCount: number;
	galleryItemCount: number;
	materialPoolCount?: number;
	hasPreview: boolean;
	sourceKind?: "zpet" | "zip" | "directory";
}

export type ImportPetSuitePackageArchiveFailureReason =
	"required-appearance-missing";

export type ImportPetSuitePackageBundleResult =
	| {
			status: "imported";
			importedSuiteId: string;
			preferences: PetPreferences;
			summary: ImportedPetSuitePackageSummary;
	  }
	| {
			status: "failed";
			reason?: ImportPetSuitePackageArchiveFailureReason;
	  };

export type ImportPetSuitePackageArchiveResult = ImportPetSuitePackageBundleResult;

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

export async function importPetSuitePackageBundle(
	preferences: PetPreferences,
	bundle: PetSuitePackageBundle,
	driver: AppDataAssetStoreDriver,
	options: ImportPetSuitePackageBundleOptions,
): Promise<PetPreferences | null> {
	const result = await importPetSuitePackageBundleWithResult(
		preferences,
		bundle,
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
	if (!bundle) {
		return { status: "failed" };
	}

	return importPetSuitePackageBundleWithResult(
		preferences,
		bundle,
		driver,
		options,
	);
}

export async function importPetSuitePackageBundleWithResult(
	preferences: PetPreferences,
	bundle: PetSuitePackageBundle,
	driver: AppDataAssetStoreDriver,
	options: ImportPetSuitePackageBundleOptions,
): Promise<ImportPetSuitePackageBundleResult> {
	const packageInstanceId = options.createPackageInstanceId?.()
		?? createImportedPackageInstanceId();
	if (!isSafePackageId(packageInstanceId)) {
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

	const installedAssets: Record<string, { assetId: string; src: string }> = {};

	for (const [packageAssetId, payload] of Object.entries(bundle.assets)) {
		const installedAsset = await tryInstallImportedAsset(driver, {
			packageId: packageInstanceId,
			packageAssetId,
			bytes: payload.bytes,
			mime: payload.mime,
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
			metadata: bundle.manifest.metadata,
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
				actionGroupMaterialPools: rewritePackageActionGroupMaterialPools(
					bundle.manifest.suite.actionGroupMaterialPools ?? [],
					installedAssetIds,
				),
			},
		},
		{
			installedAssetRegistry:
				createImportedInstalledAssetRegistry(installedAssets),
			trustImportedPersona: options.trustImportedPersona,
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
		importedSuiteId: importedSuite.id,
		summary: createImportedPetSuitePackageSummary({
			suiteName: importedSuite.name,
			assetCount: Object.keys(bundle.manifest.assets).length,
			galleryItemCount: importedGalleryItems.length,
			materialPoolCount: bundle.manifest.suite.actionGroupMaterialPools?.length,
			hasPreview: Boolean(bundle.preview),
			sourceKind: options.sourceKind,
		}),
		preferences: sanitizePetPreferences({
			...importedPreferences,
			installedAssetRegistry: createImportedInstalledAssetRegistry(installedAssets),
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
	materialPoolCount,
	hasPreview,
	sourceKind,
}: ImportedPetSuitePackageSummary): ImportedPetSuitePackageSummary {
	return {
		suiteName,
		assetCount,
		galleryItemCount,
		...(materialPoolCount !== undefined ? { materialPoolCount } : {}),
		hasPreview,
		...(sourceKind ? { sourceKind } : {}),
	};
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
    src: "",
    ...(item.assetRef?.type === "system" ? { assetId: `system:${item.assetRef.assetId}` } : {}),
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

function rewritePackageActionGroupMaterialPools(
	pools: PetSuitePackageManifestActionGroupMaterialPool[],
	installedAssetIds: Record<string, string>,
) {
	return pools.map((pool) => ({
		actionGroupId: pool.actionGroupId,
		coverAssetRef: rewritePackageAssetRef(pool.coverAssetRef ?? undefined, installedAssetIds) ?? null,
		materialRefs: pool.materialRefs.flatMap((materialRef) => {
			const rewrittenRef = rewritePackageActionGroupMaterialRef(materialRef, installedAssetIds);
			return rewrittenRef ? [rewrittenRef] : [];
		}),
	}));
}

function rewritePackageActionGroupMaterialRef(
	materialRef: PetSuitePackageManifestActionGroupMaterialRef,
	installedAssetIds: Record<string, string>,
) {
	const assetRef = rewritePackageAssetRef(materialRef.assetRef, installedAssetIds);
	return assetRef
		? {
				assetRef,
				enabled: materialRef.enabled,
				...(materialRef.label ? { label: materialRef.label } : {}),
			}
		: null;
}

function isSafePackageId(packageId: string): boolean {
	return /^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(packageId);
}

function createImportedPackageInstanceId(): string {
	const timestamp = Math.max(0, Math.floor(Date.now()));
	const random = Math.random().toString(36).slice(2, 10);
	return `imported-${timestamp}-${random || "zpet"}`;
}
