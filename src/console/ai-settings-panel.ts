import type {
	AiSettingsConfiguration,
	AiSettingsSnapshot,
	AiSettingsStore,
} from "../ai/ai-settings-store";
import {
	type AiConnectionDiagnostic,
	getAiConnectionApiFormat,
	redactAiConnectionBaseURL,
} from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import {
	formatSafeAiModelDiscoveryEndpointPath,
	type AiModelDiscoveryResult,
} from "../ai/ai-model-discovery";
import { listAiProviders } from "../ai/ai-provider-registry";
import {
	getAiServicePreset,
	isAiServicePresetId,
} from "../ai/ai-service-preset-catalog";
import {
	createConsoleAiSettingsFormDraft,
	type ConsoleAiSettingsFormDraft,
	type ConsoleAiSettingsFormMode,
	type ConsoleAiSettingsPage,
	type ConsoleAiSettingsFormStage,
} from "./ai-settings-state";
import {
	createDraftFromConfiguration,
	createSnapshotFromConfiguration,
	getCredentialPolicyForSnapshot,
	getModelDiscoveryForSnapshot,
	readAiSettingsFormDraft,
	readConfigurationById,
} from "./ai-settings-form-draft";
import {
	createAiSettingsConnectionTestFailureDiagnostic,
	createAiSettingsConnectionTestSnapshot,
} from "./ai-settings-connection-test-actions";
import {
	formatAiConnectionDiagnosticClipboardSummary,
	formatAiConnectionDiagnosticToastMessage,
	formatAiConnectionDiagnosticToastTitle,
} from "./ai-settings-diagnostics";
import { createAiSettingsModelManagerController } from "./ai-settings-model-manager-interactions";
import { createAiSettingsSelectMenuController } from "./ai-settings-select-menu-interactions";
import type { PetConsoleToastController } from "./pet-console-toast";

export interface MountAiSettingsPanelInteractionsOptions {
	root: HTMLElement;
	signal?: AbortSignal;
	aiSettingsStore: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	aiConnectionTester: (
		input: AiSettingsSnapshot,
	) => Promise<AiConnectionDiagnostic>;
	aiModelDiscoverer: (
		input: AiSettingsSnapshot,
	) => Promise<AiModelDiscoveryResult>;
	initialAiSettingsFormDraft: ConsoleAiSettingsFormDraft;
	initialAiSettingsFormStage: ConsoleAiSettingsFormStage;
	initialAiSettingsPage: ConsoleAiSettingsPage;
	initialOpenAiConfigurationMenuId: string | null;
	initialAiConfigurationOverviewId: string | null;
	initialAiModelDiscoveryResult: AiModelDiscoveryResult | null;
	initialIsTestingAiConnection: boolean;
	initialIsDiscoveringAiModels: boolean;
	setAiSettings: (aiSettings: AiSettingsSnapshot) => void;
	setAiSettingsFormDraft: (aiSettingsFormDraft: ConsoleAiSettingsFormDraft) => void;
	setAiSettingsFormMode: (
		aiSettingsFormMode: ConsoleAiSettingsFormMode,
		editingConfigurationId?: string | null,
	) => void;
	setAiSettingsFormStage: (aiSettingsFormStage: ConsoleAiSettingsFormStage) => void;
	setAiSettingsPage: (aiSettingsPage: ConsoleAiSettingsPage) => void;
	setOpenAiConfigurationMenuId: (openAiConfigurationMenuId: string | null) => void;
	setAiConfigurationOverviewId: (aiConfigurationOverviewId: string | null) => void;
	setAiSettingsFormHasDraftApiKey: (aiSettingsFormHasDraftApiKey: boolean) => void;
	setAiConnectionDiagnostic: (
		aiConnectionDiagnostic: AiConnectionDiagnostic | null,
	) => void;
	setAiModelDiscoveryResult: (
		aiModelDiscoveryResult: AiModelDiscoveryResult | null,
	) => void;
	setIsTestingAiConnection: (isTestingAiConnection: boolean) => void;
	setIsDiscoveringAiModels: (isDiscoveringAiModels: boolean) => void;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
}

