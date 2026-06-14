import {
	type AiConnectionDiagnostic,
	getAiConnectionApiFormat,
	getAiConnectionEndpointKind,
	redactAiConnectionBaseURL,
} from "../ai/ai-connection-diagnostic";
import type {
	AiSettingsConfiguration,
	AiSettingsSnapshot,
} from "../ai/ai-settings-store";
import type { AiCredentialPolicy } from "../ai/ai-service-preset-catalog";
import {
	getAiConnectionModelMetadata,
	getCredentialPolicyForSnapshot,
} from "./ai-settings-form-draft";

export function createAiSettingsConnectionTestSnapshot(
	configuration: AiSettingsConfiguration,
): AiSettingsSnapshot & { credentialPolicy?: AiCredentialPolicy } {
	const connectionTestSnapshot: AiSettingsSnapshot & {
		credentialPolicy?: AiCredentialPolicy;
	} = {
		providerId: configuration.providerId,
		servicePresetId: configuration.servicePresetId,
		modelId: configuration.modelId,
		apiFormat: configuration.apiFormat,
		credentialRef: configuration.credentialRef,
		credentialPolicy: getCredentialPolicyForSnapshot(configuration),
		models: configuration.models,
	};

	if (configuration.baseURL) {
		connectionTestSnapshot.baseURL = configuration.baseURL;
	}

	return connectionTestSnapshot;
}

export function createAiSettingsConnectionTestFailureDiagnostic(
	configuration: AiSettingsConfiguration,
): AiConnectionDiagnostic {
	return {
		ok: false,
		providerId: configuration.providerId,
		modelId: configuration.modelId,
		baseURL: redactAiConnectionBaseURL(configuration.baseURL),
		apiFormat: getAiConnectionApiFormat(
			configuration.providerId,
			configuration.modelId,
			configuration.apiFormat,
			getAiConnectionModelMetadata(configuration, configuration.modelId),
		),
		endpointKind: getAiConnectionEndpointKind(
			configuration.providerId,
			configuration.modelId,
			configuration.apiFormat,
			getAiConnectionModelMetadata(configuration, configuration.modelId),
		),
		credentialSource: "missing",
		errorKind: "provider-unavailable",
	};
}
