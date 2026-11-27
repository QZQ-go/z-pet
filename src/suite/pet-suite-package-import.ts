import {
	deleteAppDataAsset,
	installImportedAppDataAsset,
	type AppDataAssetStoreDriver,
} from "../asset-store/pet-app-data-asset-store";
import {
	precomputeAppDataAssetTransparentBounds,
	type PrecomputeAppDataAssetTransparentBounds,
} from "../asset-store/pet-app-data-asset-geometry";
import { generateSuiteAvatarImage } from "../asset-store/suite-avatar-image";
import { readPetImageDataUrl } from "../asset-store/pet-image-data-url";
import { resolveSuiteAvatarIdleSource } from "../state/resolve-suite-avatar-src";
import type { PetSuite, PetSuiteAvatar } from "../state/pet-preferences-types";
import { createUniquePackageAssetId, ZPET_PACKAGE_LIMITS } from "./pet-suite-package-format";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	importPetSuitePackage,
	sanitizePetPreferences,
	type PetGalleryItem,
	type PetPreferences,
} from "../state/pet-preferences";
import {
	parsePetSuitePackageArchive,
	readPetSuitePackageArchiveManifestJson,
} from "./pet-suite-package-archive";
import type { PetSuitePackageBundle } from "./pet-suite-package-bundle";
import { createPetSuitePackageBundle } from "./pet-suite-package-bundle";
import type { PetSuiteActionGroupsV2 } from "./pet-action-group-v2";
import {
	diagnosePetSuitePackageManifest,
	sanitizePetSuitePackageManifest,
	type PetSuitePackageAppearanceRefs,
	type PetSuitePackageAssetRef,
	type PetSuitePackageManifestGalleryItem,
	type PetSuitePackageManifest,
	type PetSuitePackageManifestIssue,
	type PetSuiteActionGroupsV2Portable,
} from "./pet-suite-package-manifest";

export interface ImportPetSuitePackageBundleOptions {
	createPackageInstanceId?: () => string;
	precomputeTransparentBounds?: PrecomputeAppDataAssetTransparentBounds;
	/** New installations opt in. Restoring a backup preserves its saved avatar state. */
	generateMissingAvatar?: typeof generateSuiteAvatarImage;
	requiredAppearanceSlots?: readonly PetVisualSlot[];
	sourceKind?: "zpet" | "zip" | "directory";
	/**
	 * Unified online install policy (ZP-2026-0153): every entry point imports
	 * the validated persona/lore with the same sanitize rules. The flags stay
	 * for the offline importer only and must not gate online installs.
	 */
	trustImportedPersona?: boolean;
	trustImportedKnowledgeSkill?: boolean;
	/** Stable suite identity planned before side effects; retries reuse it. */
	suiteId?: string;
	/** Explicit replacement target; ordinary imports always append a new suite. */
	replaceSuiteId?: string;
}

export interface ImportPetSuitePackageArchiveOptions extends ImportPetSuitePackageBundleOptions {}

export interface ImportedPetSuitePackageSummary {
	suiteName: string;
	assetCount: number;
	galleryItemCount: number;
	routeCount?: number;
	hasPreview: boolean;
	sourceKind?: "zpet" | "zip" | "directory";
}

export type ImportPetSuitePackageArchiveFailureReason =
	| "required-appearance-missing"
	| "legacy-package-version"
	| "missing-action-routes"
	| "invalid-action-routes"
	| "invalid-action-templates"
	| "invalid-manifest";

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
		return { status: "failed", reason: await diagnoseArchiveFailureReason(archiveBytes) };
	}

	return importPetSuitePackageBundleWithResult(
		preferences,
		bundle,
		driver,
		{ generateMissingAvatar: generateSuiteAvatarImage, ...options },
	);
}

/**
 * Explain refusals with the conversion-script hint for legacy packages:
 * pre-v3 `zpet` and old `z-pet-suite` archives are never silently projected
 * into the current action-group contract by the app importer.
 */
async function diagnoseArchiveFailureReason(
	archiveBytes: Uint8Array,
): Promise<ImportPetSuitePackageArchiveFailureReason | undefined> {
	const manifestJson = await readPetSuitePackageArchiveManifestJson(archiveBytes);
	return manifestJson ? mapManifestIssueToFailureReason(diagnosePetSuitePackageManifest(manifestJson)) : undefined;
}

