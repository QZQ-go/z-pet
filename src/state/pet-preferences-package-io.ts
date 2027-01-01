import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import type { PetSuitePackageBundle } from "../suite/pet-suite-package-bundle";
import {
	exportPetSuitePackageArchive,
	type PetSuitePackageExportDriver,
} from "../suite/pet-suite-package-export";
import {
	stagePetSuitePackageArchive,
	stagePetSuitePackageBundle,
	type ImportedPetSuitePackageSummary,
	type PreparePetSuitePackageImport,
	type StagedPetSuitePackageImport,
	type StagePetSuitePackageOptions,
} from "../suite/pet-suite-package-import";
import { sanitizePetPreferences, sanitizeSuitePackageReplacementPreferences } from "./pet-preferences-migration";
import {
	exportActivePetSuitePackage,
	exportPetSuitePackageById,
	importPetSuitePackage,
	validatePetSuiteImportTarget,
} from "./pet-preferences-suite-package";
import type { ImportPetSuitePackageOptions, PetPreferences } from "./pet-preferences-types";

export type ImportPetSuitePackageBundleOptions = StagePetSuitePackageOptions
	& Omit<ImportPetSuitePackageOptions, "installedAssetRegistry">;

export type ImportPetSuitePackageBundleResult =
	| {
			status: "imported";
			importedSuiteId: string;
			preferences: PetPreferences;
			summary: ImportedPetSuitePackageSummary;
	  }
	| Extract<StagedPetSuitePackageImport<PetPreferences>, { status: "failed" }>;

export async function exportActivePetSuitePackageArchive(
	preferences: PetPreferences,
	driver: PetSuitePackageExportDriver,
	suiteId?: string,
): Promise<Uint8Array | null> {
	const suitePackage = suiteId
		? exportPetSuitePackageById(preferences, suiteId)
		: exportActivePetSuitePackage(preferences);
	if (!suitePackage) return null;

	const sourceSuite = preferences.suiteLibrary.suites.find(
		(suite) => suite.id === (suiteId ?? preferences.suiteLibrary.activeSuiteId),
	);
	return exportPetSuitePackageArchive(suitePackage, driver, sourceSuite);
}

export async function importPetSuitePackageArchive(
	preferences: PetPreferences,
	archiveBytes: Uint8Array,
	driver: AppDataAssetStoreDriver,
	options: ImportPetSuitePackageBundleOptions,
): Promise<PetPreferences | null> {
	const result = await importPetSuitePackageArchiveWithResult(preferences, archiveBytes, driver, options);
	return result.status === "failed" ? null : result.preferences;
}

export async function importPetSuitePackageArchiveWithResult(
	preferences: PetPreferences,
	archiveBytes: Uint8Array,
	driver: AppDataAssetStoreDriver,
	options: ImportPetSuitePackageBundleOptions,
): Promise<ImportPetSuitePackageBundleResult> {
	const reason = validatePetSuiteImportTarget(preferences, options);
	if (reason) return { status: "failed", reason };
	const result = await stagePetSuitePackageArchive(
		archiveBytes, driver, options, prepareImport(preferences, options),
	);
	return applyStagedImport(result, Boolean(options.replaceSuiteId));
}

export async function importPetSuitePackageBundleWithResult(
	preferences: PetPreferences,
	bundle: PetSuitePackageBundle,
	driver: AppDataAssetStoreDriver,
	options: ImportPetSuitePackageBundleOptions,
): Promise<ImportPetSuitePackageBundleResult> {
	const reason = validatePetSuiteImportTarget(preferences, options);
	if (reason) return { status: "failed", reason };
	const result = await stagePetSuitePackageBundle(
		bundle, driver, options, prepareImport(preferences, options),
	);
	return applyStagedImport(result, Boolean(options.replaceSuiteId));
}

function prepareImport(
	preferences: PetPreferences,
	options: ImportPetSuitePackageBundleOptions,
): PreparePetSuitePackageImport<PetPreferences> {
	return (suitePackage, registry) => {
		const importedPreferences = importPetSuitePackage(preferences, suitePackage, {
			installedAssetRegistry: registry,
			trustImportedPersona: options.trustImportedPersona,
			trustImportedKnowledgeSkill: options.trustImportedKnowledgeSkill,
			...(options.suiteId ? { suiteId: options.suiteId } : {}),
			...(options.replaceSuiteId ? { replaceSuiteId: options.replaceSuiteId } : {}),
		});
		if (!importedPreferences) return null;

		const suites = importedPreferences.suiteLibrary.suites;
		const importedId = options.replaceSuiteId ?? suites[suites.length - 1]?.id;
		const suite = suites.find((candidate) => candidate.id === importedId);
		return suite ? { suite, context: importedPreferences } : null;
	};
}

function applyStagedImport(
	result: StagedPetSuitePackageImport<PetPreferences>,
	isReplacement: boolean,
): ImportPetSuitePackageBundleResult {
	if (result.status === "failed") return result;

	const { suite, context, installedAssetRegistry, summary } = result;
	const preferences = {
		...context,
		suiteLibrary: {
			...context.suiteLibrary,
			suites: context.suiteLibrary.suites.map((candidate) =>
				candidate.id === suite.id ? suite : candidate,
			),
		},
	};
	return {
		status: "imported",
		importedSuiteId: suite.id,
		summary,
		preferences: isReplacement
			? sanitizeSuitePackageReplacementPreferences(preferences, installedAssetRegistry)
			: sanitizePetPreferences({ ...preferences, installedAssetRegistry }),
	};
}
