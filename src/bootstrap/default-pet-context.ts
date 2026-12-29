import {
	loadAppDataAssetStoreIndex,
} from "../asset-store/pet-app-data-asset-store";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import {
	DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	buildInstalledUserAssetRegistry,
	projectInstalledAssetGeometryMetadata,
	resolveInstalledUserAssetPath,
	type InstalledAssetStoreIndex,
} from "../asset-store/pet-installed-asset-store";
import {
	createTauriAppDataAssetStoreDriver,
	type TauriAppDataAssetStoreDriver,
} from "../asset-store/pet-tauri-app-data-asset-store";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import type { PetSuite } from "../suite/pet-suite-model";
import { resolveWithBootstrapTimeoutResult } from "./bootstrap-timeout";

export interface DefaultPetBootstrapContext {
	appearance: ReturnType<typeof createDefaultPetAppearanceConfig>;
	appDataAssetStoreDriver: TauriAppDataAssetStoreDriver;
	installedAssetStoreIndex: InstalledAssetStoreIndex;
	installedAssetRegistry: InstalledAssetRegistry;
	resolveSuiteAssets(suite: PetSuite, onLateResolution?: () => void | Promise<void>): Promise<boolean>;
}

interface LoadedInstalledAssets {
	index: InstalledAssetStoreIndex;
	registry: InstalledAssetRegistry;
}

async function loadInstalledAssets(
	driver: TauriAppDataAssetStoreDriver,
	resolveAll = true,
): Promise<LoadedInstalledAssets> {
	try {
		const index = await loadAppDataAssetStoreIndex(driver);
		if (!resolveAll) {
			return { index, registry: {} };
		}
		const runtimeSrcByAssetId = new Map<string, string>();

		await Promise.all(
			index.assets.map(async (asset) => {
				const assetPath = resolveInstalledUserAssetPath(asset);
				if (!assetPath) {
					return;
				}

				try {
					const absolutePath = await driver.resolveAssetFilePath(assetPath);
					runtimeSrcByAssetId.set(asset.assetId, driver.assetPathToSrc(absolutePath));
				} catch (error) {
					recordRendererDiagnostic({
						surface: "main",
						category: "asset-registry-stale-entry",
						severity: "warn",
						message: "failed to resolve installed asset entry",
						error,
						payload: {
							assetId: asset.assetId,
							mime: asset.mime,
							source: asset.source,
						},
					});
					// Ignore individual stale asset entries; unresolved refs fall back below.
				}
			}),
		);

		return {
			index,
			registry: buildInstalledUserAssetRegistry(index, {
				resolveAssetSrc: (asset) => runtimeSrcByAssetId.get(asset.assetId),
			}),
		};
	} catch (error) {
		recordRendererDiagnostic({
			surface: "main",
			category: "asset-registry-load-failed",
			severity: "warn",
			message: "failed to load installed asset registry",
			error,
		});
		return {
			index: DEFAULT_INSTALLED_ASSET_STORE_INDEX,
			registry: {},
		};
	}
}

function collectSuiteAssetIds(suite: PetSuite): Set<string> {
	const assetIds = new Set<string>();
	const addRef = (ref: { type: string; assetId: string } | null | undefined): void => {
		if (ref?.type === "user") assetIds.add(ref.assetId);
	};

	Object.values(suite.appearanceRefs).forEach(addRef);
	addRef(suite.avatar?.assetRef);
	addRef(suite.avatar?.source?.assetRef);
	// An installed clip's pages are independent of its representative image.
	for (const clip of Object.values(suite.clips ?? {})) clip.pages.forEach(addRef);
	suite.actionGroups?.forEach((group) => addRef(group.assetRef));
	suite.createdActionGroups?.forEach((group) => addRef(group.assetRef));
	suite.actionGroupMaterialPools?.forEach((pool) =>
		pool.materialRefs.forEach((material) => {
			if (material.enabled) addRef(material.assetRef);
		}),
	);
	suite.actionGroupsV2?.groups.forEach((group) =>
		group.visual.materialPool.materials.forEach((material) => {
			if (material.enabled) addRef(material.assetRef);
		}),
	);

	return assetIds;
}

