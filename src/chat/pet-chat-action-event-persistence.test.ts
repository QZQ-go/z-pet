import { describe, expect, it, vi } from "vitest";
import type { ConversationStore } from "./conversation-store";
import type { PetChatPersistenceController } from "./pet-chat-persistence-controller";
import type { PetChatMessage, PetChatSession } from "./pet-chat-session-state";
import {
	persistEmotionSuggestionActionEvent,
	persistPetActionSuggestionActionEvent,
} from "./pet-chat-action-event-persistence";

function createSession(): PetChatSession {
	return {
		id: "session-1",
		titleSource: "default",
		createdAt: 1,
		updatedAt: 2,
		messages: [],
	};
}

function createAssistantMessage(): PetChatMessage {
	return {
		id: "message-1",
		role: "pet",
		text: "好的",
		includeInAiHistory: true,
		createdAt: 3,
	};
}

function createDependencies(session: PetChatSession) {
	const operations: Promise<void>[] = [];
	const appendActionEvent = vi.fn(async () => undefined);
	const ensureSessionPersisted = vi.fn(async () => undefined);
	const conversationStore = {
		appendActionEvent,
	} as unknown as ConversationStore;
	const persistence = {
		queue(operation: () => Promise<void>) {
			operations.push(operation());
		},
		ensureSessionPersisted,
	} as unknown as PetChatPersistenceController;

	return {
		dependencies: {
			conversationStore,
			persistence,
			getSessionById: () => session,
		},
		appendActionEvent,
		ensureSessionPersisted,
		flush: () => Promise.all(operations),
	};
}

describe("pet-chat-action-event-persistence", () => {
	it("persists emotion suggestion action events", async () => {
		const session = createSession();
		const assistantMessage = createAssistantMessage();
		const { dependencies, appendActionEvent, ensureSessionPersisted, flush } = createDependencies(session);

		persistEmotionSuggestionActionEvent(dependencies, {
			session,
			assistantMessage,
			now: 20,
			event: {
				type: "pet-emotion-suggested",
				conversationId: session.id,
				emotion: "happy",
				intensity: "medium",
				reason: "assistant-reply",
			},
		});
		await flush();

		expect(ensureSessionPersisted).toHaveBeenCalledWith(session);
		expect(appendActionEvent).toHaveBeenCalledWith({
			sessionId: "session-1",
			messageId: "message-1",
			eventKind: "pet-emotion-suggested",
			emotion: "happy",
			status: "suggested",
			createdAt: "1970-01-01T00:00:00.020Z",
		});
	});

	it("persists pet action suggestion action events", async () => {
		const session = createSession();
		const assistantMessage = createAssistantMessage();
		const { dependencies, appendActionEvent, flush } = createDependencies(session);

		persistPetActionSuggestionActionEvent(dependencies, {
			session,
			assistantMessage,
			now: 30,
			event: {
				type: "pet-action-suggested",
				conversationId: session.id,
				intent: {
					schemaVersion: 1,
					conversationId: session.id,
					suiteId: "suite-1",
					source: "llm-tool-call",
					reason: "assistant-reply",
					actionToken: "wave",
					fallbackEmotion: "happy",
				},
			},
		});
		await flush();

		expect(appendActionEvent).toHaveBeenCalledWith({
			sessionId: "session-1",
			messageId: "message-1",
			eventKind: "pet-action-suggested",
			actionToken: "wave",
			emotion: "happy",
			status: "suggested",
			createdAt: "1970-01-01T00:00:00.030Z",
		});
	});

	it("skips persistence when no conversation store is configured", async () => {
		const session = createSession();
		const { dependencies, appendActionEvent, flush } = createDependencies(session);

		persistEmotionSuggestionActionEvent({
			...dependencies,
			conversationStore: undefined,
		}, {
			session,
			assistantMessage: undefined,
			event: {
				type: "pet-emotion-suggested",
				conversationId: session.id,
				emotion: "neutral",
				intensity: "low",
				reason: "assistant-reply",
			},
		});
		await flush();

		expect(appendActionEvent).not.toHaveBeenCalled();
	});
});
