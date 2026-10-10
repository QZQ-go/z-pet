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
	modelId: string = configuration.modelId,
): AiSettingsSnapshot & { credentialPolicy?: AiCredentialPolicy } {
	const connectionTestSnapshot: AiSettingsSnapshot & {
		credentialPolicy?: AiCredentialPolicy;
	} = {
		providerId: configuration.providerId,
		servicePresetId: configuration.servicePresetId,
		modelId,
		apiFormat: configuration.apiFormat,
		credentialRef: configuration.credentialRef,
		authPolicy: configuration.authPolicy,
		credentialPolicy: getCredentialPolicyForSnapshot(configuration),
		models: configuration.models.map((model) => ({ ...model })),
	};

	if (configuration.baseURL) {
		connectionTestSnapshot.baseURL = configuration.baseURL;
	}

	return connectionTestSnapshot;
}

export function createAiSettingsConnectionTestFailureDiagnostic(
	configuration: AiSettingsConfiguration,
	modelId: string = configuration.modelId,
): AiConnectionDiagnostic {
	return {
		ok: false,
		providerId: configuration.providerId,
		modelId,
		baseURL: redactAiConnectionBaseURL(configuration.baseURL),
		apiFormat: getAiConnectionApiFormat(
			configuration.providerId,
			modelId,
			configuration.apiFormat,
			getAiConnectionModelMetadata(configuration, modelId),
		),
		endpointKind: getAiConnectionEndpointKind(
			configuration.providerId,
			modelId,
			configuration.apiFormat,
			getAiConnectionModelMetadata(configuration, modelId),
		),
		credentialSource: "missing",
		errorKind: "provider-unavailable",
	};
}
