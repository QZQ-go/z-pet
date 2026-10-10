import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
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
import { getEnabledAiConfigurationModels, renderAiModelOverview } from "./ai-settings-model-overview";
import { escapeHtml } from "./rendering";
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

function renderAiFirstRunSetup(view: ConsoleAiFirstRunSetupView): string {
	const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
	const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
	const recommendation = !isOnline
		? "当前看起来处于离线状态：优先选择本地模型或演示聊天，联网后再补云端连接。"
		: isDesktop
			? "桌面端推荐：有 API Key 就先连接云端；不想托管凭据时，选择本地模型。"
			: "浏览器预览推荐：先用演示聊天确认体验，再连接云端或本机模型。";

	if (view === "account") {
		return `
			<section class="pet-ai-first-run" data-ai-first-run-setup aria-labelledby="ai-first-run-title">
				<div class="pet-ai-first-run__heading">
					<p class="pet-console-section__eyebrow">首次设置</p>
					<h2 id="ai-first-run-title">连接你的 AI 账号</h2>
					<p>当前版本通过服务商连接完成账号认证。选择一个云端服务商，按页面要求填写 API Key 或账号信息。</p>
				</div>
				<div class="pet-ai-first-run__actions">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-ai-first-run-open-provider>选择云端服务</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-first-run-back>返回</button>
				</div>
			</section>
		`.trim();
	}

	return `
		<section class="pet-ai-first-run" data-ai-first-run-setup aria-labelledby="ai-first-run-title">
			<div class="pet-ai-first-run__heading">
				<p class="pet-console-section__eyebrow">首次设置</p>
				<h2 id="ai-first-run-title">让桌宠开口</h2>
				<p>选一种开始方式。你也可以先用本地演示回复，再回来完成配置。</p>
				<p class="pet-ai-first-run__recommendation" data-ai-first-run-recommendation>${escapeHtml(recommendation)}</p>
			</div>
			<div class="pet-ai-first-run__choices" role="list" aria-label="AI 配置方式">
				<button class="pet-ai-first-run__choice" type="button" data-ai-first-run-api-key>
					<strong>使用 API Key</strong><span>连接 OpenAI、DeepSeek、智谱等云端服务。</span>
				</button>
				<button class="pet-ai-first-run__choice" type="button" data-ai-first-run-account>
					<strong>连接账号 / 套餐</strong><span>选择支持的服务商，按其认证方式继续。</span>
				</button>
				<div class="pet-ai-first-run__choice pet-ai-first-run__choice--local" role="listitem">
					<strong>使用本地模型</strong><span>连接已经运行的 Ollama、LM Studio 或兼容服务。</span>
					<div class="pet-ai-first-run__local-actions">
						<button class="pet-ui-pill-action" type="button" data-ai-first-run-local-preset="ollama">Ollama</button>
						<button class="pet-ui-pill-action" type="button" data-ai-first-run-local-preset="lm-studio">LM Studio</button>
						<button class="pet-ui-pill-action" type="button" data-ai-first-run-local-preset="llama-cpp">llama.cpp</button>
					</div>
				</div>
				<button class="pet-ai-first-run__choice pet-ai-first-run__choice--later" type="button" data-ai-first-run-later>
					<strong>稍后设置</strong><span>保留入口，先试试离线演示模式。</span>
				</button>
			</div>
			<div class="pet-ai-first-run__footer">
				<span>已配置连接后，向导不会再次自动出现。</span>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-first-run-open-demo>打开演示聊天</button>
			</div>
		</section>
	`.trim();
}

