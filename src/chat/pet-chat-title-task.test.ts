import { describe, expect, it, vi } from "vitest";
import type { ConversationTitleGenerator } from "./conversation-title-generator";
import type { PetChatSession } from "./pet-chat-session-state";
import {
	applyFirstUserMessageFallbackTitle,
	canGenerateTitleForCompletedReply,
	queueConversationTitleTask,
} from "./pet-chat-title-task";

function createSession(): PetChatSession {
	return {
		id: "session-1",
		titleSource: "default",
		createdAt: 1,
		updatedAt: 10,
		currentMessageId: "message-2",
		messages: [
			{
				id: "message-1",
				role: "user",
				text: "帮我规划周末行程",
				includeInAiHistory: true,
				createdAt: 1,
			},
			{
				id: "message-2",
				role: "pet",
				text: "可以，我们先选城市。",
				includeInAiHistory: true,
				createdAt: 2,
				parentId: "message-1",
			},
		],
	};
}

async function flushTitleTask(): Promise<void> {
	await Promise.resolve();
	await Promise.resolve();
}

describe("pet-chat-title-task", () => {
	it("applies first user message fallback titles once", () => {
		const session = createSession();
		session.titleSource = "default";
		const firstMessage = session.messages[0]!;

		expect(applyFirstUserMessageFallbackTitle(session, firstMessage)).toBe(true);
		expect(session.title).toBe("帮我规划周末行程");
		expect(session.titleSource).toBe("first-user-message");
		expect(applyFirstUserMessageFallbackTitle(session, firstMessage)).toBe(false);
	});

	it("allows title generation after the first completed assistant reply only", () => {
		const session = createSession();
		session.titleSource = "first-user-message";

		expect(canGenerateTitleForCompletedReply(session, session.messages[1], true)).toBe(true);
		expect(canGenerateTitleForCompletedReply(session, session.messages[1], false)).toBe(false);

		session.messages.push({
			id: "message-3",
			role: "user",
			text: "再加一天",
			includeInAiHistory: true,
			createdAt: 3,
		});
		expect(canGenerateTitleForCompletedReply(session, session.messages[1], true)).toBe(false);
	});

	it("generates and persists AI titles when the session is unchanged", async () => {
		const session = createSession();
		session.title = "帮我规划周末行程";
		session.titleSource = "first-user-message";
		const generator: ConversationTitleGenerator = vi.fn(async () => ({
			status: "generated" as const,
			title: "周末行程规划",
			modelId: "title-model",
		}));
		const persistGeneratedTitle = vi.fn();
		const onTitleChanged = vi.fn();

		queueConversationTitleTask({
			sessionId: session.id,
			assistantMessageId: "message-2",
			titleGenerator: generator,
			getSessionById: () => session,
			persistGeneratedTitle,
			persistTitleGenerationFailure: vi.fn(),
			onTitleChanged,
			now: () => 20,
		});
		await flushTitleTask();

		expect(session).toMatchObject({
			title: "周末行程规划",
			titleSource: "ai-generated",
			titleGeneratedAt: "1970-01-01T00:00:00.020Z",
			titleGenerationModelId: "title-model",
			updatedAt: 20,
		});
		expect(persistGeneratedTitle).toHaveBeenCalledWith(expect.objectContaining({
			session,
			title: "周末行程规划",
			modelId: "title-model",
			expectedUpdatedAt: 10,
		}));
		expect(onTitleChanged).toHaveBeenCalledTimes(1);
	});

	it("persists title generation failures without changing the title", async () => {
		const session = createSession();
		session.title = "帮我规划周末行程";
		session.titleSource = "first-user-message";
		const persistTitleGenerationFailure = vi.fn();

		queueConversationTitleTask({
			sessionId: session.id,
			assistantMessageId: "message-2",
			titleGenerator: async () => ({
				status: "failed",
				errorCode: "empty-output",
				modelId: "title-model",
			}),
			getSessionById: () => session,
			persistGeneratedTitle: vi.fn(),
			persistTitleGenerationFailure,
			onTitleChanged: vi.fn(),
		});
		await flushTitleTask();

		expect(session.title).toBe("帮我规划周末行程");
		expect(session.titleGenerationErrorCode).toBe("empty-output");
		expect(session.titleGenerationModelId).toBe("title-model");
		expect(persistTitleGenerationFailure).toHaveBeenCalledWith(expect.objectContaining({
			session,
			errorCode: "empty-output",
			modelId: "title-model",
			expectedUpdatedAt: 10,
		}));
	});

	it('rejects a late title after history changed within the same millisecond', async () => {
		const session = createSession();
		session.titleSource = 'first-user-message';
		session.historyRevision = 0;
		const persistGeneratedTitle = vi.fn();
		queueConversationTitleTask({
			sessionId: session.id, assistantMessageId: 'message-2',
			titleGenerator: async () => ({ status: 'generated', title: '旧路线的标题', modelId: 'title-model' }),
			getSessionById: () => session, persistGeneratedTitle,
			persistTitleGenerationFailure: vi.fn(), onTitleChanged: vi.fn(),
		});
		session.historyRevision = 1;
		session.messages.splice(1);
		await flushTitleTask();
		expect(session.title).toBeUndefined();
		expect(persistGeneratedTitle).not.toHaveBeenCalled();
	});

	it("does not apply generated titles to stale sessions", async () => {
		const session = createSession();
		session.titleSource = "first-user-message";
		const persistGeneratedTitle = vi.fn();

		queueConversationTitleTask({
			sessionId: session.id,
			assistantMessageId: "message-2",
			titleGenerator: async () => ({
				status: "generated",
				title: "新标题",
				modelId: "title-model",
			}),
			getSessionById: () => session,
			persistGeneratedTitle,
			persistTitleGenerationFailure: vi.fn(),
			onTitleChanged: vi.fn(),
		});
		session.updatedAt = 11;
		await flushTitleTask();

		expect(session.title).toBeUndefined();
		expect(persistGeneratedTitle).not.toHaveBeenCalled();
	});
});
