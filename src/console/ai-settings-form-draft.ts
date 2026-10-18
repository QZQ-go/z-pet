import type { AiApiFormat } from "../ai/ai-model-routing";
import type { AiConnectionModel, AiSettingsConfiguration, AiSettingsSnapshot, AiSettingsStore } from "../ai/ai-settings-store";
import { sanitizeAiSettingsSnapshot } from "../ai/ai-settings-store";
import { getAiCredentialPolicyForSettings, getAiServicePreset, inferAiServicePresetId, isAiServicePresetId, type AiCredentialPolicy } from "../ai/ai-service-preset-catalog";
import { createConsoleAiSettingsFormDraft, type ConsoleAiSettingsFormDraft } from "./ai-settings-state";

export function readAiSettingsFormDraft({
	serviceNameInput,
	providerSelect,
	modelInput,
	modelItems,
	modelMetadata,
	servicePresetInput,
	apiFormatSelect,
	baseUrlInput,
	authPolicySelect,
	discovery,
	modelDiscovery,
}: {
	serviceNameInput: HTMLInputElement | null;
	providerSelect: HTMLSelectElement | HTMLInputElement;
	modelInput: HTMLInputElement;
	modelItems: readonly string[];
	modelMetadata: readonly AiConnectionModel[];
	servicePresetInput?: HTMLSelectElement | HTMLInputElement | null;
	apiFormatSelect?: HTMLSelectElement | HTMLInputElement | null;
	baseUrlInput: HTMLInputElement | null;
	authPolicySelect?: HTMLSelectElement | HTMLInputElement | null;
	/** ZP-2026-0088：连接级发现状态由面板持有，随草稿读取透传保存。 */
	discovery?: AiSettingsSnapshot["discovery"];
	modelDiscovery?: AiSettingsSnapshot["modelDiscovery"];
}): ConsoleAiSettingsFormDraft {
	const snapshot = sanitizeAiSettingsSnapshot({
		serviceName: serviceNameInput?.value,
		providerId: providerSelect.value,
		servicePresetId: servicePresetInput?.value,
		modelId: modelInput.value,
		modelIds: modelItems,
		models: modelMetadata,
		credentialRef: modelInput.dataset.aiCredentialRef,
		apiFormat: apiFormatSelect instanceof HTMLSelectElement && apiFormatSelect.disabled
			? undefined
			: apiFormatSelect?.value,
		baseURL: baseUrlInput?.value,
		authPolicy: authPolicySelect instanceof HTMLSelectElement && authPolicySelect.disabled
			? undefined
			: authPolicySelect?.value,
		...(discovery ? { discovery } : {}),
		...(modelDiscovery ? { modelDiscovery } : {}),
	});

	return createConsoleAiSettingsFormDraft(snapshot, modelItems, modelMetadata);
}

export function isAiApiFormat(value: string): value is AiApiFormat {
	return value === "openai-responses"
		|| value === "openai-chat-completions"
		|| value === "anthropic-messages"
		|| value === "gemini-generate-content"
		|| value === "ai-sdk-adapter-fallback";
}

export function getModelDiscoveryForSnapshot(
	snapshot: Pick<AiSettingsSnapshot, "providerId" | "servicePresetId" | "baseURL">,
) {
	const servicePresetId = snapshot.servicePresetId && isAiServicePresetId(snapshot.servicePresetId)
		? snapshot.servicePresetId
		: inferAiServicePresetId({
				providerId: snapshot.providerId,
				baseURL: snapshot.baseURL,
			});
	const servicePreset = getAiServicePreset(servicePresetId);

	return servicePreset.providerId === snapshot.providerId
		? servicePreset.modelDiscovery
		: undefined;
}

export function getCredentialPolicyForSnapshot(
	snapshot: Pick<AiSettingsSnapshot, "providerId" | "servicePresetId" | "baseURL" | "authPolicy">,
): AiCredentialPolicy {
	return getAiCredentialPolicyForSettings({
		providerId: snapshot.providerId,
		servicePresetId: snapshot.servicePresetId,
		baseURL: snapshot.baseURL,
		authPolicy: snapshot.authPolicy,
	});
}

export function readConfigurationById({
	aiSettingsStore,
	configurationId,
}: {
	aiSettingsStore: AiSettingsStore;
	configurationId: string | undefined;
}): AiSettingsConfiguration | null {
	if (!configurationId) {
		return null;
	}

	return (
		aiSettingsStore
			.getConfigurations()
			.find((candidate) => candidate.id === configurationId) ?? null
	);
}

export function createSnapshotFromConfiguration(
	configuration: AiSettingsConfiguration,
): AiSettingsSnapshot {
	const snapshot: AiSettingsSnapshot = {
		providerId: configuration.providerId,
		servicePresetId: configuration.servicePresetId,
		serviceName: configuration.serviceName,
		modelId: configuration.modelId,
		credentialRef: configuration.credentialRef,
	};

	if (configuration.apiFormat) {
		snapshot.apiFormat = configuration.apiFormat;
	}

	if (configuration.baseURL) {
		snapshot.baseURL = configuration.baseURL;
	}

	if (configuration.authPolicy) {
		snapshot.authPolicy = configuration.authPolicy;
	}

	if (configuration.modelDiscovery) {
		snapshot.modelDiscovery = { ...configuration.modelDiscovery };
	}

	if (configuration.discovery) {
		snapshot.discovery = { ...configuration.discovery };
	}

	return snapshot;
}

export function getAiConnectionModelMetadata(
	configuration: AiSettingsConfiguration,
	modelId: string,
): AiConnectionModel | null {
	return configuration.models.find((model) => model.id === modelId) ?? null;
}

export function createDraftFromConfiguration(
	configuration: AiSettingsConfiguration,
): ConsoleAiSettingsFormDraft {
	return createConsoleAiSettingsFormDraft(
		createSnapshotFromConfiguration(configuration),
		configuration.modelIds,
		configuration.models,
	);
}

export function parseAiModelListInput(value: string): string[] {
	return value
		.split(/[\n,，]+/)
		.map((modelId) => modelId.trim())
		.filter((modelId, index, modelIds) => (
			modelId.length > 0 && modelIds.indexOf(modelId) === index
		));
}
