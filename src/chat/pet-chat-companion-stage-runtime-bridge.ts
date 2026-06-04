import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import type {
	PetRuntimeCommand,
	PetRuntimeCommandResult,
	PetRuntimeTriggerBindings,
} from "../runtime/pet-runtime-contract";
import {
	dispatchPetChatActionSuggestedToRuntime,
	dispatchPetChatPresenceFeedbackToRuntime,
	dispatchPetChatUserTouchToRuntime,
	type PetChatUserTouchSignal,
} from "./pet-chat-action-runtime-adapter";
import {
	createAiChatRoundTraceId,
	defaultAiChatTraceStore,
	type AiChatTracePayloadSummary,
	type AiChatTraceStore,
} from "./pet-chat-observability";
import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";

const ASSISTANT_EMOJI_ACTION_COOLDOWN_MS = 3_000;

type PlayActionGroupCommand = Extract<PetRuntimeCommand, { type: "play-action-group" }>;
type StopActionGroupCommand = Extract<PetRuntimeCommand, { type: "stop-action-group" }>;
type PresenceActionGroupCommand = PlayActionGroupCommand | StopActionGroupCommand;

export interface PetChatCompanionRuntimeBridge {
	dispatchActionSuggested(event: AiPetActionSuggestedEvent): Promise<"handled" | "unhandled">;
	dispatchPresenceFeedback(event: AiChatPresenceFeedbackSignal): Promise<"handled" | "unhandled">;
	dispatchUserTouch(event: PetChatUserTouchSignal): Promise<"handled" | "unhandled">;
}

export interface CreatePetChatCompanionRuntimeBridgeOptions {
	getAvailableActionTokens(): readonly string[];
	getTriggerBindings(): PetRuntimeTriggerBindings;
	dispatchRuntimeCommand(command: PresenceActionGroupCommand): Promise<void | PetRuntimeCommandResult>;
	traceStore?: AiChatTraceStore;
}

function isRuntimeCommandResult(value: void | PetRuntimeCommandResult): value is PetRuntimeCommandResult {
	return typeof value === "object" && value !== null && "status" in value;
}

function appendTrace(
	traceStore: AiChatTraceStore,
	input: {
		traceId: string;
		conversationId?: string;
		messageId?: string;
		payloadSummary?: AiChatTracePayloadSummary;
		result: "ok" | "ignored" | "rejected" | "failed";
		reason?: string;
	},
): void {
	try {
		traceStore.append({
			...input,
			sourceWindow: "chat",
			step: "adapter-dispatch",
		});
	} catch {
		// Runtime diagnostics must not interrupt chat input handling.
	}
}

function appendRuntimeTrace(
	traceStore: AiChatTraceStore,
	input: {
		traceId: string;
		conversationId?: string;
		messageId?: string;
		result: PetRuntimeCommandResult | undefined;
	},
): void {
	const result = input.result;
	if (!result) {
		return;
	}

	try {
		traceStore.append({
			traceId: input.traceId,
			sourceWindow: "chat",
			step: "runtime-command",
			conversationId: input.conversationId,
			messageId: input.messageId,
			payloadSummary: {
				status: result.status,
				mode: result.mode,
				actionToken: result.actionToken ?? null,
				actionGroupId: result.actionGroupId ?? null,
				targetWindow: "pet-chat",
			},
			result: result.status === "accepted" ? "ok" : result.status === "ignored" ? "ignored" : "failed",
			reason: "reason" in result ? result.reason : undefined,
		});
	} catch {
		// Runtime diagnostics must not interrupt chat input handling.
	}
}

