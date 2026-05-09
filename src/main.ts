import "./styles.css";
import { mountPetApp } from "./pet-app";
import {
	loadAppDataAssetStoreIndex,
	persistAppDataAssetTransparentBounds,
} from "./pet-app-data-asset-store";
import { createDefaultPetAppearanceConfig } from "./pet-appearance";
import type { InstalledAssetRegistry } from "./pet-asset-registry";
import {
	BUNDLED_SYSTEM_GALLERY_ITEMS,
	DEFAULT_BUNDLED_PET_ASSET_SOURCES,
} from "./pet-bundled-assets";
import { emitPetChatActionSuggested } from "./pet-chat-action-events";
import {
	buildInstalledUserAssetRegistry,
	resolveInstalledUserAssetPath,
} from "./pet-installed-asset-store";
import { createTauriAppDataAssetStoreDriver } from "./pet-tauri-app-data-asset-store";

const app = document.querySelector<HTMLDivElement>("#app");
const VIEW_BOOTSTRAP_TIMEOUT_MS = 1500;

if (!app) {
	throw new Error("App root #app was not found");
}

async function loadInstalledAssetRegistry(
	driver: ReturnType<typeof createTauriAppDataAssetStoreDriver>,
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

void (async () => {
	const view = new URL(window.location.href).searchParams.get("view");

	if (view === "playground") {
		const { mountPetPlaygroundApp } = await import("./pet-playground-app");

		mountPetPlaygroundApp(app);
		return;
	}

	if (view === "gallery-preview") {
		const { mountPetGalleryPreviewApp } = await import("./pet-gallery-preview-app");

		mountPetGalleryPreviewApp(app);
		return;
	}

	if (view === "chat") {
		const { mountDefaultPetChatApp } = await import("./pet-chat-bootstrap");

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
	const appDataAssetStoreDriver = createTauriAppDataAssetStoreDriver();
	const installedAssetRegistry = await resolveWithBootstrapTimeout(
		loadInstalledAssetRegistry(appDataAssetStoreDriver),
		{},
	);

	if (view === "console") {
		const { mountDefaultPetConsoleApp } = await import("./pet-console-bootstrap");

		await mountDefaultPetConsoleApp(app, {
			appearance,
			bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
			installedAssetRegistry,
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
		persistComputedAssetGeometry(event) {
			return persistAppDataAssetTransparentBounds(appDataAssetStoreDriver, {
				assetId: event.assetId,
				alphaThreshold: event.alphaThreshold,
				bounds: event.geometry.bounds,
			}).then(() => undefined);
		},
	});
})();
