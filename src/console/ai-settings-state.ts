import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiSettingsSnapshot } from "../ai/ai-settings-store";

export type ConsoleAiSettingsFormMode = "closed" | "create" | "edit" | "add-model";

export type ConsoleAiSettingsFormDraft = AiSettingsSnapshot & {
	modelIds: string[];
};

export interface ConsoleAiSettingsStateSnapshot {
	aiSettings: AiSettingsSnapshot;
	aiSettingsFormDraft: ConsoleAiSettingsFormDraft;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsEditingConfigurationId: string | null;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	isTestingAiConnection: boolean;
}

export interface ConsoleAiSettingsStateController {
	getSnapshot(): ConsoleAiSettingsStateSnapshot;
	setAiSettings(aiSettings: AiSettingsSnapshot): void;
	setAiSettingsFormDraft(aiSettingsFormDraft: ConsoleAiSettingsFormDraft): void;
	setAiSettingsFormMode(
		aiSettingsFormMode: ConsoleAiSettingsFormMode,
		editingConfigurationId?: string | null,
	): void;
	setAiConnectionDiagnostic(
	aiConnectionDiagnostic: AiConnectionDiagnostic | null,
	): void;
	setIsTestingAiConnection(isTestingAiConnection: boolean): void;
}

export function createConsoleAiSettingsFormDraft(
	aiSettings: AiSettingsSnapshot,
	modelIds: readonly string[] = [aiSettings.modelId],
): ConsoleAiSettingsFormDraft {
	const uniqueModelIds = [aiSettings.modelId, ...modelIds]
		.map((modelId) => modelId.trim())
		.filter((modelId, index, allModelIds) => (
			modelId.length > 0 && allModelIds.indexOf(modelId) === index
		));

	return {
		...aiSettings,
		modelIds: uniqueModelIds.length > 0 ? uniqueModelIds : [aiSettings.modelId],
	};
}

export function createConsoleAiSettingsState(
	initialAiSettings: AiSettingsSnapshot,
): ConsoleAiSettingsStateController {
	let aiSettings = initialAiSettings;
	let aiSettingsFormDraft = createConsoleAiSettingsFormDraft(initialAiSettings);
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
