import {
	loadAppDataAssetStoreIndex,
} from "../asset-store/pet-app-data-asset-store";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import {
	DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	buildInstalledUserAssetRegistry,
	resolveInstalledUserAssetPath,
	type InstalledAssetStoreIndex,
} from "../asset-store/pet-installed-asset-store";
import {
	createTauriAppDataAssetStoreDriver,
	type TauriAppDataAssetStoreDriver,
} from "../asset-store/pet-tauri-app-data-asset-store";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { resolveWithBootstrapTimeout } from "./bootstrap-timeout";

export interface DefaultPetBootstrapContext {
	appearance: ReturnType<typeof createDefaultPetAppearanceConfig>;
	appDataAssetStoreDriver: TauriAppDataAssetStoreDriver;
	installedAssetStoreIndex: InstalledAssetStoreIndex;
	installedAssetRegistry: InstalledAssetRegistry;
}

interface LoadedInstalledAssets {
	index: InstalledAssetStoreIndex;
	registry: InstalledAssetRegistry;
}

async function loadInstalledAssets(
	driver: TauriAppDataAssetStoreDriver,
): Promise<LoadedInstalledAssets> {
	try {
		const index = await loadAppDataAssetStoreIndex(driver);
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

export async function createDefaultPetBootstrapContext({
	appDataAssetStoreDriver = createTauriAppDataAssetStoreDriver(),
}: {
	appDataAssetStoreDriver?: TauriAppDataAssetStoreDriver;
} = {}): Promise<DefaultPetBootstrapContext> {
	const appearance = createDefaultPetAppearanceConfig({
		...DEFAULT_BUNDLED_PET_ASSET_SOURCES,
	});
	const installedAssets = await resolveWithBootstrapTimeout(
		loadInstalledAssets(appDataAssetStoreDriver),
		{
			index: DEFAULT_INSTALLED_ASSET_STORE_INDEX,
			registry: {},
		},
	);

	return {
		appearance,
		appDataAssetStoreDriver,
		installedAssetStoreIndex: installedAssets.index,
		installedAssetRegistry: installedAssets.registry,
	};
}
