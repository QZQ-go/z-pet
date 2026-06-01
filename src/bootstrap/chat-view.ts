import {
	emitPetChatActionSuggested,
	emitPetChatPresenceFeedback,
} from "../chat/pet-chat-action-events";
import {
	createAiChatRoundTraceId,
	defaultAiChatTraceStore,
} from "../chat/pet-chat-observability";

export async function mountChatView(root: HTMLElement): Promise<void> {
	const { mountDefaultPetChatApp } = await import("../chat/pet-chat-bootstrap");

	await mountDefaultPetChatApp(root, {
		onPetActionSuggested(event) {
			void emitPetChatActionSuggested(event)
				.then((result) => {
					defaultAiChatTraceStore.append({
						traceId: createAiChatRoundTraceId(event.conversationId, undefined),
						step: "event-emit",
						conversationId: event.conversationId,
						payloadSummary: {
							eventType: event.type,
							actionToken: event.intent.actionToken ?? null,
							emotion: event.intent.emotion ?? null,
							fallbackEmotion: event.intent.fallbackEmotion ?? null,
							transportId: result.transportId,
							targetWindow: result.targetWindow,
							ackStatus: result.ack?.status ?? null,
						},
						result: "ok",
					});
				})
				.catch((error) => {
					defaultAiChatTraceStore.append({
						traceId: createAiChatRoundTraceId(event.conversationId, undefined),
						step: "event-emit",
						conversationId: event.conversationId,
						payloadSummary: {
							eventType: event.type,
							actionToken: event.intent.actionToken ?? null,
						},
						result: "failed",
						reason: error instanceof Error ? error.message : "pet-action-emit-failed",
					});
				});
		},
		onPresenceFeedback(event) {
			void emitPetChatPresenceFeedback(event)
				.then((result) => {
					defaultAiChatTraceStore.append({
						traceId: createAiChatRoundTraceId(event.conversationId, event.messageId),
						step: "event-emit",
						conversationId: event.conversationId,
						messageId: event.messageId,
						payloadSummary: {
							eventType: event.type,
							slot: event.slot,
							reason: event.type === "presence-ended" ? event.reason : null,
							transportId: result.transportId,
							targetWindow: result.targetWindow,
							ackStatus: result.ack?.status ?? null,
						},
						result: "ok",
					});
				})
				.catch((error) => {
					defaultAiChatTraceStore.append({
						traceId: createAiChatRoundTraceId(event.conversationId, event.messageId),
						step: "event-emit",
						conversationId: event.conversationId,
						messageId: event.messageId,
						payloadSummary: {
							eventType: event.type,
							slot: event.slot,
						},
						result: "failed",
						reason: error instanceof Error ? error.message : "presence-feedback-emit-failed",
					});
				});
		},
	});
}
