import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiAuthStatusValue } from "../ai/ai-auth-status";
import {
	describeAiConnectionTestRisk,
	formatAiConnectionRepairTargetLabel,
	resolveAiConnectionFailureRecovery,
	resolveAiConnectionVerification,
	type AiConnectionRepairTarget,
} from "../ai/ai-connection-test-semantics";
import { listAiProviders } from "../ai/ai-provider-registry";
import type { AiSettingsConfiguration } from "../ai/ai-settings-store";
import { resolveAiServicePresetCredentialPolicy } from "../ai/ai-service-preset-catalog";
import { getAiZhipuEndpointMismatch } from "../ai/ai-zhipu-route";
import {
	formatAiBasicEmotionFeedbackCapability,
	formatAiModelLastSeenLabel,
	getAiConnectionModelMetadata,
	getAiServiceName,
	getAiSettingsModelRoute,
	getServicePresetForSettings,
} from "./ai-settings-render-utils";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export type AiConfigurationCardGroup = {
	key: string;
	serviceName: string;
	configurations: AiSettingsConfiguration[];
};

/** ZP-2026-0091：修复动作聚焦到的表单位置；"summary" 表示无单一可修正字段。 */
export type AiConnectionRepairField = "credential" | "baseURL" | "modelId" | "api-format" | "summary";

function mapAiRepairTargetToFormField(target: AiConnectionRepairTarget): AiConnectionRepairField {
	if (target === "api-key") {
		return "credential";
	}
	if (target === "base-url") {
		return "baseURL";
	}
	if (target === "model") {
		return "modelId";
	}
	if (target === "api-format") {
		return "api-format";
	}
	return "summary";
}

export type AiConnectionRepairAction = {
	field: AiConnectionRepairField;
	label: string;
	/** 就地提示行；文案来自 0089 / 0090 的脱敏契约，不在此复制状态分类。 */
	message: string;
	/** 是否在卡片上渲染提示行：地址错配与最近失败需要解释，缺 Key 由摘要行与主动作表达。 */
	showHint: boolean;
};

/**
 * ZP-2026-0091：把连接的当前状态映射为“下一步该做什么”。
 * 状态本身仍由 `resolveAiConnectionVerification`（ZP-2026-0089）与
 * `getAiZhipuEndpointMismatch`（ZP-2026-0090）裁决；这里只决定卡片动作与提示行。
 */
export function resolveAiConnectionCardRepair({
	configuration,
	credentialStatus,
}: {
	configuration: AiSettingsConfiguration;
	credentialStatus: "configured" | "missing";
}): AiConnectionRepairAction | null {
	const verification = resolveAiConnectionVerification({
		configuration,
		credentialStatus,
	});

	const routeMismatch = getAiZhipuEndpointMismatch({
		servicePresetId: configuration.servicePresetId,
		baseURL: configuration.baseURL,
	});
	if (routeMismatch) {
		return {
			field: "baseURL",
			label: "修复地址",
			message: `地址错误：${routeMismatch.message}`,
			showHint: true,
		};
	}

	if (verification.status === "saved") {
		return {
			field: "credential",
			label: "填写 API Key",
			message: verification.message,
			showHint: false,
		};
	}

	if (verification.status === "recent-failure") {
		const recovery = resolveAiConnectionFailureRecovery({
			errorKind: verification.connectionTest?.errorKind,
		});
		return {
			field: mapAiRepairTargetToFormField(recovery.primaryTarget),
			label: "修复连接",
			message: `修复方向：${formatAiConnectionRepairTargetLabel(recovery.primaryTarget)} · ${recovery.message}`,
			showHint: true,
		};
	}

	return null;
}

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
 * ZP-2026-0089：连接卡片的测试状态行消费统一 verification 契约，
 * 区分“已保存（待补 Key）/ 未验证 / 已验证 / 最近测试失败 / 凭据不可读”。
 * credentialStatus 来自同步凭据存在性检查；异步读取失败（凭据不可读）由
 * readiness / 诊断层表达。
 */
function formatConnectionTest(
	configuration: AiSettingsConfiguration,
	credentialStatus: "configured" | "missing",
) {
	const verification = resolveAiConnectionVerification({
		configuration,
		credentialStatus,
	});
	const result = verification.connectionTest;
	if (!result) {
		return {
			label: verification.label,
			detail: verification.message,
			status: "untested",
			model: "",
			time: "",
			testedAt: "",
		};
	}
	const model = getAiConnectionModelMetadata(configuration.models, result.modelId);
	const testedAt = new Date(result.testedAt).toLocaleString("zh-CN", {
		month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
	});
	return {
		label: verification.label,
		detail: `${model?.displayName ?? result.modelId} · ${testedAt}`,
		status: verification.status === "verified" ? "success"
			: verification.status === "recent-failure" ? "failure" : "untested",
		model: model?.displayName ?? result.modelId,
		time: testedAt,
		testedAt: result.testedAt,
	};
}

