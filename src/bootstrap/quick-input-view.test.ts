// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiChatEvent } from "../ai/ai-chat-events";
import { deferAiFirstRunSetup } from "../ai/ai-first-run-setup";
import { createMemoryAiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import { bootstrapAiPersistence } from "../ai/ai-persistence-bootstrap";
import { streamAiTextChat } from "../ai/ai-gateway";
import { createMemoryAiCredentialStore, type AiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore, type AiSettingsStore } from "../ai/ai-settings-store";
import { createMemoryConversationStore } from "../chat/conversation-memory-store";
import type { ConversationStore } from "../chat/conversation-store";
import type { HostedChatClient, HostedChatSnapshot, HostedTurn } from "../chat/hosted-chat";
import * as petChatActionEvents from "../chat/pet-chat-action-events";
import type { PetChatResponderInput } from "../chat/pet-chat-reply-controller";
import type { CompanionTurnDescriptor, CompanionTurnSettledEvent } from "../chat/companion-turn-coordinator";
import { buildPetQuickInputUrl, PET_QUICK_INPUT_VIEW, PET_QUICK_INPUT_WINDOW_LABEL } from "../shell/pet-quick-input-window";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { PetPreferences } from "../state/pet-preferences-types";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { mountQuickInputView, type QuickInputViewController } from "./quick-input-view";

const { createDefaultPetChatAiResponderMock, responderImportGate } = vi.hoisted(() => {
	const gate = {
		current: Promise.resolve() as Promise<void>,
		waiting: false,
		release: (): void => {},
	};
	return {
		createDefaultPetChatAiResponderMock: vi.fn(),
		responderImportGate: {
			wait: (): Promise<void> => {
				gate.waiting = true;
				return gate.current;
			},
			block: (): void => {
				gate.current = new Promise<void>((resolve) => { gate.release = resolve; });
			},
			release: (): void => {
				gate.waiting = false;
				gate.release();
				gate.current = Promise.resolve();
			},
			isWaiting: (): boolean => gate.waiting,
		},
	};
});

vi.mock("../chat/pet-chat-ai-responder", async (importOriginal) => {
	// ZP-2026-0151 A2：responder 模块加载本身也是异步边界，测试可以挂起它。
	await responderImportGate.wait();
	return {
		...await importOriginal<typeof import("../chat/pet-chat-ai-responder")>(),
		createDefaultPetChatAiResponder: createDefaultPetChatAiResponderMock,
	};
});

async function* completingResponder(input: PetChatResponderInput): AsyncIterable<AiChatEvent> {
	const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
	yield { type: "chat-started", ...ids, suiteId: "mock", providerId: "mock", modelId: "mock" };
	yield { type: "chat-text-delta", ...ids, delta: "好的，交给我。" };
	yield { type: "chat-completed", ...ids };
}

interface ViewHarness {
	root: HTMLElement;
	controller: QuickInputViewController;
	store: ConversationStore;
	hidden: number[];
	submitted: CompanionTurnDescriptor[];
	settled: CompanionTurnSettledEvent[];
	openChat: ReturnType<typeof vi.fn>;
}

function createWebLockHarness(): { locks: LockManager; isHeld: () => boolean } {
	let held = false;
	const request = vi.fn(async (
		_name: string,
		_options: LockOptions,
		callback: (lock: Lock | null) => Promise<void>,
	) => {
		held = true;
		try {
			await callback({ name: "z-pet-quick-input-turn", mode: "shared" } as Lock);
		} finally {
			held = false;
		}
	});
	return { locks: { request } as unknown as LockManager, isHeld: () => held };
}

function createPreferencesServiceHarness(initial = createDefaultPetPreferences()): {
	service: PetPreferencesRepositoryService;
	publish: (next: ReturnType<typeof createDefaultPetPreferences>) => void;
	listenerCount: () => number;
	reload: ReturnType<typeof vi.fn>;
	unmount: ReturnType<typeof vi.fn>;
} {
	let snapshot = initial;
	const listeners = new Set<(next: typeof snapshot) => void>();
	const reload = vi.fn(async () => undefined);
	const unmount = vi.fn();
	const service = {
		getSnapshot: () => snapshot,
		getRevision: () => 0,
		subscribe: (listener: (next: typeof snapshot) => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		mount: vi.fn(async () => ({ status: "ready" as const })),
		unmount,
		reload,
		submit: vi.fn(),
	} as unknown as PetPreferencesRepositoryService;
	return {
		service,
		publish(next) {
			snapshot = next;
			for (const listener of listeners) listener(next);
		},
		listenerCount: () => listeners.size,
		reload,
		unmount,
	};
}

function createTestAiSettingsStore() {
	return createMemoryAiSettingsStore({
		activeConfigurationId: "openai-compatible__gpt-5.5__",
		configurations: [
			{
				id: "openai-compatible__gpt-5.5__",
				providerId: "openai-compatible",
				baseURL: "http://localhost:11434/v1",
				modelId: "gpt-5.5",
				modelIds: ["gpt-5.5"],
			},
		],
	});
}

async function mountView(overrides: Partial<Parameters<typeof mountQuickInputView>[1]> = {}): Promise<ViewHarness> {
	const root = document.createElement("div");
	document.body.appendChild(root);
	const store = overrides.conversationStore ?? createMemoryConversationStore();
	const hidden: number[] = [];
	const submitted: CompanionTurnDescriptor[] = [];
	const settled: CompanionTurnSettledEvent[] = [];
	const openChat = vi.fn();
	const controller = await mountQuickInputView(root, {
		conversationStore: store,
		createResponder: async () => completingResponder,
		aiSettingsStore: createTestAiSettingsStore(),
		suiteId: "suite-a",
		hideWindow: () => { hidden.push(Date.now()); },
		onSubmitted: (turn) => { submitted.push(turn); },
		onTurnSettled: (event) => { settled.push(event); },
		onOpenChat: openChat,
		...overrides,
	});
	return { root, controller, store, hidden, submitted, settled, openChat };
}

function pressKey(target: HTMLElement, key: string, init: KeyboardEventInit = {}): void {
	target.dispatchEvent(new KeyboardEvent("keydown", {
		key,
		bubbles: true,
		cancelable: true,
		...init,
	}));
}

function createAcceptingHostedChat() {
	const submit = vi.fn<HostedChatClient["submit"]>(async (input) => ({
		status: "accepted",
		turn: {
			target: { suiteId: input.suiteId, conversationId: input.conversationId, attemptId: "attempt-a" },
			submissionId: input.submissionId, messageId: "message-a", message: input.message!,
			createdAt: new Date().toISOString(), projectionPending: false, state: "accepted",
		},
	}));
	const list = vi.fn<HostedChatClient["list"]>(async (suiteId) => ({ suiteId, revision: 1, turns: [], forkCreationEnabled: true }));
	const client = { submit, list, subscribe: () => () => {} } as unknown as HostedChatClient;
	return { client, list, submit };
}

describe("hosted quick input", () => {
	it("opens turn details and stops an attempt from another window without clearing the draft", async () => {
		const turn: HostedTurn = {
			target: { suiteId: "suite-a", conversationId: "session-a", attemptId: "attempt-a" },
			submissionId: "submit-a",
			messageId: "message-a",
			message: "在完整聊天发起",
			createdAt: new Date().toISOString(),
			projectionPending: false,
			state: "running",
			origin: "pet-chat",
		};
		let receive!: (snapshot: HostedChatSnapshot) => void;
		const stop = vi.fn(async () => {});
		const detach = vi.fn();
		const subscribe: HostedChatClient["subscribe"] = (_suite, listener) => {
			receive = listener;
			return detach;
		};
		const client = { subscribe, stop } as unknown as HostedChatClient;
		const h = await mountView({ hostedChat: client });
		h.controller.getInput()!.value = "另一个草稿";
		receive({ suiteId: "suite-a", revision: 1, turns: [turn], forkCreationEnabled: true });
		const actions = () => [...h.root.querySelectorAll<HTMLButtonElement>("[data-quick-input-action]")];
		expect(actions().map((button) => button.textContent)).toEqual(["查看详情", "停止"]);
		actions()[0]!.click();
		expect(h.openChat).toHaveBeenCalledWith({ sessionId: "session-a", messageId: "attempt-a" });
		actions()[1]!.click();
		expect(stop).toHaveBeenCalledWith(turn.target);
		receive({ suiteId: "suite-a", revision: 2, turns: [{ ...turn, state: "cancelled" }], forkCreationEnabled: true });
		expect(h.controller.getInput()!.value).toBe("另一个草稿");
		expect(h.controller.getStatusText()).toBe("");
		h.controller.dispose();
		expect(detach).toHaveBeenCalledOnce();
		h.root.remove();
	});

	it("sends from an already open quick window after a model is added in settings", async () => {
		const settings = createMemoryAiSettingsStore();
		const refresh = vi.fn(async () => {});
		settings.refresh = refresh;
		const { client, submit } = createAcceptingHostedChat();
		const h = await mountView({ hostedChat: client, aiSettingsStore: settings });
		try {
			h.controller.getInput()!.value = "使用刚配置的模型";
			await h.controller.submitCurrentDraft();
			expect(h.controller.getStatusText()).toContain("还没有配置 AI");
			expect(submit).not.toHaveBeenCalled();

			refresh.mockImplementation(async () => {
				settings.saveConfiguration(createTestAiSettingsStore().getConfigurations()[0]);
			});
			await h.controller.submitCurrentDraft();
			expect(submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
				message: "使用刚配置的模型",
			}), expect.objectContaining({ route: expect.objectContaining({ modelId: "gpt-5.5" }) }));
			expect(h.controller.getInput()!.value).toBe("");
		} finally {
			h.controller.dispose();
			h.root.remove();
		}
	});

	it("keeps the draft when refreshing settings fails and sends it on retry", async () => {
		const settings = createTestAiSettingsStore();
		settings.refresh = vi.fn(async () => {}).mockRejectedValueOnce(new Error("settings read failed"));
		const { client, submit } = createAcceptingHostedChat();
		const h = await mountView({ hostedChat: client, aiSettingsStore: settings });
		try {
			const input = h.controller.getInput()!;
			input.value = "保留这条消息";
			await h.controller.submitCurrentDraft();
			expect(input.value).toBe("保留这条消息");
			expect(h.controller.getStatusText()).toContain("AI 配置");
			expect(submit).not.toHaveBeenCalled();
			expect(await h.store.listSessions()).toEqual([]);

			await h.controller.submitCurrentDraft();
			expect(submit).toHaveBeenCalledOnce();
			expect(input.value).toBe("");
		} finally {
			h.controller.dispose();
			h.root.remove();
		}
	});

	it("submits a native turn to a new conversation if the current one still has legacy history", async () => {
		const store = createMemoryConversationStore();
		const old = await store.createSession({ id: "legacy", suiteId: "suite-a" });
		await store.setActiveSession({ sessionId: old.id });
		await store.appendMessage({ sessionId: old.id, content: "旧消息", role: "user" });
		const { client, list, submit } = createAcceptingHostedChat();
		const h = await mountView({ hostedChat: client, conversationStore: store });
		h.controller.getInput()!.value = " 发给当前桌宠 ";
		await h.controller.submitCurrentDraft();
		expect(list).toHaveBeenCalledWith("suite-a", "legacy");
		expect(submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
			suiteId: "suite-a", message: "发给当前桌宠", conversationId: expect.not.stringMatching(/^legacy$/),
		}), expect.objectContaining({ route: expect.objectContaining({ modelId: "gpt-5.5" }) }));
		const sessionId = h.submitted[0]!.sessionId;
		expect(await store.getActiveSessionId()).toBe(sessionId);
		expect((await store.getSession({ sessionId: old.id }))?.messages).toHaveLength(1);
		expect(h.controller.getInput()!.value).toBe("");
		expect(h.hidden).toHaveLength(1);
		h.controller.dispose();
		h.root.remove();
	});
});

