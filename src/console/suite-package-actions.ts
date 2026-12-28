import type { PetPreferences } from "../state/pet-preferences";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import {
	createPortablePetAiPersona,
	type PetAiPersona,
} from "../ai/pet-ai-persona";
import type {
	ImportedPetSuitePackageSummary,
} from "../suite/pet-suite-package-import";
import type { PetKnowledgeSkill } from "../ai/pet-knowledge-skill";
import {
	exportActivePetSuitePackageArchive,
	type ImportPetSuitePackageBundleOptions,
} from "../state/pet-preferences-package-io";
import { openPetSuitePackageArchiveWithResult } from "../suite/pet-suite-package-open";
import { parsePetSuitePackageArchive } from "../suite/pet-suite-package-archive";
import type { PetSuitePackageBundle } from "../suite/pet-suite-package-bundle";
import type { PetSuitePackageAssetMime } from "../suite/pet-suite-package-manifest";
import { savePetSuitePackageArchive } from "../suite/pet-suite-package-save";
import { createTauriAppDataAssetStoreDriver } from "../asset-store/pet-tauri-app-data-asset-store";
import {
	createPackageInstallService,
	type PackageInstallOutcome,
	type PackageInstallService,
} from "../suite/pet-suite-package-install-service";
import {
	createTauriInstallJobClient,
	type InstallJobClient,
	isInstallJobTerminal,
	type InstallJobSummary,
} from "../suite/pet-install-job-client";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { sha256Hex } from "../asset-store/pet-sha256";

export type PetSuitePackageExportResult =
	| { status: "saved"; path: string }
	| { status: "cancelled" }
	| { status: "failed" };

export type PetSuitePackageImportFailureReason =
	| "open-failed"
	| "archive-invalid"
	| "required-appearance-missing"
	| "legacy-package-version"
	| "newer-package-version"
	| "missing-action-routes"
	| "invalid-action-routes"
	| "invalid-action-templates"
	| "invalid-speech-pose"
	| "invalid-manifest"
	| "install-queue-full"
	| "storage-failure"
	| "install-failed"
	| "invalid-extension"
	| "unsupported-file-type"
	| "payload-too-large"
	| "revision-conflict"
	| "suite-not-found"
	| "recovery-slot-unavailable"
	| "operation-identity-mismatch";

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
	| { status: "pending"; job: InstallJobSummary }
	| { status: "cancelled" }
	| {
			status: "failed";
			reason?: PetSuitePackageImportFailureReason;
			/** Accepted job identity when the commit is still in progress. */
			jobId?: string;
	  };

export interface OpenedPetSuitePackageReview {
	packageId: string;
	bytes?: Uint8Array;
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
			/** Accepted job identity when the commit is still in progress. */
			jobId?: string;
	  };

export interface OpenedPetSuitePackageArchive {
	packageId: string;
	bytes: Uint8Array;
	path?: string;
	sourceKind?: "zpet" | "zip";
}

export interface PetSuitePackageImportContext {
	refreshPreferences?: () => Promise<PetPreferences>;
	requiredAppearanceSlots?: readonly PetVisualSlot[];
}

