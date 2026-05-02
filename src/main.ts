import "./styles.css";
import { mountPetApp } from "./pet-app";
import { loadAppDataAssetStoreIndex } from "./pet-app-data-asset-store";
import { createDefaultPetAppearanceConfig } from "./pet-appearance";
import type { InstalledAssetRegistry } from "./pet-asset-registry";
import {
	BUNDLED_SYSTEM_GALLERY_ITEMS,
	DEFAULT_BUNDLED_PET_ASSET_SOURCES,
} from "./pet-bundled-assets";
import { emitPetChatActionSuggested } from "./pet-chat-action-events";
import { mountDefaultPetChatApp } from "./pet-chat-bootstrap";
import { mountPetConsoleApp } from "./pet-console-app";
import { mountPetGalleryPreviewApp } from "./pet-gallery-preview-app";
import {
	buildInstalledUserAssetRegistry,
	resolveInstalledUserAssetPath,
} from "./pet-installed-asset-store";
import { mountPetPlaygroundApp } from "./pet-playground-app";
import { createTauriAppDataAssetStoreDriver } from "./pet-tauri-app-data-asset-store";

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
	throw new Error("App root #app was not found");
}

async function loadInstalledAssetRegistry(): Promise<InstalledAssetRegistry> {
	try {
		const driver = createTauriAppDataAssetStoreDriver();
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

void (async () => {
	const view = new URL(window.location.href).searchParams.get("view");

	if (view === "playground") {
		mountPetPlaygroundApp(app);
		return;
	}

	if (view === "gallery-preview") {
		mountPetGalleryPreviewApp(app);
		return;
	}

	if (view === "chat") {
		await mountDefaultPetChatApp(app, {
			onPetActionSuggested(event) {
				void emitPetChatActionSuggested(event).catch(() => {});
			},
		});
		return;
	}

	const appearance = createDefaultPetAppearanceConfig({
		...DEFAULT_BUNDLED_PET_ASSET_SOURCES,
	});
	const installedAssetRegistry = await loadInstalledAssetRegistry();

	if (view === "console") {
		let aiCredentialStore: Awaited<ReturnType<typeof import("./ai/ai-credential-store").createPersistentAiCredentialStore>> | undefined;

		try {
			const { createPersistentAiCredentialStore } = await import("./ai/ai-credential-store");
			const { createTauriLocalFileAiCredentialPersistence } = await import("./ai/ai-tauri-credential-persistence");

			aiCredentialStore = await createPersistentAiCredentialStore(createTauriLocalFileAiCredentialPersistence());
		} catch {
			aiCredentialStore = undefined;
		}

		await mountPetConsoleApp(app, {
			appearance,
			bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
			installedAssetRegistry,
			aiCredentialStore,
		});

		const params = new URL(window.location.href).searchParams;
		if (params.get("dryRunGanyuSuite") === "1" || params.get("importGanyuSuite") === "1") {
			const { runGanyuSuiteImport } = await import("./pet-ganyu-suite-import");
			const summary = await runGanyuSuiteImport({
				storage: window.localStorage,
				dryRun: params.get("dryRunGanyuSuite") === "1",
				activate: params.get("activateGanyuSuite") === "1",
			});
			console.info(summary);
		}
		if (params.get("dryRunFireflySuite") === "1" || params.get("importFireflySuite") === "1") {
			const { runFireflySuiteImport } = await import("./pet-firefly-suite-import");
			const summary = await runFireflySuiteImport({
				storage: window.localStorage,
				dryRun: params.get("dryRunFireflySuite") === "1",
				activate: params.get("activateFireflySuite") === "1",
			});
			console.info(summary);
		}
		return;
	}

	await mountPetApp(app, {
		appearance,
		installedAssetRegistry,
	});
})();
