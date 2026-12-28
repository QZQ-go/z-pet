// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import type { AiChatEvent } from "../ai/ai-chat-events";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createMemoryConversationStore } from "./conversation-memory-store";
import { createConversationStoreFromPetChatHistoryStore } from "./conversation-history-store-adapter";
import type { ConversationStore } from "./conversation-store";
import { createAiChatTraceStore } from "./pet-chat-observability";
import { mountPetChatApp } from "./pet-chat-app";
import {
	createMemoryChatAttachmentStorageDriver,
	createTwoConversationHistoryStore,
	currentSessionId,
	findSessionRowByDataset,
	selectChatAttachment,
	setInputFiles,
	streamEvents,
	useChatAppTestHarness,
	visibleMessageId,
	waitForHistoryHydration,
} from "./pet-chat-app-test-helpers";

describe("pet-chat-app", () => {
	const mountChatApp = useChatAppTestHarness();

	it("grows the composer with its content instead of drawing a native resize grip", () => {
		const root = document.createElement("div");
		mountChatApp(root, { aiSettingsStore: createMemoryAiSettingsStore(), conversationStore: createMemoryConversationStore() });
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const messages = root.querySelector<HTMLElement>("[data-chat-messages]");

		if (!input || !messages) {
			throw new Error("Expected chat composer controls to mount");
		}

		// jsdom 不做布局：用固定 scrollHeight 模拟内容高度，验证自增高、回落与底部跟随。
		Object.defineProperties(messages, {
			scrollHeight: { configurable: true, value: 1000 },
			clientHeight: { configurable: true, value: 200 },
		});

		messages.scrollTop = 800;
		Object.defineProperty(input, "scrollHeight", { configurable: true, value: 96 });
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(input.style.height).toBe("96px");
		// 贴在底部时，输入框增高不能把最新一条顶出视口。
		expect(messages.scrollTop).toBe(1000);

		// 回看历史时不抢用户的阅读位置。
		messages.scrollTop = 100;
		Object.defineProperty(input, "scrollHeight", { configurable: true, value: 0 });
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(input.style.height).toBe("auto");
		expect(messages.scrollTop).toBe(100);
	});

	it("shows only the readiness block while sending is blocked and restores the attachment error after recovery", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore();
		mountChatApp(root, { aiSettingsStore, conversationStore: createMemoryConversationStore() });

		await selectChatAttachment(root, [new File(["blocked"], "blocked.png", { type: "image/png" })]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "图片草稿不能丢";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector("[data-chat-readiness]")?.textContent).toContain("添加模型");
		expect(root.querySelector("[data-chat-attachment-notice]")).toBeNull();
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("blocked.png");

		aiSettingsStore.saveConfiguration({ providerId: "openai", modelId: "text-only-model" });

		await vi.waitFor(() => expect(root.querySelector("[data-chat-readiness]")).toBeNull());
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("当前模型还不能看图");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("blocked.png");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("图片草稿不能丢");
		expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(true);
	});

	it("lets a text-only model send attachments once the image-understanding purpose is configured (ZP-2026-0159 D)", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore();
		mountPetChatApp(root, { aiSettingsStore, conversationStore: createMemoryConversationStore() });

		await selectChatAttachment(root, [new File(["delegated"], "delegated.png", { type: "image/png" })]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "帮我看看这张图";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai",
			modelId: "text-only-model",
			models: [
				{ id: "text-only-model", enabled: true, source: "manual" as const },
				{ id: "vision-model", enabled: true, source: "manual" as const, supportsVision: true },
			],
		});

		aiSettingsStore.setDefaultChatModel({ configurationId: configuration.id, modelId: "text-only-model" });

		await vi.waitFor(() => expect(root.querySelector("[data-chat-readiness]")).toBeNull());
		// Still blocked without the purpose: the draft and its reason stay.
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("当前模型还不能看图");
		expect(send.disabled).toBe(true);

		aiSettingsStore.setImageUnderstandingModel({ configurationId: configuration.id, modelId: "vision-model" });

		await vi.waitFor(() => expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("图像理解模型分析"));
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("delegated.png");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("帮我看看这张图");
		await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(false));
	});

	it("restores the full composer draft snapshot when the chat app remounts", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [{
				id: "vision-openai-compatible",
				providerId: "openai-compatible",
				baseURL: "http://localhost:11434/v1",
				modelId: "gpt-4o-mini",
				apiFormat: "openai-responses",
				models: [{ id: "gpt-4o-mini", enabled: true, supportsVision: true }],
			}],
		});
		const first = mountChatApp(root, { aiSettingsStore });
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) throw new Error("Expected chat input");
		input.value = "跨重挂载保留的草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await selectChatAttachment(root, [new File(["image"], "remount.png", { type: "image/png" })]);
		await selectChatAttachment(root, [new File(["bad"], "notes.txt", { type: "text/plain" })]);
		const draft = first.getDraftState();
		first.dispose();

		mountChatApp(root, { aiSettingsStore, initialDraftState: draft });
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("跨重挂载保留的草稿");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("remount.png");
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("只支持 PNG、JPEG 或 WebP 图片");
	});

	it("resolves persisted image attachment refs when the chat app remounts", async () => {
		const root = document.createElement("div");
		const attachmentStorage = createMemoryChatAttachmentStorageDriver();
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "图片对话",
					titleSource: "user-renamed",
					createdAt: "2026-06-01T01:00:00.000Z",
					updatedAt: "2026-06-01T01:01:00.000Z",
					currentMessageId: "message-1",
					messages: [
						{
							id: "message-1",
							sessionId: "session-1",
							role: "user",
							content: "看看这张图。",
							includeInAiHistory: true,
							createdAt: "2026-06-01T01:01:00.000Z",
							attachments: [
								{
									id: "attachment-1",
									sessionId: "session-1",
									messageId: "message-1",
									kind: "image",
									mediaType: "image/png",
									displayName: "sketch.png",
									sizeBytes: 5,
									width: 640,
									height: 480,
									storageRef: "chat/attachments/session-1/attachment-1.png",
									createdAt: "2026-06-01T01:01:00.000Z",
								},
							],
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore, attachmentStorage });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-message-attachments]")).not.toBeNull();
		});
		expect(root.querySelector(".pet-chat-message-attachment__image")?.getAttribute("src")).toBe(
			"app-local://chat/attachments/session-1/attachment-1.png",
		);
	});

	it("persists selected image attachments with the sent user message", async () => {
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
					models: [
						{
							id: "gpt-4o",
							label: "GPT-4o",
							enabled: true,
							supportsVision: true,
						},
					],
				},
			],
		});

		const controller = mountChatApp(root, { conversationStore, aiSettingsStore, attachmentStorage });
		await selectChatAttachment(root, [
			new File(["image"], "sketch.png", { type: "image/png" }),
		]);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "看看这张图。";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const sessions = await conversationStore.listSessions();
			const session = sessions[0] ? await conversationStore.getSession({ sessionId: sessions[0].id }) : undefined;
			expect(session?.messages[0]?.attachments).toEqual([
				expect.objectContaining({
					kind: "image",
					mediaType: "image/png",
					displayName: "sketch.png",
					sizeBytes: 5,
					width: 640,
					height: 480,
					storageRef: expect.stringMatching(/^chat\/attachments\/session-[a-f0-9-]+\/attachment-[a-f0-9-]+\.png$/),
				}),
			]);
			expect(session?.messages[0]?.attachments?.[0]?.dataUrl).toBeUndefined();
		});
		expect(attachmentStorage.writes).toEqual([
			expect.objectContaining({
				mediaType: "image/png",
				dataUrl: "data:image/png;base64,c2tldGNoLnBuZw==",
			}),
		]);
		expect(root.querySelector("[data-chat-message-attachments]")).not.toBeNull();
		expect(root.querySelector(".pet-chat-message-attachment__image")?.getAttribute("src")).toBe(
			"data:image/png;base64,c2tldGNoLnBuZw==",
		);
		await vi.waitFor(() => {
			expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
			expect(controller.getDraftState()).toMatchObject({ text: "", attachments: [] });
		});
	});

	it("sends the current image attachment as provider-neutral AI message parts", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];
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
					models: [
						{
							id: "gpt-4o",
							label: "GPT-4o",
							enabled: true,
							supportsVision: true,
						},
					],
				},
			],
		});

		mountChatApp(root, {
			aiSettingsStore,
			attachmentStorage,
			respond(input) {
				submittedMessages.push(input.messages);
				return streamEvents([
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "session-1",
						messageId: input.messageId ?? "message-1",
					},
				]);
			},
		});
		await selectChatAttachment(root, [
			new File(["image"], "sketch.png", { type: "image/png" }),
		]);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "看看这张图。";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(submittedMessages).toHaveLength(1);
		});
		expect(submittedMessages[0]).toEqual([
			{
				role: "user",
				content: "看看这张图。",
				parts: [
					{ type: "text", text: "看看这张图。" },
					{
						type: "image",
						attachmentId: root.querySelector<HTMLElement>("[data-chat-message-attachment-id]")?.dataset.chatMessageAttachmentId,
						mediaType: "image/png",
						name: "sketch.png",
						sizeBytes: 5,
						width: 640,
						height: 480,
						dataUrl: "data:image/png;base64,c2tldGNoLnBuZw==",
					},
				],
			},
		]);
	});

	it("keeps send disabled for blank input and enables it for text", () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		expect(send.disabled).toBe(true);
		input.value = "   ";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(send.disabled).toBe(true);
		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(send.disabled).toBe(false);
	});

	it("selects image attachments, renders previews, and removes a draft", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [
				{
					id: "vision-openai-compatible",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-4o-mini",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-4o-mini",
							enabled: true,
							source: "manual",
							supportsVision: true,
						},
					],
				},
			],
		});
		mountChatApp(root, {
			aiSettingsStore,
			createResponder: async () => () => streamEvents([]),
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
			new File(["second"], "second.webp", { type: "image/webp" }),
		]);

		expect(root.querySelectorAll("[data-chat-attachment-id]")).toHaveLength(4);
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("first.png");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("second.webp");
		expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(false);

		root.querySelector<HTMLButtonElement>("[data-chat-remove-attachment]")?.click();

		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).not.toContain("first.png");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("second.webp");
	});

	it("retains each session's text, image drafts, and validation notice across session switches", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [{
				id: "vision-openai-compatible",
				providerId: "openai-compatible",
				baseURL: "http://localhost:11434/v1",
				modelId: "gpt-4o-mini",
				apiFormat: "openai-responses",
				models: [{ id: "gpt-4o-mini", enabled: true, supportsVision: true }],
			}],
		});
		mountChatApp(root, {
			aiSettingsStore,
			conversationStore: createConversationStoreFromPetChatHistoryStore(createTwoConversationHistoryStore()),
		});

		await vi.waitFor(() => expect(root.querySelectorAll("[data-chat-session-row]")).toHaveLength(2));
		const firstSessionId = currentSessionId(root);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) throw new Error("Expected chat input");
		input.value = "A 会话的未发送草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await selectChatAttachment(root, [new File(["image"], "a.png", { type: "image/png" })]);
		await selectChatAttachment(root, [new File(["bad"], "notes.txt", { type: "text/plain" })]);
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("a.png");
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("只支持 PNG、JPEG 或 WebP 图片");

		const secondSessionId = firstSessionId === "session-1" ? "session-2" : "session-1";
		findSessionRowByDataset(root, secondSessionId).click();
		expect(currentSessionId(root)).toBe(secondSessionId);
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
		expect(root.querySelector("[data-chat-attachment-drafts]")).toBeNull();
		input.value = "B 会话的未发送草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		findSessionRowByDataset(root, firstSessionId).click();
		expect(currentSessionId(root)).toBe(firstSessionId);
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("A 会话的未发送草稿");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("a.png");
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("只支持 PNG、JPEG 或 WebP 图片");
	});

	it("keeps an attachment that finishes reading after switching sessions", async () => {
		let releaseRead: (() => void) | undefined;
		class DeferredFileReader {
			result: string | ArrayBuffer | null = null;
			private listeners = new Map<string, Array<() => void>>();

			addEventListener(type: string, listener: () => void): void {
				this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
			}

			readAsDataURL(file: File): void {
				this.result = `data:${file.type};base64,${btoa(file.name)}`;
				releaseRead = () => this.listeners.get("load")?.forEach((listener) => listener());
			}
		}
		vi.stubGlobal("FileReader", DeferredFileReader);

		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [{
				id: "vision-openai-compatible",
				providerId: "openai-compatible",
				baseURL: "http://localhost:11434/v1",
				modelId: "gpt-4o-mini",
				apiFormat: "openai-responses",
				models: [{ id: "gpt-4o-mini", enabled: true, supportsVision: true }],
			}],
		});
		mountChatApp(root, {
			aiSettingsStore,
			conversationStore: createConversationStoreFromPetChatHistoryStore(createTwoConversationHistoryStore()),
		});
		await vi.waitFor(() => expect(root.querySelectorAll("[data-chat-session-row]")).toHaveLength(2));
		const firstSessionId = currentSessionId(root);
		const secondSessionId = firstSessionId === "session-1" ? "session-2" : "session-1";
		const input = root.querySelector<HTMLInputElement>("[data-chat-attachment-input]");
		if (!input) throw new Error("Expected attachment input");
		setInputFiles(input, [new File(["image"], "late.png", { type: "image/png" })]);
		input.dispatchEvent(new Event("change", { bubbles: true }));
		findSessionRowByDataset(root, secondSessionId).click();
		releaseRead?.();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-attachment-drafts]")).toBeNull());

		findSessionRowByDataset(root, firstSessionId).click();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("late.png"));
	});

	it("starts a blank session without discarding an unsent draft", async () => {
		const root = document.createElement("div");
		mountChatApp(root);
		const firstSessionId = currentSessionId(root);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) throw new Error("Expected chat input");

		input.value = "留在 A 会话里的草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();

		const secondSessionId = currentSessionId(root);
		expect(secondSessionId).not.toBe(firstSessionId);
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
		findSessionRowByDataset(root, firstSessionId).click();
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("留在 A 会话里的草稿");
	});

	it("moves focus from the attachment button into its menu", () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root);

		const attach = root.querySelector<HTMLButtonElement>("[data-chat-attach]");
		if (!attach) {
			throw new Error("Expected attachment button to mount");
		}

		attach.focus();
		expect(document.activeElement).toBe(attach);

		attach.click();

		expect(document.activeElement).toBe(root.querySelector('[data-chat-add-image]'));
	});

	it("traces image request assembly without exposing attachment data URLs", async () => {
		const root = document.createElement("div");
		let traceEventId = 0;
		const traceStore = createAiChatTraceStore({
			createId: () => `trace-event-${++traceEventId}`,
			now: () => new Date("2026-06-01T00:00:00.000Z"),
		});
		const submittedMessages: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [
				{
					id: "vision-openai-compatible",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-4o-mini",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-4o-mini",
							enabled: true,
							source: "manual",
							supportsVision: true,
						},
					],
				},
			],
		});
		mountChatApp(root, {
			aiSettingsStore,
			traceStore,
			respond(input) {
				submittedMessages.push(input.messages);
				return streamEvents([
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
		]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "看看这张图";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(submittedMessages).toHaveLength(1);
		});
		expect(JSON.stringify(submittedMessages)).toContain("data:image/png;base64,Zmlyc3QucG5n");
		expect(traceStore.listRecent()).toContainEqual(
			expect.objectContaining({
				traceId: `chat:${currentSessionId(root)}:${visibleMessageId(root)}`,
				step: "request-assembly",
				conversationId: currentSessionId(root),
				messageId: visibleMessageId(root),
				result: "ok",
				payloadSummary: expect.objectContaining({
					visibleMessageCount: 1,
					userImagePartCount: 1,
					imageMediaTypes: ["image/png"],
					imageSizeBytes: [5],
					imageDimensions: ["640x480"],
					imageHasDataUrl: [true],
				}),
			}),
		);
		expect(JSON.stringify(traceStore.listRecent())).not.toContain("Zmlyc3QucG5n");
	});

	it("keeps image draft recoverable when the active model lacks vision support", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "text-openai",
			configurations: [
				{
					id: "text-openai",
					providerId: "openai",
					modelId: "gpt-4o-mini",
					models: [
						{
							id: "gpt-4o-mini",
							enabled: true,
							source: "manual",
							supportsVision: false,
						},
					],
				},
			],
		});
		const respond = vi.fn(() => streamEvents([]));
		mountChatApp(root, {
			aiSettingsStore,
			respond,
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
		]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "这张图能看吗";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		expect(send.disabled).toBe(true);
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("当前模型还不能看图");
		send.click();

		expect(respond).not.toHaveBeenCalled();
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("first.png");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("这张图能看吗");
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(0);
	});

	it("keeps image drafts blocked for multimodal-looking model ids without verified vision metadata (ZP-2026-0088)", async () => {
		const root = document.createElement("div");
		const respond = vi.fn(() => streamEvents([]));
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai-compatible-gpt-55",
			configurations: [
				{
					id: "openai-compatible-gpt-55",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-5.5",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-5.5",
							enabled: true,
							source: "remote",
						},
					],
				},
			],
		});

		mountChatApp(root, {
			aiSettingsStore,
			respond,
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
		]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "这张图怎么处理？";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		// 能力未知（远端发现未报告 supportsVision）不再按模型名猜测放行图片。
		expect(send.disabled).toBe(true);
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("当前模型还不能看图");
		send.click();
		expect(respond).not.toHaveBeenCalled();
	});

	it("sends image drafts once discovery metadata verifies vision support (ZP-2026-0088)", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai-compatible-gpt-55",
			configurations: [
				{
					id: "openai-compatible-gpt-55",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-5.5",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-5.5",
							enabled: true,
							source: "remote",
							supportsVision: true,
						},
					],
				},
			],
		});

		mountChatApp(root, {
			aiSettingsStore,
			respond(input) {
				submittedMessages.push(input.messages);
				return streamEvents([
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "session-1",
						messageId: input.messageId ?? "message-1",
					},
				]);
			},
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
		]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "这张图怎么处理？";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector("[data-chat-attachment-notice]")).toBeNull();
		expect(send.disabled).toBe(false);
		send.click();

		await vi.waitFor(() => {
			expect(submittedMessages).toHaveLength(1);
		});
		expect(submittedMessages[0]).toEqual([
			{
				role: "user",
				content: "这张图怎么处理？",
				parts: [
					{ type: "text", text: "这张图怎么处理？" },
					expect.objectContaining({
						type: "image",
						mediaType: "image/png",
						name: "first.png",
						dataUrl: "data:image/png;base64,Zmlyc3QucG5n",
					}),
				],
			},
		]);
	});

	it("shows recoverable validation feedback for unsupported image attachments", async () => {
		const root = document.createElement("div");
		mountChatApp(root);

		await selectChatAttachment(root, [
			new File(["not-image"], "motion.gif", { type: "image/gif" }),
		]);

		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("只支持 PNG、JPEG 或 WebP 图片");
		expect(root.querySelector("[data-chat-attachment-drafts]")).toBeNull();
		expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(true);
	});

	it("keeps the composer node, focus, and draft stable across 1000 streamed deltas", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const traceStore = createAiChatTraceStore();
		let releaseDeltaBurst: (() => void) | undefined;
		let releaseCompletion: (() => void) | undefined;

		async function* delayedStream(conversationId: string, messageId: string): AsyncIterable<AiChatEvent> {
			yield {
				type: "chat-text-delta",
				conversationId,
				messageId,
				delta: "第一段",
			};
			await new Promise<void>((resolve) => { releaseDeltaBurst = resolve; });
			for (let index = 1; index < 1_000; index += 1) {
				yield { type: "chat-text-delta", conversationId, messageId, delta: "段" };
			}
			await new Promise<void>((resolve) => { releaseCompletion = resolve; });
			yield {
				type: "chat-completed",
				conversationId,
				messageId,
			};
		}

		const controller = mountChatApp(root, {
			traceStore,
			respond(input) {
				return delayedStream(
					input.conversationId ?? "missing-conversation",
					input.messageId ?? "missing-message",
				);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "发出的消息";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => expect(root.textContent).toContain("第一段"));

		const streamingInput =
			root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!streamingInput) {
			throw new Error("Expected chat input during streaming");
		}

		streamingInput.value = "下一条草稿";
		streamingInput.dispatchEvent(new Event("input", { bubbles: true }));
		streamingInput.focus();
		streamingInput.setSelectionRange(2, 5);
		releaseDeltaBurst?.();

		await vi.waitFor(() => expect(root.querySelector(".pet-chat-message--pet .pet-chat-message__content")?.textContent?.trim())
			.toBe(`第一段${"段".repeat(999)}`));
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")).toBe(streamingInput);
		expect(document.activeElement).toBe(streamingInput);
		expect(streamingInput.value).toBe("下一条草稿");
		expect([streamingInput.selectionStart, streamingInput.selectionEnd]).toEqual([2, 5]);
		expect(traceStore.listRecent().filter((event) =>
			event.step === "chat-lifecycle" && event.payloadSummary?.eventType === "chat-text-delta")).toHaveLength(1);
		expect(traceStore.listRecent().filter((event) =>
			event.step === "presence-routed"
				&& event.result === "ok"
				&& event.payloadSummary?.eventType === "chat-text-delta")).toHaveLength(1);
		expect(traceStore.listRecent().filter((event) =>
			event.step === "presence-routed"
				&& event.result === "ignored"
				&& event.payloadSummary?.eventType === "chat-text-delta")).toHaveLength(0);

		releaseCompletion?.();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-typing]")).toBeNull());
		const completedInput = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		expect(completedInput?.value).toBe("下一条草稿");
		expect(document.activeElement).toBe(completedInput);
		expect([completedInput?.selectionStart, completedInput?.selectionEnd]).toEqual([2, 5]);
		controller.dispose();
	});

	it("sends with Enter and preserves newlines with Shift+Enter", () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) {
			throw new Error("Expected chat input to mount");
		}

		input.value = "第一行";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Enter",
				shiftKey: true,
				bubbles: true,
			}),
		);
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(0);

		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		expect(root.textContent).toContain("第一行");
	});

	it("does not send when Enter confirms input method composition", () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) {
			throw new Error("Expected chat input to mount");
		}

		input.value = "你是gpt";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Enter",
				isComposing: true,
				bubbles: true,
			}),
		);

		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(0);
		expect(input.value).toBe("你是gpt");
	});

	it("keeps the composer draft and does not request a reply when saving the user message fails", async () => {
		const root = document.createElement("div");
		const failingStore: ConversationStore = {
			...createMemoryConversationStore(),
			listSessions: async () => [],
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
			updateMessageContent: async () => {
				throw new Error("database unavailable");
			},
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

		mountChatApp(root, {
			conversationStore: failingStore,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "持久化失败也能显示。",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "数据库临时失败怎么办？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"消息尚未保存",
			);
		});
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("数据库临时失败怎么办？");
		expect(root.querySelectorAll("article[data-chat-message]")).toHaveLength(0);
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("持久化失败也能显示。");
	});

	it("retries session creation on ordinary send and saves only the current draft", async () => {
		const root = document.createElement("div");
		const backingStore = createMemoryConversationStore();
		let createAttempts = 0;
		const appendMessage = vi.fn(backingStore.appendMessage)
			.mockRejectedValueOnce(new Error("message write rejected"));
		const flakyStore: ConversationStore = {
			...backingStore,
			listSessions: (input) => backingStore.listSessions(input),
			getSession: (input) => backingStore.getSession(input),
			async createSession(input) {
				createAttempts += 1;
				if (createAttempts <= 2) {
					throw new Error("database temporarily unavailable");
				}
				return backingStore.createSession(input);
				},
			renameSession: (input) => backingStore.renameSession(input),
			updateSessionTitle: (input) => backingStore.updateSessionTitle(input),
			setSessionModel: (input) => backingStore.setSessionModel(input),
			deleteSession: (input) => backingStore.deleteSession(input),
			appendMessage,
			updateMessageContent: (input) => backingStore.updateMessageContent(input),
			setCurrentMessage: (input) => backingStore.setCurrentMessage(input),
			getActiveSessionId: () => backingStore.getActiveSessionId(),
			setActiveSession: (input) => backingStore.setActiveSession(input),
			searchMessages: (input) => backingStore.searchMessages(input),
			getAiFailureDiagnostics: (input) => backingStore.getAiFailureDiagnostics(input),
			appendActionEvent: (input) => backingStore.appendActionEvent(input),
			listActionEvents: (input) => backingStore.listActionEvents(input),
		};

		mountChatApp(root, { conversationStore: flakyStore });
		await waitForHistoryHydration(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "第一次保存会失败";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() => expect(root.textContent).toContain("消息尚未保存，请重试"));
		const retainedDraft = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		expect(retainedDraft.value).toBe("第一次保存会失败");
		expect(root.querySelector("[data-chat-history-retry-write]")).not.toBeNull();
		expect(createAttempts).toBe(2);
		expect(appendMessage).not.toHaveBeenCalled();
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(root.textContent).toContain("若其他窗口更新了对话"));

		const rejectedDraft = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		expect(rejectedDraft.value).toBe("第一次保存会失败");
		rejectedDraft.value = "编辑后重新发送";
		rejectedDraft.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.advanceTimersByTimeAsync(650);

		await vi.waitFor(async () => {
			const summaries = await backingStore.listSessions();
			expect(summaries).toHaveLength(1);
			expect(summaries[0]).toMatchObject({
				id: currentSessionId(root),
				messageCount: 2,
			});
		});
		const restored = await backingStore.getSession({ sessionId: currentSessionId(root) });
		expect(restored?.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
		expect(restored?.messages[0]?.content).toBe("编辑后重新发送");
		expect(restored?.messages[1]?.parentId).toBe(restored?.messages[0]?.id);
		expect(createAttempts).toBe(3);
		expect(appendMessage.mock.calls.filter(([message]) => message.role === "user")
			.map(([message]) => message.content)).toEqual(["第一次保存会失败", "编辑后重新发送"]);
	});
});
