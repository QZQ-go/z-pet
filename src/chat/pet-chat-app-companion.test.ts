// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { loadPetPreferences } from "../state/pet-preferences";
import { createMemoryConversationStore } from "./conversation-memory-store";
import { createConversationStoreFromPetChatHistoryStore } from "./conversation-history-store-adapter";
import type { ConversationStore } from "./conversation-store";
import { createAiChatTraceStore } from "./pet-chat-observability";
import type { PetChatResponderInput } from "./pet-chat-app";
import { createMemoryPetChatHistoryStore } from "./pet-chat-history-store";
import { PET_CHAT_COMPANION_STAGE_READY_EVENT, PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT } from "../shell/pet-chat-handoff";
import {
	currentSessionId,
	findSessionRowByDataset,
	streamEvents,
	useChatAppTestHarness,
	visibleMessageId,
	waitForHistoryHydration,
} from "./pet-chat-app-test-helpers";

function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/pet-idle.webp",
		working: "/pet-working.webp",
		"free-activity": "/pet-rest-phone.webp",
		"feedback-head-pat": "/pet-feedback-head-pat.webp",
		"feedback-shy": "/pet-feedback-shy.webp",
		"feedback-phone-call": "/pet-feedback-phone-call.webp",
		"feedback-thinking": "/pet-feedback-thinking.webp",
		expression: "/pet-expression.webp",
		"expression-singing": "/pet-expression-singing.webp",
		"expression-crying": "/pet-expression-crying.webp",
		"expression-angry": "/pet-expression-angry.webp",
		"expression-happy": "/pet-expression-happy.webp",
		"expression-sleepy": "/pet-expression-sleepy.webp",
		"expression-smug": "/pet-expression-smug.webp",
		"expression-confused": "/pet-expression-confused.webp",
	});
}

