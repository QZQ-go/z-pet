import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"

export const AI_SETTINGS_FILE_MISSING = "settings-file-missing"
const AI_SETTINGS_FILE_CHANGED_EVENT = "ai-settings-file-changed"

export type AiSettingsAppStoreLike = {
	get<T>(key: string): Promise<T | undefined>
	set(key: string, value: unknown): Promise<void>
	save(): Promise<void>
	reload?(): Promise<void>
	onFileChange?(callback: () => void): Promise<() => void>
}

type SettingsFileContent = Record<string, unknown>
type SettingsFileSnapshot = SettingsFileContent | null

/** Each adapter stages edits against its own snapshot. The host owns the file and its commit. */
export function createNativeAiSettingsStore(
	readFile = () => invoke<SettingsFileSnapshot>("user_profile_read_settings"),
	writeFile = (content: SettingsFileContent, expectedContent: SettingsFileSnapshot) =>
		invoke<void>("user_profile_write_settings", { content, expectedContent }),
): AiSettingsAppStoreLike {
	let expectedContent: SettingsFileSnapshot = null
	let content: SettingsFileContent = Object.create(null)

	return {
		async get<T>(key: string) {
			return content[key] as T | undefined
		},
		async set(key, value) {
			content[key] = value
		},
		async reload() {
			const snapshot = await readFile()
			expectedContent = snapshot
			content = Object.assign(Object.create(null), snapshot)
			if (snapshot === null) throw AI_SETTINGS_FILE_MISSING
		},
		async save() {
			await writeFile(content, expectedContent)
			expectedContent = content
			content = Object.assign(Object.create(null), expectedContent)
		},
		onFileChange(callback) {
			return listen(AI_SETTINGS_FILE_CHANGED_EVENT, callback)
		},
	}
}
