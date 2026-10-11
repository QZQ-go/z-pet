import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import { mountDefaultPetConsoleApp } from "./console-app";
import { createDefaultPetBootstrapContext } from "./default-pet-context";

export async function mountConsoleView(root: HTMLElement): Promise<void> {
	const context = await createDefaultPetBootstrapContext();

	await mountDefaultPetConsoleApp(root, {
		appearance: context.appearance,
		bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
		installedAssetStoreIndex: context.installedAssetStoreIndex,
		installedAssetRegistry: context.installedAssetRegistry,
		appDataAssetStoreDriver: context.appDataAssetStoreDriver,
	});
}
