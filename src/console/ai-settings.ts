import {
	type AiConnectionDiagnostic,
	formatAiConnectionEndpointPath,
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
	inferAiServicePresetId,
	listAiServicePresets,
	normalizeAiServiceBaseURL,
	type AiServicePresetDescriptor,
	type AiCredentialPolicy,
} from "../ai/ai-service-preset-catalog";
import { resolveAiModelRoute } from "../ai/ai-model-routing";
import type { AiApiFormat, AiModelRoute } from "../ai/ai-model-routing";
import type {
	AiConnectionModel,
	AiConnectionModelSource,
	AiSettingsConfiguration,
	AiSettingsSnapshot,
	AiTitleTaskModelConfig,
} from "../ai/ai-settings-store";
import type { AiFailureDiagnosticSummary } from "../chat/conversation-store";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormMode,
	ConsoleAiSettingsPage,
	ConsoleAiSettingsFormStage,
} from "./ai-settings-state";
import type { ConsoleAiChatActionDiagnostic } from "./ai-chat-action-diagnostic";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

function formatAiConnectionDiagnosticTitle(
	diagnostic: AiConnectionDiagnostic | null,
): string {
	if (!diagnostic) {
		return "尚未测试连接";
	}

	return diagnostic.ok
		? "连接正常"
		: formatAiConnectionDiagnosticFailureTitle(diagnostic.errorKind);
}

function formatAiConnectionDiagnosticFailureTitle(
	errorKind: AiConnectionDiagnostic["errorKind"],
): string {
	if (errorKind === "missing-credential") {
		return "缺少 API Key";
	}
	if (errorKind === "invalid-credential") {
		return "API Key 无效";
	}
	if (errorKind === "model-unavailable") {
		return "模型不可用";
	}
	if (errorKind === "provider-unavailable") {
		return "服务暂不可用";
	}
	if (errorKind === "request-timeout") {
		return "请求超时";
	}
	if (errorKind === "rate-limited") {
		return "AI 服务繁忙";
	}
	if (errorKind === "unsupported-capability") {
		return "当前连接不支持此项能力";
	}
	return "连接失败";
}

function formatAiConnectionDiagnosticAdvice(
	diagnostic: AiConnectionDiagnostic,
): string {
	if (diagnostic.ok) {
		return "这条连接可以用于当前默认模型。";
	}
	if (diagnostic.errorKind === "missing-credential") {
		return "请先填写并保存这条连接的 API Key。";
	}
	if (diagnostic.errorKind === "invalid-credential") {
		return "请检查 API Key 是否正确，或重新生成后保存。";
	}
	if (diagnostic.errorKind === "model-unavailable") {
		return "请确认模型 ID 可用，或切换为服务商推荐模型后再试。";
	}
	if (diagnostic.errorKind === "provider-unavailable") {
		return "请检查 API 地址和服务商状态，稍后再测试。";
	}
	if (diagnostic.errorKind === "request-timeout") {
		return "服务响应超时，请稍后重试或检查网络连接。";
	}
	if (diagnostic.errorKind === "rate-limited") {
		return "服务当前限流，请稍等后再试。";
	}
	if (diagnostic.errorKind === "unsupported-capability") {
		return "当前连接无法完成这项测试，请查看诊断详情确认兼容模式。";
	}
	return "请查看诊断详情确认服务商、模型、兼容模式和 API 地址。";
}

function createRedactedAiConnectionDiagnosticCopy(
	diagnostic: AiConnectionDiagnostic,
): string {
	return JSON.stringify(
		{
			ok: diagnostic.ok,
			provider: diagnostic.providerId,
			model: diagnostic.modelId,
			compatibilityMode: formatAiApiFormatLabel(diagnostic.apiFormat),
			apiFormat: diagnostic.apiFormat,
			endpoint: formatAiConnectionEndpointPath(diagnostic.endpointKind),
			baseURL: redactAiConnectionBaseURL(diagnostic.baseURL) ?? null,
			credential: diagnostic.credentialSource,
			httpStatus: diagnostic.statusCode ?? null,
			errorKind: diagnostic.errorKind ?? null,
			petCapabilities: {
				basicEmotionFeedback: true,
			},
		},
		null,
		2,
	);
}

function formatAiFailureErrorTitle(errorCode: string): string {
	return formatAiConnectionDiagnosticFailureTitle(errorCode as AiConnectionDiagnostic["errorKind"]);
}

function formatAiFailureStage(failureStage: string | undefined): string {
	if (failureStage === "credential") {
		return "凭据";
	}
	if (failureStage === "request-build") {
		return "请求构造";
	}
	if (failureStage === "chat-request") {
		return "聊天请求";
	}
	if (failureStage === "stream-parse") {
		return "流解析";
	}

	return "缺少详细诊断";
}

function createRedactedAiFailureDiagnosticCopy(
	diagnostic: AiFailureDiagnosticSummary,
): string {
	return JSON.stringify(
		{
			kind: "ai-chat-failure-diagnostic",
			errorCode: diagnostic.errorCode,
			provider: diagnostic.providerId ?? null,
			model: diagnostic.modelId ?? null,
			apiFormat: diagnostic.apiFormat ?? null,
			endpointKind: diagnostic.endpointKind ?? null,
			baseURLOrigin: diagnostic.baseURLOrigin ?? null,
			credentialSource: diagnostic.credentialSource ?? null,
			httpStatus: diagnostic.statusCode ?? null,
			failureStage: diagnostic.failureStage ?? null,
			count: diagnostic.count,
			latestCreatedAt: diagnostic.latestCreatedAt,
		},
		null,
		2,
	);
}

export function renderRecentAiFailureDiagnostic(
	diagnostics: readonly AiFailureDiagnosticSummary[] | null,
): string {
	if (diagnostics === null) {
		return `
			<div class="pet-console-section__summary" data-ai-chat-failure-diagnostic>
				<p><strong>最近聊天失败诊断</strong></p>
				<p>正在读取本机聊天失败摘要。</p>
			</div>
		`.trim();
	}

	const diagnostic = diagnostics[0];
	if (!diagnostic) {
		return `
			<div class="pet-console-section__summary" data-ai-chat-failure-diagnostic>
				<p><strong>最近聊天失败诊断</strong></p>
				<p>暂无聊天失败诊断。</p>
			</div>
		`.trim();
	}

	const rows = [
		["错误", diagnostic.errorCode],
		...(diagnostic.providerId ? [["Provider", diagnostic.providerId]] : []),
		...(diagnostic.modelId ? [["Model", diagnostic.modelId]] : []),
		...(diagnostic.apiFormat ? [["兼容模式", diagnostic.apiFormat]] : []),
		...(diagnostic.endpointKind ? [["Endpoint", diagnostic.endpointKind]] : []),
		...(diagnostic.baseURLOrigin ? [["API 地址", diagnostic.baseURLOrigin]] : []),
		...(diagnostic.credentialSource ? [["Credential", diagnostic.credentialSource]] : []),
		...(diagnostic.statusCode ? [["HTTP", String(diagnostic.statusCode)]] : []),
		["阶段", formatAiFailureStage(diagnostic.failureStage)],
		["次数", String(diagnostic.count)],
		["最近时间", diagnostic.latestCreatedAt],
	];
	const hasDetailedDiagnostic = Boolean(
		diagnostic.providerId
			&& diagnostic.modelId
			&& diagnostic.apiFormat
			&& diagnostic.endpointKind
			&& diagnostic.failureStage,
	);
	const diagnosticCopy = createRedactedAiFailureDiagnosticCopy(diagnostic);

	return `
		<div class="pet-console-section__summary" data-ai-chat-failure-diagnostic>
			<p><strong>最近聊天失败诊断：${escapeHtml(formatAiFailureErrorTitle(diagnostic.errorCode))}</strong></p>
			<p>${escapeHtml(hasDetailedDiagnostic ? "来自本机聊天历史的脱敏摘要。" : "这条失败来自旧历史或 metadata 不完整，缺少详细诊断。")}</p>
			<details class="pet-ai-diagnostic-details">
				<summary>诊断详情</summary>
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
				<div class="pet-ai-diagnostic-copy">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-chat-failure-diagnostic-copy="${escapeHtml(diagnosticCopy)}">复制最近失败诊断</button>
					<pre>${escapeHtml(diagnosticCopy)}</pre>
				</div>
			</details>
		</div>
	`.trim();
}

function getAiProviderDisplayName(providerId: string): string {
	return listAiProviders().find((candidate) => candidate.id === providerId)
		?.displayName ?? providerId;
}

function getAiServiceName(
	providerId: string,
	servicePresetId: string | undefined,
	serviceName: string | undefined,
): string {
	if (serviceName?.trim()) {
		return serviceName.trim();
	}

	const servicePreset = listAiServicePresets().find((candidate) => candidate.id === servicePresetId);
	return servicePreset?.displayName ?? getAiProviderDisplayName(providerId);
}