export interface PetSuitePackageImporter {
	importSuitePackage(
		preferences: PetPreferences,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult>;
	prepareSuitePackageUpgrade?(
		preferences: PetPreferences,
		suiteId: string,
		context?: PetSuitePackageImportContext,
		): Promise<{ status: "prepared"; token: string; payloadSha256: string; summary: OpenedPetSuitePackageReview["summary"] } | { status: "cancelled" } | { status: "failed"; reason?: PetSuitePackageImportFailureReason }>;
	confirmSuitePackageUpgrade?(
		preferences: PetPreferences,
		suiteId: string,
		token: string,
		expectedRevision: number,
		expectedPayloadSha256: string,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult>;
	discardPreparedSuitePackageUpgrade?(token: string): void;
	restorePreviousSuitePackage?(
		preferences: PetPreferences,
		suiteId: string,
		expectedRevision: number,
	): Promise<PetSuitePackageImportResult>;
	/** Hatch lab: install a finished hatch task through the same app-owned job. */
	installHatchTask?(
		preferences: PetPreferences,
		taskId: string,
		context?: PetSuitePackageImportContext,
	): Promise<PetSuitePackageImportResult>;
	listActiveInstallJobs?(): Promise<InstallJobSummary[]>;
	getInstallJobStatus?(operationId: string): Promise<InstallJobSummary | null>;
	listenForInstallJobChanges?(
		listener: (event: { operationId: string; status: string }) => void,
	): Promise<() => void>;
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

/**
 * Console import entry (ZP-2026-0153 / ADR 0010).
 *
 * Selecting a package is the whole install request: the file is submitted to
 * the app-owned install job, validated and imported by the `main` executor,
 * and no review/confirmation step, preview fingerprint or second commit runs
 * in this window. The returned preferences are only a refreshed read used to
 * refresh the surface.
 */
export function createDefaultSuitePackageImporter(
	options: {
		installService?: PackageInstallService;
		client?: InstallJobClient;
	} = {},
): PetSuitePackageImporter {
	const client = options.client ?? createTauriInstallJobClient();
	let currentPreferences: PetPreferences | null = null;
	const preparedUpgrades = new Map<string, { path: string; payloadSha256: string }>();
	const installService = options.installService ?? createPackageInstallService({
		client,
		preferences: {
			getSnapshot: () => currentPreferences,
			getRevision: () => null,
			reload: async () => undefined,
		},
	});

	function createSubmitOnlyService(preferences: PetPreferences): PackageInstallService {
		currentPreferences = preferences;
		return installService;
	}

	async function submitPackage(
		input: { path: string } | { hatchTaskId: string },
		preferences: PetPreferences,
		context: PetSuitePackageImportContext | undefined,
		origin: "console" | "hatch",
	): Promise<PetSuitePackageImportResult> {
		const service = createSubmitOnlyService(preferences);
		const outcome = await service.submit(input, {
			origin,
			waitMs: 0,
			requiredAppearanceSlots: context?.requiredAppearanceSlots,
		});

		if (outcome.status === "failed") {
			recordRendererDiagnostic({
				surface: "console",
				category: "suite-package-import-failed",
				severity: "warn",
				message: "pet suite package install failed",
				payload: { reason: outcome.reason },
			});
			return {
				status: "failed",
				reason: resolvePackageImportFailureReason(outcome.reason),
			};
		}

		if (outcome.status === "pending") {
			return { status: "pending", job: outcome.job };
		}

		const refreshed = (await context?.refreshPreferences?.()) ?? preferences;
		recordRendererDiagnostic({
			surface: "console",
			category: "suite-package-imported",
			severity: "info",
			message: "pet suite package import installed a new suite",
			payload: {
				packageId: outcome.job.packageInstanceId,
				suiteName: outcome.suiteName,
				assetCount: outcome.assetCount,
			},
		});

		// The committed job result carries the suite facts but not the package
		// thumbnail, so the console reports the imported suite without claiming
		// a preview image it never received.
		return {
			status: "imported",
			importedSuiteId: outcome.suiteId,
			preferences: refreshed,
			summary: {
				suiteName: outcome.suiteName,
				assetCount: outcome.assetCount,
				galleryItemCount: outcome.assetCount,
				...(outcome.job.sourceKind !== "recovery" ? { sourceKind: outcome.job.sourceKind } : {}),
				hasPreview: false,
			},
		};
	}

	return {
		async listActiveInstallJobs() {
			if (typeof installService.list !== "function") return [];
			return (await installService.list()).filter((job) => !isInstallJobTerminal(job.status));
		},
		async getInstallJobStatus(operationId) {
			if (typeof installService.status !== "function") return null;
			const outcome = await installService.status(operationId);
			return "job" in outcome ? outcome.job ?? null : null;
		},
		async listenForInstallJobChanges(listener) {
			return client.onChanged(listener);
		},
		async prepareSuitePackageUpgrade(preferences, suiteId, context) {
			currentPreferences = preferences;
			if (!preferences.suiteLibrary.suites.some((suite) => suite.id === suiteId)) {
				return { status: "failed", reason: "suite-not-found" };
			}
			const opened = await openPetSuitePackageArchiveForImport();
			if (opened.status !== "opened") return opened;
			const review = await createOpenedPetSuitePackageReviewFromArchive(opened, context);
			if (review.status !== "opened") return review;
			if (!opened.path) return { status: "failed", reason: "open-failed" };
			const payloadSha256 = await sha256Hex(opened.bytes);
			if (!payloadSha256) return { status: "failed", reason: "open-failed" };
			preparedUpgrades.set(review.package.packageId, { path: opened.path, payloadSha256 });
			return { status: "prepared", token: review.package.packageId, payloadSha256, summary: review.package.summary };
		},
		async confirmSuitePackageUpgrade(preferences, suiteId, token, expectedRevision, expectedPayloadSha256, context) {
			currentPreferences = preferences;
			const prepared = preparedUpgrades.get(token);
			preparedUpgrades.delete(token);
			if (!prepared || prepared.payloadSha256 !== expectedPayloadSha256) return { status: "failed", reason: "operation-identity-mismatch" };
			const outcome = await installService.submit({ path: prepared.path }, {
				origin: "console",
				operationKind: "upgrade",
				suiteId,
				expectedRevision,
				expectedPayloadSha256,
				waitMs: 0,
				requiredAppearanceSlots: context?.requiredAppearanceSlots,
			});
			return packageInstallOutcomeToImportResult(outcome, preferences, context);
		},
		discardPreparedSuitePackageUpgrade(token) {
			preparedUpgrades.delete(token);
		},
		async restorePreviousSuitePackage(preferences, suiteId, expectedRevision) {
			currentPreferences = preferences;
			const outcome = await installService.submit({}, {
				origin: "console",
				operationKind: "restore",
				suiteId,
				expectedRevision,
				waitMs: 0,
			});
			return packageInstallOutcomeToImportResult(outcome, preferences);
		},
		async importSuitePackage(preferences, context) {
			const openedPackage = await openPetSuitePackageArchiveForImport();

			if (openedPackage.status !== "opened") {
				return openedPackage;
			}

			return submitPackage({ path: openedPackage.path }, preferences, context, "console");
		},
		async installHatchTask(preferences, taskId, context) {
			return submitPackage({ hatchTaskId: taskId }, preferences, context, "hatch");
		},
	};

	async function openPetSuitePackageArchiveForImport(): Promise<
		| {
				status: "opened";
				packageId: string;
				path: string;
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
			path: openedPackage.path,
			bytes: openedPackage.bytes,
			sourceKind: openedPackage.sourceKind,
		};
	}

}

async function packageInstallOutcomeToImportResult(
	outcome: PackageInstallOutcome,
	preferences: PetPreferences,
	context?: PetSuitePackageImportContext,
): Promise<PetSuitePackageImportResult> {
	if (outcome.status === "failed") {
		return { status: "failed", reason: resolvePackageImportFailureReason(outcome.reason) };
	}
	if (outcome.status === "pending") return { status: "pending", job: outcome.job };
	const refreshed = (await context?.refreshPreferences?.()) ?? preferences;
	return {
		status: "imported",
		importedSuiteId: outcome.suiteId,
		preferences: refreshed,
		summary: {
			suiteName: outcome.suiteName,
			assetCount: outcome.assetCount,
			galleryItemCount: outcome.assetCount,
			...(outcome.job.sourceKind !== "recovery" ? { sourceKind: outcome.job.sourceKind } : {}),
			hasPreview: false,
		},
	};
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

function createOpenedPetSuitePackageReviewFromBundle({
	bundle,
	openedPackage,
	payload,
	sourceKind,
}: {
	bundle: PetSuitePackageBundle;
	openedPackage: { packageId: string };
	payload: { bytes: Uint8Array };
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
	reason: string | undefined,
): Exclude<PetSuitePackageImportFailureReason, "open-failed"> {
	const known: Exclude<PetSuitePackageImportFailureReason, "open-failed">[] = [
		"archive-invalid",
		"required-appearance-missing",
		"legacy-package-version",
		"newer-package-version",
		"missing-action-routes",
		"invalid-action-routes",
		"invalid-action-templates",
		"invalid-speech-pose",
		"invalid-manifest",
		"install-queue-full",
		"storage-failure",
		"install-failed",
		"invalid-extension",
		"unsupported-file-type",
		"payload-too-large",
	];
	return known.find((candidate) => candidate === reason) ?? "archive-invalid";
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
