// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiChatEvent } from "../ai/ai-chat-events";
import { createMemoryConversationStore } from "./conversation-memory-store";
import type { ConversationStore } from "./conversation-store";
import {
	createCompanionTurnCoordinator,
	isSessionUsableForSuite,
	type CompanionTurnSettledEvent,
} from "./companion-turn-coordinator";
import { createAiChatTraceStore } from "./pet-chat-observability";
import type { PetChatResponderTurnContext } from "./pet-chat-reply-controller";
import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";
import { mountPetChatApp, type PetChatResponderInput } from "./pet-chat-app";
import type { PetChatSession } from "./pet-chat-session-state";

function createSuiteSession(overrides: Partial<PetChatSession> & { id: string; suiteId?: string; messages?: PetChatSession["messages"] }): PetChatSession {
	const now = Date.parse("2026-09-24T10:00:00.000Z");
	const session: PetChatSession = {
		id: overrides.id,
		suiteId: overrides.suiteId,
		modelSelection: overrides.modelSelection,
		title: "会话",
		titleSource: "user-renamed",
		createdAt: now,
		updatedAt: now,
		messageCount: overrides.messages?.length ?? 0,
		isHydrated: true,
		messages: overrides.messages ?? [],
	};
	return session;
}

async function seedStoreFromSessions(sessions: readonly PetChatSession[], activeSessionId?: string): Promise<ConversationStore> {
	const store = createMemoryConversationStore();
	for (const session of sessions) {
		await store.createSession({
			id: session.id,
			title: session.title,
			titleSource: session.titleSource,
			suiteId: session.suiteId,
			modelSelection: session.modelSelection,
			createdAt: new Date(session.createdAt).toISOString(),
		});
		for (const message of session.messages) {
			await store.appendMessage({
				id: message.id,
				sessionId: session.id,
				parentId: message.parentId,
				role: message.role === "user" ? "user" : "assistant",
				content: message.text,
				includeInAiHistory: message.includeInAiHistory,
				createdAt: new Date(message.createdAt).toISOString(),
			});
		}
	}
	if (activeSessionId) {
		await store.setActiveSession({ sessionId: activeSessionId });
	}
	return store;
}

async function* streamEvents(events: readonly AiChatEvent[]): AsyncIterable<AiChatEvent> {
	for (const event of events) {
		yield event;
	}
}

function completingResponder(replyText: string) {
	return (input: PetChatResponderInput) => {
		const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
		return streamEvents([
			{ type: "chat-started", ...ids, suiteId: "mock", providerId: "mock", modelId: "mock" },
			{ type: "chat-text-delta", ...ids, delta: replyText },
			{ type: "chat-completed", ...ids },
		]);
	};
}

function createCoordinatorHarness(overrides: Partial<Parameters<typeof createCompanionTurnCoordinator>[0]> = {}) {
	const settled: CompanionTurnSettledEvent[] = [];
	const presenceSignals: AiChatPresenceFeedbackSignal[] = [];
	const traceStore = createAiChatTraceStore();
	const options = {
		conversationStore: overrides.conversationStore ?? createMemoryConversationStore(),
		getSuiteId: overrides.getSuiteId ?? (() => "suite-a"),
		respond: overrides.respond ?? completingResponder("快捷回复"),
		getAiSettings: overrides.getAiSettings ?? (() => undefined),
		traceStore,
		onTurnSettled: (event: CompanionTurnSettledEvent) => {
			settled.push(event);
		},
		onPresenceSignal: (signal: AiChatPresenceFeedbackSignal) => {
			presenceSignals.push(signal);
		},
		createSessionId: () => `session-${crypto.randomUUID()}`,
		createMessageId: () => `message-${crypto.randomUUID()}`,
		createTurnId: () => `turn-${crypto.randomUUID()}`,
		...overrides,
	};
	const coordinator = createCompanionTurnCoordinator(options);
	return { coordinator, settled, presenceSignals, traceStore, options };
}

