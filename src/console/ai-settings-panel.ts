import type {
	AiSettingsSnapshot,
	AiSettingsStore,
} from "../ai/ai-settings-store";
import {
	type AiConnectionDiagnostic,
	getAiConnectionEndpointKind,
	redactAiConnectionBaseURL,
} from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { listAiProviders } from "../ai/ai-provider-registry";
import { sanitizeAiSettingsSnapshot } from "../ai/ai-settings-store";
import type { PetConsoleToastController } from "../pet-console-toast";

export interface MountAiSettingsPanelInteractionsOptions {
	root: HTMLElement;
	aiSettingsStore: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	aiConnectionTester: (
		input: AiSettingsSnapshot,
	) => Promise<AiConnectionDiagnostic>;
	initialAiSettingsFormDraft: AiSettingsSnapshot;
	initialIsTestingAiConnection: boolean;
	setAiSettings: (aiSettings: AiSettingsSnapshot) => void;
	setAiSettingsFormDraft: (aiSettingsFormDraft: AiSettingsSnapshot) => void;
	setAiConnectionDiagnostic: (
		aiConnectionDiagnostic: AiConnectionDiagnostic | null,
	) => void;
	setIsTestingAiConnection: (isTestingAiConnection: boolean) => void;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
}

function readAiSettingsFormDraft({
	providerSelect,
	modelInput,
	baseUrlInput,
}: {
	providerSelect: HTMLSelectElement;
	modelInput: HTMLInputElement;
	baseUrlInput: HTMLInputElement | null;
}): AiSettingsSnapshot {
	return sanitizeAiSettingsSnapshot({
		providerId: providerSelect.value,
		modelId: modelInput.value,
		baseURL: baseUrlInput?.value,
	});
}

