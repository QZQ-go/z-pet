import type { AiCredentialStore } from "../ai/ai-credential-store";
import { listAiProviders } from "../ai/ai-provider-registry";
import type { AiSettingsConfiguration } from "../ai/ai-settings-store";
import {
	formatAiBasicEmotionFeedbackCapability,
	getAiConnectionModelMetadata,
	getAiServiceName,
	getAiSettingsModelRoute,
	getServicePresetForSettings,
} from "./ai-settings-render-utils";
import { renderDefaultModelSelectMenu, type AiDefaultModelOptionGroup } from "./ai-settings-model-selector";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export type AiConfigurationCardGroup = {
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

export function groupAiConfigurations(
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

export function renderAiConfigurationCard({
	group,
	activeConfigurationId,
	isTestingAiConnection,
	aiCredentialStore,
	openMenuId,
}: {
	group: AiConfigurationCardGroup;
	activeConfigurationId: string | null;
	isTestingAiConnection: boolean;
	aiCredentialStore: AiCredentialStore;
	openMenuId: string | null;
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
	const isMenuOpen = openMenuId === configuration.id;
	const menuId = `ai-configuration-menu-${escapedConfigurationId}`;
	const needsCredential = servicePreset.credentialPolicy === "required" && credentialStatus !== "configured";
	const credentialLabel = servicePreset.credentialPolicy === "none"
		? "无需密钥"
		: credentialStatus === "configured" ? "密钥已保存"
		: servicePreset.credentialPolicy === "optional" ? "密钥可选" : "待填写密钥";
	const presetName = servicePreset.displayName || providerName;
	const overviewLabel = [presetName === group.serviceName ? "" : presetName, credentialLabel].filter(Boolean).join(" · ");

	return `
		<div class="pet-ai-config-card-set">
			<div class="pet-ai-config-card" data-ai-configuration-card="${escapedConfigurationId}" data-ai-configuration-group="${escapedGroupKey}" data-ai-configuration-active="${isActive ? "true" : "false"}">
			<div class="pet-ai-config-card__main">
				<div class="pet-ai-config-card__title-row">
					<span class="pet-ai-provider-mark" aria-hidden="true">${escapeHtml(group.serviceName.slice(0, 1).toUpperCase())}</span>
					<div class="pet-ai-config-card__title">
						<h3 title="${escapedServiceName}">${escapedServiceName}</h3>
						<p class="pet-ai-config-card__summary" data-ai-credential-missing="${needsCredential}">${escapeHtml(overviewLabel)}</p>
					</div>
				</div>
			</div>
			<div class="pet-ai-config-card__model">
				<div class="pet-ai-config-card__model-heading"><span>默认模型</span><button type="button" data-ai-configuration-add-model="${escapedConfigurationId}" aria-label="管理 ${escapedServiceName} 的模型">${modelIds.length} 个模型</button></div>
				<div class="pet-ai-config-mini-field">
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
				</div>
			</div>
			<div class="pet-ai-config-card__actions">
				${isActive
					? '<span class="pet-ai-config-active-label">使用中</span>'
					: `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-activate="${escapedConfigurationId}">使用</button>`}
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-edit="${escapedConfigurationId}" aria-label="编辑 ${escapedServiceName}">编辑</button>
				<span class="pet-ai-config-menu-wrap">
					<button
						class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-ai-config-menu-trigger"
						type="button"
						data-ai-configuration-menu-trigger="${escapedConfigurationId}"
						aria-haspopup="menu"
						aria-controls="${menuId}"
						aria-expanded="${isMenuOpen ? "true" : "false"}"
						aria-label="${escapedServiceName} 更多操作"
					>⋯</button>
					<div
						class="${PET_CONSOLE_UI_CLASSES.menu} pet-ai-config-menu"
						id="${menuId}"
						data-ai-configuration-menu="${escapedConfigurationId}"
						role="menu"
						${isMenuOpen ? "" : "hidden"}
					>
						<button class="pet-context-menu__action" type="button" role="menuitem" data-ai-configuration-overview="${escapedConfigurationId}">查看概览</button>
						<button class="pet-context-menu__action" type="button" role="menuitem" data-ai-configuration-test="${escapedConfigurationId}" ${isTestingAiConnection ? "disabled" : ""}>${isTestingAiConnection ? "测试中…" : "测试连接"}</button>
						${isActive ? `<button class="pet-context-menu__action" type="button" role="menuitem" data-ai-configuration-deactivate="${escapedConfigurationId}">停止使用</button>` : ""}
						<button class="pet-context-menu__action" type="button" role="menuitem" data-destructive="true" data-ai-configuration-delete="${escapedConfigurationId}">删除</button>
					</div>
				</span>
			</div>
			</div>
		</div>
	`.trim();
}

function formatAiConfigurationOverviewRows({
	configuration,
	activeConfigurationId,
	aiCredentialStore,
}: {
	configuration: AiSettingsConfiguration;
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
}): Array<[string, string]> {
	const provider = listAiProviders().find(
		(candidate) => candidate.id === configuration.providerId,
	);
	const servicePreset = getServicePresetForSettings(configuration);
	const serviceName = getAiServiceName(
		configuration.providerId,
		configuration.servicePresetId,
		configuration.serviceName,
	);
	const modelIds = configuration.modelIds.length > 0
		? configuration.modelIds
		: [configuration.modelId];
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		configuration.credentialRef,
		configuration.providerId,
	).status;
	const route = getAiSettingsModelRoute(configuration);
	const model = getAiConnectionModelMetadata(configuration.models, configuration.modelId);

	return [
		["连接名称", serviceName],
		["服务商", servicePreset.displayName || provider?.displayName || configuration.providerId],
		["使用状态", configuration.id === activeConfigurationId ? "使用中" : "未使用"],
		["凭据状态", servicePreset.credentialPolicy === "none" ? "无需密钥" : credentialStatus === "configured" ? "密钥已保存" : servicePreset.credentialPolicy === "optional" ? "密钥可选" : "待填写密钥"],
		["默认模型", model?.displayName ?? configuration.modelId],
		["模型数量", `${modelIds.length} 个模型`],
		["基础表情反馈", formatAiBasicEmotionFeedbackCapability()],
		["结构化动作建议", route.toolCalls ? "当前路线支持" : "当前路线不支持"],
	];
}

export function renderAiConfigurationOverviewDialog({
	configurationId,
	aiConfigurations,
	activeConfigurationId,
	aiCredentialStore,
}: {
	configurationId: string | null;
	aiConfigurations: readonly AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
}): string {
	if (!configurationId) {
		return "";
	}

	const configuration = aiConfigurations.find(
		(candidate) => candidate.id === configurationId,
	);

	if (!configuration) {
		return "";
	}

	const serviceName = getAiServiceName(
		configuration.providerId,
		configuration.servicePresetId,
		configuration.serviceName,
	);
	const rows = formatAiConfigurationOverviewRows({
		configuration,
		activeConfigurationId,
		aiCredentialStore,
	});

	return `
		<div class="pet-ui-modal pet-ai-overview-modal" data-ai-configuration-overview-modal>
			<div class="pet-ui-modal__scrim pet-ai-overview-modal__scrim" data-ai-configuration-overview-close></div>
			<div class="pet-ui-dialog pet-ai-overview-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-configuration-overview-title" tabindex="-1">
				<div class="pet-ui-dialog__header">
					<div class="pet-ui-dialog__copy">
						<p class="pet-ui-dialog__eyebrow">AI 连接概览</p>
						<h3 id="ai-configuration-overview-title">${escapeHtml(serviceName)}</h3>
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-overview-close>关闭</button>
				</div>
				<div class="pet-ui-dialog__body">
					<dl class="pet-ai-overview-list">
						${rows
							.map(([label, value]) => `
								<div>
									<dt>${escapeHtml(label)}</dt>
									<dd>${escapeHtml(value)}</dd>
								</div>
							`.trim())
							.join("")}
					</dl>
				</div>
			</div>
		</div>
	`.trim();
}