export function renderAiConnectionDiagnostic(
	diagnostic: AiConnectionDiagnostic | null,
): string {
	if (!diagnostic) {
		return "";
	}

	const redactedBaseURL = redactAiConnectionBaseURL(diagnostic.baseURL);
	const rows = [
		["Provider", diagnostic.providerId],
		["Model", diagnostic.modelId],
		["兼容模式", formatAiApiFormatLabel(diagnostic.apiFormat)],
		["Endpoint", formatAiConnectionEndpointPath(diagnostic.endpointKind)],
		["Credential", diagnostic.credentialSource],
		...(redactedBaseURL ? [["API 地址", redactedBaseURL]] : []),
		...(diagnostic.statusCode ? [["HTTP", String(diagnostic.statusCode)]] : []),
	];
	const diagnosticCopy = createRedactedAiConnectionDiagnosticCopy(diagnostic);

	return `
		<div class="pet-console-section__summary" data-ai-connection-diagnostic>
			<p><strong>${escapeHtml(formatAiConnectionDiagnosticTitle(diagnostic))}</strong></p>
			<p>${escapeHtml(formatAiConnectionDiagnosticAdvice(diagnostic))}</p>
			<p>${escapeHtml(formatAiBasicEmotionFeedbackCapability())}</p>
			<details class="pet-ai-diagnostic-details">
				<summary>诊断详情</summary>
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
				<div class="pet-ai-diagnostic-copy">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-connection-diagnostic-copy="${escapeHtml(diagnosticCopy)}">复制脱敏诊断</button>
					<pre>${escapeHtml(diagnosticCopy)}</pre>
				</div>
			</details>
		</div>
	`.trim();
}

export function renderAiChatActionDiagnostic(
	diagnostic: ConsoleAiChatActionDiagnostic,
): string {
	const diagnosticCopy = diagnostic.copyText;
	const traceSummary = diagnostic.traceEventCount > 0
		? `最近 ${diagnostic.traceEventCount} 条聊天动作 trace。`
		: "暂无聊天动作 trace，复现一次聊天后再复制会更有用。";

	return `
		<div class="pet-console-section__summary" data-ai-chat-action-diagnostic>
			<p><strong>聊天动作诊断</strong></p>
			<p>${escapeHtml(traceSummary)}</p>
			<details class="pet-ai-diagnostic-details">
				<summary>诊断详情</summary>
				<div class="pet-console-summary-grid">
					<div class="pet-console-summary-row" data-console-summary-row>
						<span>thinking 绑定</span>
						<strong>${escapeHtml(diagnostic.thinkingTriggerBinding)}</strong>
					</div>
					<div class="pet-console-summary-row" data-console-summary-row>
						<span>thinking 动作</span>
						<strong>${escapeHtml(diagnostic.thinkingActionAvailable ? "可用" : "不可用")}</strong>
					</div>
					<div class="pet-console-summary-row" data-console-summary-row>
						<span>可用动作 token</span>
						<strong>${escapeHtml(String(diagnostic.availableActionTokenCount))}</strong>
					</div>
				</div>
				<div class="pet-ai-diagnostic-copy">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-chat-action-diagnostic-copy="${escapeHtml(diagnosticCopy)}">复制聊天动作诊断</button>
					<pre>${escapeHtml(diagnosticCopy)}</pre>
				</div>
			</details>
		</div>
	`.trim();
}

export function renderSavedAiConfigurationDiagnostics({
	aiConfigurations,
	activeConfigurationId,
	aiCredentialStore,
}: {
	aiConfigurations: readonly AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
}): string {
	if (aiConfigurations.length === 0) {
		return "";
	}

	const rows = aiConfigurations.map((configuration) => {
		const route = getAiSettingsModelRoute(configuration);
		const serviceName = getAiServiceName(
			configuration.providerId,
			configuration.servicePresetId,
			configuration.serviceName,
		);
		const credentialStatus = aiCredentialStore.getCredentialStatus(
			configuration.credentialRef,
			configuration.providerId,
		).status;
		const credentialLabel =
			credentialStatus === "configured" ? "已保存本机 key" : "缺少本机 key";
		const baseURLCopy =
			redactAiConnectionBaseURL(configuration.baseURL) ?? "默认 API 地址";
		const statusLabel =
			configuration.id === activeConfigurationId ? "使用中" : "未使用";

		return `
			<div class="pet-console-summary-row" data-console-summary-row data-ai-saved-configuration-diagnostic="${escapeHtml(configuration.id)}">
				<span>${escapeHtml(serviceName)}</span>
				<strong>${escapeHtml([
					statusLabel,
					configuration.providerId,
					configuration.modelId,
					formatAiApiFormatLabel(route.apiFormat),
					formatAiConnectionEndpointPath(route.endpointKind),
					baseURLCopy,
					credentialLabel,
				].join(" · "))}</strong>
			</div>
		`;
	}).join("");

	return `
		<div class="pet-console-section__summary" data-ai-saved-configuration-diagnostics>
			<p><strong>已保存连接诊断</strong></p>
			<p>以下为脱敏后的连接兼容信息，用于排查服务商、模型和请求路径。</p>
			<div class="pet-console-summary-grid">
				${rows}
			</div>
		</div>
	`.trim();
}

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

function getAiSettingsModelRoute(
	aiSettings: Pick<AiSettingsSnapshot, "providerId" | "modelId" | "apiFormat"> & {
		models?: readonly AiConnectionModel[];
	},
	modelId = aiSettings.modelId,
): AiModelRoute {
	return resolveAiModelRoute({
		providerId: aiSettings.providerId,
		modelId,
		apiFormat: aiSettings.apiFormat,
		model: getAiConnectionModelMetadata(aiSettings.models ?? [], modelId),
	});
}

function formatAiBasicEmotionFeedbackCapability(): string {
	return "基础表情反馈可用";
}

function formatAiApiFormatLabel(apiFormat: AiApiFormat | undefined): string {
	if (apiFormat === "openai-responses") {
		return "OpenAI Responses";
	}
	if (apiFormat === "openai-chat-completions") {
		return "OpenAI Chat Completions";
	}
	if (apiFormat === "anthropic-messages") {
		return "Anthropic Messages";
	}
	if (apiFormat === "gemini-generate-content") {
		return "Gemini GenerateContent";
	}
	if (apiFormat === "ai-sdk-adapter-fallback") {
		return "SDK 兼容模式";
	}
	return "跟随服务商";
}

function getAiConnectionModelMetadata(
	models: readonly AiConnectionModel[],
	modelId: string,
): AiConnectionModel | null {
	return models.find((model) => model.id === modelId) ?? null;
}

function formatAiConnectionModelSource(source: AiConnectionModelSource): string {
	if (source === "recommended") {
		return "推荐";
	}
	if (source === "remote") {
		return "远端";
	}
	if (source === "manual") {
		return "手动";
	}
	return "旧配置";
}

function formatAiConnectionModelCapabilityTags(
	model: AiConnectionModel | null,
): string[] {
	const tags = ["文本", "基础表情"];

	if (model?.supportsVision === true) {
		tags.push("视觉");
	}

	if (model?.contextWindowTokens) {
		tags.push(`上下文 ${model.contextWindowTokens}`);
	}

	if (model?.maxOutputTokens) {
		tags.push(`输出 ${model.maxOutputTokens}`);
	}

	return tags;
}

function renderAiConnectionModelBadges(
	model: AiConnectionModel | null,
): string {
	const badges = [
		model ? formatAiConnectionModelSource(model.source) : "旧配置",
		...formatAiConnectionModelCapabilityTags(model),
		...(model?.lastSeenAt ? [`发现 ${model.lastSeenAt}`] : []),
	];

	return `
		<div class="pet-ai-config-model-badges" data-ai-model-metadata>
			${badges.map((badge) => `<span class="${PET_CONSOLE_UI_CLASSES.tag}">${escapeHtml(badge)}</span>`).join("")}
		</div>
	`.trim();
}

type AiConfigurationCardGroup = {
	key: string;
	serviceName: string;
	configurations: AiSettingsConfiguration[];
};

function getAiConfigurationGroupKey(
	configuration: AiSettingsConfiguration,
): string {
	const serviceName = getAiServiceName(
		configuration.providerId,
		configuration.servicePresetId,
		configuration.serviceName,
	);
	const route = getAiSettingsModelRoute(configuration);

	return [
		serviceName,
		configuration.providerId,
		route.apiFormat,
		configuration.baseURL ?? "",
	]
		.map((part) => encodeURIComponent(part))
		.join("__");
}

