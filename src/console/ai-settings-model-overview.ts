import { Pencil, Ellipsis, FlaskConical, Info, Plus, Sparkles } from "lucide";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { getAiCredentialPolicyForSettings, getAiServicePreset } from "../ai/ai-service-preset-catalog";
import type { AiConnectionModel, AiModelSelection, AiModelThinkingIntensity, AiSettingsConfiguration } from "../ai/ai-settings-store";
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
	credentialLabel: string;
	missingCredential: boolean;
	status: "untested" | "success" | "failure" | "pending";
	statusLabel: string;
	canRemove: boolean;
	enabled: boolean;
	thinkingIntensity?: AiModelThinkingIntensity;
	canAdjustThinkingIntensity: boolean;
}

const AI_MODEL_THINKING_INTENSITY_OPTIONS: readonly { value: AiModelThinkingIntensity; label: string }[] = [
	{ value: "auto", label: "自动" },
	{ value: "off", label: "关闭" },
	{ value: "light", label: "轻" },
	{ value: "high", label: "高" },
	{ value: "max", label: "最大" },
];

export function supportsAiModelThinkingIntensity(
	configuration: AiSettingsConfiguration,
	model: AiConnectionModel,
): boolean {
	return configuration.servicePresetId === "deepseek"
		&& getAiServicePreset("deepseek").recommendedModelIds.includes(model.id)
		&& getAiConnectionApiFormat(configuration.providerId, model.id, model.apiFormat ?? configuration.apiFormat, model) === "openai-chat-completions";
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
				credentialLabel: required ? missing ? "待填写密钥" : "密钥已保存" : "无需密钥",
				missingCredential: missing,
				status,
				statusLabel: !model.enabled ? "已停用" : testing ? "测试中" : result ? result.ok ? "已验证" : "测试失败" : "未测试",
				canRemove: true,
				enabled: model.enabled,
				...(supportsAiModelThinkingIntensity(configuration, model)
					? { canAdjustThinkingIntensity: true, thinkingIntensity: model.thinkingIntensity ?? "auto" }
					: { canAdjustThinkingIntensity: false }),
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

export function renderAiSettingsIcon(name: "Pencil" | "Ellipsis" | "FlaskConical" | "Info" | "Plus" | "Sparkles"): string {
	const nodes = { Pencil, Ellipsis, FlaskConical, Info, Plus, Sparkles }[name];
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

export function renderAiModelOverview({ configurations, credentialStore, filters, pending, testing }: {
	configurations: readonly AiSettingsConfiguration[];
	credentialStore: AiCredentialStore;
	filters: AiModelOverviewFilters;
	pending: AiModelSelection | null;
	testing: boolean;
}): string {
	const rows = createAiModelOverviewRows(configurations, credentialStore, pending);
	const effective = normalizeAiModelOverviewFilters(configurations, filters);
	const visible = filterAiModelOverviewRows(rows, effective);
	const services = Array.from(new Map(rows.map((row) => [row.serviceKey, { value: row.serviceKey, label: row.serviceName }])).values());
	const list = visible.length ? visible.map((row) => {
		const identity = `data-configuration-id="${escapeHtml(row.configurationId)}" data-model-id="${escapeHtml(row.modelId)}"`;
		const tool = (action: string, label: string, icon: "Pencil" | "FlaskConical", disabled = false) => `<button class="pet-ui-icon-button pet-ai-model-tool" type="button" data-ai-model-action="${action}" ${identity} aria-label="${escapeHtml(`${label} ${row.label}`)}" title="${escapeHtml(label)}" ${disabled ? "disabled" : ""}>${renderAiSettingsIcon(icon)}</button>`;
		const thinkingIntensity = row.canAdjustThinkingIntensity ? `<div class="pet-ai-model-thinking" data-ai-model-thinking ${identity}><span class="pet-ai-model-thinking__label">思考强度</span>
			<select hidden data-ai-model-thinking-select aria-label="${escapeHtml(`${row.label} 思考强度`)}">${AI_MODEL_THINKING_INTENSITY_OPTIONS.map((option) => `<option value="${option.value}" ${option.value === row.thinkingIntensity ? "selected" : ""}>${option.label}</option>`).join("")}</select>
			${renderSelectMenu({ options: AI_MODEL_THINKING_INTENSITY_OPTIONS, currentValue: row.thinkingIntensity ?? "auto", ariaLabel: `${row.label} 思考强度`, menuAttribute: "data-ai-model-thinking-menu", className: "pet-ai-model-thinking-menu" })}</div>` : "";
		return `<div class="pet-ai-model-row" data-ai-model-row data-enabled="${row.enabled}" ${identity}>
			<div class="pet-ai-model-row__identity"><strong title="${escapeHtml(row.modelId)}">${escapeHtml(row.label)}</strong>${row.label !== row.modelId ? `<span class="pet-ai-model-row__id">${escapeHtml(row.modelId)}</span>` : ""}<button class="pet-ui-link-action pet-ai-model-row__source" type="button" data-ai-configuration-edit="${escapeHtml(row.configurationId)}" data-ai-model-source="${escapeHtml(row.modelId)}" aria-label="${escapeHtml(`编辑服务商 ${row.connectionName}（${row.label}）`)}" title="编辑服务商的名称、API Key 和地址">${escapeHtml(row.connectionName)}${row.connectionName !== row.serviceName ? ` · ${escapeHtml(row.serviceName)}` : ""}</button></div>
			<div class="pet-ai-model-row__status"><span data-ai-model-status="${row.status}" role="status">${escapeHtml(row.statusLabel)}</span><span${row.missingCredential ? ' class="pet-ai-model-row__missing-key"' : ""}>${escapeHtml(row.credentialLabel)}</span></div>
			<div class="pet-ai-model-row__actions">${thinkingIntensity}<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-model-action="chat" ${identity} ${row.missingCredential || !row.enabled ? "disabled" : ""} title="${!row.enabled ? "先启用模型" : row.missingCredential ? "请编辑模型填写密钥" : "开始聊天"}">开始聊天</button>${tool("test", row.enabled ? "测试" : "先启用模型后测试", "FlaskConical", testing || !row.enabled)}${tool("edit", "编辑", "Pencil")}
				<button class="pet-ai-model-toggle" type="button" role="switch" aria-checked="${row.enabled}" aria-label="${escapeHtml(`${row.enabled ? "停用" : "启用"} ${row.label}`)}" title="${row.enabled ? "停用模型" : "启用模型"}" data-ai-model-action="toggle" ${identity}><span></span></button>
				<div class="pet-ai-model-more"><button class="pet-ui-icon-button pet-ai-model-tool" type="button" data-ai-model-more ${identity} aria-label="${escapeHtml(`更多操作 ${row.label}`)}" title="更多操作" aria-haspopup="menu" aria-expanded="false">${renderAiSettingsIcon("Ellipsis")}</button><div class="${PET_CONSOLE_UI_CLASSES.menu} pet-ai-model-more__menu" role="menu" hidden><button class="${PET_CONSOLE_UI_CLASSES.menuItem} pet-ui-menu__item--danger" role="menuitem" type="button" data-ai-model-action="delete" ${identity}>删除模型</button></div></div>
			</div>
		</div>`;
	}).join("") : renderAiModelEmpty(rows.length > 0);
	return `<section class="pet-ai-group pet-ai-model-group" data-ai-model-overview>
		<div class="pet-ai-group__header"><h2>模型池 <span>${rows.length}</span></h2></div>
		<div class="pet-ai-group__card pet-ai-model-card">
			<div class="pet-ai-model-toolbar"><label class="${PET_CONSOLE_UI_CLASSES.searchField} pet-ai-model-search">${renderPetUiSearchFieldIcon()}<input class="${PET_CONSOLE_UI_CLASSES.searchInput}" type="search" data-ai-model-search aria-label="搜索模型" placeholder="搜索模型" value="${escapeHtml(effective.query)}" /></label>
				${services.length > 1 ? renderFilter("service", "供应商", [{ value: "", label: "全部供应商" }, ...services], effective.service ?? "") : ""}
			</div><div class="pet-ai-model-list" data-ai-model-list aria-label="已添加模型">${list}</div>
		</div>
	</section>`;
}
