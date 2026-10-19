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
import type { AiSettingsSnapshot, AiSettingsStore } from "../ai/ai-settings-store";
import { createTauriAiTextStreamRunner } from "../ai/ai-tauri-text-chat-runner";
import type { AiAuthStatus, AiAuthStatusRequest } from "../ai/ai-auth-status";
import { createTauriAiAuthStatusRunner } from "../ai/ai-tauri-auth-status-runner";

export type PetConsoleAiConnectionTester = (
	input: AiSettingsSnapshot,
) => Promise<AiConnectionDiagnostic>;

export type PetConsoleAiModelDiscoverer = (
	input: AiSettingsSnapshot,
) => Promise<AiModelDiscoveryResult>;

export type PetConsoleAiAuthStatusRunner = (
	input: AiAuthStatusRequest,
) => Promise<AiAuthStatus>;

export interface ResolveConsoleAiSettingsWiringOptions {
	/** 必传：由调用方显式解析（生产走 ai-persistence-bootstrap，测试显式注入）。 */
	aiSettingsStore: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	aiConnectionTester?: PetConsoleAiConnectionTester;
	aiModelDiscoverer?: PetConsoleAiModelDiscoverer;
	aiAuthStatusRunner?: PetConsoleAiAuthStatusRunner;
}

export interface ConsoleAiSettingsWiring {
	aiSettingsStore: AiSettingsStore;
	aiConnectionTester: PetConsoleAiConnectionTester;
	aiModelDiscoverer: PetConsoleAiModelDiscoverer;
	aiAuthStatusRunner: PetConsoleAiAuthStatusRunner;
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
	aiSettingsStore,
	aiCredentialStore,
	aiConnectionTester,
	aiModelDiscoverer,
	aiAuthStatusRunner,
}: ResolveConsoleAiSettingsWiringOptions): ConsoleAiSettingsWiring {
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
	const resolvedAiAuthStatusRunner =
		aiAuthStatusRunner ?? createTauriAiAuthStatusRunner();

	return {
		aiSettingsStore,
		aiConnectionTester: resolvedAiConnectionTester,
		aiModelDiscoverer: resolvedAiModelDiscoverer,
		aiAuthStatusRunner: resolvedAiAuthStatusRunner,
	};
}
