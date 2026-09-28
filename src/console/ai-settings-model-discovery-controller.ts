import {
	getAiConnectionApiFormat,
	redactAiConnectionBaseURL,
} from "../ai/ai-connection-diagnostic";
import {
	createAiConnectionDiscoveryRecordFromResult,
	formatSafeAiModelDiscoveryEndpointPath,
	type AiModelDiscoveryResult,
} from "../ai/ai-model-discovery";
import type {
	AiConnectionDiscoveryRecord,
	AiConnectionModel,
	AiSettingsSnapshot,
} from "../ai/ai-settings-store";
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
	aiModelDiscoverer,
	getDiscoverySnapshot,
	getDraftApiKey,
	getModelInput,
	getModelItems,
	ensureModelMetadata,
	setDiscoveryRecord,
	updateFormDraft,
	setAiModelDiscoveryResult,
	setIsDiscoveringAiModels,
	syncMarkupPreservingDialogScroll,
}: {
	initialAiModelDiscoveryResult: AiModelDiscoveryResult | null;
	initialIsDiscoveringAiModels: boolean;
	aiModelDiscoverer: (
		input: AiSettingsSnapshot,
	) => Promise<AiModelDiscoveryResult>;
	getDiscoverySnapshot: () => ConsoleAiSettingsFormDraft | null;
	getDraftApiKey: () => string | undefined;
	getModelInput: () => HTMLInputElement | null;
	getModelItems: () => string[];
	ensureModelMetadata: (
		modelId: string,
		metadata?: Partial<AiConnectionModel>,
	) => void;
	/** ZP-2026-0088：把连接级发现状态写进表单草稿，随保存持久化；undefined 表示清除。 */
	setDiscoveryRecord: (record: AiConnectionDiscoveryRecord | undefined) => void;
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
		// ZP-2026-0088：端点 / 凭据 / 协议变化后，旧刷新状态不再描述当前连接，清除草稿记录。
		setDiscoveryRecord(undefined);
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
				// ZP-2026-0088：无论成败都记录这次刷新；失败不清除既有模型与历史目录版本。
				setDiscoveryRecord(createAiConnectionDiscoveryRecordFromResult(result));
				if (!result.ok) {
					return;
				}

				const previousModelCount = getModelItems().length;
				let updatedModelMetadata = false;
				result.models.forEach((model) => {
					if (!model.id) {
						return;
					}

					// ZP-2026-0088：远端结果一律先成为候选——不加入启用列表，
					// enabled 保持既有状态（新模型为未启用），由用户勾选或批量启用。
					updatedModelMetadata = true;
					ensureModelMetadata(model.id, {
						displayName: model.displayName,
						enabled: getModelItems().includes(model.id),
						source: "remote",
						contextWindowTokens: model.contextWindowTokens,
						maxOutputTokens: model.maxOutputTokens,
						supportsToolCalls: model.supportsToolCalls,
						supportsVision: model.supportsVision,
						lastSeenAt: result.lastSeenAt,
					});
				});

				if (!modelInput.value.trim()) {
					modelInput.value = getModelItems()[0] ?? "";
				}

				if (updatedModelMetadata || getModelItems().length !== previousModelCount) {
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
				setDiscoveryRecord(
					createAiConnectionDiscoveryRecordFromResult(failedResult),
				);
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
