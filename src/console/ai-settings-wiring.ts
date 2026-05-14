import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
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
	type AiSettingsSnapshot,
	type AiSettingsStore,
	type AiSettingsStorage,
	createStorageAiSettingsStore,
} from "../ai/ai-settings-store";
import { createTauriAiTextStreamRunner } from "../ai/ai-tauri-text-chat-runner";

export type PetConsoleAiConnectionTester = (
	input: AiSettingsSnapshot,
) => Promise<AiConnectionDiagnostic>;

export interface ResolveConsoleAiSettingsWiringOptions {
	preferencesStorage: AiSettingsStorage;
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	aiConnectionTester?: PetConsoleAiConnectionTester;
}

export interface ConsoleAiSettingsWiring {
	aiSettingsStore: AiSettingsStore;
	aiConnectionTester: PetConsoleAiConnectionTester;
}

export function getConsoleAiModelOptions(
	providerId: AiTextStreamProviderId,
	apiFormat?: AiApiFormat,
): readonly string[] {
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
}: ResolveConsoleAiSettingsWiringOptions): ConsoleAiSettingsWiring {
	const resolvedAiSettingsStore =
		aiSettingsStore ?? createStorageAiSettingsStore(preferencesStorage);
	const resolvedAiConnectionTester =
		aiConnectionTester ??
		createAiGatewayService({
			env: {},
			credentialStore: aiCredentialStore,
			runTextStream: createTauriAiTextStreamRunner(),
		}).testConnection;

	return {
		aiSettingsStore: resolvedAiSettingsStore,
		aiConnectionTester: resolvedAiConnectionTester,
	};
}
