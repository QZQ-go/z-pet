// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiChatEvent } from "../ai/ai-chat-events";
import { createMemoryConversationStore } from "./conversation-memory-store";
import { mountPetChatApp, type PetChatAppController } from "./pet-chat-app";

async function* idleResponder(): AsyncIterable<AiChatEvent> {
	// No events: mount-only fixture.
}

function seedStore() {
	return createMemoryConversationStore({
		activeSessionId: "session-active",
		sessions: [
			{
				id: "session-active",
				title: "当前会话",
				titleSource: "user-renamed",
				createdAt: "2026-09-20T10:00:00.000Z",
				updatedAt: "2026-09-20T10:05:00.000Z",
				messages: [
					{
						id: "message-a1",
						sessionId: "session-active",
						role: "user",
						content: "当前会话消息",
						includeInAiHistory: true,
						createdAt: "2026-09-20T10:00:00.000Z",
					},
				],
			},
			{
				id: "session-quick",
				title: "快捷输入会话",
				titleSource: "user-renamed",
				createdAt: "2026-09-24T10:00:00.000Z",
				updatedAt: "2026-09-24T10:05:00.000Z",
				messages: [
					{
						id: "message-q1",
						sessionId: "session-quick",
						role: "user",
						content: "帮我看一下桌面",
						includeInAiHistory: true,
						createdAt: "2026-09-24T10:00:00.000Z",
					},
					{
						id: "message-q2",
						sessionId: "session-quick",
						role: "assistant",
						content: "看完了，给你三条重点。",
						includeInAiHistory: true,
						createdAt: "2026-09-24T10:01:00.000Z",
					},
				],
			},
		],
	});
}

async function mountChat(options: {
	conversationStore: ReturnType<typeof seedStore>;
	initialFocusTarget?: { sessionId: string; messageId?: string };
}): Promise<{ root: HTMLElement; controller: PetChatAppController }> {
	const root = document.createElement("div");
	document.body.appendChild(root);
	const controller = mountPetChatApp(root, {
		conversationStore: options.conversationStore,
		companionIdentity: { name: "A", suiteId: "suite-a" },
		respond: () => idleResponder(),
		initialFocusTarget: options.initialFocusTarget,
	});
	await vi.waitFor(() => {
		expect(root.querySelector('[data-chat-messages]')).not.toBeNull();
	});
	return { root, controller };
}

