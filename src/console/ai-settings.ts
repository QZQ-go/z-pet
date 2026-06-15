import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import type {
	AiConnectionModel,
	AiSettingsConfiguration,
	AiTitleTaskModelConfig,
} from "../ai/ai-settings-store";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormMode,
	ConsoleAiSettingsPage,
	ConsoleAiSettingsFormStage,
} from "./ai-settings-state";
import {
	getAiServiceName,
} from "./ai-settings-render-utils";
import {
	groupAiConfigurations,
	renderAiConfigurationCard,
} from "./ai-settings-configuration-card";
import { renderAiSettingsFormDialog } from "./ai-settings-form-dialog";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
export {
	createSavedAiConfigurationDiagnostics,
	renderAiChatActionDiagnostic,
	renderAiConnectionDiagnostic,
	renderRecentAiFailureDiagnostic,
	renderSavedAiConfigurationDiagnostics,
} from "./ai-settings-diagnostics";

function getEnabledAiConfigurationModels(
	configuration: AiSettingsConfiguration,
): AiConnectionModel[] {
	const enabledModels = configuration.models.filter((model) => model.enabled);
	if (enabledModels.length > 0) {
		return enabledModels;
	}

	return configuration.modelIds.map((modelId) => ({
		id: modelId,
		enabled: true,
		source: "legacy",
	}));
}

function renderAiTitleTaskModelSetting({
	aiConfigurations,
	titleTaskModel,
}: {
	aiConfigurations: readonly AiSettingsConfiguration[];
	titleTaskModel: AiTitleTaskModelConfig | null;
}): string {
	let optionIndex = 0;
	const options = aiConfigurations
		.flatMap((configuration) => {
			const serviceName = getAiServiceName(
				configuration.providerId,
				configuration.servicePresetId,
				configuration.serviceName,
			);

			return getEnabledAiConfigurationModels(configuration).map((model) => {
				const selected =
					titleTaskModel?.configurationId === configuration.id
					&& titleTaskModel.modelId === model.id;
				const label = `${serviceName} / ${model.displayName ?? model.id}`;
				const value = String(optionIndex);
				optionIndex += 1;

				return `
					<option value="${escapeHtml(value)}" data-ai-title-task-configuration-id="${escapeHtml(configuration.id)}" data-ai-title-task-model-id="${escapeHtml(model.id)}" ${selected ? "selected" : ""}>${escapeHtml(label)}</option>
				`.trim();
			});
		})
		.join("");
	const hasOptions = options.length > 0;
	const selectedSummary = titleTaskModel
		? aiConfigurations
			.flatMap((configuration) => getEnabledAiConfigurationModels(configuration).map((model) => ({
				configuration,
				model,
			})))
			.find(({ configuration, model }) => (
				configuration.id === titleTaskModel.configurationId
				&& model.id === titleTaskModel.modelId
			))
		: null;
	const selectedServiceName = selectedSummary
		? getAiServiceName(
				selectedSummary.configuration.providerId,
				selectedSummary.configuration.servicePresetId,
				selectedSummary.configuration.serviceName,
			)
		: "";
	const selectedModelLabel = selectedSummary
		? `${selectedServiceName} / ${selectedSummary.model.displayName ?? selectedSummary.model.id}`
		: "使用首条消息作为标题";

	return `
		<section class="${PET_CONSOLE_UI_CLASSES.surfaceCard} pet-ai-advanced-card" data-ai-title-task-model-setting>
			<div class="pet-ai-advanced-card__main">
				<div>
					<h3>会话自动命名</h3>
					<p>聊天会先用首条消息生成可识别标题；选择任务模型后，会在首轮回复完成后用轻量后台任务优化标题。</p>
				</div>
				<span class="pet-ui-tag">${escapeHtml(titleTaskModel ? "已启用 AI 优化" : "未启用 AI 优化")}</span>
			</div>
			<div class="pet-ai-advanced-setting-row">
				<div class="pet-ai-advanced-setting-row__copy">
					<strong>任务模型</strong>
					<small>${escapeHtml(selectedModelLabel)}</small>
				</div>
				<label class="pet-ai-config-mini-field" for="console-ai-title-task-model">
					<select id="console-ai-title-task-model" class="${PET_CONSOLE_UI_CLASSES.select}" data-ai-title-task-model-select ${hasOptions ? "" : "disabled"}>
						<option value="" ${titleTaskModel ? "" : "selected"}>不使用 AI 自动优化</option>
						${options}
					</select>
				</label>
			</div>
		</section>
	`.trim();
}

