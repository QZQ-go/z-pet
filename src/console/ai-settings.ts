import {
	type AiConnectionDiagnostic,
	redactAiConnectionBaseURL,
} from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { listAiProviders } from "../ai/ai-provider-registry";
import type {
	AiSettingsConfiguration,
	AiSettingsSnapshot,
} from "../ai/ai-settings-store";
import { escapeHtml } from "./rendering";

function formatAiConnectionDiagnosticTitle(
	diagnostic: AiConnectionDiagnostic | null,
): string {
	if (!diagnostic) {
		return "尚未测试连接";
	}

	return diagnostic.ok
		? "连接正常"
		: `连接失败：${diagnostic.errorKind ?? "unknown"}`;
}

function renderAiConnectionDiagnostic(
	diagnostic: AiConnectionDiagnostic | null,
): string {
	if (!diagnostic) {
		return `
			<div class="pet-console-section__summary" data-ai-connection-diagnostic>
				<p>测试结果会显示 provider、模型、endpoint、凭据来源和错误类别；不会显示 API key、Authorization header 或 provider 原始响应。</p>
			</div>
		`.trim();
	}

	const redactedBaseURL = redactAiConnectionBaseURL(diagnostic.baseURL);
	const rows = [
		["Provider", diagnostic.providerId],
		["Model", diagnostic.modelId],
		["Endpoint", diagnostic.endpointKind],
		["Credential", diagnostic.credentialSource],
		...(redactedBaseURL ? [["Base URL", redactedBaseURL]] : []),
		...(diagnostic.statusCode ? [["HTTP", String(diagnostic.statusCode)]] : []),
	];

	return `
		<div class="pet-console-section__summary" data-ai-connection-diagnostic>
			<p><strong>${escapeHtml(formatAiConnectionDiagnosticTitle(diagnostic))}</strong></p>
			<div class="pet-console-summary-grid">
				${rows
					.map(
						([label, value]) => `
					<div class="pet-console-summary-row" data-console-summary-row>
						<span>${escapeHtml(label)}</span>
						<strong>${escapeHtml(value)}</strong>
					</div>
				`,
					)
					.join("")}
			</div>
		</div>
	`.trim();
}

function renderAiConfigurationCard({
	configuration,
	activeConfigurationId,
	aiCredentialStore,
	isTestingAiConnection,
}: {
	configuration: AiSettingsConfiguration;
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
	isTestingAiConnection: boolean;
}): string {
	const provider = listAiProviders().find(
		(candidate) => candidate.id === configuration.providerId,
	);
	const providerName = provider?.displayName ?? configuration.providerId;
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		configuration.providerId,
	).status;
	const credentialLabel =
		credentialStatus === "configured" ? "已保存本机 key" : "缺少本机 key";
	const isActive = configuration.id === activeConfigurationId;
	const baseURLCopy = configuration.baseURL ?? "默认 provider endpoint";
	const escapedConfigurationId = escapeHtml(configuration.id);

	return `
		<div class="pet-console-section__summary" data-ai-configuration-card="${escapedConfigurationId}">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">${escapeHtml(configuration.providerId)}</p>
					<h3>${escapeHtml(providerName)}</h3>
					<p>${escapeHtml(configuration.modelId)}</p>
				</div>
				<span class="pet-console-suite-hero__status">${isActive ? "使用中" : credentialLabel}</span>
			</div>
			<div class="pet-console-summary-grid">
				<div class="pet-console-summary-row" data-console-summary-row>
					<span>Model</span>
					<strong>${escapeHtml(configuration.modelId)}</strong>
				</div>
				<div class="pet-console-summary-row" data-console-summary-row>
					<span>Base URL</span>
					<strong>${escapeHtml(baseURLCopy)}</strong>
				</div>
				<div class="pet-console-summary-row" data-console-summary-row>
					<span>Credential</span>
					<strong>${escapeHtml(credentialLabel)}</strong>
				</div>
			</div>
			<div class="pet-console-toolbar">
				<button class="pet-console-button ${isActive ? "pet-console-button--ghost" : "pet-console-button--primary"}" type="button" data-ai-configuration-activate="${escapedConfigurationId}" ${isActive ? "disabled" : ""}>激活使用</button>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-configuration-delete="${escapedConfigurationId}">删除配置</button>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-configuration-test="${escapedConfigurationId}" ${isTestingAiConnection ? "disabled" : ""}>${isTestingAiConnection ? "测试中…" : "测试链接"}</button>
			</div>
		</div>
	`.trim();
}