export async function createDefaultPetBootstrapContext({
	appDataAssetStoreDriver = createTauriAppDataAssetStoreDriver(),
	resolveInstalledAssets = true,
}: {
	appDataAssetStoreDriver?: TauriAppDataAssetStoreDriver;
	/** Main pet startup resolves only references from its active suite. */
	resolveInstalledAssets?: boolean;
} = {}): Promise<DefaultPetBootstrapContext> {
	const appearance = createDefaultPetAppearanceConfig({
		...DEFAULT_BUNDLED_PET_ASSET_SOURCES,
	});
	const installedAssetLoad = await resolveWithBootstrapTimeoutResult(
		loadInstalledAssets(appDataAssetStoreDriver, resolveInstalledAssets),
		{
			index: DEFAULT_INSTALLED_ASSET_STORE_INDEX,
			registry: {},
		},
	);
	const installedAssets = installedAssetLoad.value;

	const installedAssetRegistry = installedAssets.registry;
	const pendingResolutions = new Map<string, Promise<void>>();
	let firstSuiteResolution = true;
	const initialIndexTimedOut = installedAssetLoad.timedOut;
	let latestIndexRequest = 0;
	async function resolveSuiteAssetsWithinTimeout(suite: PetSuite): Promise<boolean> {
		const assetIds = Array.from(collectSuiteAssetIds(suite));
		if (assetIds.length === 0) {
			firstSuiteResolution = false;
			return false;
		}

		let index = installedAssets.index;
		let entriesById = new Map(index.assets.map((asset) => [asset.assetId, asset]));
		const isFirstResolution = firstSuiteResolution;
		firstSuiteResolution = false;
		if (initialIndexTimedOut || !isFirstResolution || assetIds.some((assetId) => !entriesById.has(assetId))) {
			const requestGeneration = ++latestIndexRequest;
			try {
				const latestIndex = await loadAppDataAssetStoreIndex(appDataAssetStoreDriver);
				if (requestGeneration !== latestIndexRequest) return false;
				if (
					latestIndex.revision !== undefined
					&& index.revision !== undefined
					&& latestIndex.revision < index.revision
				) {
					return false;
				}
				index = latestIndex;
				entriesById = new Map(index.assets.map((asset) => [asset.assetId, asset]));
			} catch {
				return false;
			}
		}
		if (
			index.revision === undefined
			|| installedAssets.index.revision === undefined
			|| index.revision >= installedAssets.index.revision
		) {
			installedAssets.index = index;
		}
		const assetsToResolve = assetIds.filter((assetId) => {
			const asset = entriesById.get(assetId);
			if (!asset) return false;
			const installedEntry = installedAssetRegistry[assetId];
			return !installedEntry || JSON.stringify(installedEntry.geometryMetadata)
				!== JSON.stringify(projectInstalledAssetGeometryMetadata(asset, index.revision));
		});
		if (assetsToResolve.length === 0) return false;
		const resolveOne = (assetId: string): Promise<void> => {
			const asset = entriesById.get(assetId);
			if (!asset) return Promise.resolve();
			const assetIdentity = JSON.stringify(projectInstalledAssetGeometryMetadata(asset, index.revision));
			const pendingKey = `${assetId}:${assetIdentity}`;
			const existing = pendingResolutions.get(pendingKey);
			if (existing) return existing;
			const assetPath = resolveInstalledUserAssetPath(asset);
			if (!assetPath) return Promise.resolve();
			const resolution = appDataAssetStoreDriver.resolveAssetFilePath(assetPath)
				.then((absolutePath) => {
					const currentIndexAsset = installedAssets.index.assets.find(
						(candidate) => candidate.assetId === assetId,
					);
					if (!currentIndexAsset || JSON.stringify(
						projectInstalledAssetGeometryMetadata(currentIndexAsset, installedAssets.index.revision),
					) !== assetIdentity) {
						return;
					}
					const resolvedSrc = appDataAssetStoreDriver.assetPathToSrc(absolutePath);
					Object.assign(installedAssetRegistry, buildInstalledUserAssetRegistry(
						{ ...index, assets: [asset] },
						{ resolveAssetSrc: () => resolvedSrc },
					));
				})
				.catch((error: unknown) => {
					recordRendererDiagnostic({
						surface: "main",
						category: "asset-registry-stale-entry",
						severity: "warn",
						message: "failed to resolve installed asset entry",
						error,
						payload: { assetId: asset.assetId, mime: asset.mime, source: asset.source },
					});
				})
				.finally(() => pendingResolutions.delete(pendingKey));
			pendingResolutions.set(pendingKey, resolution);
			return resolution;
		};

		await Promise.all(assetsToResolve.map(resolveOne));
		return assetsToResolve.some((assetId) => {
			const asset = entriesById.get(assetId);
			const installedEntry = installedAssetRegistry[assetId];
			return Boolean(asset && installedEntry && JSON.stringify(installedEntry.geometryMetadata)
				=== JSON.stringify(projectInstalledAssetGeometryMetadata(asset, index.revision)));
		});
	}
	async function resolveSuiteAssets(
		suite: PetSuite,
		onLateResolution?: () => void | Promise<void>,
	): Promise<boolean> {
		const loading = resolveSuiteAssetsWithinTimeout(suite);
		const result = await resolveWithBootstrapTimeoutResult(loading, false);
		if (result.timedOut && onLateResolution) {
			void loading.then(async (assetsChanged) => {
				if (assetsChanged) await onLateResolution();
			}).catch(() => undefined);
		}
		return result.value;
	}

	return {
		appearance,
		appDataAssetStoreDriver,
		installedAssetStoreIndex: installedAssets.index,
		installedAssetRegistry,
		resolveSuiteAssets,
	};
}
