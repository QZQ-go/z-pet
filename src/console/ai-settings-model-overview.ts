import { Pencil, FlaskConical, GripVertical, Info, Plus, Sparkles, Trash2 } from "lucide";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { getAiCredentialPolicyForSettings, getAiServicePreset } from "../ai/ai-service-preset-catalog";
import type { AiConnectionModel, AiModelSelection, AiModelThinkingIntensity, AiSettingsConfiguration } from "../ai/ai-settings-store";
import { getAiModelReasoningOptions, getAiModelThinkingBudgetRange, getAiModelReasoningToggleOptions, isAiThinkingBudgetInRange } from "../ai/ai-model-reasoning-capabilities";
import { getAiProviderDisplayName } from "./ai-settings-render-utils";
import { getAiConnectionApiFormat } from "../ai/ai-connection-diagnostic";
import { escapeHtml } from "./rendering";
import { renderPetUiSearchFieldIcon } from "./search-field";
import { renderSelectMenu } from "./select-menu";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export interface AiModelOverviewFilters {
	query: string;
	service: string | null;
	configurationId: string | null;
}

export interface AiModelOverviewRow extends AiModelSelection {
	key: string;
	label: string;
	connectionName: string;
	serviceKey: string;
	serviceName: string;
	credentialLabel: string | null;
	missingCredential: boolean;
	status: "untested" | "success" | "failure" | "pending";
	statusLabel: string;
	canRemove: boolean;
	enabled: boolean;
	thinkingIntensity?: AiModelThinkingIntensity;
	thinkingOptions: readonly { value: AiModelThinkingIntensity; label: string }[];
	thinkingBudgetRange?: { min: number; max: number; step?: number };
	thinkingBudgetTokens?: number;
	thinkingToggle?: string;
	thinkingToggleOptions: readonly { value: string; label: string }[];
	canAdjustThinkingIntensity: boolean;
	showAutomaticReasoning: boolean;
}

export function getEnabledAiConfigurationModels(configuration: AiSettingsConfiguration): AiConnectionModel[] {
	return configuration.models.filter((model) => model.enabled && (model.added ?? model.enabled));
}

export function getAddedAiConfigurationModels(configuration: AiSettingsConfiguration): AiConnectionModel[] {
	return configuration.models.filter((model) => model.added ?? model.enabled);
}

export function getAiModelOverviewService(configuration: AiSettingsConfiguration): { key: string; name: string } {
	const preset = configuration.servicePresetId && getAiServicePreset(configuration.servicePresetId);
	if (preset && preset.id !== "custom-openai-compatible") {
		return { key: preset.id, name: preset.displayName };
	}
	if (configuration.providerId === "openai-compatible") {
		return { key: `custom:${configuration.id}`, name: configuration.serviceName?.trim() || "自定义兼容服务" };
	}
	return { key: configuration.providerId, name: getAiProviderDisplayName(configuration.providerId) };
}

export interface AiServiceSummary {
	configurationId: string;
	name: string;
	modelCount: number;
	missingCredential: boolean;
}

/**
 * ZP-2026-0131：主页面「模型服务」分组的 chip 视图模型。
 * 命名与模型行共用同一套去重规则（同名服务追加「· 账号 N」），
 * 服务即使没有任何已添加模型也会保留（池可被删空，服务与 Key 仍在）。
 */
export function createAiServiceSummaries(
	configurations: readonly AiSettingsConfiguration[],
	credentialStore: AiCredentialStore,
): AiServiceSummary[] {
	const sourceNames = configurations.map((configuration) => configuration.serviceName?.trim() || getAiModelOverviewService(configuration).name);
	return configurations.map((configuration, index) => {
		const sourceName = sourceNames[index];
		const sameNames = configurations.filter((_, candidateIndex) => sourceNames[candidateIndex] === sourceName);
		const required = getAiCredentialPolicyForSettings(configuration) === "required";
		const missing = required && credentialStore.getCredentialStatus(configuration.credentialRef, configuration.providerId).status === "missing";
		return {
			configurationId: configuration.id,
			name: sameNames.length > 1 ? `${sourceName} · 账号 ${sameNames.indexOf(configuration) + 1}` : sourceName,
			modelCount: getAddedAiConfigurationModels(configuration).length,
			missingCredential: missing,
		};
	});
}

