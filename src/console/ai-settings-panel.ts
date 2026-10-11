import type {
	AiModelSelection,
	AiSettingsSnapshot,
	AiSettingsStore,
} from "../ai/ai-settings-store";
import { getEnabledAiConfigurationModels } from "./ai-settings-model-overview";
import {
	type AiConnectionDiagnostic,
	redactAiConnectionBaseURL,
} from "../ai/ai-connection-diagnostic";
import { describeAiConnectionTestRisk } from "../ai/ai-connection-test-semantics";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import {
	type AiModelDiscoveryResult,
} from "../ai/ai-model-discovery";
import { listAiProviders } from "../ai/ai-provider-registry";
import {
	getAiServicePreset,
	isAiServicePresetId,
} from "../ai/ai-service-preset-catalog";
import { getAiZhipuEndpointMismatch } from "../ai/ai-zhipu-route";
import {
	createConsoleAiSettingsFormDraft,
	type ConsoleAiSettingsFormDraft,
	type ConsoleAiSettingsFormMode,
	type ConsoleAiSettingsPage,
	type ConsoleAiSettingsFormStage,
} from "./ai-settings-state";
import {
	createDraftFromConfiguration,
	getCredentialPolicyForSnapshot,
	readAiSettingsFormDraft,
	readConfigurationById,
} from "./ai-settings-form-draft";
import {
	createAiSettingsConnectionTestFailureDiagnostic,
	createAiSettingsConnectionTestSnapshot,
} from "./ai-settings-connection-test-actions";
import { createAiSettingsConfigurationSaveFlowController } from "./ai-settings-configuration-save-flow";
import { showAiConnectionTestResultToast } from "./ai-settings-connection-test-toast";
import { createAiSettingsModelManagerController } from "./ai-settings-model-manager-interactions";
import { createAiSettingsModelDiscoveryController } from "./ai-settings-model-discovery-controller";
import { mountAiServicePresetSearch } from "./ai-settings-provider-picker";
import {
	getDefaultApiBaseURLForSettings,
	getEffectiveAiApiBaseURL,
	getServicePresetForSettings,
	validateAiApiBaseURLInput,
} from "./ai-settings-render-utils";
import {
	createDefaultAiCredentialStorageNoticeReader,
} from "./ai-credential-storage-notice";
import { createSelectMenuController } from "./select-menu";
import type { PetConsoleToastController } from "./pet-console-toast";
import type { AiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import type { ConsoleAiFirstRunSetupView } from "./ai-settings-state";
import { openPetChatWindow } from "../shell/pet-chat-window";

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
	initialAiSettingsEditingModelId: string | null;
	initialPendingAiModelTest: AiModelSelection | null;
	initialOpenAiConfigurationMenuId: string | null;
	initialAiConfigurationOverviewId: string | null;
	initialPendingDeleteAiConfigurationId: string | null;
	initialAiModelDiscoveryResult: AiModelDiscoveryResult | null;
	initialIsTestingAiConnection: boolean;
	initialIsDiscoveringAiModels: boolean;
	initialAiSettingsFormEditingApiAddress: boolean;
	aiFirstRunSetupView: ConsoleAiFirstRunSetupView | null;
	aiFirstRunSetupRecordStore?: AiFirstRunSetupRecordStore;
	setAiFirstRunSetupView: (view: ConsoleAiFirstRunSetupView | null) => void;
	setAiSettings: (aiSettings: AiSettingsSnapshot) => void;
	setAiSettingsFormDraft: (aiSettingsFormDraft: ConsoleAiSettingsFormDraft) => void;
	setAiSettingsFormMode: (
		aiSettingsFormMode: ConsoleAiSettingsFormMode,
		editingConfigurationId?: string | null,
	) => void;
	setAiSettingsFormStage: (aiSettingsFormStage: ConsoleAiSettingsFormStage) => void;
	setAiSettingsPage: (aiSettingsPage: ConsoleAiSettingsPage) => void;
	setAiSettingsEditingModelId: (modelId: string | null) => void;
	setAiModelConfigurationFilter: (configurationId: string | null) => void;
	setAiModelServiceFilter: (service: string | null) => void;
	setAiModelSearchQuery: (query: string) => void;
	setPendingAiModelTest: (selection: AiModelSelection | null) => void;
	setOpenAiConfigurationMenuId: (openAiConfigurationMenuId: string | null) => void;
	setAiConfigurationOverviewId: (aiConfigurationOverviewId: string | null) => void;
	setPendingDeleteAiConfigurationId: (pendingDeleteAiConfigurationId: string | null) => void;
	setAiSettingsFormHasDraftApiKey: (aiSettingsFormHasDraftApiKey: boolean) => void;
	setAiSettingsFormEditingApiAddress: (
		aiSettingsFormEditingApiAddress: boolean,
	) => void;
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

// A credential clear can outlive a markup refresh. Keep the lock by root so a
// remounted interaction surface cannot save a new key before the old one is gone.
const aiCredentialClearLocks = new WeakMap<HTMLElement, boolean>();

type AiSettingsDialogOrigin = {
	attributes: [string, string][];
	modelAddMenu: boolean;
	scrollTop: number;
};
const aiSettingsDialogOrigins = new WeakMap<HTMLElement, AiSettingsDialogOrigin>();
const aiModelMutationLocks = new WeakSet<HTMLElement>();
const aiModelEditorBaselines = new WeakMap<HTMLElement, string[]>();
const aiSettingsFormSessions = new WeakMap<HTMLElement, symbol>();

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
	initialAiSettingsEditingModelId,
	initialPendingAiModelTest,
	initialOpenAiConfigurationMenuId,
	initialAiConfigurationOverviewId,
	initialPendingDeleteAiConfigurationId,
	initialAiModelDiscoveryResult,
	initialIsTestingAiConnection,
	initialIsDiscoveringAiModels,
	initialAiSettingsFormEditingApiAddress,
	aiFirstRunSetupRecordStore,
	setAiFirstRunSetupView,
	setAiSettings,
	setAiSettingsFormDraft,
	setAiSettingsFormMode,
	setAiSettingsFormStage,
	setAiSettingsPage,
	setAiSettingsEditingModelId,
	setAiModelConfigurationFilter,
	setAiModelServiceFilter,
	setAiModelSearchQuery,
	setPendingAiModelTest,
	setOpenAiConfigurationMenuId,
	setAiConfigurationOverviewId,
	setPendingDeleteAiConfigurationId,
	setAiSettingsFormHasDraftApiKey,
	setAiSettingsFormEditingApiAddress,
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
	let pendingAiModelTest = initialPendingAiModelTest;
	const rememberDialogOrigin = (trigger: HTMLElement): void => {
		aiSettingsFormSessions.set(root, Symbol("ai-settings-form"));
		const actualTrigger = trigger.hidden
			? root.querySelector<HTMLElement>("[data-ai-model-add-menu] [data-select-menu-trigger]") ?? trigger
			: trigger;
		aiSettingsDialogOrigins.set(root, {
			modelAddMenu: Boolean(actualTrigger.closest("[data-ai-model-add-menu]")),
			attributes: Array.from(actualTrigger.attributes)
				.filter((attribute) => attribute.name.startsWith("data-"))
				.map((attribute) => [attribute.name, attribute.value]),
			scrollTop: root.querySelector<HTMLElement>("[data-console-main-scroll]")?.scrollTop ?? 0,
		});
	};
	const restoreDialogOrigin = (): void => {
		aiModelEditorBaselines.delete(root);
		const origin = aiSettingsDialogOrigins.get(root);
		if (!origin) return;
		const trigger = Array.from(root.querySelectorAll<HTMLElement>("button, [role=button]"))
			.find((element) => !element.matches(":disabled, [hidden]")
				&& (!origin.modelAddMenu || Boolean(element.closest("[data-ai-model-add-menu]")))
				&& origin.attributes.every(([name, value]) => element.getAttribute(name) === value))
			?? root.querySelector<HTMLElement>("[data-ai-model-action]:not(:disabled), [data-ai-model-add]:not([hidden]):not(:disabled), [data-ai-model-add-menu] [data-select-menu-trigger], [data-ai-settings-form-open]");
		const main = root.querySelector<HTMLElement>("[data-console-main-scroll]");
		if (main) main.scrollTop = origin.scrollTop;
		trigger?.focus({ preventScroll: true });
		aiSettingsDialogOrigins.delete(root);
	};
	// ZP-2026-0087：显式展开“修改 API 地址”的编辑态；切换服务商或重开表单时复位。
	let aiSettingsFormEditingApiAddress = initialAiSettingsFormEditingApiAddress;
	const readAiCredentialStorageNotice = createDefaultAiCredentialStorageNoticeReader();
	let openAiConfigurationMenuId = initialOpenAiConfigurationMenuId;
	let aiConfigurationOverviewId = initialAiConfigurationOverviewId;
	let pendingDeleteAiConfigurationId = initialPendingDeleteAiConfigurationId;
	let isTestingAiConnection = initialIsTestingAiConnection;
	let isClearingStoredCredential = aiCredentialClearLocks.get(root) === true;
	let modelItems = [...aiSettingsFormDraft.modelIds];
	let modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
	if (initialAiModelDiscoveryResult) {
		setAiModelDiscoveryResult(initialAiModelDiscoveryResult);
	}

	// ZP-2026-0085：高级页"本机凭据存储"提示——桌面读原生健康检查（无
	// secret），浏览器 demo 显示显式沙箱语义。syncMarkup 会重建整段 HTML，
	// 切回高级页后重新填充（结果缓存）。
	let credentialStorageNoticeText: string | undefined;
	const fillCredentialStorageNotice = (): void => {
		const target = root.querySelector<HTMLElement>("[data-ai-credential-storage-notice-text]");
		if (!target) {
			return;
		}

		if (credentialStorageNoticeText !== undefined) {
			target.textContent = credentialStorageNoticeText;
			return;
		}

		void readAiCredentialStorageNotice()
			.then((notice) => {
				credentialStorageNoticeText = notice;
				const pending = root.querySelector<HTMLElement>("[data-ai-credential-storage-notice-text]");
				if (pending) {
					pending.textContent = notice;
				}
			})
			.catch(() => {
				credentialStorageNoticeText = "暂时无法读取本机存储策略；凭据仍按平台默认策略保存。";
				const pending = root.querySelector<HTMLElement>("[data-ai-credential-storage-notice-text]");
				if (pending) {
					pending.textContent = credentialStorageNoticeText;
				}
			});
	};

	const syncMarkupPreservingDialogScroll = (): void => {
		const mainScrollTop = root.querySelector<HTMLElement>("[data-console-main-scroll]")?.scrollTop;
		const activeElement = document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
			? document.activeElement : null;
		const activeAttributes = Array.from(activeElement?.attributes ?? []).filter((attribute) => attribute.name.startsWith("data-"));
		const dialogBody = root.querySelector<HTMLElement>(
			"[data-ai-settings-dialog] .pet-ai-config-dialog__body",
		);
		const scrollTop = dialogBody?.scrollTop;
		const scrollLeft = dialogBody?.scrollLeft;
		const advancedOpen = root.querySelector<HTMLDetailsElement>("[data-ai-settings-advanced-section]")?.open;
		const focusedTrigger = root.querySelector<HTMLElement>("[data-ai-form-select-menu] [data-select-menu-trigger]:focus");
		const focusedTriggerId = focusedTrigger?.id;
		// Keep an unsaved key only in the input across model/discovery redraws.
		// It must never become part of the serializable settings draft or markup.
		const draftApiKey = root.querySelector<HTMLInputElement>("[data-ai-credential-input]")?.value;

		syncMarkup();
		const nextMain = root.querySelector<HTMLElement>("[data-console-main-scroll]");
		if (nextMain && mainScrollTop !== undefined) nextMain.scrollTop = mainScrollTop;
		if (activeAttributes.length > 0) {
			Array.from(root.querySelectorAll<HTMLElement>("button, input, textarea, select"))
				.find((element) => activeAttributes.every((attribute) => element.getAttribute(attribute.name) === attribute.value))
				?.focus({ preventScroll: true });
		}

		const nextApiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		if (nextApiKeyInput && draftApiKey !== undefined) {
			nextApiKeyInput.value = draftApiKey;
		}
		const nextAdvanced = root.querySelector<HTMLDetailsElement>("[data-ai-settings-advanced-section]");
		if (nextAdvanced && advancedOpen !== undefined) {
			nextAdvanced.open = advancedOpen;
		}
		if (focusedTriggerId) {
			root.querySelector<HTMLElement>(`#${focusedTriggerId}`)?.focus({ preventScroll: true });
		}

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

	const focusFormEntry = (): void => {
		const target = root.querySelector<HTMLElement>("[data-ai-service-preset-search]")
			?? root.querySelector<HTMLElement>("[data-ai-model-display-name]")
			?? root.querySelector<HTMLElement>("[data-ai-model-sources] input, [data-ai-model-list-input]")
			?? root.querySelector<HTMLElement>("[data-ai-credential-input]")
			?? root.querySelector<HTMLElement>('[data-ai-setting="serviceName"]:not([type="hidden"])')
			?? root.querySelector<HTMLElement>('[data-ai-settings-dialog] [role="dialog"] button');
		target?.focus();
	};

	/**
	 * ZP-2026-0091：修复连接直接落到可修正字段。
	 * 字段与 0089 的修复方向、0090 的智谱路线建议一一对应；无单一字段
	 * （账号权限 / 网络）时回到表单默认入口。
	 */
	const focusConnectionRepairField = (field: string): void => {
		if (field === "credential") {
			const credentialInput = root.querySelector<HTMLElement>("[data-ai-credential-input]");
			if (credentialInput) {
				credentialInput.focus();
				return;
			}
			focusFormEntry();
			return;
		}
		if (field === "baseURL") {
			const addressInput = root.querySelector<HTMLElement>("[data-ai-base-url-field]");
			if (addressInput) {
				addressInput.focus();
				return;
			}
			const editEntry = root.querySelector<HTMLButtonElement>("[data-ai-api-address-edit]");
			if (editEntry) {
				editEntry.click();
				root.querySelector<HTMLElement>("[data-ai-base-url-field]")?.focus();
				return;
			}
			focusFormEntry();
			return;
		}
		if (field === "modelId") {
			const modelTrigger = root.querySelector<HTMLElement>("[data-ai-default-model-menu] [data-ai-select-menu-trigger]");
			if (modelTrigger) {
				modelTrigger.focus();
				return;
			}
			focusFormEntry();
			return;
		}
		if (field === "api-format") {
			const advancedSection = root.querySelector<HTMLDetailsElement>("[data-ai-settings-advanced-section]");
			if (advancedSection) {
				advancedSection.open = true;
				advancedSection.querySelector<HTMLElement>("summary")?.focus();
				return;
			}
		}
		focusFormEntry();
	};

	const openFirstRunProviderSelection = (): void => {
		setAiFirstRunSetupView(null);
		setAiSettingsFormMode("create");
		aiSettingsFormStage = "provider-selection";
		setAiSettingsFormStage(aiSettingsFormStage);
		setAiConnectionDiagnostic(null);
		setAiSettingsFormHasDraftApiKey(false);
		setAiModelDiscoveryResult(null);
		syncMarkup();
		focusFormEntry();
	};

	const openFirstRunLocalPreset = (presetId: string): void => {
		if (!isAiServicePresetId(presetId)) return;
		const preset = getAiServicePreset(presetId);
		aiSettingsFormDraft = createConsoleAiSettingsFormDraft({
			serviceName: preset.displayName,
			providerId: preset.providerId,
			servicePresetId: preset.id,
			modelId: preset.defaultModelId,
			apiFormat: preset.defaultApiFormat,
			baseURL: preset.defaultBaseURL,
			modelDiscovery: preset.modelDiscovery,
		});
		modelItems = [...aiSettingsFormDraft.modelIds];
		modelMetadata = preset.recommendedModelIds.map((modelId) => ({
			id: modelId,
			enabled: modelId === preset.defaultModelId,
			source: "recommended" as const,
		}));
		if (!modelMetadata.some((model) => model.id === preset.defaultModelId)) {
			modelMetadata.unshift({ id: preset.defaultModelId, enabled: true, source: "recommended" });
		}
		aiSettingsFormDraft = { ...aiSettingsFormDraft, models: modelMetadata };
		setAiSettingsFormDraft(aiSettingsFormDraft);
		setAiFirstRunSetupView(null);
		setAiSettingsFormMode("create");
		aiSettingsFormStage = "connection-form";
		setAiSettingsFormStage(aiSettingsFormStage);
		setAiConnectionDiagnostic(null);
		setAiSettingsFormHasDraftApiKey(false);
		setAiModelDiscoveryResult(null);
		syncMarkup();
		focusFormEntry();
	};

	root.querySelector<HTMLButtonElement>("[data-ai-first-run-api-key]")?.addEventListener("click", openFirstRunProviderSelection);
	root.querySelector<HTMLButtonElement>("[data-ai-first-run-open-provider]")?.addEventListener("click", openFirstRunProviderSelection);
	root.querySelector<HTMLButtonElement>("[data-ai-first-run-account]")?.addEventListener("click", () => {
		setAiFirstRunSetupView("account");
		syncMarkup();
	});
	root.querySelector<HTMLButtonElement>("[data-ai-first-run-back]")?.addEventListener("click", () => {
		setAiFirstRunSetupView("landing");
		syncMarkup();
	});
	root.querySelectorAll<HTMLButtonElement>("[data-ai-first-run-local-preset]").forEach((action) => {
		action.addEventListener("click", () => openFirstRunLocalPreset(action.dataset.aiFirstRunLocalPreset ?? ""));
	});
	root.querySelector<HTMLButtonElement>("[data-ai-first-run-later]")?.addEventListener("click", () => {
		const record = aiFirstRunSetupRecordStore?.defer();
		setAiFirstRunSetupView(null);
		syncMarkup();
		toastController.show({
			title: "已稍后设置",
			message: record ? "你仍可从 AI 设置或聊天空态恢复配置。" : "你仍可从 AI 设置恢复配置。",
		});
	});
	root.querySelector<HTMLButtonElement>("[data-ai-first-run-open-demo]")?.addEventListener("click", () => {
		void openPetChatWindow({ demoMode: true });
	});

	// ZP-2026-0087：切换服务商/预设或重开表单时收起“修改 API 地址”编辑态。
	const collapseApiAddressEditing = (): void => {
		if (!aiSettingsFormEditingApiAddress) {
			return;
		}

		aiSettingsFormEditingApiAddress = false;
		setAiSettingsFormEditingApiAddress(false);
	};

	// 地址输入不触发整段重渲染，生效地址摘要按最新草稿就地更新。
	const updateEffectiveApiAddressSummary = (): void => {
		const summary = root.querySelector<HTMLElement>("[data-ai-effective-base-url]");
		if (!summary) {
			return;
		}

		const provider = listAiProviders().find(
			(candidate) => candidate.id === aiSettingsFormDraft.providerId,
		);
		const effectiveBaseURL = getEffectiveAiApiBaseURL(
			aiSettingsFormDraft.baseURL,
			getDefaultApiBaseURLForSettings(provider, getServicePresetForSettings(aiSettingsFormDraft)),
		);

		summary.textContent = redactAiConnectionBaseURL(effectiveBaseURL)
			?? provider?.displayName
			?? "";
	};

	// ZP-2026-0090：智谱端点错配提示随地址输入就地更新，不触发整段重渲染；
	// 非智谱路线保持既有渲染结果，避免清掉其他服务的失败反馈。
	const updateApiAddressZhipuMismatchFeedback = (): void => {
		const feedback = root.querySelector<HTMLElement>('[data-ai-field-feedback="baseURL"]');
		if (!feedback) {
			return;
		}

		const provider = listAiProviders().find(
			(candidate) => candidate.id === aiSettingsFormDraft.providerId,
		);
		const effectiveBaseURL = getEffectiveAiApiBaseURL(
			aiSettingsFormDraft.baseURL,
			getDefaultApiBaseURLForSettings(provider, getServicePresetForSettings(aiSettingsFormDraft)),
		);
		const mismatch = getAiZhipuEndpointMismatch({
			servicePresetId: aiSettingsFormDraft.servicePresetId,
			baseURL: effectiveBaseURL,
		});
		const isStaleMismatchFeedback = feedback.textContent?.includes("该连接选择了") ?? false;

		if (!mismatch && !isStaleMismatchFeedback) {
			return;
		}

		feedback.textContent = mismatch?.message ?? "";
		feedback.hidden = !mismatch;
	};

	const closeSettingsForm = (source?: Element | null): void => {
		aiSettingsFormSessions.delete(root);
		const editingId = root.querySelector<HTMLElement>("[data-ai-settings-dialog]")?.dataset.aiEditingConfiguration;
		source?.closest("form")?.reset();
		aiSettingsFormEditingApiAddress = false;
		setAiSettingsFormEditingApiAddress(false);
		aiSettingsFormDraft = createConsoleAiSettingsFormDraft(
			aiSettingsStore.getSnapshot(),
		);
		modelItems = [...aiSettingsFormDraft.modelIds];
		modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
		setAiSettingsFormDraft(aiSettingsFormDraft);
		setAiSettingsFormMode("closed");
		setAiSettingsEditingModelId(null);
		aiSettingsFormStage = "connection-form";
		setAiSettingsFormStage(aiSettingsFormStage);
		setAiConnectionDiagnostic(null);
		setAiSettingsFormHasDraftApiKey(false);
		setAiModelDiscoveryResult(null);
		syncMarkup();
		const trigger = editingId
			? Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-edit]"))
				.find((element) => element.dataset.aiConfigurationEdit === editingId)
			: root.querySelector<HTMLElement>('[data-ai-settings-form-open="create"]');
		if (aiSettingsDialogOrigins.has(root)) restoreDialogOrigin();
		else trigger?.focus();
	};

	const readDraftApiKey = (): string | undefined => {
		const apiKey = apiKeyInput?.value.trim();
		return apiKey ? apiKey : undefined;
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
	const defaultChatModelSelect = root.querySelector<HTMLSelectElement>("[data-ai-default-chat-model-select]");
	const titleTaskModelSelect = root.querySelector<HTMLSelectElement>(
		"[data-ai-title-task-model-select]",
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
	const authPolicySelect = root.querySelector<HTMLSelectElement | HTMLInputElement>(
		'[data-ai-setting="authPolicy"], [data-ai-model-auth-policy]',
	);
	const apiKeyInput = root.querySelector<HTMLInputElement>(
		"[data-ai-credential-input]",
	);
	const clearStoredCredentialAction = root.querySelector<HTMLButtonElement>(
		"[data-ai-credential-clear]",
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
	const apiAddressEditActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-api-address-edit]"),
	);
	const aiSettingsForm = root.querySelector<HTMLFormElement>(
		"[data-ai-settings-form]",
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
	const deleteDialogCancelActions = Array.from(
		root.querySelectorAll<HTMLElement>("[data-ai-configuration-delete-cancel]"),
	);
	const deleteDialogConfirmActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-delete-confirm]"),
	);
	const testConfigurationActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-test]"),
	);
	const formSelectMenus = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-form-select-menu]"));
	const selectMenus = [...(defaultModelMenu ? [defaultModelMenu] : []), ...formSelectMenus];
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
	const isModelManagementForm = Boolean(root.querySelector("[data-ai-model-management-section]"));
	const currentFormDialog = root.querySelector<HTMLElement>("[data-ai-settings-dialog]");
	if (currentFormDialog && !aiSettingsFormSessions.has(root)) aiSettingsFormSessions.set(root, Symbol("ai-settings-form"));
	const formSession = aiSettingsFormSessions.get(root);
	const isCurrentForm = (): boolean => {
		const dialog = root.querySelector<HTMLElement>("[data-ai-settings-dialog]");
		return Boolean(formSession && aiSettingsFormSessions.get(root) === formSession
			&& dialog && currentFormDialog && dialog.dataset.aiSettingsFormMode === currentFormDialog.dataset.aiSettingsFormMode
			&& dialog.dataset.aiEditingConfiguration === currentFormDialog.dataset.aiEditingConfiguration
			&& dialog.dataset.aiEditingModel === currentFormDialog.dataset.aiEditingModel);
	};

	const applyCredentialClearLock = (locked: boolean): void => {
		isClearingStoredCredential = locked;
		if (!locked) {
			aiCredentialClearLocks.delete(root);
			return;
		}
		aiCredentialClearLocks.set(root, true);
		if (saveConfigurationAction) saveConfigurationAction.disabled = locked;
		if (testSaveConfigurationAction) testSaveConfigurationAction.disabled = locked;
		if (clearStoredCredentialAction) clearStoredCredentialAction.disabled = locked;
	};

	applyCredentialClearLock(isClearingStoredCredential);

	const { closeSelectMenus, mountSelectMenu } = createSelectMenuController({
		menus: selectMenus,
		signal,
		dismissOnOutsidePointerDown: true,
		dismissOnScroll: true,
	});
	formSelectMenus.forEach((menu) => {
		const field = menu.dataset.aiFormSelectMenu;
		const select = root.querySelector<HTMLSelectElement>(`select[data-ai-setting="${field}"]`);
		mountSelectMenu({
			menu,
			select,
			onBeforeOpen: () => {
				const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list");
				const body = menu.closest<HTMLElement>(".pet-ai-config-dialog__body");
				if (!list || !body) return;
				const bounds = body.getBoundingClientRect();
				const anchor = menu.getBoundingClientRect();
				const below = Math.max(0, Math.min(bounds.bottom, window.innerHeight) - anchor.bottom - 6);
				const above = Math.max(0, anchor.top - Math.max(bounds.top, 0) - 6);
				const wasHidden = list.hidden;
				list.hidden = false;
				const preferredHeight = Math.min(220, list.scrollHeight);
				list.hidden = wasHidden;
				const openingUp = below < preferredHeight && above > below;
				menu.classList.toggle("is-opening-up", openingUp);
				menu.style.setProperty("--pet-ui-select-menu-list-max-height", `${Math.min(220, openingUp ? above : below)}px`);
			},
		});
	});

	if (aiConfigurationOverviewId && overviewDialog) {
		overviewDialog.focus();
	}

	const setOpenConfigurationMenu = (configurationId: string | null): void => {
		openAiConfigurationMenuId = configurationId;
		setOpenAiConfigurationMenuId(configurationId);
		configurationMenus.forEach((menu) => {
			menu.hidden = menu.dataset.aiConfigurationMenu !== configurationId;
		});
		configurationMenuTriggers.forEach((trigger) => {
			trigger.setAttribute("aria-expanded", String(trigger.dataset.aiConfigurationMenuTrigger === configurationId));
		});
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

	// ZP-2026-0085：删除连接先进入确认框，再由用户决定是否同时删除本机凭据。
	const openConfigurationDeleteDialog = (configurationId: string): void => {
		pendingDeleteAiConfigurationId = configurationId;
		setPendingDeleteAiConfigurationId(configurationId);
		setOpenConfigurationMenu(null);
		syncMarkup();
		root.querySelector<HTMLElement>("[data-ai-configuration-delete-dialog]")?.focus();
	};

	const closeConfigurationDeleteDialog = (): void => {
		if (!pendingDeleteAiConfigurationId) {
			return;
		}

		pendingDeleteAiConfigurationId = null;
		setPendingDeleteAiConfigurationId(null);
		syncMarkup();
	};

	const confirmConfigurationDelete = (): void => {
		const configurationId = pendingDeleteAiConfigurationId;
		if (!configurationId) {
			return;
		}

		const configuration = aiSettingsStore
			.getConfigurations()
			.find((candidate) => candidate.id === configurationId);
		const shouldDeleteCredential = Boolean(
			root.querySelector<HTMLInputElement>("[data-ai-configuration-delete-credential]")?.checked,
		);

		pendingDeleteAiConfigurationId = null;
		setPendingDeleteAiConfigurationId(null);
		aiSettingsStore.deleteConfiguration(configurationId);

		if (!configuration) {
			const nextAiSettings = aiSettingsStore.getSnapshot();
			aiSettingsFormDraft = createConsoleAiSettingsFormDraft(nextAiSettings);
			modelItems = [...aiSettingsFormDraft.modelIds];
			modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
			setAiSettings(nextAiSettings);
			setAiSettingsFormDraft(aiSettingsFormDraft);
			setAiConnectionDiagnostic(null);
			syncMarkup();
			return;
		}

		const serviceName = configuration.serviceName?.trim() || configuration.providerId;
		// 连接已删除；凭据清理失败时仍完成删除，但必须把残留 key 明确告知用户。
		if (shouldDeleteCredential) {
			void Promise.resolve(
				aiCredentialStore.deleteCredential(configuration.credentialRef, configuration.providerId),
			)
				.then(() => {
					toastController.show({
						title: "AI 连接已删除",
						message: `「${serviceName}」与本机保存的 API Key 已一并删除。`,
						tone: "success",
					});
				})
				.catch(() => {
					toastController.show({
						title: "连接已删除，本机 Key 清理失败",
						message: "该 Key 仍保留在本机凭据文件中；请检查凭据存储权限后重试删除或手动清除。",
					});
				})
				.finally(() => {
					syncMarkup();
				});
		} else {
			toastController.show({
				title: "AI 连接已删除",
				message: "按你的选择保留了本机 API Key：它仍在本机凭据文件中，可被同一服务商的其他连接继续使用；如需彻底清除，请在对应连接中选择清除。",
			});
		}

		const nextAiSettings = aiSettingsStore.getSnapshot();
		aiSettingsFormDraft = createConsoleAiSettingsFormDraft(nextAiSettings);
		modelItems = [...aiSettingsFormDraft.modelIds];
		modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
		setAiSettings(nextAiSettings);
		setAiSettingsFormDraft(aiSettingsFormDraft);
		setAiConnectionDiagnostic(null);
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
			authPolicySelect,
			baseUrlInput,
			discovery: aiSettingsFormDraft.discovery,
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

		// ZP-2026-0087：空地址与协议/格式错误在测试前明确指出（地址栏未渲染时不适用）。
		if (baseUrlInput) {
			const provider = listAiProviders().find(
				(candidate) => candidate.id === aiSettingsFormDraft.providerId,
			);
			const defaultBaseURL = getDefaultApiBaseURLForSettings(
				provider,
				getServicePresetForSettings(aiSettingsFormDraft),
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
		const baseURLValidation = validateAiApiBaseURLInput(aiSettingsFormDraft.baseURL);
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

	const modelDiscoveryController = createAiSettingsModelDiscoveryController({
		initialAiModelDiscoveryResult,
		initialIsDiscoveringAiModels,
		aiModelDiscoverer,
		getDiscoverySnapshot: () => {
			if (!providerSelect || !modelInput) {
				return null;
			}

			return readAiSettingsFormDraft({
				serviceNameInput,
				providerSelect,
				modelInput,
				modelItems,
				modelMetadata,
				servicePresetInput,
				apiFormatSelect,
				authPolicySelect,
				baseUrlInput,
				discovery: aiSettingsFormDraft.discovery,
			});
		},
		getDraftApiKey: readDraftApiKey,
		getModelInput: () => modelInput,
		getModelItems: () => modelItems,
		ensureModelMetadata,
		// ZP-2026-0088：连接级发现记录由面板持有并随草稿透传；undefined 清除。
		setDiscoveryRecord: (record) => {
			if (record) {
				aiSettingsFormDraft = { ...aiSettingsFormDraft, discovery: record };
			} else {
				const { discovery: _cleared, ...restDraft } = aiSettingsFormDraft;
				aiSettingsFormDraft = restDraft;
			}
			setAiSettingsFormDraft(aiSettingsFormDraft);
		},
		updateFormDraft,
		setAiModelDiscoveryResult,
		setIsDiscoveringAiModels,
		syncMarkupPreservingDialogScroll,
	});

	mountAiServicePresetSearch(root);

	openFormActions.forEach((action) => {
		action.addEventListener("click", () => {
			rememberDialogOrigin(action);
			setAiSettingsEditingModelId(null);
			setOpenConfigurationMenu(null);
			collapseApiAddressEditing();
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
			focusFormEntry();
		});
	});

	// ZP-2026-0091：编辑与“修复连接”共用同一编辑入口；修复额外聚焦可修正字段。
	const openConnectionEditor = (
		configurationId: string | undefined,
		repairField?: string,
	): void => {
		const configuration = readConfigurationById({
			aiSettingsStore,
			configurationId,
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
		if (repairField) {
			focusConnectionRepairField(repairField);
		} else {
			focusFormEntry();
		}
	};

	editConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			rememberDialogOrigin(action);
			setAiSettingsEditingModelId(null);
			setOpenConfigurationMenu(null);
			collapseApiAddressEditing();
			openConnectionEditor(action.dataset.aiConfigurationEdit);
		});
	});

	// ZP-2026-0114：显式从连接卡开始聊天时，携带连接身份；普通入口仍不改全局选模。
	const chatActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-chat]"),
	);
	chatActions.forEach((action) => {
		action.addEventListener("click", () => {
			setOpenConfigurationMenu(null);
			void openPetChatWindow({
				configurationId: action.dataset.aiConfigurationChat,
			}).catch(() => {
				toastController.show({
					title: "聊天入口未能送达",
					message: "请重新点击连接开始聊天，并确认聊天窗口中的连接。",
				});
			});
		});
	});

	const repairConnectionActions = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-ai-configuration-repair]"),
	);
	repairConnectionActions.forEach((action) => {
		action.addEventListener("click", () => {
			rememberDialogOrigin(action);
			setAiSettingsEditingModelId(null);
			setOpenConfigurationMenu(null);
			collapseApiAddressEditing();
			openConnectionEditor(
				action.dataset.aiConfigurationRepair,
				action.dataset.aiConfigurationRepairField,
			);
		});
	});

	addModelActions.forEach((action) => {
		action.addEventListener("click", () => {
			setOpenConfigurationMenu(null);
			setAiModelConfigurationFilter(action.dataset.aiConfigurationAddModel ?? null);
			setAiModelServiceFilter(null);
			setAiModelSearchQuery("");
			setAiSettingsPage("models");
			syncMarkup();
			root.querySelector<HTMLElement>("[data-ai-model-add]")?.focus();
		});
	});

	const openModelEditor = (action: HTMLButtonElement, editingModelId?: string): void => {
		const configuration = readConfigurationById({ aiSettingsStore, configurationId: action.dataset.configurationId });
		if (!configuration || (editingModelId && !configuration.modelIds.includes(editingModelId))) return;
		rememberDialogOrigin(action);
		aiModelEditorBaselines.set(root, [...configuration.modelIds]);
		collapseApiAddressEditing();
		aiSettingsFormDraft = createDraftFromConfiguration(configuration);
		modelItems = [...aiSettingsFormDraft.modelIds];
		modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
		setAiSettingsFormDraft(aiSettingsFormDraft);
		setAiSettingsFormMode(editingModelId ? "edit-model" : "add-model", configuration.id);
		setAiSettingsEditingModelId(editingModelId ?? null);
		aiSettingsFormStage = "connection-form";
		setAiSettingsFormStage(aiSettingsFormStage);
		setAiConnectionDiagnostic(null);
		setAiSettingsFormHasDraftApiKey(false);
		setAiModelDiscoveryResult(null);
		syncMarkup();
		focusFormEntry();
	};
	root.querySelectorAll<HTMLButtonElement>("[data-ai-model-add][data-configuration-id]").forEach((action) => {
		action.addEventListener("click", () => openModelEditor(action));
	});
	root.querySelectorAll<HTMLButtonElement>('[data-ai-model-action="edit"]').forEach((action) => {
		action.addEventListener("click", () => {
			if (action.dataset.modelId) openModelEditor(action, action.dataset.modelId);
		});
	});
	root.querySelectorAll<HTMLButtonElement>('[data-ai-model-action="remove"]').forEach((action) => {
		action.addEventListener("click", () => {
			if (aiModelMutationLocks.has(root)) return;
			const configuration = readConfigurationById({ aiSettingsStore, configurationId: action.dataset.configurationId });
			const modelId = action.dataset.modelId;
			const enabledModels = configuration ? getEnabledAiConfigurationModels(configuration) : [];
			if (!configuration || !modelId || !enabledModels.some((model) => model.id === modelId) || enabledModels.length <= 1) return;
			aiModelMutationLocks.add(root);
			action.disabled = true;
			void Promise.resolve().then(() => {
				const current = readConfigurationById({ aiSettingsStore, configurationId: configuration.id });
				const currentEnabledModels = current ? getEnabledAiConfigurationModels(current) : [];
				if (!current || !currentEnabledModels.some((model) => model.id === modelId) || currentEnabledModels.length <= 1) throw new Error("The model removal target changed");
				const remainingModelIds = current.modelIds.filter((id) => id !== modelId);
				const remainingEnabledModelIds = currentEnabledModels.filter((model) => model.id !== modelId).map((model) => model.id);
				aiSettingsStore.saveConfiguration({
					...current,
					modelId: current.modelId === modelId || !remainingEnabledModelIds.includes(current.modelId) ? remainingEnabledModelIds[0] : current.modelId,
					modelIds: remainingModelIds,
					models: current.models.map((model) => model.id === modelId ? { ...model, enabled: false } : model),
				});
				return aiSettingsStore.flush?.();
			}).then(() => {
				toastController.show({ title: "模型已移除", message: modelId, tone: "success" });
			}).catch(() => {
				toastController.show({ title: "模型移除未能保存", message: "本机存储写入失败，请检查存储后重试；当前会话中的修改可能在重启后丢失。" });
			}).finally(() => {
				aiModelMutationLocks.delete(root);
				setAiSettings(aiSettingsStore.getSnapshot());
				syncMarkup();
			});
		});
	});
	root.querySelectorAll<HTMLButtonElement>('[data-ai-model-action="test"]').forEach((action) => {
		action.addEventListener("click", () => {
			if (isTestingAiConnection || pendingAiModelTest) return;
			const configuration = readConfigurationById({ aiSettingsStore, configurationId: action.dataset.configurationId });
			const modelId = action.dataset.modelId;
			if (!configuration || !modelId || !configuration.modelIds.includes(modelId)) return;
			pendingAiModelTest = { configurationId: configuration.id, modelId };
			setPendingAiModelTest(pendingAiModelTest);
			isTestingAiConnection = true;
			setIsTestingAiConnection(true);
			toastController.show({ title: "正在测试模型", message: `${modelId} · ${describeAiConnectionTestRisk().summary}`, durationMs: 2200 });
			syncMarkupPreservingDialogScroll();
			void Promise.resolve().then(() => aiConnectionTester(createAiSettingsConnectionTestSnapshot(configuration, modelId)))
				.catch(() => createAiSettingsConnectionTestFailureDiagnostic(configuration, modelId))
				.then((diagnostic) => {
					if (diagnostic.modelId !== modelId || !aiSettingsStore.recordConnectionTest(configuration.id, { ...diagnostic, testedAt: new Date().toISOString() }, configuration.testRevision)) return;
					showAiConnectionTestResultToast({ diagnostic, toastController, routeContext: { servicePresetId: configuration.servicePresetId, baseURL: configuration.baseURL } });
				}).finally(() => {
					pendingAiModelTest = null;
					setPendingAiModelTest(null);
					isTestingAiConnection = false;
					setIsTestingAiConnection(false);
					syncMarkupPreservingDialogScroll();
				});
		});
	});

	cancelFormActions.forEach((action) => {
		action.addEventListener("click", () => {
			closeSettingsForm(action);
		});
	});

	window.addEventListener("keydown", (event) => {
		if (event.key !== "Tab") return;
		const dialog = root.querySelector<HTMLElement>('[data-ai-settings-dialog] [role="dialog"]');
		if (!dialog) return;
		const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
			'button, input, select, textarea, summary, a[href], [tabindex="0"]',
		)).filter((element) => element.tabIndex >= 0 && !element.matches(":disabled, [aria-hidden=true]") && element.getClientRects().length > 0);
		const first = controls[0];
		const last = controls[controls.length - 1];
		if (!first || !last) return;
		if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
			event.preventDefault();
			first.focus();
		}
	}, { signal });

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
			const menu = configurationMenus.find((element) => element.dataset.aiConfigurationMenu === configurationId);
			if (openAiConfigurationMenuId) menu?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
			else trigger.focus();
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
			}
		},
		{ signal },
	);
	window.addEventListener(
		"keydown",
		(event) => {
			if (openAiConfigurationMenuId && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
				const menu = configurationMenus.find((element) => element.dataset.aiConfigurationMenu === openAiConfigurationMenuId);
				if (!menu?.contains(document.activeElement)) return;
				const items = Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []);
				const current = items.indexOf(document.activeElement as HTMLElement);
				const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
					: (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
				event.preventDefault();
				items[next]?.focus();
				return;
			}
			if (event.key !== "Escape") return;

			if (pendingDeleteAiConfigurationId) {
				event.preventDefault();
				closeConfigurationDeleteDialog();
				return;
			}

			if (aiConfigurationOverviewId) {
				event.preventDefault();
				closeConfigurationOverview();
				return;
			}

			if (openAiConfigurationMenuId) {
				event.preventDefault();
				const trigger = configurationMenuTriggers.find((element) => element.dataset.aiConfigurationMenuTrigger === openAiConfigurationMenuId);
				setOpenConfigurationMenu(null);
				trigger?.focus();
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
			collapseApiAddressEditing();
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
			focusFormEntry();
		});
	});

	servicePresetBackActions.forEach((action) => {
		action.addEventListener("click", () => {
			collapseApiAddressEditing();
			aiSettingsFormStage = "provider-selection";
			setAiSettingsFormStage(aiSettingsFormStage);
			setAiConnectionDiagnostic(null);
			setAiSettingsFormHasDraftApiKey(false);
			setAiModelDiscoveryResult(null);
			syncMarkup();
			focusFormEntry();
		});
	});

	apiAddressEditActions.forEach((action) => {
		action.addEventListener("click", () => {
			if (aiSettingsFormEditingApiAddress) {
				return;
			}

			aiSettingsFormEditingApiAddress = true;
			setAiSettingsFormEditingApiAddress(true);
			syncMarkup();
			root.querySelector<HTMLInputElement>("[data-ai-base-url-field]")?.focus();
		});
	});

	if (providerSelect && modelInput && (saveConfigurationAction || testSaveConfigurationAction)) {
		root.querySelectorAll<HTMLInputElement>("[data-ai-model-display-name]").forEach((input) => {
			input.addEventListener("input", () => {
				modelMetadata = modelMetadata.map((model) => model.id === input.dataset.aiModelDisplayName
					? { ...model, displayName: input.value.trim() || undefined } : model);
				updateFormDraft();
			});
		});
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
				modelDiscoveryController.resetForConnectionChange();
				collapseApiAddressEditing();
				// ZP-2026-0087：切换 provider 同样不复用旧 credentialRef / 已输入 Key。
				modelInput.dataset.aiCredentialRef = "";
				if (apiKeyInput) {
					apiKeyInput.value = "";
				}
				setAiSettingsFormHasDraftApiKey(false);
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
				syncMarkupPreservingDialogScroll();
				return;
			}

			const nextPreset = getAiServicePreset(servicePresetInput.value);
			modelDiscoveryController.resetForConnectionChange();
			collapseApiAddressEditing();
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

			// ZP-2026-0087：切换服务预设即切换服务——旧连接的 credentialRef 与
			// 已输入的 Key 不复用到新服务；编辑态分离为新建连接，原连接保持不变。
			if (nextPreset.id !== previousPreset?.id) {
				modelInput.dataset.aiCredentialRef = "";
				if (apiKeyInput) {
					apiKeyInput.value = "";
				}
				setAiSettingsFormHasDraftApiKey(false);

				if (editingConfigurationId) {
					setAiSettingsFormMode("create");
					aiSettingsFormStage = "connection-form";
					setAiSettingsFormStage(aiSettingsFormStage);
					if (serviceNameInput) {
						serviceNameInput.value = nextPreset.displayName;
					}
					toastController.show({
						title: "已切换服务商",
						message: "将保存为新的 AI 连接；原连接与已保存的 API Key 保持不变，请重新填写新服务的 Key。",
					});
				}
			}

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
			syncMarkupPreservingDialogScroll();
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
				modelDiscoveryController.trigger("auto");
			});
		});
		mountSelectMenu({
			menu: defaultModelMenu,
			select: defaultModelSelect,
			onBeforeOpen: () => modelDiscoveryController.trigger("auto"),
		});
		baseUrlInput?.addEventListener("input", () => {
			modelDiscoveryController.resetForConnectionChange();
			updateFormDraft();
			updateTestSaveControls();
			updateEffectiveApiAddressSummary();
			updateApiAddressZhipuMismatchFeedback();
		});
		apiKeyInput?.addEventListener("input", () => {
			setAiConnectionDiagnostic(null);
			modelDiscoveryController.resetForConnectionChange();
			updateTestSaveControls();
		});
		apiFormatSelect?.addEventListener("change", () => {
			modelDiscoveryController.resetForConnectionChange();
			updateFormDraft();
			syncMarkupPreservingDialogScroll();
		});
		// ZP-2026-0087：自定义服务切换认证方式——Key 输入区与测试前置条件随之变化。
		authPolicySelect?.addEventListener("change", () => {
			modelDiscoveryController.resetForConnectionChange();
			setAiConnectionDiagnostic(null);
			updateFormDraft();
			updateTestSaveControls();
			syncMarkupPreservingDialogScroll();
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
			modelDiscoveryController.trigger("manual");
		});

		// ZP-2026-0088：远端候选默认不启用；批量启用是显式动作，逐项勾选仍可用。
		const enableAllDiscoveredModelsAction = root.querySelector<HTMLButtonElement>(
			"[data-ai-model-discovery-enable-all]",
		);
		enableAllDiscoveredModelsAction?.addEventListener("click", () => {
			const candidateInputs = Array.from(
				root.querySelectorAll<HTMLInputElement>("[data-ai-discovered-model]"),
			).filter((input) => input.value && !input.checked);

			if (!candidateInputs.length) {
				return;
			}

			candidateInputs.forEach((input) => {
				syncSelectedModel(input.value, true, "remote");
			});

			if (!modelInput.value.trim()) {
				modelInput.value = modelItems[0] ?? "";
			}

			updateTestSaveControls();
			syncMarkupPreservingDialogScroll();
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

		const configurationSaveFlow = createAiSettingsConfigurationSaveFlowController({
			initialIsTestingAiConnection,
			editingConfigurationId,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester,
			readDraft: () => {
				const draft = readAiSettingsFormDraft({
				serviceNameInput,
				providerSelect,
				modelInput,
				modelItems,
				modelMetadata,
				servicePresetInput,
				apiFormatSelect,
				authPolicySelect,
				baseUrlInput,
					discovery: aiSettingsFormDraft.discovery,
				});
				if (!isModelManagementForm || !editingConfigurationId) return draft;
				const current = readConfigurationById({ aiSettingsStore, configurationId: editingConfigurationId });
				if (!current) throw new Error("The edited connection no longer exists");
				if (initialAiSettingsEditingModelId) {
					if (!current.modelIds.includes(initialAiSettingsEditingModelId)) throw new Error("The edited model no longer exists");
					const edited = draft.models.find((model) => model.id === initialAiSettingsEditingModelId);
					return createDraftFromConfiguration({
						...current,
						models: current.models.map((model) => model.id === initialAiSettingsEditingModelId
							? { ...model, displayName: edited?.displayName, apiFormat: edited?.apiFormat } : model),
					});
				}
				const baselineIds = aiModelEditorBaselines.get(root) ?? current.modelIds;
				const addedIds = draft.modelIds.filter((id) => !baselineIds.includes(id));
				const newMetadata = draft.models.filter((model) => !current.models.some((candidate) => candidate.id === model.id));
				return createDraftFromConfiguration({
					...current,
					modelIds: [...new Set([...current.modelIds, ...addedIds])],
					models: [
						...current.models.map((model) => {
							const candidate = draft.models.find((item) => item.id === model.id);
							if (addedIds.includes(model.id)) return { ...model, ...candidate, enabled: true };
							return candidate?.source === "remote" && candidate.lastSeenAt !== model.lastSeenAt
								? { ...model, ...candidate, enabled: model.enabled, apiFormat: model.apiFormat } : model;
						}),
						...newMetadata,
					],
					...(draft.discovery ? { discovery: draft.discovery } : {}),
				});
			},
			readApiKey: () => apiKeyInput?.value.trim() ?? "",
			clearApiKeyInput: () => {
				if (apiKeyInput) {
					apiKeyInput.value = "";
				}
			},
			readSaveValidationError: getBaseURLSaveError,
			onSaveValidationError: (message) => {
				updateTestSaveControls();
				updateFieldFeedback("baseURL", message);
			},
			refreshDraftFromSettings: (nextAiSettings) => {
				aiSettingsFormDraft = createConsoleAiSettingsFormDraft(nextAiSettings);
				modelItems = [...aiSettingsFormDraft.modelIds];
				modelMetadata = aiSettingsFormDraft.models.map((model) => ({ ...model }));
				return aiSettingsFormDraft;
			},
			hasTestSaveBlocker: () => Boolean(getTestSaveBlockerMessage()),
			updateTestSaveControls,
			setAiSettings,
			setAiSettingsFormDraft,
			setAiSettingsFormHasDraftApiKey,
			setAiModelDiscoveryResult,
			setAiConnectionDiagnostic,
			setAiSettingsFormModeClosed: () => {
				aiSettingsFormSessions.delete(root);
				setAiSettingsFormMode("closed");
				setAiSettingsEditingModelId(null);
			},
			setIsTestingAiConnection,
			isCurrentForm,
			onFormClosed: restoreDialogOrigin,
			syncMarkup,
			syncMarkupPreservingDialogScroll,
			toastController,
		});

		aiSettingsForm?.addEventListener("submit", (event) => {
			event.preventDefault();
			if (isClearingStoredCredential) {
				return;
			}
			if (isModelManagementForm) {
				void configurationSaveFlow.saveConfiguration({ closeForm: true, showToast: true });
			} else configurationSaveFlow.testAndSaveConfiguration();
		});

		saveConfigurationAction?.addEventListener("click", (event) => {
			event.preventDefault();
			if (isClearingStoredCredential) {
				return;
			}
			void configurationSaveFlow.saveConfiguration({ closeForm: true, showToast: true });
		});

		testSaveConfigurationAction?.addEventListener("click", (event) => {
			event.preventDefault();
			if (isClearingStoredCredential) {
				return;
			}
			configurationSaveFlow.testAndSaveConfiguration();
		});
	}

	defaultChatModelSelect?.addEventListener("change", () => {
		aiSettingsStore.setDefaultChatModel(defaultChatModelSelect.value ? JSON.parse(defaultChatModelSelect.value) : null);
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

	deleteConfigurationActions.forEach((action) => {
		action.addEventListener("click", () => {
			const configurationId = action.dataset.aiConfigurationDelete;

			if (!configurationId) {
				return;
			}

			openConfigurationDeleteDialog(configurationId);
		});
	});

	deleteDialogCancelActions.forEach((action) => {
		action.addEventListener("click", () => {
			closeConfigurationDeleteDialog();
		});
	});

	deleteDialogConfirmActions.forEach((action) => {
		action.addEventListener("click", () => {
			confirmConfigurationDelete();
		});
	});

	// ZP-2026-0085：换 Key 场景下显式清除本机旧 Key（含旧 provider id
	// fallback key），不必先删除连接。
	clearStoredCredentialAction?.addEventListener("click", () => {
		if (isClearingStoredCredential) {
			return;
		}

		const editingId = root.querySelector<HTMLElement>("[data-ai-settings-dialog]")?.dataset.aiEditingConfiguration;
		const configuration = editingId
			? aiSettingsStore.getConfigurations().find((candidate) => candidate.id === editingId)
			: undefined;

		if (!configuration) {
			return;
		}

		applyCredentialClearLock(true);
		void Promise.resolve()
			.then(() => aiCredentialStore.deleteCredential(configuration.credentialRef, configuration.providerId))
			.then(() => {
				toastController.show({
					title: "本机 Key 已清除",
					message: "已删除该连接保存在本机的 API Key（含旧版共享 Key）。保存新 Key 前连接将不可用。",
					tone: "success",
				});
			})
			.catch(() => {
				toastController.show({
					title: "本机 Key 清除失败",
					message: "请检查凭据存储权限后重试。",
				});
			})
			.finally(() => {
				applyCredentialClearLock(false);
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
			// ZP-2026-0089：触发时再次披露真实请求 / 额度 / 限流风险（按钮 tooltip 与表单已提前展示）。
			toastController.show({
				title: "正在测试 AI 连接",
				message: `${configuration.providerId} / ${configuration.modelId} · ${describeAiConnectionTestRisk().summary}`,
				durationMs: 2200,
			});
			syncMarkup();
			void aiConnectionTester(
				createAiSettingsConnectionTestSnapshot(configuration),
			)
				.then((diagnostic) => {
					aiSettingsStore.recordConnectionTest(configuration.id, { ...diagnostic, testedAt: new Date().toISOString() }, configuration.testRevision);
					setAiConnectionDiagnostic(diagnostic);
					showAiConnectionTestResultToast({
						diagnostic,
						toastController,
						routeContext: {
							servicePresetId: configuration.servicePresetId,
							baseURL: configuration.baseURL,
						},
					});
				})
				.catch(() => {
					const diagnostic = createAiSettingsConnectionTestFailureDiagnostic(configuration);
					aiSettingsStore.recordConnectionTest(configuration.id, { ...diagnostic, testedAt: new Date().toISOString() }, configuration.testRevision);
					setAiConnectionDiagnostic(diagnostic);
					showAiConnectionTestResultToast({
						diagnostic,
						toastController,
						routeContext: {
							servicePresetId: configuration.servicePresetId,
							baseURL: configuration.baseURL,
						},
					});
				})
				.finally(() => {
					isTestingAiConnection = false;
					setIsTestingAiConnection(false);
					syncMarkup();
			});
		});
	});

	if (aiSettingsPage === "advanced") {
		fillCredentialStorageNotice();
	}
}