export function renderAiSettingsPanel({
	aiSettings,
	aiModelOptions,
	aiConfigurations,
	activeConfigurationId,
	aiCredentialStore,
	aiConnectionDiagnostic,
	isTestingAiConnection,
}: {
	aiSettings: AiSettingsSnapshot;
	aiModelOptions: readonly string[];
	aiConfigurations: AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	isTestingAiConnection: boolean;
}): string {
	const provider = listAiProviders().find(
		(candidate) => candidate.id === aiSettings.providerId,
	);
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		aiSettings.providerId,
	).status;
	const credentialLabel =
		credentialStatus === "configured" ? "已保存本机 key" : "缺少本机 key";
	const escapedModelId = escapeHtml(aiSettings.modelId);
	const escapedBaseURL = escapeHtml(aiSettings.baseURL ?? "");
	const modelOptionsListId = `console-ai-model-options-${provider?.id ?? aiSettings.providerId}`;
	const providerOptions = listAiProviders()
		.map(
			(candidate) => `
			<option value="${candidate.id}" ${candidate.id === aiSettings.providerId ? "selected" : ""}>${escapeHtml(candidate.displayName)}</option>
		`,
		)
		.join("");
	const modelOptions = aiModelOptions
		.map((modelId) => `<option value="${escapeHtml(modelId)}"></option>`)
		.join("");
	const modelHintCopy =
		provider?.id === "opencode-go"
			? "推荐从 kimi-k2.6、deepseek-v4-pro、deepseek-v4-flash、qwen3.6-plus 或 minimax-m2.7 开始；协议会按模型自动分流。"
			: provider?.recommendedModelIds.length
				? `推荐模型：${provider.recommendedModelIds.join(" / ")}`
				: "模型默认值跟随 provider。";
	const providerRequiresBaseUrl = provider?.requiresBaseUrl ?? false;
	const envVarCopy = provider?.credentialEnvVars.length
		? provider.credentialEnvVars.join(" / ")
		: "OpenAI-compatible 可以只保存本机 key，或由 endpoint 自行处理认证。";
	const configurationCards =
		aiConfigurations.length > 0
			? aiConfigurations
					.map((configuration) =>
						renderAiConfigurationCard({
							configuration,
							activeConfigurationId,
							aiCredentialStore,
							isTestingAiConnection,
						}),
					)
					.join("")
			: `
			<div class="pet-console-section__summary" data-ai-configuration-empty>
				<p><strong>还没有保存的 AI 配置</strong></p>
				<p>填写上方 4 个项目并点击“保存配置”后，这里会出现可激活、删除和测试链接的配置卡片。</p>
			</div>
		`.trim();

	return `
		<section class="pet-console-panel" data-console-panel="ai">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">AI</p>
					<h2>AI 设置</h2>
					<p class="pet-console-section__caption">默认配置仍是 WeCode / OpenAI-compatible；现在也支持 OpenCode Go，并会按模型自动分发到合适的协议适配层。</p>
				</div>
				<span class="pet-console-suite-hero__status" data-ai-credential-status>${credentialLabel}</span>
			</div>
			<div class="pet-console-slider-grid" data-ai-settings-form>
				<label class="pet-console-field" for="console-ai-provider">
					<div class="pet-console-field__header">
						<span class="pet-console-field__title">Provider</span>
					</div>
					<select id="console-ai-provider" class="pet-console-select" data-ai-setting="providerId">
						${providerOptions}
					</select>
					<span class="pet-console-field__hint">默认选择 WeCode / OpenAI-compatible endpoint；如需直连其他厂商可切换 provider。</span>
				</label>
				<label class="pet-console-field" for="console-ai-model">
					<div class="pet-console-field__header">
						<span class="pet-console-field__title">Model</span>
					</div>
					<input id="console-ai-model" class="pet-console-text-input" data-ai-setting="modelId" list="${escapeHtml(modelOptionsListId)}" type="text" value="${escapedModelId}" placeholder="provider/model 或 model id" />
					<datalist id="${escapeHtml(modelOptionsListId)}">${modelOptions}</datalist>
					<span class="pet-console-field__hint">${escapeHtml(modelHintCopy)}</span>
				</label>
				${
					providerRequiresBaseUrl
						? `
						<label class="pet-console-field" for="console-ai-base-url" data-ai-base-url-field>
							<div class="pet-console-field__header">
								<span class="pet-console-field__title">Base URL</span>
							</div>
							<input id="console-ai-base-url" class="pet-console-text-input" data-ai-setting="baseURL" type="url" value="${escapedBaseURL}" placeholder="https://api.wecodemaster.com/v1" />
							<span class="pet-console-field__hint">默认 endpoint 为 https://api.wecodemaster.com/v1；仅 OpenAI-compatible provider 会使用。</span>
						</label>
					`.trim()
						: ""
				}
				<label class="pet-console-field" for="console-ai-api-key">
					<div class="pet-console-field__header">
						<span class="pet-console-field__title">API key</span>
					</div>
					<input id="console-ai-api-key" class="pet-console-text-input" data-ai-credential-input type="password" autocomplete="off" placeholder="粘贴本机 API key" />
					<span class="pet-console-field__hint">Env: ${escapeHtml(envVarCopy)}</span>
				</label>
			</div>
			<div class="pet-console-section__summary" data-ai-settings-summary>
				<p>API key 默认保存在本机 ~/.zpet/credentials.json，不会触发系统钥匙串授权；该文件仍包含敏感明文，请勿分享。</p>
				<div class="pet-console-toolbar">
					<button class="pet-console-button pet-console-button--primary" type="button" data-ai-configuration-save>保存配置</button>
				</div>
			</div>
			<div data-ai-configuration-list>
				${configurationCards}
			</div>
			${renderAiConnectionDiagnostic(aiConnectionDiagnostic)}
		</section>
	`.trim();
}
