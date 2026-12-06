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

const { prepareHostedTurnMock, actualHostedChat } = vi.hoisted(() => ({
	prepareHostedTurnMock: vi.fn(),
	actualHostedChat: { prepareHostedChatTurn: undefined as unknown as typeof import("../chat/hosted-chat").prepareHostedChatTurn },
}));

// ZP-2026-0195.7：桌面快捷输入把轮次交给宿主。这里捕获装配请求的输入，
// 验证它绑定的是提交时的套组上下文；装配本身仍走真实实现。
vi.mock("../chat/hosted-chat", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../chat/hosted-chat")>();
	actualHostedChat.prepareHostedChatTurn = actual.prepareHostedChatTurn;
	prepareHostedTurnMock.mockImplementation(actual.prepareHostedChatTurn);
	return {
		...actual,
		prepareHostedChatTurn: (...args: Parameters<typeof actual.prepareHostedChatTurn>) => prepareHostedTurnMock(...args),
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

function createAcceptingHostedChat(initialTurns: readonly HostedTurn[] = []) {
	const submit = vi.fn<HostedChatClient["submit"]>(async (input) => ({
		status: "accepted",
		turn: {
			target: { suiteId: input.suiteId, conversationId: input.conversationId, attemptId: "attempt-a" },
			submissionId: input.submissionId, messageId: "message-a", message: input.message!,
			createdAt: new Date().toISOString(), projectionPending: false, state: "accepted",
		},
	}));
	const list = vi.fn<HostedChatClient["list"]>(async (suiteId) => ({ suiteId, revision: 1, turns: [...initialTurns], forkCreationEnabled: true }));
	const client = { submit, list, subscribe: () => () => {} } as unknown as HostedChatClient;
	return { client, list, submit };
}

describe("hosted quick input", () => {
	it("supplies the visible interrupted request when continuing from quick input", async () => {
		const priorTurn: HostedTurn = {
			target: { suiteId: "suite-a", conversationId: "chat", attemptId: "interrupted" },
			submissionId: "first-submission", messageId: "first-user", message: "检查 yoga 的 D 盘部署目录",
			createdAt: new Date().toISOString(), state: "interrupted", projectionPending: false,
			worked: true, liveReply: "已经连接，读取 Skill 时中断。",
		};
		const session = await createMemoryConversationStore().createSession({ id: "chat", suiteId: "suite-a" });
		const store = createMemoryConversationStore({ activeSessionId: session.id, sessions: [session] });
		const { client, submit } = createAcceptingHostedChat([priorTurn]);
		const h = await mountView({ hostedChat: client, conversationStore: store });

		try {
			h.controller.getInput()!.value = "继续吧";
			await h.controller.submitCurrentDraft();
			const request = submit.mock.calls[0]![1];
			const prompt = request.context.systemBlocks.join("\n");
			expect(prompt).toContain(JSON.stringify(priorTurn.message));
			expect(prompt).toContain(JSON.stringify(priorTurn.liveReply));
			expect(prompt).toContain("工具调用和结果没有提供");
			expect(prompt).not.toContain("zpet-history:/");
		} finally {
			h.controller.dispose();
			h.root.remove();
		}
	});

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
		receive({ suiteId: "suite-a", revision: 2, turns: [{ ...turn, requiresChatWindow: true }], forkCreationEnabled: true });
		expect(h.controller.getStatusText()).toContain("请在聊天窗口继续");
		actions()[0]!.click();
		expect(h.hidden).toHaveLength(1);
		expect(h.openChat).toHaveBeenCalledWith({ sessionId: "session-a", messageId: "attempt-a" });
		actions()[1]!.click();
		expect(stop).toHaveBeenCalledWith(turn.target);
		receive({ suiteId: "suite-a", revision: 3, turns: [{ ...turn, state: "cancelled" }], forkCreationEnabled: true });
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

/** 挂起读取活动会话，模拟提交边界内的第一个异步等待。 */
function createActiveSessionGateStore(): {
	store: ConversationStore;
	whenActiveSessionPending: Promise<void>;
	releaseActiveSession: () => void;
} {
	const inner = createMemoryConversationStore();
	let gated = true;
	let openGate: () => void = () => {};
	let notifyPending: () => void = () => {};
	const whenActiveSessionPending = new Promise<void>((resolve) => { notifyPending = resolve; });
	const store: ConversationStore = {
		...inner,
		async getActiveSessionId() {
			if (gated) {
				gated = false;
				notifyPending();
				await new Promise<void>((resolve) => { openGate = resolve; });
			}
			return inner.getActiveSessionId();
		},
	};
	return { store, whenActiveSessionPending, releaseActiveSession: () => openGate() };
}

interface CapturedTurnContext {
	suiteId?: string;
	aiPersona?: { identity?: { name?: string } };
}

/**
 * ZP-2026-0151 A2 回归：走真实 quick view -> 宿主提交链路，不注入 createResponder；
 * 只记录交给宿主的装配请求，验证每次提交绑定自己的提交时上下文。
 */
async function mountHostedSuiteView(options: {
	store: ConversationStore;
	activeSuiteId: "suite-a" | "suite-b";
	hostedChat?: HostedChatClient;
}) {
	const root = document.createElement("div");
	document.body.appendChild(root);
	const preferences = createPreferencesServiceHarness(createSuiteSwitchPreferences(options.activeSuiteId));
	const turnContexts: CapturedTurnContext[] = [];
	prepareHostedTurnMock.mockImplementation(async (input, responderInput, messageText) => {
		turnContexts.push(input as CapturedTurnContext);
		return actualHostedChat.prepareHostedChatTurn(input, responderInput, messageText);
	});
	const accepting = createAcceptingHostedChat();
	const submitted: CompanionTurnDescriptor[] = [];
	const controller = await mountQuickInputView(root, {
		hostedChat: options.hostedChat ?? accepting.client,
		conversationStore: options.store,
		aiSettingsStore: createTestAiSettingsStore(),
		preferencesService: preferences.service,
		installedAssetRegistry: {},
		hideWindow: vi.fn(),
		onSubmitted: (turn) => { submitted.push(turn); },
	});
	return {
		root, controller, store: options.store, preferences, turnContexts, submitted,
		submit: options.hostedChat ? undefined : accepting.submit,
	};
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
		prepareHostedTurnMock.mockReset();
		prepareHostedTurnMock.mockImplementation(actualHostedChat.prepareHostedChatTurn);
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

	describe("hosted turn identity snapshot (ZP-2026-0151 A2)", () => {
		it("binds each of two consecutive turns to its own submit-time context", async () => {
			const h = await mountHostedSuiteView({ store: createMemoryConversationStore(), activeSuiteId: "suite-a" });
			h.controller.getInput()!.value = "第一轮";
			await h.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(h.submitted).toHaveLength(1));
			h.controller.getInput()!.value = "第二轮";
			await h.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(h.submitted).toHaveLength(2));

			expect(h.turnContexts.map((input) => input.suiteId)).toEqual(["suite-a", "suite-a"]);
			expect(h.turnContexts.map((input) => input.aiPersona?.identity?.name)).toEqual(["第一套组", "第一套组"]);
			expect(new Set(h.submitted.map((turn) => turn.sessionId)).size).toBe(1);
			h.controller.dispose();
			h.root.remove();
		});

		it("binds a fresh context to a retry after a failed submission instead of reusing the earlier one", async () => {
			const { client } = createAcceptingHostedChat();
			const submit = vi.mocked(client.submit).mockRejectedValueOnce(new Error("host unavailable"));
			const h = await mountHostedSuiteView({ store: createMemoryConversationStore(), activeSuiteId: "suite-a", hostedChat: client });
			const input = h.controller.getInput()!;
			input.value = "第一次提交";
			await h.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(h.controller.getStatusText()).toContain("暂时无法发送"));
			expect(h.submitted).toHaveLength(0);
			expect(input.value).toBe("第一次提交");

			h.preferences.publish(createSuiteSwitchPreferences("suite-b"));
			input.value = "失败后的重试";
			await h.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(h.submitted).toHaveLength(1));
			expect(submit).toHaveBeenCalledTimes(2);
			expect(h.turnContexts).toHaveLength(2);
			expect(h.turnContexts[1]).toMatchObject({
				suiteId: "suite-b",
				aiPersona: { identity: { name: "第二套组" } },
			});
			expect(h.submitted[0]!.suiteId).toBe("suite-b");
			expect(input.value).toBe("");
			h.controller.dispose();
			h.root.remove();
		});

		it("keeps the draft instead of submitting when the suite changes while the turn is prepared", async () => {
			const gate = createActiveSessionGateStore();
			const h = await mountHostedSuiteView({ store: gate.store, activeSuiteId: "suite-a" });
			h.controller.getInput()!.value = "A 的请求";
			const submission = h.controller.submitCurrentDraft();
			await gate.whenActiveSessionPending;

			// 读取活动会话等待中发生 A -> B 切换：提交时的 A 上下文不再属于当前桌宠。
			h.preferences.publish(createSuiteSwitchPreferences("suite-b"));
			gate.releaseActiveSession();
			await submission;
			await vi.waitFor(() => expect(h.controller.getStatusText()).toContain("暂时无法发送"));
			expect(h.submit).not.toHaveBeenCalled();
			expect(h.submitted).toHaveLength(0);
			expect(h.controller.getInput()!.value).toBe("A 的请求");
			h.controller.dispose();
			h.root.remove();
		});

		it("drops the pending turn on dispose instead of letting a later turn consume it", async () => {
			const gate = createActiveSessionGateStore();
			const h = await mountHostedSuiteView({ store: gate.store, activeSuiteId: "suite-a" });
			h.controller.getInput()!.value = "会被卸载的请求";
			const submission = h.controller.submitCurrentDraft();
			await gate.whenActiveSessionPending;

			h.controller.dispose();
			gate.releaseActiveSession();
			await submission;
			expect(h.submit).not.toHaveBeenCalled();
			expect(h.submitted).toHaveLength(0);

			// 卸载后的提交是 no-op，不会再向宿主派发回合。
			h.controller.getInput()!.value = "卸载后的输入";
			await h.controller.submitCurrentDraft();
			expect(h.submit).not.toHaveBeenCalled();
			h.root.remove();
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
