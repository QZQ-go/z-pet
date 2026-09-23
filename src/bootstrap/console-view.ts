import { BUNDLED_SYSTEM_GALLERY_ITEMS } from "../asset-store/pet-bundled-assets";
import { mountDefaultPetConsoleApp } from "./console-app";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import type { BundledSuiteImportPreferencesPort } from "../suite/bundled-suite-import-preferences-port";

async function createBundledSuiteImportPort(): Promise<BundledSuiteImportPreferencesPort | undefined> {
	const bootstrap = await bootstrapPetPreferences();

	if (bootstrap.status !== "ready") {
		console.warn(`内置套组导入跳过：偏好存储不可用（${bootstrap.status}）。`);
		return undefined;
	}

	const { service, operations } = bootstrap;

	return {
		getCurrent: () => service.getSnapshot() ?? createDefaultPetPreferences(),
		commit: (next) => operations.replacePreferences(next),
	};
}

async function runBundledSuiteImportFromUrl(params: URLSearchParams): Promise<void> {
	if (params.get("dryRunGanyuSuite") === "1" || params.get("importGanyuSuite") === "1") {
		const { runGanyuSuiteImport } = await import("../suite/pet-ganyu-suite-import");
		const preferences = await createBundledSuiteImportPort();
		if (!preferences) return;
		const summary = await runGanyuSuiteImport({
			preferences,
			dryRun: params.get("dryRunGanyuSuite") === "1",
			activate: params.get("activateGanyuSuite") === "1",
		});
		console.info(summary);
	}

	if (params.get("dryRunFireflySuite") === "1" || params.get("importFireflySuite") === "1") {
		const { runFireflySuiteImport } = await import("../suite/pet-firefly-suite-import");
		const preferences = await createBundledSuiteImportPort();
		if (!preferences) return;
		const summary = await runFireflySuiteImport({
			preferences,
			dryRun: params.get("dryRunFireflySuite") === "1",
			activate: params.get("activateFireflySuite") === "1",
		});
		console.info(summary);
	}
}

export async function mountConsoleView(root: HTMLElement): Promise<void> {
	const context = await createDefaultPetBootstrapContext();

	// URL 内置套组导入先落 canonical，控制台挂载时直接读取最新状态。
	await runBundledSuiteImportFromUrl(new URL(window.location.href).searchParams);

	await mountDefaultPetConsoleApp(root, {
		appearance: context.appearance,
		bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
		installedAssetStoreIndex: context.installedAssetStoreIndex,
		installedAssetRegistry: context.installedAssetRegistry,
		appDataAssetStoreDriver: context.appDataAssetStoreDriver,
	});
}