function groupAiConfigurations(
	configurations: AiSettingsConfiguration[],
	activeConfigurationId: string | null,
): AiConfigurationCardGroup[] {
	const groups: AiConfigurationCardGroup[] = [];

	configurations.forEach((configuration) => {
		const key = getAiConfigurationGroupKey(configuration);
		const existingGroup = groups.find((group) => group.key === key);

		if (existingGroup) {
			existingGroup.configurations.push(configuration);
			return;
		}

		groups.push({
			key,
			serviceName: getAiServiceName(
				configuration.providerId,
				configuration.servicePresetId,
				configuration.serviceName,
			),
			configurations: [configuration],
		});
	});

	if (activeConfigurationId) {
		groups.sort((left, right) => {
			const leftIsActive = left.configurations.some(
				(configuration) => configuration.id === activeConfigurationId,
			);
			const rightIsActive = right.configurations.some(
				(configuration) => configuration.id === activeConfigurationId,
			);

			if (leftIsActive === rightIsActive) {
				return 0;
			}

			return leftIsActive ? -1 : 1;
		});
	}

	return groups;
}

function getSelectedConfigurationForGroup(
	group: AiConfigurationCardGroup,
	activeConfigurationId: string | null,
): AiSettingsConfiguration {
	return (
		group.configurations.find(
			(configuration) => configuration.id === activeConfigurationId,
		) ?? group.configurations[0]
	);
}

function renderAiConfigurationCard({
	group,
	activeConfigurationId,
	isTestingAiConnection,
	aiCredentialStore,
}: {
	group: AiConfigurationCardGroup;
	activeConfigurationId: string | null;
	isTestingAiConnection: boolean;
	aiCredentialStore: AiCredentialStore;
}): string {
	const configuration = getSelectedConfigurationForGroup(
		group,
		activeConfigurationId,
	);
	const provider = listAiProviders().find(
		(candidate) => candidate.id === configuration.providerId,
	);
	const servicePreset = getServicePresetForSettings(configuration);
	const providerName = provider?.displayName ?? configuration.providerId;
	const isActive = configuration.id === activeConfigurationId;
	const escapedConfigurationId = escapeHtml(configuration.id);
	const escapedGroupKey = escapeHtml(group.key);
	const escapedServiceName = escapeHtml(group.serviceName);
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		configuration.credentialRef,
		configuration.providerId,
	).status;
	const credentialChip = credentialStatus === "configured" ? "Key 已保存" : "缺少 Key";
	const modelIds = configuration.modelIds.length > 0
		? configuration.modelIds
		: [configuration.modelId];
	const modelOptions = modelIds
		.map(
			(modelId) => `
				<option value="${escapeHtml(modelId)}" ${modelId === configuration.modelId ? "selected" : ""}>${escapeHtml(modelId)}</option>
			`,
		)
		.join("");
	const modelSelectGroups: AiDefaultModelOptionGroup[] = [{
		label: "当前连接模型",
		options: modelIds.map((modelId) => {
			const model = getAiConnectionModelMetadata(configuration.models, modelId);
			return {
				id: modelId,
				displayName: model?.displayName,
				source: model?.source === "remote" || model?.source === "recommended" || model?.source === "manual"
					? model.source
					: "enabled",
			};
		}),
	}];
	const activationAction = isActive
		? {
				attribute: "data-ai-configuration-deactivate",
				className: PET_CONSOLE_UI_CLASSES.buttonGhost,
				label: "停止使用",
			}
		: {
				attribute: "data-ai-configuration-activate",
				className: PET_CONSOLE_UI_CLASSES.buttonPrimary,
				label: "激活使用",
			};

	return `
		<div class="pet-ai-config-card-set">
			<div class="${PET_CONSOLE_UI_CLASSES.surfaceCard} pet-ai-config-card" data-ai-configuration-card="${escapedConfigurationId}" data-ai-configuration-group="${escapedGroupKey}" data-ai-configuration-active="${isActive ? "true" : "false"}">
			<div class="pet-ai-config-card__main">
				<div class="pet-ai-config-card__title-row">
					<span class="pet-ai-provider-mark" aria-hidden="true">${escapeHtml(group.serviceName.slice(0, 1).toUpperCase())}</span>
					<div class="pet-ai-config-card__title">
						<p class="pet-console-section__eyebrow">AI 服务商连接</p>
						<h3>${escapedServiceName}</h3>
						<p>${escapeHtml(servicePreset.displayName || providerName)}</p>
					</div>
				</div>
				<div class="pet-ai-config-card__meta">
					<span class="${PET_CONSOLE_UI_CLASSES.tag}">${escapeHtml(isActive ? "使用中" : "未使用")}</span>
					<span class="${PET_CONSOLE_UI_CLASSES.tag}">${escapeHtml(credentialChip)}</span>
					<span class="${PET_CONSOLE_UI_CLASSES.tag}">${escapeHtml(formatAiBasicEmotionFeedbackCapability())}</span>
					<span class="${PET_CONSOLE_UI_CLASSES.tag}">${escapeHtml(`${modelIds.length} 个模型`)}</span>
				</div>
			</div>
			<div class="pet-ai-config-card__model">
				<label class="pet-ai-config-mini-field" for="console-ai-model-${escapedConfigurationId}">
					<span>默认模型</span>
					<select id="console-ai-model-${escapedConfigurationId}" class="${PET_CONSOLE_UI_CLASSES.select} pet-ai-config-native-select" data-ai-configuration-model-select="${escapedConfigurationId}" aria-label="${escapedServiceName} 默认模型" aria-hidden="true" tabindex="-1">
						${modelOptions}
					</select>
					${renderDefaultModelSelectMenu({
						groups: modelSelectGroups,
						currentModelId: configuration.modelId,
						ariaLabel: `${group.serviceName} 默认模型`,
						menuAttribute: `data-ai-configuration-model-menu="${escapedConfigurationId}"`,
						optionAttribute: "data-ai-configuration-model-option",
					})}
				</label>
			</div>
			<div class="pet-ai-config-card__actions">
				<button class="${activationAction.className}" type="button" ${activationAction.attribute}="${escapedConfigurationId}">${activationAction.label}</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-test="${escapedConfigurationId}" ${isTestingAiConnection ? "disabled" : ""}>${isTestingAiConnection ? "测试中…" : "测试连接"}</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-edit="${escapedConfigurationId}">编辑</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-add-model="${escapedConfigurationId}">管理模型</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostDanger}" type="button" data-ai-configuration-delete="${escapedConfigurationId}">删除</button>
			</div>
			</div>
		</div>
	`.trim();
}

function getAiApiFormatOptions(
	providerId: AiSettingsSnapshot["providerId"],
	servicePreset: AiServicePresetDescriptor | undefined,
): readonly AiApiFormat[] {
	if (servicePreset && servicePreset.providerId === providerId) {
		return servicePreset.supportedApiFormats;
	}

	return listAiProviders().find((candidate) => candidate.id === providerId)
		?.supportedApiFormats ?? ["ai-sdk-adapter-fallback"];
}

function getAiModelHintCopy(
	provider: ReturnType<typeof listAiProviders>[number] | undefined,
	apiFormat: AiApiFormat,
	servicePreset: AiServicePresetDescriptor | undefined,
): string {
	if (servicePreset) {
		return `${servicePreset.displayName} 推荐模型：${servicePreset.recommendedModelIds.join(" / ")}`;
	}

	if (!provider) {
		return "模型默认值跟随服务商模板。";
	}

	const recommendedModelIds: readonly string[] =
		provider.recommendedModelIdsByApiFormat?.[apiFormat]
		?? provider.recommendedModelIds
		?? [];

	if (provider.id === "openai-compatible" && apiFormat === "openai-chat-completions") {
		return `当前服务常用模型：${recommendedModelIds.join(" / ")}`;
	}

	if (provider.id === "openai-compatible" && apiFormat === "openai-responses") {
		return `当前服务推荐模型：${recommendedModelIds.join(" / ")}`;
	}

	if (recommendedModelIds.length > 0) {
		return `推荐模型：${recommendedModelIds.join(" / ")}`;
	}

	return "模型默认值跟随服务商模板。";
}

function getAiServicePresetSummary(preset: AiServicePresetDescriptor): string {
	if (preset.id === "openai") {
		return "适合通用聊天、推理和桌宠日常对话。";
	}
	if (preset.id === "anthropic") {
		return "适合长上下文对话和稳重的文字回应。";
	}
	if (preset.id === "gemini") {
		return "适合 Google Gemini 模型和轻量多模态路线。";
	}
	if (preset.id === "openrouter") {
		return "适合通过一个账号连接多个上游模型。";
	}
	if (preset.id === "deepseek") {
		return "适合 DeepSeek 官方模型和高命中国内聊天路线。";
	}
	if (preset.id === "qwen-dashscope") {
		return "适合阿里云百炼 DashScope 千问模型。";
	}
	if (preset.id === "moonshot-kimi") {
		return "适合 Moonshot Kimi 模型和长上下文对话。";
	}
	if (preset.id === "siliconflow") {
		return "适合通过 SiliconFlow 连接多种开源和商业模型。";
	}
	if (preset.id === "groq") {
		return "适合 Groq 官方高速推理和 OpenAI 兼容聊天。";
	}
	if (preset.id === "mistral") {
		return "适合 Mistral 官方模型和欧洲云服务路线。";
	}
	if (preset.id === "perplexity") {
		return "适合 Perplexity Sonar 搜索增强聊天。";
	}
	if (preset.id === "minimax") {
		return "适合 MiniMax 官方模型和兼容接口。";
	}
	if (preset.id === "xai") {
		return "适合 xAI Grok 模型和 Responses 兼容接口。";
	}
	if (preset.id === "custom-openai-compatible") {
		return "适合本机模型、私有网关或其他兼容 OpenAI 的服务。";
	}
	return "适合使用 OpenCode Go 订阅模型服务。";
}