function renderAiProviderList({
	groups,
	activeConfigurationId,
}: {
	groups: ReturnType<typeof groupAiConfigurations>;
	activeConfigurationId: string | null;
}): string {
	if (groups.length === 0) {
		return `
			<aside class="pet-ai-provider-list" data-ai-provider-list>
				<div class="pet-ai-provider-list__header">
					<p class="pet-console-section__eyebrow">Connections</p>
					<strong>AI 连接</strong>
				</div>
				<div class="pet-ai-provider-list__empty">暂无连接</div>
			</aside>
		`.trim();
	}

	return `
		<aside class="pet-ai-provider-list" data-ai-provider-list aria-label="AI 连接列表">
			<div class="pet-ai-provider-list__header">
				<p class="pet-console-section__eyebrow">Connections</p>
				<strong>${groups.length} 个连接组</strong>
			</div>
			<div class="pet-ai-provider-list__rows">
				${groups.map((group) => {
					const configuration =
						group.configurations.find((item) => item.id === activeConfigurationId)
						?? group.configurations[0];
					const isActive = group.configurations.some(
						(item) => item.id === activeConfigurationId,
					);
					const modelCount = configuration.modelIds.length > 0
						? configuration.modelIds.length
						: 1;

					return `
						<div class="pet-ai-provider-list__row" data-ai-provider-row="${escapeHtml(configuration.id)}" data-ai-provider-row-active="${isActive ? "true" : "false"}">
							<span class="pet-ai-provider-mark" aria-hidden="true">${escapeHtml(group.serviceName.slice(0, 1).toUpperCase())}</span>
							<div class="pet-ai-provider-list__copy">
								<strong>${escapeHtml(group.serviceName)}</strong>
								<small>${escapeHtml(configuration.modelId)} · ${modelCount} 个模型</small>
							</div>
							<span class="${PET_CONSOLE_UI_CLASSES.tag}">${isActive ? "使用中" : "可选"}</span>
						</div>
					`.trim();
				}).join("")}
			</div>
		</aside>
	`.trim();
}