export function mountAiSettingsPanelInteractions({
	root,
	aiSettingsStore,
	aiCredentialStore,
	aiConnectionTester,
	initialAiSettingsFormDraft,
	initialIsTestingAiConnection,
	setAiSettings,
	setAiSettingsFormDraft,
	setAiConnectionDiagnostic,
	setIsTestingAiConnection,
	syncMarkup,
	toastController,
}: MountAiSettingsPanelInteractionsOptions): void {
	let aiSettingsFormDraft = initialAiSettingsFormDraft;
	let isTestingAiConnection = initialIsTestingAiConnection;

	const providerSelect = root.querySelector<HTMLSelectElement>(
		'[data-ai-setting="providerId"]',
	);
	const modelInput = root.querySelector<HTMLInputElement>(
		'[data-ai-setting="modelId"]',
	);
	const baseUrlInput = root.querySelector<HTMLInputElement>(
		'[data-ai-setting="baseURL"]',
	);
	const apiKeyInput = root.querySelector<HTMLInputElement>(
		"[data-ai-credential-input]",
	);
	const saveConfigurationAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-configuration-save]",
	);
	const activateConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-activate]"),
	);
	const deleteConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-delete]"),
	);
	const testConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-test]"),
	);

	if (!providerSelect || !modelInput || !apiKeyInput || !saveConfigurationAction) {
		throw new Error("Console AI settings controls failed to mount");
	}

	providerSelect.addEventListener("change", () => {
		const nextProvider = listAiProviders().find(
			(candidate) => candidate.id === providerSelect.value,
		);

		if (nextProvider && nextProvider.id !== aiSettingsFormDraft.providerId) {
			modelInput.value = nextProvider.defaultModelId;
		}

		aiSettingsFormDraft = readAiSettingsFormDraft({
			providerSelect,
			modelInput,
			baseUrlInput,
		});
		setAiSettingsFormDraft(aiSettingsFormDraft);
		setAiConnectionDiagnostic(null);
		syncMarkup();
	});
	modelInput.addEventListener("input", () => {
		aiSettingsFormDraft = readAiSettingsFormDraft({
			providerSelect,
			modelInput,
			baseUrlInput,
		});
		setAiSettingsFormDraft(aiSettingsFormDraft);
		setAiConnectionDiagnostic(null);
	});
	baseUrlInput?.addEventListener("input", () => {
		aiSettingsFormDraft = readAiSettingsFormDraft({
			providerSelect,
			modelInput,
			baseUrlInput,
		});
		setAiSettingsFormDraft(aiSettingsFormDraft);
		setAiConnectionDiagnostic(null);
	});

	saveConfigurationAction.addEventListener("click", () => {
		const showSaveFailureToast = (): void => {
			toastController.show({
				title: "AI 配置保存失败",
				message: "本机 key 暂时无法写入，请检查凭据存储权限后重试。",
			});
		};

		let savedConfiguration: AiSettingsSnapshot;
		let saveCredential: Promise<void>;

		try {
			savedConfiguration = aiSettingsStore.saveConfiguration(
				readAiSettingsFormDraft({
					providerSelect,
					modelInput,
					baseUrlInput,
				}),
			);
			const apiKey = apiKeyInput.value.trim();
			saveCredential =
				apiKey.length > 0
					? Promise.resolve(
							aiCredentialStore.setCredential(
								savedConfiguration.providerId,
								apiKey,
							),
						)
					: Promise.resolve();
		} catch {
			showSaveFailureToast();
			return;
		}

		void saveCredential
			.then(() => {
				const nextAiSettings = aiSettingsStore.getSnapshot();
				aiSettingsFormDraft = { ...nextAiSettings };
				setAiSettings(nextAiSettings);
				setAiSettingsFormDraft(aiSettingsFormDraft);
				apiKeyInput.value = "";
				setAiConnectionDiagnostic(null);
				syncMarkup();
				toastController.show({
					title: "AI 配置已保存",
					message: "已更新默认 provider、模型和本机 key 状态。",
					tone: "success",
				});
			})
			.catch(showSaveFailureToast);
	});

	activateConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			const configurationId = action.dataset.aiConfigurationActivate;

			if (!configurationId) {
				return;
			}

			aiSettingsStore.activateConfiguration(configurationId);
			const nextAiSettings = aiSettingsStore.getSnapshot();
			aiSettingsFormDraft = { ...nextAiSettings };
			setAiSettings(nextAiSettings);
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
	});

	deleteConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			const configurationId = action.dataset.aiConfigurationDelete;

			if (!configurationId) {
				return;
			}

			aiSettingsStore.deleteConfiguration(configurationId);
			const nextAiSettings = aiSettingsStore.getSnapshot();
			aiSettingsFormDraft = { ...nextAiSettings };
			setAiSettings(nextAiSettings);
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
	});

	testConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			if (isTestingAiConnection) {
				return;
			}

			const configurationId = action.dataset.aiConfigurationTest;
			const configuration = aiSettingsStore
				.getConfigurations()
				.find((candidate) => candidate.id === configurationId);

			if (!configuration) {
				return;
			}

			isTestingAiConnection = true;
			setIsTestingAiConnection(true);
			syncMarkup();
			const connectionTestSnapshot: AiSettingsSnapshot = {
				providerId: configuration.providerId,
				modelId: configuration.modelId,
			};

			if (configuration.baseURL) {
				connectionTestSnapshot.baseURL = configuration.baseURL;
			}

			void aiConnectionTester(connectionTestSnapshot)
				.then((diagnostic) => {
					setAiConnectionDiagnostic(diagnostic);
				})
				.catch(() => {
					const diagnostic: AiConnectionDiagnostic = {
						ok: false,
						providerId: configuration.providerId,
						modelId: configuration.modelId,
						baseURL: redactAiConnectionBaseURL(configuration.baseURL),
						endpointKind: getAiConnectionEndpointKind(
							configuration.providerId,
							configuration.modelId,
						),
						credentialSource: "missing",
						errorKind: "provider-unavailable",
					};

					setAiConnectionDiagnostic(diagnostic);
				})
				.finally(() => {
					isTestingAiConnection = false;
					setIsTestingAiConnection(false);
					syncMarkup();
				});
		});
	});
}