export function createPetChatCompanionRuntimeBridge({
	getAvailableActionTokens,
	getTriggerBindings,
	dispatchRuntimeCommand,
	traceStore = defaultAiChatTraceStore,
}: CreatePetChatCompanionRuntimeBridgeOptions): PetChatCompanionRuntimeBridge {
	let lastAssistantEmojiActionAtMs: number | undefined;

	return {
		async dispatchActionSuggested(event) {
			const traceId = createAiChatRoundTraceId(event.conversationId, undefined);
			let runtimeResult: PetRuntimeCommandResult | undefined;

			try {
				const result = await dispatchPetChatActionSuggestedToRuntime(event, {
					availableActionTokens: getAvailableActionTokens(),
					triggerBindings: getTriggerBindings(),
					assistantEmojiCooldownMs: ASSISTANT_EMOJI_ACTION_COOLDOWN_MS,
					getLastAssistantEmojiActionAtMs: () => lastAssistantEmojiActionAtMs,
					setLastAssistantEmojiActionAtMs(value) {
						lastAssistantEmojiActionAtMs = value;
					},
					async dispatchRuntimeCommand(command) {
						const dispatchResult = await dispatchRuntimeCommand(command);
						if (isRuntimeCommandResult(dispatchResult)) {
							runtimeResult = dispatchResult;
						}
						return dispatchResult;
					},
				});
				appendTrace(traceStore, {
					traceId,
					conversationId: event.conversationId,
					payloadSummary: {
						eventType: event.type,
						status: result.status,
						targetWindow: "pet-chat",
					},
					result: result.status === "accepted" || result.status === "fallback-emotion" ? "ok" : "rejected",
					reason: "reason" in result ? result.reason : undefined,
				});
				appendRuntimeTrace(traceStore, {
					traceId,
					conversationId: event.conversationId,
					result: runtimeResult,
				});
				return runtimeResult ? "handled" : "unhandled";
			} catch (error) {
				appendTrace(traceStore, {
					traceId,
					conversationId: event.conversationId,
					result: "failed",
					reason: error instanceof Error ? error.message : "companion-action-dispatch-failed",
				});
				return "unhandled";
			}
		},
		async dispatchPresenceFeedback(event) {
			const traceId = createAiChatRoundTraceId(event.conversationId, event.messageId);
			let runtimeResult: PetRuntimeCommandResult | undefined;

			try {
				const result = await dispatchPetChatPresenceFeedbackToRuntime(event, {
					availableActionTokens: getAvailableActionTokens(),
					triggerBindings: getTriggerBindings(),
					async dispatchRuntimeCommand(command) {
						const dispatchResult = await dispatchRuntimeCommand(command);
						if (isRuntimeCommandResult(dispatchResult)) {
							runtimeResult = dispatchResult;
						}
						return dispatchResult;
					},
				});
				appendTrace(traceStore, {
					traceId,
					conversationId: event.conversationId,
					messageId: event.messageId,
					payloadSummary: {
						eventType: event.type,
						slot: event.slot,
						status: result.status,
						targetWindow: "pet-chat",
					},
					result: result.status === "accepted" ? "ok" : result.status,
					reason: result.reason,
				});
				appendRuntimeTrace(traceStore, {
					traceId,
					conversationId: event.conversationId,
					messageId: event.messageId,
					result: runtimeResult,
				});
				return runtimeResult ? "handled" : "unhandled";
			} catch (error) {
				appendTrace(traceStore, {
					traceId,
					conversationId: event.conversationId,
					messageId: event.messageId,
					result: "failed",
					reason: error instanceof Error ? error.message : "companion-presence-dispatch-failed",
				});
				return "unhandled";
			}
		},
		async dispatchUserTouch(event) {
			const traceId = createAiChatRoundTraceId(event.conversationId, event.messageId);
			let runtimeResult: PetRuntimeCommandResult | undefined;

			try {
				const result = await dispatchPetChatUserTouchToRuntime(event, {
					availableActionTokens: getAvailableActionTokens(),
					triggerBindings: getTriggerBindings(),
					async dispatchRuntimeCommand(command) {
						const dispatchResult = await dispatchRuntimeCommand(command);
						if (isRuntimeCommandResult(dispatchResult)) {
							runtimeResult = dispatchResult;
						}
						return dispatchResult;
					},
				});
				appendTrace(traceStore, {
					traceId,
					conversationId: event.conversationId,
					messageId: event.messageId,
					payloadSummary: {
						eventType: event.type,
						triggerToken: event.triggerToken,
						status: result.status,
						targetWindow: "pet-chat",
						targetPresence: event.targetPresence,
						sourceWindow: event.sourceWindow,
						...("actionToken" in result ? { actionToken: result.actionToken } : {}),
					},
					result: result.status === "accepted" ? "ok" : result.status,
					reason: result.reason,
				});
				appendRuntimeTrace(traceStore, {
					traceId,
					conversationId: event.conversationId,
					messageId: event.messageId,
					result: runtimeResult,
				});
				return runtimeResult ? "handled" : "unhandled";
			} catch (error) {
				appendTrace(traceStore, {
					traceId,
					conversationId: event.conversationId,
					messageId: event.messageId,
					result: "failed",
					reason: error instanceof Error ? error.message : "companion-touch-dispatch-failed",
				});
				return "unhandled";
			}
		},
	};
}