export function createAiModelOverviewRows(
	configurations: readonly AiSettingsConfiguration[],
	credentialStore: AiCredentialStore,
	pending: AiModelSelection | null = null,
): AiModelOverviewRow[] {
	const sourceNames = configurations.map((configuration) => configuration.serviceName?.trim() || getAiModelOverviewService(configuration).name);
	return configurations.flatMap((configuration) => {
		const service = getAiModelOverviewService(configuration);
		const sourceName = configuration.serviceName?.trim() || service.name;
		const sameNames = configurations.filter((_, index) => sourceNames[index] === sourceName);
		const connectionName = sameNames.length > 1 ? `${sourceName} · 账号 ${sameNames.indexOf(configuration) + 1}` : sourceName;
		const models = getAddedAiConfigurationModels(configuration);
		const required = getAiCredentialPolicyForSettings(configuration) === "required";
		const missing = required && credentialStore.getCredentialStatus(configuration.credentialRef, configuration.providerId).status === "missing";
		return models.map((model) => {
			const reasoningRoute = {
				providerId: configuration.providerId,
				servicePresetId: configuration.servicePresetId,
				modelId: model.id,
				apiFormat: getAiConnectionApiFormat(configuration.providerId, model.id, configuration.apiFormat, model),
				baseURL: configuration.baseURL,
				model,
			};
			const thinkingOptions = getAiModelReasoningOptions(reasoningRoute);
			const thinkingToggleOptions = getAiModelReasoningToggleOptions(reasoningRoute);
			const thinkingBudgetRange = getAiModelThinkingBudgetRange(reasoningRoute);
			const thinkingIntensity = thinkingOptions.some((option) => option.value === model.thinkingIntensity)
				? model.thinkingIntensity : "auto";
			const thinkingToggle = thinkingToggleOptions.some((option) => option.value === model.thinkingToggle)
				? model.thinkingToggle : undefined;
			const thinkingBudgetTokens = thinkingBudgetRange && isAiThinkingBudgetInRange(model.thinkingBudgetTokens, thinkingBudgetRange)
				? model.thinkingBudgetTokens : undefined;
			const testing = pending?.configurationId === configuration.id && pending.modelId === model.id;
			const result = configuration.modelTests?.find((record) => record.modelId === model.id)
				?? (configuration.connectionTest?.modelId === model.id ? configuration.connectionTest : undefined);
			const status = testing ? "pending" : result ? result.ok ? "success" : "failure" : "untested";
			return {
				configurationId: configuration.id, modelId: model.id,
				key: JSON.stringify([configuration.id, model.id]),
				label: model.displayName?.trim() || model.id,
				connectionName,
				serviceKey: service.key, serviceName: service.name,
				credentialLabel: required ? missing ? "待填写 API Key" : null : "无需 API Key",
				missingCredential: missing,
				status,
				statusLabel: !model.enabled ? "已停用" : testing ? "测试中" : result ? result.ok ? "已验证" : "测试失败" : "未测试",
				canRemove: true,
				enabled: model.enabled,
				thinkingOptions,
				thinkingIntensity,
				thinkingToggleOptions,
				thinkingToggle,
				thinkingBudgetRange,
				thinkingBudgetTokens,
				canAdjustThinkingIntensity: thinkingOptions.length > 1,
				showAutomaticReasoning: configuration.providerId === "openai-compatible"
					&& !thinkingBudgetRange && thinkingOptions.length === 1 && thinkingToggleOptions.length <= 1,
			};
		});
	});
}

export function normalizeAiModelOverviewFilters(configurations: readonly AiSettingsConfiguration[], filters: AiModelOverviewFilters): AiModelOverviewFilters {
	return {
		query: filters.query,
		service: configurations.some((configuration) => getAiModelOverviewService(configuration).key === filters.service) ? filters.service : null,
		configurationId: configurations.some((configuration) => configuration.id === filters.configurationId) ? filters.configurationId : null,
	};
}

export function filterAiModelOverviewRows(rows: readonly AiModelOverviewRow[], filters: AiModelOverviewFilters): AiModelOverviewRow[] {
	const query = filters.query.trim().toLocaleLowerCase();
	return rows.filter((row) => (!filters.service || row.serviceKey === filters.service)
		&& (!filters.configurationId || row.configurationId === filters.configurationId)
		&& (!query || [row.label, row.modelId, row.connectionName, row.serviceName].some((value) => value.toLocaleLowerCase().includes(query))));
}

export function renderAiSettingsIcon(name: "Pencil" | "FlaskConical" | "Info" | "Plus" | "Sparkles" | "Trash2" | "GripVertical"): string {
	const nodes = { Pencil, FlaskConical, GripVertical, Info, Plus, Sparkles, Trash2 }[name];
	return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${nodes.map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).map(([key, value]) => `${key}="${escapeHtml(String(value))}"`).join(" ")} />`).join("")}</svg>`;
}

