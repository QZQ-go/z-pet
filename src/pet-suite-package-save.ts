import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";

export async function savePetSuitePackageArchive(
	bytes: Uint8Array,
	fileName: string,
): Promise<string | null> {
	const path = await save({
		defaultPath: fileName,
		filters: [{ name: "z-pet suite", extensions: ["zpet"] }],
	});

	if (!path) {
		return null;
	}

	await invoke("write_suite_package_file", {
		path,
		bytes: Array.from(bytes),
	});

	return path;
}
