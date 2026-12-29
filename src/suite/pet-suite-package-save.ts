import { invokeTauriCommand, tauriFileWriteOptions } from '../shell/tauri-command-policy';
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

	await invokeTauriCommand("write_suite_package_file", bytes, tauriFileWriteOptions(path));

	return path;
}