function renderFilter(name: string, label: string, options: readonly { value: string; label: string }[], value: string): string {
	return `<div class="pet-ai-model-filter">
		<select hidden data-ai-model-filter="${name}" aria-label="${label}">${options.map((option) => `<option value="${escapeHtml(option.value)}" ${option.value === value ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}</select>
		${renderSelectMenu({ options, currentValue: value, ariaLabel: label, menuAttribute: `data-ai-model-filter-menu="${name}"`, className: "pet-ai-model-filter-menu" })}
	</div>`;
}

function renderAiModelEmpty(filtered: boolean): string {
	const title = filtered ? "没有匹配的模型" : "尚未添加模型";
	const hint = filtered ? "调整搜索或来源筛选后再试。" : "把模型加入模型池，聊天时随时切换。";
	const action = filtered
		? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-model-clear-filters>清除筛选</button>`
		: `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-settings-form-open="create" data-ai-model-empty-add>${renderAiSettingsIcon("Plus")}添加模型</button>`;
	return `<div class="pet-ui-empty pet-ai-model-empty" data-ai-model-empty>${filtered ? "" : `<span class="pet-ai-model-empty__icon" aria-hidden="true">${renderAiSettingsIcon("Sparkles")}</span>`}<p class="pet-ai-model-empty__title">${title}</p><p class="pet-ai-model-empty__hint">${hint}</p><div class="pet-ai-model-empty__actions">${action}</div></div>`;
}

export function renderAiModelOverview({ configurations, credentialStore, filters, pending, testing, modelPoolOrder = [], defaultModel = null, sortingEnabled: allowSorting = true }: {
	configurations: readonly AiSettingsConfiguration[];
	credentialStore: AiCredentialStore;
	filters: AiModelOverviewFilters;
	pending: AiModelSelection | null;
	testing: boolean;
	modelPoolOrder?: readonly AiModelSelection[];
	defaultModel?: AiModelSelection | null;
	sortingEnabled?: boolean;
}): string {
	const rows = createAiModelOverviewRows(configurations, credentialStore, pending);
	const effective = normalizeAiModelOverviewFilters(configurations, filters);
	const filtered = filterAiModelOverviewRows(rows, effective);
	const sortingEnabled = allowSorting
		&& !effective.query.trim() && !effective.service && !effective.configurationId;
	const orderByKey = new Map(modelPoolOrder.map((selection, index) => [JSON.stringify([selection.configurationId, selection.modelId]), index]));
	const visible = [...filtered].sort((left, right) => {
		const leftPosition = orderByKey.get(left.key) ?? Number.MAX_SAFE_INTEGER;
		const rightPosition = orderByKey.get(right.key) ?? Number.MAX_SAFE_INTEGER;
		return leftPosition - rightPosition || rows.indexOf(left) - rows.indexOf(right);
	});
	const services = Array.from(new Map(rows.map((row) => [row.serviceKey, { value: row.serviceKey, label: row.serviceName }])).values());
	const list = visible.length ? visible.map((row) => {
		const identity = `data-configuration-id="${escapeHtml(row.configurationId)}" data-model-id="${escapeHtml(row.modelId)}"`;
		const rowPosition = visible.indexOf(row) + 1;
		const isDefault = defaultModel?.configurationId === row.configurationId
			&& defaultModel.modelId === row.modelId;
		const separator = '<span class="pet-ai-model-row__sep" aria-hidden="true">·</span>';
		const tool = (action: string, label: string, icon: "Pencil" | "FlaskConical" | "Trash2", disabled = false, danger = false) => `<button class="pet-ui-icon-button pet-ai-model-tool${danger ? " pet-ui-icon-button--danger" : ""}" type="button" data-ai-model-action="${action}" ${identity} aria-label="${escapeHtml(`${label} ${row.label}`)}" title="${escapeHtml(label)}" ${disabled ? "disabled" : ""}>${renderAiSettingsIcon(icon)}</button>`;
		const reasoningControl = renderReasoningControl(row, identity);
		const reorderHandle = `<button class="pet-ui-icon-button pet-ai-model-reorder" type="button" data-ai-model-reorder-handle ${identity} data-position="${rowPosition}" aria-label="${escapeHtml(`拖动或使用方向键调整 ${row.label} 的顺序，第 ${rowPosition} 项，共 ${visible.length} 项`)}" title="${escapeHtml(sortingEnabled ? "拖动排序，或使用方向键移动" : "清除搜索和筛选后可调整顺序")}" draggable="${sortingEnabled}" ${sortingEnabled ? "" : "disabled tabindex=\"-1\""}>${renderAiSettingsIcon("GripVertical")}</button>`;
		return `<div class="pet-ai-model-row" data-ai-model-row data-enabled="${row.enabled}" data-pool-position="${rowPosition}" ${identity}>
			${reorderHandle}<div class="pet-ai-model-row__identity"><strong title="${escapeHtml(row.modelId)}">${escapeHtml(row.label)}</strong>${isDefault ? '<span class="pet-ai-model-row__default">新对话默认</span>' : ""}${row.label !== row.modelId ? `${separator}<span class="pet-ai-model-row__id">${escapeHtml(row.modelId)}</span>` : ""}${separator}<button class="pet-ui-link-action pet-ai-model-row__source" type="button" data-ai-configuration-edit="${escapeHtml(row.configurationId)}" data-ai-model-source="${escapeHtml(row.modelId)}" aria-label="${escapeHtml(`编辑服务商 ${row.connectionName}（${row.label}）`)}" title="编辑服务商的名称、API Key 和地址">${escapeHtml(row.connectionName)}${row.connectionName !== row.serviceName ? ` · ${escapeHtml(row.serviceName)}` : ""}</button></div>
			<div class="pet-ai-model-row__status"><span data-ai-model-status="${row.status}" role="status">${escapeHtml(row.statusLabel)}</span>${row.credentialLabel ? `<span${row.missingCredential ? ' class="pet-ai-model-row__missing-key"' : ""}>${escapeHtml(row.credentialLabel)}</span>` : ""}</div>
			<div class="pet-ai-model-row__actions">${reasoningControl}${tool("edit", "编辑", "Pencil")}${tool("test", row.enabled ? "测试" : "先启用模型后测试", "FlaskConical", testing || !row.enabled)}${tool("delete", "删除模型", "Trash2", false, true)}
				<button class="pet-ai-model-toggle" type="button" role="switch" aria-checked="${row.enabled}" aria-label="${escapeHtml(`${row.enabled ? "停用" : "启用"} ${row.label}`)}" title="${row.enabled ? "停用模型" : "启用模型"}" data-ai-model-action="toggle" ${identity}><span></span></button>
			</div>
		</div>`;
	}).join("") : renderAiModelEmpty(rows.length > 0);
	return `<section class="pet-ai-group pet-ai-model-group" data-ai-model-overview>
		<div class="pet-ai-group__header"><div class="pet-ai-model-heading"><h2>模型池 <span>${rows.length}</span></h2><p>新对话使用排在最前的可用模型</p></div></div>
		<div class="pet-ai-group__card pet-ai-model-card">
			<div class="pet-ai-model-toolbar"><label class="${PET_CONSOLE_UI_CLASSES.searchField} pet-ai-model-search">${renderPetUiSearchFieldIcon()}<input class="${PET_CONSOLE_UI_CLASSES.searchInput}" type="search" data-ai-model-search aria-label="搜索模型" placeholder="搜索模型" value="${escapeHtml(effective.query)}" /></label>
				${services.length > 1 ? renderFilter("service", "服务商", [{ value: "", label: "全部服务商" }, ...services], effective.service ?? "") : ""}
			</div><div class="pet-ai-model-list" data-ai-model-list aria-label="已添加模型" data-sorting-enabled="${sortingEnabled}">${list}</div><span class="pet-ai-model-reorder-announcement" data-ai-model-reorder-announcement aria-live="polite" aria-atomic="true"></span>
		</div>
	</section>`;
}

