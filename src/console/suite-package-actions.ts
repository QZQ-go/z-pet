import type { PetPreferences } from "../state/pet-preferences";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import {
	createPortablePetAiPersona,
	type PetAiPersona,
} from "../ai/pet-ai-persona";
import type {
	ImportedPetSuitePackageSummary,
	ImportPetSuitePackageArchiveFailureReason,
} from "../suite/pet-suite-package-import";
import type { LocalDiagnosticPayload } from "../diagnostics/local-diagnostics";
import type { PetKnowledgeSkill } from "../ai/pet-knowledge-skill";
import { exportActivePetSuitePackageArchive } from "../suite/pet-suite-package-export";
import {
	diagnosePetSuitePackageBundleEntriesFailureReason,
	importPetSuitePackageArchiveWithResult,
	importPetSuitePackageBundleWithResult,
	type ImportPetSuitePackageBundleOptions,
} from "../suite/pet-suite-package-import";
import { openPetSuitePackageArchiveWithResult } from "../suite/pet-suite-package-open";
import { openPetSuitePackageDirectoryWithResult } from "../suite/pet-suite-package-open-directory";
import { parsePetSuitePackageArchive } from "../suite/pet-suite-package-archive";
import type { PetSuitePackageBundle } from "../suite/pet-suite-package-bundle";
import type { PetSuitePackageAssetMime } from "../suite/pet-suite-package-manifest";
import {
	createPetSuitePackageBundleFromEntries,
	type PetSuitePackageSourceEntries,
} from "../suite/pet-suite-package-source";
import { savePetSuitePackageArchive } from "../suite/pet-suite-package-save";
import { createTauriAppDataAssetStoreDriver } from "../asset-store/pet-tauri-app-data-asset-store";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";

export type PetSuitePackageExportResult =
	| { status: "saved"; path: string }
	| { status: "cancelled" }
	| { status: "failed" };

export type PetSuitePackageImportFailureReason =
	| "open-failed"
	| "archive-invalid"
	| "required-appearance-missing"
	| "legacy-package-version"
	| "missing-action-routes"
	| "invalid-action-routes"
	| "invalid-action-templates"
	| "invalid-manifest";

export interface PetSuitePackageExporter {
	exportSuite(
		preferences: PetPreferences,
		suiteId: string,
	): Promise<PetSuitePackageExportResult>;
}

export type PetSuitePackageImportResult =
	| {
			status: "imported";
			importedSuiteId?: string;
			preferences: PetPreferences;
			summary?: ImportedPetSuitePackageSummary;
	  }
	| { status: "cancelled" }
	| {
			status: "failed";
			reason?: PetSuitePackageImportFailureReason;
	  };

export interface OpenedPetSuitePackageReview {
	packageId: string;
	bytes?: Uint8Array;
	entries?: PetSuitePackageSourceEntries;
	summary: ImportedPetSuitePackageSummary & {
		packageName?: string;
		packageId?: string;
		author?: string;
		version?: string;
	};
	// Sanitized package persona without the private memory summary, shown for review before enabling.
	persona?: PetAiPersona;
	// Sanitized package lore skill shown for review (source / spoiler policy / length) before enabling.
	knowledgeSkill?: PetKnowledgeSkill;
	preview?: {
		kind: "package-preview" | "asset-fallback";
		mime: PetSuitePackageAssetMime;
		bytes: Uint8Array;
		size: number;
		assetId?: string;
	};
}

export type PetSuitePackageOpenForReviewResult =
	| {
			status: "opened";
			package: OpenedPetSuitePackageReview;
	  }
	| { status: "cancelled" }
	| {
			status: "failed";
			reason?: PetSuitePackageImportFailureReason;
	  };

export interface OpenedPetSuitePackageArchive {
	packageId: string;
	bytes: Uint8Array;
	sourceKind?: "zpet" | "zip";
}

export interface OpenedPetSuitePackageDirectory {
	packageId: string;
	entries: PetSuitePackageSourceEntries;
}

export interface PetSuitePackageImportContext {
	refreshPreferences?: () => Promise<PetPreferences>;
	requiredAppearanceSlots?: readonly PetVisualSlot[];
	// Only the reviewed import flow sets this after the user inspects and enables the package persona.
	trustImportedPersona?: boolean;
	// Only the reviewed import flow sets this after the user inspects and enables the package lore.
	trustImportedKnowledgeSkill?: boolean;
}