describe("isSessionUsableForSuite", () => {
	it("adopts an empty session only when the store has no suite opinion or it matches", () => {
		expect(isSessionUsableForSuite(createSuiteSession({ id: "s1", suiteId: undefined }), "suite-a")).toBe(true);
		expect(isSessionUsableForSuite(createSuiteSession({ id: "s1", suiteId: "suite-a" }), "suite-a")).toBe(true);
		expect(isSessionUsableForSuite(createSuiteSession({ id: "s1", suiteId: "suite-b" }), "suite-a")).toBe(false);
	});

	it("keeps historical sessions readable but not usable for another suite", () => {
		const withHistory = createSuiteSession({
			id: "s1",
			suiteId: "suite-b",
			messages: [{ id: "m1", role: "user", text: "旧内容", includeInAiHistory: true, createdAt: 0 }],
		});
		expect(isSessionUsableForSuite(withHistory, "suite-a")).toBe(false);
		expect(isSessionUsableForSuite(withHistory, "suite-b")).toBe(true);
		expect(isSessionUsableForSuite(createSuiteSession({ id: "s2", suiteId: undefined, messages: withHistory.messages }), "suite-a")).toBe(false);
	});
});

describe("createCompanionTurnCoordinator", () => {
	beforeEach(() => {
		vi.useRealTimers();
	});

	afterEach(() => {
		document.body.replaceChildren();
	});

	it("appends a quick turn to the suite-matching active session and settles with the assistant reply", async () => {
		const conversationStore = await seedStoreFromSessions([
			createSuiteSession({
				id: "existing",
				suiteId: "suite-a",
				messages: [{ id: "m1", role: "user", text: "上一轮", includeInAiHistory: true, createdAt: 0 }],
			}),
		], "existing");
		const harness = createCoordinatorHarness({ conversationStore });

		const submission = await harness.coordinator.submit({ text: "帮我看一眼桌面", entryPoint: "quick-input" });
		expect(submission.status).toBe("submitted");
		if (submission.status !== "submitted") return;
		expect(submission.turn.sessionId).toBe("existing");

		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		const settled = harness.settled[0]!;
		expect(settled.outcome).toBe("completed");
		expect(settled.assistantText).toBe("快捷回复");
		expect(settled.turn.userMessageId).toBe(submission.turn.userMessageId);
		expect(settled.turn.entryPoint).toBe("quick-input");

		const saved = await conversationStore.getSession({ sessionId: "existing" });
		expect(saved?.messages.map((message) => message.content)).toEqual(["上一轮", "帮我看一眼桌面", "快捷回复"]);
		expect(saved?.messages[1]?.role).toBe("user");
		expect(saved?.messages[2]?.role).toBe("assistant");
	});

	it("creates a fresh suite session when the active session belongs to another suite", async () => {
		const conversationStore = await seedStoreFromSessions([
			createSuiteSession({
				id: "other-suite",
				suiteId: "suite-b",
				modelSelection: { configurationId: "openai__m", modelId: "m" },
				messages: [{ id: "m1", role: "user", text: "另一只桌宠的记录", includeInAiHistory: true, createdAt: 0 }],
			}),
		], "other-suite");
		const harness = createCoordinatorHarness({ conversationStore });

		const submission = await harness.coordinator.submit({ text: "你好" });
		expect(submission.status).toBe("submitted");
		if (submission.status !== "submitted") return;
		expect(submission.turn.sessionId).not.toBe("other-suite");

		const activeSessionId = await conversationStore.getActiveSessionId();
		expect(activeSessionId).toBe(submission.turn.sessionId);
		const created = await conversationStore.getSession({ sessionId: submission.turn.sessionId });
		expect(created?.suiteId).toBe("suite-a");
		expect(created?.modelSelection).toEqual({ configurationId: "openai__m", modelId: "m" });

		const otherSuite = await conversationStore.getSession({ sessionId: "other-suite" });
		expect(otherSuite?.messages).toHaveLength(1);
	});

	it("sends a new topic to a fresh active session with the new-chat model", async () => {
		const conversationStore = await seedStoreFromSessions([
			createSuiteSession({
				id: "previous", suiteId: "suite-a",
				modelSelection: { configurationId: "previous-route", modelId: "previous-model" },
				messages: [{ id: "original", role: "user", text: "旧话题", includeInAiHistory: true, createdAt: 0 }],
			}),
		], "previous");
		const defaultModel = { configurationId: "default-route", modelId: "new-chat-model" };
		const harness = createCoordinatorHarness({ conversationStore, getNewSessionModelSelection: () => defaultModel });
		const submission = await harness.coordinator.submit({ text: "新话题", newSession: true });
		expect(submission.status).toBe("submitted");
		if (submission.status !== "submitted") return;
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		const sessionId = submission.turn.sessionId;
		expect(await conversationStore.getActiveSessionId()).toBe(sessionId);
		const created = await conversationStore.getSession({ sessionId });
		expect(created).toMatchObject({ suiteId: "suite-a", modelSelection: defaultModel });
		expect(created?.messages.map((message) => message.content)).toEqual(["新话题", "快捷回复"]);
		const previous = await conversationStore.getSession({ sessionId: "previous" });
		expect(previous?.messages.map((message) => message.content)).toEqual(["旧话题"]);
	});

	it("keeps the previous chat active and allows retry when the first send fails", async () => {
		const conversationStore = await seedStoreFromSessions([createSuiteSession({ id: "previous", suiteId: "suite-a" })], "previous");
		vi.spyOn(conversationStore, "appendMessage").mockRejectedValueOnce(new Error("write failed"));
		const harness = createCoordinatorHarness({ conversationStore });
		const draft = { text: "新话题", newSession: true };
		expect(await harness.coordinator.submit(draft)).toEqual({ status: "blocked", reason: "append-failed" });
		expect(await conversationStore.getActiveSessionId()).toBe("previous");
		expect((await conversationStore.listSessions()).map((session) => session.id)).toEqual(["previous"]);
		expect((await harness.coordinator.submit(draft)).status).toBe("submitted");
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		expect(await conversationStore.listSessions()).toHaveLength(2);
	});

	it("rejects an empty quick submission without touching the store", async () => {
		const conversationStore = createMemoryConversationStore();
		const harness = createCoordinatorHarness({ conversationStore });

		const submission = await harness.coordinator.submit({ text: "   " });
		expect(submission).toEqual({ status: "blocked", reason: "empty-text" });
	});

	it("blocks a second turn while the current suite turn is active", async () => {
		let release: (() => void) | undefined;
		const harness = createCoordinatorHarness({
			respond: (input) => (async function* () {
				const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
				yield { type: "chat-started", ...ids, suiteId: "mock", providerId: "mock", modelId: "mock" };
				await new Promise<void>((resolve) => { release = resolve; });
				yield { type: "chat-text-delta", ...ids, delta: "慢回复" };
				yield { type: "chat-completed", ...ids };
			})(),
		});

		const first = await harness.coordinator.submit({ text: "第一件工作" });
		expect(first.status).toBe("submitted");
		await vi.waitFor(() => expect(release).toBeTypeOf("function"));
		const second = await harness.coordinator.submit({ text: "第二件工作" });
		expect(second.status).toBe("busy");
		if (second.status === "busy") {
			expect(second.source).toBe("coordinator-turn");
			expect(second.activeTurn?.sessionId).toBe((first as { turn: { sessionId: string } }).turn.sessionId);
		}

		release?.();
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
	});

	it("blocks a quick turn while a native work task is running in any window", async () => {
		const harness = createCoordinatorHarness({ isActiveWorkTask: async () => true });
		const submission = await harness.coordinator.submit({ text: "再来一件事" });
		expect(submission.status).toBe("busy");
		if (submission.status === "busy") {
			expect(submission.source).toBe("work-task");
		}
		expect(harness.settled).toHaveLength(0);
	});

	it("settles a cancelled turn and aborts the responder", async () => {
		let aborted = false;
		let release: (() => void) | undefined;
		const harness = createCoordinatorHarness({
			respond: (input) => (async function* () {
				const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
				try {
					yield { type: "chat-started", ...ids, suiteId: "mock", providerId: "mock", modelId: "mock" };
					await new Promise<void>((resolve) => { release = resolve; });
					yield { type: "chat-text-delta", ...ids, delta: "不应到达" };
					yield { type: "chat-completed", ...ids };
				} finally {
					aborted = input.signal?.aborted ?? false;
				}
			})(),
		});

		const submission = await harness.coordinator.submit({ text: "会被取消" });
		expect(submission.status).toBe("submitted");
		await vi.waitFor(() => expect(release).toBeTypeOf("function"));
		harness.coordinator.cancelActiveTurn();
		release?.();
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		expect(harness.settled[0]!.outcome).toBe("cancelled");
		await vi.waitFor(() => expect(aborted).toBe(true));
		expect(harness.settled[0]!.assistantText).toBeUndefined();
	});

	it("settles a failed turn with the persisted error message", async () => {
		const harness = createCoordinatorHarness({
			respond: () => {
				throw new Error("responder exploded");
			},
		});

		const submission = await harness.coordinator.submit({ text: "触发失败" });
		expect(submission.status).toBe("submitted");
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		const settled = harness.settled[0]!;
		expect(settled.outcome).toBe("failed");
		expect(settled.errorKind).toBe("provider-unavailable");
		expect(settled.assistantMessageId).toBeTypeOf("string");
	});

	it.each(["failed", "cancelled"] as const)("ends quick-turn presence once when the turn is %s", async (outcome) => {
		const presenceSignals: AiChatPresenceFeedbackSignal[] = [];
		let releaseStartedDispatch!: () => void;
		const startedDispatchGate = new Promise<void>((resolve) => { releaseStartedDispatch = resolve; });
		let reportStarted!: () => void;
		const startedReported = new Promise<void>((resolve) => { reportStarted = resolve; });
		const harness = createCoordinatorHarness({
			onPresenceSignal: async (signal) => {
				presenceSignals.push(signal);
				if (signal.type === "presence-started") {
					reportStarted();
					await startedDispatchGate;
				}
			},
			respond: (input) => (async function* () {
				const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
				yield { type: "chat-started", ...ids, suiteId: "suite-a", providerId: "mock", modelId: "mock" };
				await startedReported;
				releaseStartedDispatch();
				await new Promise((resolve) => setTimeout(resolve, 0));
				if (outcome === "failed") {
					yield { type: "chat-failed", ...ids, error: "provider-unavailable", recoverable: true };
				} else {
					yield { type: "chat-cancelled", ...ids, reason: "user-stop" };
				}
			})(),
		});

		await harness.coordinator.submit({ text: "结束快捷回复" });
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		await vi.waitFor(() => expect(presenceSignals.some((signal) => signal.type === "presence-ended")).toBe(true));
		const endedSignals = presenceSignals.filter((signal) => signal.type === "presence-ended");
		expect(endedSignals).toHaveLength(1);
		expect(endedSignals[0]).toMatchObject({ reason: outcome });
	});

	it("settles a turn as failed when the responder stream ends without a terminal event", async () => {
		const harness = createCoordinatorHarness({
			respond: (input) => (async function* () {
				yield { type: "chat-started", conversationId: input.conversationId ?? "", messageId: input.messageId ?? "", suiteId: "mock", providerId: "mock", modelId: "mock" };
				yield { type: "chat-text-delta", conversationId: input.conversationId ?? "", messageId: input.messageId ?? "", delta: "半截回复" };
			})(),
		});

		const submission = await harness.coordinator.submit({ text: "无终态" });
		expect(submission.status).toBe("submitted");
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		expect(harness.settled[0]!.outcome).toBe("failed");
		expect(harness.settled[0]!.assistantText).toBe("半截回复");
		expect(harness.settled[0]!.errorKind).toBe("unknown");
	});

	it("records entry point metadata in the low-sensitivity trace and keeps presence signals flowing", async () => {
		const harness = createCoordinatorHarness();

		const submission = await harness.coordinator.submit({ text: "记录入口", entryPoint: "quick-input" });
		if (submission.status !== "submitted") throw new Error("Expected a submitted quick turn");
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));

		const entries = harness.traceStore.listRecent(50);
		const submitted = entries.filter((entry) => entry.step === "turn-submitted");
		expect(submitted).toHaveLength(1);
		expect(submitted[0]!.payloadSummary).toMatchObject({ entryPoint: "quick-input" });

		const identity = { suiteId: "suite-a", turnId: submission.turn.turnId };
		expect(harness.presenceSignals).toEqual(expect.arrayContaining([
			expect.objectContaining({ ...identity, type: "presence-started", slot: "thinking" }),
			expect.objectContaining({ ...identity, type: "presence-ended", slot: "thinking" }),
		]));
	});

	it("keeps the assistant reply searchable through the same conversation store contract as the chat window", async () => {
		const conversationStore = createMemoryConversationStore();
		const harness = createCoordinatorHarness({ conversationStore });

		await harness.coordinator.submit({ text: "找到桌面上的资料", entryPoint: "quick-input" });
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));

		const results = await conversationStore.searchMessages({ query: "快捷回复" });
		expect(results).toHaveLength(1);
		expect(results[0]!.message.role).toBe("assistant");

		const activeSessionId = await conversationStore.getActiveSessionId();
		const session = await conversationStore.getSession({ sessionId: activeSessionId! });
		expect(session?.messages).toHaveLength(2);
	});

	it("associates the native work request id with the persisted assistant message", async () => {
		const conversationStore = createMemoryConversationStore();
		const harness = createCoordinatorHarness({
			conversationStore,
			respond: (input) => {
				const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
				return (async function* () {
					// The production responder reports the native request id through
					// the shared runner-dispatch trace before streaming.
					input.appendTrace?.({
						traceId: `trace-${ids.messageId}`,
						step: "runner-dispatch",
						conversationId: ids.conversationId,
						messageId: ids.messageId,
						payloadSummary: { requestId: "chat-work-1" },
						result: "ok",
					});
					yield { type: "chat-started", ...ids, suiteId: "mock", providerId: "mock", modelId: "mock" };
					yield { type: "chat-text-delta", ...ids, delta: "带工作记录的回复" };
					yield { type: "chat-completed", ...ids };
				})();
			},
		});

		const submission = await harness.coordinator.submit({ text: "整理一下桌面", entryPoint: "quick-input" });
		expect(submission.status).toBe("submitted");
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		expect(harness.settled[0]!.workRequestId).toBe("chat-work-1");

		const activeSessionId = await conversationStore.getActiveSessionId();
		const session = await conversationStore.getSession({ sessionId: activeSessionId! });
		const assistantMessage = session?.messages.find((message) => message.role === "assistant");
		expect(assistantMessage?.metadata?.workRequestId).toBe("chat-work-1");
	});

	it("allows a new turn after the previous one settled", async () => {
		const harness = createCoordinatorHarness();
		await harness.coordinator.submit({ text: "第一轮" });
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		const second = await harness.coordinator.submit({ text: "第二轮" });
		expect(second.status).toBe("submitted");
		await vi.waitFor(() => expect(harness.settled).toHaveLength(2));
	});

	it("reports a store failure as blocked instead of starting a turn", async () => {
		const failingStore = {
			...createMemoryConversationStore(),
			getActiveSessionId: () => Promise.reject(new Error("store down")),
		} as ConversationStore;
		const harness = createCoordinatorHarness({ conversationStore: failingStore });

		const submission = await harness.coordinator.submit({ text: "任何内容" });
		expect(submission).toEqual({ status: "blocked", reason: "store-unavailable" });
		expect(harness.settled).toHaveLength(0);
	});

	it("shares one request chain with the full chat window over the same conversation store", async () => {
		const conversationStore = createMemoryConversationStore();
		const replyTexts = ["窗口回复", "快捷回复"];
		let call = 0;
		const respond = (input: PetChatResponderInput) => {
			const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
			return streamEvents([
				{ type: "chat-started", ...ids, suiteId: "suite-a", providerId: "mock", modelId: "mock" },
				{ type: "chat-text-delta", ...ids, delta: replyTexts[call] ?? "回复" },
				{ type: "chat-completed", ...ids },
			]);
		};

		// Normal chat window path: mount the full UI and send from the composer.
		const root = document.createElement("div");
		document.body.appendChild(root);
		const controller = mountPetChatApp(root, {
			conversationStore,
			companionIdentity: { name: "A", suiteId: "suite-a" },
			respond,
		});
		// 历史水合完成前发送门禁会拦截提交，先等 ready 再从窗口发送。
		await vi.waitFor(() => expect(root.querySelector('[data-chat-history-load-status="ready"]')).not.toBeNull());
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		input.value = "从窗口发送";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")?.click();
		await vi.waitFor(() => {
			expect(root.textContent).toContain("窗口回复");
		});
		controller.dispose();
		document.body.removeChild(root);

		// Quick input path: the headless coordinator appends to the same
		// session through the same reply controller and store contract.
		call = 1;
		const harness = createCoordinatorHarness({ conversationStore, respond, getSuiteId: () => "suite-a" });
		const submission = await harness.coordinator.submit({ text: "从快捷输入发送", entryPoint: "quick-input" });
		expect(submission.status).toBe("submitted");
		if (submission.status !== "submitted") return;

		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		expect(harness.settled[0]!.assistantText).toBe("快捷回复");

		const activeSessionId = await conversationStore.getActiveSessionId();
		expect(activeSessionId).toBe(submission.turn.sessionId);
		const session = await conversationStore.getSession({ sessionId: submission.turn.sessionId });
		expect(session?.messages.map((message) => [message.role, message.content])).toEqual([
			["user", "从窗口发送"],
			["assistant", "窗口回复"],
			["user", "从快捷输入发送"],
			["assistant", "快捷回复"],
		]);
	});
});

