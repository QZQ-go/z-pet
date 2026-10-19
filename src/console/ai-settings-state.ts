import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type { AiConnectionModel, AiModelSelection, AiSettingsSnapshot } from "../ai/ai-settings-store";
import type { AiAuthStatusValue } from "../ai/ai-auth-status";
import type { AiFailureDiagnosticSummary } from "../chat/conversation-store";

export type ConsoleAiSettingsFormMode = "closed" | "create" | "edit" | "add-model" | "edit-model";
export type ConsoleAiSettingsFormStage = "provider-selection" | "connection-form";
export type ConsoleAiSettingsPage = "models" | "connections" | "advanced";
export type ConsoleAiFirstRunSetupView = "landing" | "account";

export type ConsoleAiSettingsFormDraft = AiSettingsSnapshot & {
	modelIds: string[];
	models: AiConnectionModel[];
	/** In-memory intent; committed only by the explicit save action. */
	clearStoredCredential?: boolean;
};

export interface ConsoleAiSettingsStateSnapshot {
	aiSettings: AiSettingsSnapshot;
	aiSettingsFormDraft: ConsoleAiSettingsFormDraft;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsFormStage: ConsoleAiSettingsFormStage;
	aiSettingsPage: ConsoleAiSettingsPage;
	aiModelSearchQuery: string;
	aiModelServiceFilter: string | null;
	aiModelConfigurationFilter: string | null;
	aiSettingsEditingModelId: string | null;
	pendingAiModelTest: AiModelSelection | null;
	aiFirstRunSetupView: ConsoleAiFirstRunSetupView | null;
	openAiConfigurationMenuId: string | null;
	aiConfigurationOverviewId: string | null;
	pendingDeleteAiConfigurationId: string | null;
	aiSettingsEditingConfigurationId: string | null;
	aiSettingsFormHasDraftApiKey: boolean;
	/** ZP-2026-0087：连接表单中显式展开“修改 API 地址”的编辑态。 */
	aiSettingsFormEditingApiAddress: boolean;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	aiFailureDiagnostics: readonly AiFailureDiagnosticSummary[] | null;
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	aiAuthStatuses: Readonly<Record<string, AiAuthStatusValue>>;
	isTestingAiConnection: boolean;
	isDiscoveringAiModels: boolean;
}

export interface ConsoleAiSettingsStateController {
	getSnapshot(): ConsoleAiSettingsStateSnapshot;
	setAiSettings(aiSettings: AiSettingsSnapshot): void;
	setAiSettingsFormDraft(aiSettingsFormDraft: ConsoleAiSettingsFormDraft): void;
	setAiSettingsFormMode(
		aiSettingsFormMode: ConsoleAiSettingsFormMode,
		editingConfigurationId?: string | null,
	): void;
	setAiSettingsFormStage(aiSettingsFormStage: ConsoleAiSettingsFormStage): void;
	setAiSettingsPage(aiSettingsPage: ConsoleAiSettingsPage): void;
	setAiModelSearchQuery(query: string): void;
	setAiModelServiceFilter(service: string | null): void;
	setAiModelConfigurationFilter(configurationId: string | null): void;
	setAiSettingsEditingModelId(modelId: string | null): void;
	setPendingAiModelTest(selection: AiModelSelection | null): void;
	setAiFirstRunSetupView(view: ConsoleAiFirstRunSetupView | null): void;
	setOpenAiConfigurationMenuId(openAiConfigurationMenuId: string | null): void;
	setAiConfigurationOverviewId(aiConfigurationOverviewId: string | null): void;
	/** ZP-2026-0085：待确认删除的连接——确认框提供“同时删除本机凭据”语义。 */
	setPendingDeleteAiConfigurationId(pendingDeleteAiConfigurationId: string | null): void;
	setAiSettingsFormHasDraftApiKey(aiSettingsFormHasDraftApiKey: boolean): void;
	/** ZP-2026-0087：展开 / 收起连接表单的 API 地址编辑入口。 */
	setAiSettingsFormEditingApiAddress(aiSettingsFormEditingApiAddress: boolean): void;
	setAiConnectionDiagnostic(
	aiConnectionDiagnostic: AiConnectionDiagnostic | null,
	): void;
	setAiFailureDiagnostics(
		aiFailureDiagnostics: readonly AiFailureDiagnosticSummary[] | null,
	): void;
	setAiModelDiscoveryResult(aiModelDiscoveryResult: AiModelDiscoveryResult | null): void;
	setAiAuthStatus(configurationId: string, status: AiAuthStatusValue): void;
	setIsTestingAiConnection(isTestingAiConnection: boolean): void;
	setIsDiscoveringAiModels(isDiscoveringAiModels: boolean): void;
}

