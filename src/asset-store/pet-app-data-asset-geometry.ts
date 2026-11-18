import {
	findCurrentInstalledAsset,
	loadAppDataAssetStoreIndex,
	persistAppDataAssetTransparentBounds,
	type AppDataAssetStoreDriver,
} from "./pet-app-data-asset-store";
import {
	createPetAssetGeometryResolver,
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
} from "./pet-asset-geometry";
import {
	loadPetVisualGeometry,
	loadPetVisualGeometryFromBytes,
} from "./pet-geometry";
import { createInstalledAssetGeometryIdentity, type InstalledUserAssetEntry } from "./pet-installed-asset-store";
import { sha256Hex } from "./pet-sha256";

export interface PrecomputeAppDataAssetTransparentBoundsRequest {
	asset: InstalledUserAssetEntry;
	bytes: Uint8Array;
}

type GeometryStoreDriver = Pick<AppDataAssetStoreDriver, "readIndexJson" | "writeIndexJson" | "readAssetBytes">;
type LoadGeometryFromBytes = typeof loadPetVisualGeometryFromBytes;

export type PrecomputeAppDataAssetTransparentBounds = (
	driver: GeometryStoreDriver,
	request: PrecomputeAppDataAssetTransparentBoundsRequest,
) => Promise<boolean>;

export async function precomputeAppDataAssetTransparentBounds(
	driver: GeometryStoreDriver,
	{ asset, bytes }: PrecomputeAppDataAssetTransparentBoundsRequest,
	loadGeometry: LoadGeometryFromBytes = loadPetVisualGeometryFromBytes,
): Promise<boolean> {
	if (!asset.sha256) {
		return false;
	}
	const alphaThreshold = PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD;
	const geometry = await loadGeometry(bytes, asset.mime, alphaThreshold).catch(() => null);
	if (!geometry) {
		return false;
	}

	return persistAppDataAssetTransparentBounds(driver, {
		assetIdentity: createInstalledAssetGeometryIdentity(asset),
		imageSha256: asset.sha256,
		alphaThreshold,
		geometry,
	});
}

export function createAppDataAssetGeometryResolver(
	driver?: GeometryStoreDriver | null,
	loadGeometry: LoadGeometryFromBytes = loadPetVisualGeometryFromBytes,
) {
	const readAssetBytes = driver?.readAssetBytes?.bind(driver);
	return createPetAssetGeometryResolver({
		loadVisualGeometry: loadPetVisualGeometry,
		loadInstalledVisualGeometry: driver && readAssetBytes
			? async (identity, alphaThreshold) => {
				const index = await loadAppDataAssetStoreIndex(driver);
				const asset = findCurrentInstalledAsset(index, identity);
				const bytes = asset && await readAssetBytes(asset);
				if (!asset || !bytes) {
					return null;
				}

				const imageSha256 = await sha256Hex(bytes);
				if (asset.sha256 && imageSha256 && asset.sha256 !== imageSha256) {
					return null;
				}
				const geometry = await loadGeometry(bytes, asset.mime, alphaThreshold);
				if (!geometry) {
					return null;
				}
				if (imageSha256) {
					const persisted = await persistAppDataAssetTransparentBounds(driver, {
						assetIdentity: createInstalledAssetGeometryIdentity(asset, index.revision),
						imageSha256,
						alphaThreshold,
						geometry,
					});
					if (persisted) {
						return geometry;
					}
				}
				const latestIndex = await loadAppDataAssetStoreIndex(driver);
				const latestAsset = findCurrentInstalledAsset(latestIndex, identity);
				if (!latestAsset || (latestAsset.sha256 && imageSha256 !== latestAsset.sha256)) {
					return null;
				}
				if (!latestAsset.installedPath && latestIndex.revision !== index.revision) {
					const latestBytes = await readAssetBytes(latestAsset);
					if (!imageSha256 || !latestBytes || await sha256Hex(latestBytes) !== imageSha256) {
						return null;
					}
				}
				return geometry;
			}
			: undefined,
	});
}
