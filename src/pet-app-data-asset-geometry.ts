import {
	persistAppDataAssetTransparentBounds,
	type AppDataAssetStoreDriver,
} from "./pet-app-data-asset-store";
import {
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
	type LoadPetVisualGeometry,
} from "./pet-asset-geometry";
import { loadPetVisualGeometry } from "./pet-geometry";

export interface PrecomputeAppDataAssetTransparentBoundsRequest {
	assetId: string;
	src: string;
	loadVisualGeometry?: LoadPetVisualGeometry;
	alphaThreshold?: number;
}

export type PrecomputeAppDataAssetTransparentBounds = (
	driver: Pick<AppDataAssetStoreDriver, "readIndexJson" | "writeIndexJson">,
	request: PrecomputeAppDataAssetTransparentBoundsRequest,
) => Promise<boolean>;

export async function precomputeAppDataAssetTransparentBounds(
	driver: Pick<AppDataAssetStoreDriver, "readIndexJson" | "writeIndexJson">,
	request: PrecomputeAppDataAssetTransparentBoundsRequest,
): Promise<boolean> {
	const alphaThreshold =
		request.alphaThreshold ?? PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD;
	const loadGeometry = request.loadVisualGeometry ?? loadPetVisualGeometry;
	const geometry = await loadGeometry(request.src, alphaThreshold).catch(
		() => null,
	);

	if (!geometry) {
		return false;
	}

	return persistAppDataAssetTransparentBounds(driver, {
		assetId: request.assetId,
		alphaThreshold,
		bounds: geometry.bounds,
	});
}
