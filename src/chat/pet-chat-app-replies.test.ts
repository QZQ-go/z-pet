// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createMemoryConversationStore } from "./conversation-memory-store";
import { createConversationStoreFromPetChatHistoryStore } from "./conversation-history-store-adapter";
import type { PetChatResponder } from "./pet-chat-app";
import type { AssistantAppToolClient, AssistantTask } from "../assistant/assistant-client";
import { createMemoryPetChatHistoryStore } from "./pet-chat-history-store";
import { createFakePreferencesRepository } from "../state/pet-preferences-repository-fake";
import { createPetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { createPetPreferencesOperations } from "../state/pet-preferences-service-operations";
import {
	currentSessionId,
	findSessionRowByDataset,
	streamEvents,
	useChatAppTestHarness,
	visibleMessageId,
	waitForHistoryHydration,
} from "./pet-chat-app-test-helpers";

function createAssistantPreferences() {
	const petPreferencesRepositoryService = createPetPreferencesRepositoryService({ repository: createFakePreferencesRepository() });
	return { petPreferencesRepositoryService, petPreferencesOperations: createPetPreferencesOperations(petPreferencesRepositoryService) };
}

describe("pet-chat-app", () => {
	const mountChatApp = useChatAppTestHarness();

	it("adds a user message, typing state, and simulated pet reply", async () => {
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

		expect(input.value).toBe("");
		expect(send.disabled).toBe(true);
		expect(root.querySelector("[data-chat-send]")?.textContent).toContain(
			"思考中",
		);
		expect(root.textContent).toContain("今天一起工作吗？");
		expect(root.querySelector('[data-chat-message="user"]')?.getAttribute("aria-label")).toBe("你的消息");
		expect(root.querySelector("[data-chat-typing]")?.getAttribute("aria-label")).toBe("猫娘小Z正在回复");
		expect(root.querySelector(".pet-chat-message__avatar")).toBeNull();
		expect(root.querySelector("[data-chat-typing]")?.textContent).toContain(
			"正在想怎么回答",
		);

		await vi.advanceTimersByTimeAsync(650);

		expect(root.querySelector("[data-chat-typing]")).toBeNull();
		expect(root.textContent).toContain(
			"我听到啦。等接上模型后，我就能更认真地陪你聊天了。",
		);
	});

	it("routes user messages through an injected AI chat responder", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];
		const onPresenceFeedback = vi.fn();

		mountChatApp(root, {
			onPresenceFeedback,
			respond(input) {
				submittedMessages.push(input.messages);
				return streamEvents([
					{
						type: "chat-started",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						suiteId: "current-suite",
						providerId: "openai",
						modelId: "gpt-4o-mini",
					},
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "当然，",
					},
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "我们一起工作。",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		expect(root.querySelector("[data-chat-typing]")?.textContent).toContain(
			"正在想怎么回答",
		);

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
			expect(root.textContent).toContain("当然，我们一起工作。");
		});
		expect(onPresenceFeedback).toHaveBeenCalledWith(expect.objectContaining({
			type: "presence-started",
			slot: "thinking",
			conversationId: currentSessionId(root),
			messageId: visibleMessageId(root),
			turnId: expect.any(String),
		}));
		expect(onPresenceFeedback).toHaveBeenCalledWith(expect.objectContaining({
			type: "presence-ended",
			slot: "thinking",
			conversationId: currentSessionId(root),
			messageId: visibleMessageId(root),
			reason: "first-text-delta",
			turnId: expect.any(String),
		}));
		expect(submittedMessages).toEqual([
			[
				{
					role: "user",
					content: "今天一起工作吗？",
				},
			],
		]);
		expect(root.querySelector("[data-chat-header-summary], [data-chat-preview-mode]")).toBeNull();
		expect(root.querySelector("[data-chat-status]")).toBeNull();
		expect(root.querySelector("[data-chat-runtime-status]")).toBeNull();
	});

	it("keeps replies independent when switching sessions and stops only the selected session", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-a",
			sessions: ["session-a", "session-b"].map((id, index) => ({
				id,
				suiteId: "suite",
				title: id.toUpperCase(),
				titleSource: "user-renamed" as const,
				createdAt: new Date(1_700_000_000_000 + index).toISOString(),
				updatedAt: new Date(1_700_000_000_000 + index).toISOString(),
				currentMessageId: `${id}-seed`,
				messages: [{
					id: `${id}-seed`,
					sessionId: id,
					role: "user" as const,
					content: `prior ${id}`,
					createdAt: new Date(1_700_000_000_000 + index).toISOString(),
					includeInAiHistory: true,
				}],
			})),
		});
		const releases = new Map<string, () => void>();
		const signals = new Map<string, AbortSignal>();
		const submittedConversationIds: string[] = [];
		const controller = mountChatApp(root, {
			conversationStore,
			companionIdentity: { name: "Test pet", suiteId: "suite" },
			respond: (input) => (async function* () {
				const conversationId = input.conversationId!;
				submittedConversationIds.push(conversationId);
				signals.set(conversationId, input.signal!);
				yield { type: "chat-started" as const, conversationId, messageId: input.messageId!, suiteId: "suite", providerId: "mock", modelId: "mock" };
				yield { type: "chat-text-delta" as const, conversationId, messageId: input.messageId!, delta: `${conversationId}-partial` };
				await new Promise<void>((resolve) => releases.set(conversationId, resolve));
				yield { type: "chat-text-delta" as const, conversationId, messageId: input.messageId!, delta: `${conversationId}-final` };
				yield { type: "chat-completed" as const, conversationId, messageId: input.messageId! };
			})(),
		});

		await vi.waitFor(() => expect(root.querySelectorAll("[data-chat-session-row]").length).toBeGreaterThanOrEqual(2));
		const firstInput = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		firstInput.value = "first work";
		firstInput.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		const firstSessionId = currentSessionId(root);
		await vi.waitFor(() => expect(releases.has(firstSessionId)).toBe(true));
		expect(signals.get(firstSessionId)?.aborted).toBe(false);

		const secondSessionId = "session-b";
		findSessionRowByDataset(root, secondSessionId).click();
		expect(currentSessionId(root)).toBe(secondSessionId);
		await vi.waitFor(() => expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("prior session-b"));
		expect(root.querySelector("[data-chat-stop]")).toBeNull();
		const secondInput = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		secondInput.value = "second work";
		secondInput.dispatchEvent(new Event("input", { bubbles: true }));
		await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(false));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(submittedConversationIds).toContain(secondSessionId));
		await vi.waitFor(() => expect(releases.has(secondSessionId)).toBe(true));
		expect(signals.get(firstSessionId)?.aborted).toBe(false);
		expect(root.querySelector("[data-chat-stop]")).not.toBeNull();

		const nextDraft = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		nextDraft.value = "work to send later";
		nextDraft.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-stop]")!.click();
		await vi.waitFor(() => expect(signals.get(secondSessionId)?.aborted).toBe(true));
		expect(signals.get(firstSessionId)?.aborted).toBe(false);
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("work to send later");

		findSessionRowByDataset(root, firstSessionId).click();
		expect(root.querySelector("[data-chat-typing]")).not.toBeNull();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-stop]")).not.toBeNull());
		expect(root.textContent).toContain(`${firstSessionId}-partial`);
		expect(root.textContent).not.toContain(`${secondSessionId}-partial`);
		releases.get(firstSessionId)?.();
		await vi.waitFor(() => expect(root.textContent).toContain(`${firstSessionId}-final`));
		controller.dispose();
	});

	it("replaces an edited user message and its reply in the same linear conversation", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore();
		const submittedMessages: unknown[] = [];

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			respond(input) {
				submittedMessages.push(input.messages);

				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: submittedMessages.length === 1 ? "旧回复" : "新回复",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});
		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "旧问题";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() => expect(root.textContent).toContain("旧回复"));
		const originalSessionId = currentSessionId(root);
		const originalMessageIds = [visibleMessageId(root), visibleMessageId(root, 1)];

		const draft = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		draft.value = "尚未发送的草稿";
		draft.dispatchEvent(new Event("input", { bubbles: true }));
		root
			.querySelector<HTMLButtonElement>(
				'[data-chat-message="user"] [data-chat-edit-message]',
			)
			?.click();

		const editInput = root.querySelector<HTMLTextAreaElement>("[data-chat-edit-input]");
		const editSend = root.querySelector<HTMLButtonElement>("[data-chat-edit-save]");

		if (!editInput || !editSend) {
			throw new Error("Expected chat composer controls to remount");
		}

		expect(editInput.value).toBe("旧问题");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("尚未发送的草稿");
		editInput.value = "新问题";
		editInput.dispatchEvent(new Event("input", { bubbles: true }));
		editSend.click();

		await vi.waitFor(() => expect(root.textContent).toContain("新回复"));

		expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("新问题");
		expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("新回复");
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("旧问题");
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("旧回复");
		expect(submittedMessages).toEqual([
			[{ role: "user", content: "旧问题" }],
			[{ role: "user", content: "新问题" }],
		]);

		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("尚未发送的草稿");
		const snapshot = chatHistoryStore.getSnapshot();
		expect(snapshot.sessions).toHaveLength(1);
		expect(snapshot.sessions[0]?.id).toBe(originalSessionId);
		expect(snapshot.sessions[0]?.messages.map((message) => ({
			role: message.role,
			content: message.content,
			parentId: message.parentId,
		}))).toEqual([
			{
				role: "user",
				content: "新问题",
				parentId: undefined,
			},
			{
				role: "assistant",
				content: "新回复",
				parentId: snapshot.sessions[0]?.messages[0]?.id,
			},
		]);
		expect(new Set(snapshot.sessions[0]?.messages.map((message) => message.id)).size).toBe(2);
		expect(snapshot.sessions[0]?.messages.some((message) => originalMessageIds.includes(message.id))).toBe(false);
		expect(snapshot.sessions[0]?.currentMessageId).toBe(snapshot.sessions[0]?.messages[1]?.id);
		expect(root.querySelector("[data-chat-branch-switcher]")).toBeNull();
		expect(root.querySelector('[data-chat-message="user"] [data-chat-fork-message]')).toBeNull();
	});

	it("regenerates the latest assistant reply from the same model context", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore();
		const submittedMessages: unknown[] = [];

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			respond(input) {
				submittedMessages.push(input.messages);

				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: submittedMessages.length === 1 ? "第一版回复" : "第二版回复",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});
		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "再说一次";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() => expect(root.textContent).toContain("第一版回复"));
		const originalUserMessageId = visibleMessageId(root);
		const originalReplyMessageId = visibleMessageId(root, 1);

		root
			.querySelector<HTMLButtonElement>(
				'[data-chat-message="pet"] [data-chat-regenerate-message]',
			)
			?.click();

		await vi.waitFor(() => expect(root.textContent).toContain("第二版回复"));

		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"第一版回复",
		);
		expect(submittedMessages).toEqual([
			[{ role: "user", content: "再说一次" }],
			[{ role: "user", content: "再说一次" }],
		]);
		expect(chatHistoryStore.getSnapshot().sessions[0]?.messages.map((message) => ({
			role: message.role,
			content: message.content,
			parentId: message.parentId,
		}))).toEqual([
			{ role: "user", content: "再说一次", parentId: undefined },
			{ role: "assistant", content: "第二版回复", parentId: visibleMessageId(root) },
		]);
		expect(visibleMessageId(root)).toBe(originalUserMessageId);
		expect(visibleMessageId(root, 1)).not.toBe(originalReplyMessageId);
		expect(chatHistoryStore.getSnapshot().sessions[0]?.messages.some((message) => message.id === originalReplyMessageId)).toBe(false);
		expect(root.querySelector("[data-chat-branch-switcher]")).toBeNull();
	});

	it("renders a recoverable AI chat failure without leaking raw provider details", async () => {
		const root = document.createElement("div");

		mountChatApp(root, {
			respond(input) {
				return streamEvents([
					{
						type: "chat-started",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						suiteId: "current-suite",
						providerId: "openai",
						modelId: "gpt-4o-mini",
					},
					{
						type: "chat-failed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						error: "missing-credential",
						recoverable: true,
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "在吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
			expect(root.textContent).toContain("需要先补充本机 AI 连接设置");
		});
		expect(root.textContent).not.toContain("api-key");
		expect(root.textContent).not.toContain("Authorization");
		expect(root.querySelector("[data-chat-status]")).toBeNull();
		expect(root.querySelector('[data-chat-message="user"]')?.textContent).toContain("在吗？");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
	});

	it("persists AI chat failure diagnostics as low-sensitivity metadata", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();

		mountChatApp(root, {
			conversationStore,
			respond(input) {
				return streamEvents([
					{
						type: "chat-failed",
						conversationId: input.conversationId!,
						messageId: input.messageId!,
						error: "missing-credential",
						recoverable: true,
						providerId: "openai-compatible",
						modelId: "gpt-5.5",
						apiFormat: "openai-chat-completions",
						diagnosticSummary: {
							providerId: "openai-compatible",
							modelId: "gpt-5.5",
							apiFormat: "openai-chat-completions",
							endpointKind: "chat-completions",
							baseURLOrigin: "https://api.example.com/v1",
							credentialSource: "z-pet-local-file",
							statusCode: 401,
							errorKind: "missing-credential",
							failureStage: "credential",
						},
					},
				]);
			},
		});
		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "在吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			expect(await conversationStore.getAiFailureDiagnostics()).toEqual([
				{
					errorCode: "missing-credential",
					providerId: "openai-compatible",
					modelId: "gpt-5.5",
					apiFormat: "openai-chat-completions",
					endpointKind: "chat-completions",
					baseURLOrigin: "https://api.example.com/v1",
					credentialSource: "z-pet-local-file",
					statusCode: 401,
					failureStage: "credential",
					count: 1,
					latestCreatedAt: expect.any(String),
				},
			]);
		});
		expect(JSON.stringify(await conversationStore.getAiFailureDiagnostics())).not.toContain(
			"需要先补充",
		);
	});

	it("keeps recoverable AI failure copy out of the next model request", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];

		mountChatApp(root, {
			respond(input) {
				submittedMessages.push(input.messages);

				if (submittedMessages.length === 1) {
					return streamEvents([
						{
							type: "chat-failed",
							conversationId: input.conversationId ?? "missing-conversation",
							messageId: input.messageId ?? "missing-message",
							error: "missing-credential",
							recoverable: true,
						},
					]);
				}

				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: "重新连接后可以继续。",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "第一次";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() =>
			expect(root.textContent).toContain("需要先补充本机 AI 连接设置"),
		);

		const nextInput =
			root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const nextSend = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!nextInput || !nextSend) {
			throw new Error("Expected chat composer controls to remount");
		}

		nextInput.value = "第二次";
		nextInput.dispatchEvent(new Event("input", { bubbles: true }));
		nextSend.click();

		await vi.waitFor(() =>
			expect(root.textContent).toContain("重新连接后可以继续。"),
		);
		expect(submittedMessages[1]).toEqual([
			{ role: "user", content: "第一次" },
			{ role: "user", content: "第二次" },
		]);
	});

	it("retries a recoverable AI failure without sending the failure copy", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];

		mountChatApp(root, {
			respond(input) {
				submittedMessages.push(input.messages);

				if (submittedMessages.length === 1) {
					return streamEvents([
						{
							type: "chat-failed",
							conversationId: input.conversationId ?? "missing-conversation",
							messageId: input.messageId ?? "missing-message",
							error: "provider-unavailable",
							recoverable: true,
						},
					]);
				}

				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: "这次连上了。",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "在吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() => expect(root.textContent).toContain("现在暂时连不上 AI 服务"));

		root.querySelector<HTMLButtonElement>("[data-chat-retry-message]")?.click();

		await vi.waitFor(() => expect(root.textContent).toContain("这次连上了。"));

  expect(root.textContent).toContain("现在暂时连不上 AI 服务");
		expect(submittedMessages).toEqual([
			[{ role: "user", content: "在吗？" }],
			[{ role: "user", content: "在吗？" }],
		]);
	});

	it("projects cross-session running, automatic app work, unread completion, failure, and suite-switch interruption in sidebar without stealing focus", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryConversationStore();
		const sA = await store.createSession({ id: "session-status-a", suiteId: "pet-1", title: "会话 A", titleSource: "user-renamed", createdAt: "2026-12-03T01:00:00.000Z" });
		const sB = await store.createSession({ id: "session-status-b", suiteId: "pet-1", title: "会话 B", titleSource: "user-renamed", createdAt: "2026-12-03T02:00:00.000Z" });
		const sC = await store.createSession({ id: "session-status-c", suiteId: "pet-1", title: "会话 C", titleSource: "user-renamed", createdAt: "2026-12-03T03:00:00.000Z" });
		await store.setActiveSession({ sessionId: sA.id });

		const resolvers = new Map<string, (mode: "complete" | "fail") => void>();
		const respond: PetChatResponder = (input) => ({
			async *[Symbol.asyncIterator]() {
				const conversationId = input.conversationId ?? "missing";
				const messageId = input.messageId ?? "missing";
				yield { type: "chat-started", conversationId, messageId, suiteId: "pet-1", providerId: "openai", modelId: "gpt-4o" };
				const outcome = await new Promise<"complete" | "fail">((resolve) => {
					resolvers.set(conversationId, resolve);
					input.signal?.addEventListener("abort", () => resolve("fail"), { once: true });
				});
				if (input.signal?.aborted) return;
				if (outcome === "fail") {
					yield { type: "chat-failed", conversationId, messageId, error: "provider-unavailable", recoverable: true };
					return;
				}
				yield { type: "chat-text-delta", conversationId, messageId, delta: `完成：${conversationId}` };
				yield { type: "chat-completed", conversationId, messageId };
			},
		});

		const assistantClient: AssistantAppToolClient = {
			deliverInboxPayload: vi.fn(), writeInboxStatus: vi.fn(),
			resolveAppTool: vi.fn(),
			snapshot: vi.fn(async () => ({
				suiteId: "pet-1",
				workspacePath: "/tmp/ws",
				workspaceBinding: "shared" as const,
				files: [],
				tasks: [
					{
						id: "task-app-b",
						suiteId: "pet-1",
						conversationId: sB.id,
						messageId: "msg-b",
						title: "读取 B 连接",
						status: "waiting-host" as const,
						startedAt: 2,
						finishedAt: null,
						operations: [],
						hostRequest: { id: "request-b", taskId: "task-app-b", tool: "ai_connection_list", createdAt: 1 },
					},
				],
			})),
			stopTask: vi.fn(async () => {}),
			openWorkspace: vi.fn(async () => {}),
			openResult: vi.fn(async () => {}),
			revealResult: vi.fn(async () => {}),
			chooseResource: vi.fn(async () => null),
		};

		const presenceSignals: Array<{ type: string; conversationId: string; slot: string }> = [];
		const controller = mountChatApp(root, {
			conversationStore: store,
			companionIdentity: { suiteId: "pet-1", name: "小Z" },
			layoutVariant: "rail-stage",
			respond,
			assistantClient,
			...createAssistantPreferences(),
			onPresenceFeedback: (signal) => {
				presenceSignals.push({ type: signal.type, conversationId: signal.conversationId, slot: signal.slot });
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="running"] [data-chat-session-id="${sB.id}"]`)).not.toBeNull();
		});
		// While on rail-stage 'stage' tab, the history tab surfaces the background running dot.
		expect(root.querySelector('[data-chat-history-tab-status="running"]')).not.toBeNull();

		// Switch to history tab to verify sidebar badges directly.
		root.querySelector<HTMLButtonElement>("#pet-chat-rail-tab-history")!.click();

		// Start a turn in A, then switch to C and start a turn in C.
		const inputA = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		inputA.value = "A 正在运行";
		inputA.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(resolvers.has(sA.id)).toBe(true));
		expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="running"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();

		// Switch to B while A remains running in the sidebar.
		findSessionRowByDataset(root, sB.id).click();
		await vi.waitFor(() => {
			expect(currentSessionId(root)).toBe(sB.id);
			expect(root.querySelector('[data-chat-assistant-confirmation]')).toBeNull();
		});
		expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="running"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();

		// Complete A in the background: must NOT steal active session B, and marks A as unread completed.
		resolvers.get(sA.id)?.("complete");
		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="unread"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();
		});
		expect(currentSessionId(root)).toBe(sB.id);

		// Start C, switch back to A (clearing A's unread badge), then fail C in the background.
		findSessionRowByDataset(root, sC.id).click();
		await vi.waitFor(() => expect(currentSessionId(root)).toBe(sC.id));
		const inputC = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		inputC.value = "C 会失败";
		inputC.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(resolvers.has(sC.id)).toBe(true));

		findSessionRowByDataset(root, sA.id).click();
		await vi.waitFor(() => expect(currentSessionId(root)).toBe(sA.id));
		expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="unread"] [data-chat-session-id="${sA.id}"]`)).toBeNull();

		// Hiding chat transfers active background session C onto desktop presence.
		controller.setWindowHidden(true);
		await vi.waitFor(() => {
			expect(presenceSignals.some((signal) => signal.type === "presence-started" && signal.conversationId === sC.id)).toBe(true);
		});
		controller.setWindowHidden(false);

		resolvers.get(sC.id)?.("fail");
		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="failed"] [data-chat-session-id="${sC.id}"]`)).not.toBeNull();
		});
		expect(currentSessionId(root)).toBe(sA.id);

		// Start another turn in A and switch pet suite: fallback marks suite-switch interruption.
		const inputA2 = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		inputA2.value = "切宠会被中断";
		inputA2.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-stop]")).not.toBeNull());

		controller.setCompanionIdentity({ suiteId: "pet-2", name: "小Q" });
		await vi.waitFor(async () => {
			const savedA = await store.getSession({ sessionId: sA.id });
			const lastMsgA = savedA?.messages[savedA.messages.length - 1];
			expect(lastMsgA?.metadata).toMatchObject({ status: "interrupted", interruptionReason: "suite-switch" });
		});
		controller.setCompanionIdentity({ suiteId: "pet-1", name: "小Z" });
		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-row][data-chat-session-id="${sA.id}"]`)).not.toBeNull();
		});
		findSessionRowByDataset(root, sA.id).click();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("本轮中断（切换桌宠）");
		});
		controller.dispose();
	});

	it("executes concurrent native app requests once in each originating conversation", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryConversationStore();
		const sA = await store.createSession({ id: "session-multi-a", suiteId: "pet-1", title: "任务 A", titleSource: "user-renamed", createdAt: "2026-12-03T01:00:00.000Z" });
		const sB = await store.createSession({ id: "session-multi-b", suiteId: "pet-1", title: "任务 B", titleSource: "user-renamed", createdAt: "2026-12-03T02:00:00.000Z" });
		const sC = await store.createSession({ id: "session-multi-c", suiteId: "pet-1", title: "空闲 C", titleSource: "user-renamed", createdAt: "2026-12-03T03:00:00.000Z" });
		await store.setActiveSession({ sessionId: sA.id });

		const tasks: AssistantTask[] = [
			{
				id: "task-multi-a",
				suiteId: "pet-1",
				conversationId: sA.id,
				messageId: "msg-multi-a",
				title: "读取连接 A",
				status: "waiting-host",
				startedAt: 1,
				finishedAt: null,
				operations: [],
				hostRequest: { id: "request-a", taskId: "task-multi-a", tool: "ai_connection_list", createdAt: 1 },
			},
			{
				id: "task-multi-b",
				suiteId: "pet-1",
				conversationId: sB.id,
				messageId: "msg-multi-b",
				title: "读取连接 B",
				status: "waiting-host",
				startedAt: 2,
				finishedAt: null,
				operations: [],
				hostRequest: { id: "request-b", taskId: "task-multi-b", tool: "ai_connection_list", createdAt: 1 },
			},
		];

		const resolveAppTool = vi.fn(async (_suiteId: string, taskId: string, requestId: string, _result: Record<string, unknown>) => {
			const target = tasks.find((task) => task.id === taskId);
			if (target?.hostRequest?.id === requestId) {
				target.status = "completed";
				target.hostRequest = null;
				target.finishedAt = 10;
			}
		});
		const assistantClient: AssistantAppToolClient = {
			deliverInboxPayload: vi.fn(), writeInboxStatus: vi.fn(),
			snapshot: vi.fn(async () => ({
				suiteId: "pet-1",
				workspacePath: "/tmp/ws",
				workspaceBinding: "shared" as const,
				files: [],
				tasks: structuredClone(tasks),
			})),
			resolveAppTool,
			stopTask: vi.fn(async () => {}),
			openWorkspace: vi.fn(async () => {}),
			openResult: vi.fn(async () => {}),
			revealResult: vi.fn(async () => {}),
			chooseResource: vi.fn(async () => null),
		};

		const controller = mountChatApp(root, {
			conversationStore: store,
			companionIdentity: { suiteId: "pet-1", name: "小Z" },
			layoutVariant: "classic",
			assistantClient,
			...createAssistantPreferences(),
		});

		await vi.waitFor(() => {
			expect(resolveAppTool).toHaveBeenNthCalledWith(1, "pet-1", "task-multi-a", "request-a", { ok: true, code: "ok", connections: [] });
			expect(resolveAppTool).toHaveBeenNthCalledWith(2, "pet-1", "task-multi-b", "request-b", { ok: true, code: "ok", connections: [] });
		});
		expect(currentSessionId(root)).toBe(sA.id);
		expect(root.querySelector('[data-chat-assistant-confirmation]')).toBeNull();

		findSessionRowByDataset(root, sC.id).click();
		await vi.waitFor(() => expect(currentSessionId(root)).toBe(sC.id));
		findSessionRowByDataset(root, sB.id).click();
		await vi.waitFor(() => expect(currentSessionId(root)).toBe(sB.id));
		expect(resolveAppTool).toHaveBeenCalledTimes(2);

		controller.dispose();
	});
});
