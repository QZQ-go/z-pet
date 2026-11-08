import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiAuthStatusValue } from "../ai/ai-auth-status";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type {
	AiModelSelection,
	AiSettingsConfiguration,
	AiTitleTaskModelConfig,
} from "../ai/ai-settings-store";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormMode,
	ConsoleAiSettingsPage,
	ConsoleAiSettingsFormStage,
	ConsoleAiFirstRunSetupView,
} from "./ai-settings-state";
import {
	getAiServiceName,
} from "./ai-settings-render-utils";
import {
	groupAiConfigurations,
	renderAiConfigurationCard,
	renderAiConfigurationDeleteDialog,
	renderAiConfigurationOverviewDialog,
} from "./ai-settings-configuration-card";
import { renderAiSettingsFormDialog } from "./ai-settings-form-dialog";
import { createAiServiceSummaries, getEnabledAiConfigurationModels, renderAiModelOverview } from "./ai-settings-model-overview";
import { escapeHtml } from "./rendering";
import { renderSelectMenu, type SelectMenuOption } from "./select-menu";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
export {
	createSavedAiConfigurationDiagnostics,
	renderAiChatActionDiagnostic,
	renderAiConnectionDiagnostic,
	renderRecentAiFailureDiagnostic,
	renderSavedAiConfigurationDiagnostics,
} from "./ai-settings-diagnostics";

const AI_PERSISTENCE_FAILURE_COPY: Record<
	string,
	{ title: string; detail: string }
> = {
	timeout: {
		title: "AI 配置存储加载超时",
		detail: "本机 AI 设置与凭据尚未读取完成，暂时无法查看或保存。可重试加载；超时不会影响其他控制台功能。",
	},
	"load-failed": {
		title: "AI 配置存储读取失败",
		detail: "无法读取本机 AI 设置与凭据。请检查本机存储权限后重试；在此期间不会写入任何配置。",
	},
};

/**
 * AI 持久化 degraded 表面（ZP-2026-0084）：canonical 加载失败/超时时，
 * AI 设置保持只读 + 可重试，不回退 localStorage 或内存实现伪装可用。
 */
export function renderAiPersistenceFailureSurface(reason: string): string {
	const copy = AI_PERSISTENCE_FAILURE_COPY[reason] ?? AI_PERSISTENCE_FAILURE_COPY["load-failed"];
	return `
		<div class="pet-ui-empty pet-ai-config-empty" data-ai-persistence-failure data-ai-persistence-failure-reason="${escapeHtml(reason)}">
			<p><strong>${escapeHtml(copy.title)}</strong></p>
			<p>${escapeHtml(copy.detail)}</p>
			<p><button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-persistence-retry>重试加载</button></p>
		</div>
	`.trim();
}

type AiModelSettingOption = {
	value: string;
	label: string;
	group: string;
	configurationId: string;
	modelId: string;
	selected: boolean;
};

function renderAiModelSettingOptGroups(
	options: readonly AiModelSettingOption[],
	renderOption: (option: AiModelSettingOption) => string,
): string {
	let markup = "";
	let currentGroup: string | null = null;
	for (const option of options) {
		if (option.group !== currentGroup) {
			if (currentGroup !== null) {
				markup += "</optgroup>";
			}
			currentGroup = option.group;
			markup += `<optgroup label="${escapeHtml(option.group)}">`;
		}
		markup += renderOption(option);
	}
	if (currentGroup !== null) {
		markup += "</optgroup>";
	}
	return markup;
}

