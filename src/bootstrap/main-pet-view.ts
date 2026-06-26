import {
	persistAppDataAssetTransparentBounds,
} from "../asset-store/pet-app-data-asset-store";
import { mountPetApp } from "../pet-app";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { readPerformancePowerModeOverride } from "./performance-power-mode-override";

export async function mountMainPetView(root: HTMLElement): Promise<void> {
	const [context, performancePowerModeOverride] = await Promise.all([
		createDefaultPetBootstrapContext(),
		readPerformancePowerModeOverride(),
	]);

	await mountPetApp(root, {
		appearance: context.appearance,
		installedAssetRegistry: context.installedAssetRegistry,
		performancePowerModeOverride,
		persistComputedAssetGeometry(event) {
			return persistAppDataAssetTransparentBounds(context.appDataAssetStoreDriver, {
				assetId: event.assetId,
				alphaThreshold: event.alphaThreshold,
				bounds: event.geometry.bounds,
			}).then(() => undefined);
		},
	});
}
