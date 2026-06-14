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
