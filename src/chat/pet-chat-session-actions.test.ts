import { describe, expect, it } from "vitest";
import type { PetChatSession } from "./pet-chat-session-state";
import {
	appendNewSession,
	deleteSessionAndResolveActive,
	findLatestEmptySession,
	getEditableUserMessage,
	prepareSessionRegenerateFromMessage,
	prepareSessionRetryFromMessage,
	renameSession,
	resolveNewSession,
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

	it("renames a session and clears automatic title metadata", () => {
		const session = {
			...createBranchSession(),
			title: "旧标题",
			titleSource: "ai-generated" as const,
			titleGeneratedAt: "2026-06-07T00:00:00.000Z",
			titleGenerationModelId: "title-model",
			titleGenerationErrorCode: "failed",
		};

		expect(renameSession(session, "  新标题  ", 40)).toBe(true);

		expect(session).toMatchObject({
			title: "新标题",
			titleSource: "user-renamed",
			updatedAt: 40,
		});
		expect(session.titleGeneratedAt).toBeUndefined();
		expect(session.titleGenerationModelId).toBeUndefined();
		expect(session.titleGenerationErrorCode).toBeUndefined();
		expect(renameSession(session, "   ", 41)).toBe(false);
	});

	it("appends new sessions through the provided factory", () => {
		const sessions: PetChatSession[] = [];
		const session = appendNewSession(sessions, () => createBranchSession());

		expect(sessions).toEqual([session]);
	});

	it("reuses the latest empty session instead of appending another blank one", () => {
		const sessions: PetChatSession[] = [
			{ ...createBranchSession(), id: "session-filled", updatedAt: 20 },
			{
				id: "session-empty-old",
				titleSource: "default",
				createdAt: 1,
				updatedAt: 1,
				messages: [],
				messageCount: 0,
				isHydrated: true,
			},
			{
				id: "session-empty-new",
				titleSource: "default",
				createdAt: 2,
				updatedAt: 3,
				messages: [],
				messageCount: 0,
				isHydrated: true,
			},
		];

		expect(findLatestEmptySession(sessions)?.id).toBe("session-empty-new");
		expect(resolveNewSession(sessions, () => ({ ...createBranchSession(), id: "session-created" }))).toEqual({
			session: sessions[2],
			created: false,
		});
		expect(sessions.map((session) => session.id)).toEqual([
			"session-filled",
			"session-empty-old",
			"session-empty-new",
		]);
	});

	it("creates a new session when all existing sessions contain conversation content", () => {
		const sessions: PetChatSession[] = [
			{ ...createBranchSession(), id: "session-filled", updatedAt: 20 },
		];

		expect(resolveNewSession(sessions, () => ({
			id: "session-created",
			titleSource: "default",
			createdAt: 30,
			updatedAt: 30,
			messages: [],
			messageCount: 0,
			isHydrated: true,
		}))).toEqual({
			session: sessions[1],
			created: true,
		});
		expect(sessions.map((session) => session.id)).toEqual([
			"session-filled",
			"session-created",
		]);
	});

	it("deletes sessions and resolves the next active session", () => {
		const sessions: PetChatSession[] = [
			{ ...createBranchSession(), id: "session-1", updatedAt: 1 },
			{ ...createBranchSession(), id: "session-2", updatedAt: 3 },
			{ ...createBranchSession(), id: "session-3", updatedAt: 2 },
		];

		expect(deleteSessionAndResolveActive(sessions, {
			deletedSessionId: "session-1",
			activeSessionId: "session-1",
			createSession: () => ({ ...createBranchSession(), id: "session-new" }),
		})).toMatchObject({
			deletedSession: { id: "session-1" },
			wasActiveSession: true,
			activeSessionId: "session-2",
		});
		expect(sessions.map((session) => session.id)).toEqual(["session-2", "session-3"]);

		expect(deleteSessionAndResolveActive(sessions, {
			deletedSessionId: "session-3",
			activeSessionId: "session-2",
			createSession: () => ({ ...createBranchSession(), id: "session-new" }),
		})).toMatchObject({
			deletedSession: { id: "session-3" },
			wasActiveSession: false,
			activeSessionId: "session-2",
		});
		expect(sessions.map((session) => session.id)).toEqual(["session-2"]);

		expect(deleteSessionAndResolveActive(sessions, {
			deletedSessionId: "session-2",
			activeSessionId: "session-2",
			createSession: () => ({ ...createBranchSession(), id: "session-new" }),
		})).toMatchObject({
			deletedSession: { id: "session-2" },
			wasActiveSession: true,
			activeSessionId: "session-new",
			createdSession: { id: "session-new" },
		});
		expect(sessions.map((session) => session.id)).toEqual(["session-new"]);
	});
});
