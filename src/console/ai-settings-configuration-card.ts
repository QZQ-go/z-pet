import type { AiCredentialStore } from "../ai/ai-credential-store";
import { listAiProviders } from "../ai/ai-provider-registry";
import type { AiSettingsConfiguration } from "../ai/ai-settings-store";
import { resolveAiServicePresetCredentialPolicy } from "../ai/ai-service-preset-catalog";
import {
	getAiServiceName,
	getServicePresetForSettings,
} from "./ai-settings-render-utils";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export type AiConfigurationCardGroup = {
	key: string;
	serviceName: string;
	configurations: AiSettingsConfiguration[];
};

export function groupAiConfigurations(
	configurations: AiSettingsConfiguration[],
): AiConfigurationCardGroup[] {
	return configurations.map((configuration) => ({
		key: configuration.id,
		serviceName: getConfigurationDisplayName(configuration, configurations),
		configurations: [configuration],
	}));
}

function getConfigurationDisplayName(
	configuration: AiSettingsConfiguration,
	configurations: readonly AiSettingsConfiguration[],
): string {
	const serviceName = getAiServiceName(configuration.providerId, configuration.servicePresetId, configuration.serviceName);
	const sameNames = configurations.filter((candidate) =>
		getAiServiceName(candidate.providerId, candidate.servicePresetId, candidate.serviceName) === serviceName,
	);
	return sameNames.length > 1
		? `${serviceName} · 账号 ${sameNames.findIndex((candidate) => candidate.id === configuration.id) + 1}`
		: serviceName;
}

function getAddedModels(configuration: AiSettingsConfiguration) {
	return configuration.models.filter((model) => model.added ?? model.enabled);
}

/**
 * ZP-2026-0182：服务商行唯一的状态提示——只有认证策略要求 API Key 且本机缺少时
 * 才需要用户处理。无需 Key 或 Key 可选的服务不提示缺失；自定义服务按连接级
 * 认证模式覆盖（ZP-2026-0087）。
 */
export function isAiConfigurationApiKeyMissing(
	configuration: AiSettingsConfiguration,
	aiCredentialStore: AiCredentialStore,
): boolean {
	const credentialPolicy = resolveAiServicePresetCredentialPolicy(
		getServicePresetForSettings(configuration),
		configuration.authPolicy,
	);
	return credentialPolicy === "required"
		&& aiCredentialStore.getCredentialStatus(configuration.credentialRef, configuration.providerId).status !== "configured";
}

/**
 * ZP-2026-0182：「管理服务商」窗口的逐配置紧凑行。窗口只维护服务商配置，
 * 逐模型查看、测试与操作由模型池承担；行上只保留编辑和删除两个动作。
 */
export function renderAiConfigurationCard({
	group,
	aiCredentialStore,
}: {
	group: AiConfigurationCardGroup;
	aiCredentialStore: AiCredentialStore;
}): string {
	const configuration = group.configurations[0];
	const escapedConfigurationId = escapeHtml(configuration.id);
	const escapedGroupKey = escapeHtml(group.key);
	const escapedServiceName = escapeHtml(group.serviceName);
	// 模型数按已添加成员统计，包含已停用模型。
	const modelCount = getAddedModels(configuration).length;
	const missingApiKey = isAiConfigurationApiKeyMissing(configuration, aiCredentialStore);

	return `
		<div class="pet-ai-service-row" data-ai-configuration-card="${escapedConfigurationId}" data-ai-configuration-group="${escapedGroupKey}">
			<div class="pet-ai-service-row__summary">
				<h3 class="pet-ai-service-row__name" title="${escapedServiceName}">${escapedServiceName}</h3>
				<span class="pet-ai-service-row__count" data-ai-configuration-model-count>${modelCount} 个模型</span>
				${missingApiKey ? `<span class="pet-ai-service-row__key-hint" data-ai-configuration-key-hint data-ai-credential-missing="true" role="status">待填写 API Key</span>` : ""}
			</div>
			<div class="pet-ai-service-row__actions">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-configuration-edit="${escapedConfigurationId}" data-ai-service-edit aria-label="编辑服务商 ${escapedServiceName}">编辑</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostDanger} pet-ui-button--compact" type="button" data-destructive="true" data-ai-configuration-delete="${escapedConfigurationId}" aria-label="删除服务商 ${escapedServiceName}">删除服务商</button>
			</div>
		</div>
	`.trim();
}

