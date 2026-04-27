import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

export interface OpenPetSuitePackageArchiveResult {
	path: string;
	bytes: Uint8Array;
	packageId: string;
}

export interface OpenPetSuitePackageArchiveOptions {
	now?: () => number;
}

export async function openPetSuitePackageArchive(
	options: OpenPetSuitePackageArchiveOptions = {},
): Promise<OpenPetSuitePackageArchiveResult | null> {
	const path = await open({
		multiple: false,
		filters: [{ name: "z-pet suite", extensions: ["zpet"] }],
	});

	if (typeof path !== "string") {
		return null;
	}

	const bytes = normalizeTauriPackageBytes(
		await invoke<ArrayBuffer | number[]>("read_suite_package_file", { path }),
	);

	if (bytes.byteLength === 0) {
		return null;
	}

	return {
		path,
		bytes,
		packageId: createImportedSuitePackageId(path, (options.now ?? Date.now)()),
	};
}

export function createImportedSuitePackageId(path: string, timestamp: number): string {
	const fileName = path.split(/[\\/]/u).pop() ?? "suite";
	const stem = fileName.replace(/\.zpet$/iu, "");
	const safeStem = stem
		.toLowerCase()
		.replace(/[^a-z0-9._~-]+/gu, "-")
		.replace(/^-+|-+$/gu, "")
		.slice(0, 48);

	const fallbackStem = fileName.toLowerCase().endsWith(".zpet") ? "zpet" : "suite";

	return `imported-${Math.max(0, Math.floor(timestamp))}-${safeStem || fallbackStem}`;
}

function normalizeTauriPackageBytes(bytes: ArrayBuffer | number[]): Uint8Array {
	return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
}