function renderAiTitleTaskModelSetting({
	aiConfigurations,
	titleTaskModel,
	defaultChatModel,
}: {
	aiConfigurations: readonly AiSettingsConfiguration[];
	titleTaskModel: AiTitleTaskModelConfig | null;
	defaultChatModel: AiModelSelection | null;
}): string {
	let optionIndex = 0;
	const options = aiConfigurations
		.map((configuration) => {
			const serviceName = getAiServiceName(
				configuration.providerId,
				configuration.servicePresetId,
				configuration.serviceName,
			);

			const models = getEnabledAiConfigurationModels(configuration).map((model) => {
				const selected =
					titleTaskModel?.configurationId === configuration.id
					&& titleTaskModel.modelId === model.id;
				const label = model.displayName ?? model.id;
				const value = String(optionIndex);
				optionIndex += 1;

				return `
					<option value="${escapeHtml(value)}" data-ai-title-task-configuration-id="${escapeHtml(configuration.id)}" data-ai-title-task-model-id="${escapeHtml(model.id)}" ${selected ? "selected" : ""}>${escapeHtml(label)}</option>
				`.trim();
			}).join("");
			return models ? `<optgroup label="${escapeHtml(serviceName)}">${models}</optgroup>` : "";
		})
		.join("");
	const defaultOptions = aiConfigurations.map((configuration) => {
		const serviceName = getAiServiceName(configuration.providerId, configuration.servicePresetId, configuration.serviceName);
		const models = getEnabledAiConfigurationModels(configuration).map((model) => {
			const selected = defaultChatModel?.configurationId === configuration.id && defaultChatModel.modelId === model.id;
			return `<option value="${escapeHtml(JSON.stringify({ configurationId: configuration.id, modelId: model.id }))}" ${selected ? "selected" : ""}>${escapeHtml(model.displayName ?? model.id)}</option>`;
		}).join("");
		return models ? `<optgroup label="${escapeHtml(serviceName)}">${models}</optgroup>` : "";
	}).join("");
	const hasOptions = options.length > 0;

	return `
		<section class="pet-ai-advanced-section" data-ai-title-task-model-setting aria-labelledby="ai-title-task-heading">
			<h3 id="ai-title-task-heading">会话</h3>
			<div class="pet-ui-settings-row pet-ui-settings-row--standalone pet-ai-advanced-setting-row">
				<div class="pet-ai-advanced-setting-row__copy">
					<label for="console-ai-default-chat-model">新会话默认模型</label>
					<p id="ai-default-chat-model-help">聊天中可随时切换；已有会话保留自己的选择。</p>
				</div>
				<select id="console-ai-default-chat-model" class="${PET_CONSOLE_UI_CLASSES.select}" data-ai-default-chat-model-select aria-describedby="ai-default-chat-model-help" ${hasOptions ? "" : "disabled"}>
					<option value="" ${defaultChatModel ? "" : "selected"}>最近使用的模型</option>
					${defaultOptions}
				</select>
			</div>
			<div class="pet-ui-settings-row pet-ui-settings-row--standalone pet-ai-advanced-setting-row">
				<div class="pet-ai-advanced-setting-row__copy">
					<label for="console-ai-title-task-model">自动命名</label>
					<p id="ai-title-task-help">${hasOptions ? "选择模型后，每次新会话额外调用一次来生成标题。" : "先添加 AI 连接，再选择用于命名的模型。"}</p>
				</div>
				<select id="console-ai-title-task-model" class="${PET_CONSOLE_UI_CLASSES.select}" data-ai-title-task-model-select aria-describedby="ai-title-task-help" ${hasOptions ? "" : "disabled"}>
					<option value="" ${titleTaskModel ? "" : "selected"}>关闭 · 使用首条消息</option>
					${options}
				</select>
			</div>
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
	aiFirstRunSetupView,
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
	aiCredentialStore: AiCredentialStore;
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

	const navigation = `
		<nav class="pet-ai-settings-nav" aria-label="AI 设置页面">
			<button type="button" data-ai-settings-page-open="models" aria-current="${aiSettingsPage === "models" ? "page" : "false"}">模型</button>
			<button type="button" data-ai-settings-page-open="connections" data-ai-settings-page-back aria-current="${aiSettingsPage === "connections" ? "page" : "false"}">连接</button>
			<button type="button" data-ai-settings-page-open="advanced" aria-current="${aiSettingsPage === "advanced" ? "page" : "false"}">高级设置</button>
		</nav>
	`;
	const dialog = renderAiSettingsFormDialog({
		aiSettings, aiModelOptions, aiModelDiscoveryResult, isDiscoveringAiModels,
		aiSettingsFormMode, aiSettingsFormStage, aiSettingsEditingConfigurationId,
		aiSettingsEditingModelId,
		existingModelIds: aiConfigurations.find((configuration) => configuration.id === aiSettingsEditingConfigurationId)?.modelIds ?? [],
		aiCredentialStore, aiConnectionDiagnostic,
		hasDraftApiKey: aiSettingsFormHasDraftApiKey, editingApiAddress: aiSettingsFormEditingApiAddress,
	});
	if (aiSettingsPage === "models") {
		return `<section class="pet-console-panel" data-console-panel="ai">
			${aiFirstRunSetupView ? renderAiFirstRunSetup(aiFirstRunSetupView) : ""}${navigation}
			${renderAiModelOverview({ configurations: aiConfigurations, credentialStore: aiCredentialStore,
				filters: { query: aiModelSearchQuery, service: aiModelServiceFilter, configurationId: aiModelConfigurationFilter },
				pending: pendingAiModelTest, testing: isTestingAiConnection })}${dialog}
		</section>`;
	}

	if (aiSettingsPage === "advanced") {
		return `
			<section class="pet-console-panel" data-console-panel="ai">
				${navigation}
				<div class="pet-ai-advanced-list">
					${renderAiTitleTaskModelSetting({ aiConfigurations, titleTaskModel, defaultChatModel })}
					<section class="pet-ai-advanced-section" data-ai-credential-storage-notice aria-labelledby="ai-credential-storage-heading">
						<h3 id="ai-credential-storage-heading">本机凭据存储</h3>
						<div class="pet-ui-settings-row pet-ui-settings-row--standalone pet-ai-advanced-setting-row">
							<div class="pet-ai-advanced-setting-row__copy">
								<label>存储策略</label>
								<p data-ai-credential-storage-notice-text>正在读取本机存储策略…</p>
							</div>
						</div>
					</section>
				</div>
				${dialog}
			</section>
		`.trim();
	}

	return `
		<section class="pet-console-panel" data-console-panel="ai">
			${aiFirstRunSetupView ? renderAiFirstRunSetup(aiFirstRunSetupView) : ""}
			${navigation}
			<div class="pet-ai-provider-workspace" data-ai-provider-workspace>
				<div class="pet-ai-config-list" data-ai-configuration-list aria-label="AI 连接配置">
					${configurationCards}
				</div>
			</div>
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