export function createConsoleAiSettingsFormDraft(
	aiSettings: AiSettingsSnapshot,
	modelIds?: readonly string[],
	models?: readonly AiConnectionModel[],
): ConsoleAiSettingsFormDraft {
	const metadata = models ?? aiSettings.models ?? [];
	const selectedIds = modelIds ?? (aiSettings as AiSettingsSnapshot & { modelIds?: readonly string[] }).modelIds
		?? (metadata.length ? metadata.filter((model) => model.added !== false && model.enabled).map((model) => model.id) : [aiSettings.modelId]);
	const uniqueModelIds = [...selectedIds]
		.map((modelId) => modelId.trim())
		.filter((modelId, index, allModelIds) => (
			modelId.length > 0 && allModelIds.indexOf(modelId) === index
		));
	const uniqueModels: AiConnectionModel[] = [];
	[...metadata, ...uniqueModelIds.filter((id) => !metadata.some((model) => model.id === id)).map((modelId) => ({
		id: modelId,
		enabled: true,
		added: true,
		source: "legacy" as const,
	}))].forEach((model) => {
		const modelId = model.id.trim();

		if (!modelId) {
			return;
		}

		const existingIndex = uniqueModels.findIndex((candidate) => candidate.id === modelId);
		const nextModel = {
			...model,
			id: modelId,
			enabled: uniqueModelIds.includes(modelId),
			added: uniqueModelIds.includes(modelId) || (model.added ?? model.enabled !== false),
		};

		if (existingIndex >= 0) {
			uniqueModels[existingIndex] = {
				...uniqueModels[existingIndex],
				...nextModel,
				source: nextModel.source === "legacy" && uniqueModels[existingIndex].source !== "legacy"
					? uniqueModels[existingIndex].source
					: nextModel.source,
			};
			return;
		}

		uniqueModels.push(nextModel);
	});

	return {
		...aiSettings,
		modelId: uniqueModelIds.includes(aiSettings.modelId) ? aiSettings.modelId : uniqueModelIds[0] ?? "",
		modelIds: uniqueModelIds,
		models: uniqueModels,
	};
}