describe("pet-chat-app locateMessage (quick input entry)", () => {
	afterEach(() => {
		document.body.replaceChildren();
	});

	it("locates a persisted quick turn session and message after mount", async () => {
		const conversationStore = seedStore();
		const { root, controller } = await mountChat({
			conversationStore,
			initialFocusTarget: { sessionId: "session-quick", messageId: "message-q2" },
		});

		await vi.waitFor(() => {
			expect(root.querySelector('[data-chat-session-row][aria-current="page"]')?.getAttribute("data-chat-session-id")).toBe("session-quick");
		});
		expect(root.querySelector('[data-chat-message-id="message-q2"]')).not.toBeNull();

		// Locating again on the already-active session keeps working.
		await controller.locateMessage({ sessionId: "session-quick", messageId: "message-q1" });
		expect(root.querySelector('[data-chat-message-id="message-q1"]')).not.toBeNull();
		controller.dispose();
	});

	it("switches to another persisted session on locate requests", async () => {
		const conversationStore = seedStore();
		const { root, controller } = await mountChat({ conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector('[data-chat-session-row][aria-current="page"]')?.getAttribute("data-chat-session-id")).toBe("session-active");
		});

		await controller.locateMessage({ sessionId: "session-quick", messageId: "message-q2" });
		expect(root.querySelector('[data-chat-session-row][aria-current="page"]')?.getAttribute("data-chat-session-id")).toBe("session-quick");
		expect(root.querySelector('[data-chat-message-id="message-q2"]')).not.toBeNull();

		const activeSessionId = await conversationStore.getActiveSessionId();
		expect(activeSessionId).toBe("session-quick");
		controller.dispose();
	});

	it("ignores locate requests for unknown sessions without breaking the view", async () => {
		const conversationStore = seedStore();
		const { root, controller } = await mountChat({ conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector('[data-chat-session-row][aria-current="page"]')?.getAttribute("data-chat-session-id")).toBe("session-active");
		});

		await controller.locateMessage({ sessionId: "missing-session" });
		expect(root.querySelector('[data-chat-session-row][aria-current="page"]')?.getAttribute("data-chat-session-id")).toBe("session-active");
		controller.dispose();
	});

	it("locates a quick reply appended to the active session while full chat is hidden", async () => {
		const conversationStore = seedStore();
		const { root, controller } = await mountChat({ conversationStore });
		await vi.waitFor(() => expect(root.querySelector('[data-chat-message-id="message-a1"]')).not.toBeNull());
		controller.setWindowHidden(true);
		await conversationStore.appendMessage({
			id: "quick-reply-after-hide",
			sessionId: "session-active",
			role: "assistant",
			content: "从快捷输入完成的回复",
			includeInAiHistory: true,
			parentId: "message-a1",
		});
		controller.setWindowHidden(false);
		await controller.locateMessage({ sessionId: "session-active", messageId: "quick-reply-after-hide" });
		expect(root.querySelector('[data-chat-message-id="quick-reply-after-hide"]')?.textContent).toContain("从快捷输入完成的回复");
		controller.dispose();
	});

	it("catches up to a hidden quick follow-up and shows partial text before it settles", async () => {
		const conversationStore = seedStore();
		const { root, controller } = await mountChat({ conversationStore });
		const sessionId = "session-active";
		await vi.waitFor(() => expect(root.querySelector('[data-chat-message-id="message-a1"]')).not.toBeNull());
		controller.setWindowHidden(true);
		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = "已保留的草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await conversationStore.appendMessage({
			id: "quick-follow-up",
			sessionId,
			role: "user",
			content: "我想要更多桌宠",
			includeInAiHistory: true,
			parentId: "message-a1",
		});
		controller.refreshQuickInputHistory({ sessionId, streaming: false, sequence: 1 });
		const assistantMessageId = "quick-assistant";
		await conversationStore.appendMessage({
			id: assistantMessageId,
			sessionId,
			role: "assistant",
			content: "",
			includeInAiHistory: false,
			parentId: "quick-follow-up",
			metadata: { status: "streaming" },
		});
		controller.refreshQuickInputHistory({ sessionId, assistantMessageId, streaming: true, sequence: 2 });
		expect(root.querySelector('[data-chat-message-id="quick-follow-up"]')).toBeNull();

		controller.setWindowHidden(false);
		await vi.waitFor(() => expect(root.querySelector('[data-chat-message-id="quick-follow-up"]')?.textContent).toContain("我想要更多桌宠"));
		expect(root.querySelector('[data-chat-typing]')).not.toBeNull();
		expect(root.querySelector('[data-chat-stop]')).toBeNull();
		expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
		expect(root.querySelector('[data-chat-session-active="true"]')?.getAttribute("data-chat-session-status")).toBe("running");
		expect(controller.getDraftText()).toBe("已保留的草稿");

		await conversationStore.updateMessageContent({
			sessionId, messageId: assistantMessageId, content: "我先去看看", metadata: { status: "streaming" },
		});
		controller.refreshQuickInputHistory({ sessionId, assistantMessageId, streaming: true, sequence: 3 });
		await vi.waitFor(() => expect(root.querySelector('[data-chat-message-id="quick-assistant"]')?.textContent).toContain("我先去看看"));
		expect(root.querySelector('[data-chat-typing]')).not.toBeNull();
		expect(root.querySelector('[data-chat-message-id="quick-assistant"]')?.textContent).not.toContain("已中断");

		await conversationStore.updateMessageContent({
			sessionId, messageId: assistantMessageId, content: "找到更多桌宠了", metadata: { status: "completed" }, includeInAiHistory: true,
		});
		controller.refreshQuickInputHistory({ sessionId, assistantMessageId, streaming: false, sequence: 4 });
		controller.refreshQuickInputHistory({ sessionId, assistantMessageId, streaming: true, sequence: 3 });
		await vi.waitFor(() => expect(root.querySelector('[data-chat-message-id="quick-assistant"]')?.textContent).toContain("找到更多桌宠了"));
		expect(root.querySelector('[data-chat-typing]')).toBeNull();
		expect(root.querySelectorAll('[data-chat-message-id="quick-follow-up"][data-chat-message]')).toHaveLength(1);
		controller.dispose();
	});

	it("reloads an existing conversation on reveal when its invalidation was missed", async () => {
		const conversationStore = seedStore();
		const { root, controller } = await mountChat({ conversationStore });
		await vi.waitFor(() => expect(root.querySelector('[data-chat-message-id="message-a1"]')).not.toBeNull());
		controller.setWindowHidden(true);
		await conversationStore.appendMessage({
			id: "quick-message-without-event", sessionId: "session-active", role: "user",
			content: "从存储补读的消息", includeInAiHistory: true, parentId: "message-a1",
		});
		controller.setWindowHidden(false);
		await vi.waitFor(() => expect(root.querySelector('[data-chat-message-id="quick-message-without-event"]')).not.toBeNull());
		controller.dispose();
	});
});
