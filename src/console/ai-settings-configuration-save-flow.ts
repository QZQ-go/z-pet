import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type {
	AiSettingsConfiguration,
	AiSettingsSnapshot,
	AiSettingsStore,
} from "../ai/ai-settings-store";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import {
	createAiSettingsConnectionTestFailureDiagnostic,
	createAiSettingsConnectionTestSnapshot,
} from "./ai-settings-connection-test-actions";
import { createSnapshotFromConfiguration } from "./ai-settings-form-draft";
import type { ConsoleAiSettingsFormDraft } from "./ai-settings-state";
import type { PetConsoleToastController } from "./pet-console-toast";

export interface AiSettingsConfigurationSaveFlowController {
	saveConfiguration(options: {
		closeForm: boolean;
		showToast: boolean;
	}): Promise<AiSettingsConfiguration | null>;
	testAndSaveConfiguration(): void;
}

export function createAiSettingsConfigurationSaveFlowController({
	initialIsTestingAiConnection,
	editingConfigurationId,
	aiSettingsStore,
	aiCredentialStore,
	aiConnectionTester,
	readDraft,
	readApiKey,
	clearApiKeyInput,
	readSaveValidationError,
	onSaveValidationError,
	refreshDraftFromSettings,
	hasTestSaveBlocker,
	updateTestSaveControls,
	setAiSettings,
	setAiSettingsFormDraft,
	setAiSettingsFormHasDraftApiKey,
	setAiModelDiscoveryResult,
	setAiConnectionDiagnostic,
	setAiSettingsFormModeClosed,
	setIsTestingAiConnection,
	isCurrentForm,
	onFormClosed,
	syncMarkup,
	syncMarkupPreservingDialogScroll,
	toastController,
}: {
	initialIsTestingAiConnection: boolean;
	editingConfigurationId: string | null;
	aiSettingsStore: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	aiConnectionTester: (
		input: AiSettingsSnapshot,
	) => Promise<AiConnectionDiagnostic>;
	readDraft: () => ConsoleAiSettingsFormDraft;
	readApiKey: () => string;
	clearApiKeyInput: () => void;
	/** ZP-2026-0087：仅保存路径的硬校验（如协议/格式错误的 API 地址）。 */
	readSaveValidationError: () => string | null;
	onSaveValidationError?: (message: string) => void;
	refreshDraftFromSettings: (
		aiSettings: AiSettingsSnapshot,
	) => ConsoleAiSettingsFormDraft;
	hasTestSaveBlocker: () => boolean;
	updateTestSaveControls: () => void;
	setAiSettings: (aiSettings: AiSettingsSnapshot) => void;
	setAiSettingsFormDraft: (aiSettingsFormDraft: ConsoleAiSettingsFormDraft) => void;
	setAiSettingsFormHasDraftApiKey: (aiSettingsFormHasDraftApiKey: boolean) => void;
	setAiModelDiscoveryResult: (
		aiModelDiscoveryResult: import("../ai/ai-model-discovery").AiModelDiscoveryResult | null,
	) => void;
	setAiConnectionDiagnostic: (
		aiConnectionDiagnostic: AiConnectionDiagnostic | null,
	) => void;
	setAiSettingsFormModeClosed: () => void;
	setIsTestingAiConnection: (isTestingAiConnection: boolean) => void;
	isCurrentForm?: () => boolean;
	onFormClosed?: () => void;
	syncMarkup: () => void;
	syncMarkupPreservingDialogScroll: () => void;
	toastController: PetConsoleToastController;
}): AiSettingsConfigurationSaveFlowController {
	let isTestingAiConnection = initialIsTestingAiConnection;

	const showSaveFailureToast = (): void => {
		toastController.show({
			title: "AI 配置保存失败",
			message: "配置或本机 Key 暂时无法保存，请检查连接与存储后重试。",
		});
	};

	const showPersistenceFailureToast = (): void => {
		toastController.show({
			title: "AI 配置未能写入本机磁盘",
			message: "配置已在当前会话生效，但写入磁盘失败，重启后可能丢失；请检查本机存储后重试。",
		});
	};

	const saveConfiguration = async ({
		closeForm,
		showToast,
	}: {
		closeForm: boolean;
		showToast: boolean;
	}): Promise<AiSettingsConfiguration | null> => {
		// ZP-2026-0087：协议/格式错误的 API 地址不允许落盘，先于任何写入明确指出。
		const saveValidationError = readSaveValidationError();
		if (saveValidationError) {
			onSaveValidationError?.(saveValidationError);
			toastController.show({
				title: "API 地址无法保存",
				message: saveValidationError,
			});
			return null;
		}

		let savedConfiguration: AiSettingsConfiguration;

		try {
			savedConfiguration = aiSettingsStore.saveConfiguration({ ...readDraft(), ...(editingConfigurationId ? { id: editingConfigurationId } : {}) });
		} catch {
			showSaveFailureToast();
			return null;
		}

		const apiKey = readApiKey();

		try {
			if (apiKey.length > 0) {
				await aiCredentialStore.setCredential(savedConfiguration.credentialRef, apiKey);
			}
		} catch {
			// The connection is already committed. Without any usable key it would linger as a
			// keyless "ghost" connection behind the failure toast, so roll it back; an earlier
			// key that still works keeps the connection alive.
			// ZP-2026-0085：回滚检查只用存在性状态，不读取明文 key。
			if (aiCredentialStore.getCredentialStatus(savedConfiguration.credentialRef, savedConfiguration.providerId).status !== "configured") {
				aiSettingsStore.deleteConfiguration(savedConfiguration.id);
			}
			showSaveFailureToast();
			return null;
		}

		try {
			await aiSettingsStore.flush?.();
		} catch {
			showPersistenceFailureToast();
			return null;
		}
		// A slow flush can finish after the user cancelled this dialog and opened
		// another model editor. Keep the store result, but never close or repaint
		// the newer form with the stale draft.
		if (isCurrentForm && !isCurrentForm()) {
			if (showToast) {
				toastController.show({
					title: "AI 配置已保存",
					message: "连接和模型已保存。",
					tone: "success",
				});
			}
			return savedConfiguration;
		}

		const nextAiSettings = {
			...createSnapshotFromConfiguration(savedConfiguration),
			modelIds: savedConfiguration.modelIds,
			models: savedConfiguration.models,
		};
		const nextDraft = refreshDraftFromSettings(nextAiSettings);
		setAiSettings(nextAiSettings);
		setAiSettingsFormDraft(nextDraft);
		setAiSettingsFormHasDraftApiKey(false);
		clearApiKeyInput();
		setAiModelDiscoveryResult(null);
		if (closeForm) {
			setAiConnectionDiagnostic(null);
			setAiSettingsFormModeClosed();
			syncMarkup();
			onFormClosed?.();
		}
		if (showToast) {
			toastController.show({
				title: "AI 配置已保存",
				message: "连接和模型已保存。",
				tone: "success",
			});
		}
		return savedConfiguration;
	};

	const testSavedConfiguration = (
		configuration: AiSettingsConfiguration,
	): Promise<AiConnectionDiagnostic> => {
		return aiConnectionTester(
			createAiSettingsConnectionTestSnapshot(configuration),
		).catch(() =>
			createAiSettingsConnectionTestFailureDiagnostic(configuration),
		).then((diagnostic) => {
			aiSettingsStore.recordConnectionTest(configuration.id, { ...diagnostic, testedAt: new Date().toISOString() }, configuration.testRevision);
			return diagnostic;
		});
	};

	const testAndSaveConfiguration = (): void => {
		if (isTestingAiConnection) {
			return;
		}

		if (hasTestSaveBlocker()) {
			updateTestSaveControls();
			return;
		}

		isTestingAiConnection = true;
		let diagnosticWasSuccessful = false;
		setIsTestingAiConnection(true);
		setAiConnectionDiagnostic(null);
		syncMarkupPreservingDialogScroll();

		void saveConfiguration({ closeForm: false, showToast: false })
			.then((savedConfiguration) => (
				savedConfiguration
					? testSavedConfiguration(savedConfiguration)
					: null
			))
			.then((diagnostic) => {
				if (!diagnostic) {
					return;
				}
				if (isCurrentForm && !isCurrentForm()) return;

				setAiConnectionDiagnostic(diagnostic);
				if (diagnostic.ok) {
					diagnosticWasSuccessful = true;
					setAiSettingsFormModeClosed();
					toastController.show({
						title: "AI 连接已测试并保存",
						message: "所选模型测试通过。",
						tone: "success",
					});
				}
			})
			.finally(() => {
				isTestingAiConnection = false;
				setIsTestingAiConnection(false);
				if (diagnosticWasSuccessful || !isCurrentForm || isCurrentForm()) {
					syncMarkup();
					if (diagnosticWasSuccessful) onFormClosed?.();
				}
			});
	};

	return {
		saveConfiguration,
		testAndSaveConfiguration,
	};
}