export function mountAiSettingsPanelInteractions({
	root,
	signal,
	aiSettingsStore,
	aiCredentialStore,
	aiConnectionTester,
	aiModelDiscoverer,
	initialAiSettingsFormDraft,
	initialAiSettingsFormStage,
	initialAiSettingsPage,
	initialOpenAiConfigurationMenuId,
	initialAiConfigurationOverviewId,
	initialAiModelDiscoveryResult,
	initialIsTestingAiConnection,
	initialIsDiscoveringAiModels,
	setAiSettings,
	setAiSettingsFormDraft,
	setAiSettingsFormMode,
	setAiSettingsFormStage,
	setAiSettingsPage,
	setOpenAiConfigurationMenuId,
	setAiConfigurationOverviewId,
	setAiSettingsFormHasDraftApiKey,
	setAiConnectionDiagnostic,
	setAiModelDiscoveryResult,
	setIsTestingAiConnection,
	setIsDiscoveringAiModels,
	syncMarkup,
	toastController,
}: MountAiSettingsPanelInteractionsOptions): void {
	let aiSettingsFormDraft = initialAiSettingsFormDraft;
	let aiSettingsFormStage = initialAiSettingsFormStage;
	let aiSettingsPage = initialAiSettingsPage;
	let openAiConfigurationMenuId = initialOpenAiConfigurationMenuId;
	let aiConfigurationOverviewId = initialAiConfigurationOverviewId;
	let isTestingAiConnection = initialIsTestingAiConnection;
	let isDiscoveringAiModels = initialIsDiscoveringAiModels;
	let hasAutoDiscoveredDefaultModels = initialAiModelDiscoveryResult !== null;
	let modelItems = [...aiSettingsFormDraft.modelIds];
	let modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
	if (initialAiModelDiscoveryResult) {
		setAiModelDiscoveryResult(initialAiModelDiscoveryResult);
	}

	const syncMarkupPreservingDialogScroll = (): void => {
		const dialogBody = root.querySelector<HTMLElement>(
			"[data-ai-settings-dialog] .pet-ai-config-dialog__body",
		);
		const scrollTop = dialogBody?.scrollTop;
		const scrollLeft = dialogBody?.scrollLeft;

		syncMarkup();

		if (scrollTop === undefined || scrollLeft === undefined) {
			return;
		}

		const nextDialogBody = root.querySelector<HTMLElement>(
			"[data-ai-settings-dialog] .pet-ai-config-dialog__body",
		);
		if (!nextDialogBody) {
			return;
		}

		nextDialogBody.scrollTop = scrollTop;
		nextDialogBody.scrollLeft = scrollLeft;
	};

	const resetModelDiscoveryForConnectionChange = (): void => {
		hasAutoDiscoveredDefaultModels = false;
		setAiModelDiscoveryResult(null);
	};

	const closeSettingsForm = (source?: Element | null): void => {
		source?.closest("form")?.reset();
		aiSettingsFormDraft = createConsoleAiSettingsFormDraft(
			aiSettingsStore.getSnapshot(),
		);
		modelItems = [...aiSettingsFormDraft.modelIds];
		modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
		setAiSettingsFormDraft(aiSettingsFormDraft);
		setAiSettingsFormMode("closed");
		aiSettingsFormStage = "connection-form";
		setAiSettingsFormStage(aiSettingsFormStage);
		setAiConnectionDiagnostic(null);
		setAiSettingsFormHasDraftApiKey(false);
		setAiModelDiscoveryResult(null);
		syncMarkup();
	};

	const readDraftApiKey = (): string | undefined => {
		const apiKey = apiKeyInput?.value.trim();
		return apiKey ? apiKey : undefined;
	};

	const copyTextToClipboard = (text: string): Promise<void> => {
		const clipboard = navigator.clipboard;

		if (!clipboard?.writeText) {
			return Promise.reject(new Error("Clipboard API unavailable"));
		}

		return clipboard.writeText(text);
	};

	const showAiConnectionTestResultToast = (
		diagnostic: AiConnectionDiagnostic,
	): void => {
		const summary = formatAiConnectionDiagnosticClipboardSummary(diagnostic);

		toastController.show({
			title: formatAiConnectionDiagnosticToastTitle(diagnostic),
			message: formatAiConnectionDiagnosticToastMessage(diagnostic),
			tone: diagnostic.ok ? "success" : "neutral",
			durationMs: 5200,
			action: {
				label: "复制摘要",
				onClick() {
					void copyTextToClipboard(summary)
						.then(() => {
							toastController.show({
								title: "测试摘要已复制",
								message: "已复制脱敏后的连接测试结果。",
								tone: "success",
							});
						})
						.catch(() => {
							toastController.show({
								title: "复制失败",
								message: "当前环境无法访问剪贴板，请稍后重试。",
							});
						});
				},
			},
		});
	};

	const openFormActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-settings-form-open]"),
	);
	const cancelFormActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-settings-form-cancel]"),
	);
	const providerSelect = root.querySelector<HTMLSelectElement | HTMLInputElement>(
		'[data-ai-setting="providerId"], [data-ai-model-provider-id]',
	);
	const servicePresetInput = root.querySelector<HTMLSelectElement | HTMLInputElement>(
		'[data-ai-setting="servicePresetId"]',
	);
	const serviceNameInput = root.querySelector<HTMLInputElement>(
		'[data-ai-setting="serviceName"], [data-ai-model-service-name]',
	);
	const modelInput = root.querySelector<HTMLInputElement>(
		'[data-ai-setting="modelId"]',
	);
	const defaultModelSelect = root.querySelector<HTMLSelectElement>(
		"[data-ai-default-model-select]",
	);
	const titleTaskModelSelect = root.querySelector<HTMLSelectElement>(
		"[data-ai-title-task-model-select]",
	);
	const openAdvancedPageAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-settings-page-open=\"advanced\"]",
	);
	const backToConnectionsPageAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-settings-page-back]",
	);
	const defaultModelMenu = root.querySelector<HTMLElement>(
		"[data-ai-default-model-menu]",
	);
	const modelListInput = root.querySelector<HTMLTextAreaElement>(
		"[data-ai-model-list-input]",
	);
	const manualDefaultModelInput = root.querySelector<HTMLInputElement>(
		"[data-ai-default-model-manual-input]",
	);
	const baseUrlInput = root.querySelector<HTMLInputElement>(
		'[data-ai-setting="baseURL"], [data-ai-model-base-url]',
	);
	const apiFormatSelect = root.querySelector<HTMLSelectElement | HTMLInputElement>(
		'[data-ai-setting="apiFormat"], [data-ai-model-api-format]',
	);
	const apiKeyInput = root.querySelector<HTMLInputElement>(
		"[data-ai-credential-input]",
	);
	const saveConfigurationAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-configuration-save]",
	);
	const testSaveConfigurationAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-configuration-test-save]",
	);
	const servicePresetChooseActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-service-preset-choose]"),
	);
	const servicePresetBackActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-service-preset-back]"),
	);
	const aiSettingsForm = root.querySelector<HTMLFormElement>(
		"[data-ai-settings-form]",
	);
	const isModelManagementForm =
		root.querySelector("[data-ai-model-management-section]") !== null;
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
	const configurationMenuTriggers = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-menu-trigger]"),
	);
	const configurationMenus = Array.from(
		root.querySelectorAll<HTMLElement>("[data-ai-configuration-menu]"),
	);
	const overviewConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-overview]"),
	);
	const overviewCloseActions = Array.from(
		root.querySelectorAll<HTMLElement>("[data-ai-configuration-overview-close]"),
	);
	const overviewDialog = root.querySelector<HTMLElement>(".pet-ai-overview-dialog");
	const addModelActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-add-model]"),
	);
	const addModelToDraftAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-model-list-add]",
	);
	const modelDefaultActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-model-list-default]"),
	);
	const modelRemoveActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-model-list-remove]"),
	);
	const modelApiFormatActions = Array.from(
		root.querySelectorAll<HTMLSelectElement>("[data-ai-model-list-api-format]"),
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
	const modelSelectMenus = Array.from(
		root.querySelectorAll<HTMLElement>("[data-ai-configuration-model-menu]"),
	);
	const recommendedModelActions = Array.from(
		root.querySelectorAll<HTMLInputElement>("[data-ai-recommended-model]"),
	);
	const discoveredModelActions = Array.from(
		root.querySelectorAll<HTMLInputElement>("[data-ai-discovered-model]"),
	);
	const discoverModelsAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-model-discovery-refresh]",
	);
	const addManualDefaultModelAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-default-model-manual-add]",
	);
	const testSaveDisabledReason = root.querySelector<HTMLElement>(
		"[data-ai-test-save-disabled-reason]",
	);
	const editingConfigurationId = root.querySelector<HTMLElement>(
		"[data-ai-settings-dialog]",
	)?.dataset.aiEditingConfiguration ?? null;

	const { closeSelectMenus, mountSelectMenu } = createAiSettingsSelectMenuController({
		modelSelectMenus,
		defaultModelMenu,
	});

	if (aiConfigurationOverviewId && overviewDialog) {
		overviewDialog.focus();
	}

	const setOpenConfigurationMenu = (configurationId: string | null): void => {
		openAiConfigurationMenuId = configurationId;
		setOpenAiConfigurationMenuId(configurationId);
	};

	const openConfigurationOverview = (configurationId: string): void => {
		aiConfigurationOverviewId = configurationId;
		setAiConfigurationOverviewId(configurationId);
		setOpenConfigurationMenu(null);
		syncMarkup();
	};

	const closeConfigurationOverview = (): void => {
		if (!aiConfigurationOverviewId) {
			return;
		}

		aiConfigurationOverviewId = null;
		setAiConfigurationOverviewId(null);
		syncMarkup();
	};

	const updateFormDraft = (): void => {
		if (!providerSelect || !modelInput) {
			return;
		}

		aiSettingsFormDraft = readAiSettingsFormDraft({
			serviceNameInput,
			providerSelect,
			modelInput,
			modelItems,
			modelMetadata,
			servicePresetInput,
			apiFormatSelect: root.querySelector<HTMLSelectElement | HTMLInputElement>(
				'[data-ai-setting="apiFormat"], [data-ai-model-api-format]',
			),
			baseUrlInput,
		});
		modelItems = [...aiSettingsFormDraft.modelIds];
		setAiSettingsFormDraft(aiSettingsFormDraft);
		setAiConnectionDiagnostic(null);
	};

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

			const credentialPolicy = getCredentialPolicyForSnapshot(aiSettingsFormDraft);
			const hasCredential = credentialPolicy !== "required"
				|| Boolean(apiKeyInput?.value.trim())
				|| aiCredentialStore.getCredentialStatus(
					aiSettingsFormDraft.credentialRef ?? aiSettingsFormDraft.providerId,
					providerSelect.value as AiSettingsSnapshot["providerId"],
				).status === "configured";

		if (!hasCredential) {
			return {
				field: "credential",
				message: "缺少 API Key，填写后才能测试连接。",
			};
		}

		if (
			baseUrlInput
			&& servicePresetInput?.value === "custom-openai-compatible"
			&& !baseUrlInput.value.trim()
		) {
			return {
				field: "baseURL",
				message: "缺少 API 地址，填写服务商 API 根地址后才能测试。",
			};
		}

		if (!modelInput.value.trim()) {
			return {
				field: "modelId",
				message: "需要选择或输入默认模型后才能测试。",
			};
		}

		return null;
	};

	const updateTestSaveControls = (): void => {
		const blocker = getTestSaveBlockerMessage();

		if (testSaveConfigurationAction) {
			testSaveConfigurationAction.disabled = Boolean(blocker);
		}

		if (testSaveDisabledReason) {
			testSaveDisabledReason.textContent = blocker?.message ?? "";
			testSaveDisabledReason.hidden = !blocker;
		}

		updateFieldFeedback("credential", blocker?.field === "credential" ? blocker.message : null);
		updateFieldFeedback("baseURL", blocker?.field === "baseURL" ? blocker.message : null);
		updateFieldFeedback("modelId", blocker?.field === "modelId" ? blocker.message : null);
		setAiSettingsFormHasDraftApiKey(Boolean(apiKeyInput?.value.trim()));
	};

	const {
		ensureModelMetadata,
		disableModelMetadata,
		updateModelApiFormat,
		addDraftModels,
		syncSelectedModel,
		selectDefaultModel,
		getSelectedDefaultModelSource,
	} = createAiSettingsModelManagerController({
		getModelInput: () => modelInput,
		getDefaultModelSelect: () => defaultModelSelect,
		getModelItems: () => modelItems,
		setModelItems: (nextModelItems) => {
			modelItems = nextModelItems;
		},
		getModelMetadata: () => modelMetadata,
		setModelMetadata: (nextModelMetadata) => {
			modelMetadata = nextModelMetadata;
		},
		updateFormDraft,
	});

	const triggerModelDiscovery = (mode: "manual" | "auto"): void => {
		if (!providerSelect || !modelInput || isDiscoveringAiModels) {
			return;
		}

		if (mode === "auto" && hasAutoDiscoveredDefaultModels) {
			return;
		}

		const discoverySnapshot = readAiSettingsFormDraft({
			serviceNameInput,
			providerSelect,
			modelInput,
			modelItems,
			modelMetadata,
			servicePresetInput,
			apiFormatSelect,
			baseUrlInput,
		});
		const draftApiKey = readDraftApiKey();
		const discoveryRequest = {
			...discoverySnapshot,
			...(draftApiKey ? { apiKey: draftApiKey } : {}),
			credentialPolicy: getCredentialPolicyForSnapshot(discoverySnapshot),
			modelDiscovery: discoverySnapshot.modelDiscovery
				?? getModelDiscoveryForSnapshot(discoverySnapshot),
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

				const previousModelCount = modelItems.length;
				let updatedModelMetadata = false;
				result.models.forEach((model) => {
					if (model.id && isModelManagementForm && !modelItems.includes(model.id)) {
						modelItems.push(model.id);
					}
					if (model.id) {
						updatedModelMetadata = true;
						ensureModelMetadata(model.id, {
							displayName: model.displayName,
							enabled: isModelManagementForm || modelItems.includes(model.id),
							source: "remote",
							contextWindowTokens: model.contextWindowTokens,
							maxOutputTokens: model.maxOutputTokens,
							supportsToolCalls: model.supportsToolCalls,
							supportsVision: model.supportsVision,
							lastSeenAt: result.lastSeenAt,
						});
					}
				});

				if (!modelInput.value.trim()) {
					modelInput.value = modelItems[0] ?? "";
				}

				if (updatedModelMetadata || modelItems.length !== previousModelCount) {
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
					endpointPath: formatSafeAiModelDiscoveryEndpointPath(discoveryRequest.modelDiscovery),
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

	openFormActions.forEach((action) => {
		action.addEventListener("click", () => {
			setOpenConfigurationMenu(null);
			const mode =
				action.dataset.aiSettingsFormOpen === "edit" ? "edit" : "create";
			aiSettingsFormDraft = createConsoleAiSettingsFormDraft(
				aiSettingsStore.getSnapshot(),
			);
			modelItems = [...aiSettingsFormDraft.modelIds];
			modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiSettingsFormMode(mode);
			aiSettingsFormStage =
				mode === "create" ? "provider-selection" : "connection-form";
			setAiSettingsFormStage(aiSettingsFormStage);
			setAiConnectionDiagnostic(null);
			setAiSettingsFormHasDraftApiKey(false);
			setAiModelDiscoveryResult(null);
			syncMarkup();
		});
	});

	editConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			setOpenConfigurationMenu(null);
			const configuration = readConfigurationById({
				aiSettingsStore,
				configurationId: action.dataset.aiConfigurationEdit,
			});

			if (!configuration) {
				return;
			}

			aiSettingsFormDraft = createDraftFromConfiguration(configuration);
			modelItems = [...aiSettingsFormDraft.modelIds];
			modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiSettingsFormMode("edit", configuration.id);
			aiSettingsFormStage = "connection-form";
			setAiSettingsFormStage(aiSettingsFormStage);
			setAiConnectionDiagnostic(null);
			setAiSettingsFormHasDraftApiKey(false);
			setAiModelDiscoveryResult(null);
			syncMarkup();
		});
	});

	addModelActions.forEach((action) => {
		action.addEventListener("click", () => {
			setOpenConfigurationMenu(null);
			const configuration = readConfigurationById({
				aiSettingsStore,
				configurationId: action.dataset.aiConfigurationAddModel,
			});

			if (!configuration) {
				return;
			}

			aiSettingsFormDraft = createDraftFromConfiguration(configuration);
			modelItems = [...aiSettingsFormDraft.modelIds];
			modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiSettingsFormMode("add-model");
			aiSettingsFormStage = "connection-form";
			setAiSettingsFormStage(aiSettingsFormStage);
			setAiConnectionDiagnostic(null);
			setAiSettingsFormHasDraftApiKey(false);
			setAiModelDiscoveryResult(null);
			syncMarkup();
		});
	});

	cancelFormActions.forEach((action) => {
		action.addEventListener("click", () => {
			closeSettingsForm(action);
		});
	});

	window.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape" || !root.querySelector("[data-ai-settings-dialog]")) {
				return;
			}

			event.preventDefault();
			closeSettingsForm(event.target instanceof Element ? event.target : null);
		},
		{ signal },
	);
	configurationMenuTriggers.forEach((trigger) => {
		trigger.addEventListener("click", () => {
			const configurationId = trigger.dataset.aiConfigurationMenuTrigger;

			if (!configurationId) {
				return;
			}

			setOpenConfigurationMenu(
				openAiConfigurationMenuId === configurationId ? null : configurationId,
			);
			closeSelectMenus();
			syncMarkup();
		});
	});
	overviewConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			const configurationId = action.dataset.aiConfigurationOverview;

			if (!configurationId) {
				return;
			}

			openConfigurationOverview(configurationId);
		});
	});
	overviewCloseActions.forEach((action) => {
		action.addEventListener("click", () => {
			closeConfigurationOverview();
		});
	});
	document.addEventListener(
		"pointerdown",
		(event) => {
			if (
				event.target instanceof Node
				&& [...configurationMenus, ...configurationMenuTriggers]
					.some((element) => element.contains(event.target as Node))
			) {
				return;
			}

			if (openAiConfigurationMenuId) {
				setOpenConfigurationMenu(null);
				syncMarkup();
				return;
			}

			if (
				event.target instanceof Node
				&& [...modelSelectMenus, ...(defaultModelMenu ? [defaultModelMenu] : [])]
					.some((menu) => menu.contains(event.target as Node))
			) {
				return;
			}

			closeSelectMenus();
		},
		{ signal },
	);
	window.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape") {
				return;
			}

			if (aiConfigurationOverviewId) {
				event.preventDefault();
				closeConfigurationOverview();
				return;
			}

			if (openAiConfigurationMenuId) {
				event.preventDefault();
				setOpenConfigurationMenu(null);
				syncMarkup();
				return;
			}

			closeSelectMenus();
		},
		{ signal },
	);

	servicePresetChooseActions.forEach((action) => {
		action.addEventListener("click", () => {
			const presetId = action.dataset.aiServicePresetChoose;
			if (!presetId || !isAiServicePresetId(presetId)) {
				return;
			}

			const nextPreset = getAiServicePreset(presetId);
			aiSettingsFormDraft = createConsoleAiSettingsFormDraft({
				serviceName: nextPreset.displayName,
				providerId: nextPreset.providerId,
				servicePresetId: nextPreset.id,
				modelId: nextPreset.defaultModelId,
				apiFormat: nextPreset.defaultApiFormat,
				baseURL: nextPreset.defaultBaseURL,
				modelDiscovery: nextPreset.modelDiscovery,
			});
			modelItems = [...aiSettingsFormDraft.modelIds];
			modelMetadata = nextPreset.recommendedModelIds.map((modelId) => ({
				id: modelId,
				enabled: modelId === nextPreset.defaultModelId,
				source: "recommended" as const,
			}));
			if (!modelMetadata.some((model) => model.id === nextPreset.defaultModelId)) {
				modelMetadata.unshift({
					id: nextPreset.defaultModelId,
					enabled: true,
					source: "recommended",
				});
			}
			aiSettingsFormDraft = {
				...aiSettingsFormDraft,
				models: modelMetadata,
			};
			setAiSettingsFormDraft(aiSettingsFormDraft);
			aiSettingsFormStage = "connection-form";
			setAiSettingsFormStage(aiSettingsFormStage);
			setAiConnectionDiagnostic(null);
			setAiSettingsFormHasDraftApiKey(false);
			setAiModelDiscoveryResult(null);
			syncMarkup();
		});
	});

	servicePresetBackActions.forEach((action) => {
		action.addEventListener("click", () => {
			aiSettingsFormStage = "provider-selection";
			setAiSettingsFormStage(aiSettingsFormStage);
			setAiConnectionDiagnostic(null);
			setAiSettingsFormHasDraftApiKey(false);
			setAiModelDiscoveryResult(null);
			syncMarkup();
		});
	});

	if (providerSelect && modelInput && (saveConfigurationAction || testSaveConfigurationAction)) {
		providerSelect.addEventListener("change", () => {
			if (!(providerSelect instanceof HTMLSelectElement)) {
				updateFormDraft();
				return;
			}

			const nextProvider = listAiProviders().find(
				(candidate) => candidate.id === providerSelect.value,
			);
			const previousProvider = listAiProviders().find(
				(candidate) => candidate.id === aiSettingsFormDraft.providerId,
			);

			if (nextProvider && nextProvider.id !== aiSettingsFormDraft.providerId) {
				resetModelDiscoveryForConnectionChange();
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
				modelItems = [nextProvider.defaultModelId];
				modelMetadata = [{
					id: nextProvider.defaultModelId,
					enabled: true,
					source: "recommended",
				}];
				const nextApiFormatSelect = root.querySelector<HTMLSelectElement>(
					'select[data-ai-setting="apiFormat"]',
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

			updateFormDraft();
			syncMarkup();
		});
		servicePresetInput?.addEventListener("change", () => {
			if (!(servicePresetInput instanceof HTMLSelectElement) || !isAiServicePresetId(servicePresetInput.value)) {
				updateFormDraft();
				syncMarkup();
				return;
			}

			const nextPreset = getAiServicePreset(servicePresetInput.value);
			resetModelDiscoveryForConnectionChange();
			const previousPreset = aiSettingsFormDraft.servicePresetId
				? getAiServicePreset(aiSettingsFormDraft.servicePresetId)
				: null;
			const previousProvider = listAiProviders().find(
				(candidate) => candidate.id === aiSettingsFormDraft.providerId,
			);
			const previousServiceName =
				previousPreset?.displayName ?? previousProvider?.displayName ?? aiSettingsFormDraft.providerId;
			const currentServiceName = serviceNameInput?.value.trim() ?? "";

			providerSelect.value = nextPreset.providerId;

			if (
				serviceNameInput &&
				(currentServiceName.length === 0 || currentServiceName === previousServiceName)
			) {
				serviceNameInput.value = nextPreset.displayName;
			}

			modelInput.value = nextPreset.defaultModelId;
			modelItems = [nextPreset.defaultModelId];
			modelMetadata = [{
				id: nextPreset.defaultModelId,
				enabled: true,
				source: "recommended",
			}];

			const nextApiFormatSelect = root.querySelector<HTMLSelectElement>(
				'select[data-ai-setting="apiFormat"]',
			);
			if (nextApiFormatSelect) {
				nextApiFormatSelect.value = nextPreset.defaultApiFormat;
			}
			if (baseUrlInput) {
				baseUrlInput.value = nextPreset.defaultBaseURL ?? "";
			}

			updateFormDraft();
			syncMarkup();
		});
		modelInput.addEventListener("input", () => {
			const modelId = modelInput.value.trim();

			if (modelId && !modelItems.includes(modelId)) {
				modelItems = [modelId, ...modelItems];
				ensureModelMetadata(modelId, { source: "manual", enabled: true });
			}

			updateFormDraft();
			updateTestSaveControls();
		});
		defaultModelSelect?.addEventListener("change", () => {
			const changed = selectDefaultModel(
				defaultModelSelect.value,
				getSelectedDefaultModelSource(),
			);

			if (changed) {
				updateTestSaveControls();
				syncMarkupPreservingDialogScroll();
			}
		});
		["focus", "pointerdown"].forEach((eventName) => {
			defaultModelSelect?.addEventListener(eventName, () => {
				triggerModelDiscovery("auto");
			});
		});
		mountSelectMenu({
			menu: defaultModelMenu,
			select: defaultModelSelect,
			onBeforeOpen: () => triggerModelDiscovery("auto"),
		});
		baseUrlInput?.addEventListener("input", () => {
			resetModelDiscoveryForConnectionChange();
			updateFormDraft();
			updateTestSaveControls();
		});
		apiKeyInput?.addEventListener("input", () => {
			setAiConnectionDiagnostic(null);
			resetModelDiscoveryForConnectionChange();
			updateTestSaveControls();
		});
		apiFormatSelect?.addEventListener("change", () => {
			resetModelDiscoveryForConnectionChange();
			updateFormDraft();
			syncMarkup();
		});

		recommendedModelActions.forEach((action) => {
			action.addEventListener("change", () => {
				const changed = syncSelectedModel(action.value, action.checked, "recommended");

				if (!changed) {
					action.checked = modelItems.includes(action.value);
					return;
				}

				syncMarkupPreservingDialogScroll();
			});
		});

		discoveredModelActions.forEach((action) => {
			action.addEventListener("change", () => {
				const changed = syncSelectedModel(action.value, action.checked, "remote");

				if (!changed) {
					action.checked = modelItems.includes(action.value);
					return;
				}

				syncMarkupPreservingDialogScroll();
			});
		});

		discoverModelsAction?.addEventListener("click", () => {
			triggerModelDiscovery("manual");
		});

		addManualDefaultModelAction?.addEventListener("click", () => {
			const changed = selectDefaultModel(
				manualDefaultModelInput?.value ?? "",
				"manual",
			);

			if (!changed) {
				return;
			}

			if (manualDefaultModelInput) {
				manualDefaultModelInput.value = "";
			}
			syncMarkupPreservingDialogScroll();
		});

		manualDefaultModelInput?.addEventListener("keydown", (event) => {
			if (event.key !== "Enter") {
				return;
			}

			event.preventDefault();
			const changed = selectDefaultModel(manualDefaultModelInput.value, "manual");

			if (!changed) {
				return;
			}

			manualDefaultModelInput.value = "";
			syncMarkupPreservingDialogScroll();
		});

		addModelToDraftAction?.addEventListener("click", () => {
			const added = addDraftModels(modelListInput?.value ?? "");

			if (added && modelListInput) {
				modelListInput.value = "";
			}

			if (added) {
				syncMarkupPreservingDialogScroll();
			}
		});

		modelListInput?.addEventListener("keydown", (event) => {
			if (event.key !== "Enter") {
				return;
			}

			event.preventDefault();
			const added = addDraftModels(modelListInput.value);

			if (added) {
				modelListInput.value = "";
				syncMarkupPreservingDialogScroll();
			}
		});

		modelDefaultActions.forEach((action) => {
			action.addEventListener("click", () => {
				const modelId = action.dataset.aiModelListDefault;

				if (!modelId) {
					return;
				}

				modelInput.value = modelId;
				updateFormDraft();
				syncMarkupPreservingDialogScroll();
			});
		});

		modelRemoveActions.forEach((action) => {
			action.addEventListener("click", () => {
				const modelId = action.dataset.aiModelListRemove;

				if (!modelId || !modelInput) {
					return;
				}

				const nextModelItems = modelItems.filter((candidate) => candidate !== modelId);

				if (!nextModelItems.length) {
					return;
				}

			modelItems = nextModelItems;
			disableModelMetadata(modelId);

			if (modelInput.value === modelId) {
					modelInput.value = modelItems[0] ?? "";
				}

				updateFormDraft();
				syncMarkupPreservingDialogScroll();
			});
		});

		modelApiFormatActions.forEach((action) => {
			action.addEventListener("change", () => {
				const modelId = action.dataset.aiModelListApiFormat;

				if (!modelId) {
					return;
				}

				updateModelApiFormat(modelId, action.value);
				updateFormDraft();
				syncMarkupPreservingDialogScroll();
			});
		});

		const saveConfiguration = ({
			closeForm,
			showToast,
		}: {
			closeForm: boolean;
			showToast: boolean;
		}): Promise<AiSettingsConfiguration | null> => {
			const showSaveFailureToast = (): void => {
				toastController.show({
					title: "AI 配置保存失败",
					message: "本机 key 暂时无法写入，请检查凭据存储权限后重试。",
				});
			};

			let savedConfiguration: AiSettingsConfiguration;
			let saveCredential: Promise<void>;

			try {
				savedConfiguration = aiSettingsStore.saveConfiguration(
					readAiSettingsFormDraft({
						serviceNameInput,
						providerSelect,
						modelInput,
						modelItems,
						modelMetadata,
						servicePresetInput,
						apiFormatSelect,
						baseUrlInput,
					}),
				);
				const apiKey = apiKeyInput?.value.trim() ?? "";
				saveCredential =
					apiKey.length > 0
						? Promise.resolve(
								aiCredentialStore.setCredential(
									savedConfiguration.credentialRef,
									apiKey,
								),
							)
						: Promise.resolve();
			} catch {
				showSaveFailureToast();
				return Promise.resolve(null);
			}

			return saveCredential
				.then(() => {
					if (editingConfigurationId && editingConfigurationId !== savedConfiguration.id) {
						aiSettingsStore.deleteConfiguration(editingConfigurationId);
					}
					const nextAiSettings = aiSettingsStore.getSnapshot();
					aiSettingsFormDraft = createConsoleAiSettingsFormDraft(nextAiSettings);
					modelItems = [...aiSettingsFormDraft.modelIds];
					modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
					setAiSettings(nextAiSettings);
					setAiSettingsFormDraft(aiSettingsFormDraft);
					setAiSettingsFormHasDraftApiKey(false);
					if (apiKeyInput) {
						apiKeyInput.value = "";
					}
					setAiModelDiscoveryResult(null);
					if (closeForm) {
						setAiConnectionDiagnostic(null);
						setAiSettingsFormMode("closed");
						syncMarkup();
					}
					if (showToast) {
						toastController.show({
							title: "AI 配置已保存",
							message: "已更新默认 provider、模型和本机 key 状态。",
							tone: "success",
						});
					}
					return savedConfiguration;
				})
				.catch(() => {
					showSaveFailureToast();
					return null;
				});
		};

		const testSavedConfiguration = (
			configuration: AiSettingsConfiguration,
		): Promise<AiConnectionDiagnostic> => {
			return aiConnectionTester(
				createAiSettingsConnectionTestSnapshot(configuration),
			).catch(() =>
				createAiSettingsConnectionTestFailureDiagnostic(configuration),
			);
		};

		const testAndSaveConfiguration = (): void => {
			if (isTestingAiConnection) {
				return;
			}

			if (getTestSaveBlockerMessage()) {
				updateTestSaveControls();
				return;
			}

			isTestingAiConnection = true;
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

					setAiConnectionDiagnostic(diagnostic);
					if (diagnostic.ok) {
						setAiSettingsFormMode("closed");
						toastController.show({
							title: "AI 连接已测试并保存",
							message: "默认连接测试成功，可以开始使用。",
							tone: "success",
						});
					}
				})
				.finally(() => {
					isTestingAiConnection = false;
					setIsTestingAiConnection(false);
					syncMarkup();
				});
		};

		aiSettingsForm?.addEventListener("submit", (event) => {
			event.preventDefault();
			testAndSaveConfiguration();
		});

		saveConfigurationAction?.addEventListener("click", (event) => {
			event.preventDefault();
			void saveConfiguration({ closeForm: true, showToast: true });
		});

		testSaveConfigurationAction?.addEventListener("click", (event) => {
			event.preventDefault();
			testAndSaveConfiguration();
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
			modelIds: configuration.modelIds,
			models: configuration.models,
		});
		const nextAiSettings = aiSettingsStore.getSnapshot();
		aiSettingsFormDraft = createConsoleAiSettingsFormDraft(nextAiSettings);
		modelItems = [...aiSettingsFormDraft.modelIds];
		modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
			setAiSettings(nextAiSettings);
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
	});
	modelSelectMenus.forEach((menu) => {
		const configurationId = menu.dataset.aiConfigurationModelMenu;
		const select = configurationId
			? modelSelectActions.find(
					(action) => action.dataset.aiConfigurationModelSelect === configurationId,
				) ?? null
			: null;

		mountSelectMenu({
			menu,
			select,
		});
	});

	openAdvancedPageAction?.addEventListener("click", () => {
		setOpenConfigurationMenu(null);
		aiSettingsPage = "advanced";
		setAiSettingsPage(aiSettingsPage);
		syncMarkup();
	});

	backToConnectionsPageAction?.addEventListener("click", () => {
		setOpenConfigurationMenu(null);
		aiSettingsPage = "connections";
		setAiSettingsPage(aiSettingsPage);
		syncMarkup();
	});

	titleTaskModelSelect?.addEventListener("change", () => {
		const selectedOption = titleTaskModelSelect.selectedOptions[0];
		const configurationId = selectedOption?.dataset.aiTitleTaskConfigurationId;
		const modelId = selectedOption?.dataset.aiTitleTaskModelId;

		if (!configurationId || !modelId) {
			aiSettingsStore.setTitleTaskModel(null);
			syncMarkup();
			return;
		}

		aiSettingsStore.setTitleTaskModel({ configurationId, modelId });
		syncMarkup();
	});

	activateConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			const configurationId = action.dataset.aiConfigurationActivate;

			if (!configurationId) {
				return;
			}

			aiSettingsStore.activateConfiguration(configurationId);
			const nextAiSettings = aiSettingsStore.getSnapshot();
			aiSettingsFormDraft = createConsoleAiSettingsFormDraft(nextAiSettings);
			modelItems = [...aiSettingsFormDraft.modelIds];
			modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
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
			aiSettingsFormDraft = createConsoleAiSettingsFormDraft(nextAiSettings);
			modelItems = [...aiSettingsFormDraft.modelIds];
			modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
			setAiSettings(nextAiSettings);
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
			syncMarkup();
		});
	});

	deleteConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			setOpenConfigurationMenu(null);
			const configurationId = action.dataset.aiConfigurationDelete;

			if (!configurationId) {
				return;
			}

			aiSettingsStore.deleteConfiguration(configurationId);
			const nextAiSettings = aiSettingsStore.getSnapshot();
			aiSettingsFormDraft = createConsoleAiSettingsFormDraft(nextAiSettings);
			modelItems = [...aiSettingsFormDraft.modelIds];
			modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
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
			setOpenConfigurationMenu(null);

			const configurationId = action.dataset.aiConfigurationTest;
			const configuration = aiSettingsStore
				.getConfigurations()
				.find((candidate) => candidate.id === configurationId);

			if (!configuration) {
				return;
			}

			isTestingAiConnection = true;
			setIsTestingAiConnection(true);
			toastController.show({
				title: "正在测试 AI 连接",
				message: `${configuration.providerId} / ${configuration.modelId}`,
				durationMs: 2200,
			});
			syncMarkup();
			void aiConnectionTester(
				createAiSettingsConnectionTestSnapshot(configuration),
			)
				.then((diagnostic) => {
					setAiConnectionDiagnostic(diagnostic);
					showAiConnectionTestResultToast(diagnostic);
				})
				.catch(() => {
					const diagnostic = createAiSettingsConnectionTestFailureDiagnostic(configuration);
					setAiConnectionDiagnostic(diagnostic);
					showAiConnectionTestResultToast(diagnostic);
				})
				.finally(() => {
					isTestingAiConnection = false;
					setIsTestingAiConnection(false);
					syncMarkup();
			});
		});
	});

}
