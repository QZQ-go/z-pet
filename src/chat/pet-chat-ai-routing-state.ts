import { resolveAiModelRoute } from '../ai/ai-model-routing';
import { getAiProvider } from '../ai/ai-provider-registry';
import type {
	AiConnectionModel,
	AiSettingsSnapshot,
	AiSettingsStore,
} from '../ai/ai-settings-store';
import type { PetChatRouteCapability } from './pet-chat-runtime-status';

export function resolveCurrentAiSettings(aiSettingsStore: AiSettingsStore | undefined): AiSettingsSnapshot | undefined {
	return aiSettingsStore?.getSnapshot();
}

export function getRouteCapabilityFromSettings(
	aiSettings: AiSettingsSnapshot | undefined,
	fallback: PetChatRouteCapability,
): PetChatRouteCapability {
	if (!aiSettings) {
		return fallback;
	}

	const route = resolveAiModelRoute(aiSettings.providerId, aiSettings.modelId, aiSettings.apiFormat);

	return route.toolCalls ? 'pet-actions' : 'text-only';
}

export function getModelSwitchOptions(
	aiSettingsStore: AiSettingsStore,
	currentSettings: AiSettingsSnapshot,
): string[] {
	const provider = getAiProvider(currentSettings.providerId);
	const recommendedByFormat = currentSettings.apiFormat
		? provider.recommendedModelIdsByApiFormat?.[currentSettings.apiFormat] ?? []
		: provider.recommendedModelIdsByApiFormat?.[provider.defaultApiFormat] ?? [];

	return dedupeStrings([
		currentSettings.modelId,
		...aiSettingsStore
			.getConfigurations()
			.filter((configuration) => configuration.providerId === currentSettings.providerId)
			.map((configuration) => configuration.modelId),
		...recommendedByFormat,
		...provider.recommendedModelIds,
	]);
}

export function getActiveConnectionModel(
	aiSettingsStore: AiSettingsStore | undefined,
	aiSettings: AiSettingsSnapshot | undefined,
): AiConnectionModel | undefined {
	if (!aiSettingsStore || !aiSettings) {
		return undefined;
	}

	const activeConfigurationId = aiSettingsStore.getActiveConfigurationId();
	const configurations = aiSettingsStore.getConfigurations();
	const activeConfiguration = activeConfigurationId
		? configurations.find((configuration) => configuration.id === activeConfigurationId)
		: undefined;
	const configuration = activeConfiguration
		?? configurations.find((candidate) => (
			candidate.providerId === aiSettings.providerId
			&& candidate.modelId === aiSettings.modelId
			&& candidate.apiFormat === aiSettings.apiFormat
		));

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

function dedupeStrings(values: readonly string[]): string[] {
	return values.reduce<string[]>((deduped, value) => {
		const trimmed = value.trim();

		if (trimmed && !deduped.includes(trimmed)) {
			deduped.push(trimmed);
		}

		return deduped;
	}, []);
}
