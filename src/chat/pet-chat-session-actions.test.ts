import { describe, expect, it } from "vitest";
import type { PetChatSession } from "./pet-chat-session-state";
import {
	getEditableUserMessage,
	prepareSessionRegenerateFromMessage,
	prepareSessionRetryFromMessage,
	setSessionCurrentBranchFromMessage,
	switchSessionSiblingBranch,
} from "./pet-chat-session-actions";

function createBranchSession(): PetChatSession {
	return {
		id: "session-1",
		titleSource: "default",
		createdAt: 1,
		updatedAt: 1,
		currentMessageId: "message-4",
		messages: [
			{
				id: "message-1",
				role: "user",
				text: "根问题",
				includeInAiHistory: true,
				createdAt: 1,
			},
			{
				id: "message-2",
				role: "pet",
				text: "旧回答",
				includeInAiHistory: true,
				createdAt: 2,
				parentId: "message-1",
			},
			{
				id: "message-3",
				role: "pet",
				text: "新回答",
				includeInAiHistory: true,
				createdAt: 3,
				parentId: "message-1",
			},
			{
				id: "message-4",
				role: "user",
				text: "追问",
				includeInAiHistory: true,
				createdAt: 4,
				parentId: "message-3",
			},
		],
	};
}

describe("pet-chat-session-actions", () => {
	it("switches sibling branches and follows the selected branch to its latest child", () => {
		const session = createBranchSession();

		expect(switchSessionSiblingBranch(session, "message-3", -1, 10)).toBe(true);

		expect(session.currentMessageId).toBe("message-2");
		expect(session.previewText).toBe("旧回答");
		expect(session.messageCount).toBe(4);
		expect(session.updatedAt).toBe(10);
		expect(switchSessionSiblingBranch(session, "message-2", -1, 11)).toBe(false);
	});

	it("sets the current branch from a message and descends to the latest child", () => {
		const session = createBranchSession();

		expect(setSessionCurrentBranchFromMessage(session, "message-3", 20)).toBe(true);

		expect(session.currentMessageId).toBe("message-4");
		expect(session.previewText).toBe("追问");
		expect(session.updatedAt).toBe(20);
		expect(setSessionCurrentBranchFromMessage(session, "missing", 21)).toBe(false);
	});

	it("prepares retry and regenerate from assistant messages only", () => {
		const session = createBranchSession();

		expect(prepareSessionRetryFromMessage(session, "message-3", 30)).toBe(true);
		expect(session.currentMessageId).toBe("message-1");
		expect(session.updatedAt).toBe(30);
		expect(prepareSessionRetryFromMessage(session, "message-4", 31)).toBe(false);

		session.messages.push({
			id: "message-5",
			role: "pet",
			text: "错误",
			includeInAiHistory: false,
			createdAt: 5,
			parentId: "message-4",
			errorKind: "provider-unavailable",
		});

		expect(prepareSessionRegenerateFromMessage(session, "message-5", 32)).toBe(false);
		expect(prepareSessionRegenerateFromMessage(session, "message-3", 33)).toBe(true);
		expect(session.currentMessageId).toBe("message-1");
		expect(session.updatedAt).toBe(33);
	});

	it("returns editable user messages only", () => {
		const session = createBranchSession();

		expect(getEditableUserMessage(session, "message-4")?.text).toBe("追问");
		expect(getEditableUserMessage(session, "message-3")).toBeUndefined();
		expect(getEditableUserMessage(session, "missing")).toBeUndefined();
	});
});
