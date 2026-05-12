import {
	type AiCredentialStore,
	createPersistentAiCredentialStore,
} from "../ai/ai-credential-store";
import { createTauriLocalFileAiCredentialPersistence } from "../ai/ai-tauri-credential-persistence";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import { mountPetConsoleApp } from "../console/app";
import { resolveWithBootstrapTimeout } from "./bootstrap-timeout";

export interface MountDefaultPetConsoleAppOptions {
	appearance: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetRegistry: InstalledAssetRegistry;
}

export async function mountDefaultPetConsoleApp(
	root: HTMLElement,
	options: MountDefaultPetConsoleAppOptions,
): Promise<void> {
	let aiCredentialStore: AiCredentialStore | undefined;

	try {
		aiCredentialStore = await resolveWithBootstrapTimeout(
			createPersistentAiCredentialStore(
				createTauriLocalFileAiCredentialPersistence(),
			),
			undefined,
		);
	} catch {
		aiCredentialStore = undefined;
	}

	await mountPetConsoleApp(root, {
		appearance: options.appearance,
		bundledGalleryItems: options.bundledGalleryItems,
		installedAssetRegistry: options.installedAssetRegistry,
		aiCredentialStore,
	});
}