export function mapManifestIssueToFailureReason(
	issue: PetSuitePackageManifestIssue | null,
): ImportPetSuitePackageArchiveFailureReason | undefined {
	if (!issue) {
		return undefined;
	}

	switch (issue.code) {
		case "unsupported-format":
		case "unsupported-version":
			return "legacy-package-version";
		case "missing-action-routes":
			return "missing-action-routes";
		case "route-unknown-token":
		case "route-invalid":
		case "route-dangling-group":
			return "invalid-action-routes";
		case "invalid-action-templates":
			return "invalid-action-templates";
		case "invalid-interaction-profile":
			return "invalid-manifest";
		default:
			return "invalid-manifest";
	}
}

export function diagnosePetSuitePackageBundleEntriesFailureReason(
	entries: Record<string, Uint8Array>,
): ImportPetSuitePackageArchiveFailureReason | undefined {
	const manifestBytes = entries["manifest.json"];
	if (!manifestBytes) {
		return undefined;
	}

	let manifestJson: string;
	try {
		manifestJson = new TextDecoder().decode(manifestBytes);
	} catch {
		return "invalid-manifest";
	}

	return mapManifestIssueToFailureReason(diagnosePetSuitePackageManifest(manifestJson));
}

export async function importPetSuitePackageBundleWithResult(
	preferences: PetPreferences,
	bundle: PetSuitePackageBundle,
	driver: AppDataAssetStoreDriver,
	options: ImportPetSuitePackageBundleOptions,
): Promise<ImportPetSuitePackageBundleResult> {
	// The archive parser already validates this boundary, but callers may pass a
	// bundle directly. Re-run manifest and payload validation before any asset
	// install so malformed templates or payloads cannot partially write state.
	const validatedManifest = sanitizePetSuitePackageManifest(bundle.manifest);
	if (!validatedManifest) {
		let reason: ImportPetSuitePackageArchiveFailureReason = "invalid-manifest";
		try {
			reason = mapManifestIssueToFailureReason(
				diagnosePetSuitePackageManifest(JSON.stringify(bundle.manifest)),
			) ?? reason;
		} catch {
			// A non-JSON value cannot supply more precise portable diagnostics.
		}
		return { status: "failed", reason };
	}
	const validatedBundle = createPetSuitePackageBundle(
		validatedManifest,
		bundle.assets,
		bundle.preview,
	);
	if (!validatedBundle) {
		return { status: "failed", reason: "invalid-manifest" };
	}
	bundle = validatedBundle;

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
		const bytes = payload.bytes.slice();
		const installedAsset = await tryInstallImportedAsset(driver, {
			packageId: packageInstanceId,
			packageAssetId,
			bytes,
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
			asset: installedAsset,
			bytes,
		});
	}

	const installedAssetIds = createInstalledAssetIdMap(installedAssets);
	const registry = createImportedInstalledAssetRegistry(installedAssets);
	const importedPreferences = importPetSuitePackage(
		preferences,
		{
			format: bundle.manifest.format,
			version: bundle.manifest.version,
			metadata: bundle.manifest.metadata,
			suite: {
				name: bundle.manifest.suite.name,
				...(bundle.manifest.suite.interactionProfile ? { interactionProfile: bundle.manifest.suite.interactionProfile } : {}),
				...(bundle.manifest.suite.provenance ? { provenance: bundle.manifest.suite.provenance } : {}),
				schedulerConfig: bundle.manifest.suite.schedulerConfig,
				...(bundle.manifest.suite.idleMotionStyle ? { idleMotionStyle: bundle.manifest.suite.idleMotionStyle } : {}),
				...(bundle.manifest.suite.actionTemplatePlaybackVersion === 2 ? { actionTemplatePlaybackVersion: 2 as const } : {}),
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
				// Canonical v2 groups keep their exported ids and material
				// identities; only package asset refs are rewritten to the
				// freshly installed local user assets.
				actionGroupsV2: rewritePackageActionGroupsV2(
					bundle.manifest.suite.actionGroups,
					installedAssetIds,
				),
				...(bundle.manifest.suite.actionTemplates
					? { actionTemplates: bundle.manifest.suite.actionTemplates }
					: {}),
				actionRoutes: bundle.manifest.suite.actionRoutes,
				createdActionGroups: [],
				galleryItems: bundle.manifest.suite.galleryItems,
				...(bundle.manifest.suite.avatar
					? { avatar: rewritePackageAvatar(bundle.manifest.suite.avatar, installedAssetIds) }
					: {}),
				...(bundle.manifest.suite.aiPersona ? { aiPersona: bundle.manifest.suite.aiPersona } : {}),
				...(bundle.manifest.suite.chatStage
					? { chatStage: bundle.manifest.suite.chatStage }
					: {}),
				...(bundle.manifest.suite.knowledgeSkill
					? { knowledgeSkill: bundle.manifest.suite.knowledgeSkill }
					: {}),
			},
		},
		{
			installedAssetRegistry: registry,
			trustImportedPersona: options.trustImportedPersona,
			trustImportedKnowledgeSkill: options.trustImportedKnowledgeSkill,
			...(options.suiteId ? { suiteId: options.suiteId } : {}),
			...(options.replaceSuiteId ? { replaceSuiteId: options.replaceSuiteId } : {}),
		},
	);

	if (!importedPreferences) {
		await rollbackImportedAssets(driver, installedAssets);
		return { status: "failed" };
	}

	const importedSuite = importedPreferences.suiteLibrary.suites.find(
		(suite) => suite.id === (options.replaceSuiteId ?? importedPreferences.suiteLibrary.suites[importedPreferences.suiteLibrary.suites.length - 1]?.id),
	);
	if (!importedSuite) {
		await rollbackImportedAssets(driver, installedAssets);
		return { status: "failed" };
	}
	const importedGalleryItems = createImportedSuiteGalleryItems({
		installedAssets,
		manifestGalleryItems: bundle.manifest.suite.galleryItems,
		packageAssets: bundle.manifest.assets,
		suiteId: importedSuite.id,
	});

	let generatedAvatar: PetSuiteAvatar | undefined;
	if (!bundle.manifest.suite.avatar && options.generateMissingAvatar) {
		const generated = await installMissingSuiteAvatar({
			suite: importedSuite, bundle, registry, driver, packageInstanceId, generate: options.generateMissingAvatar,
		});
		if (generated) {
			generatedAvatar = generated.avatar;
			importedGalleryItems.push(generated.item);
			const { assetId, src } = generated.asset;
			registry[assetId] = { type: "user", assetId, src, hitTestSrc: src };
		}
	}

	return {
		status: "imported",
		importedSuiteId: importedSuite.id,
		summary: createImportedPetSuitePackageSummary({
			suiteName: importedSuite.name,
			assetCount: Object.keys(bundle.manifest.assets).length,
			galleryItemCount: importedGalleryItems.length,
			routeCount: bundle.manifest.suite.actionRoutes.routes.length,
			hasPreview: Boolean(bundle.preview),
			sourceKind: options.sourceKind,
		}),
		preferences: sanitizePetPreferences({
			...importedPreferences,
			installedAssetRegistry: registry,
			suiteLibrary: {
				...importedPreferences.suiteLibrary,
				suites: importedPreferences.suiteLibrary.suites.map((suite) =>
					suite.id === importedSuite.id
						? { ...suite, ...(generatedAvatar ? { avatar: generatedAvatar } : {}), galleryItems: importedGalleryItems }
						: suite,
				),
			},
		}),
	};
}

