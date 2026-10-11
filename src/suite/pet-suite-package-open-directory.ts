import { invokeTauriCommand } from '../shell/tauri-command-policy';
import { open } from "@tauri-apps/plugin-dialog";
import type { PetSuitePackageSourceEntries } from "./pet-suite-package-source";
import { createImportedSuitePackageId } from "./pet-suite-package-open";

interface TauriSuitePackageDirectoryEntry {
	path: string;
	bytes: ArrayBuffer | number[];
}

export interface OpenPetSuitePackageDirectoryResult {
	path: string;
	entries: PetSuitePackageSourceEntries;
	packageId: string;
}

export type OpenPetSuitePackageDirectoryDialogResult =
	| ({ status: "opened" } & OpenPetSuitePackageDirectoryResult)
	| { status: "cancelled" }
	| {
			status: "failed";
			reason: "empty-directory" | "read-failed";
			packageId: string;
	  };

export interface OpenPetSuitePackageDirectoryOptions {
	now?: () => number;
}

export async function openPetSuitePackageDirectoryWithResult(
	options: OpenPetSuitePackageDirectoryOptions = {},
): Promise<OpenPetSuitePackageDirectoryDialogResult> {
	const path = await open({
		multiple: false,
		directory: true,
	});

	if (typeof path !== "string") {
		return { status: "cancelled" };
	}

	const packageId = createImportedSuitePackageId(
		path,
		(options.now ?? Date.now)(),
	);

	let entries: PetSuitePackageSourceEntries;
	try {
		entries = normalizeTauriDirectoryEntries(
			await invokeTauriCommand<TauriSuitePackageDirectoryEntry[]>(
				"read_suite_package_directory",
				{ path },
			),
		);
	} catch {
		return { status: "failed", reason: "read-failed", packageId };
	}

	if (Object.keys(entries).length === 0) {
		return { status: "failed", reason: "empty-directory", packageId };
	}

	return {
		status: "opened",
		path,
		entries,
		packageId,
	};
}

function normalizeTauriDirectoryEntries(
	entries: TauriSuitePackageDirectoryEntry[],
): PetSuitePackageSourceEntries {
	return entries.reduce<PetSuitePackageSourceEntries>((normalized, entry) => {
		normalized[entry.path] = normalizeTauriPackageEntryBytes(entry.bytes);
		return normalized;
	}, {});
}

function normalizeTauriPackageEntryBytes(bytes: ArrayBuffer | number[]): Uint8Array {
	return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
}