function renderAiServicePresetChooser(): string {
	const cards = listAiServicePresets()
		.map((preset) => {
			const recommendedModels = preset.recommendedModelIds.slice(0, 2);
			const modelBadges = recommendedModels
				.map((modelId) => `<span class="${PET_CONSOLE_UI_CLASSES.tag}">${escapeHtml(modelId)}</span>`)
				.join("");
			const summary = escapeHtml(getAiServicePresetSummary(preset));
			const helpLink = preset.helpURL
				? `<a href="${escapeHtml(preset.helpURL)}" target="_blank" rel="noreferrer">查看服务文档</a>`
				: "";

			return `
				<div class="${PET_CONSOLE_UI_CLASSES.surfaceCard} pet-ai-service-preset-card">
					<span class="pet-ai-provider-mark" aria-hidden="true">${escapeHtml(preset.displayName.slice(0, 1).toUpperCase())}</span>
					<span class="pet-ai-service-preset-card__body">
						<strong>${escapeHtml(preset.displayName)}</strong>
						<small>${summary}${helpLink ? ` <span class="pet-ai-service-preset-card__link">· ${helpLink}</span>` : ""}</small>
						<span class="pet-ai-service-preset-card__models">${modelBadges}</span>
					</span>
					<span class="pet-ai-service-preset-card__actions">
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-service-preset-choose="${escapeHtml(preset.id)}">选择</button>
					</span>
				</div>
			`;
		})
		.join("");

	return `
		<section class="pet-ai-config-form-section" data-ai-service-preset-chooser>
			<div class="pet-ai-service-preset-heading">
				<h4>选择服务商</h4>
				<p>先确定这条连接来自哪个 AI 服务，下一步只填写它真正需要的 Key、地址和默认模型。</p>
			</div>
			<div class="pet-ai-service-preset-grid">
				${cards}
			</div>
		</section>
	`.trim();
}

function getServicePresetForSettings(
	aiSettings: Pick<AiSettingsSnapshot, "providerId" | "servicePresetId" | "baseURL">,
): AiServicePresetDescriptor {
	const inferredPresetId = inferAiServicePresetId({
		providerId: aiSettings.providerId,
		baseURL: aiSettings.baseURL,
	});
	const servicePresetId = aiSettings.servicePresetId ?? inferredPresetId;
	const servicePreset = getAiServicePreset(servicePresetId);

	return servicePreset.providerId === aiSettings.providerId
		? servicePreset
		: getAiServicePreset(inferredPresetId);
}

function getDefaultApiBaseURLForSettings(
	provider: ReturnType<typeof listAiProviders>[number] | undefined,
	servicePreset: AiServicePresetDescriptor,
): string | undefined {
	return servicePreset.defaultBaseURL ?? provider?.defaultBaseURL;
}

function hasCustomApiBaseURL(
	baseURL: string | undefined,
	defaultBaseURL: string | undefined,
): boolean {
	const normalizedBaseURL = normalizeAiServiceBaseURL(baseURL);
	if (!normalizedBaseURL) {
		return false;
	}

	const normalizedDefaultBaseURL = normalizeAiServiceBaseURL(defaultBaseURL);
	return normalizedBaseURL !== normalizedDefaultBaseURL;
}

function shouldRenderApiAddressField({
	aiSettings,
	servicePreset,
	defaultBaseURL,
}: {
	aiSettings: Pick<AiSettingsSnapshot, "baseURL">;
	servicePreset: AiServicePresetDescriptor;
	defaultBaseURL: string | undefined;
}): boolean {
	return servicePreset.id === "custom-openai-compatible"
		|| servicePreset.id === "opencode-go"
		|| servicePreset.credentialPolicy !== "required"
		|| hasCustomApiBaseURL(aiSettings.baseURL, defaultBaseURL);
}

type AiDefaultModelOptionSource = "enabled" | "remote" | "recommended" | "manual";

type AiDefaultModelOption = {
	id: string;
	displayName?: string;
	source: AiDefaultModelOptionSource;
};

type AiDefaultModelOptionGroup = {
	label: string;
	options: readonly AiDefaultModelOption[];
};

type AiConnectionFormFeedbackField = "credential" | "baseURL" | "modelId" | "advanced" | "summary";

type AiConnectionFormFeedback = Partial<Record<AiConnectionFormFeedbackField, string>>;

type AiTestSaveBlocker = {
	field: "credential" | "baseURL" | "modelId";
	message: string;
} | null;

function renderAiFieldFeedback(
	field: AiConnectionFormFeedbackField,
	message: string | undefined,
): string {
	return `<small class="pet-ai-config-field-feedback" data-ai-field-feedback="${field}" ${message ? "" : "hidden"}>${escapeHtml(message ?? "")}</small>`;
}

function getAiConnectionFormFeedback(
	diagnostic: AiConnectionDiagnostic | null,
	blocker: AiTestSaveBlocker,
): AiConnectionFormFeedback {
	if (!diagnostic) {
		return blocker ? { [blocker.field]: blocker.message } : {};
	}

	if (diagnostic.ok) {
		return {};
	}

	if (diagnostic.errorKind === "missing-credential") {
		return { credential: "需要填写 API Key 后才能测试。" };
	}

	if (diagnostic.errorKind === "invalid-credential") {
		return { credential: "Key 被服务商拒绝，请检查账号或重新生成后再试。" };
	}

	if (diagnostic.errorKind === "model-unavailable") {
		return { modelId: "当前模型不可用，请切换推荐模型、刷新模型或手动输入可用模型。" };
	}

	if (diagnostic.errorKind === "provider-unavailable") {
		return { baseURL: "服务暂不可用；自定义服务请检查 API 地址。" };
	}

	if (diagnostic.errorKind === "request-timeout") {
		return { baseURL: "请求超时，请稍后重试或检查网络 / API 地址。" };
	}

	if (diagnostic.errorKind === "unsupported-capability") {
		return { advanced: "当前兼容模式不支持这次连接测试，请检查高级兼容设置。" };
	}

	if (diagnostic.errorKind === "rate-limited") {
		return { summary: "服务商正在限流，请稍后重试。" };
	}

	return { summary: "连接测试失败，请检查 Key、模型和 API 地址。" };
}

function getAiConnectionTestSaveBlocker({
	aiSettings,
	aiCredentialStore,
	shouldShowApiAddressField,
	defaultBaseURL,
	hasDraftApiKey,
	credentialPolicy,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	aiCredentialStore: AiCredentialStore;
	shouldShowApiAddressField: boolean;
	defaultBaseURL: string | undefined;
	hasDraftApiKey: boolean;
	credentialPolicy: AiCredentialPolicy;
}): AiTestSaveBlocker {
	const credentialRef = aiSettings.credentialRef ?? aiSettings.providerId;
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		credentialRef,
		aiSettings.providerId,
	).status;

	if (credentialPolicy === "required" && credentialStatus !== "configured" && !hasDraftApiKey) {
		return {
			field: "credential",
			message: "缺少 API Key，填写后才能测试连接。",
		};
	}

	if (shouldShowApiAddressField && !aiSettings.baseURL?.trim() && !defaultBaseURL?.trim()) {
		return {
			field: "baseURL",
			message: "缺少 API 地址，填写服务商 API 根地址后才能测试。",
		};
	}

	if (!aiSettings.modelId.trim()) {
		return {
			field: "modelId",
			message: "需要选择或输入默认模型后才能测试。",
		};
	}

	return null;
}

function formatAiCredentialPolicyLabel(policy: AiCredentialPolicy): string {
	if (policy === "none") {
		return "无需 API 密钥";
	}

	if (policy === "optional") {
		return "API 密钥可选";
	}

	return "API 密钥 *";
}

function formatAiCredentialPolicyHelp(
	policy: AiCredentialPolicy,
	envVarCopy: string,
): string {
	if (policy === "none") {
		return "当前服务默认不需要 API Key；应用不会保存空 Key，也不会阻塞测试连接。";
	}

	if (policy === "optional") {
		return `如果服务启动时配置了鉴权，请填写并保存 Key；否则可留空。环境变量：${envVarCopy}`;
	}

	return `只保存在本机凭据存储中。环境变量：${envVarCopy}`;
}

