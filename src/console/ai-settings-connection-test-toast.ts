import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiServicePresetId } from "../ai/ai-service-preset-catalog";
import { getAiZhipuRouteRepairAdvice } from "../ai/ai-zhipu-route";
import {
	formatAiConnectionDiagnosticClipboardSummary,
	formatAiConnectionDiagnosticToastMessage,
	formatAiConnectionDiagnosticToastTitle,
} from "./ai-settings-diagnostics";
import type { PetConsoleToastController } from "./pet-console-toast";

function copyTextToClipboard(text: string): Promise<void> {
	const clipboard = navigator.clipboard;

	if (!clipboard?.writeText) {
		return Promise.reject(new Error("Clipboard API unavailable"));
	}

	return clipboard.writeText(text);
}

export function showAiConnectionTestResultToast({
	diagnostic,
	toastController,
	routeContext,
}: {
	diagnostic: AiConnectionDiagnostic;
	toastController: PetConsoleToastController;
	/** ZP-2026-0090：非敏感连接事实（预设 + 实际地址），用于智谱路线的具体修复建议。 */
	routeContext?: {
		servicePresetId?: AiServicePresetId
		baseURL?: string
	};
}): void {
	const summary = formatAiConnectionDiagnosticClipboardSummary(diagnostic);
	// 智谱通用 / Coding Plan 路线失败时优先展示具体修复建议；其余服务保持通用文案。
	const zhipuAdvice = diagnostic.ok
		? undefined
		: getAiZhipuRouteRepairAdvice({
			errorKind: diagnostic.errorKind,
			servicePresetId: routeContext?.servicePresetId,
			baseURL: routeContext?.baseURL,
		});

	toastController.show({
		title: formatAiConnectionDiagnosticToastTitle(diagnostic),
		message: zhipuAdvice?.message ?? formatAiConnectionDiagnosticToastMessage(diagnostic),
		tone: diagnostic.ok ? "success" : "neutral",
		durationMs: zhipuAdvice ? 7600 : 5200,
		action: {
			label: "复制摘要",
			onClick() {
				void copyTextToClipboard(summary)
					.then(() => {
						toastController.show({
							title: "测试摘要已复制",
							message: "已复制脱敏后的连接测试结果。",
							tone: "success",
						});
					})
					.catch(() => {
						toastController.show({
							title: "复制失败",
							message: "当前环境无法访问剪贴板，请稍后重试。",
						});
					});
			},
		},
	});
}