function renderAiTitleTaskModelSetting({
	aiConfigurations,
	titleTaskModel,
	defaultChatModel,
	imageUnderstandingModel,
	part,
}: {
	aiConfigurations: readonly AiSettingsConfiguration[];
	titleTaskModel: AiTitleTaskModelConfig | null;
	defaultChatModel: AiModelSelection | null;
	/** ZP-2026-0159 C：图像理解用途；候选仅显式 supportsVision 的启用模型。 */
	imageUnderstandingModel: AiModelSelection | null;
	part: "default" | "title" | "image-understanding";
}): string {
	let optionIndex = 0;
	const names = aiConfigurations.map((configuration) => getAiServiceName(configuration.providerId, configuration.servicePresetId, configuration.serviceName));
	const serviceLabel = (configuration: AiSettingsConfiguration): string => {
		const index = aiConfigurations.indexOf(configuration);
		const name = names[index];
		const duplicates = aiConfigurations.filter((_, candidateIndex) => names[candidateIndex] === name);
		return duplicates.length > 1 ? `${name} · 账号 ${duplicates.indexOf(configuration) + 1}` : name;
	};
	const titleOptions: AiModelSettingOption[] = [];
	const defaultOptions: AiModelSettingOption[] = [];
	const imageOptions: AiModelSettingOption[] = [];
	aiConfigurations.forEach((configuration) => {
		const group = serviceLabel(configuration);
		getEnabledAiConfigurationModels(configuration).forEach((model) => {
			const label = model.displayName ?? model.id;
			titleOptions.push({
				value: String(optionIndex),
				label,
				group,
				configurationId: configuration.id,
				modelId: model.id,
				selected: titleTaskModel?.configurationId === configuration.id
					&& titleTaskModel.modelId === model.id,
			});
			optionIndex += 1;
			defaultOptions.push({
				value: JSON.stringify({ configurationId: configuration.id, modelId: model.id }),
				label,
				group,
				configurationId: configuration.id,
				modelId: model.id,
				selected: defaultChatModel?.configurationId === configuration.id && defaultChatModel.modelId === model.id,
			});
			// 视觉能力只认显式元数据，不做名称猜测；无候选时保持未配置。
			if (model.supportsVision) {
				imageOptions.push({
					value: JSON.stringify({ configurationId: configuration.id, modelId: model.id }),
					label,
					group,
					configurationId: configuration.id,
					modelId: model.id,
					selected: imageUnderstandingModel?.configurationId === configuration.id
						&& imageUnderstandingModel.modelId === model.id,
				});
			}
		});
	});
	const isImagePart = part === "image-understanding";
	const partOptions = part === "default" ? defaultOptions : isImagePart ? imageOptions : titleOptions;
	const hasOptions = partOptions.length > 0;
	const currentValue = partOptions.find((option) => option.selected)?.value ?? "";
	const nativeOptions = part === "default"
		? renderAiModelSettingOptGroups(defaultOptions, (option) => `<option value="${escapeHtml(option.value)}" ${option.selected ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
		: isImagePart
			? renderAiModelSettingOptGroups(imageOptions, (option) => `<option value="${escapeHtml(option.value)}" data-ai-image-understanding-configuration-id="${escapeHtml(option.configurationId)}" data-ai-image-understanding-model-id="${escapeHtml(option.modelId)}" ${option.selected ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
			: renderAiModelSettingOptGroups(titleOptions, (option) => `<option value="${escapeHtml(option.value)}" data-ai-title-task-configuration-id="${escapeHtml(option.configurationId)}" data-ai-title-task-model-id="${escapeHtml(option.modelId)}" ${option.selected ? "selected" : ""}>${escapeHtml(option.label)}</option>`);
	const selectId = part === "default" ? "console-ai-default-chat-model" : isImagePart ? "console-ai-image-understanding-model" : "console-ai-title-task-model";
	const emptyLabel = part === "default" ? "最近使用的模型" : isImagePart ? "未配置" : "关闭 · 使用首条消息";
	const ariaLabel = part === "default" ? "新会话默认模型" : isImagePart ? "图像理解模型" : "自动命名";
	const menuOptions: SelectMenuOption[] = [
		{ value: "", label: emptyLabel },
		...partOptions.map(({ value, label, group }) => ({ value, label, group })),
	];

	if (isImagePart) {
		return `
			<div class="pet-ui-settings-row pet-ai-advanced-setting-row" data-ai-image-understanding-model-setting>
				<div class="pet-ai-advanced-setting-row__copy">
					<label for="console-ai-image-understanding-model-trigger">图像理解</label>
					<p id="ai-image-understanding-help">${hasOptions ? "主聊天模型无法看图时，用它回答图片细节问题。" : "先添加带视觉能力的模型，再选择用于图像理解的模型。"}</p>
				</div>
				<div class="pet-ai-config-form-select-field">
					<select id="${selectId}" class="${PET_CONSOLE_UI_CLASSES.select} pet-ui-native-select-proxy" data-ai-image-understanding-model-select aria-hidden="true" tabindex="-1" ${hasOptions ? "" : "disabled"}>
						<option value="" ${currentValue ? "" : "selected"}>${emptyLabel}</option>
						${nativeOptions}
					</select>
					${renderSelectMenu({
						id: `${selectId}-trigger`,
						options: menuOptions,
						currentValue,
						ariaLabel,
						ariaDescribedby: "ai-image-understanding-help",
						disabled: !hasOptions,
						menuAttribute: 'data-ai-defaults-select-menu="imageUnderstandingModel"',
						className: "pet-ai-config-form-select-menu",
					})}
				</div>
			</div>`;
	}

	return part === "default" ? `
		<div class="pet-ui-settings-row pet-ai-advanced-setting-row" data-ai-default-model-setting>
			<div class="pet-ai-advanced-setting-row__copy">
				<label for="console-ai-default-chat-model-trigger">新会话默认模型</label>
				<p id="ai-default-chat-model-help">聊天中可随时切换；已有会话保留自己的选择。</p>
			</div>
			<div class="pet-ai-config-form-select-field">
				<select id="${selectId}" class="${PET_CONSOLE_UI_CLASSES.select} pet-ui-native-select-proxy" data-ai-default-chat-model-select aria-hidden="true" tabindex="-1" ${hasOptions ? "" : "disabled"}>
					<option value="" ${currentValue ? "" : "selected"}>${emptyLabel}</option>
					${nativeOptions}
				</select>
				${renderSelectMenu({
					id: `${selectId}-trigger`,
					options: menuOptions,
					currentValue,
					ariaLabel,
					ariaDescribedby: "ai-default-chat-model-help",
					disabled: !hasOptions,
					menuAttribute: 'data-ai-defaults-select-menu="defaultChatModel"',
					className: "pet-ai-config-form-select-menu",
				})}
			</div>
		</div>` : `
		<div class="pet-ui-settings-row pet-ai-advanced-setting-row" data-ai-title-task-model-setting>
			<div class="pet-ai-advanced-setting-row__copy">
				<label for="console-ai-title-task-model-trigger">自动命名</label>
				<p id="ai-title-task-help">${hasOptions ? "选择模型后，每次新会话额外调用一次来生成标题。" : "先添加模型，再选择用于命名的模型。"}</p>
			</div>
			<div class="pet-ai-config-form-select-field">
				<select id="${selectId}" class="${PET_CONSOLE_UI_CLASSES.select} pet-ui-native-select-proxy" data-ai-title-task-model-select aria-hidden="true" tabindex="-1" ${hasOptions ? "" : "disabled"}>
					<option value="" ${currentValue ? "" : "selected"}>${emptyLabel}</option>
					${nativeOptions}
				</select>
				${renderSelectMenu({
					id: `${selectId}-trigger`,
					options: menuOptions,
					currentValue,
					ariaLabel,
					ariaDescribedby: "ai-title-task-help",
					disabled: !hasOptions,
					menuAttribute: 'data-ai-defaults-select-menu="titleTaskModel"',
					className: "pet-ai-config-form-select-menu",
				})}
			</div>
		</div>`;
}

/**
 * ZP-2026-0131：「模型服务」分组——chip 列表概览已配置服务，
 * 点击 chip 直接进入该服务编辑表单；低频维护仍收进「管理服务商」二级窗口。
 */
function renderAiServicesGroup({
	aiConfigurations,
	aiCredentialStore,
}: {
	aiConfigurations: readonly AiSettingsConfiguration[];
	aiCredentialStore: AiCredentialStore;
}): string {
	const summaries = createAiServiceSummaries(aiConfigurations, aiCredentialStore);
	const chips = summaries.map((summary) => {
		const stateLabel = summary.missingCredential ? "，待填写密钥" : "";
		return `<button class="pet-ai-service-chip" type="button" data-ai-service-chip data-ai-configuration-edit="${escapeHtml(summary.configurationId)}"${summary.missingCredential ? " data-ai-credential-missing=\"true\"" : ""} title="编辑 ${escapeHtml(summary.name)} 的认证、地址与模型" aria-label="${escapeHtml(`编辑服务 ${summary.name}，${summary.modelCount} 个模型${stateLabel}`)}">${summary.missingCredential ? '<span class="pet-ai-service-chip__dot" aria-hidden="true"></span>' : ""}<span class="pet-ai-service-chip__name">${escapeHtml(summary.name)}</span><span class="pet-ai-service-chip__count">${summary.modelCount}</span></button>`;
	}).join("");
	const body = summaries.length
		? `<div class="pet-ai-service-chip-list">${chips}</div>`
		: `<div class="pet-ai-services-empty" data-ai-services-empty>
			<p>尚未配置服务。添加模型时可以新建服务，或复用已保存的服务。</p>
			<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-settings-form-open="create">添加模型</button>
		</div>`;
	return `
		<section class="pet-ai-group" data-ai-services-group>
			<div class="pet-ai-group__header">
				<h2>模型服务${summaries.length ? ` <span>${summaries.length}</span>` : ""}</h2>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-settings-page-open="connections" data-ai-manage-services title="单独编辑或删除服务商配置">管理服务商${summaries.length ? ` · ${summaries.length}` : ""}</button>
			</div>
			<div class="pet-ai-group__card pet-ai-services-card">${body}</div>
		</section>
	`.trim();
}

export function renderAiSettingsPanel({
	aiSettings,
	aiSettingsFormMode,
	aiSettingsFormStage,
	aiSettingsPage,
	aiModelSearchQuery = "",
	aiModelServiceFilter = null,
	aiModelConfigurationFilter = null,
	aiSettingsEditingModelId = null,
	pendingAiModelTest = null,
	openAiConfigurationMenuId,
	aiConfigurationOverviewId,
	pendingDeleteAiConfigurationId,
	aiSettingsEditingConfigurationId,
	aiSettingsFormHasDraftApiKey,
	aiSettingsFormEditingApiAddress,
	aiModelOptions,
	aiConfigurations,
	defaultChatModel,
	titleTaskModel,
	imageUnderstandingModel,
	aiCredentialStore,
	aiAuthStatuses = {},
	aiConnectionDiagnostic,
	aiModelDiscoveryResult,
	isTestingAiConnection,
	isDiscoveringAiModels,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsFormStage: ConsoleAiSettingsFormStage;
	aiSettingsPage: ConsoleAiSettingsPage;
	aiModelSearchQuery?: string;
	aiModelServiceFilter?: string | null;
	aiModelConfigurationFilter?: string | null;
	aiSettingsEditingModelId?: string | null;
	pendingAiModelTest?: AiModelSelection | null;
	aiFirstRunSetupView: ConsoleAiFirstRunSetupView | null;
	openAiConfigurationMenuId: string | null;
	aiConfigurationOverviewId: string | null;
	pendingDeleteAiConfigurationId: string | null;
	aiSettingsEditingConfigurationId: string | null;
	aiSettingsFormHasDraftApiKey: boolean;
	aiSettingsFormEditingApiAddress: boolean;
	aiModelOptions: readonly string[];
	aiConfigurations: AiSettingsConfiguration[];
	defaultChatModel: AiModelSelection | null;
	titleTaskModel: AiTitleTaskModelConfig | null;
	/** ZP-2026-0159 C：图像理解用途选择；未配置为 null。 */
	imageUnderstandingModel: AiModelSelection | null;
	aiCredentialStore: AiCredentialStore;
	aiAuthStatuses?: Readonly<Record<string, AiAuthStatusValue>>;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isTestingAiConnection: boolean;
	isDiscoveringAiModels: boolean;
}): string {
	const configurationGroups = groupAiConfigurations(aiConfigurations);
	const configurationCards =
		aiConfigurations.length > 0
			? configurationGroups
					.map((group) =>
						renderAiConfigurationCard({
							group,
							isTestingAiConnection,
							aiCredentialStore,
							aiAuthStatus: aiAuthStatuses[group.configurations[0].id],
							openMenuId: openAiConfigurationMenuId,
						}),
					)
					.join("")
			: `
			<div class="pet-ui-empty pet-ai-config-empty" data-ai-configuration-empty>
				<p><strong>添加第一个 AI 连接</strong></p>
				<p>连接云端服务或本地模型，开始和桌宠聊天。</p>
			</div>
		`.trim();

	const dialog = renderAiSettingsFormDialog({
		aiSettings, aiModelOptions, aiModelDiscoveryResult, isDiscoveringAiModels,
		aiSettingsFormMode, aiSettingsFormStage, aiSettingsEditingConfigurationId,
		aiSettingsEditingModelId,
		configurations: aiConfigurations,
		existingModelIds: aiConfigurations.find((configuration) => configuration.id === aiSettingsEditingConfigurationId)?.models.filter((model) => model.added ?? model.enabled).map((model) => model.id) ?? [],
		aiCredentialStore, aiConnectionDiagnostic,
		hasDraftApiKey: aiSettingsFormHasDraftApiKey, editingApiAddress: aiSettingsFormEditingApiAddress,
	});
	const moreSettings = `
			<details class="pet-ai-group pet-ai-more-settings" data-ai-more-settings ${aiSettingsPage === "advanced" ? "open" : ""}>
				<summary class="pet-ai-more-settings__summary"><h2>更多设置</h2></summary>
				<div class="pet-ai-group__card pet-ai-more-settings__card">
					<section class="pet-ai-advanced-section" data-ai-credential-storage-notice aria-labelledby="ai-credential-storage-heading">
						<div class="pet-ui-settings-row pet-ai-advanced-setting-row">
							<div class="pet-ai-advanced-setting-row__copy">
								<label id="ai-credential-storage-heading">本机凭据存储</label>
								<p data-ai-credential-storage-notice-text>正在读取本机存储策略…</p>
							</div>
						</div>
					</section>
				</div>
			</details>`;
	const services = aiSettingsPage === "connections" && aiSettingsFormMode === "closed" && !aiConfigurationOverviewId && !pendingDeleteAiConfigurationId ? `
		<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowModal} pet-ai-config-modal" data-ai-services-dialog>
			<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowScrim}" type="button" data-ai-services-close aria-label="关闭管理服务商"></button>
			<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindow} pet-ai-services-panel" role="dialog" aria-modal="true" aria-labelledby="ai-services-title" tabindex="-1">
				<header class="${PET_CONSOLE_UI_CLASSES.secondaryWindowHeader}"><h2 id="ai-services-title" class="${PET_CONSOLE_UI_CLASSES.secondaryWindowTitle}">管理服务商</h2><button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-services-close>关闭</button></header>
				<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowBody} pet-ai-config-list" data-ai-configuration-list aria-label="服务商配置">
					${configurationCards}
				</div>
			</div>
		</div>` : "";
	return `
		<section class="pet-console-panel pet-ai-panel" data-console-panel="ai">
			${renderAiServicesGroup({ aiConfigurations, aiCredentialStore })}
			${renderAiModelOverview({ configurations: aiConfigurations, credentialStore: aiCredentialStore,
				filters: { query: aiModelSearchQuery, service: aiModelServiceFilter, configurationId: aiModelConfigurationFilter },
				pending: pendingAiModelTest, testing: isTestingAiConnection })}
			<section class="pet-ai-group" data-ai-defaults-group>
				<div class="pet-ai-group__header"><h2>默认模型</h2></div>
				<div class="pet-ai-group__card pet-ai-defaults-card">
					${renderAiTitleTaskModelSetting({ aiConfigurations, titleTaskModel, defaultChatModel, imageUnderstandingModel, part: "default" })}
					${renderAiTitleTaskModelSetting({ aiConfigurations, titleTaskModel, defaultChatModel, imageUnderstandingModel, part: "title" })}
					${renderAiTitleTaskModelSetting({ aiConfigurations, titleTaskModel, defaultChatModel, imageUnderstandingModel, part: "image-understanding" })}
				</div>
			</section>
			${moreSettings}${services}
			${renderAiConfigurationOverviewDialog({
				configurationId: aiConfigurationOverviewId,
				aiConfigurations,
				aiCredentialStore,
			})}
			${renderAiConfigurationDeleteDialog({
				configurationId: pendingDeleteAiConfigurationId,
				aiConfigurations,
				aiCredentialStore,
			})}
			${dialog}
		</section>
	`.trim();
}
