import {
	loadAppDataAssetStoreIndex,
} from "../asset-store/pet-app-data-asset-store";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import {
	buildInstalledUserAssetRegistry,
	resolveInstalledUserAssetPath,
} from "../asset-store/pet-installed-asset-store";
import {
	createTauriAppDataAssetStoreDriver,
	type TauriAppDataAssetStoreDriver,
} from "../asset-store/pet-tauri-app-data-asset-store";
import { resolveWithBootstrapTimeout } from "./bootstrap-timeout";

export interface DefaultPetBootstrapContext {
	appearance: ReturnType<typeof createDefaultPetAppearanceConfig>;
	appDataAssetStoreDriver: TauriAppDataAssetStoreDriver;
	installedAssetRegistry: InstalledAssetRegistry;
}

async function loadInstalledAssetRegistry(
	driver: TauriAppDataAssetStoreDriver,
): Promise<InstalledAssetRegistry> {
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
				} catch {
					// Ignore individual stale asset entries; unresolved refs fall back below.
				}
			}),
		);

		return buildInstalledUserAssetRegistry(index, {
			resolveAssetSrc: (asset) => runtimeSrcByAssetId.get(asset.assetId),
		});
	} catch {
		return {};
	}
}

export async function createDefaultPetBootstrapContext(): Promise<DefaultPetBootstrapContext> {
	const appearance = createDefaultPetAppearanceConfig({
		...DEFAULT_BUNDLED_PET_ASSET_SOURCES,
	});
	const appDataAssetStoreDriver = createTauriAppDataAssetStoreDriver();
	const installedAssetRegistry = await resolveWithBootstrapTimeout(
		loadInstalledAssetRegistry(appDataAssetStoreDriver),
		{},
	);

	return {
		appearance,
		appDataAssetStoreDriver,
		installedAssetRegistry,
	};
}
