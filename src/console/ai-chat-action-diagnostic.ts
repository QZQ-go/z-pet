import {
	createRedactedAiChatDiagnosticCopy,
	defaultAiChatTraceStore,
	type AiChatTraceStore,
	type AiChatDiagnosticJsonValue,
} from "../chat/pet-chat-observability";
import type { AiFailureDiagnosticSummary } from "../chat/conversation-store";
import type { PetPreferences } from "../state/pet-preferences";
import { createPetRuntimeProjectionFromPreferences } from "../pet-app/runtime-projection";

export interface ConsoleAiChatActionDiagnostic {
	copyText: string;
	traceEventCount: number;
	thinkingTriggerBinding: string;
	thinkingActionAvailable: boolean;
	availableActionTokenCount: number;
}

function summarizeRuntimeProjection(
	preferences: PetPreferences,
): AiChatDiagnosticJsonValue {
	const projection = createPetRuntimeProjectionFromPreferences(preferences);
	const thinkingBinding = projection.triggerBindings["ai.presence.thinking"];

	return {
		activeSuiteId: preferences.suiteLibrary.activeSuiteId,
		triggerBindings: {
			"ai.presence.thinking": thinkingBinding
				? {
						actionGroupId: thinkingBinding.actionGroupId,
						actionToken: thinkingBinding.actionToken,
					}
				: null,
		},
		availableActionTokens: projection.availableActionGroupModes,
		availableActionGroupCount: projection.actionGroups.length,
		hasFeedbackThinkingAction: projection.availableActionGroupModes.includes(
			"feedback-thinking",
		),
	};
}

function formatThinkingTriggerBinding(
	projectionSummary: AiChatDiagnosticJsonValue,
): string {
	const projection = projectionSummary as {
		triggerBindings?: {
			"ai.presence.thinking"?: { actionToken?: string; actionGroupId?: string } | null;
		};
	};
	const binding = projection.triggerBindings?.["ai.presence.thinking"];

	if (!binding) {
		return "未绑定";
	}

	return `${binding.actionToken ?? "unknown"} / ${binding.actionGroupId ?? "unknown"}`;
}

export function createConsoleAiChatActionDiagnostic({
	preferences,
	traceStore = defaultAiChatTraceStore,
	aiFailureDiagnostics = [],
}: {
	preferences: PetPreferences;
	traceStore?: AiChatTraceStore;
	aiFailureDiagnostics?: readonly AiFailureDiagnosticSummary[];
}): ConsoleAiChatActionDiagnostic {
	const traceEvents = traceStore.listRecent(50);
	const runtimeProjection = summarizeRuntimeProjection(preferences);
	const projection = runtimeProjection as {
		availableActionTokens?: string[];
		hasFeedbackThinkingAction?: boolean;
	};

	return {
		copyText: createRedactedAiChatDiagnosticCopy({
			appSurface: "console-ai-settings",
			appMode: "console",
			traceEvents,
			aiFailureDiagnostics: aiFailureDiagnostics.map((diagnostic) => ({
				errorKind: diagnostic.errorCode,
				providerId: diagnostic.providerId ?? null,
				modelId: diagnostic.modelId ?? null,
				apiFormat: diagnostic.apiFormat ?? null,
				count: diagnostic.count,
				latestCreatedAt: diagnostic.latestCreatedAt,
			})),
			runtimeProjection,
			runtimeSnapshot: {
				status: "not-shared-with-console-window",
			},
		}),
		traceEventCount: traceEvents.length,
		thinkingTriggerBinding: formatThinkingTriggerBinding(runtimeProjection),
		thinkingActionAvailable: projection.hasFeedbackThinkingAction === true,
		availableActionTokenCount: projection.availableActionTokens?.length ?? 0,
	};
}
