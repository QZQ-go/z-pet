import type { AiCredentialStore } from "../ai/ai-credential-store";
import { listAiProviders } from "../ai/ai-provider-registry";
import type { AiSettingsSnapshot } from "../ai/ai-settings-store";
import { getCredentialPolicyForSnapshot } from "./ai-settings-form-draft";
import {
	getDefaultApiBaseURLForSettings,
	getServicePresetForSettings,
	validateAiApiBaseURLInput,
} from "./ai-settings-render-utils";
import type { ConsoleAiSettingsFormDraft } from "./ai-settings-state";

export function createAiSettingsFormValidation({
	root,
	readDraft,
	aiCredentialStore,
	providerSelect,
	modelInput,
	apiKeyInput,
	baseUrlInput,
	testSaveConfigurationAction,
	setAiSettingsFormHasDraftApiKey,
}: {
	root: HTMLElement;
	readDraft: () => ConsoleAiSettingsFormDraft;
	aiCredentialStore: AiCredentialStore;
	providerSelect: HTMLSelectElement | HTMLInputElement | null;
	modelInput: HTMLInputElement | null;
	apiKeyInput: HTMLInputElement | null;
	baseUrlInput: HTMLInputElement | null;
	testSaveConfigurationAction: HTMLButtonElement | null;
	setAiSettingsFormHasDraftApiKey: (hasDraftApiKey: boolean) => void;
}) {
	const testSaveDisabledReason = root.querySelector<HTMLElement>(
		"[data-ai-test-save-disabled-reason]",
	);

	const updateFieldFeedback = (
		field: "credential" | "baseURL" | "modelId",
		message: string | null,
	): void => {
		const feedback = root.querySelector<HTMLElement>(
			`[data-ai-field-feedback="${field}"]`,
		);

		if (!feedback) {
			return;
		}

		feedback.textContent = message ?? "";
		feedback.hidden = !message;
	};

	const getTestSaveBlockerMessage = (): {
		field: "credential" | "baseURL" | "modelId";
		message: string;
	} | null => {
		if (!providerSelect || !modelInput) {
			return null;
		}

		const draft = readDraft();
		const credentialPolicy = getCredentialPolicyForSnapshot(draft);
		const hasCredential = credentialPolicy !== "required"
			|| Boolean(apiKeyInput?.value.trim())
			|| (!draft.clearStoredCredential && aiCredentialStore.getCredentialStatus(
				draft.credentialRef ?? draft.providerId,
				providerSelect.value as AiSettingsSnapshot["providerId"],
			).status === "configured");

		if (!hasCredential) {
			return {
				field: "credential",
				message: "缺少 API Key，填写后才能测试连接。",
			};
		}

		// ZP-2026-0087：空地址与协议/格式错误在测试前明确指出（地址栏未渲染时不适用）。
		if (baseUrlInput) {
			const provider = listAiProviders().find(
				(candidate) => candidate.id === draft.providerId,
			);
			const defaultBaseURL = getDefaultApiBaseURLForSettings(
				provider,
				getServicePresetForSettings(draft),
			);

			if (!baseUrlInput.value.trim() && !defaultBaseURL?.trim()) {
				return {
					field: "baseURL",
					message: "缺少 API 地址，填写服务商 API 根地址后才能测试。",
				};
			}

			// 校验原始输入：草稿中的地址已经过规范化，端点后缀会被提前剥掉。
			const baseURLValidation = validateAiApiBaseURLInput(baseUrlInput.value);
			if (baseURLValidation?.severity === "error") {
				return {
					field: "baseURL",
					message: baseURLValidation.message,
				};
			}
		}

		if (!modelInput.value.trim()) {
			return {
				field: "modelId",
				message: "需要选择或输入测试模型后才能测试。",
			};
		}

		return null;
	};

	// ZP-2026-0087：规范化说明（端点后缀/尾斜杠保存时自动去掉），不阻断但保存前可见。
	// 草稿地址已被规范化，这里校验原始输入才能看到用户刚粘贴的端点后缀。
	const getTestSaveNoticeMessage = (): string | null => {
		if (!baseUrlInput) {
			return null;
		}

		const baseURLValidation = validateAiApiBaseURLInput(baseUrlInput.value);
		return baseURLValidation?.severity === "note" ? baseURLValidation.message : null;
	};

	// 仅保存路径的硬校验：协议/格式错误的地址不允许落盘。
	const getBaseURLSaveError = (): string | null => {
		const baseURLValidation = validateAiApiBaseURLInput(readDraft().baseURL);
		return baseURLValidation?.severity === "error" ? baseURLValidation.message : null;
	};

	const updateTestSaveControls = (): void => {
		const blocker = getTestSaveBlockerMessage();
		const notice = blocker ? null : getTestSaveNoticeMessage();

		if (testSaveConfigurationAction) {
			testSaveConfigurationAction.disabled = Boolean(blocker);
		}

		if (testSaveDisabledReason) {
			testSaveDisabledReason.textContent = blocker?.message ?? notice ?? "";
			testSaveDisabledReason.hidden = !blocker && !notice;
		}

		updateFieldFeedback("credential", null);
		updateFieldFeedback("baseURL", null);
		updateFieldFeedback("modelId", null);
		setAiSettingsFormHasDraftApiKey(Boolean(apiKeyInput?.value.trim()));
	};

	return {
		hasTestSaveBlocker: () => Boolean(getTestSaveBlockerMessage()),
		updateTestSaveControls,
		readSaveValidationError(editingConfigurationId: string | null, modelCount: number): string | null {
			const reasoningInput = root.querySelector<HTMLInputElement | HTMLTextAreaElement>("[data-ai-model-reasoning]:invalid");
			return reasoningInput?.validationMessage || getBaseURLSaveError()
				|| (!editingConfigurationId && modelCount === 0 ? "至少选择一个要添加的模型。" : null);
		},
		onSaveValidationError(message: string): void {
			updateTestSaveControls();
			updateFieldFeedback("baseURL", message);
		},
	};
}