export function renderAiConfigurationCard({
	group,
	isTestingAiConnection,
	aiCredentialStore,
	openMenuId,
	aiAuthStatus,
}: {
	group: AiConfigurationCardGroup;
	isTestingAiConnection: boolean;
	aiCredentialStore: AiCredentialStore;
	openMenuId: string | null;
	aiAuthStatus?: AiAuthStatusValue;
}): string {
	const configuration = group.configurations[0];
	const provider = listAiProviders().find(
		(candidate) => candidate.id === configuration.providerId,
	);
	const servicePreset = getServicePresetForSettings(configuration);
	const providerName = provider?.displayName ?? configuration.providerId;
	const escapedConfigurationId = escapeHtml(configuration.id);
	const escapedGroupKey = escapeHtml(group.key);
	const escapedServiceName = escapeHtml(group.serviceName);
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		configuration.credentialRef,
		configuration.providerId,
	).status;
	const models = getAddedModels(configuration);
	const hasEnabledModels = models.some((model) => model.enabled);
	const unavailableModelHint = models.length > 0 ? "先启用模型" : "先添加模型";
	const modelSummary = models.map((model) => model.displayName ?? model.id).join("、") || "暂无模型";
	const connectionTest = formatConnectionTest(configuration, credentialStatus);
	const isMenuOpen = openMenuId === configuration.id;
	const menuId = `ai-configuration-menu-${escapedConfigurationId}`;
	// ZP-2026-0087：自定义服务按连接级认证模式覆盖显示凭据状态。
	const credentialPolicy = resolveAiServicePresetCredentialPolicy(
		servicePreset,
		configuration.authPolicy,
	);
	const needsCredential = credentialPolicy === "required" && credentialStatus !== "configured";
	const credentialLabel = credentialPolicy === "none"
		? "无需密钥"
		: credentialStatus === "configured" ? "密钥已保存"
		: credentialPolicy === "optional" ? "密钥可选" : "待填写密钥";
	const presetName = servicePreset.displayName || providerName;
	const overviewLabel = [presetName === group.serviceName ? "" : presetName, credentialLabel].filter(Boolean).join(" · ");
	const authStatusLabel = aiAuthStatus === "configured" ? "认证已配置" : aiAuthStatus === "missing" ? "认证缺失" : aiAuthStatus === "unavailable" ? "认证状态不可用" : "未检查认证";
	// ZP-2026-0091：状态驱动的“下一步”动作——可聊天走开始聊天，可修正状态走修复连接。
	const repair = resolveAiConnectionCardRepair({ configuration, credentialStatus });
	const primaryAction = repair
		? `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-configuration-repair="${escapedConfigurationId}" data-ai-configuration-repair-field="${repair.field}" aria-label="修复 ${escapedServiceName}">${escapeHtml(repair.label)}</button>`
		: `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-configuration-chat="${escapedConfigurationId}" aria-label="用 ${escapedServiceName} 开始聊天" ${hasEnabledModels ? "" : `disabled title="${unavailableModelHint}"`}>开始聊天</button>`;
	const issueRow = repair?.showHint
		? `<p class="pet-ai-config-card__issue"${repair.field === "baseURL" ? ' data-ai-connection-address-error="true"' : ""} data-ai-connection-repair-hint title="${escapeHtml(repair.message)}">${escapeHtml(repair.message)}</p>`
		: "";

	return `
		<div class="pet-ai-config-card-set">
			<div class="pet-ai-config-card" data-ai-configuration-card="${escapedConfigurationId}" data-ai-configuration-group="${escapedGroupKey}">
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
				<div class="pet-ai-config-card__model-heading"><span>${models.length} 个模型</span><button class="pet-ui-link-action" type="button" data-ai-configuration-add-model="${escapedConfigurationId}" aria-label="管理 ${escapedServiceName} 的模型">管理模型</button></div>
				<p class="pet-ai-config-card__model-summary" title="${escapeHtml(modelSummary)}">${escapeHtml(modelSummary)}</p>
				<p class="pet-ai-config-card__test" data-ai-connection-test-status="${connectionTest.status}" role="status" title="${escapeHtml(connectionTest.detail)}"><span class="pet-ai-config-card__test-label">${escapeHtml(connectionTest.label)}</span>${connectionTest.model ? `<span class="pet-ai-config-card__test-model">${escapeHtml(connectionTest.model)}</span><time datetime="${escapeHtml(connectionTest.testedAt)}">${escapeHtml(connectionTest.time)}</time>` : ""}</p>
				<p class="pet-ai-config-card__auth-status" data-ai-auth-status="${aiAuthStatus ?? "unknown"}" role="status">${escapeHtml(authStatusLabel)}</p>
				${issueRow}
			</div>
			<div class="pet-ai-config-card__actions">
				${primaryAction}
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-configuration-test="${escapedConfigurationId}" title="${escapeHtml(hasEnabledModels ? describeAiConnectionTestRisk().summary : `${unavailableModelHint}后测试`)}" ${isTestingAiConnection || !hasEnabledModels ? "disabled" : ""}>测试</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-configuration-auth-status="${escapedConfigurationId}" title="只检查认证配置状态，不发送模型请求">检查认证</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-ai-configuration-edit="${escapedConfigurationId}" data-ai-service-edit aria-label="编辑服务商 ${escapedServiceName}">编辑服务商</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostDanger} pet-ui-button--compact" type="button" data-destructive="true" data-ai-configuration-delete="${escapedConfigurationId}" aria-label="删除服务商 ${escapedServiceName}">删除服务商</button>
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
						${repair ? `<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" data-ai-configuration-chat="${escapedConfigurationId}" ${hasEnabledModels ? "" : `disabled title="${unavailableModelHint}"`}>开始聊天</button>` : ""}
						<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" data-ai-configuration-overview="${escapedConfigurationId}">查看概览</button>
					</div>
				</span>
			</div>
			</div>
		</div>
	`.trim();
}

function formatAiConfigurationOverviewRows({
	configuration,
	aiCredentialStore,
}: {
	configuration: AiSettingsConfiguration;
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
	const models = getAddedModels(configuration);
	const enabledModels = models.filter((model) => model.enabled);
	const credentialStatus = aiCredentialStore.getCredentialStatus(
		configuration.credentialRef,
		configuration.providerId,
	).status;
	const credentialPolicy = resolveAiServicePresetCredentialPolicy(
		servicePreset,
		configuration.authPolicy,
	);
	const credentialStatusLabel = credentialPolicy === "none"
		? "无需密钥"
		: credentialStatus === "configured" ? "密钥已保存"
		: credentialPolicy === "optional" ? "密钥可选" : "待填写密钥";
	const route = getAiSettingsModelRoute(configuration);
	const model = enabledModels.find((candidate) => candidate.id === configuration.modelId) ?? enabledModels[0];
	const connectionTest = formatConnectionTest(configuration, credentialStatus);
	// ZP-2026-0088：连接级模型目录状态——最近刷新、目录版本与上次失效原因。
	const lastDiscoveryLabel = formatAiModelLastSeenLabel(configuration.discovery?.lastSeenAt);
	const discoveryLabel = [
		lastDiscoveryLabel ? `上次刷新 ${lastDiscoveryLabel}` : "尚未刷新",
		configuration.discovery?.catalogVersion,
		configuration.discovery?.errorKind ? `上次失败：${configuration.discovery.errorKind}` : undefined,
	].filter(Boolean).join(" · ");

	return [
		["连接名称", serviceName],
		["服务商", servicePreset.displayName || provider?.displayName || configuration.providerId],
		["认证方式", credentialPolicy === "none" ? "无需 API Key" : credentialPolicy === "optional" ? "API Key 可选" : "API Key（必填）"],
		["凭据状态", credentialStatusLabel],
		["测试模型", model?.displayName ?? model?.id ?? (models.length > 0 ? "暂无启用模型" : "暂无模型")],
		["模型数量", `${models.length} 个模型`],
		["模型目录", discoveryLabel],
		["最近测试", [connectionTest.label, connectionTest.model ? `${connectionTest.model} · ${connectionTest.time}` : ""].filter(Boolean).join(" · ")],
		["基础表情反馈", formatAiBasicEmotionFeedbackCapability()],
		["结构化动作建议", enabledModels.length === 0 ? "暂无启用模型" : route.toolCalls ? "当前路线支持" : "当前路线不支持"],
	];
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
		<div class="pet-ui-modal pet-ai-overview-modal" data-ai-configuration-delete-modal>
			<div class="pet-ui-modal__scrim pet-ai-overview-modal__scrim" data-ai-configuration-delete-cancel></div>
			<div class="pet-ui-dialog pet-ai-overview-dialog" data-ai-configuration-delete-dialog role="dialog" aria-modal="true" aria-labelledby="ai-configuration-delete-title" tabindex="-1">
				<div class="pet-ui-dialog__header">
					<div class="pet-ui-dialog__copy">
						<p class="pet-ui-dialog__eyebrow">删除服务商</p>
						<h3 id="ai-configuration-delete-title">删除「${escapedServiceName}」？</h3>
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-ai-configuration-delete-cancel>取消</button>
				</div>
				<div class="pet-ui-dialog__body">
					<p>此操作会从本机移除「${escapedServiceName}」的连接配置（${escapeHtml(providerName)}）。</p>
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
							: `<p>该连接没有已保存的本机 API Key。</p>`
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

export function renderAiConfigurationOverviewDialog({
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
	const rows = formatAiConfigurationOverviewRows({
		configuration,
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
					<dl class="pet-ui-description-list">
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