describe("turn identity context (ZP-2026-0151 A2)", () => {
	afterEach(() => {
		document.body.replaceChildren();
	});

	/** 挂起第一笔 assistant 占位消息落库，模拟 prepareReply.flush 的持久化等待。 */
	function createAssistantAppendGateStore() {
		const inner = createMemoryConversationStore();
		let gated = true;
		let openGate: () => void = () => {};
		let notifyPending: () => void = () => {};
		const whenAssistantAppendPending = new Promise<void>((resolve) => { notifyPending = resolve; });
		const store: ConversationStore = {
			...inner,
			async appendMessage(input) {
				if (gated && input.role === "assistant") {
					gated = false;
					notifyPending();
					await new Promise<void>((resolve) => { openGate = resolve; });
				}
				return inner.appendMessage(input);
			},
		};
		return { store, whenAssistantAppendPending, releaseAssistantAppend: () => openGate() };
	}

	function createFactoryCoordinator(options: {
		conversationStore: ConversationStore;
		getSuiteId: () => string | undefined;
		factoryContexts: Array<PetChatResponderTurnContext | undefined>;
		settled: CompanionTurnSettledEvent[];
		respondFactory?: (turnContext: PetChatResponderTurnContext | undefined) => ReturnType<typeof completingResponder> | ((input: PetChatResponderInput) => AsyncIterable<AiChatEvent>);
	}) {
		return createCompanionTurnCoordinator({
			conversationStore: options.conversationStore,
			getSuiteId: options.getSuiteId,
			createResponder: async (_settings, turnContext) => {
				options.factoryContexts.push(turnContext);
				return options.respondFactory?.(turnContext) ?? completingResponder("快捷回复");
			},
			getAiSettings: () => ({ providerId: "openai-compatible", modelId: "gpt-5.5" }),
			onTurnSettled: (event) => { options.settled.push(event); },
		});
	}

	it("hands the responder factory the submit-bound context after the persistence wait, not ambient identity", async () => {
		const gate = createAssistantAppendGateStore();
		let ambientSuiteId = "suite-a";
		const factoryContexts: Array<PetChatResponderTurnContext | undefined> = [];
		const settled: CompanionTurnSettledEvent[] = [];
		const coordinator = createFactoryCoordinator({
			conversationStore: gate.store,
			getSuiteId: () => ambientSuiteId,
			factoryContexts,
			settled,
		});

		const submission = await coordinator.submit({ text: "A 的请求", responderContext: { suiteId: "suite-a" } });
		expect(submission.status).toBe("submitted");
		// assistant 占位持久化等待期间 ambient 套组切到 B；回合上下文仍是 A。
		await gate.whenAssistantAppendPending;
		ambientSuiteId = "suite-b";
		gate.releaseAssistantAppend();

		await vi.waitFor(() => expect(settled).toHaveLength(1));
		expect(factoryContexts).toEqual([{ suiteId: "suite-a" }]);
		if (submission.status !== "submitted") return;
		expect(settled[0]!.turn.suiteId).toBe("suite-a");
		const session = await gate.store.getSession({ sessionId: submission.turn.sessionId });
		expect(session?.suiteId).toBe("suite-a");
	});

	it("uses the model captured before the accepted message is persisted", async () => {
		const inner = createMemoryConversationStore();
		let selectedModel = "before-write";
		const createResponder = vi.fn(async () => completingResponder("快捷回复"));
		const coordinator = createCompanionTurnCoordinator({
			getSuiteId: () => "suite-a",
			getAiSettings: () => ({ providerId: "openai-compatible", modelId: selectedModel }),
			createResponder,
			conversationStore: {
				...inner,
				appendMessage(input) {
					if (input.role === "user") selectedModel = "after-write";
					return inner.appendMessage(input);
				},
			},
		});
		try {
			expect((await coordinator.submit({ text: "选择模型" })).status).toBe("submitted");
			await vi.waitFor(() => expect(createResponder).toHaveBeenCalledWith(
				expect.objectContaining({ modelId: "before-write" }), undefined, "选择模型",
			));
		} finally {
			coordinator.dispose();
		}
	});

	it("blocks a submission whose responder context belongs to another suite", async () => {
		const conversationStore = createMemoryConversationStore();
		const factoryContexts: Array<PetChatResponderTurnContext | undefined> = [];
		const settled: CompanionTurnSettledEvent[] = [];
		const coordinator = createFactoryCoordinator({
			conversationStore,
			getSuiteId: () => "suite-a",
			factoryContexts,
			settled,
		});

		const submission = await coordinator.submit({ text: "错位提交", responderContext: { suiteId: "suite-b" } });
		expect(submission).toEqual({ status: "blocked", reason: "identity-mismatch" });
		expect(await conversationStore.listSessions({})).toEqual([]);
		expect(factoryContexts).toEqual([]);
		expect(settled).toHaveLength(0);
	});

	it("binds each new submission to its own context after a cancelled turn", async () => {
		const factoryContexts: Array<PetChatResponderTurnContext | undefined> = [];
		const settled: CompanionTurnSettledEvent[] = [];
		const coordinator = createFactoryCoordinator({
			conversationStore: createMemoryConversationStore(),
			getSuiteId: () => "suite-a",
			factoryContexts,
			settled,
			respondFactory: () => (input) => streamEvents([
				{ type: "chat-started", conversationId: input.conversationId ?? "", messageId: input.messageId ?? "", suiteId: "suite-a", providerId: "mock", modelId: "mock" },
				{ type: "chat-cancelled", conversationId: input.conversationId ?? "", messageId: input.messageId ?? "", reason: "user-stop" },
			]),
		});

		await coordinator.submit({ text: "取消的回合", responderContext: { suiteId: "suite-a" } });
		await vi.waitFor(() => expect(settled).toHaveLength(1));
		expect(settled[0]!.outcome).toBe("cancelled");

		await coordinator.submit({ text: "新回合", responderContext: { suiteId: "suite-a" } });
		await vi.waitFor(() => expect(settled).toHaveLength(2));
		expect(factoryContexts).toEqual([{ suiteId: "suite-a" }, { suiteId: "suite-a" }]);
	});

	it("drops the pending run context on dispose before the responder is built", async () => {
		const gate = createAssistantAppendGateStore();
		const factoryContexts: Array<PetChatResponderTurnContext | undefined> = [];
		const settled: CompanionTurnSettledEvent[] = [];
		const coordinator = createFactoryCoordinator({
			conversationStore: gate.store,
			getSuiteId: () => "suite-a",
			factoryContexts,
			settled,
		});

		const submission = await coordinator.submit({ text: "会被卸载", responderContext: { suiteId: "suite-a" } });
		expect(submission.status).toBe("submitted");
		await gate.whenAssistantAppendPending;
		coordinator.dispose();
		gate.releaseAssistantAppend();

		expect(factoryContexts).toEqual([]);
		if (submission.status !== "submitted") return;
		await vi.waitFor(async () => {
			const session = await gate.store.getSession({ sessionId: submission.turn.sessionId });
			const assistant = session?.messages.find((message) => message.role === "assistant");
			expect(assistant?.metadata?.status).toBe("interrupted");
		});
	});
});
