import { Search, Pencil, Trash2, FlaskConical } from "lucide";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { describeAiConnectionTestRisk } from "../ai/ai-connection-test-semantics";
import { getAiCredentialPolicyForSettings, getAiServicePreset } from "../ai/ai-service-preset-catalog";
import type { AiConnectionModel, AiModelSelection, AiSettingsConfiguration } from "../ai/ai-settings-store";
import { getAiProviderDisplayName } from "./ai-settings-render-utils";
import { escapeHtml } from "./rendering";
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
}

export function getEnabledAiConfigurationModels(configuration: AiSettingsConfiguration): AiConnectionModel[] {
	const models = configuration.models.filter((model) => model.enabled);
	return configuration.models.length ? models : configuration.modelIds.map((id) => ({ id, enabled: true, source: "legacy" }));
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

export function createAiModelOverviewRows(
	configurations: readonly AiSettingsConfiguration[],
	credentialStore: AiCredentialStore,
	pending: AiModelSelection | null = null,
): AiModelOverviewRow[] {
	return configurations.flatMap((configuration) => {
		const service = getAiModelOverviewService(configuration);
		const models = getEnabledAiConfigurationModels(configuration);
		const required = getAiCredentialPolicyForSettings(configuration) === "required";
		const missing = required && credentialStore.getCredentialStatus(configuration.credentialRef, configuration.providerId).status === "missing";
		return models.map((model) => {
			const testing = pending?.configurationId === configuration.id && pending.modelId === model.id;
			const result = configuration.connectionTest?.modelId === model.id ? configuration.connectionTest : undefined;
			const status = testing ? "pending" : result ? result.ok ? "success" : "failure" : "untested";
			return {
				configurationId: configuration.id, modelId: model.id,
				key: JSON.stringify([configuration.id, model.id]),
				label: model.displayName?.trim() || model.id,
				connectionName: configuration.serviceName?.trim() || service.name,
				serviceKey: service.key, serviceName: service.name,
				credentialLabel: required ? missing ? "待填写密钥" : "密钥已保存" : "无需密钥",
				missingCredential: missing,
				status,
				statusLabel: testing ? "测试中" : result ? result.ok ? "已验证" : "测试失败" : "未测试",
				canRemove: models.length > 1,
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

function renderModelIcon(name: "Search" | "Pencil" | "Trash2" | "FlaskConical"): string {
	const nodes = { Search, Pencil, Trash2, FlaskConical }[name];
	return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${nodes.map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).map(([key, value]) => `${key}="${escapeHtml(String(value))}"`).join(" ")} />`).join("")}</svg>`;
}

function renderFilter(name: string, label: string, options: readonly { value: string; label: string }[], value: string): string {
	return `<div class="pet-ai-model-filter">
		<select hidden data-ai-model-filter="${name}" aria-label="${label}">${options.map((option) => `<option value="${escapeHtml(option.value)}" ${option.value === value ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}</select>
		${renderSelectMenu({ options, currentValue: value, ariaLabel: label, menuAttribute: `data-ai-model-filter-menu="${name}"` })}
	</div>`;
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
	const services = Array.from(new Map(configurations.map((configuration) => {
		const service = getAiModelOverviewService(configuration);
		return [service.key, { value: service.key, label: service.name }];
	})).values());
	const connections = configurations.map((configuration) => ({ value: configuration.id, label: configuration.serviceName?.trim() || getAiModelOverviewService(configuration).name }));
	const add = effective.configurationId
		? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-model-add data-configuration-id="${escapeHtml(effective.configurationId)}">添加模型</button>`
		: configurations.length === 0
			? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-settings-form-open="create">添加连接</button>`
			: `<div class="pet-ai-model-add">
				<select hidden data-ai-model-add-select><option value="">添加模型</option>${connections.map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("")}</select>
				${renderSelectMenu({ options: [{ value: "", label: "添加模型" }, ...connections], currentValue: "", ariaLabel: "添加模型到连接", menuAttribute: "data-ai-model-add-menu" })}
				${connections.map((option) => `<button hidden type="button" data-ai-model-add data-configuration-id="${escapeHtml(option.value)}"></button>`).join("")}
			</div>`;
	const list = visible.length ? visible.map((row) => {
		const identity = `data-configuration-id="${escapeHtml(row.configurationId)}" data-model-id="${escapeHtml(row.modelId)}"`;
		const tool = (action: string, label: string, icon: "Pencil" | "Trash2" | "FlaskConical", disabled = false) => `<button class="pet-ui-icon-button${action === "remove" ? " pet-ui-icon-button--danger" : ""} pet-ai-model-tool" type="button" data-ai-model-action="${action}" ${identity} aria-label="${escapeHtml(`${label} ${row.label}`)}" title="${escapeHtml(disabled && action === "remove" ? "至少保留一个模型" : label)}" ${disabled ? "disabled" : ""}>${renderModelIcon(icon)}</button>`;
		return `<div class="pet-ai-model-row" data-ai-model-row ${identity}>
			<div class="pet-ai-model-row__identity"><strong title="${escapeHtml(row.modelId)}">${escapeHtml(row.label)}</strong>${row.label !== row.modelId ? `<span class="pet-ai-model-row__id">${escapeHtml(row.modelId)}</span>` : ""}<span class="pet-ai-model-row__source">${escapeHtml(row.connectionName)}${row.connectionName !== row.serviceName ? ` · ${escapeHtml(row.serviceName)}` : ""}</span></div>
			<div class="pet-ai-model-row__status"><span data-ai-model-status="${row.status}" role="status">${escapeHtml(row.statusLabel)}</span><span${row.missingCredential ? ' class="pet-ai-model-row__missing-key"' : ""}>${escapeHtml(row.credentialLabel)}</span></div>
			<div class="pet-ai-model-row__actions"><button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-model-action="chat" ${identity} ${row.missingCredential ? "disabled" : ""} title="${row.missingCredential ? "请先在连接页填写密钥" : "开始聊天"}">开始聊天</button>${tool("test", "测试", "FlaskConical", testing)}${tool("edit", "编辑", "Pencil")}${tool("remove", "移除", "Trash2", !row.canRemove)}</div>
		</div>`;
	}).join("") : `<div class="pet-ui-empty pet-ai-model-empty" data-ai-model-empty><p><strong>${rows.length ? "没有匹配的模型" : "尚未添加模型"}</strong></p>${rows.length ? '<button class="pet-ui-button pet-ui-button--ghost" type="button" data-ai-model-clear-filters>清除筛选</button>' : ""}</div>`;
	return `<div class="pet-ai-model-workspace" data-ai-model-overview>
		<div class="pet-ai-model-toolbar"><label class="pet-ai-model-search">${renderModelIcon("Search")}<input class="${PET_CONSOLE_UI_CLASSES.textInput}" type="search" data-ai-model-search aria-label="搜索模型" placeholder="搜索模型" value="${escapeHtml(effective.query)}" /></label>
			${renderFilter("service", "供应商", [{ value: "", label: "全部供应商" }, ...services], effective.service ?? "")}
			${configurations.length > 1 || effective.configurationId ? renderFilter("connection", "连接", [{ value: "", label: "全部连接" }, ...connections], effective.configurationId ?? "") : ""}${add}
		</div><div class="pet-ai-model-list" data-ai-model-list aria-label="已添加模型">${list}</div>
		<p class="pet-ai-model-test-risk">${escapeHtml(describeAiConnectionTestRisk().summary)}</p>
	</div>`;
}
