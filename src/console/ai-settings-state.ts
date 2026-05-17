import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiSettingsSnapshot } from "../ai/ai-settings-store";

export type ConsoleAiSettingsFormMode = "closed" | "create" | "edit" | "add-model";

export interface ConsoleAiSettingsStateSnapshot {
	aiSettings: AiSettingsSnapshot;
	aiSettingsFormDraft: AiSettingsSnapshot;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsEditingConfigurationId: string | null;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	isTestingAiConnection: boolean;
}

export interface ConsoleAiSettingsStateController {
	getSnapshot(): ConsoleAiSettingsStateSnapshot;
	setAiSettings(aiSettings: AiSettingsSnapshot): void;
	setAiSettingsFormDraft(aiSettingsFormDraft: AiSettingsSnapshot): void;
	setAiSettingsFormMode(
		aiSettingsFormMode: ConsoleAiSettingsFormMode,
		editingConfigurationId?: string | null,
	): void;
	setAiConnectionDiagnostic(
		aiConnectionDiagnostic: AiConnectionDiagnostic | null,
	): void;
	setIsTestingAiConnection(isTestingAiConnection: boolean): void;
}

export function createConsoleAiSettingsState(
	initialAiSettings: AiSettingsSnapshot,
): ConsoleAiSettingsStateController {
	let aiSettings = initialAiSettings;
	let aiSettingsFormDraft: AiSettingsSnapshot = { ...initialAiSettings };
	let aiSettingsFormMode: ConsoleAiSettingsFormMode = "closed";
	let aiSettingsEditingConfigurationId: string | null = null;
	let aiConnectionDiagnostic: AiConnectionDiagnostic | null = null;
	let isTestingAiConnection = false;

	return {
		getSnapshot() {
			return {
				aiSettings,
				aiSettingsFormDraft,
				aiSettingsFormMode,
				aiSettingsEditingConfigurationId,
				aiConnectionDiagnostic,
				isTestingAiConnection,
			};
		},
		setAiSettings(nextAiSettings) {
			aiSettings = nextAiSettings;
		},
		setAiSettingsFormDraft(nextAiSettingsFormDraft) {
			aiSettingsFormDraft = nextAiSettingsFormDraft;
		},
		setAiSettingsFormMode(nextAiSettingsFormMode, editingConfigurationId = null) {
			aiSettingsFormMode = nextAiSettingsFormMode;
			aiSettingsEditingConfigurationId =
				nextAiSettingsFormMode === "edit" ? editingConfigurationId : null;
		},
		setAiConnectionDiagnostic(nextAiConnectionDiagnostic) {
			aiConnectionDiagnostic = nextAiConnectionDiagnostic;
		},
		setIsTestingAiConnection(nextIsTestingAiConnection) {
			isTestingAiConnection = nextIsTestingAiConnection;
		},
	};
}
