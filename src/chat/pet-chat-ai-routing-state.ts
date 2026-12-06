import { resolveAiModelRoute } from '../ai/ai-model-routing';
import { resolveAiModelSelection } from '../ai/ai-settings-store';
import { getAiProvider } from '../ai/ai-provider-registry';
import { getAiCredentialPolicyForSettings, getAiServicePreset } from '../ai/ai-service-preset-catalog';
import type { AiImageAnalysisRouteSnapshot } from '../ai/ai-gateway';
import type {
	AiConnectionModel,
	AiSettingsSnapshot,
	AiSettingsStore,
	AiModelSelection,
} from '../ai/ai-settings-store';
import type { PetChatRouteCapability } from './pet-chat-runtime-status';

export function resolveCurrentAiSettings(aiSettingsStore: AiSettingsStore | undefined, selection?: AiModelSelection) {
	return resolveAiModelSelection(aiSettingsStore, selection);
}

export type ChatModelOption = AiModelSelection & {
	key: string;
	connectionName: string;
	label: string;
};

export function getChatModelKey(selection: AiModelSelection): string {
	return JSON.stringify([selection.configurationId, selection.modelId]);
}

export function getInitialChatModelSelection(store: AiSettingsStore | undefined): AiModelSelection | undefined {
	const configured = store?.getDefaultChatModel() ?? store?.getLastUsedModel();
	if (configured) return { ...configured };
	const settings = resolveAiModelSelection(store);
	return settings ? { configurationId: settings.id, modelId: settings.modelId } : undefined;
}

export function getRouteCapabilityFromSettings(
	aiSettings: AiSettingsSnapshot | undefined,
	fallback: PetChatRouteCapability,
): PetChatRouteCapability {
	if (!aiSettings) {
		return fallback;
	}

	const route = resolveAiModelRoute({
		providerId: aiSettings.providerId,
		modelId: aiSettings.modelId,
		apiFormat: aiSettings.apiFormat,
		model: aiSettings.models?.find((model) => model.id === aiSettings.modelId),
	});

	return route.toolCalls ? 'pet-actions' : 'text-only';
}

export function getModelSwitchOptions(
	aiSettingsStore: AiSettingsStore,
): ChatModelOption[] {
	return aiSettingsStore.getConfigurations().flatMap((configuration) => {
		const connectionName = configuration.serviceName?.trim()
			|| (configuration.servicePresetId && getAiServicePreset(configuration.servicePresetId).displayName)
			|| getAiProvider(configuration.providerId).displayName;
		return configuration.models.filter((model) => model.enabled).map((model) => {
			const selection = { configurationId: configuration.id, modelId: model.id };
			return { ...selection, key: getChatModelKey(selection), connectionName, label: model.displayName || model.id };
		});
	});
}

export function getActiveConnectionModel(
	aiSettingsStore: AiSettingsStore | undefined,
	aiSettings: AiSettingsSnapshot | undefined,
): AiConnectionModel | undefined {
	if (!aiSettingsStore || !aiSettings) {
		return undefined;
	}

	const configuration = aiSettingsStore.getConfigurations().find((candidate) => candidate.credentialRef === aiSettings.credentialRef);
	return configuration?.models.find((model) => model.enabled && model.id === aiSettings.modelId);
}

export function getRouteVisionCapabilityFromSettings(
	aiSettingsStore: AiSettingsStore | undefined,
	aiSettings: AiSettingsSnapshot | undefined,
): boolean {
	if (!aiSettings) {
		return false;
	}

	const activeModel = getActiveConnectionModel(aiSettingsStore, aiSettings);
	return resolveAiModelRoute({
		providerId: aiSettings.providerId,
		modelId: aiSettings.modelId,
		apiFormat: aiSettings.apiFormat,
		model: activeModel,
	}).vision;
}

/** Resolve the delegated analysis model without retaining the settings store. */
export function resolveImageUnderstandingRoute(
	store: AiSettingsStore | undefined,
): AiImageAnalysisRouteSnapshot | undefined {
	const selection = store?.getImageUnderstandingModel();
	if (!selection) return undefined;
	const configuration = resolveAiModelSelection(store, selection);
	if (!configuration) return undefined;
	return {
		providerId: configuration.providerId,
		modelId: selection.modelId,
		apiFormat: configuration.apiFormat,
		baseURL: configuration.baseURL,
		credentialRef: configuration.credentialRef,
		credentialPolicy: getAiCredentialPolicyForSettings(configuration),
		servicePresetId: configuration.servicePresetId,
	};
}
