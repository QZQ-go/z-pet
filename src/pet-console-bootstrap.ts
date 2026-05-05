import {
	type AiCredentialStore,
	createPersistentAiCredentialStore,
} from "./ai/ai-credential-store";
import { createTauriLocalFileAiCredentialPersistence } from "./ai/ai-tauri-credential-persistence";
import type { PetAppearanceConfig } from "./pet-appearance";
import type { InstalledAssetRegistry } from "./pet-asset-registry";
import type { BundledSystemGalleryItem } from "./pet-bundled-assets";
import { mountPetConsoleApp } from "./pet-console-app";

const VIEW_BOOTSTRAP_TIMEOUT_MS = 1500;

export interface MountDefaultPetConsoleAppOptions {
	appearance: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetRegistry: InstalledAssetRegistry;
}

async function resolveWithBootstrapTimeout<T>(
	load: Promise<T>,
	fallback: T,
	timeoutMs = VIEW_BOOTSTRAP_TIMEOUT_MS,
): Promise<T> {
	return new Promise<T>((resolve) => {
		let settled = false;
		const timeoutId = window.setTimeout(() => {
			if (settled) {
				return;
			}

			settled = true;
			resolve(fallback);
		}, timeoutMs);

		const settle = (value: T): void => {
			if (settled) {
				return;
			}

			settled = true;
			window.clearTimeout(timeoutId);
			resolve(value);
		};

		void load.then(settle).catch(() => {
			settle(fallback);
		});
	});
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