function addDefaultModelOption(
	options: AiDefaultModelOption[],
	seenModelIds: Set<string>,
	option: AiDefaultModelOption,
): void {
	const modelId = option.id.trim();

	if (!modelId || seenModelIds.has(modelId)) {
		return;
	}

	seenModelIds.add(modelId);
	options.push({ ...option, id: modelId });
}

function collectDefaultModelOptions({
	aiSettings,
	aiModelOptions,
	aiModelDiscoveryResult,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	aiModelOptions: readonly string[];
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
}): Record<AiDefaultModelOptionSource, AiDefaultModelOption[]> {
	const seenModelIds = new Set<string>();
	const options: Record<AiDefaultModelOptionSource, AiDefaultModelOption[]> = {
		enabled: [],
		remote: [],
		recommended: [],
		manual: [],
	};
	const enabledModelIds = aiSettings.modelIds.length > 0
		? aiSettings.modelIds
		: [aiSettings.modelId];

	enabledModelIds.forEach((modelId) => {
		const model = getAiConnectionModelMetadata(aiSettings.models, modelId);
		addDefaultModelOption(options.enabled, seenModelIds, {
			id: modelId,
			displayName: model?.displayName,
			source: "enabled",
		});
	});

	if (aiModelDiscoveryResult?.ok) {
		aiModelDiscoveryResult.models.forEach((model) => {
			addDefaultModelOption(options.remote, seenModelIds, {
				id: model.id,
				displayName: model.displayName,
				source: "remote",
			});
		});
	}

	aiModelOptions.forEach((modelId) => {
		addDefaultModelOption(options.recommended, seenModelIds, {
			id: modelId,
			source: "recommended",
		});
	});

	aiSettings.models
		.filter((model) => model.source === "manual")
		.forEach((model) => {
			addDefaultModelOption(options.manual, seenModelIds, {
				id: model.id,
				displayName: model.displayName,
				source: "manual",
			});
		});

	if (!seenModelIds.has(aiSettings.modelId)) {
		addDefaultModelOption(options.enabled, seenModelIds, {
			id: aiSettings.modelId,
			source: "enabled",
		});
	}

	return options;
}

function renderDefaultModelOptGroup(
	label: string,
	options: readonly AiDefaultModelOption[],
	currentModelId: string,
): string {
	if (!options.length) {
		return "";
	}

	return `
		<optgroup label="${escapeHtml(label)}">
			${options.map((option) => {
				const escapedModelId = escapeHtml(option.id);
				const displayName = option.displayName
					? `${option.displayName} (${option.id})`
					: option.id;
				return `
					<option value="${escapedModelId}" data-ai-model-source="${escapeHtml(option.source)}" ${option.id === currentModelId ? "selected" : ""}>${escapeHtml(displayName)}</option>
				`;
			}).join("")}
		</optgroup>
	`;
}

function formatDefaultModelOptionLabel(option: AiDefaultModelOption): string {
	return option.displayName
		? `${option.displayName} (${option.id})`
		: option.id;
}

function getCurrentDefaultModelLabel(
	groups: readonly AiDefaultModelOptionGroup[],
	currentModelId: string,
): string {
	for (const group of groups) {
		const option = group.options.find((candidate) => candidate.id === currentModelId);

		if (option) {
			return formatDefaultModelOptionLabel(option);
		}
	}

	return currentModelId;
}

function renderDefaultModelSelectMenu({
	groups,
	currentModelId,
	ariaLabel,
	menuAttribute,
	optionAttribute,
}: {
	groups: readonly AiDefaultModelOptionGroup[];
	currentModelId: string;
	ariaLabel: string;
	menuAttribute: string;
	optionAttribute: string;
}): string {
	const selectedLabel = getCurrentDefaultModelLabel(groups, currentModelId);
	const optionMarkup = groups
		.filter((group) => group.options.length > 0)
		.map((group) => `
			<div class="pet-ui-select-menu__group-label" aria-hidden="true">${escapeHtml(group.label)}</div>
			${group.options.map((option) => {
				const escapedModelId = escapeHtml(option.id);
				return `
					<button class="pet-ui-select-menu__option" type="button" role="option" aria-selected="${option.id === currentModelId ? "true" : "false"}" data-ai-select-menu-option data-ai-select-menu-value="${escapedModelId}" data-ai-model-source="${escapeHtml(option.source)}" ${optionAttribute}="${escapedModelId}">
						<span>${escapeHtml(formatDefaultModelOptionLabel(option))}</span>
					</button>
				`;
			}).join("")}
		`)
		.join("");

	return `
		<div class="pet-ui-select-menu pet-ui-select-menu--compact pet-ai-config-model-select-menu" ${menuAttribute}>
			<button class="pet-ui-select-menu__trigger" type="button" aria-haspopup="listbox" aria-expanded="false" data-ai-select-menu-trigger>
				<span>${escapeHtml(selectedLabel)}</span>
			</button>
			<div class="pet-ui-select-menu__list" role="listbox" aria-label="${escapeHtml(ariaLabel)}" hidden>
				${optionMarkup}
			</div>
		</div>
	`;
}

function renderAiDefaultModelSelector({
	aiSettings,
	modelDiscovery,
	aiModelOptions,
	aiModelDiscoveryResult,
	isDiscoveringAiModels,
	modelHintCopy,
	fieldFeedback,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	modelDiscovery: ConsoleAiSettingsFormDraft["modelDiscovery"];
	aiModelOptions: readonly string[];
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isDiscoveringAiModels: boolean;
	modelHintCopy: string;
	fieldFeedback?: string;
}): string {
	const escapedCurrentModelId = escapeHtml(aiSettings.modelId);
	const modelOptions = collectDefaultModelOptions({
		aiSettings,
		aiModelOptions,
		aiModelDiscoveryResult,
	});
	const discoveredModels = aiModelDiscoveryResult?.ok
		? aiModelDiscoveryResult.models
		: [];
	const discoveryUnsupported = modelDiscovery?.type === "none";
	const discoveryEndpointPath = aiModelDiscoveryResult
		? aiModelDiscoveryResult.endpointPath
		: formatSafeAiModelDiscoveryEndpointPath(modelDiscovery);
	const discoverySummary = aiModelDiscoveryResult
		? aiModelDiscoveryResult.ok
			? `已发现 ${discoveredModels.length} 个远端模型。`
			: "模型刷新失败，仍可选择推荐模型或手动输入。"
		: discoveryUnsupported
			? (modelDiscovery.reason ?? "当前服务暂不支持自动刷新模型。")
			: "打开选择器时会尝试刷新远端模型，也可以手动刷新。";
	const optionMarkup = [
		renderDefaultModelOptGroup("当前连接模型", modelOptions.enabled, aiSettings.modelId),
		renderDefaultModelOptGroup("远端发现", modelOptions.remote, aiSettings.modelId),
		renderDefaultModelOptGroup("推荐模型", modelOptions.recommended, aiSettings.modelId),
		renderDefaultModelOptGroup("手动模型", modelOptions.manual, aiSettings.modelId),
	].join("");
	const modelOptionGroups: AiDefaultModelOptionGroup[] = [
		{ label: "当前连接模型", options: modelOptions.enabled },
		{ label: "远端发现", options: modelOptions.remote },
		{ label: "推荐模型", options: modelOptions.recommended },
		{ label: "手动模型", options: modelOptions.manual },
	];

	return `
		<div class="pet-ai-config-form-row pet-ai-config-form-row--default-model">
			<span class="pet-ai-config-form-row__label">默认模型 *</span>
			<div class="pet-ai-config-form-row__control pet-ai-config-default-model">
				<input id="console-ai-model" data-ai-setting="modelId" data-ai-credential-ref="${escapeHtml(aiSettings.credentialRef ?? "")}" type="hidden" value="${escapedCurrentModelId}" />
				<div class="pet-ai-config-default-model__selector">
					<select id="console-ai-default-model" class="${PET_CONSOLE_UI_CLASSES.select} pet-ai-config-native-select" data-ai-default-model-select aria-label="默认模型" aria-hidden="true" tabindex="-1">
						${optionMarkup}
					</select>
					${renderDefaultModelSelectMenu({
						groups: modelOptionGroups,
						currentModelId: aiSettings.modelId,
						ariaLabel: "默认模型",
						menuAttribute: "data-ai-default-model-menu",
						optionAttribute: "data-ai-default-model-option",
					})}
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-discovery-refresh ${isDiscoveringAiModels || discoveryUnsupported ? "disabled" : ""}>${isDiscoveringAiModels ? "刷新中…" : discoveryUnsupported ? "手动输入" : "刷新模型"}</button>
				</div>
				<small>${escapeHtml(discoverySummary)}</small>
				${
					discoveryEndpointPath || aiModelDiscoveryResult?.errorKind
						? `
							<details class="pet-ai-config-discovery__diagnostic">
								<summary>刷新诊断</summary>
								${discoveryEndpointPath ? `<small>Endpoint：${escapeHtml(discoveryEndpointPath)}</small>` : ""}
								${aiModelDiscoveryResult?.errorKind ? `<small>Error kind：${escapeHtml(aiModelDiscoveryResult.errorKind)}</small>` : ""}
							</details>
						`
						: ""
				}
				<small>${escapeHtml(modelHintCopy)}</small>
				${renderAiFieldFeedback("modelId", fieldFeedback)}
				<details class="pet-ai-config-manual-models" data-ai-default-model-manual>
					<summary>手动输入模型 ID</summary>
					<div class="pet-ai-config-model-entry">
						<input class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-default-model-manual-input type="text" placeholder="例如：gpt-4o-mini" />
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-default-model-manual-add>使用</button>
					</div>
				</details>
			</div>
		</div>
	`.trim();
}

