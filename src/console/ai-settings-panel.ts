import type {
	AiSettingsConfiguration,
	AiSettingsSnapshot,
	AiSettingsStore,
} from "../ai/ai-settings-store";
import {
	type AiConnectionDiagnostic,
	getAiConnectionApiFormat,
	getAiConnectionEndpointKind,
	redactAiConnectionBaseURL,
} from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { listAiProviders } from "../ai/ai-provider-registry";
import { sanitizeAiSettingsSnapshot } from "../ai/ai-settings-store";
import type { ConsoleAiSettingsFormMode } from "./ai-settings-state";
import type { PetConsoleToastController } from "./pet-console-toast";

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
	setAiSettingsFormMode: (
		aiSettingsFormMode: ConsoleAiSettingsFormMode,
		editingConfigurationId?: string | null,
	) => void;
	setAiConnectionDiagnostic: (
		aiConnectionDiagnostic: AiConnectionDiagnostic | null,
	) => void;
	setIsTestingAiConnection: (isTestingAiConnection: boolean) => void;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
}

function readAiSettingsFormDraft({
	serviceNameInput,
	providerSelect,
	modelInput,
	apiFormatSelect,
	baseUrlInput,
}: {
	serviceNameInput: HTMLInputElement | null;
	providerSelect: HTMLSelectElement;
	modelInput: HTMLInputElement;
	apiFormatSelect: HTMLSelectElement | null;
	baseUrlInput: HTMLInputElement | null;
}): AiSettingsSnapshot {
	return sanitizeAiSettingsSnapshot({
		serviceName: serviceNameInput?.value,
		providerId: providerSelect.value,
		modelId: modelInput.value,
		apiFormat: apiFormatSelect?.disabled ? undefined : apiFormatSelect?.value,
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
	setAiSettingsFormMode,
	setAiConnectionDiagnostic,
	setIsTestingAiConnection,
	syncMarkup,
	toastController,
}: MountAiSettingsPanelInteractionsOptions): void {
	let aiSettingsFormDraft = initialAiSettingsFormDraft;
	let isTestingAiConnection = initialIsTestingAiConnection;

	const openFormActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-settings-form-open]"),
	);
	const cancelFormActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-settings-form-cancel]"),
	);
	const providerSelect = root.querySelector<HTMLSelectElement>(
		'[data-ai-setting="providerId"]',
	);
	const serviceNameInput = root.querySelector<HTMLInputElement>(
		'[data-ai-setting="serviceName"]',
	);
	const modelInput = root.querySelector<HTMLInputElement>(
		'[data-ai-setting="modelId"]',
	);
	const baseUrlInput = root.querySelector<HTMLInputElement>(
		'[data-ai-setting="baseURL"]',
	);
	const apiFormatSelect = root.querySelector<HTMLSelectElement>(
		'[data-ai-setting="apiFormat"]',
	);
	const apiKeyInput = root.querySelector<HTMLInputElement>(
		"[data-ai-credential-input]",
	);
	const saveConfigurationAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-configuration-save]",
	);
	const aiSettingsForm = root.querySelector<HTMLFormElement>(
		"[data-ai-settings-form]",
	);
	const activateConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-activate]"),
	);
	const deactivateConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>(
			"[data-ai-configuration-deactivate]",
		),
	);
	const editConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-edit]"),
	);
	const addModelActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-add-model]"),
	);
	const deleteConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-delete]"),
	);
	const testConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-test]"),
	);
	const modelSelectActions = Array.from(
		root.querySelectorAll<HTMLSelectElement>("[data-ai-configuration-model-select]"),
	);

	openFormActions.forEach((action) => {
		action.addEventListener("click", () => {
			const mode =
				action.dataset.aiSettingsFormOpen === "edit" ? "edit" : "create";
			aiSettingsFormDraft = aiSettingsStore.getSnapshot();
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiSettingsFormMode(mode);
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
	});

	editConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			const configuration = readConfigurationById({
				aiSettingsStore,
				configurationId: action.dataset.aiConfigurationEdit,
			});

			if (!configuration) {
				return;
			}

			aiSettingsFormDraft = createSnapshotFromConfiguration(configuration);
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiSettingsFormMode("edit", configuration.id);
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
	});

	addModelActions.forEach((action) => {
		action.addEventListener("click", () => {
			const configuration = readConfigurationById({
				aiSettingsStore,
				configurationId: action.dataset.aiConfigurationAddModel,
			});

			if (!configuration) {
				return;
			}

			aiSettingsFormDraft = createSnapshotFromConfiguration(configuration);
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiSettingsFormMode("add-model");
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
	});

	cancelFormActions.forEach((action) => {
		action.addEventListener("click", () => {
			action.closest("form")?.reset();
			aiSettingsFormDraft = aiSettingsStore.getSnapshot();
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiSettingsFormMode("closed");
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
	});

	if (providerSelect && modelInput && apiKeyInput && saveConfigurationAction) {
		providerSelect.addEventListener("change", () => {
			const nextProvider = listAiProviders().find(
				(candidate) => candidate.id === providerSelect.value,
			);
			const previousProvider = listAiProviders().find(
				(candidate) => candidate.id === aiSettingsFormDraft.providerId,
			);

			if (nextProvider && nextProvider.id !== aiSettingsFormDraft.providerId) {
				const currentServiceName = serviceNameInput?.value.trim() ?? "";
				const previousServiceName =
					previousProvider?.displayName ?? aiSettingsFormDraft.providerId;

				if (
					serviceNameInput &&
					(currentServiceName.length === 0 ||
						currentServiceName === previousServiceName)
				) {
					serviceNameInput.value = nextProvider.displayName;
				}
				modelInput.value = nextProvider.defaultModelId;
				const nextApiFormatSelect = root.querySelector<HTMLSelectElement>(
					'[data-ai-setting="apiFormat"]',
				);
				if (nextApiFormatSelect) {
					nextApiFormatSelect.value = nextProvider.defaultApiFormat;
				}
				if (baseUrlInput) {
					baseUrlInput.value = nextProvider.requiresBaseUrl
						? nextProvider.defaultBaseURL ?? ""
						: "";
				}
			}

			aiSettingsFormDraft = readAiSettingsFormDraft({
				serviceNameInput,
				providerSelect,
				modelInput,
				apiFormatSelect: root.querySelector<HTMLSelectElement>(
					'[data-ai-setting="apiFormat"]',
				),
				baseUrlInput,
			});
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
		modelInput.addEventListener("input", () => {
			aiSettingsFormDraft = readAiSettingsFormDraft({
				serviceNameInput,
				providerSelect,
				modelInput,
				apiFormatSelect,
				baseUrlInput,
			});
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
		});
		baseUrlInput?.addEventListener("input", () => {
			aiSettingsFormDraft = readAiSettingsFormDraft({
				serviceNameInput,
				providerSelect,
				modelInput,
				apiFormatSelect,
				baseUrlInput,
			});
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
		});
		apiFormatSelect?.addEventListener("change", () => {
			aiSettingsFormDraft = readAiSettingsFormDraft({
				serviceNameInput,
				providerSelect,
				modelInput,
				apiFormatSelect,
				baseUrlInput,
			});
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});

		const saveConfiguration = (): void => {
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
						serviceNameInput,
						providerSelect,
						modelInput,
						apiFormatSelect,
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
					setAiSettingsFormMode("closed");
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
		};

		aiSettingsForm?.addEventListener("submit", (event) => {
			event.preventDefault();
			saveConfiguration();
		});

		saveConfigurationAction.addEventListener("click", (event) => {
			event.preventDefault();
			saveConfiguration();
		});
	}

	modelSelectActions.forEach((action) => {
		action.addEventListener("change", () => {
			const configurationId = action.dataset.aiConfigurationModelSelect;
			const modelId = action.value;

			if (!configurationId || !modelId) {
				return;
			}

			const configuration = readConfigurationById({
				aiSettingsStore,
				configurationId,
			});

			if (!configuration) {
				return;
			}

			aiSettingsStore.saveConfiguration({
				...createSnapshotFromConfiguration(configuration),
				modelId,
			});
			const nextAiSettings = aiSettingsStore.getSnapshot();
			aiSettingsFormDraft = { ...nextAiSettings };
			setAiSettings(nextAiSettings);
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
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

	deactivateConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			const configurationId = action.dataset.aiConfigurationDeactivate;

			if (!configurationId) {
				return;
			}

			aiSettingsStore.deactivateConfiguration(configurationId);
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
				apiFormat: configuration.apiFormat,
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
						apiFormat: getAiConnectionApiFormat(
							configuration.providerId,
							configuration.modelId,
							configuration.apiFormat,
						),
						endpointKind: getAiConnectionEndpointKind(
							configuration.providerId,
							configuration.modelId,
							configuration.apiFormat,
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

function readConfigurationById({
	aiSettingsStore,
	configurationId,
}: {
	aiSettingsStore: AiSettingsStore;
	configurationId: string | undefined;
}): AiSettingsConfiguration | null {
	if (!configurationId) {
		return null;
	}

	return (
		aiSettingsStore
			.getConfigurations()
			.find((candidate) => candidate.id === configurationId) ?? null
	);
}

function createSnapshotFromConfiguration(
	configuration: AiSettingsConfiguration,
): AiSettingsSnapshot {
	const snapshot: AiSettingsSnapshot = {
		providerId: configuration.providerId,
		serviceName: configuration.serviceName,
		modelId: configuration.modelId,
	};

	if (configuration.apiFormat) {
		snapshot.apiFormat = configuration.apiFormat;
	}

	if (configuration.baseURL) {
		snapshot.baseURL = configuration.baseURL;
	}

	return snapshot;
}
