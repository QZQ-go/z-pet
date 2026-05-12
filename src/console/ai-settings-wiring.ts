import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { createAiGatewayService } from "../ai/ai-gateway-service";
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
): readonly string[] {
	return (
		listAiProviders().find((provider) => provider.id === providerId)
			?.recommendedModelIds ?? []
	);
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
