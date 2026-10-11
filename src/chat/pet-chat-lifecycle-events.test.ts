import { describe, expect, it } from "vitest";
import {
	createChatLifecycleTraceInput,
	createLocalThinkingStartedEvent,
	createPresenceFeedbackFailedTraceInput,
	createPresenceFeedbackIgnoredTraceInput,
	createPresenceFeedbackSignalTraceInput,
	summarizeChatLifecycleEvent,
} from "./pet-chat-lifecycle-events";
import type { PetChatSession } from "./pet-chat-session-state";

describe("pet-chat-lifecycle-events", () => {
	it("summarizes failed chat events and creates lifecycle traces", () => {
		const event = {
			type: "chat-failed",
			conversationId: "session-1",
			messageId: "message-1",
			error: "provider-unavailable",
			recoverable: true,
			providerId: "provider-a",
			modelId: "model-a",
			apiFormat: "openai",
		} as const;

		expect(summarizeChatLifecycleEvent(event)).toEqual({
			eventType: "chat-failed",
			errorKind: "provider-unavailable",
			recoverable: true,
			providerId: "provider-a",
			modelId: "model-a",
			apiFormat: "openai",
		});
		expect(createChatLifecycleTraceInput(event)).toMatchObject({
			step: "chat-lifecycle",
			conversationId: "session-1",
			messageId: "message-1",
			result: "failed",
			reason: "provider-unavailable",
		});
	});

	it("creates presence routing traces", () => {
		const event = {
			type: "chat-text-delta",
			conversationId: "session-1",
			messageId: "message-1",
			delta: "hello",
		} as const;
		const signal = {
			type: "presence-ended",
			conversationId: "session-1",
			messageId: "message-1",
			slot: "thinking",
			reason: "completed",
		} as const;

		expect(createPresenceFeedbackIgnoredTraceInput(event)).toMatchObject({
			step: "presence-routed",
			result: "ignored",
			reason: "no-presence-signal",
			payloadSummary: {
				eventType: "chat-text-delta",
				signalCount: 0,
			},
		});
		expect(createPresenceFeedbackSignalTraceInput(event, signal)).toMatchObject({
			step: "presence-routed",
			result: "ok",
			payloadSummary: {
				eventType: "chat-text-delta",
				signalType: "presence-ended",
				slot: "thinking",
				reason: "completed",
			},
		});
		expect(createPresenceFeedbackFailedTraceInput(signal, new Error("callback failed"))).toMatchObject({
			step: "presence-routed",
			result: "failed",
			reason: "callback failed",
			payloadSummary: {
				signalType: "presence-ended",
				slot: "thinking",
			},
		});
	});

	it("creates local thinking started events from the current session branch", () => {
		const session: PetChatSession = {
			id: "session-1",
			titleSource: "default",
			createdAt: 1,
			updatedAt: 2,
			currentMessageId: "message-1",
			messages: [
				{
					id: "message-1",
					role: "user",
					text: "你好",
					includeInAiHistory: true,
					createdAt: 1,
				},
			],
		};

		expect(createLocalThinkingStartedEvent(session)).toEqual({
			type: "chat-started",
			conversationId: "session-1",
			messageId: "message-1",
			suiteId: "default-suite",
			providerId: "local",
			modelId: "local",
		});
	});
});
