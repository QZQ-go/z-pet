import { resolveAiReasoningProfile } from "../ai/ai-model-reasoning-capabilities";
import { type AiConnectionDiagnostic, getAiConnectionApiFormat, formatAiConnectionEndpointPath, redactAiConnectionBaseURL } from "../ai/ai-connection-diagnostic";
import { describeAiConnectionTestRisk } from "../ai/ai-connection-test-semantics";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { type AiModelDiscoveryResult } from "../ai/ai-model-discovery";
import { listAiProviders } from "../ai/ai-provider-registry";
import { getAiZhipuRouteRepairAdvice } from "../ai/ai-zhipu-route";
import {
	AI_RECOMMENDED_MODEL_CATALOG_REVISION,
	getAiServicePreset,
	listAiServicePresets,
	resolveAiServicePresetCredentialPolicy,
	type AiCredentialPolicy,
	type AiServicePresetId,
} from "../ai/ai-service-preset-catalog";
import type {
	AiConnectionDiscoveryRecord,
	AiConnectionModel,
	AiConnectionModelSource,
	AiSettingsConfiguration,
} from "../ai/ai-settings-store";
import type { ConsoleAiSettingsFormDraft, ConsoleAiSettingsFormMode, ConsoleAiSettingsFormStage } from "./ai-settings-state";
import {
	formatAiApiFormatLabel,
	formatAiModelLastSeenLabel,
	getAiApiFormatOptions,
	getAiConnectionModelMetadata,
	getAiModelDiscoveryStatusMessage,
	getAiServiceName,
	getAiSettingsModelRoute,
	getDefaultApiBaseURLForSettings,
	getEffectiveAiApiBaseURL,
	getServicePresetForSettings,
	shouldRenderApiAddressField,
	validateAiApiBaseURLInput,
	type AiApiBaseURLValidation,
} from "./ai-settings-render-utils";
import { renderAiServicePresetChooser } from "./ai-settings-provider-picker";
import { escapeHtml } from "./rendering";
import { renderPetUiSearchFieldIcon } from "./search-field";
import { renderSelectMenu, type SelectMenuOption } from "./select-menu";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