/**
 * 删除连接确认框默认勾选清理本机 Key；仍有同 provider 配置时保留
 * 旧版共享 Key，最后一个账号删除时才一并清理。
 */
export function renderAiConfigurationDeleteDialog({
	configurationId,
	aiConfigurations,
	aiCredentialStore,
}: {
	configurationId: string | null;
	aiConfigurations: readonly AiSettingsConfiguration[];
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

	const serviceName = getConfigurationDisplayName(configuration, aiConfigurations);
	const models = getAddedModels(configuration);
	const modelSummary = models.map((model) => model.displayName ?? model.id).join("、");
	const provider = listAiProviders().find(
		(candidate) => candidate.id === configuration.providerId,
	);
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		configuration.credentialRef,
		configuration.providerId,
	).status;
	const hasStoredCredential = credentialStatus === "configured";
	const hasOtherProviderConfigurations = aiConfigurations.some((candidate) =>
		candidate.id !== configuration.id && candidate.providerId === configuration.providerId,
	);
	const providerName = provider?.displayName ?? configuration.providerId;
	const escapedConfigurationId = escapeHtml(configuration.id);
	const escapedServiceName = escapeHtml(serviceName);

	return `
		<div class="pet-ui-modal pet-ai-service-delete-modal" data-ai-configuration-delete-modal>
			<div class="pet-ui-modal__scrim pet-ai-service-delete-modal__scrim" data-ai-configuration-delete-cancel></div>
			<div class="pet-ui-dialog pet-ai-service-delete-dialog" data-ai-configuration-delete-dialog role="dialog" aria-modal="true" aria-labelledby="ai-configuration-delete-title" tabindex="-1">
				<div class="pet-ui-dialog__header">
					<div class="pet-ui-dialog__copy">
						<p class="pet-ui-dialog__eyebrow">删除服务商</p>
						<h3 id="ai-configuration-delete-title">删除「${escapedServiceName}」？</h3>
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-delete-cancel>取消</button>
				</div>
				<div class="pet-ui-dialog__body">
					<p>此操作会从本机移除「${escapedServiceName}」的服务商配置（${escapeHtml(providerName)}）。</p>
					<p data-ai-configuration-delete-models>${models.length > 0 ? `同时删除该服务商下的 ${models.length} 个模型：${escapeHtml(modelSummary)}。` : "该服务商当前有 0 个模型（暂无模型）。"}其他服务商配置和聊天历史保留。</p>
					${
						hasStoredCredential
							? `
						<label class="pet-ai-config-delete-credential-option">
							<input type="checkbox" data-ai-configuration-delete-credential checked />
							<span>同时删除本机保存的 API Key${hasOtherProviderConfigurations ? "（仅此账号的独立 Key）" : "（含该服务商的旧版共享 Key）"}</span>
						</label>
						<p class="pet-ai-config-delete-credential-note" data-ai-configuration-delete-note>${hasOtherProviderConfigurations ? "其他账号的独立 Key 和可能仍在使用的旧版共享 Key 会保留；最后一个同服务商账号删除时，才可一并清理旧版共享 Key。" : "这是该服务商的最后一个账号，勾选后会一并清理旧版共享 Key。"}不勾选时，本机凭据文件中的 Key 会保留。</p>
						`
							: `<p>该服务商没有已保存的本机 API Key。</p>`
					}
				</div>
				<div class="pet-ai-config-delete-actions">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-delete-cancel>取消</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-ai-configuration-delete-confirm="${escapedConfigurationId}">确认删除</button>
				</div>
			</div>
		</div>
	`.trim();
}
