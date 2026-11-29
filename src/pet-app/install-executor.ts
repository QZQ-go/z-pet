import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { createTauriAppDataAssetStoreDriver } from "../asset-store/pet-tauri-app-data-asset-store";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { createTauriInstallJobClient } from "../suite/pet-install-job-client";
import {
	createPackageInstallService,
	type PackageInstallService,
} from "../suite/pet-suite-package-install-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { importPetSuitePackageBundleWithResult } from "../state/pet-preferences-package-io";
import {
	beginImportTransaction,
	finishImportTransaction,
	markImportAssetsInstalled,
	markImportPreferencesCommitted,
} from "../state/pet-preferences-imports-journal";
import { isTauriRuntime } from "./runtime-environment";

/**
 * The `main` webview is the only online writer allowed to execute install jobs
 * (ZP-2026-0153). It registers an executor epoch, drains the native queue and
 * writes the canonical commit for every submitted package.
 *
 * The pet window stays alive while the chat/console windows open and close, so
 * an accepted install is not tied to a chat turn or a visible tool window.
 */
export interface MainInstallExecutorOptions {
	preferencesService: PetPreferencesRepositoryService;
	preferencesOperations: PetPreferencesOperations;
	installedAssetRegistry?: InstalledAssetRegistry;
}

export function createMainInstallExecutorId(): string {
	const random = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
	return `main-${random}`;
}

export function startMainInstallExecutor(
	options: MainInstallExecutorOptions,
): PackageInstallService | undefined {
	if (!isTauriRuntime()) {
		return undefined;
	}

	const service = createPackageInstallService({
		client: createTauriInstallJobClient(),
		preferences: {
			getSnapshot: () => options.preferencesService.getSnapshot(),
			getRevision: () => options.preferencesService.getRevision(),
			reload: () => options.preferencesService.reload(),
		},
		installedAssetRegistry: options.installedAssetRegistry,
		executor: {
			id: createMainInstallExecutorId(),
			driver: createTauriAppDataAssetStoreDriver(),
			operations: options.preferencesOperations,
			journal: {
				begin: beginImportTransaction,
				markAssetsInstalled: markImportAssetsInstalled,
				markPreferencesCommitted: markImportPreferencesCommitted,
				finish: finishImportTransaction,
			},
			async stageImport(snapshot, bundle, driver, importOptions) {
				const result = await importPetSuitePackageBundleWithResult(snapshot, bundle, driver, importOptions);
				if (result.status === "failed") {
					return { status: "failed", reason: result.reason ?? "install-failed" };
				}
				const suite = result.preferences.suiteLibrary.suites.find((candidate) => candidate.id === importOptions.suiteId);
				return suite
					? { status: "imported", suite, summary: result.summary }
					: { status: "failed", reason: "install-failed" };
			},
			readAssetReferenceSnapshot() {
				const snapshot = options.preferencesService.getSnapshot();
				return snapshot ? JSON.stringify(snapshot) : "";
			},
		},
	});

	void service.startExecutor().catch((error: unknown) => {
		recordRendererDiagnostic({
			surface: "main",
			category: "install-executor-failed",
			severity: "warn",
			message: "install executor could not start",
			error,
		});
	});

	return service;
}
