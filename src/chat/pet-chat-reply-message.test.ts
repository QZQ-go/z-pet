import { describe, expect, it } from "vitest";
import type { PetChatSession } from "./pet-chat-session-state";
import {
	appendAssistantErrorMessage,
	appendAssistantMessage,
	createAiFailureMessageMetadata,
} from "./pet-chat-reply-message";

function createSession(): PetChatSession {
	return {
		id: "session-1",
		titleSource: "default",
		createdAt: 1,
		updatedAt: 1,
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
}

describe("pet-chat-reply-message", () => {
	it("appends assistant messages to the current branch", () => {
		const session = createSession();
		const message = appendAssistantMessage({
			session,
			id: "message-2",
			text: "我在",
			now: 2,
		});

		expect(message).toEqual({
			id: "message-2",
			role: "pet",
			text: "我在",
			includeInAiHistory: true,
			createdAt: 2,
			parentId: "message-1",
		});
		expect(session.currentMessageId).toBe("message-2");
		expect(session.previewText).toBe("我在");
		expect(session.messageCount).toBe(2);
	});

	it("keeps assistant error messages out of AI history", () => {
		const session = createSession();
		const message = appendAssistantErrorMessage({
			session,
			id: "message-2",
			event: {
				type: "chat-failed",
				conversationId: "session-1",
				messageId: "message-1",
				error: "provider-unavailable",
				recoverable: true,
				providerId: "provider-a",
				modelId: "model-a",
				apiFormat: "openai",
			},
			now: 3,
		});

		expect(message.includeInAiHistory).toBe(false);
		expect(message.errorKind).toBe("provider-unavailable");
		expect(message.metadata).toEqual({
			errorCode: "provider-unavailable",
			providerId: "provider-a",
			modelId: "model-a",
			apiFormat: "openai",
		});
	});

	it("summarizes failure diagnostic metadata with low-sensitive fields", () => {
		expect(createAiFailureMessageMetadata({
			type: "chat-failed",
			conversationId: "session-1",
			error: "provider-unavailable",
			recoverable: true,
			providerId: "outer-provider",
			modelId: "outer-model",
			diagnosticSummary: {
				providerId: "diagnostic-provider",
				modelId: "diagnostic-model",
				apiFormat: "openai",
				endpointKind: "chat-completions",
				baseURLOrigin: "https://api.example.test",
				credentialSource: "local-store",
				statusCode: 503,
				errorKind: "rate-limited",
				failureStage: "chat-request",
			},
		})).toEqual({
			errorCode: "rate-limited",
			providerId: "diagnostic-provider",
			modelId: "diagnostic-model",
			apiFormat: "openai",
			endpointKind: "chat-completions",
			baseURLOrigin: "https://api.example.test",
			credentialSource: "local-store",
			statusCode: 503,
			failureStage: "chat-request",
		});
	});
});