export function createConsoleAiSettingsState(
	initialAiSettings: AiSettingsSnapshot,
): ConsoleAiSettingsStateController {
	let aiSettings = initialAiSettings;
	let aiSettingsFormDraft = createConsoleAiSettingsFormDraft(initialAiSettings);
	let aiSettingsFormMode: ConsoleAiSettingsFormMode = "closed";
	let aiSettingsFormStage: ConsoleAiSettingsFormStage = "connection-form";
	let aiSettingsPage: ConsoleAiSettingsPage = "models";
	let aiModelSearchQuery = "";
	let aiModelServiceFilter: string | null = null;
	let aiModelConfigurationFilter: string | null = null;
	let aiSettingsEditingModelId: string | null = null;
	let pendingAiModelTest: AiModelSelection | null = null;
	let aiFirstRunSetupView: ConsoleAiFirstRunSetupView | null = null;
	let openAiConfigurationMenuId: string | null = null;
	let aiConfigurationOverviewId: string | null = null;
	let pendingDeleteAiConfigurationId: string | null = null;
	let aiSettingsEditingConfigurationId: string | null = null;
	let aiSettingsFormHasDraftApiKey = false;
	let aiSettingsFormEditingApiAddress = false;
	let aiConnectionDiagnostic: AiConnectionDiagnostic | null = null;
	let aiFailureDiagnostics: readonly AiFailureDiagnosticSummary[] | null = null;
	let aiModelDiscoveryResult: AiModelDiscoveryResult | null = null;
	let aiAuthStatuses: Record<string, AiAuthStatusValue> = {};
	let isTestingAiConnection = false;
	let isDiscoveringAiModels = false;

	return {
		getSnapshot() {
			return {
				aiSettings,
				aiSettingsFormDraft,
				aiSettingsFormMode,
				aiSettingsFormStage,
				aiSettingsPage,
				aiModelSearchQuery,
				aiModelServiceFilter,
				aiModelConfigurationFilter,
				aiSettingsEditingModelId,
				pendingAiModelTest,
				aiFirstRunSetupView,
				openAiConfigurationMenuId,
				aiConfigurationOverviewId,
				pendingDeleteAiConfigurationId,
				aiSettingsEditingConfigurationId,
				aiSettingsFormHasDraftApiKey,
				aiSettingsFormEditingApiAddress,
				aiConnectionDiagnostic,
				aiFailureDiagnostics,
				aiModelDiscoveryResult,
				aiAuthStatuses,
				isTestingAiConnection,
				isDiscoveringAiModels,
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
			aiSettingsFormStage =
				nextAiSettingsFormMode === "create" ? "provider-selection" : "connection-form";
			aiSettingsEditingConfigurationId =
				nextAiSettingsFormMode === "edit" || nextAiSettingsFormMode === "add-model" || nextAiSettingsFormMode === "edit-model" ? editingConfigurationId : null;
			if (nextAiSettingsFormMode !== "edit-model") aiSettingsEditingModelId = null;
			aiSettingsFormHasDraftApiKey = false;
			aiSettingsFormEditingApiAddress = false;
			openAiConfigurationMenuId = null;
		},
		setAiSettingsFormStage(nextAiSettingsFormStage) {
			aiSettingsFormStage = nextAiSettingsFormStage;
		},
		setAiSettingsPage(nextAiSettingsPage) {
			aiSettingsPage = nextAiSettingsPage;
			openAiConfigurationMenuId = null;
			aiConfigurationOverviewId = null;
			pendingDeleteAiConfigurationId = null;
		},
		setAiFirstRunSetupView(nextView) {
			aiFirstRunSetupView = nextView;
		},
		setAiModelSearchQuery(query) { aiModelSearchQuery = query; },
		setAiModelServiceFilter(service) { aiModelServiceFilter = service; },
		setAiModelConfigurationFilter(configurationId) { aiModelConfigurationFilter = configurationId; },
		setAiSettingsEditingModelId(modelId) { aiSettingsEditingModelId = modelId; },
		setPendingAiModelTest(selection) { pendingAiModelTest = selection; },
		setOpenAiConfigurationMenuId(nextOpenAiConfigurationMenuId) {
			openAiConfigurationMenuId = nextOpenAiConfigurationMenuId;
		},
		setAiConfigurationOverviewId(nextAiConfigurationOverviewId) {
			aiConfigurationOverviewId = nextAiConfigurationOverviewId;
			openAiConfigurationMenuId = null;
		},
		setPendingDeleteAiConfigurationId(nextPendingDeleteAiConfigurationId) {
			pendingDeleteAiConfigurationId = nextPendingDeleteAiConfigurationId;
			openAiConfigurationMenuId = null;
		},
		setAiSettingsFormHasDraftApiKey(nextAiSettingsFormHasDraftApiKey) {
			aiSettingsFormHasDraftApiKey = nextAiSettingsFormHasDraftApiKey;
		},
		setAiSettingsFormEditingApiAddress(nextAiSettingsFormEditingApiAddress) {
			aiSettingsFormEditingApiAddress = nextAiSettingsFormEditingApiAddress;
		},
		setAiConnectionDiagnostic(nextAiConnectionDiagnostic) {
			aiConnectionDiagnostic = nextAiConnectionDiagnostic;
		},
		setAiFailureDiagnostics(nextAiFailureDiagnostics) {
			aiFailureDiagnostics = nextAiFailureDiagnostics;
		},
		setAiModelDiscoveryResult(nextAiModelDiscoveryResult) {
			aiModelDiscoveryResult = nextAiModelDiscoveryResult;
		},
		setAiAuthStatus(configurationId, status) {
			aiAuthStatuses = { ...aiAuthStatuses, [configurationId]: status };
		},
		setIsTestingAiConnection(nextIsTestingAiConnection) {
			isTestingAiConnection = nextIsTestingAiConnection;
		},
		setIsDiscoveringAiModels(nextIsDiscoveringAiModels) {
			isDiscoveringAiModels = nextIsDiscoveringAiModels;
		},
	};
}