describe("pet-chat-app", () => {
	const mountChatApp = useChatAppTestHarness();

	it("keeps the companion identity accessible without rendering configured avatars", async () => {
		const root = document.createElement("div");
		const avatarSrc = "data:image/png;base64,AVATAR";
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-1",
					messages: [
						{
							id: "message-1",
							role: "assistant",
							content: "阿桃在这里。",
							createdAt: "2026-04-30T10:01:00.000Z",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			companionIdentity: {
				name: "阿桃",
				avatarSrc,
			},
		});

		expect(root.querySelector("[data-chat-companion-name]")?.textContent).toContain(
			"阿桃",
		);
		expect(root.querySelector("[data-chat-workspace]")?.getAttribute("aria-label")).toBe("与阿桃聊天");
		await vi.waitFor(() => {
			expect(
				root
					.querySelector('[data-chat-message="pet"]')
					?.getAttribute("aria-label"),
			).toBe("阿桃的消息");
		});
		expect(root.querySelector("[data-chat-companion-avatar], .pet-chat-message__avatar")).toBeNull();
	});

	it("updates the heading and message accessible names when companion identity changes", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-1",
					messages: [
						{
							id: "message-1",
							role: "assistant",
							content: "我在这里。",
							createdAt: "2026-04-30T10:01:00.000Z",
							includeInAiHistory: true,
						},
					],
				},
			],
		});
		const controller = mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			companionIdentity: {
				name: "阿桃",
				avatarSrc: "data:image/png;base64,AVATAR",
			},
		});

		await vi.waitFor(() => {
			expect(
				root
					.querySelector('[data-chat-message="pet"]')
					?.getAttribute("aria-label"),
			).toBe("阿桃的消息");
		});

		controller.setCompanionIdentity({
			name: "Q版流萤",
			avatarSrc: "",
		});

		expect(root.querySelector("[data-chat-companion-name]")?.textContent).toContain(
			"Q版流萤",
		);
		expect(root.querySelector("[data-chat-workspace]")?.getAttribute("aria-label")).toBe("与Q版流萤聊天");
		expect(
			root
				.querySelector('[data-chat-message="pet"]')
				?.getAttribute("aria-label"),
		).toBe("Q版流萤的消息");
		expect(root.querySelector('[data-chat-message="pet"]')?.textContent).toContain("我在这里。");
	});

	it("starts a fresh session when the companion suite changes", () => {
		const root = document.createElement("div");
		const controller = mountChatApp(root, {
			companionIdentity: { name: "A", suiteId: "suite-a" },
		});

		const firstSession = root.querySelector<HTMLElement>("[data-chat-session-row]")?.dataset.chatSessionId;
		expect(firstSession).toBeTruthy();
		controller.setCompanionIdentity({ name: "B", suiteId: "suite-b" });

		const sessionIds = [...root.querySelectorAll<HTMLElement>("[data-chat-session-row]")]
			.map((row) => row.dataset.chatSessionId)
			.filter((id): id is string => Boolean(id));
		expect(sessionIds).toHaveLength(1);
		expect(sessionIds[0]).not.toBe(firstSession);
	});

	it("cancels an active turn on suite change and rejects late text and actions", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const onPetEmotionSuggested = vi.fn();
		let observed: PetChatResponderInput | undefined;
		let release: (() => void) | undefined;
		let finished = false;
		const controller = mountChatApp(root, {
			conversationStore,
			companionIdentity: { name: "A", suiteId: "suite-a" },
			onPetEmotionSuggested,
			respond: (input) => (async function* () {
				observed = input;
				const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
				try {
					yield { type: "chat-started" as const, ...ids, suiteId: "suite-a", providerId: "mock", modelId: "mock" };
					await new Promise<void>((resolve) => { release = resolve; });
					yield { type: "chat-text-delta" as const, ...ids, delta: "LATE-SUITE-REPLY" };
					yield { type: "pet-emotion-suggested" as const, conversationId: ids.conversationId, emotion: "happy" as const, intensity: "low" as const, reason: "assistant-reply" as const };
					yield { type: "chat-completed" as const, ...ids };
				} finally { finished = true; }
			})(),
		});
		await waitForHistoryHydration(root);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		input.value = "before suite switch";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")?.click();
		await vi.waitFor(() => expect(release).toBeTypeOf("function"));
		controller.setCompanionIdentity({ name: "B", suiteId: "suite-b" });
		expect(observed?.signal?.aborted).toBe(true);
		release?.();
		await vi.waitFor(() => expect(finished).toBe(true));
		expect(root.textContent).not.toContain("LATE-SUITE-REPLY");
		expect(onPetEmotionSuggested).not.toHaveBeenCalled();
		const sessions = await conversationStore.listSessions();
		for (const session of sessions) {
			const saved = await conversationStore.getSession({ sessionId: session.id });
			expect(JSON.stringify(saved)).not.toContain("LATE-SUITE-REPLY");
		}
		if (observed?.conversationId) {
			const interruptedSessionId = observed.conversationId;
			// The interrupted session belongs to suite A and returns with its history.
			controller.setCompanionIdentity({ name: "A", suiteId: "suite-a" });
			await vi.waitFor(() => findSessionRowByDataset(root, interruptedSessionId));
			findSessionRowByDataset(root, interruptedSessionId).click();
			await vi.waitFor(() => expect(root.querySelector('[data-chat-message="user"]')?.textContent).toContain("before suite switch"));
			expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
		}
		controller.dispose();
	});

	it("keeps an accessible companion heading while folding the classic stage without identity cards", async () => {
		const root = document.createElement("div");
		const storage = { getItem: vi.fn(() => null) };
		const visibilityReasonController = {
			readReason: vi.fn(async () => "hidden-by-chat-handoff" as const),
			readPresenceSnapshot: vi.fn(),
			writeReason: vi.fn(async () => undefined),
			markHiddenByChatHandoff: vi.fn(async () => undefined),
			clearChatHandoffReason: vi.fn(async () => undefined),
			showMainPet: vi.fn(async () => undefined),
			writeNativeDesktopRendererPresence: vi.fn(async () => undefined),
		};

		mountChatApp(root, {
			layoutVariant: "classic",
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
			visibilityReasonController,
			companionIdentity: {
				name: "阿桃",
				avatarSrc: "data:image/png;base64,AVATAR",
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		expect(root.querySelector("h1[data-chat-companion-name]")?.textContent).toBe("阿桃");
		expect(root.querySelector("[data-chat-companion-stage-identity], [data-chat-companion-stage-summary]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-avatar]")).toBeNull();

		root.querySelector<HTMLButtonElement>("[data-chat-companion-presence-toggle]")?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.writeReason).toHaveBeenCalledWith("hidden-by-user");
			expect(root.querySelector("h1[data-chat-companion-name]")?.textContent).toBe("阿桃");
			expect(root.querySelector("[data-chat-companion-presence-toggle]")?.getAttribute("aria-label")).toBe("展开桌宠舞台");
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("true");
			expect(stage?.hasAttribute("inert")).toBe(true);
		});

		root.querySelector<HTMLButtonElement>("[data-chat-companion-presence-toggle]")?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.markHiddenByChatHandoff).toHaveBeenCalledOnce();
			expect(root.querySelector("h1[data-chat-companion-name]")?.textContent).toBe("阿桃");
			expect(root.querySelector("[data-chat-companion-presence-toggle]")?.getAttribute("aria-label")).toBe("折叠桌宠舞台");
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("false");
			expect(stage?.hasAttribute("inert")).toBe(false);
		});
	});

	it("switches rail tabs by mouse and keyboard without remounting the stage or losing the draft", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = { getItem: vi.fn(() => null) };
		const visibilityReasonController = {
			readReason: vi.fn(async () => "hidden-by-chat-handoff" as const),
			readPresenceSnapshot: vi.fn(),
			writeReason: vi.fn(async () => undefined),
			markHiddenByChatHandoff: vi.fn(async () => undefined),
			clearChatHandoffReason: vi.fn(async () => undefined),
			showMainPet: vi.fn(async () => undefined),
			writeNativeDesktopRendererPresence: vi.fn(async () => undefined),
		};

		mountChatApp(root, {
			layoutVariant: "rail-stage",
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
			visibilityReasonController,
			companionIdentity: {
				name: "阿桃",
				avatarSrc: "data:image/png;base64,AVATAR",
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const shell = root.querySelector("[data-chat-layout-variant]");
		const historyPanel = root.querySelector("[data-chat-history-panel]");
		const railStagePanel = root.querySelector("[data-chat-rail-stage-panel]");
		const stage = root.querySelector("[data-chat-companion-stage]");
		const historySection = root.querySelector("[data-chat-history-section]");
		const historyToggle = root.querySelector<HTMLButtonElement>('[data-chat-rail-tab][data-chat-companion-presence-target="history"]');

		expect(shell?.getAttribute("data-chat-layout-variant")).toBe("rail-stage");
		expect(shell?.getAttribute("data-chat-rail-stage-view")).toBe("stage");
		expect(railStagePanel?.contains(stage)).toBe(true);
		expect(historyPanel?.contains(stage)).toBe(true);
		expect(historyPanel?.children[0]?.getAttribute("data-chat-sidebar-actions")).toBe("");
		expect(historyPanel?.children[1]?.getAttribute("role")).toBe("tablist");
		expect(historyPanel?.children[2]?.getAttribute("data-chat-rail-stage-panel")).toBe("");
		expect(root.querySelector("[data-chat-rail-title]")).toBeNull();
		expect(root.querySelector(".pet-chat-titlebar-toolbar--presence")).toBeNull();
		expect(root.querySelector("h1[data-chat-companion-name]")?.textContent).toBe("阿桃");
		expect(root.querySelector("[data-chat-header-summary]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-stage-identity]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-stage-summary]")).toBeNull();
		expect(historySection?.getAttribute("aria-hidden")).toBe("true");
		expect(railStagePanel?.getAttribute("aria-hidden")).toBe("false");
		expect(stage?.getAttribute("aria-hidden")).toBe("false");
		expect(root.querySelector("[data-chat-rail-title]")).toBeNull();
		expect(historyToggle?.getAttribute("data-chat-companion-presence-target")).toBe("history");
		expect(historyToggle?.getAttribute("aria-selected")).toBe("false");

		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = "还没发送的草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		const stageTab = root.querySelector<HTMLButtonElement>('[data-chat-rail-tab][data-chat-companion-presence-target="stage"]')!;

		historyToggle?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.writeReason).toHaveBeenCalledWith("hidden-by-user");
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("aria-hidden")).toBe("true");
			expect(shell?.getAttribute("data-chat-rail-stage-view")).toBe("history");
			expect(root.querySelector("[data-chat-history-section]")?.getAttribute("aria-hidden")).toBe("false");
			expect(root.querySelector("[data-chat-rail-stage-panel]")?.getAttribute("aria-hidden")).toBe("true");
			expect(root.querySelector("[data-chat-rail-title]")).toBeNull();
			expect(historyToggle?.getAttribute("aria-selected")).toBe("true");
			expect(historyToggle?.tabIndex).toBe(0);
		});
		historyToggle?.click();
		expect(visibilityReasonController.writeReason).toHaveBeenCalledTimes(1);
		historyToggle?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
		expect(document.activeElement).toBe(stageTab);
		expect(stageTab.getAttribute("aria-selected")).toBe("true");
		expect(railStagePanel?.hasAttribute("inert")).toBe(false);
		expect(historySection?.hasAttribute("inert")).toBe(true);
		stageTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
		expect(document.activeElement).toBe(historyToggle);
		expect(historyToggle?.getAttribute("aria-selected")).toBe("true");
		historyToggle?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
		expect(document.activeElement).toBe(stageTab);
		stageTab.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
		expect(document.activeElement).toBe(historyToggle);
		historyToggle?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
		expect(document.activeElement).toBe(stageTab);
		expect(root.querySelector('[data-chat-companion-stage]')).toBe(stage);
		expect(root.querySelector('[data-chat-input]')).toBe(input);
		expect(input.value).toBe("还没发送的草稿");
		root.remove();

	});

	it("serializes working presence cleanup before the round's final expression", async () => {
		vi.useFakeTimers();
		const root = document.createElement("div");
		const dispatchOrder: string[] = [];

		mountChatApp(root, {
			onPresenceFeedback(signal) {
				dispatchOrder.push(`${signal.type}:${signal.slot}`);
			},
			onPetActionSuggested(event) {
				dispatchOrder.push(`action:${event.intent.actionToken}`);
			},
			respond(input) {
				const conversationId = input.conversationId ?? "missing-conversation";
				const messageId = input.messageId ?? "missing-message";
				return streamEvents([
					{ type: "chat-execution-started", conversationId, messageId, executionId: "work-1", category: "work" },
					{ type: "chat-execution-ended", conversationId, messageId, executionId: "work-1", category: "work", outcome: "succeeded" },
					{ type: "chat-execution-started", conversationId, messageId, executionId: "work-2", category: "work" },
					{ type: "chat-execution-ended", conversationId, messageId, executionId: "work-2", category: "work", outcome: "succeeded" },
					{
						type: "pet-action-suggested",
						conversationId,
						messageId,
						intent: {
							schemaVersion: 1,
							conversationId,
							suiteId: "default-suite",
							source: "llm-tool-call",
							reason: "assistant-reply",
							actionToken: "expression-happy",
						},
					},
					{ type: "chat-text-delta", conversationId, messageId, delta: "完成啦" },
					{ type: "chat-completed", conversationId, messageId },
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) throw new Error("Expected chat composer controls to mount");

		input.value = "完成后做个表情";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.advanceTimersByTimeAsync(0);
		expect(root.textContent).toContain("完成啦");
		expect(dispatchOrder).toEqual([
			"presence-started:thinking", "presence-ended:thinking", "presence-started:working",
		]);
		await vi.advanceTimersByTimeAsync(1381);
		await vi.waitFor(() => {
			expect(dispatchOrder).toEqual([
				"presence-started:thinking",
				"presence-ended:thinking",
				"presence-started:working",
				"presence-ended:working",
				"action:expression-happy",
			]);
		});
		expect(root.textContent).toContain("完成啦");
	});

	it.each(["cancel", "suite", "dispose", "pagehide"] as const)("%s clears working between tools and round completion", async (operation) => {
		vi.useFakeTimers();
		const root = document.createElement("div");
		const onPresenceFeedback = vi.fn();
		const onPetActionSuggested = vi.fn();
		let releaseReply!: () => void;
		const replyGate = new Promise<void>((resolve) => { releaseReply = resolve; });
		const controller = mountChatApp(root, {
			onPresenceFeedback,
			onPetActionSuggested,
			async *respond(input) {
				const conversationId = input.conversationId!;
				const messageId = input.messageId!;
				yield { type: "chat-execution-started", conversationId, messageId, executionId: "work", category: "work" };
				yield { type: "chat-execution-ended", conversationId, messageId, executionId: "work", category: "work", outcome: "succeeded" };
				yield { type: "chat-text-delta", conversationId, messageId, delta: "文件完成" };
				await replyGate;
				yield { type: "chat-completed", conversationId, messageId };
			},
		});
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		input.value = "创建文件";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.advanceTimersByTimeAsync(36);
		expect(root.textContent).toContain("文件完成");
		expect(onPresenceFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ type: "presence-started", slot: "working" }));
		if (operation === "cancel") controller.cancelReply();
		if (operation === "suite") controller.setCompanionIdentity({ suiteId: "next-suite" });
		if (operation === "dispose") controller.dispose();
		if (operation === "pagehide") window.dispatchEvent(new Event("pagehide"));
		await vi.advanceTimersByTimeAsync(0);
		expect(onPresenceFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ type: "presence-ended", slot: "working" }));
		const callCount = onPresenceFeedback.mock.calls.length;
		releaseReply();
		await vi.advanceTimersByTimeAsync(2000);
		expect(onPresenceFeedback).toHaveBeenCalledTimes(callCount);
		expect(onPetActionSuggested).not.toHaveBeenCalled();
		controller.dispose();
	});

	it("emits thinking presence as soon as a user message enters the local reply lifecycle", async () => {
		const root = document.createElement("div");
		const onPresenceFeedback = vi.fn();
		let traceEventId = 0;
		const traceStore = createAiChatTraceStore({
			createId: () => `trace-event-${++traceEventId}`,
			now: () => new Date("2026-06-01T00:00:00.000Z"),
		});
		let releaseResponder: (() => void) | undefined;
		const responderCanContinue = new Promise<void>((resolve) => {
			releaseResponder = resolve;
		});

		mountChatApp(root, {
			onPresenceFeedback,
			traceStore,
			async *respond(input) {
				await responderCanContinue;
				yield {
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				};
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "先想一下";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(onPresenceFeedback).toHaveBeenCalledWith(expect.objectContaining({
				type: "presence-started",
				slot: "thinking",
				conversationId: currentSessionId(root),
				messageId: visibleMessageId(root),
				turnId: expect.any(String),
			}));
		});
		expect(traceStore.listRecent()).toEqual(expect.arrayContaining([
			expect.objectContaining({
				traceId: `chat:${currentSessionId(root)}:${visibleMessageId(root)}`,
				step: "chat-lifecycle",
				conversationId: currentSessionId(root),
				messageId: visibleMessageId(root),
				result: "ok",
				payloadSummary: expect.objectContaining({
					eventType: "chat-started",
					providerId: "local",
					modelId: "local",
				}),
			}),
			expect.objectContaining({
				traceId: `chat:${currentSessionId(root)}:${visibleMessageId(root)}`,
				step: "presence-routed",
				conversationId: currentSessionId(root),
				messageId: visibleMessageId(root),
				result: "ok",
				payloadSummary: expect.objectContaining({
					eventType: "chat-started",
					signalType: "presence-started",
					slot: "thinking",
				}),
			}),
		]));

		releaseResponder?.();
	});

	it("routes thinking presence to the embedded companion stage before falling back to the main window callback", async () => {
		const root = document.createElement("div");
		const onPresenceFeedback = vi.fn();
		const traceStore = createAiChatTraceStore();
		const storage = { getItem: vi.fn(() => null) };
		let releaseResponder: (() => void) | undefined;
		const responderCanContinue = new Promise<void>((resolve) => {
			releaseResponder = resolve;
		});

		mountChatApp(root, {
			onPresenceFeedback,
			traceStore,
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			async *respond(input) {
				await responderCanContinue;
				yield {
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				};
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "先想一下";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(traceStore.listRecent().some((event) => event.step === "adapter-dispatch")).toBe(true);
		});
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage] .pet-stage")?.getAttribute("data-pet-applied-action-id")).toBe("thinking-tilt");
		});
		expect(traceStore.listRecent()).toEqual(expect.arrayContaining([
			expect.objectContaining({
				sourceWindow: "chat",
				step: "adapter-dispatch",
				result: "ok",
				payloadSummary: expect.objectContaining({
					status: "accepted",
					targetWindow: "pet-chat",
				}),
			}),
			expect.objectContaining({
				sourceWindow: "chat",
				step: "runtime-command",
				result: "ok",
				payloadSummary: expect.objectContaining({
					actionToken: "feedback-thinking",
					targetWindow: "pet-chat",
				}),
			}),
		]));
		expect(onPresenceFeedback).not.toHaveBeenCalled();
		releaseResponder?.();
	});

	it("routes companion stage touch through the runtime adapter and trigger bindings", async () => {
		const root = document.createElement("div");
		const traceStore = createAiChatTraceStore();
		const storage = { getItem: vi.fn(() => null) };

		const controller = mountChatApp(root, {
			traceStore,
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: {
					...loadPetPreferences(storage),
					dividerPercent: 25,
				},
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage] .pet-stage");
		const stageHost = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
		const card = root.querySelector<HTMLElement>("[data-chat-companion-stage] .pet-card");

		if (!stage || !stageHost || !card) {
			throw new Error("Expected chat companion stage to mount");
		}

		vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		for (let index = 0; index < 5; index += 1) {
			controller.setCompanionIdentity({ name: `小 Z ${index}` });
		}
		stageHost.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, clientX: 60, clientY: 10 }));

		await vi.waitFor(() => {
			expect(stage.classList.contains("pet--feedback-head-pat")).toBe(true);
		});
		await vi.waitFor(() => {
			expect(traceStore.listRecent().some((event) => event.step === "adapter-dispatch")).toBe(true);
		});
		expect(traceStore.listRecent()).toEqual(expect.arrayContaining([
			expect.objectContaining({
				sourceWindow: "chat",
				step: "adapter-dispatch",
				result: "ok",
				payloadSummary: expect.objectContaining({
					eventType: "user-touch",
					triggerToken: "pet-click.head",
					actionToken: "feedback-head-pat",
					targetPresence: "chatDocked",
					targetWindow: "pet-chat",
				}),
			}),
			expect.objectContaining({
				sourceWindow: "chat",
				step: "runtime-command",
				result: "ok",
				payloadSummary: expect.objectContaining({
					actionToken: "feedback-head-pat",
					actionGroupId: "feedback-head-pat",
					targetWindow: "pet-chat",
				}),
			}),
		]));
		expect(traceStore.listRecent().filter((event) => event.step === "adapter-dispatch"
			&& event.payloadSummary?.eventType === "user-touch")).toHaveLength(1);
		controller.dispose();
	});

	it.each(["classic", "rail-stage"] as const)("keeps the %s stage and its ancestors connected across streamed replies", async (layoutVariant) => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = { getItem: vi.fn(() => null) };
		let releaseResponder: (() => void) | undefined;
		const responderCanContinue = new Promise<void>((resolve) => {
			releaseResponder = resolve;
		});

		const controller = mountChatApp(root, {
			layoutVariant,
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			async *respond(input) {
				yield {
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "收到",
				};
				await responderCanContinue;
				yield {
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				};
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});
		const initialStageHost = root.querySelector("[data-chat-companion-stage]")!;
		const ancestors = new Set<Node>();
		for (let node: Node | null = initialStageHost; node && node !== root; node = node.parentNode) ancestors.add(node);
		const removedAncestors: Node[] = [];
		const observer = new MutationObserver((records) => {
			for (const record of records) {
				removedAncestors.push(...Array.from(record.removedNodes).filter((node) => ancestors.has(node)));
			}
		});
		observer.observe(root, { childList: true, subtree: true });

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "说句话";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("收到");
		});
		expect(root.querySelector("[data-chat-companion-stage]")).toBe(initialStageHost);
		expect(initialStageHost.isConnected).toBe(true);
		expect(removedAncestors).toEqual([]);

		releaseResponder?.();
		observer.disconnect();
		controller.dispose();
		root.remove();
	});

	it("emits ready for a new handoff request when reusing an already mounted chat stage", async () => {
		const root = document.createElement("div");
		const storage = { getItem: vi.fn(() => null) };
		const emit = vi.fn(async () => undefined);
		let requestHandler: ((event: { payload: unknown }) => void) | undefined;
		const listen = vi.fn(async (eventName: string, handler: (event: { payload: unknown }) => void) => {
			if (eventName === PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT) {
				requestHandler = handler;
			}
			return vi.fn();
		});

		mountChatApp(root, {
			companionStageSnapshot: {
				handoffId: "handoff-1",
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: emit,
			companionStageRequestListen: listen,
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		if (!requestHandler) {
			throw new Error("Expected companion stage request listener to be registered");
		}
		emit.mockClear();

		requestHandler({
			payload: {
				handoffId: "handoff-2",
				sourceWindow: "main",
				targetWindow: "pet-chat",
				createdAt: "2026-06-02T00:00:00.000Z",
			},
		});

		await vi.waitFor(() => {
			expect(emit).toHaveBeenCalledWith(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
				handoffId: "handoff-2",
				sourceWindow: "pet-chat",
				targetWindow: "main",
				stage: "companion",
				supports: ["idle", "thinking", "emotion", "action", "error"],
			});
		});
	});

	it("folds and expands the companion presence from system presence commands", async () => {
		const root = document.createElement("div");
		const storage = { getItem: vi.fn(() => null) };
		let presenceCommandHandler: ((event: { payload: unknown }) => void) | undefined;
		const listen = vi.fn(async (eventName: string, handler: (event: { payload: unknown }) => void) => {
			if (eventName === "z-pet://presence/command") {
				presenceCommandHandler = handler;
			}
			return vi.fn();
		});

		mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
			presenceCommandListen: listen,
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});
		const menuButton = root.querySelector<HTMLButtonElement>("[data-chat-companion-menu-button]");
		menuButton?.click();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).not.toBeNull();
			expect(menuButton?.getAttribute("aria-expanded")).toBe("true");
		});

		if (!presenceCommandHandler) {
			throw new Error("Expected presence command listener to be registered");
		}

		presenceCommandHandler({
			payload: {
				command: "hide",
				targetPresence: "chatDocked",
				source: "system-presence",
			},
		});

		await vi.waitFor(() => {
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(root.querySelector("[data-chat-companion-presence-folded]")?.getAttribute("data-chat-companion-presence-folded")).toBe("true");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("true");
			expect(stage?.hasAttribute("inert")).toBe(true);
			expect(stage?.getAttribute("data-chat-companion-stage-folded")).toBe("true");
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
			expect(menuButton?.hasAttribute("aria-controls")).toBe(false);
		});

		presenceCommandHandler({
			payload: {
				command: "show",
				targetPresence: "chatDocked",
				source: "system-presence",
			},
		});

		await vi.waitFor(() => {
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(root.querySelector("[data-chat-companion-presence-folded]")?.getAttribute("data-chat-companion-presence-folded")).toBe("false");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("false");
			expect(stage?.hasAttribute("inert")).toBe(false);
			expect(stage?.getAttribute("data-chat-companion-stage-folded")).toBe("false");
		});
	});

	it("opens a chat-docked pet context menu from the companion stage", async () => {
		const root = document.createElement("div");
		const storage = { getItem: vi.fn(() => null) };
		const visibilityReasonController = {
			readReason: vi.fn(async () => "hidden-by-chat-handoff" as const),
			readPresenceSnapshot: vi.fn(),
			writeReason: vi.fn(async () => undefined),
			markHiddenByChatHandoff: vi.fn(async () => undefined),
			clearChatHandoffReason: vi.fn(async () => undefined),
			showMainPet: vi.fn(async () => undefined),
			writeNativeDesktopRendererPresence: vi.fn(async () => undefined),
		};

		mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
			visibilityReasonController,
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
		stage?.dispatchEvent(new MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			clientX: 720,
			clientY: 180,
		}));

		await vi.waitFor(() => {
			const menu = root.querySelector<HTMLElement>("[data-chat-companion-menu]");
			expect(menu).not.toBeNull();
			expect(menu?.textContent).toContain("关闭聊天");
			expect(menu?.textContent).toContain("折叠桌宠");
			expect(menu?.textContent).not.toContain("打开聊天");
			expect(menu?.textContent).not.toContain("调整大小");
			expect(menu?.querySelector('[data-chat-companion-action="open-chat"]')).toBeNull();
			expect(menu?.querySelector('[data-chat-companion-action="resize"]')).toBeNull();
		});

		root.querySelector<HTMLButtonElement>('[data-chat-companion-action="hide-pet"]')?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.writeReason).toHaveBeenCalledWith("hidden-by-user");
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("true");
			expect(stage?.hasAttribute("inert")).toBe(true);
			expect(root.querySelector("[data-chat-companion-presence-folded]")?.getAttribute("data-chat-companion-presence-folded")).toBe("true");
		});

		stage?.dispatchEvent(new MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			clientX: 720,
			clientY: 180,
		}));

		await vi.waitFor(() => {
			expect(root.querySelector<HTMLElement>("[data-chat-companion-menu]")?.textContent).toContain("展开桌宠");
		});

		root.querySelector<HTMLButtonElement>('[data-chat-companion-action="show-pet"]')?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.markHiddenByChatHandoff).toHaveBeenCalledOnce();
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("false");
			expect(stage?.hasAttribute("inert")).toBe(false);
			expect(root.querySelector("[data-chat-companion-presence-folded]")?.getAttribute("data-chat-companion-presence-folded")).toBe("false");
		});
	});

	it("opens the chat-docked pet menu from the stage menu button and toggles it closed", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = { getItem: vi.fn(() => null) };

		mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const menuButton = root.querySelector<HTMLButtonElement>("[data-chat-companion-menu-button]");
		expect(menuButton).not.toBeNull();
		expect(menuButton?.classList.contains("pet-ui-menu-trigger")).toBe(true);
		expect(menuButton?.getAttribute("aria-haspopup")).toBe("menu");
		expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
		expect(menuButton?.hasAttribute("aria-controls")).toBe(false);
		expect(menuButton?.textContent).toBe("");
		expect(menuButton?.querySelector("svg")).not.toBeNull();

		// A real pointer click sends mousedown before click; the shell dismiss
		// handler must not close the menu the button is about to toggle.
		const pressMenuButton = (): void => {
			menuButton?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
			menuButton?.click();
		};

		pressMenuButton();

		await vi.waitFor(() => {
			const menu = root.querySelector<HTMLElement>("[data-chat-companion-menu]");
			expect(menu?.id).toBe("pet-chat-companion-menu");
			expect(menu?.textContent).toContain("关闭聊天");
			expect(menu?.textContent).toContain("折叠桌宠");
			expect(menu?.querySelector('[data-chat-companion-action="open-chat"]')).toBeNull();
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-expanded")).toBe("true");
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-controls")).toBe("pet-chat-companion-menu");
		});

		pressMenuButton();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-expanded")).toBe("false");
			expect(root.querySelector("[data-chat-companion-menu-button]")?.hasAttribute("aria-controls")).toBe(false);
		});

		pressMenuButton();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).not.toBeNull();
		});

		// Clicking the stage itself still dismisses the menu.
		root.querySelector<HTMLElement>("[data-chat-companion-stage]")?.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
		);

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-expanded")).toBe("false");
		});

		root.remove();
	});

	it.each([
		["button", 1100, 760], ["stage", 1100, 760], ["button", 560, 420], ["stage", 560, 420],
	] as const)("returns focus to the %s after Escape closes its companion menu at %ix%i", async (source, width, height) => {
		vi.stubGlobal("innerWidth", width);
		vi.stubGlobal("innerHeight", height);
		const root = document.createElement("div");
		document.body.append(root);
		const controller = mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences({ getItem: vi.fn(() => null) }),
			},
			companionStageEmit: async () => undefined,
		});
		try {
			await vi.waitFor(() => {
				expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
			});
			if (width === 560) root.querySelector<HTMLButtonElement>("[data-chat-sidebar-toggle]")!.click();
			const sourceSelector = source === "button" ? "[data-chat-companion-menu-button]" : "[data-chat-companion-stage]";
			const trigger = root.querySelector<HTMLElement>(sourceSelector)!;
			trigger.focus();
			if (source === "button") trigger.click();
			else trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
			expect(document.activeElement).toBe(root.querySelector("[data-chat-companion-action]"));
			document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
			expect(document.activeElement).toBe(root.querySelectorAll("[data-chat-companion-action]")[1]);
			document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			expect(document.activeElement).toBe(root.querySelector(sourceSelector));
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-expanded")).toBe("false");
			expect(root.querySelector<HTMLElement>(".pet-chat-shell")?.dataset.chatSidebarCollapsed).toBe("false");
		} finally {
			controller.dispose();
			root.remove();
		}
	});

	it("keeps pet context-menu state separate from the stage menu button", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const controller = mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences({ getItem: vi.fn(() => null) }),
			},
			companionStageEmit: async () => undefined,
		});
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});
		const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]")!;
		const menuButton = root.querySelector<HTMLButtonElement>("[data-chat-companion-menu-button]")!;
		const openPetMenu = (): void => {
			stage.dispatchEvent(new MouseEvent("contextmenu", {
				bubbles: true, cancelable: true, clientX: 120, clientY: 220,
			}));
		};
		const expectPetMenu = (): void => {
			const menu = root.querySelector<HTMLElement>("[data-chat-companion-menu]");
			expect(menu).not.toBeNull();
			expect(menu?.style.left).toBe("120px");
			expect(menu?.style.top).toBe("220px");
			expect(menuButton.getAttribute("aria-expanded")).toBe("false");
			expect(menuButton.hasAttribute("aria-controls")).toBe(false);
			expect(document.activeElement).not.toBe(menuButton);
		};

		openPetMenu();
		expectPetMenu();

		// The visible entry takes over the open menu at its own anchor; it must
		// not toggle closed a menu that was opened from the pet.
		vi.spyOn(menuButton, "getBoundingClientRect").mockReturnValue(new DOMRect(190, 30, 28, 28));
		menuButton.click();
		expect(root.querySelector<HTMLElement>("[data-chat-companion-menu]")?.style.top).toBe("64px");
		expect(menuButton.getAttribute("aria-expanded")).toBe("true");
		expect(menuButton.getAttribute("aria-controls")).toBe("pet-chat-companion-menu");

		// Switching back to a pet context menu clears only the button's open state.
		openPetMenu();
		expectPetMenu();

		stage.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "F10", shiftKey: true }));
		expect(document.activeElement).toBe(root.querySelector("[data-chat-companion-action]"));
		expect(menuButton.getAttribute("aria-expanded")).toBe("false");
		expect(menuButton.hasAttribute("aria-controls")).toBe(false);

		controller.dispose();
		root.remove();
	});

	it("does not read a stage menu button click as a pet tap when the pet card sits under the button", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const traceStore = createAiChatTraceStore();
		const storage = { getItem: vi.fn(() => null) };

		const controller = mountChatApp(root, {
			traceStore,
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: {
					...loadPetPreferences(storage),
					dividerPercent: 25,
				},
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const stageHost = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
		const card = root.querySelector<HTMLElement>("[data-chat-companion-stage] .pet-card");
		const menuButton = root.querySelector<HTMLButtonElement>("[data-chat-companion-menu-button]");

		if (!stageHost || !card || !menuButton) {
			throw new Error("Expected chat companion stage and its menu button to mount");
		}

		// The card covers the button corner: the click coordinates alone would
		// resolve to a head tap, so only the event target may exclude the pet.
		vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		menuButton.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, clientX: 60, clientY: 10 }));

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).not.toBeNull();
		});
		expect(traceStore.listRecent().filter((event) => event.payloadSummary?.eventType === "user-touch")).toEqual([]);

		root.querySelector<HTMLElement>("[data-chat-companion-stage] .pet-stage")?.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
		);
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
		});

		// The pet body itself still reports a head tap at the same coordinates.
		stageHost.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, clientX: 60, clientY: 10 }));

		await vi.waitFor(() => {
			expect(traceStore.listRecent().filter((event) => event.payloadSummary?.eventType === "user-touch")).toEqual([
				expect.objectContaining({
					sourceWindow: "chat",
					step: "adapter-dispatch",
					result: "ok",
					payloadSummary: expect.objectContaining({
						eventType: "user-touch",
						triggerToken: "pet-click.head",
						targetPresence: "chatDocked",
					}),
				}),
			]);
		});

		controller.dispose();
		root.remove();
	});

	it("forwards pet emotion suggestions without adding chat history messages", async () => {
		const root = document.createElement("div");
		const onPetEmotionSuggested = vi.fn();

		mountChatApp(root, {
			onPetEmotionSuggested,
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
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: "当然可以。",
					},
					{
						type: "pet-emotion-suggested",
						conversationId: input.conversationId ?? "missing-conversation",
						emotion: "happy",
						intensity: "medium",
						reason: "assistant-reply",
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

		input.value = "陪我一下";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(onPetEmotionSuggested).toHaveBeenCalledWith(expect.objectContaining({
				type: "pet-emotion-suggested",
				conversationId: currentSessionId(root),
				emotion: "happy",
				intensity: "medium",
				reason: "assistant-reply",
				turnId: expect.any(String),
			}));
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
		});

		expect(root.textContent).toContain("当然可以。");
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
		expect(root.querySelector("[data-chat-status]")).toBeNull();
	});

	it("forwards pet action suggestions without adding chat history messages", async () => {
		const root = document.createElement("div");
		const onPetActionSuggested = vi.fn();

		mountChatApp(root, {
			onPetActionSuggested,
			respond(input) {
				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "当然可以。",
					},
					{
						type: "pet-action-suggested",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						intent: {
							schemaVersion: 1,
							conversationId: input.conversationId ?? "chat-1",
							suiteId: "default-suite",
							source: "classifier",
							reason: "assistant-reply",
							actionToken: "feedback-shy",
							emotion: "shy",
							intensity: "low",
							fallbackEmotion: "shy",
							confidence: 0.7,
						},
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

		input.value = "陪我一下";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(onPetActionSuggested).toHaveBeenCalledWith(expect.objectContaining({
				type: "pet-action-suggested",
				conversationId: expect.any(String),
				messageId: expect.any(String),
				turnId: expect.any(String),
				intent: {
					schemaVersion: 1,
					conversationId: expect.any(String),
					suiteId: "default-suite",
					source: "classifier",
					reason: "assistant-reply",
					actionToken: "feedback-shy",
					emotion: "shy",
					intensity: "low",
					fallbackEmotion: "shy",
					confidence: 0.7,
				},
			}));
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
		});

		expect(root.textContent).toContain("当然可以。");
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
		expect(root.querySelector("[data-chat-status]")).toBeNull();
	});

	it("persists low-sensitivity pet suggestion event summaries through the conversation store", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const onPetEmotionSuggested = vi.fn();
		const onPetActionSuggested = vi.fn();

		mountChatApp(root, {
			conversationStore,
			onPetEmotionSuggested,
			onPetActionSuggested,
			respond(input) {
				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "当然可以。",
					},
					{
						type: "pet-emotion-suggested",
						conversationId: input.conversationId ?? "missing-conversation",
						emotion: "happy",
						intensity: "medium",
						reason: "assistant-reply",
					},
					{
						type: "pet-action-suggested",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						intent: {
							schemaVersion: 1,
							conversationId: input.conversationId ?? "chat-1",
							suiteId: "default-suite",
							source: "classifier",
							reason: "assistant-reply",
							actionToken: "feedback-shy",
							emotion: "shy",
							intensity: "low",
							fallbackEmotion: "shy",
							confidence: 0.7,
						},
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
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

		input.value = "做个动作";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const events = await conversationStore.listActionEvents();
			expect(events).toEqual([
				expect.objectContaining({
					sessionId: currentSessionId(root),
					messageId: visibleMessageId(root, 1),
					eventKind: "pet-emotion-suggested",
					emotion: "happy",
					status: "suggested",
				}),
				expect.objectContaining({
					sessionId: currentSessionId(root),
					messageId: visibleMessageId(root, 1),
					eventKind: "pet-action-suggested",
					actionToken: "feedback-shy",
					emotion: "shy",
					status: "suggested",
				}),
			]);
		});

		const persistedEventsJson = JSON.stringify(await conversationStore.listActionEvents());
		expect(persistedEventsJson).not.toContain("current-suite");
		expect(persistedEventsJson).not.toContain("classifier");
		expect(persistedEventsJson).not.toContain("confidence");
		expect(onPetEmotionSuggested).toHaveBeenCalledTimes(1);
		expect(onPetActionSuggested).toHaveBeenCalledTimes(1);
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
	});

	it("keeps pet suggestion callbacks and chat UI working when action event persistence fails", async () => {
		const root = document.createElement("div");
		const onPetActionSuggested = vi.fn();
		const backingStore = createMemoryConversationStore();
		const flakyStore: ConversationStore = {
			...backingStore,
			listSessions: (input) => backingStore.listSessions(input),
			getSession: (input) => backingStore.getSession(input),
			createSession: (input) => backingStore.createSession(input),
			renameSession: (input) => backingStore.renameSession(input),
			updateSessionTitle: (input) => backingStore.updateSessionTitle(input),
			setSessionModel: (input) => backingStore.setSessionModel(input),
			deleteSession: (input) => backingStore.deleteSession(input),
			appendMessage: (input) => backingStore.appendMessage(input),
			updateMessageContent: (input) => backingStore.updateMessageContent(input),
			setCurrentMessage: (input) => backingStore.setCurrentMessage(input),
			getActiveSessionId: () => backingStore.getActiveSessionId(),
			setActiveSession: (input) => backingStore.setActiveSession(input),
			searchMessages: (input) => backingStore.searchMessages(input),
			getAiFailureDiagnostics: (input) => backingStore.getAiFailureDiagnostics(input),
			appendActionEvent: async () => {
				throw new Error("action event persistence failed");
			},
			listActionEvents: (input) => backingStore.listActionEvents(input),
		};

		mountChatApp(root, {
			conversationStore: flakyStore,
			onPetActionSuggested,
			respond(input) {
				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "动作照常转发。",
					},
					{
						type: "pet-action-suggested",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						intent: {
							schemaVersion: 1,
							conversationId: input.conversationId ?? "chat-1",
							suiteId: "default-suite",
							source: "classifier",
							reason: "assistant-reply",
							actionToken: "feedback-shy",
							emotion: "shy",
							intensity: "low",
							fallbackEmotion: "shy",
							confidence: 0.7,
						},
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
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

		input.value = "做个动作";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"动作照常转发。",
			);
			expect(onPetActionSuggested).toHaveBeenCalledTimes(1);
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
		});
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
	});

	it("persists session-level pet suggestion summaries before an assistant message exists", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const onPetActionSuggested = vi.fn();

		mountChatApp(root, {
			conversationStore,
			onPetActionSuggested,
			respond(input) {
				return streamEvents([
					{
						type: "pet-action-suggested",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						intent: {
							schemaVersion: 1,
							conversationId: input.conversationId ?? "chat-1",
							suiteId: "default-suite",
							source: "classifier",
							reason: "user-message",
							actionToken: "expression-happy",
							emotion: "happy",
							intensity: "medium",
							fallbackEmotion: "happy",
							confidence: 0.8,
						},
					},
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "动作完成。",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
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

		input.value = "先做个动作";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const events = await conversationStore.listActionEvents();
			expect(events).toEqual([
				expect.objectContaining({
					sessionId: currentSessionId(root),
					eventKind: "pet-action-suggested",
					actionToken: "expression-happy",
					emotion: "happy",
					status: "suggested",
				}),
			]);
			expect(events[0]).not.toHaveProperty("messageId");
		});
		expect(onPetActionSuggested).toHaveBeenCalledTimes(1);
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
	});
});
