import {
	type AiConnectionEndpointKind,
	type AiConnectionDiagnostic,
	formatAiConnectionEndpointPath,
	redactAiConnectionBaseURL,
} from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiApiFormat } from "../ai/ai-model-routing";
import type { AiSettingsConfiguration } from "../ai/ai-settings-store";
import type { AiFailureDiagnosticSummary } from "../chat/conversation-store";
import type {
	ConsoleSavedAiConfigurationDiagnosticItem,
	ConsoleSavedAiConfigurationDiagnostics,
} from "../diagnostics/local-diagnostics-copy";
import type { ConsoleAiChatActionDiagnostic } from "./ai-chat-action-diagnostic";
import {
	formatAiApiFormatLabel,
	formatAiBasicEmotionFeedbackCapability,
	getAiServiceName,
	getAiSettingsModelRoute,
} from "./ai-settings-render-utils";
import { escapeHtml } from "./rendering";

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

export function formatAiConnectionDiagnosticToastTitle(
	diagnostic: AiConnectionDiagnostic,
): string {
	return formatAiConnectionDiagnosticTitle(diagnostic);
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

export function formatAiConnectionDiagnosticToastMessage(
	diagnostic: AiConnectionDiagnostic,
): string {
	if (diagnostic.ok) {
		return `${diagnostic.providerId} / ${diagnostic.modelId} 可以使用。`;
	}

	return formatAiConnectionDiagnosticAdvice(diagnostic);
}

export function formatAiConnectionDiagnosticClipboardSummary(
	diagnostic: AiConnectionDiagnostic,
): string {
	const redactedBaseURL = redactAiConnectionBaseURL(diagnostic.baseURL);
	const rows = [
		["结果", formatAiConnectionDiagnosticTitle(diagnostic)],
		["Provider", diagnostic.providerId],
		["Model", diagnostic.modelId],
		["兼容模式", formatAiApiFormatLabel(diagnostic.apiFormat)],
		["Endpoint", formatAiConnectionEndpointPath(diagnostic.endpointKind)],
		["Credential", diagnostic.credentialSource],
		...(redactedBaseURL ? [["API 地址", redactedBaseURL]] : []),
		...(diagnostic.statusCode ? [["HTTP", String(diagnostic.statusCode)]] : []),
		...(diagnostic.ok ? [] : [["错误类别", diagnostic.errorKind]]),
	];

	return rows
		.map(([label, value]) => `${label}: ${value}`)
		.join("\n");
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
			</details>
		</div>
	`.trim();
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
			</details>
		</div>
	`.trim();
}

export function renderAiChatActionDiagnostic(
	diagnostic: ConsoleAiChatActionDiagnostic,
): string {
	const traceSummary = diagnostic.traceEventCount > 0
		? `最近 ${diagnostic.traceEventCount} 条聊天动作 trace。`
		: "暂无聊天动作 trace，复现一次聊天后再导出会更有用。";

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
			</details>
		</div>
	`.trim();
}

export function createSavedAiConfigurationDiagnostics({
	aiConfigurations,
	activeConfigurationId,
	aiCredentialStore,
}: {
	aiConfigurations: readonly AiSettingsConfiguration[];
	activeConfigurationId: string | null;
	aiCredentialStore: AiCredentialStore;
}): ConsoleSavedAiConfigurationDiagnostics {
	return {
		status: "ok",
		items: aiConfigurations.map((configuration) => {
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

			return {
				id: configuration.id,
				serviceName,
				providerId: configuration.providerId,
				modelId: configuration.modelId,
				apiFormat: route.apiFormat,
				endpointKind: route.endpointKind,
				baseURL: redactAiConnectionBaseURL(configuration.baseURL) ?? null,
				credentialStatus:
					credentialStatus === "configured" ? "configured" : "missing",
				status:
					configuration.id === activeConfigurationId ? "active" : "inactive",
			} satisfies ConsoleSavedAiConfigurationDiagnosticItem;
		}),
	};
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

	const diagnostics = createSavedAiConfigurationDiagnostics({
		aiConfigurations,
		activeConfigurationId,
		aiCredentialStore,
	});
	const rows = diagnostics.items.map((item) => {
		const credentialLabel =
			item.credentialStatus === "configured" ? "已保存本机 key" : "缺少本机 key";
		const baseURLCopy = item.baseURL ?? "默认 API 地址";
		const statusLabel = item.status === "active" ? "使用中" : "未使用";

		return `
			<div class="pet-console-summary-row" data-console-summary-row data-ai-saved-configuration-diagnostic="${escapeHtml(item.id)}">
				<span>${escapeHtml(item.serviceName)}</span>
				<strong>${escapeHtml([
					statusLabel,
					item.providerId,
					item.modelId,
					item.apiFormat
						? formatAiApiFormatLabel(item.apiFormat as AiApiFormat)
						: "默认兼容模式",
					item.endpointKind
						? formatAiConnectionEndpointPath(
								item.endpointKind as AiConnectionEndpointKind,
							)
						: "默认 Endpoint",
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