export function renderAiSettingsPanel({
	aiSettings,
	aiSettingsFormMode,
	aiSettingsFormStage,
	aiSettingsPage,
	aiSettingsEditingConfigurationId,
	aiSettingsFormHasDraftApiKey,
	aiModelOptions,
	aiConfigurations,
	activeConfigurationId,
	titleTaskModel,
	aiCredentialStore,
	aiConnectionDiagnostic,
	aiModelDiscoveryResult,
	isTestingAiConnection,
	isDiscoveringAiModels,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsFormStage: ConsoleAiSettingsFormStage;
	aiSettingsPage: ConsoleAiSettingsPage;
	aiSettingsEditingConfigurationId: string | null;
	aiSettingsFormHasDraftApiKey: boolean;
	aiModelOptions: readonly string[];
	aiConfigurations: AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	titleTaskModel: AiTitleTaskModelConfig | null;
	aiCredentialStore: AiCredentialStore;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isTestingAiConnection: boolean;
	isDiscoveringAiModels: boolean;
}): string {
	const configurationGroups = groupAiConfigurations(
		aiConfigurations,
		activeConfigurationId,
	);
	const configurationCards =
		aiConfigurations.length > 0
			? configurationGroups
					.map((group) =>
						renderAiConfigurationCard({
							group,
							activeConfigurationId,
							isTestingAiConnection,
							aiCredentialStore,
						}),
					)
					.join("")
			: `
			<div class="pet-ui-empty pet-ai-config-empty" data-ai-configuration-empty>
				<p><strong>还没有保存的 AI 配置</strong></p>
				<p>使用下方的加号添加服务商连接；模型会作为连接下的可选项展示，可在连接卡片内继续管理。</p>
			</div>
		`.trim();

	if (aiSettingsPage === "advanced") {
		return `
			<section class="pet-console-panel" data-console-panel="ai">
				<div class="pet-console-section__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">AI</p>
						<h2>高级设置</h2>
						<p class="pet-console-section__caption">放置低频、后台任务相关的 AI 行为；连接、凭据和默认聊天模型仍在主页面管理。</p>
					</div>
					<div class="pet-console-toolbar">
						<button class="${PET_CONSOLE_UI_CLASSES.button}" type="button" data-ai-settings-page-back>返回 AI 设置</button>
					</div>
				</div>
				<div class="pet-ai-advanced-list">
					${renderAiTitleTaskModelSetting({ aiConfigurations, titleTaskModel })}
				</div>
				${renderAiSettingsFormDialog({
					aiSettings,
					aiModelOptions,
					aiModelDiscoveryResult,
					isDiscoveringAiModels,
					aiSettingsFormMode,
					aiSettingsFormStage,
					aiSettingsEditingConfigurationId,
					aiCredentialStore,
					aiConnectionDiagnostic,
					hasDraftApiKey: aiSettingsFormHasDraftApiKey,
				})}
			</section>
		`.trim();
	}

	return `
		<section class="pet-console-panel" data-console-panel="ai">
			<div class="pet-ai-settings-summary" data-ai-settings-summary>
				<div>
					<p class="pet-console-section__eyebrow">Provider Workspace</p>
					<strong>连接、凭据和模型</strong>
					<span>${aiConfigurations.length > 0 ? `${aiConfigurations.length} 条连接配置` : "还没有保存的 AI 配置"}</span>
				</div>
				<div class="pet-console-toolbar">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost} pet-ai-settings-advanced-button" type="button" data-ai-settings-page-open="advanced" aria-label="打开 AI 高级设置" title="高级设置">
						<svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
							<path d="M12 15.25a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5Z" stroke="currentColor" stroke-width="1.7"/>
							<path d="M19.4 13.4a7.7 7.7 0 0 0 0-2.8l1.55-1.2-1.5-2.6-1.9.76a7.2 7.2 0 0 0-2.42-1.4L14.85 4h-3.7l-.28 2.16a7.2 7.2 0 0 0-2.42 1.4l-1.9-.76-1.5 2.6 1.55 1.2a7.7 7.7 0 0 0 0 2.8l-1.55 1.2 1.5 2.6 1.9-.76a7.2 7.2 0 0 0 2.42 1.4l.28 2.16h3.7l.28-2.16a7.2 7.2 0 0 0 2.42-1.4l1.9.76 1.5-2.6-1.55-1.2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
						</svg>
						<span>高级设置</span>
					</button>
				</div>
			</div>
			<div class="pet-ui-status-strip pet-ai-settings-status" data-ai-settings-status>
				<span class="${PET_CONSOLE_UI_CLASSES.tag}">本机凭据</span>
				<p>连接名称、默认模型、Key 状态和可修正字段。</p>
			</div>
			<div class="pet-ai-provider-workspace" data-ai-provider-workspace>
				${renderAiProviderList({ groups: configurationGroups, activeConfigurationId })}
				<div class="pet-ai-provider-detail" data-ai-provider-detail>
					<div class="pet-ai-config-list" data-ai-configuration-list>
						${configurationCards}
					</div>
				</div>
			</div>
			<div class="pet-ai-config-create">
				<button class="pet-ai-config-create__button" type="button" data-ai-settings-form-open="create" aria-label="新建 AI 连接" title="新建 AI 连接">
					<span aria-hidden="true"></span>
				</button>
			</div>
			${renderAiSettingsFormDialog({
				aiSettings,
				aiModelOptions,
				aiModelDiscoveryResult,
				isDiscoveringAiModels,
				aiSettingsFormMode,
				aiSettingsFormStage,
				aiSettingsEditingConfigurationId,
				aiCredentialStore,
				aiConnectionDiagnostic,
				hasDraftApiKey: aiSettingsFormHasDraftApiKey,
			})}
		</section>
	`.trim();
}
