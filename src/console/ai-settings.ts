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
	type AiServicePresetDescriptor,
} from "../ai/ai-service-preset-catalog";
import { resolveAiModelRoute } from "../ai/ai-model-routing";
import type { AiApiFormat, AiModelRoute } from "../ai/ai-model-routing";
import {
	AI_PET_ACTION_TOOL_CALLS_ENABLED,
	isAiPetActionToolCallRuntimeEnabled,
} from "../ai/ai-pet-action-tool-call-policy";
import type {
	AiConnectionModel,
	AiConnectionModelSource,
	AiSettingsConfiguration,
	AiSettingsSnapshot,
} from "../ai/ai-settings-store";
import type {
	ConsoleAiSettingsFormDraft,
	ConsoleAiSettingsFormMode,
} from "./ai-settings-state";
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

function renderAiConnectionDiagnostic(
	diagnostic: AiConnectionDiagnostic | null,
): string {
	if (!diagnostic) {
		return "";
	}

	const redactedBaseURL = redactAiConnectionBaseURL(diagnostic.baseURL);
	const route = resolveAiModelRoute(
		diagnostic.providerId,
		diagnostic.modelId,
		diagnostic.apiFormat,
	);
	const rows = [
		["Provider", diagnostic.providerId],
		["Model", diagnostic.modelId],
		["Format", diagnostic.apiFormat],
		["Endpoint", formatAiConnectionEndpointPath(diagnostic.endpointKind)],
		["AI Actions", formatAiActionToolCapability(route)],
		["Credential", diagnostic.credentialSource],
		...(redactedBaseURL ? [["API 根路径", redactedBaseURL]] : []),
		...(diagnostic.statusCode ? [["HTTP", String(diagnostic.statusCode)]] : []),
	];
	const unavailableNotice = getAiActionToolUnavailableNotice(route);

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
			${
				unavailableNotice
					? `<p class="pet-ai-action-capability-note" data-ai-action-capability-warning>${escapeHtml(unavailableNotice)}</p>`
					: ""
			}
		</div>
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

function formatAiActionToolCapability(route: Pick<AiModelRoute, "toolCalls">): string {
	if (!route.toolCalls) {
		return "基础表情反馈";
	}

	return isAiPetActionToolCallRuntimeEnabled(route)
		? "基础表情反馈 + 结构化动作建议"
		: "基础表情反馈";
}

function getAiActionToolCapabilityHint(route: Pick<AiModelRoute, "toolCalls">): string {
	if (!route.toolCalls) {
		return "基础表情反馈可用；当前路线不支持结构化动作建议。";
	}

	return AI_PET_ACTION_TOOL_CALLS_ENABLED
		? "基础表情反馈可用；当前路线支持并已启用结构化动作建议。"
		: "基础表情反馈可用；当前路线支持结构化动作建议，运行时暂未启用。";
}

function getAiActionToolUnavailableNotice(route: Pick<AiModelRoute, "toolCalls">): string {
	if (!route.toolCalls) {
		return "基础表情反馈可用；当前路线不支持结构化动作建议，聊天仍可正常使用。";
	}

	return AI_PET_ACTION_TOOL_CALLS_ENABLED
		? ""
		: "基础表情反馈可用；当前路线支持结构化动作建议，但产品运行时暂未启用。";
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
	route: Pick<AiModelRoute, "toolCalls">,
): string[] {
	const tags = ["基础表情"];

	if (route.toolCalls) {
		tags.push(AI_PET_ACTION_TOOL_CALLS_ENABLED ? "结构化动作已启用" : "结构化动作暂未启用");
	} else {
		tags.push("无结构化动作");
	}

	if (model?.apiFormat) {
		tags.push(`格式 ${model.apiFormat}`);
	}

	if (model?.supportsToolCalls === true) {
		tags.push("远端支持工具");
	} else if (model?.supportsToolCalls === false) {
		tags.push("远端未标工具");
	}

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
	route: Pick<AiModelRoute, "toolCalls">,
): string {
	const badges = [
		model ? formatAiConnectionModelSource(model.source) : "旧配置",
		...formatAiConnectionModelCapabilityTags(model, route),
		...(model?.lastSeenAt ? [`发现 ${model.lastSeenAt}`] : []),
	];

	return `
		<div class="pet-ai-config-model-badges" data-ai-model-metadata>
			${badges.map((badge) => `<span>${escapeHtml(badge)}</span>`).join("")}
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
	const baseURLCopy = configuration.baseURL ?? "默认 API 根路径";
	const escapedConfigurationId = escapeHtml(configuration.id);
	const escapedGroupKey = escapeHtml(group.key);
	const escapedServiceName = escapeHtml(group.serviceName);
	const route = getAiSettingsModelRoute(configuration);
	const unavailableNotice = getAiActionToolUnavailableNotice(route);
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		configuration.credentialRef,
		configuration.providerId,
	).status;
	const credentialLabel =
		credentialStatus === "configured" ? "已保存本机 key" : "缺少本机 key";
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
	const activationAction = isActive
		? {
				attribute: "data-ai-configuration-deactivate",
				className: "pet-console-button--ghost",
				label: "停止使用",
			}
		: {
				attribute: "data-ai-configuration-activate",
				className: "pet-console-button--primary",
				label: "激活使用",
			};

	return `
		<div class="pet-ai-config-card" data-ai-configuration-card="${escapedConfigurationId}" data-ai-configuration-group="${escapedGroupKey}" data-ai-configuration-active="${isActive ? "true" : "false"}">
			<div class="pet-ai-config-card__main">
				<div class="pet-ai-config-card__title-row">
					<span class="pet-ai-provider-mark" aria-hidden="true">${escapeHtml(group.serviceName.slice(0, 1).toUpperCase())}</span>
					<div class="pet-ai-config-card__title">
						<p class="pet-console-section__eyebrow">服务商名称</p>
						<h3>${escapedServiceName}</h3>
					</div>
				</div>
				<div class="pet-ai-config-card__meta">
					<span>${escapeHtml(providerName)}</span>
					<span>${escapeHtml(servicePreset.displayName)}</span>
					<span>${escapeHtml(route.apiFormat)}</span>
					<span>${escapeHtml(formatAiConnectionEndpointPath(route.endpointKind))}</span>
					<span>${escapeHtml(formatAiActionToolCapability(route))}</span>
					<span>${escapeHtml(baseURLCopy)}</span>
					<span>${escapeHtml(credentialLabel)}</span>
					<span>${escapeHtml(`${modelIds.length} 个模型`)}</span>
				</div>
				<label class="pet-ai-config-mini-field" for="console-ai-model-${escapedConfigurationId}">
					<span>默认模型</span>
					<select id="console-ai-model-${escapedConfigurationId}" class="pet-console-select" data-ai-configuration-model-select="${escapedConfigurationId}" aria-label="${escapedServiceName} 默认模型">
						${modelOptions}
					</select>
				</label>
			</div>
			${
				unavailableNotice
					? `
			<div class="pet-ai-config-card__status" data-ai-configuration-action-warning>
				<strong>结构化动作建议</strong>
				<span>${escapeHtml(unavailableNotice)}</span>
			</div>
			`
					: ""
			}
			<div class="pet-ai-config-card__actions">
				<button class="pet-console-button ${activationAction.className}" type="button" ${activationAction.attribute}="${escapedConfigurationId}">${activationAction.label}</button>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-configuration-edit="${escapedConfigurationId}">编辑连接</button>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-configuration-add-model="${escapedConfigurationId}">管理模型</button>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-configuration-delete="${escapedConfigurationId}">删除连接</button>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-configuration-test="${escapedConfigurationId}" ${isTestingAiConnection ? "disabled" : ""}>${isTestingAiConnection ? "测试中…" : "测试链接"}</button>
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
		return "模型默认值跟随 provider catalog。";
	}

	const recommendedModelIds: readonly string[] =
		provider.recommendedModelIdsByApiFormat?.[apiFormat]
		?? provider.recommendedModelIds
		?? [];

	if (provider.id === "openai-compatible" && apiFormat === "openai-chat-completions") {
		return `兼容 chat/completions endpoint 常用模型：${recommendedModelIds.join(" / ")}`;
	}

	if (provider.id === "openai-compatible" && apiFormat === "openai-responses") {
		return `Responses 默认推荐：${recommendedModelIds.join(" / ")}`;
	}

	if (recommendedModelIds.length > 0) {
		return `推荐模型：${recommendedModelIds.join(" / ")}`;
	}

	return "模型默认值跟随 provider catalog。";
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
			const route = getAiSettingsModelRoute(aiSettings, modelId);
			const modelApiFormat = model?.apiFormat ?? "";
			const modelApiFormatOptions = getAiApiFormatOptions(aiSettings.providerId, getServicePresetForSettings(aiSettings));

			return `
				<li class="pet-ai-config-model-item" data-ai-model-list-item="${escapedModelId}">
					<div>
						<strong>${escapeHtml(model?.displayName ?? modelId)}</strong>
						<span>${escapedModelId}${isDefault ? " · 默认模型" : ""}</span>
						${renderAiConnectionModelBadges(model, route)}
					</div>
					<div class="pet-ai-config-model-item__actions">
						<label class="pet-ai-config-mini-field" for="console-ai-model-api-format-${escapedModelId}">
							<span>请求格式</span>
							<select id="console-ai-model-api-format-${escapedModelId}" class="pet-console-select" data-ai-model-list-api-format="${escapedModelId}">
								<option value="" ${modelApiFormat ? "" : "selected"}>继承连接默认</option>
								${modelApiFormatOptions.map((format) => `<option value="${escapeHtml(format)}" ${format === modelApiFormat ? "selected" : ""}>${escapeHtml(format)}</option>`).join("")}
								${
									aiSettings.providerId === "openai-compatible"
										? `<option value="anthropic-messages" ${modelApiFormat === "anthropic-messages" ? "selected" : ""}>anthropic-messages</option>`
										: ""
								}
							</select>
						</label>
						<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-model-list-default="${escapedModelId}" ${isDefault ? "disabled" : ""}>设为默认</button>
						<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-model-list-remove="${escapedModelId}" ${modelIds.length <= 1 ? "disabled" : ""}>移除</button>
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
						<textarea id="console-ai-model-entry" class="pet-console-text-input pet-ai-config-model-entry__input" data-ai-model-list-input rows="2" placeholder="输入模型 ID，回车添加；也可粘贴多行"></textarea>
						<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-model-list-add>添加</button>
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
	const discoverySummary = aiModelDiscoveryResult
		? aiModelDiscoveryResult.ok
			? `上次刷新：${aiModelDiscoveryResult.lastSeenAt ?? "刚刚"}，发现 ${discoveredModels.length} 个模型。${aiModelDiscoveryResult.endpointPath ? ` 请求 ${aiModelDiscoveryResult.endpointPath}` : ""}`
			: `刷新失败：${aiModelDiscoveryResult.errorKind ?? "unknown"}${aiModelDiscoveryResult.endpointPath ? `，请求 ${aiModelDiscoveryResult.endpointPath}` : ""}`
		: discoveryUnsupported
			? (modelDiscovery.reason ?? "当前服务暂不支持自动刷新模型，请手动管理模型 ID。")
			: `从当前连接拉取远端模型列表，已有模型和手动模型会保留。${formatSafeAiModelDiscoveryEndpointPath(modelDiscovery) ? ` 请求 ${formatSafeAiModelDiscoveryEndpointPath(modelDiscovery)}` : ""}`;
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
				</div>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-model-discovery-refresh ${isDiscoveringAiModels || discoveryUnsupported ? "disabled" : ""}>${isDiscoveringAiModels ? "刷新中…" : discoveryUnsupported ? "手动管理" : "刷新模型"}</button>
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
	aiSettingsEditingConfigurationId,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	aiModelOptions: readonly string[];
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isDiscoveringAiModels: boolean;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsEditingConfigurationId: string | null;
}): string {
	if (aiSettingsFormMode === "closed") {
		return "";
	}

	const provider = listAiProviders().find(
		(candidate) => candidate.id === aiSettings.providerId,
	);
	const servicePreset = getServicePresetForSettings(aiSettings);
	const modelDiscovery = aiSettings.modelDiscovery ?? servicePreset.modelDiscovery;
	const escapedModelId = escapeHtml(aiSettings.modelId);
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
	const providerRequiresBaseUrl = provider?.requiresBaseUrl ?? false;
	const baseUrlPlaceholder = providerRequiresBaseUrl
		? (servicePreset.baseURLPlaceholder ?? servicePreset.defaultBaseURL ?? provider?.defaultBaseURL ?? "https://api.example.com/v1")
		: "";
	const envVarCopy = provider?.credentialEnvVars.length
		? provider.credentialEnvVars.join(" / ")
		: "OpenAI-compatible 可以只保存本机 key，或由 endpoint 自行处理认证。";
	const route = getAiSettingsModelRoute(aiSettings);
	const modelHintCopy = getAiModelHintCopy(provider, route.apiFormat, servicePreset);
	const endpointKind = route.endpointKind;
	const endpointPath = formatAiConnectionEndpointPath(endpointKind);
	const servicePresetHelpLink = servicePreset.helpURL
		? `<a href="${escapeHtml(servicePreset.helpURL)}" target="_blank" rel="noreferrer">查看服务文档</a>`
		: "";
	const servicePresetNote = [escapeHtml(servicePreset.note ?? "选择用户可理解的服务模板；底层 provider 与请求格式由连接字段保存。"), servicePresetHelpLink]
		.filter(Boolean)
		.join(" ");
	const apiFormatOptions = getAiApiFormatOptions(aiSettings.providerId, servicePreset);
	const apiFormatSelectDisabled = apiFormatOptions.length <= 1;
	const apiFormatOptionsMarkup = apiFormatOptions
		.map(
			(apiFormat) => `
			<option value="${escapeHtml(apiFormat)}" ${apiFormat === route.apiFormat ? "selected" : ""}>${escapeHtml(apiFormat)}</option>
		`,
		)
		.join("");
	const unavailableNotice = getAiActionToolUnavailableNotice(route);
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

	if (aiSettingsFormMode === "add-model") {
		return `
			<div class="pet-ai-config-modal" data-ai-settings-dialog${editingAttribute}>
				<button class="pet-ai-config-modal__scrim" type="button" aria-label="关闭 AI 模型管理" data-ai-settings-form-cancel></button>
				<form class="pet-ai-config-dialog" data-ai-settings-form>
					<div class="pet-ai-config-dialog__topbar">
						<div>
							<p class="pet-console-section__eyebrow">AI Models</p>
							<h3>${dialogTitle}</h3>
						</div>
						<button class="pet-ai-config-dialog__close" type="button" aria-label="关闭" data-ai-settings-form-cancel>×</button>
					</div>
					<div class="pet-ai-config-dialog__body">
						<section class="pet-ai-config-form-section" data-ai-model-management-section>
							<h4>${escapedServiceName}</h4>
							<div class="pet-ai-config-model-management-summary">
								<span>${escapeHtml(provider?.displayName ?? aiSettings.providerId)}</span>
								<span>${escapeHtml(route.apiFormat)}</span>
								<span>${escapeHtml(endpointKind)}</span>
							</div>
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
						<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-settings-form-cancel>取消</button>
						<button class="pet-console-button pet-console-button--primary" type="submit" data-ai-configuration-save>保存模型</button>
					</div>
				</form>
			</div>
		`.trim();
	}

	return `
		<div class="pet-ai-config-modal" data-ai-settings-dialog${editingAttribute}>
			<button class="pet-ai-config-modal__scrim" type="button" aria-label="关闭 AI 配置表单" data-ai-settings-form-cancel></button>
			<form class="pet-ai-config-dialog" data-ai-settings-form>
				<div class="pet-ai-config-dialog__topbar">
					<div>
						<p class="pet-console-section__eyebrow">AI Service</p>
						<h3>${dialogTitle}</h3>
					</div>
					<button class="pet-ai-config-dialog__close" type="button" aria-label="关闭" data-ai-settings-form-cancel>×</button>
				</div>
				<div class="pet-ai-config-dialog__body">
					<section class="pet-ai-config-form-section" data-ai-settings-basic-section>
						<h4>基础连接参数配置</h4>
						<div class="pet-ai-config-form-table">
							<label class="pet-ai-config-form-row" for="console-ai-service-name">
								<span class="pet-ai-config-form-row__label">服务商名称 *</span>
								<span class="pet-ai-config-form-row__control">
									<input id="console-ai-service-name" class="pet-console-text-input" data-ai-setting="serviceName" type="text" value="${escapedServiceName}" placeholder="例如：工作用 OpenAI" />
									<small>这是你给这条连接起的名字，不是端点协议。</small>
								</span>
							</label>
							<label class="pet-ai-config-form-row" for="console-ai-service-preset">
								<span class="pet-ai-config-form-row__label">服务 *</span>
								<span class="pet-ai-config-form-row__control">
									<select id="console-ai-service-preset" class="pet-console-select" data-ai-setting="servicePresetId">
										${servicePresetOptions}
									</select>
									<small>${servicePresetNote}</small>
									<input data-ai-setting="providerId" type="hidden" value="${escapeHtml(aiSettings.providerId)}" />
								</span>
							</label>
							<label class="pet-ai-config-form-row" for="console-ai-auth-mode">
								<span class="pet-ai-config-form-row__label">认证方式</span>
								<span class="pet-ai-config-form-row__control">
									<select id="console-ai-auth-mode" class="pet-console-select" data-ai-auth-mode disabled>
										<option>API Key</option>
									</select>
								</span>
							</label>
							<label class="pet-ai-config-form-row" for="console-ai-api-key">
								<span class="pet-ai-config-form-row__label">API 密钥 *</span>
								<span class="pet-ai-config-form-row__control">
									<input id="console-ai-api-key" class="pet-console-text-input" data-ai-credential-input type="password" autocomplete="off" placeholder="输入您的 API Key" />
									<small>Env: ${escapeHtml(envVarCopy)}</small>
								</span>
							</label>
							<div class="pet-ai-config-form-row" data-ai-api-address-row>
								<span class="pet-ai-config-form-row__label">API 根路径</span>
								<span class="pet-ai-config-form-row__control pet-ai-config-endpoint-stack">
									${
										providerRequiresBaseUrl
											? `<input id="console-ai-base-url" class="pet-console-text-input" data-ai-setting="baseURL" data-ai-base-url-field type="url" value="${escapedBaseURL}" placeholder="${escapeHtml(baseUrlPlaceholder)}" />`
											: `<input class="pet-console-text-input" value="${escapeHtml(provider?.displayName ?? aiSettings.providerId)} 默认 API 根路径" disabled />`
									}
									<output>${escapeHtml(endpointPath)}</output>
									<small>可粘贴完整 endpoint；保存时会规整为 API 根路径。</small>
								</span>
							</div>
							${modelEditor}
							<div class="pet-ai-config-model-box">
								<div class="pet-ai-config-model-box__header">
									<strong>${escapedModelId}</strong>
									<span>当前默认</span>
								</div>
								<div class="pet-ai-config-model-grid">
									<label class="pet-ai-config-mini-field">
										<span>模型分类</span>
										<select class="pet-console-select" data-ai-model-kind disabled>
											<option>文本</option>
										</select>
									</label>
									<label class="pet-ai-config-mini-field">
										<span>上下文窗口大小</span>
										<input class="pet-console-text-input" data-ai-context-window type="number" value="200000" min="1" step="1000" disabled />
									</label>
									<label class="pet-ai-config-mini-field">
										<span>最大输出 Tokens</span>
										<input class="pet-console-text-input" data-ai-output-tokens type="number" value="32000" min="1" step="100" disabled />
									</label>
									<label class="pet-ai-config-mini-field">
										<span>推理模式</span>
										<select class="pet-console-select" data-ai-reasoning-mode disabled>
											<option>API 默认</option>
										</select>
									</label>
								</div>
							</div>
						</div>
					</section>
					<section class="pet-ai-config-form-section pet-ai-config-form-section--advanced" data-ai-settings-advanced-section>
						<div>
							<h4>高级设置</h4>
							<p>默认按 provider preset 推导；兼容 endpoint 或 SDK fallback 场景可在这里切换。</p>
						</div>
						<label class="pet-ai-config-form-row pet-ai-config-form-row--advanced" for="console-ai-request-format">
							<span class="pet-ai-config-form-row__label">请求格式</span>
							<span class="pet-ai-config-form-row__control">
								<select id="console-ai-request-format" class="pet-console-select" data-ai-setting="apiFormat" ${apiFormatSelectDisabled ? "disabled" : ""}>
									${apiFormatOptionsMarkup}
								</select>
								<small>${escapeHtml(apiFormatSelectDisabled ? `此 provider 只有一个可用请求格式。${getAiActionToolCapabilityHint(route)}` : `切换后会按该格式更新模型推荐和连接诊断。${getAiActionToolCapabilityHint(route)}`)}</small>
								${
									unavailableNotice
										? `<p class="pet-ai-action-capability-note" data-ai-action-capability-warning>${escapeHtml(unavailableNotice)}</p>`
										: ""
								}
							</span>
						</label>
					</section>
				</div>
				<div class="pet-ai-config-dialog__footer">
					<button class="pet-console-button pet-console-button--ghost" type="button" data-ai-settings-form-cancel>取消</button>
					<button class="pet-console-button pet-console-button--primary" type="submit" data-ai-configuration-save>保存</button>
				</div>
			</form>
		</div>
	`.trim();
}

export function renderAiSettingsPanel({
	activeAiSettings,
	aiSettings,
	aiSettingsFormMode,
	aiSettingsEditingConfigurationId,
	aiModelOptions,
	aiConfigurations,
	activeConfigurationId,
	aiCredentialStore,
	aiConnectionDiagnostic,
	aiModelDiscoveryResult,
	isTestingAiConnection,
	isDiscoveringAiModels,
}: {
	activeAiSettings: AiSettingsSnapshot;
	aiSettings: ConsoleAiSettingsFormDraft;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsEditingConfigurationId: string | null;
	aiModelOptions: readonly string[];
	aiConfigurations: AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isTestingAiConnection: boolean;
	isDiscoveringAiModels: boolean;
}): string {
	const activeProvider = listAiProviders().find(
		(candidate) => candidate.id === activeAiSettings.providerId,
	);
	const activeConfiguration = aiConfigurations.find(
		(configuration) => configuration.id === activeConfigurationId,
	);
	const activeConfigurationName = activeConfiguration
		? getAiServiceName(
				activeConfiguration.providerId,
				activeConfiguration.servicePresetId,
				activeConfiguration.serviceName,
			)
		: getAiProviderDisplayName(activeAiSettings.providerId);
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		activeAiSettings.credentialRef ?? activeAiSettings.providerId,
		activeAiSettings.providerId,
	).status;
	const credentialLabel =
		credentialStatus === "configured" ? "已保存本机 key" : "缺少本机 key";
	const activeRoute = getAiSettingsModelRoute(activeAiSettings);
	const activeActionUnavailableNotice = getAiActionToolUnavailableNotice(activeRoute);
	const activeBaseURLCopy =
		activeAiSettings.baseURL ?? "默认 API 根路径";
	const configurationCards =
		aiConfigurations.length > 0
			? groupAiConfigurations(aiConfigurations)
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
			<div class="pet-ai-config-empty" data-ai-configuration-empty>
				<p><strong>还没有保存的 AI 配置</strong></p>
				<p>点击“新建连接”后填写服务、认证和 API 根路径；模型会作为连接下的可选项展示，可在连接卡片内继续管理。</p>
			</div>
		`.trim();

	return `
		<section class="pet-console-panel" data-console-panel="ai">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">AI</p>
					<h2>AI 设置</h2>
					<p class="pet-console-section__caption">AI 设置只展示本机连接配置；一条连接可以保存多个模型，凭据仍保存到本机 credential store。</p>
				</div>
				<div class="pet-console-toolbar">
					<button class="pet-console-button pet-console-button--primary" type="button" data-ai-settings-form-open="create">新建连接</button>
				</div>
			</div>
			<div class="pet-ai-active-summary" data-ai-settings-summary>
				<div>
					<p class="pet-console-section__eyebrow">Default Connection</p>
					<h3>${escapeHtml(activeConfigurationName)}</h3>
					<p>${escapeHtml(activeProvider?.displayName ?? activeAiSettings.providerId)} / ${escapeHtml(activeAiSettings.modelId)}</p>
				</div>
				<div class="pet-ai-active-summary__grid">
					<div>
						<span>Format</span>
						<strong>${escapeHtml(activeRoute.apiFormat)}</strong>
					</div>
					<div>
						<span>Endpoint</span>
						<strong>${escapeHtml(formatAiConnectionEndpointPath(activeRoute.endpointKind))}</strong>
					</div>
					<div>
						<span>AI 动作</span>
						<strong data-ai-tool-call-capability>${escapeHtml(formatAiActionToolCapability(activeRoute))}</strong>
					</div>
					<div>
						<span>API 根路径</span>
						<strong>${escapeHtml(activeBaseURLCopy)}</strong>
					</div>
					<div>
						<span>Credential</span>
						<strong data-ai-credential-status>${credentialLabel}</strong>
					</div>
				</div>
				${
					activeActionUnavailableNotice
						? `<p class="pet-ai-action-capability-note" data-ai-action-capability-warning>${escapeHtml(activeActionUnavailableNotice)}</p>`
						: ""
				}
			</div>
			<div class="pet-ai-config-list" data-ai-configuration-list>
				${configurationCards}
			</div>
			${renderAiConnectionDiagnostic(aiConnectionDiagnostic)}
			${renderAiSettingsFormDialog({
				aiSettings,
				aiModelOptions,
				aiModelDiscoveryResult,
				isDiscoveringAiModels,
				aiSettingsFormMode,
				aiSettingsEditingConfigurationId,
			})}
		</section>
	`.trim();
}
