import {
	listenToPetChatActionSuggestions,
	listenToPetChatPresenceFeedback,
} from "../chat/pet-chat-action-events";
import {
	dispatchPetChatActionSuggestedToRuntime,
	dispatchPetChatPresenceFeedbackToRuntime,
} from "../chat/pet-chat-action-runtime-adapter";
import {
	createAiChatRoundTraceId,
	defaultAiChatTraceStore,
	type AiChatTracePayloadSummary,
	type AiChatTraceStore,
} from "../chat/pet-chat-observability";
import type {
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeCommand,
	PetRuntimeTriggerBindings,
} from "../runtime/pet-runtime-contract";

const ASSISTANT_EMOJI_ACTION_COOLDOWN_MS = 3_000;

type PlayActionGroupCommand = Extract<
	PetRuntimeCommand,
	{ type: "play-action-group" }
>;

interface AttachPetChatActionRuntimeBridgeOptions {
	getAvailableActionTokens(): readonly PetRuntimeAvailableActionGroupMode[];
	getTriggerBindings(): PetRuntimeTriggerBindings;
	dispatchRuntimeCommand(command: PlayActionGroupCommand): Promise<void>;
	traceStore?: AiChatTraceStore;
}

export function attachPetChatActionRuntimeBridge({
	getAvailableActionTokens,
	getTriggerBindings,
	dispatchRuntimeCommand,
	traceStore = defaultAiChatTraceStore,
}: AttachPetChatActionRuntimeBridgeOptions): void {
	let lastAssistantEmojiActionAtMs: number | undefined;

	function appendTrace(input: {
		traceId: string;
		step: "event-listen" | "adapter-dispatch";
		conversationId?: string;
		messageId?: string;
		payloadSummary?: AiChatTracePayloadSummary;
		result: "ok" | "ignored" | "rejected" | "failed";
		reason?: string;
	}): void {
		try {
			traceStore.append({
				...input,
				sourceWindow: "main",
			});
		} catch {
			// Diagnostics cannot be allowed to break the runtime bridge.
		}
	}

	function getPayloadString(value: unknown, key: string): string | undefined {
		return typeof value === "object" && value !== null && key in value && typeof value[key as keyof typeof value] === "string"
			? String(value[key as keyof typeof value])
			: undefined;
	}

	function summarizeActionEvent(event: unknown): {
		conversationId?: string;
		messageId?: string;
		payloadSummary: AiChatTracePayloadSummary;
	} {
		const conversationId = getPayloadString(event, "conversationId");
		const intent = typeof event === "object" && event !== null && "intent" in event ? event.intent : undefined;
		const intentRecord = typeof intent === "object" && intent !== null ? intent as Record<string, unknown> : undefined;

		return {
			conversationId,
			payloadSummary: {
				eventType: getPayloadString(event, "type") ?? "unknown",
				actionToken: typeof intentRecord?.actionToken === "string" ? intentRecord.actionToken : null,
				emotion: typeof intentRecord?.emotion === "string" ? intentRecord.emotion : null,
				fallbackEmotion: typeof intentRecord?.fallbackEmotion === "string" ? intentRecord.fallbackEmotion : null,
			},
		};
	}

	function summarizePresenceSignal(event: unknown): {
		conversationId?: string;
		messageId?: string;
		payloadSummary: AiChatTracePayloadSummary;
	} {
		const conversationId = getPayloadString(event, "conversationId");
		const messageId = getPayloadString(event, "messageId");

		return {
			conversationId,
			messageId,
			payloadSummary: {
				eventType: getPayloadString(event, "type") ?? "unknown",
				slot: getPayloadString(event, "slot") ?? null,
				reason: getPayloadString(event, "reason") ?? null,
			},
		};
	}

	void listenToPetChatActionSuggestions((event) => {
		const summary = summarizeActionEvent(event);
		appendTrace({
			traceId: createAiChatRoundTraceId(summary.conversationId, summary.messageId),
			step: "event-listen",
			conversationId: summary.conversationId,
			messageId: summary.messageId,
			payloadSummary: summary.payloadSummary,
			result: "ok",
		});
		void dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: getAvailableActionTokens(),
			triggerBindings: getTriggerBindings(),
			assistantEmojiCooldownMs: ASSISTANT_EMOJI_ACTION_COOLDOWN_MS,
			getLastAssistantEmojiActionAtMs: () => lastAssistantEmojiActionAtMs,
			setLastAssistantEmojiActionAtMs: (value) => {
				lastAssistantEmojiActionAtMs = value;
			},
			dispatchRuntimeCommand,
		})
			.then((result) => {
				appendTrace({
					traceId: createAiChatRoundTraceId(summary.conversationId, summary.messageId),
					step: "adapter-dispatch",
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					payloadSummary: {
						...summary.payloadSummary,
						status: result.status,
					},
					result: result.status === "accepted" || result.status === "fallback-emotion" ? "ok" : "rejected",
					reason: "reason" in result ? result.reason : undefined,
				});
			})
			.catch((error) => {
				appendTrace({
					traceId: createAiChatRoundTraceId(summary.conversationId, summary.messageId),
					step: "adapter-dispatch",
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					payloadSummary: summary.payloadSummary,
					result: "failed",
					reason: error instanceof Error ? error.message : "action-dispatch-failed",
				});
			});
	}).catch((error) => {
		appendTrace({
			traceId: createAiChatRoundTraceId(undefined, undefined),
			step: "event-listen",
			payloadSummary: {
				eventType: "pet-action-suggested",
			},
			result: "failed",
			reason: error instanceof Error ? error.message : "action-listen-failed",
		});
	});

	void listenToPetChatPresenceFeedback((event) => {
		const summary = summarizePresenceSignal(event);
		appendTrace({
			traceId: createAiChatRoundTraceId(summary.conversationId, summary.messageId),
			step: "event-listen",
			conversationId: summary.conversationId,
			messageId: summary.messageId,
			payloadSummary: summary.payloadSummary,
			result: "ok",
		});
		void dispatchPetChatPresenceFeedbackToRuntime(event, {
			availableActionTokens: getAvailableActionTokens(),
			triggerBindings: getTriggerBindings(),
			dispatchRuntimeCommand,
		})
			.then((result) => {
				appendTrace({
					traceId: createAiChatRoundTraceId(summary.conversationId, summary.messageId),
					step: "adapter-dispatch",
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					payloadSummary: {
						...summary.payloadSummary,
						status: result.status,
					},
					result: result.status === "accepted" ? "ok" : result.status,
					reason: result.reason,
				});
			})
			.catch((error) => {
				appendTrace({
					traceId: createAiChatRoundTraceId(summary.conversationId, summary.messageId),
					step: "adapter-dispatch",
					conversationId: summary.conversationId,
					messageId: summary.messageId,
					payloadSummary: summary.payloadSummary,
					result: "failed",
					reason: error instanceof Error ? error.message : "presence-dispatch-failed",
				});
			});
	}).catch((error) => {
		appendTrace({
			traceId: createAiChatRoundTraceId(undefined, undefined),
			step: "event-listen",
			payloadSummary: {
				eventType: "presence-feedback",
			},
			result: "failed",
			reason: error instanceof Error ? error.message : "presence-listen-failed",
		});
	});
}
