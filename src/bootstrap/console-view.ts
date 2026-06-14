import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import { mountDefaultPetConsoleApp } from "./console-app";
import { createDefaultPetBootstrapContext } from "./default-pet-context";

async function runBundledSuiteImportFromUrl(params: URLSearchParams): Promise<void> {
	if (params.get("dryRunGanyuSuite") === "1" || params.get("importGanyuSuite") === "1") {
		const { runGanyuSuiteImport } = await import("../suite/pet-ganyu-suite-import");
		const summary = await runGanyuSuiteImport({
			storage: window.localStorage,
			dryRun: params.get("dryRunGanyuSuite") === "1",
			activate: params.get("activateGanyuSuite") === "1",
		});
		console.info(summary);
	}

	if (params.get("dryRunFireflySuite") === "1" || params.get("importFireflySuite") === "1") {
		const { runFireflySuiteImport } = await import("../suite/pet-firefly-suite-import");
		const summary = await runFireflySuiteImport({
			storage: window.localStorage,
			dryRun: params.get("dryRunFireflySuite") === "1",
			activate: params.get("activateFireflySuite") === "1",
		});
		console.info(summary);
	}
}

export async function mountConsoleView(root: HTMLElement): Promise<void> {
	const context = await createDefaultPetBootstrapContext();

	await mountDefaultPetConsoleApp(root, {
		appearance: context.appearance,
		bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
		installedAssetStoreIndex: context.installedAssetStoreIndex,
		installedAssetRegistry: context.installedAssetRegistry,
	});

	await runBundledSuiteImportFromUrl(new URL(window.location.href).searchParams);
}
