import {
	type AiCredentialStore,
	createPersistentAiCredentialStore,
} from "../ai/ai-credential-store";
import { createTauriAppScopedAiSettingsStore } from "../ai/ai-settings-persistence";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import { createTauriLocalFileAiCredentialPersistence } from "../ai/ai-tauri-credential-persistence";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { mountPetConsoleApp } from "../console/app";
import { resolveWithBootstrapTimeout } from "./bootstrap-timeout";

export interface MountDefaultPetConsoleAppOptions {
	appearance: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetStoreIndex: InstalledAssetStoreIndex;
	installedAssetRegistry: InstalledAssetRegistry;
	appDataAssetStoreDriver?: AppDataAssetStoreDriver;
}

export async function mountDefaultPetConsoleApp(
	root: HTMLElement,
	options: MountDefaultPetConsoleAppOptions,
): Promise<void> {
	let aiCredentialStore: AiCredentialStore | undefined;
	let aiSettingsStore: AiSettingsStore | undefined;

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

	try {
		aiSettingsStore = await resolveWithBootstrapTimeout(
			createTauriAppScopedAiSettingsStore({
				legacyStorage: window.localStorage,
			}),
			undefined,
		);
	} catch {
		aiSettingsStore = undefined;
	}

	await mountPetConsoleApp(root, {
		appearance: options.appearance,
		bundledGalleryItems: options.bundledGalleryItems,
		installedAssetStoreIndex: options.installedAssetStoreIndex,
		installedAssetRegistry: options.installedAssetRegistry,
		...(options.appDataAssetStoreDriver ? { appDataAssetStoreDriver: options.appDataAssetStoreDriver } : {}),
		aiSettingsStore,
		aiCredentialStore,
	});
}
