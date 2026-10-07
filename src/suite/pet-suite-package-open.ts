import { invokeTauriCommand } from '../shell/tauri-command-policy';
import { open } from "@tauri-apps/plugin-dialog";

export interface OpenPetSuitePackageArchiveResult {
	path: string;
	bytes: Uint8Array;
	packageId: string;
	sourceKind: "zpet" | "zip";
}

export type OpenPetSuitePackageArchiveDialogResult =
	| ({ status: "opened" } & OpenPetSuitePackageArchiveResult)
	| { status: "cancelled" }
	| {
			status: "failed";
			reason: "empty-archive" | "read-failed";
			packageId: string;
	  };

export interface OpenPetSuitePackageArchiveOptions {
	now?: () => number;
}

export async function openPetSuitePackageArchive(
	options: OpenPetSuitePackageArchiveOptions = {},
): Promise<OpenPetSuitePackageArchiveResult | null> {
	const result = await openPetSuitePackageArchiveWithResult(options);

	if (result.status !== "opened") {
		return null;
	}

	const { status: _status, ...openedPackage } = result;
	return openedPackage;
}

export async function openPetSuitePackageArchiveWithResult(
	options: OpenPetSuitePackageArchiveOptions = {},
): Promise<OpenPetSuitePackageArchiveDialogResult> {
	const path = await open({
		multiple: false,
		filters: [{ name: "z-pet package", extensions: ["zpet", "zip"] }],
	});

	if (typeof path !== "string") {
		return { status: "cancelled" };
	}

	const packageId = createImportedSuitePackageId(
		path,
		(options.now ?? Date.now)(),
	);
	let bytes: Uint8Array;

	try {
		bytes = normalizeTauriPackageBytes(
			await invokeTauriCommand<ArrayBuffer | number[]>("read_suite_package_file", { path }),
		);
	} catch {
		return { status: "failed", reason: "read-failed", packageId };
	}

	if (bytes.byteLength === 0) {
		return { status: "failed", reason: "empty-archive", packageId };
	}

	return {
		status: "opened",
		path,
		bytes,
		packageId,
		sourceKind: resolvePetSuitePackageFileSourceKind(path),
	};
}

export function createImportedSuitePackageId(path: string, timestamp: number): string {
	const fileName = path.split(/[\\/]/u).pop() ?? "suite";
	const stem = fileName.replace(/\.(?:zpet|zip)$/iu, "");
	const safeStem = stem
		.toLowerCase()
		.replace(/[^a-z0-9._~-]+/gu, "-")
		.replace(/^-+|-+$/gu, "")
		.slice(0, 48);

	const fallbackStem = /\.(?:zpet|zip)$/iu.test(fileName) ? "zpet" : "suite";

	return `imported-${Math.max(0, Math.floor(timestamp))}-${safeStem || fallbackStem}`;
}

function normalizeTauriPackageBytes(bytes: ArrayBuffer | number[]): Uint8Array {
	return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
}

function resolvePetSuitePackageFileSourceKind(path: string): "zpet" | "zip" {
	return path.toLowerCase().endsWith(".zip") ? "zip" : "zpet";
}
