import { describe, expect, it } from "vitest";
import { createMessagePersistenceMetadata, hydrateConversationSession, type PetChatSession } from "./pet-chat-session-state";
import type { AiChatFailedEvent } from "../ai/ai-chat-events";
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

	it.each([
		["pi-node-missing", "Node 绝对路径"],
		["pi-node-invalid", "Node 绝对路径"],
		["pi-node-version", "22.19 及以上的 22.x 或 24.x"],
		["pi-runtime-invalid", "重新安装应用或重新构建"],
		["pi-config-invalid", "修正 pi-runtime.json"],
	] as const)("persists actionable %s failures and restores their error state", (kind, expectedAction) => {
		const event = {
			type: "chat-failed",
			conversationId: "session-1",
			error: kind,
			recoverable: false,
			diagnosticSummary: {
				providerId: "openai-compatible",
				modelId: "test-model",
				errorKind: kind,
				failureStage: "request-build",
				nodePath: "/Users/private/runtime/node",
				rawPayload: "secret-runtime-token",
			},
		} as AiChatFailedEvent;
		const message = appendAssistantErrorMessage({
			session: createSession(),
			id: "message-2",
			event,
			now: 3,
		});
		const metadata = createMessagePersistenceMetadata(message);
		const restored = hydrateConversationSession({
			id: "session-1",
			title: "Chat",
			titleSource: "default",
			createdAt: new Date(1).toISOString(),
			updatedAt: new Date(3).toISOString(),
			messages: [{
				id: message.id,
				sessionId: "session-1",
				role: "assistant",
				content: message.text,
				includeInAiHistory: message.includeInAiHistory,
				createdAt: new Date(3).toISOString(),
				metadata,
			}],
		});

		expect(message.text).toContain(expectedAction);
		expect(metadata).toEqual({
			errorCode: kind,
			providerId: "openai-compatible",
			modelId: "test-model",
			failureStage: "request-build",
		});
		expect(restored.messages[0]).toMatchObject({
			text: message.text,
			errorKind: kind,
			includeInAiHistory: false,
			metadata,
		});
		expect(JSON.stringify(restored)).not.toContain("/Users/private");
		expect(JSON.stringify(restored)).not.toContain("secret-runtime-token");
	});
});
