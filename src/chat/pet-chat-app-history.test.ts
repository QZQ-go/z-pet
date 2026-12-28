// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createMemoryConversationStore } from "./conversation-memory-store";
import { createConversationStoreFromPetChatHistoryStore } from "./conversation-history-store-adapter";
import type { ConversationStore, MessageSearchResult } from "./conversation-store";
import type { ConversationTitleGenerator } from "./conversation-title-generator";
import type { PetChatResponderInput } from "./pet-chat-app";
import { createMemoryPetChatHistoryStore } from "./pet-chat-history-store";
import {
	createMemoryChatAttachmentStorageDriver,
	createSingleConversationHistoryStore,
	openSessionContextMenu,
	selectChatAttachment,
	streamEvents,
	useChatAppTestHarness,
	visibleMessageId,
	waitForHistoryHydration,
} from "./pet-chat-app-test-helpers";

function createDeferredSessionSearchFixture(): {
	store: ReturnType<typeof createMemoryConversationStore>;
	pendingResolvers: Array<(results: MessageSearchResult[]) => void>;
	result: MessageSearchResult;
} {
	const store = createMemoryConversationStore({
		activeSessionId: "session-1",
		sessions: [
			{
				id: "session-1",
				title: "当前会话",
				titleSource: "user-renamed",
				createdAt: "2026-04-30T10:00:00.000Z",
				updatedAt: "2026-04-30T10:01:00.000Z",
				currentMessageId: "message-1",
				messages: [{
					id: "message-1",
					sessionId: "session-1",
					role: "user",
					content: "当前正文",
					createdAt: "2026-04-30T10:00:00.000Z",
					includeInAiHistory: true,
				}],
			},
			{
				id: "session-2",
				title: "搜索结果会话",
				titleSource: "user-renamed",
				createdAt: "2026-04-30T09:00:00.000Z",
				updatedAt: "2026-04-30T09:01:00.000Z",
				currentMessageId: "message-2",
				messages: [{
					id: "message-2",
					sessionId: "session-2",
					role: "user",
					content: "工作结果正文",
					createdAt: "2026-04-30T09:00:00.000Z",
					includeInAiHistory: true,
				}],
			},
		],
	});
	const pendingResolvers: Array<(results: MessageSearchResult[]) => void> = [];
	vi.spyOn(store, "searchMessages").mockImplementation(() => new Promise((resolve) => {
		pendingResolvers.push(resolve);
	}));

	return {
		store,
		pendingResolvers,
		result: {
			sessionId: "session-2",
			sessionTitle: "搜索结果会话",
			message: {
				id: "message-2",
				sessionId: "session-2",
				role: "user",
				content: "工作结果正文",
				createdAt: "2026-04-30T09:00:00.000Z",
				includeInAiHistory: true,
			},
		},
	};
}

