import {
	persistAppDataAssetTransparentBounds,
} from "../asset-store/pet-app-data-asset-store";
import { mountPetApp } from "../pet-app";
import { createDefaultPetBootstrapContext } from "./default-pet-context";

export async function mountMainPetView(root: HTMLElement): Promise<void> {
	const context = await createDefaultPetBootstrapContext();

	await mountPetApp(root, {
		appearance: context.appearance,
		installedAssetRegistry: context.installedAssetRegistry,
		persistComputedAssetGeometry(event) {
			return persistAppDataAssetTransparentBounds(context.appDataAssetStoreDriver, {
				assetId: event.assetId,
				alphaThreshold: event.alphaThreshold,
				bounds: event.geometry.bounds,
			}).then(() => undefined);
		},
	});
}