function renderReasoningControl(row: AiModelOverviewRow, identity: string): string {
	if (row.thinkingBudgetRange) {
		const { min, max, step = 1 } = row.thinkingBudgetRange;
		return `<label class="pet-ai-model-thinking pet-ai-model-thinking__budget" data-ai-model-thinking ${identity}>
			<span class="pet-ai-model-thinking__label">思考预算</span>
			<input class="${PET_CONSOLE_UI_CLASSES.textInput}" type="number" data-ai-model-budget min="${min}" max="${max}" step="${step}" value="${row.thinkingBudgetTokens ?? ""}" placeholder="自动" aria-label="${escapeHtml(`${row.label} 思考预算`)}" />
		</label>`;
	}
	const toggle = row.thinkingToggleOptions.length > 1;
	const options = toggle ? row.thinkingToggleOptions : row.thinkingOptions;
	const currentValue = (toggle ? row.thinkingToggle : row.thinkingIntensity) ?? "auto";
	const label = toggle ? "思考开关" : "思考强度";
	if (options.length <= 1) {
		return row.showAutomaticReasoning
			? '<span class="pet-ai-model-thinking__label">思考 · 自动</span>'
			: "";
	}
	const ariaLabel = `${row.label} ${label}`;
	return `<div class="pet-ai-model-thinking" data-ai-model-thinking ${identity}>
		<span class="pet-ai-model-thinking__label">${label}</span>
		<select hidden data-ai-model-thinking-select="${toggle ? "toggle" : "effort"}" aria-label="${escapeHtml(ariaLabel)}">
			${options.map(({ value, label }) => `<option value="${value}"${value === currentValue ? " selected" : ""}>${label}</option>`).join("")}
		</select>
		${renderSelectMenu({ options, currentValue, ariaLabel, menuAttribute: "data-ai-model-thinking-menu", className: "pet-ai-model-thinking-menu" })}
	</div>`;
}
