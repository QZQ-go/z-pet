import type { PetPreferences } from "../state/pet-preferences";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { ImportedPetSuitePackageSummary } from "../suite/pet-suite-package-import";
import type { LocalDiagnosticPayload } from "../diagnostics/local-diagnostics";
import { exportActivePetSuitePackageArchive } from "../suite/pet-suite-package-export";
import { importPetSuitePackageArchiveWithResult } from "../suite/pet-suite-package-import";
import { openPetSuitePackageArchiveWithResult } from "../suite/pet-suite-package-open";
import { savePetSuitePackageArchive } from "../suite/pet-suite-package-save";
import { createTauriAppDataAssetStoreDriver } from "../asset-store/pet-tauri-app-data-asset-store";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { resolveActivePetSuite } from "./panels";

export type PetSuitePackageExportResult =
	| { status: "saved"; path: string }
	| { status: "cancelled" }
	| { status: "failed" };

export type PetSuitePackageImportFailureReason =
	| "open-failed"
	| "archive-invalid"
	| "required-appearance-missing";

export interface PetSuitePackageExporter {
	exportActiveSuite(
		preferences: PetPreferences,
	): Promise<PetSuitePackageExportResult>;
}

export type PetSuitePackageImportResult =
	| {
			status: "imported";
			preferences: PetPreferences;
			summary?: ImportedPetSuitePackageSummary;
	  }
	| {
			status: "duplicate";
			preferences: PetPreferences;
			summary?: ImportedPetSuitePackageSummary;
	  }
	| { status: "cancelled" }
	| {
			status: "failed";
			reason?: PetSuitePackageImportFailureReason;
	  };

export interface PetSuitePackageImportContext {
	refreshPreferences?: () => PetPreferences;
	requiredAppearanceSlots?: readonly PetVisualSlot[];
}

export interface PetSuitePackageImporter {
	importSuitePackage(
		preferences: PetPreferences,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult>;
}

export function createDefaultSuitePackageExporter(): PetSuitePackageExporter {
	const driver = createTauriAppDataAssetStoreDriver();

	return {
		async exportActiveSuite(preferences) {
			const activeSuite = resolveActivePetSuite(preferences.suiteLibrary);
			const archiveBytes = await exportActivePetSuitePackageArchive(
				preferences,
				driver,
			);
			if (!archiveBytes) {
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-export-failed",
					severity: "warn",
					message: "failed to create pet suite package archive",
					payload: {
						suiteId: activeSuite.id,
					},
				});
				return { status: "failed" };
			}

			const savedPath = await savePetSuitePackageArchive(
				archiveBytes,
				`${sanitizeSuitePackageFileName(activeSuite.name)}.zpet`,
			);

			if (!savedPath) {
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-export-cancelled",
					severity: "info",
					message: "pet suite package export save was cancelled",
					payload: {
						suiteId: activeSuite.id,
					},
				});
			}

			return savedPath
				? { status: "saved", path: savedPath }
				: { status: "cancelled" };
		},
	};
}

export function createDefaultSuitePackageImporter(): PetSuitePackageImporter {
	const driver = createTauriAppDataAssetStoreDriver();

	return {
		async importSuitePackage(preferences, context) {
			const openedPackage = await openPetSuitePackageArchiveWithResult();
			if (openedPackage.status === "cancelled") {
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-import-cancelled",
					severity: "info",
					message: "pet suite package import open was cancelled",
				});
				return { status: "cancelled" };
			}

			if (openedPackage.status === "failed") {
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-import-open-failed",
					severity: "warn",
					message: "failed to open pet suite package archive",
					payload: {
						packageId: openedPackage.packageId,
						reason: openedPackage.reason,
					},
				});
				return { status: "failed", reason: "open-failed" };
			}

			const latestPreferences = context?.refreshPreferences?.() ?? preferences;
			const importResult = await importPetSuitePackageArchiveWithResult(
				latestPreferences,
				openedPackage.bytes,
				driver,
				{
					packageId: openedPackage.packageId,
					requiredAppearanceSlots: context?.requiredAppearanceSlots,
				},
			);

			if (importResult.status === "failed") {
				const reason = resolvePackageImportFailureReason(importResult.reason);
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-import-failed",
					severity: "warn",
					message: "failed to import pet suite package archive",
					payload: {
						packageId: openedPackage.packageId,
						reason,
					},
				});
			}

			if (importResult.status === "imported") {
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-imported",
					severity: "info",
					message: "pet suite package import installed a new suite",
					payload: createSuitePackageImportDiagnosticPayload({
						packageId: openedPackage.packageId,
						summary: importResult.summary,
					}),
				});
			}

			if (importResult.status === "duplicate") {
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-import-duplicate",
					severity: "info",
					message: "pet suite package import matched an existing imported suite",
					payload: createSuitePackageImportDiagnosticPayload({
						packageId: openedPackage.packageId,
						summary: importResult.summary,
					}),
				});
			}

			return importResult.status === "failed"
				? {
						status: "failed",
						reason: resolvePackageImportFailureReason(importResult.reason),
					}
				: importResult;
		},
	};
}

function resolvePackageImportFailureReason(
	reason: "required-appearance-missing" | undefined,
): Exclude<PetSuitePackageImportFailureReason, "open-failed"> {
	return reason ?? "archive-invalid";
}

function createSuitePackageImportDiagnosticPayload({
	packageId,
	summary,
}: {
	packageId: string;
	summary: ImportedPetSuitePackageSummary | undefined;
}): LocalDiagnosticPayload {
	return {
		packageId,
		...(summary
			? {
					suiteName: summary.suiteName,
					assetCount: summary.assetCount,
					galleryItemCount: summary.galleryItemCount,
					hasPreview: summary.hasPreview,
				}
			: {}),
	};
}

export function sanitizeSuitePackageFileName(name: string): string {
	const normalizedName = name
		.trim()
		.replace(/[\\/:*?"<>|]+/gu, "-")
		.replace(/\s+/gu, " ")
		.slice(0, 80)
		.trim();

	return normalizedName.length > 0 ? normalizedName : "z-pet-suite";
}

export function downloadSuitePackageArchive(
	bytes: Uint8Array,
	fileName: string,
): void {
	const blob = new Blob([bytes], { type: "application/octet-stream" });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = fileName;
	anchor.rel = "noopener";
	document.body.append(anchor);
	anchor.click();
	anchor.remove();
	setTimeout(() => {
		URL.revokeObjectURL(url);
	}, 0);
}