async function installMissingSuiteAvatar({
	suite, bundle, registry, driver, packageInstanceId, generate,
}: {
	suite: PetSuite;
	bundle: PetSuitePackageBundle;
	registry: InstalledAssetRegistry;
	driver: AppDataAssetStoreDriver;
	packageInstanceId: string;
	generate: typeof generateSuiteAvatarImage;
}) {
	// A generated asset must still fit in a re-export of this suite.
	const assets = Object.values(bundle.assets);
	if (assets.length >= ZPET_PACKAGE_LIMITS.assetMaxCount) return;
	const source = resolveSuiteAvatarIdleSource(suite, registry);
	if (!source?.assetRef) return;
	const result = await generate(source.src).catch(() => null);
	if (!result) return;
	const payload = await readPetImageDataUrl(result.dataUrl);
	if (!payload || payload.mime !== "image/png") return;
	const packageBytes = assets.reduce((total, asset) => total + asset.size, 0);
	if (packageBytes + payload.bytes.length > ZPET_PACKAGE_LIMITS.totalAssetMaxBytes) return;

	// Keep the derived image inside the same package journal and retry identity.
	const packageAssetId = createUniquePackageAssetId("auto-avatar", bundle.manifest.assets);
	const asset = await tryInstallImportedAsset(driver, {
		packageId: packageInstanceId, packageAssetId, ...payload, originalName: "avatar.png",
	});
	if (!asset) return;
	const assetRef = { type: "user" as const, assetId: asset.assetId };
	const avatar: PetSuiteAvatar = {
		schemaVersion: 1, assetRef, source: { assetRef: source.assetRef, crop: result.crop },
	};
	const item: PetGalleryItem = {
		id: asset.assetId, assetId: asset.assetId, assetRef, suiteId: suite.id, src: asset.src,
		name: "Avatar", originalImageName: "avatar.png", userImageName: "",
	};
	return { avatar, item, asset };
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
	routeCount,
	hasPreview,
	sourceKind,
}: ImportedPetSuitePackageSummary): ImportedPetSuitePackageSummary {
	return {
		suiteName,
		assetCount,
		galleryItemCount,
		...(routeCount !== undefined ? { routeCount } : {}),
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
  const galleryItems = manifestGalleryItems.flatMap((item) => {
    const galleryItem = createImportedSuiteGalleryItemFromManifest({
      item,
      installedAssets,
      suiteId,
    });
    return galleryItem ? [galleryItem] : [];
  });
  const knownAssetIds = new Set(
    galleryItems
      .map((item) => item.assetId)
      .filter((assetId): assetId is string => typeof assetId === "string"),
  );

  // Older packages may carry a partial gallery manifest while appearance,
  // avatar or V2 materials still reference other payloads. Every installed
  // payload is a valid suite candidate, so union it into the catalog rather
  // than dropping it when the manifest contains one or more entries.
  for (const [packageAssetId, installedAsset] of Object.entries(installedAssets)) {
    if (knownAssetIds.has(installedAsset.assetId)) continue;
    const originalImageName =
      packageAssets[packageAssetId]?.path.split("/").pop() ??
      `${packageAssetId}.webp`;

    galleryItems.push({
      id: `${suiteId}-gallery-${packageAssetId}`,
      assetRef: { type: "user", assetId: installedAsset.assetId },
      name: packageAssetId,
      originalImageName,
      userImageName: "",
      src: installedAsset.src,
      assetId: installedAsset.assetId,
      suiteId,
    });
    knownAssetIds.add(installedAsset.assetId);
  }

  return galleryItems;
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
      assetRef: { type: "user", assetId: installedAsset.assetId },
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
    ...(item.assetRef?.type === "system"
      ? { assetRef: { type: "system" as const, assetId: item.assetRef.assetId } }
      : {}),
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

function rewritePackageAvatar(
	avatar: NonNullable<PetSuitePackageManifest['suite']['avatar']>,
	installedAssetIds: Record<string, string>,
) {
	const assetRef = rewritePackageAssetRef(avatar.assetRef, installedAssetIds);
	if (!assetRef) return undefined;
	if (!avatar.source) return { schemaVersion: 1 as const, assetRef };
	const sourceRef = rewritePackageAssetRef(avatar.source.assetRef, installedAssetIds);
	if (!sourceRef) return undefined;
	return {
		schemaVersion: 1 as const,
		assetRef,
		source: { assetRef: sourceRef, crop: { ...avatar.source.crop } },
	};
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

function rewritePackageActionGroupsV2(
	actionGroups: PetSuiteActionGroupsV2Portable,
	installedAssetIds: Record<string, string>,
): PetSuiteActionGroupsV2 {
	return {
		version: 2,
		groups: actionGroups.groups.map((actionGroup) => ({
			...actionGroup,
			behavior: { ...actionGroup.behavior },
			visual: {
				slotRef: actionGroup.visual.slotRef,
				materialPool: {
					...(actionGroup.visual.materialPool.coverMaterialId
						? { coverMaterialId: actionGroup.visual.materialPool.coverMaterialId }
						: {}),
					materials: actionGroup.visual.materialPool.materials.flatMap((material) => {
						const assetRef = rewritePackageAssetRef(material.assetRef, installedAssetIds);
						return assetRef
							? [{
									id: material.id,
									assetRef,
									enabled: material.enabled,
									...(material.label ? { label: material.label } : {}),
									...(typeof material.weight === "number" ? { weight: material.weight } : {}),
									...(material.tags ? { tags: [...material.tags] } : {}),
								}]
							: [];
					}),
				},
			},
		})),
	};
}

function isSafePackageId(packageId: string): boolean {
	return /^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(packageId);
}

function createImportedPackageInstanceId(): string {
	const timestamp = Math.max(0, Math.floor(Date.now()));
	const random = Math.random().toString(36).slice(2, 10);
	return `imported-${timestamp}-${random || "zpet"}`;
}