function createSuiteSwitchPreferences(activeSuiteId: "suite-a" | "suite-b"): PetPreferences {
	const base = createDefaultPetPreferences();
	const template = base.suiteLibrary.suites[0]!;
	const withSuiteIdentity = (id: string, name: string): typeof template => ({
		...template,
		id,
		name,
		aiPersona: {
			...template.aiPersona!,
			identity: { ...template.aiPersona!.identity, name },
		},
	});
	base.suiteLibrary = {
		activeSuiteId,
		suites: [withSuiteIdentity("suite-a", "第一套组"), withSuiteIdentity("suite-b", "第二套组")],
	};
	return base;
}

/** 挂起第一笔 assistant 占位消息落库，模拟 prepareReply.flush 的持久化等待。 */
function createAssistantAppendGateStore(): {
	store: ConversationStore;
	whenAssistantAppendPending: Promise<void>;
	releaseAssistantAppend: () => void;
} {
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

interface CapturedResponderInput {
	suiteId?: string;
	aiPersona?: { identity?: { name?: string } };
	petPreferencesSnapshot?: PetPreferences;
}

interface DefaultFactoryHarness {
	root: HTMLElement;
	controller: QuickInputViewController;
	store: ConversationStore;
	preferences: ReturnType<typeof createPreferencesServiceHarness>;
	responderInputs: CapturedResponderInput[];
	submitted: CompanionTurnDescriptor[];
	settled: CompanionTurnSettledEvent[];
}

/**
 * ZP-2026-0151 A2 回归：走真实 quick view -> coordinator -> reply/persistence 链路，
 * 不注入 createResponder，让默认工厂的动态 import 真正参与；只 mock 模型 responder。
 */
async function mountDefaultFactoryView(options: {
	store: ConversationStore;
	initialPreferences: PetPreferences;
	stream?: (captured: CapturedResponderInput) => (input: PetChatResponderInput) => AsyncIterable<AiChatEvent>;
}): Promise<DefaultFactoryHarness> {
	const root = document.createElement("div");
	document.body.appendChild(root);
	const preferences = createPreferencesServiceHarness(options.initialPreferences);
	const responderInputs: CapturedResponderInput[] = [];
	const submitted: CompanionTurnDescriptor[] = [];
	const settled: CompanionTurnSettledEvent[] = [];
	const stream = options.stream ?? ((captured) => (input) => completingEchoStream(captured, input));
	createDefaultPetChatAiResponderMock.mockImplementation(async (input: unknown) => {
		const captured = input as CapturedResponderInput;
		responderInputs.push(captured);
		return stream(captured);
	});
	const controller = await mountQuickInputView(root, {
		conversationStore: options.store,
		aiSettingsStore: createTestAiSettingsStore(),
		preferencesService: preferences.service,
		installedAssetRegistry: {},
		hideWindow: vi.fn(),
		onSubmitted: (turn) => { submitted.push(turn); },
		onTurnSettled: (event) => { settled.push(event); },
	});
	return { root, controller, store: options.store, preferences, responderInputs, submitted, settled };
}

function completingEchoStream(captured: CapturedResponderInput, input: PetChatResponderInput): AsyncIterable<AiChatEvent> {
	return (async function* () {
		const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
		yield { type: "chat-started", ...ids, suiteId: captured.suiteId ?? "mock", providerId: "mock", modelId: "mock" };
		yield { type: "chat-text-delta", ...ids, delta: `${captured.aiPersona?.identity?.name ?? "桌宠"}收到` };
		yield { type: "chat-completed", ...ids };
	})();
}

describe("quick input window contract", () => {
	it("keeps the label and view query aligned with the Rust ToolWindowKind::QuickInput config", () => {
		expect(PET_QUICK_INPUT_WINDOW_LABEL).toBe("pet-quick-input");
		expect(PET_QUICK_INPUT_VIEW).toBe("quick-input");
		expect(buildPetQuickInputUrl()).toContain("view=quick-input");
	});
});

describe("mountQuickInputView", () => {
	beforeEach(() => {
		document.body.replaceChildren();
		responderImportGate.release();
		createDefaultPetChatAiResponderMock.mockReset();
		createDefaultPetChatAiResponderMock.mockResolvedValue(completingResponder);
	});

	it("focuses the composer on mount", async () => {
		const harness = await mountView();
		expect(document.activeElement).toBe(harness.controller.getInput());
	});

	it("submits on Enter, clears the draft, hides the surface and keeps the turn running", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;
		input.value = "帮我看一下桌面上的新文件";
		pressKey(input, "Enter");

		await vi.waitFor(() => expect(harness.submitted).toHaveLength(1));
		expect(input.value).toBe("");
		expect(harness.hidden).toHaveLength(1);
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		expect(harness.settled[0]!.outcome).toBe("completed");

		const activeSessionId = await harness.store.getActiveSessionId();
		const session = await harness.store.getSession({ sessionId: activeSessionId! });
		expect(session?.messages.map((message) => [message.role, message.content])).toEqual([
			["user", "帮我看一下桌面上的新文件"],
			["assistant", "好的，交给我。"],
		]);
	});

	it("sends the happy expression from a quick reply after its presence ends", async () => {
		const reply = "你好呀。今天过得怎么样？ 😊";
		const emitAction = vi.spyOn(petChatActionEvents, "emitPetChatActionSuggested").mockResolvedValue({
			transportId: "quick-action",
			targetWindow: "main",
			ack: null,
		});
		let releasePresenceEnd!: () => void;
		const presenceEnded = new Promise<void>((resolve) => { releasePresenceEnd = resolve; });
		const harness = await mountView({
			createResponder: async () => (input) => streamAiTextChat({
				conversationId: input.conversationId ?? "",
				messageId: input.messageId ?? "",
				suiteId: "suite-a",
				providerId: "openai",
				modelId: "gpt-4.1-mini",
				credential: { status: "available", source: "stored", key: "fixture-key" },
				messages: input.messages,
			}, async function* () { yield reply; }),
			onPresenceSignal: async (signal) => {
				if (signal.type === "presence-ended") await presenceEnded;
			},
		});
		try {
			harness.controller.getInput()!.value = "你好";
			await harness.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
			const { turn, assistantText } = harness.settled[0]!;
			expect(assistantText).toBe(reply);
			expect(emitAction).not.toHaveBeenCalled();

			releasePresenceEnd();
			await vi.waitFor(() => expect(emitAction).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({
					type: "pet-action-suggested",
					conversationId: turn.sessionId,
					messageId: turn.userMessageId,
					intent: expect.objectContaining({ suiteId: "suite-a", actionToken: "expression-happy", source: "assistant-emoji" }),
				}),
				{ sourceWindow: PET_QUICK_INPUT_WINDOW_LABEL },
			));
		} finally {
			releasePresenceEnd();
			harness.controller.dispose();
			emitAction.mockRestore();
		}
	});

	it("supports visible send and collapse buttons alongside keyboard shortcuts", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;
		input.value = "通过按钮发送";
		harness.root.querySelector<HTMLButtonElement>("[data-quick-input-submit]")?.click();
		await vi.waitFor(() => expect(harness.submitted).toHaveLength(1));
		expect(harness.hidden).toHaveLength(1);

		const second = await mountView();
		second.root.querySelector<HTMLButtonElement>("[data-quick-input-close]")?.click();
		expect(second.hidden).toHaveLength(1);
	});

	it("acquires a Web Lock before hiding and holds it through terminal persistence", async () => {
		const webLock = createWebLockHarness();
		const baseStore = createMemoryConversationStore();
		let notifyTerminalWrite!: () => void;
		let releaseTerminalWrite!: () => void;
		const terminalWritePending = new Promise<void>((resolve) => { notifyTerminalWrite = resolve; });
		const terminalWriteGate = new Promise<void>((resolve) => { releaseTerminalWrite = resolve; });
		let shouldGateTerminalWrite = true;
		const store: ConversationStore = {
			...baseStore,
			async updateMessageContent(update) {
				if (shouldGateTerminalWrite && update.metadata?.status === "completed") {
					shouldGateTerminalWrite = false;
					notifyTerminalWrite();
					await terminalWriteGate;
				}
				return baseStore.updateMessageContent(update);
			},
		};
		const hiddenWhileLocked: boolean[] = [];
		const harness = await mountView({
			conversationStore: store,
			getNavigatorLocks: () => webLock.locks,
			hideWindow: () => { hiddenWhileLocked.push(webLock.isHeld()); },
		});
		harness.controller.getInput()!.value = "在后台安全完成";
		await harness.controller.submitCurrentDraft();
		await terminalWritePending;

		expect(hiddenWhileLocked).toEqual([true]);
		expect(webLock.isHeld()).toBe(true);
		expect(harness.settled).toHaveLength(0);

		releaseTerminalWrite();
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		expect(webLock.isHeld()).toBe(false);
		harness.controller.dispose();
	});

	it("releases a pending Web Lock request when the quick-input view is disposed", async () => {
		const request = vi.fn((
			_name: string,
			options: LockOptions,
		) => new Promise<void>((_resolve, reject) => {
			options.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
		}));
		const locks = { request } as unknown as LockManager;
		const harness = await mountView({ getNavigatorLocks: () => locks });
		harness.controller.getInput()!.value = "卸载期间等待锁";
		const submission = harness.controller.submitCurrentDraft();
		await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));

		harness.controller.dispose();
		await submission;
		expect(harness.hidden).toHaveLength(0);
		expect(harness.submitted).toHaveLength(0);
	});

	it("continues a quick turn if the Web Lock API rejects the request", async () => {
		const locks = {
			request: vi.fn(() => Promise.reject(new Error("Web Locks unavailable"))),
		} as unknown as LockManager;
		const harness = await mountView({ getNavigatorLocks: () => locks });
		harness.controller.getInput()!.value = "锁不可用时仍可发送";
		await harness.controller.submitCurrentDraft();

		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		expect(harness.submitted).toHaveLength(1);
		expect(harness.hidden).toHaveLength(1);
		harness.controller.dispose();
	});

	it("sends the draft to a new chat once and continues there on Enter", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;
		input.value = "原来的话题";
		pressKey(input, "Enter");
		await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
		const originalId = harness.submitted[0].sessionId;

		const newChat = harness.root.querySelector<HTMLButtonElement>("[data-quick-input-new]")!;
		input.value = "换个话题";
		newChat.click();
		newChat.click();
		pressKey(input, "Enter");
		await vi.waitFor(() => expect(harness.settled).toHaveLength(2));
		const newId = harness.submitted[1].sessionId;
		expect(newId).not.toBe(originalId);
		expect(input.value).toBe("");

		input.value = "接着说";
		pressKey(input, "Enter");
		await vi.waitFor(() => expect(harness.settled).toHaveLength(3));
		expect(harness.submitted[2].sessionId).toBe(newId);
		expect((await harness.store.getSession({ sessionId: newId }))?.messages.filter(
			(message) => message.role === "user",
		).map((message) => message.content)).toEqual(["换个话题", "接着说"]);
	});

	it("keeps the composer labelled and its actions outside the draggable portrait", async () => {
		const harness = await mountView();
		expect(harness.root.querySelector("[data-quick-input-avatar]")?.closest("[data-tauri-drag-region]")).toBeTruthy();
		expect(harness.root.querySelector("[data-quick-input-close]")?.closest('[data-tauri-drag-region="deep"]')).toBeNull();
		expect(harness.controller.getInput()?.getAttribute("aria-label")).toBe("给当前桌宠发消息");
		expect(harness.root.querySelector("[data-quick-input-close]")?.classList.contains("pet-ui-icon-button")).toBe(true);
		expect(harness.root.querySelector("[data-quick-input-submit]")?.classList.contains("pet-ui-button--primary")).toBe(true);
		expect(harness.root.querySelector("[data-quick-input-new]")?.classList.contains("pet-ui-button--ghost")).toBe(true);
		expect(harness.controller.getInput()?.classList.contains("pet-ui-borderless-textarea")).toBe(true);
	});

	it("does not submit an empty draft or a Shift+Enter newline", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;

		pressKey(input, "Enter");
		expect(harness.submitted).toHaveLength(0);
		expect(harness.hidden).toHaveLength(0);

		input.value = "第一行";
		pressKey(input, "Enter", { shiftKey: true });
		expect(harness.submitted).toHaveLength(0);
		expect(harness.controller.getStatusText()).toBe("");
	});

	it("hides the surface on Escape without submitting", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;
		input.value = "先存着";
		pressKey(input, "Escape");

		expect(harness.hidden).toHaveLength(1);
		expect(harness.submitted).toHaveLength(0);
		expect(input.value).toBe("先存着");
	});

	it("reports a busy work task with an entry to the full chat window", async () => {
		const busyRoot = document.createElement("div");
		document.body.appendChild(busyRoot);
		const hidden: number[] = [];
		const submitted: CompanionTurnDescriptor[] = [];
		const openChat = vi.fn();
		const controller = await mountQuickInputView(busyRoot, {
			conversationStore: createMemoryConversationStore(),
			createResponder: async () => completingResponder,
			aiSettingsStore: createTestAiSettingsStore(),
			suiteId: "suite-a",
			hideWindow: () => { hidden.push(Date.now()); },
			onSubmitted: (turn) => { submitted.push(turn); },
			onOpenChat: openChat,
			assistantClient: {
				snapshot: async () => ({
					suiteId: "suite-a",
					workspacePath: "/tmp/workspace",
					files: [],
					tasks: [{
						id: "chat-1",
						suiteId: "suite-a",
						title: "整理桌面",
						status: "running",
						startedAt: Date.now(),
						finishedAt: null,
						operations: [],
					}],
				}),
			} as never,
		});

		const input = controller.getInput()!;
		input.value = "再来一件事";
		pressKey(input, "Enter");

		await vi.waitFor(() => expect(controller.getStatusText()).toContain("当前正在处理"));
		expect(submitted).toHaveLength(0);
		expect(hidden).toHaveLength(0);

		const action = busyRoot.querySelector<HTMLButtonElement>("[data-quick-input-action]");
		expect(action?.textContent).toContain("查看详情");
		expect(action?.classList.contains("pet-ui-button--ghost")).toBe(true);
		action?.click();
		expect(openChat).toHaveBeenCalledTimes(1);
	});

	it("keeps drafts editable across repeated openings", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;
		input.value = "没发出去的草稿";
		pressKey(input, "Escape");
		expect(input.value).toBe("没发出去的草稿");
	});

	it("re-enables the coordinator when the shared persistence bootstrap recovers", async () => {
		const failing = vi.fn((): { settings: Promise<AiSettingsStore>; credentials: Promise<AiCredentialStore> } => ({
			settings: Promise.reject(new Error("canonical read failed")),
			credentials: Promise.reject(new Error("canonical read failed")),
		}));
		const bootstrap = bootstrapAiPersistence({
			isTauri: () => true,
			createCanonicalStores: failing,
			timeoutMs: 60_000,
		});
		await bootstrap.whenSettled();

		const harness = await mountView({
			aiSettingsStore: undefined,
			aiPersistenceBootstrap: bootstrap,
		});
		const input = harness.controller.getInput()!;
		input.value = "先不要发送";
		pressKey(input, "Enter");
		await vi.waitFor(() => expect(harness.controller.getStatusText()).toContain("AI 配置存储"));
		expect(harness.submitted).toHaveLength(0);

		failing.mockReturnValue({
			settings: Promise.resolve(createTestAiSettingsStore()),
			credentials: Promise.resolve(createMemoryAiCredentialStore()),
		});
		bootstrap.retry();
		await vi.waitFor(() => expect(harness.controller.getStatusText()).toBe(""));

		input.value = "恢复后发送";
		pressKey(input, "Enter");
		await vi.waitFor(() => expect(harness.submitted).toHaveLength(1));
	});

	it("updates the portrait and accessible recipient when the active suite changes", async () => {
		const preferences = createDefaultPetPreferences();
		preferences.suiteLibrary.suites[0]!.aiPersona = {
			...preferences.suiteLibrary.suites[0]!.aiPersona!,
			identity: { ...preferences.suiteLibrary.suites[0]!.aiPersona!.identity, name: "初始桌宠" },
		};
		const harness = createPreferencesServiceHarness(preferences);
		const root = document.createElement("div");
		document.body.appendChild(root);
		const view = await mountQuickInputView(root, {
			conversationStore: createMemoryConversationStore(),
			createResponder: async () => completingResponder,
			aiSettingsStore: createTestAiSettingsStore(),
			preferencesService: harness.service,
			installedAssetRegistry: {},
			hideWindow: vi.fn(),
		});

		const avatar = root.querySelector<HTMLImageElement>("[data-quick-input-avatar]")!;
		expect(avatar.getAttribute("src")).toBeTruthy();
		expect(view.getInput()?.getAttribute("aria-label")).toBe("给初始桌宠发消息");
		const next = createDefaultPetPreferences();
		next.suiteLibrary.suites[0]!.aiPersona = {
			...next.suiteLibrary.suites[0]!.aiPersona!,
			identity: { ...next.suiteLibrary.suites[0]!.aiPersona!.identity, name: "切换后的桌宠" },
		};
		delete next.suiteLibrary.suites[0]!.avatar;
		harness.publish(next);
		expect(avatar.hasAttribute("src")).toBe(false);
		expect(avatar.hidden).toBe(true);
		expect(view.getInput()?.getAttribute("aria-label")).toBe("给切换后的桌宠发消息");
		// ZP-2026-0097.4：身份订阅 + 主题 helper 订阅；dispose 后全部拆除。
		expect(harness.listenerCount()).toBe(2);
		view.dispose();
		expect(harness.listenerCount()).toBe(0);
		expect(harness.unmount).not.toHaveBeenCalled();
	});

	it("applies the app theme even with a suite override and cleans up on dispose", async () => {
		const darkPreferences = createDefaultPetPreferences();
		darkPreferences.themePreference = "dark";
		const harness = createPreferencesServiceHarness(darkPreferences);
		const root = document.createElement("div");
		document.body.appendChild(root);
		const controller = await mountQuickInputView(root, {
			conversationStore: createMemoryConversationStore(),
			createResponder: async () => completingResponder,
			aiSettingsStore: createTestAiSettingsStore(),
			suiteId: "suite-a",
			preferencesService: harness.service,
			installedAssetRegistry: {},
			hideWindow: vi.fn(),
		});

		// suiteOverride 只约束身份订阅，不阻止 app 主题读取。
		expect(document.documentElement.dataset.petTheme).toBe("dark");

		const lightPreferences = createDefaultPetPreferences();
		harness.publish(lightPreferences);
		expect(document.documentElement.dataset.petTheme).toBe("light");

		controller.dispose();
		harness.publish(darkPreferences);
		expect(document.documentElement.dataset.petTheme).toBe("light");
		delete document.documentElement.dataset.petTheme;
	});

	it("reloads canonical preferences when the hidden window becomes visible", async () => {
		const harness = createPreferencesServiceHarness();
		const root = document.createElement("div");
		document.body.appendChild(root);
		const controller = await mountQuickInputView(root, {
			conversationStore: createMemoryConversationStore(),
			createResponder: async () => completingResponder,
			aiSettingsStore: createTestAiSettingsStore(),
			preferencesService: harness.service,
			hideWindow: vi.fn(),
		});
		Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
		document.dispatchEvent(new Event("visibilitychange"));
		expect(harness.reload).toHaveBeenCalledTimes(1);
		controller.dispose();
	});

	it("captures suite identity and registry before a request can observe a later suite switch", async () => {
		const first = createDefaultPetPreferences();
		first.suiteLibrary.suites[0]!.name = "第一套组";
		first.suiteLibrary.suites[0]!.aiPersona = {
			...first.suiteLibrary.suites[0]!.aiPersona!,
			identity: { ...first.suiteLibrary.suites[0]!.aiPersona!.identity, name: "第一套组" },
		};
		const second = createDefaultPetPreferences();
		second.suiteLibrary.suites[0]!.name = "第二套组";
		second.suiteLibrary.suites[0]!.aiPersona = {
			...second.suiteLibrary.suites[0]!.aiPersona!,
			identity: { ...second.suiteLibrary.suites[0]!.aiPersona!.identity, name: "第二套组" },
		};
		const preferences = createPreferencesServiceHarness(first);
		let releaseResponder!: () => void;
		let capturedResponderInput: { suiteId?: string; petPreferencesSnapshot?: PetPreferences } | undefined;
		const responderReady = new Promise<void>((resolve) => { releaseResponder = resolve; });
		createDefaultPetChatAiResponderMock.mockImplementation(async (input: unknown) => {
			capturedResponderInput = input as typeof capturedResponderInput;
			await responderReady;
			return completingResponder;
		});
		const root = document.createElement("div");
		document.body.appendChild(root);
		const store = createMemoryConversationStore();
		const controller = await mountQuickInputView(root, {
			conversationStore: store,
			aiSettingsStore: createTestAiSettingsStore(),
			preferencesService: preferences.service,
			installedAssetRegistry: {},
			hideWindow: vi.fn(),
		});
		controller.getInput()!.value = "保留第一套组人设";
		void controller.submitCurrentDraft();
		await vi.waitFor(() => expect(createDefaultPetChatAiResponderMock).toHaveBeenCalledTimes(1));
		preferences.publish(second);
		releaseResponder();
		await vi.waitFor(() => expect(capturedResponderInput?.petPreferencesSnapshot?.suiteLibrary.suites[0]?.name).toBe("第一套组"));
		controller.dispose();
	});

	describe("turn identity snapshot (ZP-2026-0151 A2)", () => {
		it("keeps the responder on suite A when the suite switches before the assistant placeholder is persisted", async () => {
			const gate = createAssistantAppendGateStore();
			const harness = await mountDefaultFactoryView({
				store: gate.store,
				initialPreferences: createSuiteSwitchPreferences("suite-a"),
			});
			harness.controller.getInput()!.value = "A 的请求";
			void harness.controller.submitCurrentDraft();

			// assistant 占位消息持久化等待中发生 A -> B 切换。
			await gate.whenAssistantAppendPending;
			harness.preferences.publish(createSuiteSwitchPreferences("suite-b"));
			gate.releaseAssistantAppend();

			await vi.waitFor(() => expect(harness.submitted).toHaveLength(1));
			await vi.waitFor(() => expect(harness.responderInputs).toHaveLength(1));
			expect(harness.responderInputs[0]).toMatchObject({
				suiteId: "suite-a",
				aiPersona: { identity: { name: "第一套组" } },
			});
			expect(harness.responderInputs[0]!.petPreferencesSnapshot?.suiteLibrary.activeSuiteId).toBe("suite-a");

			await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
			const settled = harness.settled[0]!;
			expect(settled.outcome).toBe("completed");
			expect(settled.turn.suiteId).toBe("suite-a");
			expect(settled.assistantText).toBe("第一套组收到");
			const session = await harness.store.getSession({ sessionId: settled.turn.sessionId });
			expect(session?.suiteId).toBe("suite-a");
			harness.controller.dispose();
		});

		it("keeps the responder on suite A when the suite switches before the responder module finishes loading", async () => {
			vi.resetModules();
			vi.doMock("../chat/pet-chat-ai-responder", async () => {
				await responderImportGate.wait();
				return {
					createDefaultPetChatAiResponder: createDefaultPetChatAiResponderMock,
				};
			});
			responderImportGate.block();
			const harness = await mountDefaultFactoryView({
				store: createMemoryConversationStore(),
				initialPreferences: createSuiteSwitchPreferences("suite-a"),
			});
			harness.controller.getInput()!.value = "A 的请求";
			void harness.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(harness.submitted).toHaveLength(1));

			// responder 模块动态 import 等待中发生 A -> B 切换。
			await vi.waitFor(() => expect(responderImportGate.isWaiting()).toBe(true));
			harness.preferences.publish(createSuiteSwitchPreferences("suite-b"));
			responderImportGate.release();

			await vi.waitFor(() => expect(harness.responderInputs).toHaveLength(1));
			expect(harness.responderInputs[0]).toMatchObject({
				suiteId: "suite-a",
				aiPersona: { identity: { name: "第一套组" } },
			});
			await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
			expect(harness.settled[0]!.turn.suiteId).toBe("suite-a");
			expect(harness.settled[0]!.assistantText).toBe("第一套组收到");
			harness.controller.dispose();
		});

		it("binds a fresh context to a retry after a failed submission instead of reusing the earlier one", async () => {
			const inner = createMemoryConversationStore();
			let failSubmission = true;
			const store: ConversationStore = {
				...inner,
				getActiveSessionId: () => failSubmission
					? Promise.reject(new Error("store down"))
					: inner.getActiveSessionId(),
			};
			const harness = await mountDefaultFactoryView({
				store,
				initialPreferences: createSuiteSwitchPreferences("suite-a"),
			});
			const input = harness.controller.getInput()!;
			input.value = "第一次提交";
			void harness.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(harness.controller.getStatusText()).toContain("暂时无法发送"));
			expect(harness.submitted).toHaveLength(0);

			failSubmission = false;
			harness.preferences.publish(createSuiteSwitchPreferences("suite-b"));
			input.value = "失败后的重试";
			void harness.controller.submitCurrentDraft();

			await vi.waitFor(() => expect(harness.submitted).toHaveLength(1));
			await vi.waitFor(() => expect(harness.responderInputs).toHaveLength(1));
			expect(harness.responderInputs[0]).toMatchObject({
				suiteId: "suite-b",
				aiPersona: { identity: { name: "第二套组" } },
			});
			await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
			expect(harness.settled[0]!.turn.suiteId).toBe("suite-b");
			expect(harness.settled[0]!.assistantText).toBe("第二套组收到");
			harness.controller.dispose();
		});

		it("lets a cancelled turn settle and binds the next submission to the new suite", async () => {
			const harness = await mountDefaultFactoryView({
				store: createMemoryConversationStore(),
				initialPreferences: createSuiteSwitchPreferences("suite-a"),
				stream: (captured) => (streamInput) => (async function* () {
					const ids = { conversationId: streamInput.conversationId ?? "", messageId: streamInput.messageId ?? "" };
					yield { type: "chat-started", ...ids, suiteId: captured.suiteId ?? "mock", providerId: "mock", modelId: "mock" };
					yield { type: "chat-cancelled", ...ids, reason: "user-stop" };
				})(),
			});
			harness.controller.getInput()!.value = "A 的请求";
			void harness.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(harness.settled).toHaveLength(1));
			expect(harness.settled[0]!.outcome).toBe("cancelled");
			expect(harness.settled[0]!.turn.suiteId).toBe("suite-a");

			harness.preferences.publish(createSuiteSwitchPreferences("suite-b"));
			harness.controller.getInput()!.value = "B 的新请求";
			void harness.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(harness.settled).toHaveLength(2));
			expect(harness.settled[1]!.turn.suiteId).toBe("suite-b");
			expect(harness.responderInputs).toHaveLength(2);
			expect(harness.responderInputs[1]).toMatchObject({
				suiteId: "suite-b",
				aiPersona: { identity: { name: "第二套组" } },
			});
			// A 的会话不承载 B 的回合，B 的会话只含自己的消息。
			const sessionA = await harness.store.getSession({ sessionId: harness.settled[0]!.turn.sessionId });
			const sessionB = await harness.store.getSession({ sessionId: harness.settled[1]!.turn.sessionId });
			expect(sessionA?.suiteId).toBe("suite-a");
			expect(sessionB?.suiteId).toBe("suite-b");
			expect(sessionB?.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
			harness.controller.dispose();
		});

		it("binds each of two consecutive turns to its own submit-time context", async () => {
			const harness = await mountDefaultFactoryView({
				store: createMemoryConversationStore(),
				initialPreferences: createSuiteSwitchPreferences("suite-a"),
			});
			harness.controller.getInput()!.value = "第一轮";
			void harness.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(harness.settled).toHaveLength(1));

			harness.controller.getInput()!.value = "第二轮";
			void harness.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(harness.settled).toHaveLength(2));

			expect(harness.responderInputs.map((input) => input.suiteId)).toEqual(["suite-a", "suite-a"]);
			expect(harness.responderInputs.map((input) => input.aiPersona?.identity?.name)).toEqual(["第一套组", "第一套组"]);
			expect(new Set(harness.settled.map((event) => event.turn.sessionId)).size).toBe(1);
			harness.controller.dispose();
		});

		it("drops the pending turn context on dispose instead of letting a later turn consume it", async () => {
			const gate = createAssistantAppendGateStore();
			const harness = await mountDefaultFactoryView({
				store: gate.store,
				initialPreferences: createSuiteSwitchPreferences("suite-a"),
			});
			harness.controller.getInput()!.value = "会被卸载的请求";
			void harness.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(harness.submitted).toHaveLength(1));
			await gate.whenAssistantAppendPending;

			harness.controller.dispose();
			gate.releaseAssistantAppend();
			const sessionId = harness.submitted[0]!.sessionId;
			await vi.waitFor(async () => {
				const session = await harness.store.getSession({ sessionId });
				const assistant = session?.messages.find((message) => message.role === "assistant");
				expect(assistant?.metadata?.status).toBe("interrupted");
			});
			// 卸载发生在 responder 构造前：本回合上下文随 run 一起丢弃。
			expect(harness.responderInputs).toHaveLength(0);

			// 卸载后的提交是 no-op，不会再构造 responder 或落新回合。
			harness.controller.getInput()!.value = "卸载后的输入";
			await harness.controller.submitCurrentDraft();
			expect(harness.submitted).toHaveLength(1);
			expect(harness.responderInputs).toHaveLength(0);
		});
	});

	describe("first-run setup wiring (ZP-2026-0086)", () => {
		it("offers the wizard and the offline demo entry for a first-run unconfigured user", async () => {
			const onOpenDemoChat = vi.fn();
			const harness = await mountView({
				aiSettingsStore: createMemoryAiSettingsStore(),
				firstRunSetupRecordStore: createMemoryAiFirstRunSetupRecordStore(),
				onOpenDemoChat,
			});
			const input = harness.controller.getInput()!;
			input.value = "还没有 Key，想先试试";
			pressKey(input, "Enter");

			const status = harness.root.querySelector<HTMLElement>("[data-quick-input-status]");
			expect(status?.dataset.state).toBe("blocked");
			expect(status?.textContent).toContain("还没有配置 AI");
			const actions = [...harness.root.querySelectorAll<HTMLButtonElement>("[data-quick-input-action]")];
			expect(actions.map((button) => button.textContent)).toEqual(["开始配置", "试试演示模式"]);
			expect(actions.every((button) => button.classList.contains("pet-ui-button--ghost"))).toBe(true);
			// 草稿保留，未提交任何回合。
			expect(input.value).toBe("还没有 Key，想先试试");
			expect(harness.submitted).toEqual([]);

			actions.find((button) => button.textContent === "试试演示模式")?.click();
			expect(onOpenDemoChat).toHaveBeenCalledTimes(1);
			expect(harness.hidden).toHaveLength(1);
			harness.controller.dispose();
		});

		it("keeps the wizard resumable instead of re-offering after the user defers", async () => {
			const harness = await mountView({
				aiSettingsStore: createMemoryAiSettingsStore(),
				firstRunSetupRecordStore: createMemoryAiFirstRunSetupRecordStore(
					deferAiFirstRunSetup("2026-09-27T10:00:00Z"),
				),
			});
			const input = harness.controller.getInput()!;
			input.value = "稍后再配";
			pressKey(input, "Enter");

			const status = harness.root.querySelector<HTMLElement>("[data-quick-input-status]");
			expect(status?.textContent).toContain("还没完成");
			const actions = [...harness.root.querySelectorAll<HTMLButtonElement>("[data-quick-input-action]")];
			expect(actions.map((button) => button.textContent)).toEqual(["开始配置", "试试演示模式"]);
			expect(input.value).toBe("稍后再配");
			harness.controller.dispose();
		});
	});
});