function renderAiSettingsModelEditor({
	aiSettings,
	modelDiscovery,
	aiModelOptions,
	aiModelDiscoveryResult,
	isDiscoveringAiModels,
	modelOptionsListId,
	modelHintCopy,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	modelDiscovery: ConsoleAiSettingsFormDraft["modelDiscovery"];
	aiModelOptions: readonly string[];
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isDiscoveringAiModels: boolean;
	modelOptionsListId: string;
	modelHintCopy: string;
}): string {
	const modelIds = aiSettings.modelIds.length > 0
		? aiSettings.modelIds
		: [aiSettings.modelId];
	const escapedCurrentModelId = escapeHtml(aiSettings.modelId);
	const modelOptions = aiModelOptions
		.map((modelId) => `<option value="${escapeHtml(modelId)}"></option>`)
		.join("");
	const modelRows = modelIds
		.map((modelId) => {
			const escapedModelId = escapeHtml(modelId);
			const isDefault = modelId === aiSettings.modelId;
			const model = getAiConnectionModelMetadata(aiSettings.models, modelId);
			const modelApiFormat = model?.apiFormat ?? "";
			const modelApiFormatOptions = getAiApiFormatOptions(aiSettings.providerId, getServicePresetForSettings(aiSettings));
			const formatSelectId = `console-ai-model-api-format-${escapedModelId}`;

			return `
				<li class="pet-ai-config-model-item" data-ai-model-list-item="${escapedModelId}">
					<div class="pet-ai-config-model-item__main">
						<strong>${escapeHtml(model?.displayName ?? modelId)}</strong>
						<span>${escapedModelId}${isDefault ? " · 默认模型" : ""}</span>
						${renderAiConnectionModelBadges(model)}
						<details class="pet-ai-config-model-item__advanced">
							<summary>高级模型设置</summary>
							<label class="pet-ai-config-mini-field" for="${formatSelectId}">
								<span>兼容模式</span>
								<select id="${formatSelectId}" class="${PET_CONSOLE_UI_CLASSES.select}" data-ai-model-list-api-format="${escapedModelId}">
									<option value="" ${modelApiFormat ? "" : "selected"}>跟随连接</option>
									${modelApiFormatOptions.map((format) => `<option value="${escapeHtml(format)}" ${format === modelApiFormat ? "selected" : ""}>${escapeHtml(formatAiApiFormatLabel(format))}</option>`).join("")}
									${
										aiSettings.providerId === "openai-compatible"
											? `<option value="anthropic-messages" ${modelApiFormat === "anthropic-messages" ? "selected" : ""}>${escapeHtml(formatAiApiFormatLabel("anthropic-messages"))}</option>`
											: ""
									}
								</select>
								<small>仅当该模型要求不同 API 兼容模式时修改。</small>
							</label>
						</details>
					</div>
					<div class="pet-ai-config-model-item__actions">
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-list-default="${escapedModelId}" ${isDefault ? "disabled" : ""}>设为默认</button>
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-list-remove="${escapedModelId}" ${modelIds.length <= 1 ? "disabled" : ""}>移除</button>
					</div>
				</li>
			`;
		})
		.join("");

	return `
		<div class="pet-ai-config-form-row pet-ai-config-form-row--models">
			<span class="pet-ai-config-form-row__label">模型列表 *</span>
			<div class="pet-ai-config-form-row__control">
				<input id="console-ai-model" data-ai-setting="modelId" data-ai-credential-ref="${escapeHtml(aiSettings.credentialRef ?? "")}" type="hidden" value="${escapedCurrentModelId}" />
				<div class="pet-ai-config-recommended-models" data-ai-recommended-models>
					${renderAiRecommendedModelOptions({
						aiModelOptions,
						modelIds,
						currentModelId: aiSettings.modelId,
					})}
				</div>
				${renderAiDiscoveredModelOptions({
					aiModelDiscoveryResult,
					modelIds,
					currentModelId: aiSettings.modelId,
					isDiscoveringAiModels,
					modelDiscovery,
				})}
				<datalist id="${escapeHtml(modelOptionsListId)}">${modelOptions}</datalist>
				<small>${escapeHtml(modelHintCopy)}</small>
				<details class="pet-ai-config-manual-models" data-ai-manual-models>
					<summary>手动添加模型 ID</summary>
					<div class="pet-ai-config-model-entry">
						<textarea id="console-ai-model-entry" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ai-config-model-entry__input" data-ai-model-list-input rows="2" placeholder="输入模型 ID，回车添加；也可粘贴多行"></textarea>
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-list-add>添加</button>
					</div>
				</details>
				<ul class="pet-ai-config-model-list" data-ai-model-list>
					${modelRows}
				</ul>
			</div>
		</div>
	`.trim();
}

function renderAiDiscoveredModelOptions({
	aiModelDiscoveryResult,
	modelIds,
	currentModelId,
	isDiscoveringAiModels,
	modelDiscovery,
}: {
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	modelIds: readonly string[];
	currentModelId: string;
	isDiscoveringAiModels: boolean;
	modelDiscovery: ConsoleAiSettingsFormDraft["modelDiscovery"];
}): string {
	const discoveredModels = aiModelDiscoveryResult?.ok
		? aiModelDiscoveryResult.models
		: [];
	const discoveryUnsupported = modelDiscovery?.type === "none";
	const discoveryEndpointPath = aiModelDiscoveryResult
		? aiModelDiscoveryResult.endpointPath
		: formatSafeAiModelDiscoveryEndpointPath(modelDiscovery);
	const discoverySummary = aiModelDiscoveryResult
		? aiModelDiscoveryResult.ok
			? `上次刷新：${aiModelDiscoveryResult.lastSeenAt ?? "刚刚"}，发现 ${discoveredModels.length} 个模型。`
			: "刷新失败，已有模型和手动模型会保留。"
		: discoveryUnsupported
			? (modelDiscovery.reason ?? "当前服务暂不支持自动刷新模型，请手动管理模型 ID。")
			: "从当前连接拉取远端模型列表，已有模型和手动模型会保留。";
	const modelOptions = discoveredModels
		.map((model) => {
			const escapedModelId = escapeHtml(model.id);
			const checked = modelIds.includes(model.id) ? "checked" : "";
			const isDefault = model.id === currentModelId;

			return `
				<label class="pet-ai-config-discovered-model">
					<input type="checkbox" data-ai-discovered-model="${escapedModelId}" value="${escapedModelId}" ${checked} />
					<span>${escapeHtml(model.displayName ?? model.id)}${isDefault ? " · 默认" : ""}</span>
				</label>
			`;
		})
		.join("");

	return `
		<div class="pet-ai-config-discovery" data-ai-model-discovery>
			<div class="pet-ai-config-discovery__header">
				<div>
					<strong>远端模型</strong>
					<small>${escapeHtml(discoverySummary)}</small>
					${
						discoveryEndpointPath || aiModelDiscoveryResult?.errorKind
							? `
					<details class="pet-ai-config-discovery__diagnostic">
						<summary>刷新诊断</summary>
						${
							discoveryEndpointPath
								? `<small>Endpoint：${escapeHtml(discoveryEndpointPath)}</small>`
								: ""
						}
						${
							aiModelDiscoveryResult?.errorKind
								? `<small>Error kind：${escapeHtml(aiModelDiscoveryResult.errorKind)}</small>`
								: ""
						}
					</details>
					`
							: ""
					}
				</div>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-discovery-refresh ${isDiscoveringAiModels || discoveryUnsupported ? "disabled" : ""}>${isDiscoveringAiModels ? "刷新中…" : discoveryUnsupported ? "手动管理" : "刷新模型"}</button>
			</div>
			${
				modelOptions
					? `<div class="pet-ai-config-discovered-models">${modelOptions}</div>`
					: ""
			}
		</div>
	`.trim();
}