describe("pet-chat-app", () => {
	const mountChatApp = useChatAppTestHarness();

	it("forks an untagged legacy session before sending and omits its history", async () => {
		const root = document.createElement("div");
		const observed: PetChatResponderInput[] = [];
		const responder = (input: PetChatResponderInput) => {
			observed.push(input);
			return streamEvents([
				{
					type: "chat-started",
					conversationId: input.conversationId ?? "",
					messageId: input.messageId ?? "reply-1",
					suiteId: "suite-b",
					providerId: "mock",
					modelId: "mock",
				},
				{ type: "chat-text-delta", conversationId: input.conversationId ?? "", messageId: input.messageId ?? "reply-1", delta: "收到。" },
				{ type: "chat-completed", conversationId: input.conversationId ?? "", messageId: input.messageId ?? "reply-1" },
			]);
		};
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "legacy-session",
			sessions: [{
				id: "legacy-session",
				title: "旧会话",
				titleSource: "default",
				createdAt: "2026-05-01T00:00:00.000Z",
				updatedAt: "2026-05-01T00:01:00.000Z",
				messages: [{
					id: "legacy-message",
					sessionId: "legacy-session",
					role: "user",
					content: "不应带入新套组",
					createdAt: "2026-05-01T00:01:00.000Z",
					includeInAiHistory: true,
				}],
			}],
		});
		mountChatApp(root, {
			conversationStore,
			respond: responder,
			companionIdentity: { name: "B", suiteId: "suite-b" },
		});
		await vi.waitFor(() => expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain("旧会话"));
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) throw new Error("Expected chat input");
		input.value = "新套组消息";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")?.click();
		await vi.waitFor(() => expect(observed).toHaveLength(1));
		expect(observed[0]?.messages.map((message) => message.content)).toEqual(["新套组消息"]);
		expect(observed[0]?.conversationId).not.toBe("legacy-session");
	});

	it("does not make a foreign suite the active session after history hydration", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "suite-a-session",
			sessions: [{
				id: "suite-a-session",
				title: "A 套组历史",
				titleSource: "default",
				suiteId: "suite-a",
				createdAt: "2026-05-01T00:00:00.000Z",
				updatedAt: "2026-05-01T00:01:00.000Z",
				messages: [{
					id: "suite-a-message",
					sessionId: "suite-a-session",
					role: "user",
					content: "A 的历史",
					createdAt: "2026-05-01T00:01:00.000Z",
					includeInAiHistory: true,
				}],
			}],
		});
		mountChatApp(root, { conversationStore, companionIdentity: { name: "B", suiteId: "suite-b" } });
		await vi.waitFor(() => expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("ready"));
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).not.toContain("A 套组历史");
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("A 的历史");
		expect(root.querySelector("[data-chat-empty-note]")?.textContent).toContain("今天想聊什么？");
	});

	it("marks conversation history as loading while an async store hydrates", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			sessions: [
				{
					id: "session-1",
					title: "稍后恢复的对话",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:00:00.000Z",
					messages: [],
				},
			],
		});

		mountChatApp(root, { conversationStore });

		expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("loading");
		expect(root.querySelector("[data-chat-history-summary]")?.textContent).toContain(
			"正在加载历史",
		);

		await vi.waitFor(() => {
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("ready");
		});
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
			"稍后恢复的对话",
		);
	});

	it("keeps a temporary conversation mounted when async history loading fails", async () => {
		const root = document.createElement("div");
		const failingStore: ConversationStore = {
			...createMemoryConversationStore(),
			listSessions: async () => {
				throw new Error("database unavailable");
			},
			getSession: async () => undefined,
			createSession: async () => {
				throw new Error("database unavailable");
			},
			renameSession: async () => undefined,
			updateSessionTitle: async () => ({ applied: false }),
			setSessionModel: async () => undefined,
			deleteSession: async () => undefined,
			appendMessage: async () => {
				throw new Error("database unavailable");
			},
			updateMessageContent: async () => undefined,
			setCurrentMessage: async () => undefined,
			getActiveSessionId: async () => undefined,
			setActiveSession: async () => undefined,
			searchMessages: async () => [],
			getAiFailureDiagnostics: async () => [],
			appendActionEvent: async () => {
				throw new Error("database unavailable");
			},
			listActionEvents: async () => [],
		};

		mountChatApp(root, { conversationStore: failingStore });

		await vi.waitFor(() => {
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("failed");
		});
		expect(root.querySelector("[data-chat-history-summary]")?.textContent).toContain(
			"历史加载失败",
		);
		expect(root.querySelector("[data-chat-empty-note]")?.textContent).toContain(
			"今天想聊什么？",
		);
	});

	it("filters the conversation rail by title or message preview", async () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.advanceTimersByTimeAsync(650);
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();

		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.value = "工作";
		search.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelectorAll("[data-chat-session-search-list] [data-chat-session-row]")).toHaveLength(1);
		expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain(
			"今天一起工作吗？",
		);
		expect(root.querySelector("[data-chat-history-summary]")?.textContent).toContain(
			"2 / 2 段对话",
		);

		const nextSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!nextSearch) {
			throw new Error("Expected session search to remount");
		}

		nextSearch.value = "不存在";
		nextSearch.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelectorAll("[data-chat-session-search-list] [data-chat-session-row]")).toHaveLength(0);
		expect(root.querySelector("[data-chat-session-search-list] [data-chat-session-empty]")?.textContent).toContain(
			"没有找到匹配的会话",
		);
	});

	it("closes the conversation search dialog with Escape after results are shown", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.advanceTimersByTimeAsync(650);
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();

		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.value = "工作";
		search.dispatchEvent(new Event("input", { bubbles: true }));

		const resultSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!resultSearch) {
			throw new Error("Expected session search to remount with results");
		}

		expect(root.querySelector("[data-chat-session-search-dialog]")?.textContent).toContain("搜索结果");
		resultSearch.addEventListener("keydown", (event) => event.stopPropagation(), { once: true });
		resultSearch.dispatchEvent(new KeyboardEvent("keydown", {
			bubbles: true,
			key: "Escape",
		}));

		expect(root.querySelector("[data-chat-session-search-dialog]")).toBeNull();
		expect(root.querySelector("[data-chat-session-search]")).toBeNull();
	});

	it("closes the conversation search dialog with Escape when focus leaves the dialog", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.advanceTimersByTimeAsync(650);
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();

		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.value = "工作";
		search.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector("[data-chat-session-search-dialog]")?.textContent).toContain("搜索结果");
		document.body.focus();
		document.body.dispatchEvent(new KeyboardEvent("keydown", {
			bubbles: true,
			key: "Escape",
		}));

		expect(root.querySelector("[data-chat-session-search-dialog]")).toBeNull();
	});

	it("keeps the conversation search input mounted during input method composition", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.advanceTimersByTimeAsync(650);
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();

		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.focus();
		search.dispatchEvent(new Event("compositionstart", { bubbles: true }));
		search.value = "gong";
		const composingInput = new InputEvent("input", {
			bubbles: true,
			data: "gong",
			isComposing: true,
		});
		search.dispatchEvent(composingInput);

		expect(root.querySelector("[data-chat-session-search]")).toBe(search);
		expect(root.querySelector("[data-chat-session-search-dialog]")?.textContent).toContain("近期对话");

		search.value = "工作";
		search.setSelectionRange(1, 2, "backward");
		search.dispatchEvent(new Event("compositionend", { bubbles: true }));

		const committedSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		expect(committedSearch).not.toBe(search);
		expect(document.activeElement).toBe(committedSearch);
		expect([committedSearch?.selectionStart, committedSearch?.selectionEnd, committedSearch?.selectionDirection]).toEqual([1, 2, "backward"]);
		expect(root.querySelector("[data-chat-session-search-dialog]")?.textContent).toContain("搜索结果");
		expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain(
			"今天一起工作吗？",
		);
	});

	it("defers an async session search result until composition is confirmed", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const { store, pendingResolvers, result } = createDeferredSessionSearchFixture();
		mountChatApp(root, { conversationStore: store });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("当前正文");
		});
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();
		const initialSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!initialSearch) throw new Error("Expected session search to mount");

		initialSearch.value = "工作";
		initialSearch.dispatchEvent(new Event("input", { bubbles: true }));
		expect(pendingResolvers).toHaveLength(1);
		const composingSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!composingSearch) throw new Error("Expected session search after query commit");
		composingSearch.focus();
		composingSearch.dispatchEvent(new Event("compositionstart", { bubbles: true }));
		composingSearch.value = "工作jieguo";
		composingSearch.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));

		pendingResolvers.shift()?.([result]);
		await Promise.resolve();
		await Promise.resolve();
		expect(root.querySelector<HTMLInputElement>("[data-chat-session-search]")).toBe(composingSearch);
		expect(composingSearch.value).toBe("工作jieguo");

		composingSearch.value = "工作结果";
		composingSearch.setSelectionRange(1, 3, "backward");
		composingSearch.dispatchEvent(new Event("compositionend", { bubbles: true }));
		expect(root.querySelector<HTMLInputElement>("[data-chat-session-search]")).not.toBe(composingSearch);
		expect(pendingResolvers).toHaveLength(1);
		pendingResolvers.shift()?.([result]);
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain("工作结果正文");
		});
	});

	it("flushes a deferred async session search result when composition is cancelled", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const { store, pendingResolvers, result } = createDeferredSessionSearchFixture();
		mountChatApp(root, { conversationStore: store });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("当前正文");
		});
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();
		const initialSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!initialSearch) throw new Error("Expected session search to mount");

		initialSearch.value = "工作";
		initialSearch.dispatchEvent(new Event("input", { bubbles: true }));
		expect(pendingResolvers).toHaveLength(1);
		const composingSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!composingSearch) throw new Error("Expected session search after query commit");
		composingSearch.focus();
		composingSearch.dispatchEvent(new Event("compositionstart", { bubbles: true }));
		composingSearch.value = "工作中";
		composingSearch.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));

		pendingResolvers.shift()?.([result]);
		await Promise.resolve();
		await Promise.resolve();
		expect(root.querySelector<HTMLInputElement>("[data-chat-session-search]")).toBe(composingSearch);

		composingSearch.value = "工作";
		composingSearch.dispatchEvent(new Event("compositionend", { bubbles: true }));
		expect(root.querySelector<HTMLInputElement>("[data-chat-session-search]")).not.toBe(composingSearch);
		expect(pendingResolvers).toHaveLength(0);
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain("工作结果正文");
		});
	});

	it("starts a new conversation while keeping the previous chat selectable in history", async () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.advanceTimersByTimeAsync(650);

		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();

		const activeMessages = root.querySelector("[data-chat-messages]");
		expect(root.querySelector("[data-chat-empty-note]")?.textContent).toContain(
			"今天想聊什么？",
		);
		expect(activeMessages?.textContent).not.toContain("今天一起工作吗？");
		expect(root.querySelectorAll("[data-chat-session-row]")).toHaveLength(2);
		expect(
			root.querySelector("[data-chat-history-panel]")?.textContent,
		).toContain("今天一起工作吗？");

		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		expect(root.querySelectorAll("[data-chat-session-row]")).toHaveLength(2);

		const archivedSession = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"),
		).find((row) => row.textContent?.includes("今天一起工作吗？"));
		archivedSession?.click();

		expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
			"今天一起工作吗？",
		);
		expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
			"我听到啦。等接上模型后，我就能更认真地陪你聊天了。",
		);
	});

	it("loads existing conversations from a chat history store", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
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
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(
				root.querySelector("[data-chat-history-panel]")?.textContent,
			).toContain("今天一起工作吗？");
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"今天一起工作吗？",
			);
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"当然，我们一起工作。",
			);
		});
		expect(
			root.querySelector("[data-chat-messages]")?.textContent,
		).not.toContain("你好呀，我在这里。");
	});

	it("switches between conversations restored from a chat history store", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					title: "第一段对话",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "第一段对话",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "第一段回复",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "第二段对话",
					createdAt: "2026-04-30T10:02:00.000Z",
					updatedAt: "2026-04-30T10:03:00.000Z",
					currentMessageId: "message-4",
					messages: [
						{
							id: "message-3",
							role: "user",
							content: "第二段对话",
							createdAt: "2026-04-30T10:02:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							role: "assistant",
							content: "第二段回复",
							createdAt: "2026-04-30T10:03:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第二段对话",
			);
		});
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"第一段对话",
		);

		const firstConversation = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"),
		).find((row) => row.textContent?.includes("第一段对话"));

		if (!firstConversation) {
			throw new Error("Expected first persisted conversation to be rendered");
		}

		firstConversation.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第一段对话",
			);
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第一段回复",
			);
		});
		const rowsAfterSwitch = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"),
		);
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"第二段对话",
		);
		expect(
			root
				.querySelector<HTMLButtonElement>('[data-chat-session-id="session-1"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(rowsAfterSwitch[0]?.dataset.chatSessionId).toBe("session-2");
		expect(rowsAfterSwitch[1]?.dataset.chatSessionId).toBe("session-1");
	});

	it("keeps the selected restored conversation when the chat app remounts", async () => {
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					title: "第一段对话",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "第一段对话",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "第一段回复",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "第二段对话",
					createdAt: "2026-04-30T10:02:00.000Z",
					updatedAt: "2026-04-30T10:03:00.000Z",
					currentMessageId: "message-4",
					messages: [
						{
							id: "message-3",
							role: "user",
							content: "第二段对话",
							createdAt: "2026-04-30T10:02:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							role: "assistant",
							content: "第二段回复",
							createdAt: "2026-04-30T10:03:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
					],
				},
			],
		});
		const firstMount = document.createElement("div");

		mountChatApp(firstMount, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(firstMount.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"第一段对话",
			);
		});
		const firstConversation = Array.from(
			firstMount.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"),
		).find((row) => row.textContent?.includes("第一段对话"));

		if (!firstConversation) {
			throw new Error("Expected first persisted conversation to be rendered");
		}

		firstConversation.click();
		await vi.waitFor(() => {
			expect(chatHistoryStore.getSnapshot().activeSessionId).toBe("session-1");
		});

		const secondMount = document.createElement("div");
		mountChatApp(secondMount, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(secondMount.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第一段对话",
			);
		});
		expect(secondMount.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"第二段对话",
		);
		expect(
			secondMount
				.querySelector<HTMLButtonElement>('[data-chat-session-id="session-1"]')
				?.getAttribute("aria-current"),
		).toBe("page");
	});

	it("saves new simulated conversations to the chat history store", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore();

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });
		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.advanceTimersByTimeAsync(650);

		const snapshot = chatHistoryStore.getSnapshot();
		expect(snapshot.sessions).toHaveLength(1);
		expect(snapshot.sessions[0]?.title).toBe("今天一起工作吗？");
		expect(
			snapshot.sessions[0]?.messages.map((message) => ({
				role: message.role,
				content: message.content,
				includeInAiHistory: message.includeInAiHistory,
				parentId: message.parentId,
			})),
		).toEqual([
			{
				role: "user",
				content: "今天一起工作吗？",
				includeInAiHistory: true,
				parentId: undefined,
			},
			{
				role: "assistant",
				content: "我听到啦。等接上模型后，我就能更认真地陪你聊天了。",
				includeInAiHistory: true,
				parentId: visibleMessageId(root),
			},
		]);
		expect(snapshot.sessions[0]?.currentMessageId).toBe(visibleMessageId(root, 1));
	});

	it("removes the document search Escape capture on dispose so stale mounts stay inert", async () => {
		const staleRoot = document.createElement("div");
		document.body.append(staleRoot);
		const staleController = mountChatApp(staleRoot, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(createSingleConversationHistoryStore()),
			layoutVariant: "classic",
		});
		await vi.waitFor(() => {
			expect(staleRoot.querySelector("[data-chat-history-panel]")?.textContent).toContain("工作搭子");
		});
		staleRoot.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")!.click();
		await vi.waitFor(() => {
			expect(staleRoot.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
		});

		// 重复 dispose 必须安全；此后旧实例不再响应 document 捕获的 Escape。
		staleController.dispose();
		staleController.dispose();

		const liveRoot = document.createElement("div");
		document.body.append(liveRoot);
		mountChatApp(liveRoot, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(createSingleConversationHistoryStore()),
			layoutVariant: "classic",
		});
		await vi.waitFor(() => {
			expect(liveRoot.querySelector("[data-chat-history-panel]")?.textContent).toContain("工作搭子");
		});
		liveRoot.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")!.click();
		await vi.waitFor(() => {
			expect(liveRoot.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
		});

		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

		// 只有当前实例响应：live 关闭搜索对话框，已卸载实例的对话框保持原状。
		await vi.waitFor(() => {
			expect(liveRoot.querySelector("[data-chat-session-search-dialog]")).toBeNull();
		});
		expect(staleRoot.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
	});

	it("releases the document search Escape capture on pagehide", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(createSingleConversationHistoryStore()),
			layoutVariant: "classic",
		});
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain("工作搭子");
		});
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")!.click();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
		});

		window.dispatchEvent(new Event("pagehide"));

		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
		expect(root.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
	});

	it("hydrates existing conversations from an async conversation store", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "异步会话",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							sessionId: "session-1",
							role: "user",
							content: "从 ConversationStore 读取",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							sessionId: "session-1",
							role: "assistant",
							content: "异步历史已恢复。",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"异步历史已恢复。",
			);
		});
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
			"异步会话",
		);
	});

	it("loads only the active conversation body from an async conversation store until switching sessions", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "当前会话",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:02:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							sessionId: "session-1",
							role: "user",
							content: "当前正文",
							createdAt: "2026-04-30T10:01:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							sessionId: "session-1",
							role: "assistant",
							content: "只应先加载当前会话。",
							createdAt: "2026-04-30T10:02:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "稍后再读",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T09:00:00.000Z",
					updatedAt: "2026-04-30T09:02:00.000Z",
					currentMessageId: "message-4",
					messages: [
						{
							id: "message-3",
							sessionId: "session-2",
							role: "user",
							content: "非当前正文",
							createdAt: "2026-04-30T09:01:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							sessionId: "session-2",
							role: "assistant",
							content: "切换后才加载这一段。",
							createdAt: "2026-04-30T09:02:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
					],
				},
			],
		});
		const getSession = vi.spyOn(conversationStore, "getSession");

		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("只应先加载当前会话。");
		});
		expect(getSession).toHaveBeenCalledTimes(1);
		expect(getSession).toHaveBeenCalledWith({ sessionId: "session-1" });
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain("稍后再读");
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).not.toContain("切换后才加载这一段。");
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("切换后才加载这一段。");

		const laterSessionButton = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"))
			.find((button) => button.dataset.chatSessionId === "session-2");

		if (!laterSessionButton) {
			throw new Error("Expected second session row to render");
		}

		laterSessionButton.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("切换后才加载这一段。");
		});
		expect(getSession).toHaveBeenCalledTimes(2);
		expect(getSession).toHaveBeenLastCalledWith({ sessionId: "session-2" });
	});

	it("searches database messages without hydrating every conversation body", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "当前会话",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:02:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							sessionId: "session-1",
							role: "user",
							content: "当前正文",
							createdAt: "2026-04-30T10:01:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							sessionId: "session-1",
							role: "assistant",
							content: "活动会话回复",
							createdAt: "2026-04-30T10:02:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "稍后再读",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T09:00:00.000Z",
					updatedAt: "2026-04-30T09:03:00.000Z",
					currentMessageId: "message-5",
					messages: [
						{
							id: "message-3",
							sessionId: "session-2",
							role: "user",
							content: "这条旧消息包含 sqlite 迁移线索",
							createdAt: "2026-04-30T09:01:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							sessionId: "session-2",
							role: "assistant",
							content: "中间回复",
							createdAt: "2026-04-30T09:02:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
						{
							id: "message-5",
							sessionId: "session-2",
							role: "assistant",
							content: "最近普通回复",
							createdAt: "2026-04-30T09:03:00.000Z",
							parentId: "message-4",
							includeInAiHistory: true,
						},
					],
				},
			],
		});
		const getSession = vi.spyOn(conversationStore, "getSession");
		const searchMessages = vi.spyOn(conversationStore, "searchMessages");

		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("活动会话回复");
		});
		expect(getSession).toHaveBeenCalledTimes(1);

		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();
		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.focus();
		search.value = "sqlite";
		search.setSelectionRange(2, 5, "backward");
		search.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector("[data-chat-session-search-summary]")?.textContent).toContain(
			"正在搜索本机消息",
		);

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain("稍后再读");
			expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain("sqlite 迁移线索");
		});
		const resultSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		expect(document.activeElement).toBe(resultSearch);
		expect([resultSearch?.selectionStart, resultSearch?.selectionEnd, resultSearch?.selectionDirection]).toEqual([2, 5, "backward"]);
		expect(root.querySelectorAll("[data-chat-session-search-list] [data-chat-session-row]")).toHaveLength(1);
		expect(root.querySelector("[data-chat-session-search-summary]")?.textContent).toContain(
			"命中 1 条消息",
		);
		expect(searchMessages).toHaveBeenCalledWith({ query: "sqlite", limit: 40 });
		expect(getSession).toHaveBeenCalledTimes(1);
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("sqlite 迁移线索");
	});

	it("persists simulated conversations through async conversation store operations", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();

		mountChatApp(root, { conversationStore });
		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "异步 store 会保存吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.advanceTimersByTimeAsync(650);
		await vi.waitFor(async () => {
			const summaries = await conversationStore.listSessions();
			expect(summaries).toHaveLength(1);
			expect(summaries[0]).toMatchObject({
				title: "异步 store 会保存吗？",
				messageCount: 2,
			});
		});

		const [summary] = await conversationStore.listSessions();
		const session = summary
			? await conversationStore.getSession({ sessionId: summary.id })
			: undefined;

		expect(await conversationStore.getActiveSessionId()).toBe(summary?.id);
		expect(session?.messages.map((message) => ({
			role: message.role,
			content: message.content,
			parentId: message.parentId,
		}))).toEqual([
			{
				role: "user",
				content: "异步 store 会保存吗？",
				parentId: undefined,
			},
			{
				role: "assistant",
				content: "我听到啦。等接上模型后，我就能更认真地陪你聊天了。",
				parentId: visibleMessageId(root),
			},
		]);
		expect(session?.currentMessageId).toBe(visibleMessageId(root, 1));
	});

	it("promotes a persisted empty conversation to a first-message fallback title", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();

		await conversationStore.createSession({
			id: "session-1",
			title: "未命名会话",
			titleSource: "default",
			createdAt: "2026-06-01T01:00:00.000Z",
		});
		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("ready");
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "未命名会话",
				titleSource: "default",
			});
		});

		input.value = "帮我整理今天的素材导入路线";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "帮我整理今天的素材导入路线",
				titleSource: "first-user-message",
			});
		});
		expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain(
			"帮我整理今天的素材导入路线",
		);
	});

	it("uses a non-empty fallback title for image-only first messages", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const attachmentStorage = createMemoryChatAttachmentStorageDriver();
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai-compatible__gpt-4o__",
			configurations: [
				{
					id: "openai-compatible__gpt-4o__",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-4o",
					apiFormat: "openai-responses",
					models: [{ id: "gpt-4o", label: "GPT-4o", enabled: true, supportsVision: true }],
				},
			],
		});

		mountChatApp(root, { conversationStore, aiSettingsStore, attachmentStorage });
		await selectChatAttachment(root, [
			new File(["image"], "sketch.png", { type: "image/png" }),
		]);
		root.querySelector<HTMLButtonElement>("[data-chat-send]")?.click();

		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "图片对话",
				titleSource: "first-user-message",
			});
		});
	});

	it("does not replace a user-renamed title with later first-message fallback", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();

		await conversationStore.createSession({
			id: "session-1",
			title: "我的固定标题",
			titleSource: "user-renamed",
			createdAt: "2026-06-01T01:00:00.000Z",
		});
		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain("我的固定标题");
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "这条消息不该覆盖标题";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const session = await conversationStore.getSession({ sessionId: "session-1" });
			expect(session?.messages.some((message) => message.content === "这条消息不该覆盖标题")).toBe(true);
		});
		expect(await conversationStore.getSession({ sessionId: "session-1" })).toMatchObject({
			title: "我的固定标题",
			titleSource: "user-renamed",
		});
	});

	it("persists streamed assistant deltas by appending once and updating content", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const appendMessage = vi.spyOn(conversationStore, "appendMessage");
		const updateMessageContent = vi.spyOn(conversationStore, "updateMessageContent");

		mountChatApp(root, {
			conversationStore,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "第一段",
				},
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "，第二段",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});
		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "请流式回答";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第一段，第二段",
			);
		});
		await vi.waitFor(() => {
			expect(updateMessageContent).toHaveBeenCalledWith(expect.objectContaining({
				content: "第一段，第二段",
				messageId: visibleMessageId(root, 1),
			}));
		});

		const summaries = await conversationStore.listSessions();
		const session = summaries[0]
			? await conversationStore.getSession({ sessionId: summaries[0].id })
			: undefined;

		expect(appendMessage).toHaveBeenCalledTimes(2);
		expect(updateMessageContent).toHaveBeenCalledTimes(1);
		expect(session?.messages.map((message) => message.content)).toEqual([
			"请流式回答",
			"第一段，第二段",
		]);
		expect(session?.messages[1]?.metadata).toMatchObject({ status: "completed" });
	});

	it("generates an AI title after the first assistant reply without adding chat messages", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const titleGenerator = vi.fn<ConversationTitleGenerator>(async () => ({
			status: "generated",
			title: "素材导入路线",
			modelId: "title-mini",
		}));

		mountChatApp(root, {
			conversationStore,
			titleGenerator,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "可以先整理导入、抠图和导出步骤。",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});

		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "帮我整理素材导入路线";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain(
				"素材导入路线",
			);
		});
		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "素材导入路线",
				titleSource: "ai-generated",
				titleGenerationModelId: "title-mini",
			});
		});
		const [summary] = await conversationStore.listSessions();
		const session = summary
			? await conversationStore.getSession({ sessionId: summary.id })
			: undefined;

		expect(titleGenerator).toHaveBeenCalledWith(expect.objectContaining({
			fallbackTitle: "帮我整理素材导入路线",
			userMessage: expect.objectContaining({
				text: "帮我整理素材导入路线",
			}),
			assistantMessage: expect.objectContaining({
				text: "可以先整理导入、抠图和导出步骤。",
			}),
		}));
		expect(session?.messages.map((message) => message.content)).toEqual([
			"帮我整理素材导入路线",
			"可以先整理导入、抠图和导出步骤。",
		]);
	});

	it("does not apply a stale generated title after the user renames the session", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		let resolveTitle: ((value: Awaited<ReturnType<ConversationTitleGenerator>>) => void) | undefined;
		const titleGenerator = vi.fn<ConversationTitleGenerator>(() => new Promise((resolve) => {
			resolveTitle = resolve;
		}));

		mountChatApp(root, {
			conversationStore,
			titleGenerator,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "好的，我来整理。",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});

		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "帮我写项目复盘";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(titleGenerator).toHaveBeenCalledTimes(1);
		});

		const [summary] = await conversationStore.listSessions();
		if (!summary) {
			throw new Error("Expected persisted session");
		}
		openSessionContextMenu(root, summary.id);
		root.querySelector<HTMLButtonElement>("[data-chat-session-rename]")?.click();
		const renameInput = root.querySelector<HTMLInputElement>("[data-chat-rename-input]");
		const renameForm = root.querySelector<HTMLFormElement>("[data-chat-rename-form]");
		if (!renameInput || !renameForm) {
			throw new Error("Expected rename form to mount");
		}
		renameInput.value = "我的手动标题";
		renameInput.dispatchEvent(new Event("input", { bubbles: true }));
		renameForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

		resolveTitle?.({
			status: "generated",
			title: "AI 复盘标题",
			modelId: "title-mini",
		});

		await vi.waitFor(async () => {
			expect(await conversationStore.getSession({ sessionId: summary.id })).toMatchObject({
				title: "我的手动标题",
				titleSource: "user-renamed",
			});
		});
		expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain(
			"我的手动标题",
		);
		expect(root.querySelector("[data-chat-session-list]")?.textContent).not.toContain(
			"AI 复盘标题",
		);
	});

	it("keeps the fallback title and records a low-sensitive error code when title generation fails", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const titleGenerator = vi.fn<ConversationTitleGenerator>(async () => ({
			status: "failed",
			errorCode: "provider-unavailable",
			modelId: "title-mini",
		}));

		mountChatApp(root, {
			conversationStore,
			titleGenerator,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "我先给你列一版。",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});

		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "整理今天的复盘";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "整理今天的复盘",
				titleSource: "first-user-message",
				titleGenerationErrorCode: "provider-unavailable",
				titleGenerationModelId: "title-mini",
			});
		});
		const [summary] = await conversationStore.listSessions();
		const session = summary
			? await conversationStore.getSession({ sessionId: summary.id })
			: undefined;

		expect(session?.messages.map((message) => message.content)).toEqual([
			"整理今天的复盘",
			"我先给你列一版。",
		]);
		expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain(
			"整理今天的复盘",
		);
		expect(root.querySelector("[data-chat-session-list]")?.textContent).not.toContain(
			"provider-unavailable",
		);
	});
});
