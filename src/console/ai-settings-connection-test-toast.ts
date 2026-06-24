import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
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
}: {
	diagnostic: AiConnectionDiagnostic;
	toastController: PetConsoleToastController;
}): void {
	const summary = formatAiConnectionDiagnosticClipboardSummary(diagnostic);

	toastController.show({
		title: formatAiConnectionDiagnosticToastTitle(diagnostic),
		message: formatAiConnectionDiagnosticToastMessage(diagnostic),
		tone: diagnostic.ok ? "success" : "neutral",
		durationMs: 5200,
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