function renderAiFormSelect({
	id,
	field,
	options,
	currentValue,
	ariaLabel,
	ariaDescribedby,
	disabled = false,
}: {
	id: string;
	field: "servicePresetId" | "authPolicy" | "apiFormat";
	options: readonly { value: string; label: string }[];
	currentValue: string;
	ariaLabel: string;
	ariaDescribedby?: string;
	disabled?: boolean;
}): string {
	return `
		<div class="pet-ai-config-form-select-field">
		<select id="${id}" class="${PET_CONSOLE_UI_CLASSES.select} pet-ui-native-select-proxy" data-ai-setting="${field}"${field === "authPolicy" ? " data-ai-auth-policy-field" : ""} aria-hidden="true" tabindex="-1"${disabled ? " disabled" : ""}>
			${options.map((option) => `<option value="${escapeHtml(option.value)}"${option.value === currentValue ? " selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}
		</select>
		${renderSelectMenu({
			id: `${id}-trigger`,
			options,
			currentValue,
			ariaLabel,
			ariaDescribedby,
			disabled,
			menuAttribute: `data-ai-form-select-menu="${field}"`,
			className: "pet-ai-config-form-select-menu",
		})}
		</div>
	`;
}

function renderAiModelScopedSelect({
	id,
	selectAttributes,
	options,
	currentValue,
	ariaLabel,
	menuAttribute,
	ariaDescribedby,
}: {
	id: string;
	selectAttributes: string;
	options: readonly SelectMenuOption[];
	currentValue: string;
	ariaLabel: string;
	menuAttribute: string;
	ariaDescribedby?: string;
}): string {
	return `
		<div class="pet-ai-config-form-select-field">
		<select id="${escapeHtml(id)}" class="${PET_CONSOLE_UI_CLASSES.select} pet-ui-native-select-proxy" ${selectAttributes} aria-hidden="true" tabindex="-1">
			${options.map((option) => `<option value="${escapeHtml(option.value)}"${option.value === currentValue ? " selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}
		</select>
		${renderSelectMenu({
			id: `${id}-trigger`,
			options,
			currentValue,
			ariaLabel,
			ariaDescribedby,
			menuAttribute,
			className: "pet-ai-config-form-select-menu",
		})}
		</div>
	`;
}

function renderAiModelCapabilitySelects({
	model,
	modelId,
	escapedModelId,
	settings,
}: {
	model: AiConnectionModel | null;
	modelId: string;
	escapedModelId: string;
	settings: ConsoleAiSettingsFormDraft;
}): string {
	const modelLabel = model?.displayName ?? modelId;
	const confirmed = model && resolveAiReasoningProfile({
		providerId: settings.providerId,
		servicePresetId: settings.servicePresetId,
		modelId,
		apiFormat: getAiConnectionApiFormat(settings.providerId, modelId, settings.apiFormat, model),
		baseURL: settings.baseURL,
		model,
	});
	const manual = confirmed?.source === "manual" ? confirmed : undefined;
	const stale = model?.reasoningProfile?.source === "manual" && !manual;
	const capabilitySelect = renderAiModelScopedSelect({
		id: `console-ai-model-reasoning-capability-${modelId}`,
		selectAttributes: `data-ai-model-reasoning="capability" data-model-id="${escapedModelId}"`,
		options: [
			{ value: "unknown", label: "未知" },
			{ value: "unsupported", label: "不支持" },
			{ value: "supported", label: "支持" },
		],
		currentValue: manual?.capability ?? "unknown",
		ariaLabel: `思考能力（${modelLabel}）`,
		menuAttribute: `data-ai-model-reasoning-menu="capability" data-model-id="${escapedModelId}"`,
	})
	const controlSelect = renderAiModelScopedSelect({
		id: `console-ai-model-reasoning-control-${modelId}`,
		selectAttributes: `data-ai-model-reasoning="control" data-model-id="${escapedModelId}"`,
		options: [
			{ value: "effort", label: "强度档位" },
			{ value: "toggle", label: "思考开关" },
			{ value: "token-budget", label: "Token 预算" },
		],
		currentValue: manual?.control ?? "effort",
		ariaLabel: `思考控制类型（${modelLabel}）`,
		menuAttribute: `data-ai-model-reasoning-menu="control" data-model-id="${escapedModelId}"`,
	})
	const mappedLevels = Object.entries(manual?.thinkingLevelMap ?? {})
		.filter(([, value]) => typeof value === "string")
		.map(([level]) => level)
		.join(", ")
	const requestMapping = manual?.requestMapping?.intensity ?? manual?.requestMapping?.toggle;
	const budgetRange = manual?.tokenBudget;
	const budgetPath = manual?.requestMapping?.budget?.path;
	const profileFields = `<label class="pet-ai-config-mini-field"><span>思考能力</span>${capabilitySelect}</label>
		<label class="pet-ai-config-mini-field"><span>控制类型</span>${controlSelect}</label>
		<label class="pet-ai-config-mini-field"><span>可用档位（逗号分隔）</span><input class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-model-reasoning="levels" data-model-id="${escapedModelId}" value="${escapeHtml(mappedLevels)}" placeholder="low, medium, high" /></label>
		<label class="pet-ai-config-mini-field"><span>预算范围（最小 / 最大）</span><span><input class="${PET_CONSOLE_UI_CLASSES.textInput}" type="number" min="1" max="1000000" aria-label="最小思考预算" data-ai-model-reasoning="budget-min" data-model-id="${escapedModelId}" value="${budgetRange?.min ?? ""}" placeholder="1024" /><input class="${PET_CONSOLE_UI_CLASSES.textInput}" type="number" min="1" max="1000000" aria-label="最大思考预算" data-ai-model-reasoning="budget-max" data-model-id="${escapedModelId}" value="${budgetRange?.max ?? ""}" placeholder="16384" /></span></label>
		<label class="pet-ai-config-mini-field"><span>预算步进（可选）</span><input class="${PET_CONSOLE_UI_CLASSES.textInput}" type="number" min="1" max="1000000" data-ai-model-reasoning="budget-step" data-model-id="${escapedModelId}" value="${budgetRange?.step ?? ""}" placeholder="1" /></label>
		<label class="pet-ai-config-mini-field"><span>预算请求体字段路径</span><input class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-model-reasoning="budget-path" data-model-id="${escapedModelId}" value="${escapeHtml(budgetPath ?? "")}" placeholder="reasoning.budget_tokens" /></label>
		<label class="pet-ai-config-mini-field"><span>档位或开关映射（JSON）</span><textarea class="${PET_CONSOLE_UI_CLASSES.textarea}" data-ai-model-reasoning="request-mapping" data-model-id="${escapedModelId}" rows="3" placeholder='{"path":"reasoning.effort","values":{"light":"low","high":"high"}}'>${requestMapping ? escapeHtml(JSON.stringify(requestMapping)) : ""}</textarea></label>`
	return `${(["supportsVision", "supportsToolCalls"] as const)
		.map((field) => {
			const fieldLabel = field === "supportsVision" ? "视觉能力" : "工具调用";
			const selectId = `console-ai-model-metadata-${field}`;
			const fieldValue = model?.[field];
			return `
				<label class="pet-ai-config-mini-field" for="${selectId}-trigger">
					<span>${fieldLabel}</span>
					${renderAiModelScopedSelect({
						id: selectId,
						selectAttributes: `data-ai-model-metadata="${field}" data-model-id="${escapedModelId}"`,
						options: [
							{ value: "", label: "未知" },
							{ value: "true", label: "支持" },
							{ value: "false", label: "不支持" },
						],
						currentValue: fieldValue === undefined ? "" : String(fieldValue),
						ariaLabel: `${fieldLabel}（${modelLabel}）`,
						menuAttribute: `data-ai-model-metadata-menu="${field}" data-model-id="${escapedModelId}"`,
					})}
				</label>
			`;
		})
		.join("")}
		<details class="pet-ai-config-model-item__reasoning">
			<summary>思考能力与端点参数</summary>
			<p>${stale ? "模型、兼容模式或 API 地址已变更。请为当前路线重新填写能力和映射。" : "自动使用端点默认值。请按接口要求填写字段路径与值，强度的轻档用 light，开关用 on 和 off。"}</p>
			${profileFields}
		</details>`;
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

/**
 * ZP-2026-0088：能力标签显式区分“已知支持 / 已知不支持 / 未知”。
 * 未知时不从模型名猜测，也不默认放行图片或工具请求。
 */
function formatAiConnectionModelCapabilityTags(
	model: AiConnectionModel | null,
): string[] {
	const tags = ["文本", "基础表情"];

	if (model?.supportsVision === true) {
		tags.push("视觉");
	} else if (model?.supportsVision === false) {
		tags.push("不支持视觉");
	} else {
		tags.push("视觉未知");
	}

	if (model?.supportsToolCalls === true) {
		tags.push("工具");
	} else if (model?.supportsToolCalls !== false) {
		tags.push("工具未知");
	}

	if (model?.contextWindowTokens) {
		tags.push(`上下文 ${model.contextWindowTokens}`);
	} else {
		tags.push("上下文未知");
	}

	if (model?.maxOutputTokens) {
		tags.push(`输出 ${model.maxOutputTokens}`);
	}

	return tags;
}

function renderAiConnectionModelBadges(
	model: AiConnectionModel | null,
): string {
	const lastSeenLabel = formatAiModelLastSeenLabel(model?.lastSeenAt);
	// 远端报告过 lastSeenAt 即视为“上次被服务端列表确认”；推荐/手动模型在测试通过前保持未验证。
	const unverified = model && model.source !== "legacy" && !lastSeenLabel;
	const badges = [
		model ? formatAiConnectionModelSource(model.source) : "旧配置",
		...formatAiConnectionModelCapabilityTags(model),
		...(unverified ? ["未验证"] : []),
		...(lastSeenLabel ? [`发现于 ${lastSeenLabel}`] : []),
	];

	return `
		<div class="pet-ai-config-model-badges" data-ai-model-metadata>
			${badges.map((badge) => `<span class="${PET_CONSOLE_UI_CLASSES.tag}">${escapeHtml(badge)}</span>`).join("")}
		</div>
	`.trim();
}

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
	return `<small class="${PET_CONSOLE_UI_CLASSES.fieldFeedbackDanger} pet-ai-config-field-feedback" data-ai-field-feedback="${field}" ${message ? "" : "hidden"}>${escapeHtml(message ?? "")}</small>`;
}

function getAiConnectionFormFeedback(
	diagnostic: AiConnectionDiagnostic | null,
	routeContext: Pick<ConsoleAiSettingsFormDraft, "servicePresetId" | "baseURL"> = {},
): AiConnectionFormFeedback {
	// ZP-2026-0090：智谱通用 / Coding Plan 路线优先给出具体修复建议；
	// 无诊断时也提示已知的端点错配（错误 endpoint 场景），其余服务保持通用文案。
	const zhipuAdvice = getAiZhipuRouteRepairAdvice({
		errorKind: diagnostic?.ok ? undefined : diagnostic?.errorKind,
		servicePresetId: routeContext.servicePresetId,
		baseURL: getEffectiveAiApiBaseURL(routeContext.baseURL, undefined),
	});
	if (zhipuAdvice && (diagnostic || zhipuAdvice.field === "baseURL")) {
		return { [zhipuAdvice.field]: zhipuAdvice.message };
	}

	if (!diagnostic) {
		return {};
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

	return { summary: "连接测试失败，请检查 API Key、模型和 API 地址。" };
}

function getAiConnectionTestSaveBlocker({
	aiSettings,
	aiCredentialStore,
	shouldShowApiAddressField,
	defaultBaseURL,
	hasDraftApiKey,
	credentialPolicy,
	baseURLValidation,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	aiCredentialStore: AiCredentialStore;
	shouldShowApiAddressField: boolean;
	defaultBaseURL: string | undefined;
	hasDraftApiKey: boolean;
	credentialPolicy: AiCredentialPolicy;
	baseURLValidation: AiApiBaseURLValidation | null;
}): AiTestSaveBlocker {
	const credentialRef = aiSettings.credentialRef ?? aiSettings.providerId;
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		credentialRef,
		aiSettings.providerId,
	).status;

	if (credentialPolicy === "required" && (credentialStatus !== "configured" || aiSettings.clearStoredCredential) && !hasDraftApiKey) {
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

	// ZP-2026-0087：协议 / 格式错误的地址在测试前明确指出。
	if (baseURLValidation?.severity === "error") {
		return {
			field: "baseURL",
			message: baseURLValidation.message,
		};
	}

	if (!aiSettings.modelId.trim()) {
		return {
			field: "modelId",
			message: "需要选择或输入测试模型后才能测试。",
		};
	}

	return null;
}

function formatAiCredentialPolicyLabel(policy: AiCredentialPolicy): string {
	if (policy === "none") {
		return "无需 API Key";
	}

	if (policy === "optional") {
		return "API Key 可选";
	}

	return "API Key *";
}

function formatAiCredentialPolicyHelp(
	policy: AiCredentialPolicy,
): string {
	if (policy === "none") {
		return "该服务未启用鉴权，不需要填写。";
	}

	if (policy === "optional") {
		return "未开启服务鉴权时可留空。";
	}

	return "API Key 仅保存在本机。";
}

function formatAiAuthPolicyOptionLabel(policy: AiCredentialPolicy): string {
	if (policy === "none") {
		return "无需 API Key";
	}

	if (policy === "optional") {
		return "API Key 可选";
	}

	return "API Key（必填）";
}

function renderAiSettingsModelEditor({
	aiSettings,
	modelDiscovery,
	aiModelOptions,
	aiModelDiscoveryResult,
	isDiscoveringAiModels,
	modelOptionsListId,
	mode = "manage",
	editingModelId,
	existingModelIds = [],
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	modelDiscovery: ConsoleAiSettingsFormDraft["modelDiscovery"];
	aiModelOptions: readonly string[];
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isDiscoveringAiModels: boolean;
	modelOptionsListId: string;
	mode?: "manage" | "add" | "edit";
	editingModelId?: string | null;
	existingModelIds?: readonly string[];
}): string {
	const modelIds = mode === "edit"
		? aiSettings.models.filter((model) => model.added ?? model.enabled).map((model) => model.id)
		: aiSettings.modelIds;
	const escapedCurrentModelId = escapeHtml(aiSettings.modelId);
	const modelOptions = aiModelOptions
		.map((modelId) => `<option value="${escapeHtml(modelId)}"></option>`)
		.join("");
	const modelRows = (mode === "add" ? modelIds.filter((id) => !existingModelIds.includes(id)) : mode === "edit" ? modelIds.filter((modelId) => modelId === editingModelId) : modelIds)
		.map((modelId) => {
			const escapedModelId = escapeHtml(modelId);
			const isDefault = modelId === aiSettings.modelId;
			const model = getAiConnectionModelMetadata(aiSettings.models, modelId);
			const modelApiFormat = model?.apiFormat ?? "";
			const modelApiFormatOptions = getAiApiFormatOptions(aiSettings.providerId, getServicePresetForSettings(aiSettings));
			const formatSelectId = `console-ai-model-api-format-${modelId}`;
			const modelLabel = model?.displayName ?? modelId;
			const modelApiFormatSelectOptions: SelectMenuOption[] = [
				{ value: "", label: "跟随服务商" },
				...modelApiFormatOptions.map((format) => ({ value: format, label: formatAiApiFormatLabel(format) })),
				...(aiSettings.providerId === "openai-compatible"
					? (["anthropic-messages", "gemini-generate-content"] as const).map((format) => ({ value: format, label: formatAiApiFormatLabel(format) }))
					: []),
			];

			return `
				<li class="pet-ai-config-model-item" data-ai-model-list-item="${escapedModelId}">
					<div class="pet-ai-config-model-item__main">
						${mode === "edit" ? `<label class="pet-ai-config-mini-field" for="console-ai-model-display-name"><span>模型名称</span><input id="console-ai-model-display-name" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-model-display-name="${escapedModelId}" value="${escapeHtml(model?.displayName ?? "")}" placeholder="${escapedModelId}" /></label><span>${escapedModelId}</span>` : `<strong>${escapeHtml(model?.displayName ?? modelId)}</strong>`}
						${mode !== "edit" && model?.displayName && model.displayName !== modelId ? `<span>${escapedModelId}</span>` : ""}
						<details class="pet-ai-config-model-item__advanced"${mode === "edit" ? " open" : ""}>
							<summary>高级模型设置</summary>
							${renderAiConnectionModelBadges(model)}
							${mode !== "edit" ? `<label class="pet-ai-config-mini-field"><span>模型名称（可选）</span><input class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-model-display-name="${escapedModelId}" value="${escapeHtml(model?.displayName ?? "")}" placeholder="${escapedModelId}" /></label>` : ""}
							${mode === "edit" ? `<label class="pet-ai-config-mini-field"><span>上游模型 ID</span><input class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-model-metadata="upstreamModelId" data-model-id="${escapedModelId}" value="${escapeHtml(model?.upstreamModelId ?? "")}" placeholder="${escapedModelId}" /></label><label class="pet-ai-config-mini-field"><span>模型别名</span><input class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-model-metadata="modelAlias" data-model-id="${escapedModelId}" value="${escapeHtml(model?.modelAlias ?? "")}" /></label>${(["contextWindowTokens", "maxOutputTokens"] as const).map((field) => `<label class="pet-ai-config-mini-field"><span>${field === "contextWindowTokens" ? "上下文长度" : "最大输出长度"}</span><input class="${PET_CONSOLE_UI_CLASSES.textInput}" type="number" min="1" step="1" data-ai-model-metadata="${field}" data-model-id="${escapedModelId}" value="${model?.[field] ?? ""}" /></label>`).join("")}${renderAiModelCapabilitySelects({ model, modelId, escapedModelId, settings: aiSettings })}` : ""}
							<label class="pet-ai-config-mini-field" for="${escapeHtml(formatSelectId)}-trigger">
								<span>兼容模式</span>
								${renderAiModelScopedSelect({
									id: formatSelectId,
									selectAttributes: `data-ai-model-list-api-format="${escapedModelId}"`,
									options: modelApiFormatSelectOptions,
									currentValue: modelApiFormat,
									ariaLabel: `兼容模式（${modelLabel}）`,
									ariaDescribedby: `${formatSelectId}-help`,
									menuAttribute: `data-ai-model-api-format-menu="${escapedModelId}"`,
								})}
								<small id="${escapeHtml(formatSelectId)}-help">仅当该模型要求不同 API 兼容模式时修改。</small>
							</label>
						</details>
					</div>
					${mode !== "edit" ? `<div class="pet-ai-config-model-item__actions">
						${mode === "manage" ? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-list-default="${escapedModelId}" ${isDefault ? "disabled" : ""}>${isDefault ? "测试模型" : "用于测试"}</button>` : ""}
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-list-remove="${escapedModelId}">移除</button>
					</div>` : ""}
				</li>
			`;
		})
		.join("");

	// 候选行与列表行分离渲染：推荐与远端候选合并进同一张列表卡，全部为空时给统一空态。
	const recommendedRows = mode !== "edit" ? renderAiRecommendedModelOptions({
		aiModelOptions: mode === "add" ? aiModelOptions.filter((id) => !existingModelIds.includes(id)) : aiModelOptions,
		modelIds,
		currentModelId: aiSettings.modelId,
		servicePresetId: getServicePresetForSettings(aiSettings).id,
	}) : "";
	const discoveredRows = mode !== "edit" ? renderAiDiscoveredModelOptions({
		aiModelDiscoveryResult,
		modelIds,
		currentModelId: aiSettings.modelId,
		modelMetadata: aiSettings.models,
	}) : "";

	return `
		<div class="pet-ai-model-manager">
			<div class="pet-ai-config-form-row__control">
				<input id="console-ai-model" data-ai-setting="modelId" data-ai-credential-ref="${escapeHtml(aiSettings.credentialRef ?? "")}" type="hidden" value="${escapedCurrentModelId}" />
				${modelRows ? `<ul class="pet-ai-config-model-list" data-ai-model-list>${modelRows}</ul>` : ""}
				${mode !== "edit" ? `<section class="pet-ai-config-candidate-section" data-ai-model-sources data-ai-model-discovery>
					${renderAiCandidateSectionHeader({
						aiModelDiscoveryResult,
						modelIds,
						isDiscoveringAiModels,
						modelDiscovery,
						modelMetadata: aiSettings.models,
						discovery: aiSettings.discovery,
					})}
					<label class="${PET_CONSOLE_UI_CLASSES.searchField}">${renderPetUiSearchFieldIcon()}<input class="${PET_CONSOLE_UI_CLASSES.searchInput}" data-ai-model-candidate-search type="search" aria-label="搜索模型" placeholder="搜索模型名称或 ID" /></label>
					<small class="pet-ai-config-model-catalog-note">内置推荐 · 目录 ${escapeHtml(AI_RECOMMENDED_MODEL_CATALOG_REVISION)} · 未逐一验证，以服务端实际可用为准。</small>
					<div class="pet-ai-config-candidates" data-ai-recommended-models>
						${recommendedRows}${discoveredRows}${!recommendedRows && !discoveredRows ? '<p class="pet-ai-config-recommended-models__empty">暂无内置推荐模型，可手动添加。</p>' : ""}
					</div>
					<datalist id="${escapeHtml(modelOptionsListId)}">${modelOptions}</datalist>
				</section><section class="pet-ai-config-manual-models" data-ai-manual-models>
					<div class="pet-ai-config-candidate-section__title"><strong>手动添加模型 ID</strong></div>
					<div class="pet-ai-config-model-entry">
						<textarea id="console-ai-model-entry" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ai-config-model-entry__input" data-ai-model-list-input rows="2" placeholder="输入模型 ID，回车添加；也可粘贴多行"></textarea>
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-list-add>添加</button>
					</div>
				</section>` : ""}
			</div>
		</div>
	`.trim();
}

type AiDiscoveredModelCandidate = {
	id: string;
	displayName?: string;
	lastSeenAt?: string;
};

/**
 * ZP-2026-0088：合并“本次刷新结果”与“已持久化的远端候选”。
 * 刷新后未启用的远端模型保存为候选 metadata，下次打开仍可见、可勾选；
 * 已启用的模型不在候选区重复出现（模型列表已有对应行）。
 */
function collectAiDiscoveredModelCandidates({
	aiModelDiscoveryResult,
	modelIds,
	modelMetadata,
}: {
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	modelIds: readonly string[];
	modelMetadata: readonly AiConnectionModel[];
}): AiDiscoveredModelCandidate[] {
	const candidates: AiDiscoveredModelCandidate[] = [];
	const seenModelIds = new Set<string>();

	if (aiModelDiscoveryResult?.ok) {
		aiModelDiscoveryResult.models.forEach((model) => {
			if (!model.id || seenModelIds.has(model.id)) {
				return;
			}

			seenModelIds.add(model.id);
			candidates.push({
				id: model.id,
				...(model.displayName ? { displayName: model.displayName } : {}),
				...(aiModelDiscoveryResult.lastSeenAt ? { lastSeenAt: aiModelDiscoveryResult.lastSeenAt } : {}),
			});
		});
	}

	modelMetadata.forEach((model) => {
		if (
			model.source !== "remote"
			|| !model.id
			|| seenModelIds.has(model.id)
			|| modelIds.includes(model.id)
		) {
			return;
		}

		seenModelIds.add(model.id);
		candidates.push({
			id: model.id,
			...(model.displayName ? { displayName: model.displayName } : {}),
			...(model.lastSeenAt ? { lastSeenAt: model.lastSeenAt } : {}),
		});
	});

	return candidates;
}

function formatAiDiscoveryHeaderSummary({
	aiModelDiscoveryResult,
	discovery,
}: {
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	discovery: AiConnectionDiscoveryRecord | undefined;
}): string {
	if (aiModelDiscoveryResult) {
		const lastSeenLabel = formatAiModelLastSeenLabel(
			aiModelDiscoveryResult.lastSeenAt ?? discovery?.lastSeenAt,
		);
		const status = getAiModelDiscoveryStatusMessage(aiModelDiscoveryResult);
		return lastSeenLabel ? `${status}上次刷新：${lastSeenLabel}。` : status;
	}

	if (discovery) {
		const lastSeenLabel = formatAiModelLastSeenLabel(discovery.lastSeenAt);
		const parts = [
			lastSeenLabel ? `上次刷新：${lastSeenLabel}` : "",
			discovery.catalogVersion ? `目录 ${discovery.catalogVersion}` : "",
			typeof discovery.modelCount === "number" ? `${discovery.modelCount} 个模型` : "",
			discovery.errorKind ? `上次失败：${discovery.errorKind}` : "",
		].filter(Boolean);
		return parts.length > 0 ? `${parts.join(" · ")}。` : "";
	}

	return "";
}

/**
 * 候选区分区头部：标题 + 状态摘要 + 刷新 / 批量启用操作。
 * 服务不支持远端发现时不渲染刷新入口（对齐默认模型选择器同款行为），
 * 摘要退化为引导文案。
 */
function renderAiCandidateSectionHeader({
	aiModelDiscoveryResult,
	modelIds,
	isDiscoveringAiModels,
	modelDiscovery,
	modelMetadata,
	discovery,
}: {
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	modelIds: readonly string[];
	isDiscoveringAiModels: boolean;
	modelDiscovery: ConsoleAiSettingsFormDraft["modelDiscovery"];
	modelMetadata: readonly AiConnectionModel[];
	discovery: AiConnectionDiscoveryRecord | undefined;
}): string {
	const discoveryUnsupported = modelDiscovery?.type === "none";
	const discoveryEndpointPath = aiModelDiscoveryResult?.endpointPath;
	const candidates = collectAiDiscoveredModelCandidates({
		aiModelDiscoveryResult,
		modelIds,
		modelMetadata,
	});
	const uncheckedCandidateCount = candidates.filter(
		(candidate) => !modelIds.includes(candidate.id),
	).length;
	const discoverySummary = aiModelDiscoveryResult || discovery
		? formatAiDiscoveryHeaderSummary({ aiModelDiscoveryResult, discovery })
		: discoveryUnsupported
			? "可选择推荐模型或手动添加。"
			: "";

	return `
		<div class="pet-ai-config-candidate-section__header">
			<div class="pet-ai-config-candidate-section__title">
				<strong>候选模型</strong>
				${discoverySummary ? `<small>${escapeHtml(discoverySummary)}</small>` : ""}
				${
					discoveryEndpointPath || aiModelDiscoveryResult?.errorKind
						? `
					<details class="pet-ai-config-candidate-section__diagnostic">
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
						${
							typeof aiModelDiscoveryResult?.statusCode === "number"
								? `<small>HTTP：${escapeHtml(String(aiModelDiscoveryResult.statusCode))}</small>`
								: ""
						}
					</details>
					`
						: ""
				}
			</div>
			<div class="pet-ai-config-candidate-section__actions">
				${
					uncheckedCandidateCount > 0 && !isDiscoveringAiModels && !discoveryUnsupported
						? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-discovery-enable-all>启用全部候选（${uncheckedCandidateCount}）</button>`
						: ""
				}
				${discoveryUnsupported ? "" : `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-discovery-refresh ${isDiscoveringAiModels ? "disabled" : ""}>${isDiscoveringAiModels ? "刷新中…" : "刷新模型"}</button>`}
			</div>
		</div>
	`.trim();
}

/**
 * 远端候选行：合并“本次刷新结果”与“已持久化的远端候选”，
 * 与推荐候选共用同一列表卡形态（ZP-2026-0088 合并规则不变）。
 */
function renderAiDiscoveredModelOptions({
	aiModelDiscoveryResult,
	modelIds,
	currentModelId,
	modelMetadata,
}: {
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	modelIds: readonly string[];
	currentModelId: string;
	modelMetadata: readonly AiConnectionModel[];
}): string {
	const candidates = collectAiDiscoveredModelCandidates({
		aiModelDiscoveryResult,
		modelIds,
		modelMetadata,
	});

	return candidates
		.map((candidate) => {
			const escapedModelId = escapeHtml(candidate.id);
			const checked = modelIds.includes(candidate.id) ? "checked" : "";
			const isDefault = candidate.id === currentModelId;
			const lastSeenLabel = formatAiModelLastSeenLabel(candidate.lastSeenAt);

			return `
				<label class="pet-ai-config-discovered-model">
					<input type="checkbox" data-ai-discovered-model="${escapedModelId}" value="${escapedModelId}" ${checked} />
					<span class="pet-ai-config-candidate__name">${escapeHtml(candidate.displayName ?? candidate.id)}</span>
					<span class="pet-ai-config-candidate__meta">远端${isDefault ? " · 默认" : ""}${lastSeenLabel ? ` · 发现于 ${escapeHtml(lastSeenLabel)}` : ""}</span>
				</label>
			`;
		})
		.join("");
}

function renderAiRecommendedModelOptions({
	aiModelOptions,
	modelIds,
	currentModelId,
	servicePresetId,
}: {
	aiModelOptions: readonly string[];
	modelIds: readonly string[];
	currentModelId: string;
	servicePresetId: AiServicePresetId;
}): string {
	const glmPresetIds: readonly AiServicePresetId[] = [
		"zhipu-glm",
		"zhipu-glm-coding",
		"zai-glm",
		"zai-glm-coding",
	];
	const isGlmPreset = glmPresetIds.includes(servicePresetId);
	const candidates = isGlmPreset
		? Array.from(new Set(glmPresetIds.flatMap((presetId) => getAiServicePreset(presetId).recommendedModelIds)))
		: aiModelOptions;

	return candidates
		.map((modelId) => {
			const escapedModelId = escapeHtml(modelId);
			const checked = modelIds.includes(modelId) ? "checked" : "";
			const isDefault = modelId === currentModelId;
			const matchingPresets = isGlmPreset
				? glmPresetIds.filter((presetId) => getAiServicePreset(presetId).recommendedModelIds.includes(modelId))
				: [];
			const isAvailableForCurrentPreset = !isGlmPreset || matchingPresets.includes(servicePresetId);
			const routeKinds = new Set(matchingPresets.map((presetId) => presetId.endsWith("-coding") ? "Coding Plan" : "通用 API"));
			const regions = new Set(matchingPresets.map((presetId) => presetId.startsWith("zai-") ? "Z.ai" : "BigModel"));
			const availability = isGlmPreset
				? `${Array.from(routeKinds).join(" / ")} · ${Array.from(regions).join(" / ")}${isAvailableForCurrentPreset ? "" : " · 切换服务后添加"}`
				: "推荐";

			return `
				<label class="pet-ai-config-recommended-model${isAvailableForCurrentPreset ? "" : " pet-ai-config-recommended-model--other-route"}"${isAvailableForCurrentPreset ? "" : ' aria-disabled="true"'}>
					<input type="checkbox" data-ai-recommended-model="${escapedModelId}" value="${escapedModelId}" ${checked}${isAvailableForCurrentPreset ? "" : " disabled"} />
					<span class="pet-ai-config-candidate__name">${escapedModelId}</span>
					<span class="pet-ai-config-candidate__meta">${escapeHtml(availability)}${isDefault ? " · 默认" : ""}</span>
				</label>
			`;
		})
		.join("");
}

export function renderAiSettingsFormDialog({
	aiSettings,
	aiModelOptions,
	aiModelDiscoveryResult,
	isDiscoveringAiModels,
	aiSettingsFormMode,
	aiSettingsFormStage,
	aiSettingsEditingConfigurationId,
	aiSettingsEditingModelId = null,
	existingModelIds = [],
	configurations = [],
	aiCredentialStore,
	aiConnectionDiagnostic,
	hasDraftApiKey = false,
	editingApiAddress = false,
}: {
	aiSettings: ConsoleAiSettingsFormDraft;
	aiModelOptions: readonly string[];
	aiModelDiscoveryResult: AiModelDiscoveryResult | null;
	isDiscoveringAiModels: boolean;
	aiSettingsFormMode: ConsoleAiSettingsFormMode;
	aiSettingsFormStage: ConsoleAiSettingsFormStage;
	aiSettingsEditingConfigurationId: string | null;
	aiSettingsEditingModelId?: string | null;
	existingModelIds?: readonly string[];
	configurations?: readonly AiSettingsConfiguration[];
	aiCredentialStore: AiCredentialStore;
	aiConnectionDiagnostic: AiConnectionDiagnostic | null;
	hasDraftApiKey?: boolean;
	editingApiAddress?: boolean;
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
	const servicePresetOptions = listAiServicePresets().map((candidate) => ({
		value: candidate.id,
		label: candidate.displayName,
	}));
	const defaultApiBaseURL = getDefaultApiBaseURLForSettings(provider, servicePreset);
	const shouldShowApiAddressField = shouldRenderApiAddressField({
		aiSettings,
		servicePreset,
		defaultBaseURL: defaultApiBaseURL,
		isEditingApiAddress: editingApiAddress,
	});
	const baseURLValidation = validateAiApiBaseURLInput(aiSettings.baseURL);
	const credentialPolicy = resolveAiServicePresetCredentialPolicy(
		servicePreset,
		aiSettings.authPolicy,
	);
	const isModelForm = aiSettingsFormMode === "add-model" || aiSettingsFormMode === "edit-model";
	// 「服务设置」摘要盒的状态行：凭据状态 + 当前生效地址，读作信息摘要而非下拉框。
	const sharedServiceCredentialStatus = credentialPolicy === "none"
		? "无需 API Key"
		: aiSettings.clearStoredCredential
			? "保存后清除 API Key"
			: aiCredentialStore.getCredentialStatus(aiSettings.credentialRef ?? aiSettings.providerId, aiSettings.providerId).status === "configured"
				? "API Key 已保存"
				: credentialPolicy === "required"
					? "待填写 API Key"
					: "未填写 API Key";
	const sharedServiceAddress = redactAiConnectionBaseURL(
		getEffectiveAiApiBaseURL(aiSettings.baseURL, defaultApiBaseURL),
	) ?? "";
	const sharedServiceStatus = [sharedServiceCredentialStatus, sharedServiceAddress].filter(Boolean).join(" · ");
	const testSaveBlocker = getAiConnectionTestSaveBlocker({
				aiSettings,
				aiCredentialStore,
				shouldShowApiAddressField,
				defaultBaseURL: defaultApiBaseURL,
				hasDraftApiKey,
				credentialPolicy,
				baseURLValidation,
			});
	const fieldFeedback = getAiConnectionFormFeedback(
		aiConnectionDiagnostic,
		{
			servicePresetId: aiSettings.servicePresetId,
			// 地址输入折叠 / 留空时按预设默认地址解析，保证错配提示基于实际生效端点。
			baseURL: getEffectiveAiApiBaseURL(aiSettings.baseURL, defaultApiBaseURL),
		},
	);
	const baseUrlPlaceholder = shouldShowApiAddressField
		? (servicePreset.baseURLPlaceholder ?? defaultApiBaseURL ?? "https://api.example.com/v1")
		: "";
	const shouldRenderCredentialInput = credentialPolicy !== "none";
	const credentialPolicyHelp = formatAiCredentialPolicyHelp(credentialPolicy);
	const route = getAiSettingsModelRoute(aiSettings);
	const endpointKind = route.endpointKind;
	const endpointPath = formatAiConnectionEndpointPath(endpointKind);
	const servicePresetHelpLink = servicePreset.helpURL
		? `<a class="pet-ui-link-action" href="${escapeHtml(servicePreset.helpURL)}" target="_blank" rel="noopener noreferrer" data-ai-service-documentation-link>查看服务文档</a>`
		: "";
	const servicePresetNote = servicePresetHelpLink;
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
	const defaultApiAddressOwnerName = servicePreset.displayName
		|| provider?.displayName
		|| aiSettings.providerId;
	const defaultApiAddressCopy = redactedDefaultApiBaseURL
		? `使用 ${defaultApiAddressOwnerName} 默认 API 地址：${redactedDefaultApiBaseURL}`
		: `使用 ${defaultApiAddressOwnerName} 内建默认 API 地址。`;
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
	const connectionApiFormat = aiSettings.apiFormat && apiFormatOptions.includes(aiSettings.apiFormat)
		? aiSettings.apiFormat
		: servicePreset.defaultApiFormat;
	const apiFormatSelectDisabled = apiFormatOptions.length <= 1;
	const dialogTitle =
		aiSettingsFormMode === "edit"
			? "编辑服务商"
			: aiSettingsFormMode === "add-model"
				? "添加模型"
				: aiSettingsFormMode === "edit-model"
					? "编辑模型"
				: "添加模型";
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
		mode: aiSettingsFormMode === "edit-model" ? "edit" : aiSettingsFormMode === "add-model" ? "add" : "manage",
		editingModelId: aiSettingsEditingModelId,
		existingModelIds,
	});
	if (aiSettingsFormMode === "create" && aiSettingsFormStage === "provider-selection") {
		return `
			<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowModal} pet-ai-config-modal" data-ai-settings-dialog>
				<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowScrim} pet-ai-config-modal__scrim" type="button" aria-label="关闭 AI 服务商选择" data-ai-settings-form-cancel></button>
				<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCompact} ${PET_CONSOLE_UI_CLASSES.compactControls} pet-ai-config-dialog" role="dialog" aria-modal="true" aria-labelledby="console-ai-service-preset-title">
					<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowHeader} pet-ai-config-dialog__topbar">
						<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCopy}">
							<p class="${PET_CONSOLE_UI_CLASSES.secondaryWindowEyebrow} pet-console-section__eyebrow">AI 服务</p>
							<h3 id="console-ai-service-preset-title" class="${PET_CONSOLE_UI_CLASSES.secondaryWindowTitle}">添加模型</h3>
						</div>
						<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowClose} pet-ai-config-dialog__close" type="button" aria-label="关闭" data-ai-settings-form-cancel>×</button>
					</div>
					<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowBody} pet-ai-config-dialog__body">
						${renderAiServicePresetChooser(configurations)}
					</div>
					<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowFooter} pet-ai-config-dialog__footer">
						<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-settings-form-cancel>取消</button>
					</div>
				</div>
			</div>
		`.trim();
	}

	return `
		<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowModal} pet-ai-config-modal" data-ai-settings-dialog data-ai-settings-form-mode="${escapeHtml(aiSettingsFormMode)}"${aiSettingsEditingModelId ? ` data-ai-editing-model="${escapeHtml(aiSettingsEditingModelId)}"` : ""}${editingAttribute}>
			<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowScrim} pet-ai-config-modal__scrim" type="button" aria-label="关闭 AI 配置表单" data-ai-settings-form-cancel></button>
			<form class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCompact} ${PET_CONSOLE_UI_CLASSES.compactControls} pet-ai-config-dialog" data-ai-settings-form role="dialog" aria-modal="true" aria-labelledby="ai-connection-form-title">
				<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowHeader} pet-ai-config-dialog__topbar">
					<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCopy}">
						<p class="${PET_CONSOLE_UI_CLASSES.secondaryWindowEyebrow} pet-console-section__eyebrow">AI 服务</p>
						<h3 id="ai-connection-form-title" class="${PET_CONSOLE_UI_CLASSES.secondaryWindowTitle}">${dialogTitle}</h3>
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowClose} pet-ai-config-dialog__close" type="button" aria-label="关闭" data-ai-settings-form-cancel>×</button>
				</div>
				<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowBody} pet-ai-config-dialog__body">
					${isModelForm ? `<details class="pet-ui-disclosure pet-ai-config-form-section" data-ai-shared-service-settings><summary class="pet-ui-disclosure__summary"><span class="pet-ai-config-shared-service-summary"><span>服务设置 · ${escapedServiceName}</span><small>${escapeHtml(sharedServiceStatus)}</small></span></summary><div class="pet-ui-disclosure__body"><p class="pet-ui-field-help">共享修改影响 ${aiSettings.models.filter((model) => model.added ?? model.enabled).length} 个模型：${escapeHtml(aiSettings.models.filter((model) => model.added ?? model.enabled).map((model) => model.displayName || model.id).join("、") || "暂无模型")}。</p>` : `<section class="pet-ai-config-form-section" data-ai-settings-basic-section>`}
						<div class="pet-ai-config-form-table">
							<label class="pet-ai-config-form-row pet-ai-config-form-row--top" for="console-ai-service-name">
								<span class="pet-ai-config-form-row__label">服务名称 *</span>
								<span class="pet-ai-config-form-row__control">
									<input id="console-ai-service-name" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-setting="serviceName" type="text" value="${escapedServiceName}" placeholder="例如：工作用 OpenAI" />
								</span>
							</label>
							<label class="pet-ai-config-form-row pet-ai-config-form-row--top" for="console-ai-service-preset-trigger">
								<span class="pet-ai-config-form-row__label">服务商 *</span>
								<span class="pet-ai-config-form-row__control">
									${renderAiFormSelect({
										id: "console-ai-service-preset",
										field: "servicePresetId",
										options: servicePresetOptions,
										currentValue: servicePreset.id,
										ariaLabel: "服务商",
										ariaDescribedby: servicePresetNote ? "console-ai-service-preset-help" : undefined,
									})}
									${servicePresetNote ? `<small id="console-ai-service-preset-help">${servicePresetNote}</small>` : ""}
									<input data-ai-setting="providerId" type="hidden" value="${escapeHtml(aiSettings.providerId)}" />
								</span>
							</label>
							${
								servicePreset.id === "custom-openai-compatible"
									? `
										<label class="pet-ai-config-form-row pet-ai-config-form-row--top" for="console-ai-auth-policy-trigger">
											<span class="pet-ai-config-form-row__label">认证方式</span>
											<span class="pet-ai-config-form-row__control">
												${renderAiFormSelect({
													id: "console-ai-auth-policy",
													field: "authPolicy",
													options: (["required", "optional", "none"] as const).map((policy) => ({ value: policy, label: formatAiAuthPolicyOptionLabel(policy) })),
													currentValue: credentialPolicy,
													ariaLabel: "认证方式",
													ariaDescribedby: "console-ai-auth-policy-help",
												})}
												<small id="console-ai-auth-policy-help">按服务端鉴权方式选择；内网代理或本地兼容服务通常无需 Key。</small>
											</span>
										</label>
									`
									: ""
							}
							${
								shouldRenderCredentialInput
									? `
										<label class="pet-ai-config-form-row pet-ai-config-form-row--top" for="console-ai-api-key">
											<span class="pet-ai-config-form-row__label">${escapeHtml(formatAiCredentialPolicyLabel(credentialPolicy))}</span>
											<span class="pet-ai-config-form-row__control">
												<span class="pet-ai-config-credential-fields">
													<input id="console-ai-api-key" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-credential-input type="password" autocomplete="off" placeholder="${aiSettings.clearStoredCredential ? "保存后清除原 API Key；也可填写新 API Key" : aiCredentialStore.getCredentialStatus(aiSettings.credentialRef ?? aiSettings.providerId, aiSettings.providerId).status === "configured" ? "已保存，留空保留原 API Key" : "输入 API Key"}" />
													${
														aiCredentialStore.getCredentialStatus(aiSettings.credentialRef ?? aiSettings.providerId, aiSettings.providerId).status === "configured"
															? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost} pet-ai-config-credential-clear" type="button" data-ai-credential-clear>${aiSettings.clearStoredCredential ? "撤销清除 Key" : "保存时清除 Key"}</button>`
															: ""
													}
												</span>
												${aiSettings.clearStoredCredential ? '<small role="status">原 API Key 将在保存时清除，放弃修改会保留原 API Key。</small>' : ""}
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
										<div class="pet-ai-config-form-row pet-ai-config-form-row--top" data-ai-api-address-row>
											<span class="pet-ai-config-form-row__label">API 地址</span>
											<span class="pet-ai-config-form-row__control pet-ai-config-endpoint-stack">
												<input id="console-ai-base-url" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-ai-setting="baseURL" data-ai-base-url-field type="url" value="${escapedBaseURL}" placeholder="${escapeHtml(baseUrlPlaceholder)}" />
												<small>填写服务地址，留空恢复默认。当前生效：<span data-ai-effective-base-url>${escapeHtml(redactAiConnectionBaseURL(getEffectiveAiApiBaseURL(aiSettings.baseURL, defaultApiBaseURL)) ?? provider?.displayName ?? "")}</span></small>
												${renderAiFieldFeedback("baseURL", fieldFeedback.baseURL)}
											</span>
										</div>
									`
									: provider?.requiresBaseUrl
									? `
										<div class="pet-ai-config-form-row pet-ai-config-form-row--top" data-ai-api-address-summary-row>
											<span class="pet-ai-config-form-row__label">API 地址</span>
											<span class="pet-ai-config-form-row__control pet-ai-config-endpoint-stack">
												<span class="pet-ai-config-endpoint-summary">
													<small>${escapeHtml(defaultApiAddressCopy)}</small>
													<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-api-address-edit>修改 API 地址</button>
												</span>
												${renderAiFieldFeedback("baseURL", fieldFeedback.baseURL)}
											</span>
										</div>
									`
									: ""
							}
						</div>
					${isModelForm ? "</div></details>" : "</section>"}
					${aiSettingsFormMode === "edit" ? `<details class="pet-ui-disclosure pet-ai-config-form-section" data-ai-model-management-section><summary class="pet-ui-disclosure__summary">关联模型 · ${aiSettings.models.filter((model) => model.added ?? model.enabled).length}</summary><div class="pet-ui-disclosure__body">${modelEditor}${renderAiFieldFeedback("modelId", fieldFeedback.modelId)}</div></details>` : `<section class="pet-ai-config-form-section" data-ai-model-management-section><h4>${aiSettingsFormMode === "edit-model" ? "模型" : "选择模型"}</h4>${modelEditor}${renderAiFieldFeedback("modelId", fieldFeedback.modelId)}</section>`}
					<details class="pet-ui-disclosure pet-ai-config-form-section pet-ai-config-form-section--advanced" data-ai-settings-advanced-section>
						<summary class="pet-ui-disclosure__summary">高级兼容设置</summary>
						<div class="pet-ui-disclosure__body">
						<label class="pet-ai-config-form-row pet-ai-config-form-row--advanced pet-ai-config-form-row--top" for="console-ai-request-format-trigger">
							<span class="pet-ai-config-form-row__label">兼容模式</span>
							<span class="pet-ai-config-form-row__control">
								${renderAiFormSelect({
									id: "console-ai-request-format",
									field: "apiFormat",
									options: apiFormatOptions.map((format) => ({ value: format, label: formatAiApiFormatLabel(format) })),
									currentValue: connectionApiFormat,
									ariaLabel: "兼容模式",
									ariaDescribedby: "console-ai-request-format-help",
									disabled: apiFormatSelectDisabled,
								})}
								<small id="console-ai-request-format-help">${escapeHtml(apiFormatSelectDisabled ? "此服务商只有一个可用兼容模式。" : "切换后会按该兼容模式更新模型推荐和连接诊断。")}</small>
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
						</div>
					</details>
				</div>
				<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowFooter} pet-ai-config-dialog__footer">
					${fieldFeedback.summary ? `<p class="${PET_CONSOLE_UI_CLASSES.secondaryWindowFooterNote} ${PET_CONSOLE_UI_CLASSES.fieldFeedbackDanger} pet-ai-config-dialog__footer-note">${escapeHtml(fieldFeedback.summary)}</p>` : ""}
					${/* ZP-2026-0089：触发前披露连接测试的真实请求 / 额度 / 限流风险。 */""}
					<p class="${PET_CONSOLE_UI_CLASSES.secondaryWindowFooterNote} ${PET_CONSOLE_UI_CLASSES.fieldFeedback} pet-ai-config-dialog__footer-note" data-ai-connection-test-risk title="${escapeHtml(describeAiConnectionTestRisk().summary)}">保存后逐项发送真实请求验证，可能消耗额度并计入限流。</p>
					${
						aiSettingsFormMode === "create"
							? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-service-preset-back>更换服务商</button>`
							: ""
					}
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-settings-form-cancel>取消</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-save>仅保存</button>
					<span class="${PET_CONSOLE_UI_CLASSES.fieldFeedbackDanger} pet-ai-config-test-save-status" id="ai-test-save-reason" role="status" data-ai-test-save-disabled-reason ${testSaveBlocker ? "" : "hidden"}>${escapeHtml(testSaveBlocker?.message ?? "")}</span>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="submit" data-ai-configuration-test-save aria-describedby="ai-test-save-reason" ${testSaveBlocker ? "disabled" : ""}>${aiSettingsFormMode === "edit" || aiSettingsFormMode === "edit-model" ? "保存修改" : "添加模型"}</button>
				</div>
			</form>
		</div>
	`.trim();
}
