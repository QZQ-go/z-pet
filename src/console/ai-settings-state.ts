import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiSettingsSnapshot } from "../ai/ai-settings-store";

export interface ConsoleAiSettingsStateSnapshot {
	aiSettings: AiSettingsSnapshot;
	aiSettingsFormDraft: AiSettingsSnapshot;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	isTestingAiConnection: boolean;
}

export interface ConsoleAiSettingsStateController {
	getSnapshot(): ConsoleAiSettingsStateSnapshot;
	setAiSettings(aiSettings: AiSettingsSnapshot): void;
	setAiSettingsFormDraft(aiSettingsFormDraft: AiSettingsSnapshot): void;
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
	let aiConnectionDiagnostic: AiConnectionDiagnostic | null = null;
	let isTestingAiConnection = false;

	return {
		getSnapshot() {
			return {
				aiSettings,
				aiSettingsFormDraft,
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
		setAiConnectionDiagnostic(nextAiConnectionDiagnostic) {
			aiConnectionDiagnostic = nextAiConnectionDiagnostic;
		},
		setIsTestingAiConnection(nextIsTestingAiConnection) {
			isTestingAiConnection = nextIsTestingAiConnection;
		},
	};
}
