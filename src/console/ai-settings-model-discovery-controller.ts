import {
	getAiConnectionApiFormat,
	redactAiConnectionBaseURL,
} from "../ai/ai-connection-diagnostic";
import {
	formatSafeAiModelDiscoveryEndpointPath,
	type AiModelDiscoveryResult,
} from "../ai/ai-model-discovery";
import type { AiConnectionModel, AiSettingsSnapshot } from "../ai/ai-settings-store";
import {
	getCredentialPolicyForSnapshot,
	getModelDiscoveryForSnapshot,
} from "./ai-settings-form-draft";
import type { ConsoleAiSettingsFormDraft } from "./ai-settings-state";

export interface AiSettingsModelDiscoveryController {
	resetForConnectionChange(): void;
	trigger(mode: "manual" | "auto"): void;
}

export function createAiSettingsModelDiscoveryController({
	initialAiModelDiscoveryResult,
	initialIsDiscoveringAiModels,
	isModelManagementForm,
	aiModelDiscoverer,
	getDiscoverySnapshot,
	getDraftApiKey,
	getModelInput,
	getModelItems,
	setModelItems,
	ensureModelMetadata,
	updateFormDraft,
	setAiModelDiscoveryResult,
	setIsDiscoveringAiModels,
	syncMarkupPreservingDialogScroll,
}: {
	initialAiModelDiscoveryResult: AiModelDiscoveryResult | null;
	initialIsDiscoveringAiModels: boolean;
	isModelManagementForm: boolean;
	aiModelDiscoverer: (
		input: AiSettingsSnapshot,
	) => Promise<AiModelDiscoveryResult>;
	getDiscoverySnapshot: () => ConsoleAiSettingsFormDraft | null;
	getDraftApiKey: () => string | undefined;
	getModelInput: () => HTMLInputElement | null;
	getModelItems: () => string[];
	setModelItems: (modelItems: string[]) => void;
	ensureModelMetadata: (
		modelId: string,
		metadata?: Partial<AiConnectionModel>,
	) => void;
	updateFormDraft: () => void;
	setAiModelDiscoveryResult: (
		aiModelDiscoveryResult: AiModelDiscoveryResult | null,
	) => void;
	setIsDiscoveringAiModels: (isDiscoveringAiModels: boolean) => void;
	syncMarkupPreservingDialogScroll: () => void;
}): AiSettingsModelDiscoveryController {
	let isDiscoveringAiModels = initialIsDiscoveringAiModels;
	let hasAutoDiscoveredDefaultModels = initialAiModelDiscoveryResult !== null;

	const resetForConnectionChange = (): void => {
		hasAutoDiscoveredDefaultModels = false;
		setAiModelDiscoveryResult(null);
	};

	const trigger = (mode: "manual" | "auto"): void => {
		if (isDiscoveringAiModels) {
			return;
		}

		if (mode === "auto" && hasAutoDiscoveredDefaultModels) {
			return;
		}

		const discoverySnapshot = getDiscoverySnapshot();
		const modelInput = getModelInput();
		if (!discoverySnapshot || !modelInput) {
			return;
		}

		const draftApiKey = getDraftApiKey();
		const discoveryRequest = {
			...discoverySnapshot,
			...(draftApiKey ? { apiKey: draftApiKey } : {}),
			credentialPolicy: getCredentialPolicyForSnapshot(discoverySnapshot),
			modelDiscovery:
				discoverySnapshot.modelDiscovery ??
				getModelDiscoveryForSnapshot(discoverySnapshot),
		};

		if (discoveryRequest.modelDiscovery?.type === "none") {
			if (mode === "auto") {
				hasAutoDiscoveredDefaultModels = true;
			}
			if (mode === "manual") {
				setAiModelDiscoveryResult({
					ok: false,
					providerId: discoveryRequest.providerId,
					baseURL: redactAiConnectionBaseURL(discoveryRequest.baseURL),
					apiFormat: getAiConnectionApiFormat(
						discoveryRequest.providerId,
						discoveryRequest.modelId,
						discoveryRequest.apiFormat,
					),
					models: [],
					errorKind: "unsupported-capability",
				});
				syncMarkupPreservingDialogScroll();
			}
			return;
		}

		if (mode === "auto") {
			hasAutoDiscoveredDefaultModels = true;
		}
		isDiscoveringAiModels = true;
		setIsDiscoveringAiModels(true);
		syncMarkupPreservingDialogScroll();

		void aiModelDiscoverer(discoveryRequest)
			.then((result) => {
				setAiModelDiscoveryResult(result);
				if (!result.ok) {
					return;
				}

				const previousModelCount = getModelItems().length;
				let nextModelItems = getModelItems();
				let updatedModelMetadata = false;
				result.models.forEach((model) => {
					if (model.id && isModelManagementForm && !nextModelItems.includes(model.id)) {
						nextModelItems = [...nextModelItems, model.id];
					}
					if (model.id) {
						updatedModelMetadata = true;
						ensureModelMetadata(model.id, {
							displayName: model.displayName,
							enabled: isModelManagementForm || nextModelItems.includes(model.id),
							source: "remote",
							contextWindowTokens: model.contextWindowTokens,
							maxOutputTokens: model.maxOutputTokens,
							supportsToolCalls: model.supportsToolCalls,
							supportsVision: model.supportsVision,
							lastSeenAt: result.lastSeenAt,
						});
					}
				});
				setModelItems(nextModelItems);

				if (!modelInput.value.trim()) {
					modelInput.value = nextModelItems[0] ?? "";
				}

				if (updatedModelMetadata || nextModelItems.length !== previousModelCount) {
					updateFormDraft();
				}
			})
			.catch(() => {
				const failedResult: AiModelDiscoveryResult = {
					ok: false,
					providerId: discoveryRequest.providerId,
					baseURL: redactAiConnectionBaseURL(discoveryRequest.baseURL),
					apiFormat: getAiConnectionApiFormat(
						discoveryRequest.providerId,
						discoveryRequest.modelId,
						discoveryRequest.apiFormat,
					),
					endpointPath: formatSafeAiModelDiscoveryEndpointPath(
						discoveryRequest.modelDiscovery,
					),
					models: [],
					errorKind: "provider-unavailable",
				};
				setAiModelDiscoveryResult(failedResult);
			})
			.finally(() => {
				isDiscoveringAiModels = false;
				setIsDiscoveringAiModels(false);
				syncMarkupPreservingDialogScroll();
			});
	};

	return {
		resetForConnectionChange,
		trigger,
	};
}