export interface PetSuitePackageImporter {
	importSuitePackage(
		preferences: PetPreferences,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult>;
	importSuitePackageDirectory?(
		preferences: PetPreferences,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult>;
	openSuitePackageForReview?(
		context?: Pick<PetSuitePackageImportContext, "requiredAppearanceSlots">,
	): Promise<PetSuitePackageOpenForReviewResult>;
	openSuitePackageDirectoryForReview?(
		context?: Pick<PetSuitePackageImportContext, "requiredAppearanceSlots">,
	): Promise<PetSuitePackageOpenForReviewResult>;
	importOpenedSuitePackage?(
		preferences: PetPreferences,
		openedPackage: OpenedPetSuitePackageReview,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult>;
}

export function createDefaultSuitePackageExporter(): PetSuitePackageExporter {
	const driver = createTauriAppDataAssetStoreDriver();

	return {
		async exportSuite(preferences, suiteId) {
			const suite = preferences.suiteLibrary.suites.find(
				(candidate) => candidate.id === suiteId,
			);
			if (!suite) {
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-export-failed",
					severity: "warn",
					message: "failed to create pet suite package archive",
					payload: {
						suiteId,
					},
				});
				return { status: "failed" };
			}

			const archiveBytes = await exportActivePetSuitePackageArchive(
				preferences,
				driver,
				suiteId,
			);
			if (!archiveBytes) {
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-export-failed",
					severity: "warn",
					message: "failed to create pet suite package archive",
					payload: {
						suiteId,
					},
				});
				return { status: "failed" };
			}

			const savedPath = await savePetSuitePackageArchive(
				archiveBytes,
				`${sanitizeSuitePackageFileName(suite.name)}.zpet`,
			);

			if (!savedPath) {
				recordRendererDiagnostic({
					surface: "console",
					category: "suite-package-export-cancelled",
					severity: "info",
					message: "pet suite package export save was cancelled",
					payload: {
						suiteId,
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
			const openedPackage = await openPetSuitePackageArchiveForImport();

			if (openedPackage.status !== "opened") {
				return openedPackage;
			}

			return importOpenedPetSuitePackageArchiveForImport(
				preferences,
				openedPackage,
				context,
			);
		},

		async importSuitePackageDirectory(preferences, context) {
			const openedPackage = await openPetSuitePackageDirectoryEntriesForImport();

			if (openedPackage.status !== "opened") {
				return openedPackage;
			}

			return importOpenedPetSuitePackageDirectoryForImport(
				preferences,
				openedPackage,
				context,
			);
		},

		async openSuitePackageForReview(context) {
			return openPetSuitePackageForImport(context);
		},

		async openSuitePackageDirectoryForReview(context) {
			return openPetSuitePackageDirectoryReviewForImport(context);
		},

		async importOpenedSuitePackage(preferences, openedPackage, context) {
			return importOpenedPetSuitePackageForImport(preferences, openedPackage, context);
		},
	};

	async function openPetSuitePackageArchiveForImport(): Promise<
		| {
				status: "opened";
				packageId: string;
				bytes: Uint8Array;
				sourceKind: "zpet" | "zip";
		  }
		| { status: "cancelled" }
		| {
				status: "failed";
				reason?: PetSuitePackageImportFailureReason;
		  }
	> {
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

		return {
			status: "opened",
			packageId: openedPackage.packageId,
			bytes: openedPackage.bytes,
			sourceKind: openedPackage.sourceKind,
		};
	}

	async function openPetSuitePackageDirectoryEntriesForImport(): Promise<
		| {
				status: "opened";
				packageId: string;
				entries: PetSuitePackageSourceEntries;
		  }
		| { status: "cancelled" }
		| {
				status: "failed";
				reason?: PetSuitePackageImportFailureReason;
		  }
	> {
		const openedPackage = await openPetSuitePackageDirectoryWithResult();
		if (openedPackage.status === "cancelled") {
			recordRendererDiagnostic({
				surface: "console",
				category: "suite-package-import-cancelled",
				severity: "info",
				message: "pet suite package directory import open was cancelled",
			});
			return { status: "cancelled" };
		}

		if (openedPackage.status === "failed") {
			recordRendererDiagnostic({
				surface: "console",
				category: "suite-package-import-open-failed",
				severity: "warn",
				message: "failed to open pet suite package directory",
				payload: {
					packageId: openedPackage.packageId,
					reason: openedPackage.reason,
				},
			});
			return { status: "failed", reason: "open-failed" };
		}

		return {
			status: "opened",
			packageId: openedPackage.packageId,
			entries: openedPackage.entries,
		};
	}

	async function openPetSuitePackageForImport(
		context?: Pick<PetSuitePackageImportContext, "requiredAppearanceSlots">,
	): Promise<PetSuitePackageOpenForReviewResult> {
		const openedPackage = await openPetSuitePackageArchiveForImport();

		if (openedPackage.status !== "opened") {
			return openedPackage;
		}

		return createOpenedPetSuitePackageReviewFromArchive(openedPackage, context);
	}

	async function openPetSuitePackageDirectoryReviewForImport(
		context?: Pick<PetSuitePackageImportContext, "requiredAppearanceSlots">,
	): Promise<PetSuitePackageOpenForReviewResult> {
		const openedPackage = await openPetSuitePackageDirectoryEntriesForImport();

		if (openedPackage.status !== "opened") {
			return openedPackage;
		}

		return createOpenedPetSuitePackageReviewFromEntries(openedPackage, context);
	}

	async function importOpenedPetSuitePackageForImport(
		preferences: PetPreferences,
		openedPackage: OpenedPetSuitePackageReview,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult> {
		if (openedPackage.entries) {
			return importOpenedPetSuitePackageDirectoryForImport(
				preferences,
				{
					packageId: openedPackage.packageId,
					entries: openedPackage.entries,
				},
				context,
			);
		}

		if (!openedPackage.bytes) {
			return { status: "failed", reason: "archive-invalid" };
		}

		return importOpenedPetSuitePackageArchiveForImport(
			preferences,
			{
				packageId: openedPackage.packageId,
				bytes: openedPackage.bytes,
				sourceKind: openedPackage.summary.sourceKind === "zip" ? "zip" : "zpet",
			},
			context,
		);
	}

	async function importOpenedPetSuitePackageArchiveForImport(
		preferences: PetPreferences,
		openedPackage: OpenedPetSuitePackageArchive,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult> {
		const latestPreferences = (await context?.refreshPreferences?.()) ?? preferences;
		const importResult = await importPetSuitePackageArchiveWithResult(
			latestPreferences,
			openedPackage.bytes,
			driver,
			{
				requiredAppearanceSlots: context?.requiredAppearanceSlots,
				createPackageInstanceId: () => createImportedSuitePackageInstanceId(),
				sourceKind: openedPackage.sourceKind,
				trustImportedPersona: context?.trustImportedPersona,
				trustImportedKnowledgeSkill: context?.trustImportedKnowledgeSkill,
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

			return importResult.status === "failed"
				? {
						status: "failed",
						reason: resolvePackageImportFailureReason(importResult.reason),
					}
				: importResult;
	}

	async function importOpenedPetSuitePackageDirectoryForImport(
		preferences: PetPreferences,
		openedPackage: OpenedPetSuitePackageDirectory,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult> {
		const latestPreferences = (await context?.refreshPreferences?.()) ?? preferences;
		const bundle = createPetSuitePackageBundleFromEntries(openedPackage.entries);
		if (!bundle) {
			const reason = resolvePackageImportFailureReason(
				diagnosePetSuitePackageBundleEntriesFailureReason(openedPackage.entries),
			);
			recordRendererDiagnostic({
				surface: "console",
				category: "suite-package-import-failed",
				severity: "warn",
				message: "failed to inspect pet suite package directory",
				payload: {
					packageId: openedPackage.packageId,
					reason,
				},
			});
			return { status: "failed", reason };
		}

		const importResult = await importPetSuitePackageBundleWithResult(
			latestPreferences,
			bundle,
			driver,
			{
				requiredAppearanceSlots: context?.requiredAppearanceSlots,
				createPackageInstanceId: () => createImportedSuitePackageInstanceId(),
				sourceKind: "directory",
				trustImportedPersona: context?.trustImportedPersona,
				trustImportedKnowledgeSkill: context?.trustImportedKnowledgeSkill,
			},
		);

		if (importResult.status === "failed") {
			const reason = resolvePackageImportFailureReason(importResult.reason);
			recordRendererDiagnostic({
				surface: "console",
				category: "suite-package-import-failed",
				severity: "warn",
				message: "failed to import pet suite package directory",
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

		return importResult.status === "failed"
			? {
					status: "failed",
					reason: resolvePackageImportFailureReason(importResult.reason),
				}
			: importResult;
	}
}

export async function createOpenedPetSuitePackageReviewFromArchive(
	openedPackage: OpenedPetSuitePackageArchive,
	context?: Pick<PetSuitePackageImportContext, "requiredAppearanceSlots">,
): Promise<PetSuitePackageOpenForReviewResult> {
	const bundle = await parsePetSuitePackageArchive(openedPackage.bytes);
	if (!bundle) {
		recordRendererDiagnostic({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "failed to inspect pet suite package archive",
			payload: {
				packageId: openedPackage.packageId,
				reason: "archive-invalid",
			},
		});
		return { status: "failed", reason: "archive-invalid" };
	}

	if (!hasRequiredPackageAppearanceSlots(bundle, context?.requiredAppearanceSlots)) {
		recordRendererDiagnostic({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "failed to inspect pet suite package archive",
			payload: {
				packageId: openedPackage.packageId,
				reason: "required-appearance-missing",
			},
		});
		return { status: "failed", reason: "required-appearance-missing" };
	}

	return createOpenedPetSuitePackageReviewFromBundle({
		bundle,
		openedPackage,
		payload: { bytes: openedPackage.bytes },
		sourceKind: openedPackage.sourceKind,
	});
}

export function createOpenedPetSuitePackageReviewFromEntries(
	openedPackage: OpenedPetSuitePackageDirectory,
	context?: Pick<PetSuitePackageImportContext, "requiredAppearanceSlots">,
): PetSuitePackageOpenForReviewResult {
	const bundle = createPetSuitePackageBundleFromEntries(openedPackage.entries);
	if (!bundle) {
		recordRendererDiagnostic({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "failed to inspect pet suite package directory",
			payload: {
				packageId: openedPackage.packageId,
				reason: "archive-invalid",
			},
		});
		return { status: "failed", reason: "archive-invalid" };
	}

	if (!hasRequiredPackageAppearanceSlots(bundle, context?.requiredAppearanceSlots)) {
		recordRendererDiagnostic({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "failed to inspect pet suite package directory",
			payload: {
				packageId: openedPackage.packageId,
				reason: "required-appearance-missing",
			},
		});
		return { status: "failed", reason: "required-appearance-missing" };
	}

	return createOpenedPetSuitePackageReviewFromBundle({
		bundle,
		openedPackage,
		payload: { entries: openedPackage.entries },
		sourceKind: "directory",
	});
}

function createOpenedPetSuitePackageReviewFromBundle({
	bundle,
	openedPackage,
	payload,
	sourceKind,
}: {
	bundle: PetSuitePackageBundle;
	openedPackage: { packageId: string };
	payload: { bytes: Uint8Array } | { entries: PetSuitePackageSourceEntries };
	sourceKind?: ImportPetSuitePackageBundleOptions["sourceKind"];
}): PetSuitePackageOpenForReviewResult {
	const preview = resolveSuitePackageReviewPreview(bundle);
	const persona = bundle.manifest.suite.aiPersona
		? createPortablePetAiPersona(bundle.manifest.suite.aiPersona)
		: undefined;
	const knowledgeSkill = bundle.manifest.suite.knowledgeSkill;

	return {
		status: "opened",
		package: {
			packageId: openedPackage.packageId,
			...payload,
			summary: {
				sourceKind,
				packageName: bundle.manifest.metadata.name,
				packageId: bundle.manifest.metadata.id,
				author: bundle.manifest.metadata.author,
				version: bundle.manifest.metadata.version,
				suiteName: bundle.manifest.suite.name,
				assetCount: Object.keys(bundle.manifest.assets).length,
				galleryItemCount: bundle.manifest.suite.galleryItems.length > 0
					? bundle.manifest.suite.galleryItems.length
					: Object.keys(bundle.manifest.assets).length,
				routeCount: bundle.manifest.suite.actionRoutes.routes.length,
				hasPreview: Boolean(bundle.preview),
			},
			...(persona
				? {
						persona,
					}
				: {}),
			...(knowledgeSkill
				? {
						knowledgeSkill,
					}
				: {}),
			...(preview
				? {
						preview,
					}
				: {}),
		},
	};
}

function resolveSuitePackageReviewPreview(
	bundle: PetSuitePackageBundle,
): OpenedPetSuitePackageReview["preview"] | undefined {
	if (bundle.preview) {
		return {
			kind: "package-preview",
			mime: bundle.preview.mime,
			bytes: bundle.preview.bytes,
			size: bundle.preview.size,
		};
	}

	const [assetId, asset] = Object.entries(bundle.assets)[0] ?? [];
	if (!assetId || !asset) {
		return undefined;
	}

	return {
		kind: "asset-fallback",
		mime: asset.mime,
		bytes: asset.bytes,
		size: asset.size,
		assetId,
	};
}

function hasRequiredPackageAppearanceSlots(
	bundle: PetSuitePackageBundle,
	requiredAppearanceSlots: readonly PetVisualSlot[] | undefined,
): boolean {
	return !requiredAppearanceSlots || requiredAppearanceSlots.every(
		(slot) => bundle.manifest.suite.appearanceRefs[slot]?.type === "package",
	);
}

function resolvePackageImportFailureReason(
	reason: ImportPetSuitePackageArchiveFailureReason | undefined,
): Exclude<PetSuitePackageImportFailureReason, "open-failed"> {
	return reason ?? "archive-invalid";
}

function createImportedSuitePackageInstanceId(): string {
	const timestamp = Math.max(0, Math.floor(Date.now()));
	const random = Math.random().toString(36).slice(2, 10);
	return `imported-${timestamp}-${random || "zpet"}`;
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
					...(summary.routeCount !== undefined
						? { routeCount: summary.routeCount }
						: {}),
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