function renderAiRecommendedModelOptions({
	aiModelOptions,
	modelIds,
	currentModelId,
}: {
	aiModelOptions: readonly string[];
	modelIds: readonly string[];
	currentModelId: string;
}): string {
	if (!aiModelOptions.length) {
		return '<p class="pet-ai-config-recommended-models__empty">暂无内置推荐模型，可手动添加。</p>';
	}

	return aiModelOptions
		.map((modelId) => {
			const escapedModelId = escapeHtml(modelId);
			const checked = modelIds.includes(modelId) ? "checked" : "";
			const isDefault = modelId === currentModelId;

			return `
				<label class="pet-ai-config-recommended-model">
					<input type="checkbox" data-ai-recommended-model="${escapedModelId}" value="${escapedModelId}" ${checked} />
					<span>${escapedModelId}${isDefault ? " · 默认" : ""}</span>
				</label>
			`;
		})
		.join("");
}

function renderAiSettingsFormDialog({
	aiSettings,
	aiModelOptions,
	aiModelDiscoveryResult,
	isDiscoveringAiModels,
	aiSettingsFormMode,
	aiSettingsFormStage,
	aiSettingsEditingConfigurationId,
	aiCredentialStore,
	aiConnectionDiagnostic,
	hasDraftApiKey = false,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	aiModelOptions: readonly string[];
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isDiscoveringAiModels: boolean;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsFormStage: ConsoleAiSettingsFormStage;
	aiSettingsEditingConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	hasDraftApiKey?: boolean;
}): string {
	if (aiSettingsFormMode === "closed") {
		return "";
	}

	const provider = listAiProviders().find(
		(candidate) => candidate.id === aiSettings.providerId,
	);
	const servicePreset = getServicePresetForSettings(aiSettings);
	const modelDiscovery = aiSettings.modelDiscovery ?? servicePreset.modelDiscovery;
	const escapedServiceName = escapeHtml(
		getAiServiceName(aiSettings.providerId, aiSettings.servicePresetId, aiSettings.serviceName),
	);
	const escapedBaseURL = escapeHtml(aiSettings.baseURL ?? "");
	const modelOptionsListId = `console-ai-model-options-${servicePreset.id}`;
	const servicePresetOptions = listAiServicePresets()
		.map(
			(candidate) => `
			<option value="${candidate.id}" ${candidate.id === servicePreset.id ? "selected" : ""}>${escapeHtml(candidate.displayName)}</option>
		`,
		)
		.join("");
	const defaultApiBaseURL = getDefaultApiBaseURLForSettings(provider, servicePreset);
	const shouldShowApiAddressField = shouldRenderApiAddressField({
		aiSettings,
		servicePreset,
		defaultBaseURL: defaultApiBaseURL,
	});
	const credentialPolicy = servicePreset.credentialPolicy;
	const testSaveBlocker = aiSettingsFormMode === "add-model"
		? null
		: getAiConnectionTestSaveBlocker({
				aiSettings,
				aiCredentialStore,
				shouldShowApiAddressField,
				defaultBaseURL: defaultApiBaseURL,
				hasDraftApiKey,
				credentialPolicy,
			});
	const fieldFeedback = getAiConnectionFormFeedback(
		aiSettingsFormMode === "add-model" ? null : aiConnectionDiagnostic,
		testSaveBlocker,
	);
	const baseUrlPlaceholder = shouldShowApiAddressField
		? (servicePreset.baseURLPlaceholder ?? defaultApiBaseURL ?? "https://api.example.com/v1")
		: "";
	const envVarCopy = provider?.credentialEnvVars.length
		? provider.credentialEnvVars.join(" / ")
		: "OpenAI-compatible 可以只保存本机 key，或由 endpoint 自行处理认证。";
	const shouldRenderCredentialInput = credentialPolicy !== "none";
	const credentialPolicyHelp = formatAiCredentialPolicyHelp(credentialPolicy, envVarCopy);
	const route = getAiSettingsModelRoute(aiSettings);
	const modelHintCopy = getAiModelHintCopy(provider, route.apiFormat, servicePreset);
	const endpointKind = route.endpointKind;
	const endpointPath = formatAiConnectionEndpointPath(endpointKind);
	const servicePresetHelpLink = servicePreset.helpURL
		? `<a href="${escapeHtml(servicePreset.helpURL)}" target="_blank" rel="noreferrer">查看服务文档</a>`
		: "";
	const servicePresetNote = [escapeHtml("选择要连接的 AI 服务商。"), servicePresetHelpLink]
		.filter(Boolean)
		.join(" ");
	const advancedServicePresetNote = servicePreset.note
		? `
			<div class="pet-ai-config-form-row pet-ai-config-form-row--advanced">
				<span class="pet-ai-config-form-row__label">服务兼容说明</span>
				<span class="pet-ai-config-form-row__control">
					<small>${escapeHtml(servicePreset.note)}</small>
				</span>
			</div>
		`
		: "";
	const redactedDefaultApiBaseURL = redactAiConnectionBaseURL(defaultApiBaseURL);
	const defaultApiAddressCopy = redactedDefaultApiBaseURL
		? `使用 ${provider?.displayName ?? aiSettings.providerId} 默认 API 地址：${redactedDefaultApiBaseURL}`
		: `使用 ${provider?.displayName ?? aiSettings.providerId} 内建默认 API 地址。`;
	const defaultApiAddressSummary = !shouldShowApiAddressField
		? `
			<div class="pet-ai-config-form-row pet-ai-config-form-row--advanced">
				<span class="pet-ai-config-form-row__label">API 地址</span>
				<span class="pet-ai-config-form-row__control">
					<small>${escapeHtml(defaultApiAddressCopy)}</small>
					${renderAiFieldFeedback("baseURL", fieldFeedback.baseURL)}
				</span>
			</div>
		`
		: redactedDefaultApiBaseURL
			? `
				<div class="pet-ai-config-form-row pet-ai-config-form-row--advanced">
					<span class="pet-ai-config-form-row__label">默认 API 地址</span>
					<span class="pet-ai-config-form-row__control">
						<small>${escapeHtml(redactedDefaultApiBaseURL)}</small>
						${renderAiFieldFeedback("baseURL", fieldFeedback.baseURL)}
					</span>
				</div>
			`
			: "";
	const apiFormatOptions = getAiApiFormatOptions(aiSettings.providerId, servicePreset);
	const apiFormatSelectDisabled = apiFormatOptions.length <= 1;
	const apiFormatOptionsMarkup = apiFormatOptions
		.map(
			(apiFormat) => `
			<option value="${escapeHtml(apiFormat)}" ${apiFormat === route.apiFormat ? "selected" : ""}>${escapeHtml(formatAiApiFormatLabel(apiFormat))}</option>
		`,
		)
		.join("");
	const dialogTitle =
		aiSettingsFormMode === "edit"
			? "编辑 AI 连接"
			: aiSettingsFormMode === "add-model"
				? "管理模型"
				: "新建 AI 连接";
	const editingAttribute = aiSettingsEditingConfigurationId
		? ` data-ai-editing-configuration="${escapeHtml(aiSettingsEditingConfigurationId)}"`
		: "";
	const modelEditor = renderAiSettingsModelEditor({
		aiSettings,
		modelDiscovery,
		aiModelOptions,
		aiModelDiscoveryResult,
		isDiscoveringAiModels,
		modelOptionsListId,
		modelHintCopy,
	});
	const defaultModelSelector = renderAiDefaultModelSelector({
		aiSettings,
		modelDiscovery,
		aiModelOptions,
		aiModelDiscoveryResult,
		isDiscoveringAiModels,
		modelHintCopy,
		fieldFeedback: fieldFeedback.modelId,
	});

	if (aiSettingsFormMode === "add-model") {
		return `
			<div class="pet-ui-modal pet-ai-config-modal" data-ai-settings-dialog${editingAttribute}>
				<button class="pet-ui-modal__scrim pet-ai-config-modal__scrim" type="button" aria-label="关闭 AI 模型管理" data-ai-settings-form-cancel></button>
				<form class="pet-ui-dialog pet-ai-config-dialog" data-ai-settings-form>
					<div class="pet-ai-config-dialog__topbar">
						<div>
							<p class="pet-console-section__eyebrow">AI 模型</p>
							<h3>${dialogTitle}</h3>
						</div>
						<button class="pet-ai-config-dialog__close" type="button" aria-label="关闭" data-ai-settings-form-cancel>×</button>
					</div>
					<div class="pet-ai-config-dialog__body">
						<section class="pet-ai-config-form-section" data-ai-model-management-section>
							<h4>${escapedServiceName}</h4>
							<div class="pet-ai-config-model-management-summary">
								<span>${escapeHtml(provider?.displayName ?? aiSettings.providerId)}</span>
								<span>${escapeHtml(`${aiSettings.modelIds.length || 1} 个模型`)}</span>
								<span>${escapeHtml(formatAiBasicEmotionFeedbackCapability())}</span>
							</div>
							<details class="pet-ai-diagnostic-details">
								<summary>诊断详情</summary>
								<div class="pet-console-summary-grid">
									<div class="pet-console-summary-row" data-console-summary-row>
										<span>兼容模式</span>
										<strong>${escapeHtml(formatAiApiFormatLabel(route.apiFormat))}</strong>
									</div>
									<div class="pet-console-summary-row" data-console-summary-row>
										<span>Endpoint</span>
										<strong>${escapeHtml(formatAiConnectionEndpointPath(endpointKind))}</strong>
									</div>
								</div>
							</details>
							<div class="pet-ai-config-form-table">
								<input data-ai-setting="serviceName" type="hidden" value="${escapedServiceName}" />
								<input data-ai-setting="servicePresetId" type="hidden" value="${escapeHtml(aiSettings.servicePresetId ?? "")}" />
								<input data-ai-model-provider-id type="hidden" value="${escapeHtml(aiSettings.providerId)}" />
								${aiSettings.baseURL ? `<input data-ai-model-base-url type="hidden" value="${escapedBaseURL}" />` : ""}
								<input data-ai-model-api-format type="hidden" value="${escapeHtml(route.apiFormat)}" />
								${modelEditor}
							</div>
						</section>
					</div>
					<div class="pet-ai-config-dialog__footer">
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-settings-form-cancel>取消</button>
						<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="submit" data-ai-configuration-save>保存模型</button>
					</div>
				</form>
			</div>
		`.trim();
	}

	if (aiSettingsFormMode === "create" && aiSettingsFormStage === "provider-selection") {
		return `
			<div class="pet-ui-modal pet-ai-config-modal" data-ai-settings-dialog>
				<button class="pet-ui-modal__scrim pet-ai-config-modal__scrim" type="button" aria-label="关闭 AI 服务商选择" data-ai-settings-form-cancel></button>
				<div class="pet-ui-dialog pet-ai-config-dialog" role="dialog" aria-modal="true" aria-labelledby="console-ai-service-preset-title">
					<div class="pet-ai-config-dialog__topbar">
						<div>
							<p class="pet-console-section__eyebrow">AI 服务</p>
							<h3 id="console-ai-service-preset-title">新建 AI 连接</h3>
						</div>
						<button class="pet-ai-config-dialog__close" type="button" aria-label="关闭" data-ai-settings-form-cancel>×</button>
					</div>
					<div class="pet-ai-config-dialog__body">
						${renderAiServicePresetChooser()}
					</div>
					<div class="pet-ai-config-dialog__footer">
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-settings-form-cancel>取消</button>
					</div>
				</div>
			</div>
		`.trim();
	}

	return `
		<div class="pet-ui-modal pet-ai-config-modal" data-ai-settings-dialog${editingAttribute}>
			<button class="pet-ui-modal__scrim pet-ai-config-modal__scrim" type="button" aria-label="关闭 AI 配置表单" data-ai-settings-form-cancel></button>
			<form class="pet-ui-dialog pet-ai-config-dialog" data-ai-settings-form>
				<div class="pet-ai-config-dialog__topbar">
					<div>
						<p class="pet-console-section__eyebrow">AI 服务</p>
						<h3>${dialogTitle}</h3>
					</div>
					<button class="pet-ai-config-dialog__close" type="button" aria-label="关闭" data-ai-settings-form-cancel>×</button>
				</div>
				<div class="pet-ai-config-dialog__body">
					<section class="pet-ai-config-form-section" data-ai-settings-basic-section>
						<h4>连接</h4>
						<div class="pet-ai-config-form-table">
							<label class="pet-ai-config-form-row" for="console-ai-service-name">
								<span class="pet-ai-config-form-row__label">连接名称 *</span>
								<span class="pet-ai-config-form-row__control">
									<input id="console-ai-service-name" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-setting="serviceName" type="text" value="${escapedServiceName}" placeholder="例如：工作用 OpenAI" />
									<small>用于在本机区分这条连接。</small>
								</span>
							</label>
							<label class="pet-ai-config-form-row" for="console-ai-service-preset">
								<span class="pet-ai-config-form-row__label">服务商 *</span>
								<span class="pet-ai-config-form-row__control">
									<select id="console-ai-service-preset" class="${PET_CONSOLE_UI_CLASSES.select}" data-ai-setting="servicePresetId">
										${servicePresetOptions}
									</select>
									<small>${servicePresetNote}</small>
									<input data-ai-setting="providerId" type="hidden" value="${escapeHtml(aiSettings.providerId)}" />
								</span>
							</label>
							${
								shouldRenderCredentialInput
									? `
										<label class="pet-ai-config-form-row" for="console-ai-api-key">
											<span class="pet-ai-config-form-row__label">${escapeHtml(formatAiCredentialPolicyLabel(credentialPolicy))}</span>
											<span class="pet-ai-config-form-row__control">
												<input id="console-ai-api-key" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-credential-input type="password" autocomplete="off" placeholder="输入您的 API Key" />
												<small>${escapeHtml(credentialPolicyHelp)}</small>
												${renderAiFieldFeedback("credential", fieldFeedback.credential)}
											</span>
										</label>
									`
									: `
										<div class="pet-ai-config-form-row">
											<span class="pet-ai-config-form-row__label">${escapeHtml(formatAiCredentialPolicyLabel(credentialPolicy))}</span>
											<span class="pet-ai-config-form-row__control">
												<small>${escapeHtml(credentialPolicyHelp)}</small>
												${renderAiFieldFeedback("credential", fieldFeedback.credential)}
											</span>
										</div>
									`
							}
							${
								shouldShowApiAddressField
									? `
										<div class="pet-ai-config-form-row" data-ai-api-address-row>
											<span class="pet-ai-config-form-row__label">API 地址</span>
											<span class="pet-ai-config-form-row__control pet-ai-config-endpoint-stack">
												<input id="console-ai-base-url" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-setting="baseURL" data-ai-base-url-field type="url" value="${escapedBaseURL}" placeholder="${escapeHtml(baseUrlPlaceholder)}" />
												<small>可粘贴服务商给出的 API 地址，保存时会自动规整为根地址；留空会恢复默认地址。</small>
												${renderAiFieldFeedback("baseURL", fieldFeedback.baseURL)}
											</span>
										</div>
									`
									: ""
							}
							${defaultModelSelector}
						</div>
					</section>
					<details class="pet-ai-config-form-section pet-ai-config-form-section--advanced" data-ai-settings-advanced-section>
						<summary>高级兼容设置</summary>
						<p>通常不需要修改。仅当自定义服务要求特定 API 兼容模式或排查连接问题时使用。</p>
						<label class="pet-ai-config-form-row pet-ai-config-form-row--advanced" for="console-ai-request-format">
							<span class="pet-ai-config-form-row__label">兼容模式</span>
							<span class="pet-ai-config-form-row__control">
								<select id="console-ai-request-format" class="${PET_CONSOLE_UI_CLASSES.select}" data-ai-setting="apiFormat" ${apiFormatSelectDisabled ? "disabled" : ""}>
									${apiFormatOptionsMarkup}
								</select>
								<small>${escapeHtml(apiFormatSelectDisabled ? "此服务商只有一个可用兼容模式。" : "切换后会按该兼容模式更新模型推荐和连接诊断。")}</small>
								${renderAiFieldFeedback("advanced", fieldFeedback.advanced)}
							</span>
						</label>
						<div class="pet-ai-config-form-row pet-ai-config-form-row--advanced">
							<span class="pet-ai-config-form-row__label">实际请求路径</span>
							<span class="pet-ai-config-form-row__control">
								<small>${escapeHtml(endpointPath)}</small>
							</span>
						</div>
						${defaultApiAddressSummary}
						${advancedServicePresetNote}
					</details>
				</div>
				<div class="pet-ai-config-dialog__footer">
					${fieldFeedback.summary ? `<p class="pet-ai-config-dialog__footer-note">${escapeHtml(fieldFeedback.summary)}</p>` : ""}
					${
						aiSettingsFormMode === "create"
							? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-service-preset-back>返回选择服务商</button>`
							: ""
					}
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-settings-form-cancel>取消</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-save>仅保存</button>
					<span class="pet-ai-config-test-save-status" data-ai-test-save-disabled-reason ${testSaveBlocker ? "" : "hidden"}>${escapeHtml(testSaveBlocker?.message ?? "")}</span>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="submit" data-ai-configuration-test-save ${testSaveBlocker ? "disabled" : ""}>测试并保存</button>
				</div>
			</form>
		</div>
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
	const configurationCards =
		aiConfigurations.length > 0
			? groupAiConfigurations(aiConfigurations, activeConfigurationId)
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
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">AI</p>
					<h2>AI 设置</h2>
					<p class="pet-console-section__caption">AI 设置只展示本机连接配置；一条连接可以保存多个模型，凭据只保存在本机。</p>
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
			<div class="pet-ai-config-list" data-ai-configuration-list>
				${configurationCards}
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
