import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import { createTauriAiModelDiscoveryRunner } from "../ai/ai-tauri-model-discovery-runner";
import { createAiGatewayService } from "../ai/ai-gateway-service";
import {
	type AiApiFormat,
	resolveAiModelRoute,
} from "../ai/ai-model-routing";
import {
	type AiTextStreamProviderId,
	listAiProviders,
} from "../ai/ai-provider-registry";
import {
	getAiCredentialPolicyForSettings,
	getAiServicePreset,
	type AiServicePresetId,
} from "../ai/ai-service-preset-catalog";
import {
	type AiSettingsSnapshot,
	type AiSettingsStore,
	type AiSettingsStorage,
	createStorageAiSettingsStore,
} from "../ai/ai-settings-store";
import { createTauriAiTextStreamRunner } from "../ai/ai-tauri-text-chat-runner";

export type PetConsoleAiConnectionTester = (
	input: AiSettingsSnapshot,
) => Promise<AiConnectionDiagnostic>;

export type PetConsoleAiModelDiscoverer = (
	input: AiSettingsSnapshot,
) => Promise<AiModelDiscoveryResult>;

export interface ResolveConsoleAiSettingsWiringOptions {
	preferencesStorage: AiSettingsStorage;
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	aiConnectionTester?: PetConsoleAiConnectionTester;
	aiModelDiscoverer?: PetConsoleAiModelDiscoverer;
}

export interface ConsoleAiSettingsWiring {
	aiSettingsStore: AiSettingsStore;
	aiConnectionTester: PetConsoleAiConnectionTester;
	aiModelDiscoverer: PetConsoleAiModelDiscoverer;
}

export function getConsoleAiModelOptions(
	providerId: AiTextStreamProviderId,
	apiFormat?: AiApiFormat,
	servicePresetId?: AiServicePresetId,
): readonly string[] {
	if (servicePresetId) {
		const servicePreset = getAiServicePreset(servicePresetId);
		const route = resolveAiModelRoute(
			servicePreset.providerId,
			servicePreset.defaultModelId,
			apiFormat ?? servicePreset.defaultApiFormat,
		);

		if (
			servicePreset.providerId === providerId
			&& servicePreset.supportedApiFormats.includes(route.apiFormat)
		) {
			return servicePreset.recommendedModelIds;
		}
	}

	const provider = listAiProviders().find((candidate) => candidate.id === providerId);
	if (!provider) {
		return [];
	}

	const route = resolveAiModelRoute(providerId, provider.defaultModelId, apiFormat);

	return provider.recommendedModelIdsByApiFormat?.[route.apiFormat]
		?? provider.recommendedModelIds;
}

export function resolveConsoleAiSettingsWiring({
	preferencesStorage,
	aiSettingsStore,
	aiCredentialStore,
	aiConnectionTester,
	aiModelDiscoverer,
}: ResolveConsoleAiSettingsWiringOptions): ConsoleAiSettingsWiring {
	const resolvedAiSettingsStore =
		aiSettingsStore ?? createStorageAiSettingsStore(preferencesStorage);
	const resolvedAiConnectionTester =
		aiConnectionTester ??
		((input) => createAiGatewayService({
				env: {},
				credentialStore: aiCredentialStore,
				runTextStream: createTauriAiTextStreamRunner(),
			}).testConnection({
				...input,
				credentialPolicy: getAiCredentialPolicyForSettings(input),
				model: input.models?.find((model) => model.id === input.modelId) ?? null,
			}));
	const resolvedAiModelDiscoverer =
		aiModelDiscoverer ?? createTauriAiModelDiscoveryRunner();

	return {
		aiSettingsStore: resolvedAiSettingsStore,
		aiConnectionTester: resolvedAiConnectionTester,
		aiModelDiscoverer: resolvedAiModelDiscoverer,
	};
}
