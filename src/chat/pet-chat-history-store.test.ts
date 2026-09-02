import { describe, expect, test } from "vitest";

import {
	createMemoryPetChatHistoryStore,
	createStoragePetChatHistoryStore,
	MAX_PET_CHAT_HISTORY_MESSAGES_PER_SESSION,
	MAX_PET_CHAT_HISTORY_SESSIONS,
	PET_CHAT_HISTORY_KEY,
	sanitizePetChatHistorySnapshot,
} from "./pet-chat-history-store";

function createStorageStub(): Storage {
	const map = new Map<string, string>();

	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key) {
			return map.get(key) ?? null;
		},
		key(index) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key) {
			map.delete(key);
		},
		setItem(key, value) {
			map.set(key, value);
		},
	};
}

describe("pet chat history store", () => {
	test("creates an empty versioned chat history snapshot by default", () => {
		const store = createMemoryPetChatHistoryStore();

		expect(store.getSnapshot()).toEqual({
			schemaVersion: 1,
			sessions: [],
		});
	});

	test("persists sanitized sessions and messages without sensitive provider details", () => {
		const storage = createStorageStub();
		const store = createStoragePetChatHistoryStore(storage);

		store.setSnapshot({
			schemaVersion: 1,
			sessions: [
				{
					id: " session-1 ",
					title: "  今天一起工作吗？  ",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "今天一起工作吗？",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
							metadata: {
								authorization: "Bearer secret-token",
								rawProviderResponse: '{"apiKey":"secret-key"}',
							},
						},
						{
							id: "message-2",
							role: "assistant",
							content: "当然，我们一起工作。",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
							metadata: {
								provider: "openai-compatible",
								model: "openai/gpt-5.5",
								errorCode: "rate-limited",
								endpointKind: "chat-completions",
								baseURLOrigin: "https://api.example.com/v1",
								credentialSource: "z-pet-local-file",
								statusCode: 429,
								failureStage: "chat-request",
								apiKey: "secret-key-that-must-not-persist",
								localPath: "/Users/example/private/file.txt",
							},
						},
					],
					privatePath: "/Users/example/private/chat.json",
				},
			],
		});

		expect(store.getSnapshot()).toEqual({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					title: "今天一起工作吗？",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "今天一起工作吗？",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "当然，我们一起工作。",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
							metadata: {
								provider: "openai-compatible",
								model: "openai/gpt-5.5",
								errorCode: "rate-limited",
								endpointKind: "chat-completions",
								baseURLOrigin: "https://api.example.com/v1",
								credentialSource: "z-pet-local-file",
								statusCode: 429,
								failureStage: "chat-request",
							},
						},
					],
				},
			],
		});
		expect(storage.getItem(PET_CHAT_HISTORY_KEY)).not.toContain(
			"secret-key-that-must-not-persist",
		);
		expect(storage.getItem(PET_CHAT_HISTORY_KEY)).not.toContain(
			"Bearer secret-token",
		);
		expect(storage.getItem(PET_CHAT_HISTORY_KEY)).not.toContain(
			"/Users/example/private",
		);
	});

	test("recovers to an empty snapshot when stored JSON is corrupt without overwriting it", () => {
		const storage = createStorageStub();
		storage.setItem(PET_CHAT_HISTORY_KEY, "{not valid json");

		const store = createStoragePetChatHistoryStore(storage);

		expect(store.getSnapshot()).toEqual({
			schemaVersion: 1,
			sessions: [],
		});
		expect(storage.getItem(PET_CHAT_HISTORY_KEY)).toBe("{not valid json");
	});

	test("keeps chat usable when renderer storage read or write fails", () => {
		const readFailingStore = createStoragePetChatHistoryStore({
			getItem() {
				throw new Error("storage read unavailable");
			},
			setItem() {
				throw new Error("unused write");
			},
		});

		expect(readFailingStore.getSnapshot()).toEqual({
			schemaVersion: 1,
			sessions: [],
		});

		const writeFailingStore = createStoragePetChatHistoryStore({
			getItem() {
				return null;
			},
			setItem() {
				throw new Error("quota exceeded");
			},
		});

		expect(() => writeFailingStore.setSnapshot({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					title: "不会中断聊天",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:00:00.000Z",
					messages: [],
				},
			],
		})).not.toThrow();
		expect(writeFailingStore.getSnapshot()).toEqual({
			schemaVersion: 1,
			sessions: [],
		});
	});

	test("upserts and deletes sessions through the store API", () => {
		const store = createMemoryPetChatHistoryStore();

		store.upsertSession({
			id: "session-1",
			title: "旧标题",
			createdAt: "2026-04-30T10:00:00.000Z",
			updatedAt: "2026-04-30T10:00:00.000Z",
			messages: [],
		});
		store.upsertSession({
			id: "session-1",
			title: "新标题",
			createdAt: "2026-04-30T10:00:00.000Z",
			updatedAt: "2026-04-30T10:01:00.000Z",
			messages: [],
		});

		expect(store.getSnapshot().sessions).toEqual([
			{
				id: "session-1",
				title: "新标题",
				createdAt: "2026-04-30T10:00:00.000Z",
				updatedAt: "2026-04-30T10:01:00.000Z",
				messages: [],
			},
		]);

		store.deleteSession("session-1");

		expect(store.getSnapshot().sessions).toEqual([]);
	});

	test("normalizes legacy or malformed snapshots through the sanitizer", () => {
		expect(
			sanitizePetChatHistorySnapshot({
				sessions: [
					{
						id: 123,
						title: "",
						createdAt: "bad-date",
						updatedAt: "2026-04-30T10:00:00.000Z",
						messages: [
							{
								id: "message-1",
								role: "pet",
								text: "旧消息字段",
								createdAt: "bad-date",
							},
						],
					},
				],
			}),
		).toEqual({
			schemaVersion: 1,
			sessions: [
				{
					id: "123",
					title: "未命名会话",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:00:00.000Z",
					currentMessageId: "message-1",
					messages: [
						{
							id: "message-1",
							role: "assistant",
							content: "旧消息字段",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
					],
				},
			],
		});
	});

	test("limits stored history size and repairs parent links for retained messages", () => {
		const sessions = Array.from(
			{ length: MAX_PET_CHAT_HISTORY_SESSIONS + 5 },
			(_, sessionIndex) => ({
				id: `session-${sessionIndex + 1}`,
				title: `会话 ${sessionIndex + 1}`,
				createdAt: new Date(
					Date.UTC(2026, 3, sessionIndex + 1, 10),
				).toISOString(),
				updatedAt: new Date(
					Date.UTC(2026, 3, sessionIndex + 1, 10),
				).toISOString(),
				messages:
					sessionIndex === MAX_PET_CHAT_HISTORY_SESSIONS + 4
						? Array.from(
								{ length: MAX_PET_CHAT_HISTORY_MESSAGES_PER_SESSION + 2 },
								(_, messageIndex) => ({
									id: `message-${messageIndex + 1}`,
									role: messageIndex % 2 === 0 ? "user" : "assistant",
									content: `消息 ${messageIndex + 1}`,
									createdAt: "2026-04-30T10:00:00.000Z",
									parentId:
										messageIndex > 0 ? `message-${messageIndex}` : undefined,
									includeInAiHistory: true,
								}),
							)
						: [],
			}),
		);

		const snapshot = sanitizePetChatHistorySnapshot({
			schemaVersion: 1,
			sessions,
		});

		expect(snapshot.sessions).toHaveLength(MAX_PET_CHAT_HISTORY_SESSIONS);
		expect(snapshot.sessions[0]?.id).toBe(
			`session-${MAX_PET_CHAT_HISTORY_SESSIONS + 5}`,
		);
		expect(snapshot.sessions[snapshot.sessions.length - 1]?.id).toBe("session-6");
		expect(snapshot.sessions[0]?.messages).toHaveLength(
			MAX_PET_CHAT_HISTORY_MESSAGES_PER_SESSION,
		);
		expect(snapshot.sessions[0]?.messages[0]?.id).toBe("message-3");
		expect(snapshot.sessions[0]?.messages[0]).not.toHaveProperty("parentId");
		expect(snapshot.sessions[0]?.messages[1]).toMatchObject({
			id: "message-4",
			parentId: "message-3",
		});
		expect(snapshot.sessions[0]?.currentMessageId).toBe(
			`message-${MAX_PET_CHAT_HISTORY_MESSAGES_PER_SESSION + 2}`,
		);
	});
});
