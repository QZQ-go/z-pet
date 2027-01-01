// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { deferAiFirstRunSetup } from "../ai/ai-first-run-setup";
import { createMemoryAiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import { bootstrapAiPersistence } from "../ai/ai-persistence-bootstrap";
import { createMemoryAiCredentialStore, type AiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore, type AiSettingsStore } from "../ai/ai-settings-store";
import { createMemoryConversationStore } from "../chat/conversation-memory-store";
import type { ConversationSessionStore } from "../chat/conversation-store";
import type { CompanionTarget, HostedChatClient, HostedChatSnapshot, HostedTurn } from "../chat/hosted-chat";
import { buildPetQuickInputUrl, PET_QUICK_INPUT_VIEW, PET_QUICK_INPUT_WINDOW_LABEL } from "../shell/pet-quick-input-window";
import type { QuickInputHost, QuickInputIntent } from "../shell/pet-quick-input-window";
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

interface ViewHarness {
	root: HTMLElement;
	controller: QuickInputViewController;
	store: ConversationSessionStore;
	hidden: number[];
	submit: ReturnType<typeof createAcceptingHostedChat>["submit"];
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

async function mountView(overrides: Partial<Parameters<typeof mountQuickInputView>[1]> & { conversationStore?: ConversationSessionStore } = {}): Promise<ViewHarness> {
	const root = document.createElement("div");
	document.body.appendChild(root);
	const store = overrides.conversationStore ?? createMemoryConversationStore();
	const hidden: number[] = [];
	const { client, submit } = createAcceptingHostedChat();
	const openChat = vi.fn();
	const controller = await mountQuickInputView(root, {
		hostedChat: client,
		aiSettingsStore: createTestAiSettingsStore(),
		suiteId: "suite-a",
		hideWindow: () => { hidden.push(Date.now()); },
		onOpenChat: openChat,
		onSelectCompanionModel: () => openChat("model"),
		...overrides,
	});
	return { root, controller, store, hidden, submit, openChat };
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
	const current: CompanionTarget = {
		suiteId: "suite-a", companionDay: "2026-12-25", conversationId: "today", modelSelection: null,
		exists: !!initialTurns.length, modelVersion: 0, activeTarget: null,
	};
	const resolveCompanion = vi.fn(async (suiteId: string) => ({ ...current, suiteId }));
	const submit = vi.fn<HostedChatClient["submit"]>(async (input) => {
		current.exists = true;
		if (!current.modelSelection && input.companion) {
			current.modelSelection = input.companion.modelSelection;
			current.modelVersion++;
		}
		return {
			status: "accepted",
			turn: {
				target: { suiteId: input.suiteId, conversationId: input.conversationId, attemptId: "attempt-a" },
				submissionId: input.submissionId, messageId: "message-a", message: input.message!,
				createdAt: new Date().toISOString(), projectionPending: false, state: "accepted",
			},
		};
	});
	const list = vi.fn<HostedChatClient["list"]>(async (suiteId) => ({ suiteId, revision: 1, turns: [...initialTurns], forkCreationEnabled: true }));
	const stop = vi.fn<HostedChatClient["stop"]>();
	const client = { resolveCompanion, submit, list, stop, subscribe: () => () => {} } as unknown as HostedChatClient;
	return { current, resolveCompanion, client, list, submit, stop };
}

describe("hosted quick input", () => {
	it("supplies the visible interrupted request when continuing from quick input", async () => {
		const priorTurn: HostedTurn = {
			target: { suiteId: "suite-a", conversationId: "today", attemptId: "interrupted" }, companionDay: "2026-12-25",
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
			target: { suiteId: "suite-a", conversationId: "session-a", attemptId: "attempt-a" }, companionDay: "2026-12-24",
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
		receive({ suiteId: "suite-a", revision: 0, turns: [{ ...turn, companionDay: undefined }], forkCreationEnabled: true });
		expect(h.controller.getStatusText()).toBe("");
		receive({ suiteId: "suite-a", revision: 1, turns: [turn], forkCreationEnabled: true });
		const actions = () => [...h.root.querySelectorAll<HTMLButtonElement>("[data-quick-input-action]")];
		expect(actions().map((button) => button.textContent)).toEqual(["查看详情", "停止"]);
		receive({ suiteId: "suite-a", revision: 2, turns: [{ ...turn, requiresChatWindow: true }], forkCreationEnabled: true });
		expect(h.controller.getStatusText()).toContain("请在聊天窗口继续");
		actions()[0]!.click();
		expect(h.hidden).toHaveLength(1);
		expect(h.openChat).toHaveBeenCalledWith({ suiteId: "suite-a", sessionId: "session-a", messageId: "attempt-a" });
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
		expect(h.root.querySelector("[data-quick-input-target]")).toBeNull();
		expect(h.root.querySelector("[data-quick-input-new]")).toBeNull();
		h.controller.getInput()!.value = " 发给当前桌宠 ";
		await h.controller.submitCurrentDraft();
		expect(list).not.toHaveBeenCalled();
		expect(submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
			suiteId: "suite-a", message: "发给当前桌宠", conversationId: expect.not.stringMatching(/^legacy$/),
		}), expect.objectContaining({ route: expect.objectContaining({ modelId: "gpt-5.5" }) }));
		expect(await store.getActiveSessionId()).toBe("legacy");
		expect((await store.getSession({ sessionId: old.id }))?.messages).toHaveLength(1);
		expect(h.controller.getInput()!.value).toBe("");
		expect(h.hidden).toHaveLength(1);
		h.controller.dispose();
		h.root.remove();
	});

	it("keeps a draft when the account changes while the shortcut is open", async () => {
		const { client, current, submit } = createAcceptingHostedChat();
		const h = await mountView({ hostedChat: client });
		h.controller.getInput()!.value = "帮我继续整理";
		current.modelVersion++;
		current.modelSelection = { configurationId: "another", modelId: "gpt-5.5" };
		await h.controller.submitCurrentDraft();
		expect(submit).not.toHaveBeenCalled();
		expect(h.controller.getInput()!.value).toBe("帮我继续整理");
		expect(h.controller.getStatusText()).toContain("重新选模");
		h.controller.dispose();
	});

	it("resumes a retained draft after explicitly replacing a missing model in chat", async () => {
		const { client, current, submit } = createAcceptingHostedChat();
		current.modelSelection = { configurationId: "removed", modelId: "gpt-5.5" };
		const aiSettingsStore = createTestAiSettingsStore();
		const replacement = aiSettingsStore.getConfigurations()[0];
		const h = await mountView({ hostedChat: client, aiSettingsStore });
		h.controller.getInput()!.value = "未发送的内容";
		await h.controller.submitCurrentDraft();
		expect(submit).not.toHaveBeenCalled();
		h.root.querySelector<HTMLButtonElement>("[data-quick-input-action]")!.click();
		expect(h.openChat).toHaveBeenCalledWith("model");
		current.modelSelection = { configurationId: replacement.id, modelId: replacement.modelId };
		current.modelVersion++;
		window.dispatchEvent(new Event("focus"));
		await h.controller.submitCurrentDraft();
		expect(submit.mock.calls[0][0]).toMatchObject({
			message: "未发送的内容", companion: { modelSelection: current.modelSelection, modelVersion: 1 },
		});
		h.controller.dispose();
	});

	it("keeps the main chat's interrupted context across days and sends no day in the companion payload", async () => {
		// ZP-2026-0225：主聊天按套组绑定、跨日延续。companionDay 只是主聊天标记，
		// 不再是日期筛选，也不再随提交发送；同一会话里上一轮未完成的可见文本要带给下一轮。
		const { client, current, submit } = createAcceptingHostedChat([{
			target: { suiteId: "suite-a", conversationId: "main", attemptId: "a" },
			companionDay: "2026-12-24", state: "interrupted", message: "前一天没完成的请求",
			liveReply: "已经查到一半，还没整理完。",
			submissionId: "old", messageId: "old", projectionPending: false, createdAt: "2026-12-24T07:30:00Z",
		}]);
		Object.assign(current, { companionDay: "2026-12-24", conversationId: "main" });
		const selected = createTestAiSettingsStore().getConfigurations()[0];
		const h = await mountView({ hostedChat: client });
		h.controller.getInput()!.value = "接着说";
		await h.controller.submitCurrentDraft();
		expect(submit).toHaveBeenCalledOnce();
		const [payload, request] = submit.mock.calls[0]!;
		expect(payload.conversationId).toBe("main");
		expect(payload.companion).toEqual({
			modelVersion: 0, modelSelection: { configurationId: selected.id, modelId: selected.modelId },
		});
		expect(payload.companion).not.toHaveProperty("day");
		const prompt = request.context.systemBlocks.join("\n");
		expect(prompt).toContain(JSON.stringify("前一天没完成的请求"));
		expect(prompt).toContain(JSON.stringify("已经查到一半，还没整理完。"));
		expect(prompt).toContain("工具调用和结果没有提供");
		expect(prompt).toContain("短答不用拆段");
		expect(h.hidden).toHaveLength(1);
		h.controller.dispose();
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

/** 挂起核对陪伴片段，模拟提交边界内的第一个异步等待。 */
function gateNextResolution() {
	const hostedChat = createAcceptingHostedChat();
	let release!: () => void;
	let pending!: () => void;
	const waiting = new Promise<void>(resolve => { pending = resolve; });
	return { hostedChat, waiting, resume: () => release(), pause: () => {
		hostedChat.resolveCompanion.mockImplementationOnce(async () => {
			pending();
			await new Promise<void>(resolve => { release = resolve; });
			return { ...hostedChat.current };
		});
	} };
}

interface CapturedTurnContext {
	suiteId?: string;
	aiPersona?: { identity?: { name?: string } };
}

/**
 * ZP-2026-0151 A2 回归：记录快捷输入交给宿主的装配请求，验证每次提交绑定自己的提交时上下文。
 */
async function mountHostedSuiteView(options: {
	activeSuiteId: "suite-a" | "suite-b";
	hostedChat?: ReturnType<typeof createAcceptingHostedChat>;
}) {
	const root = document.createElement("div");
	document.body.appendChild(root);
	const preferences = createPreferencesServiceHarness(createSuiteSwitchPreferences(options.activeSuiteId));
	const turnContexts: CapturedTurnContext[] = [];
	prepareHostedTurnMock.mockImplementation(async (input, responderInput, messageText) => {
		turnContexts.push(input as CapturedTurnContext);
		return actualHostedChat.prepareHostedChatTurn(input, responderInput, messageText);
	});
	const { client, submit } = options.hostedChat ?? createAcceptingHostedChat();
	const hideWindow = vi.fn();
	const controller = await mountQuickInputView(root, {
		hostedChat: client,
		aiSettingsStore: createTestAiSettingsStore(),
		preferencesService: preferences.service,
		installedAssetRegistry: {},
		hideWindow,
	});
	return {
		root, controller, preferences, turnContexts, submit, hideWindow,
	};
}

function createInputHost(request: QuickInputIntent["request"]) {
	let current: QuickInputIntent = { revision: 1, request, closed: false };
	let notify!: () => void;
	const unlisten = vi.fn();
	const host = {
		read: vi.fn(async () => ({ ...current })),
		listen: async (invalidate: () => void) => {
			notify = invalidate;
			return unlisten;
		},
		close: vi.fn<QuickInputHost["close"]>(async revision => current.revision === revision),
	};
	return { host, unlisten, open(next: QuickInputIntent["request"]) {
		current = { revision: current.revision + 1, request: next, closed: false };
		notify();
	} };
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
	describe("first meeting", () => {
		const request = { requestId: "a", suiteId: "suite-a", ribbon: false };

		it("requires separate selection and send, without AI or the hosted submission path", async () => {
			const { host, unlisten } = createInputHost(request);
			const readCredentialStatus = vi.fn();
			const h = await mountView({ quickInputHost: host, aiSettingsStore: createMemoryAiSettingsStore(), readCredentialStatus });
			const options = [...h.root.querySelectorAll<HTMLButtonElement>("[data-choice]")];
			const send = h.root.querySelector<HTMLButtonElement>("[data-quick-input-submit]")!;
			expect(options.map(button => button.dataset.choice)).toEqual(["hello", "together"]);
			expect(h.root.querySelector("textarea")).toBeNull();
			expect(document.activeElement).toBe(options[0]);
			expect(send.disabled).toBe(true);
			await h.controller.submitCurrentDraft();
			pressKey(options[0], "Enter");
			expect(document.activeElement).toBe(send);
			pressKey(send, "Enter", { repeat: true });
			expect(host.close).not.toHaveBeenCalled();
			options[1].click();
			expect(h.root.querySelector("output")?.textContent).toBe("以后请多关照啦！");
			pressKey(send, "Enter");
			await h.controller.submitCurrentDraft();
			expect(host.close).toHaveBeenCalledExactlyOnceWith(1, "together");
			expect(readCredentialStatus).not.toHaveBeenCalled();
			expect(h.submit).not.toHaveBeenCalled();
			expect(prepareHostedTurnMock).not.toHaveBeenCalled();
			h.controller.dispose();
			expect(unlisten).toHaveBeenCalledOnce();
		});

		it("retains the unlocked line after a failed hide and retries only the local choice", async () => {
			const { host } = createInputHost({ ...request, ribbon: true });
			host.close.mockRejectedValueOnce(new Error("hide failed"));
			const h = await mountView({ quickInputHost: host });
			h.root.querySelector<HTMLButtonElement>('[data-choice="ribbon"]')!.click();
			await h.controller.submitCurrentDraft();
			expect(h.root.querySelector('[role="alert"]')?.textContent).toContain("重试");
			expect(h.root.querySelector("output")?.textContent).toBe("发带歪了也很可爱。");
			h.root.querySelector<HTMLButtonElement>("[data-quick-input-submit]")!.click();
			expect(host.close.mock.calls).toEqual([[1, "ribbon"], [1, "ribbon"]]);
			expect(h.submit).not.toHaveBeenCalled();
			h.controller.dispose();
		});

		it("rejects late preset clicks, held Enter and stale reads after an ordinary takeover", async () => {
			const { host, open } = createInputHost(null);
			const h = await mountView({ quickInputHost: host });
			const input = h.controller.getInput()!;
			input.value = "我的草稿";
			open(request);
			await h.controller.submitCurrentDraft();
			h.root.querySelector<HTMLButtonElement>('[data-choice="hello"]')!.click();
			const oldSend = h.root.querySelector<HTMLButtonElement>("[data-quick-input-submit]")!;
			let release!: (value: QuickInputIntent) => void;
			host.read.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
			open({ ...request, requestId: "b" });
			open(null);
			await Promise.resolve();
			release({ revision: 3, request, closed: false });
			await Promise.resolve();
			expect(document.activeElement).toBe(input);
			oldSend.dispatchEvent(new MouseEvent("click"));
			pressKey(input, "Enter", { repeat: true });
			await Promise.resolve();
			expect(input.value).toBe("我的草稿");
			expect(host.close).not.toHaveBeenCalled();
			expect(h.submit).not.toHaveBeenCalled();
			await h.controller.submitCurrentDraft();
			expect(h.submit).toHaveBeenCalledOnce();
			expect(host.close).toHaveBeenCalledExactlyOnceWith(4, null);
			h.controller.dispose();
		});

		it("keeps drafts separate across suite switches and cancels the old request", async () => {
			const { host, open } = createInputHost(null);
			const preferences = createPreferencesServiceHarness(createSuiteSwitchPreferences("suite-a"));
			const h = await mountView({ quickInputHost: host, suiteId: undefined, preferencesService: preferences.service });
			const input = h.controller.getInput()!;
			input.value = "原来的草稿";
			open(request);
			await Promise.resolve();
			h.root.querySelector<HTMLButtonElement>("[data-choice]")!.click();
			preferences.publish(createSuiteSwitchPreferences("suite-b"));
			expect(host.close).toHaveBeenCalledExactlyOnceWith(2, null);
			open(null);
			await Promise.resolve();
			expect(input.value).toBe("");
			preferences.publish(createSuiteSwitchPreferences("suite-a"));
			expect(input.value).toBe("原来的草稿");
			expect(h.submit).not.toHaveBeenCalled();
			h.controller.dispose();
		});

		it("dismisses on Escape without sending a selected line", async () => {
			const { host } = createInputHost(request);
			const h = await mountView({ quickInputHost: host });
			h.root.querySelector<HTMLButtonElement>("[data-choice]")!.click();
			pressKey(document.body, "Escape");
			expect(host.close).toHaveBeenCalledExactlyOnceWith(1, null);
			expect(h.submit).not.toHaveBeenCalled();
			h.controller.dispose();
		});

		it("dismisses only after 20 continuous seconds without focus or hover", async () => {
			const { host } = createInputHost(request);
			const h = await mountView({ quickInputHost: host });
			const panel = h.root.querySelector("section")!;
			vi.useFakeTimers();
			try {
				window.dispatchEvent(new Event("blur"));
				vi.advanceTimersByTime(19_999);
				panel.dispatchEvent(new Event("pointerenter"));
				vi.advanceTimersByTime(20_000);
				expect(host.close).not.toHaveBeenCalled();
				panel.dispatchEvent(new Event("pointerleave"));
				vi.advanceTimersByTime(20_000);
				expect(host.close).toHaveBeenCalledExactlyOnceWith(1, null);
			} finally {
				vi.useRealTimers();
				h.controller.dispose();
			}
		});
	});

	it("focuses the composer on mount", async () => {
		const harness = await mountView();
		expect(document.activeElement).toBe(harness.controller.getInput());
	});

	it("submits on Enter, clears the draft, hides the surface and keeps the turn running", async () => {
		const { client, submit, stop } = createAcceptingHostedChat();
		const harness = await mountView({ hostedChat: client });
		const input = harness.controller.getInput()!;
		input.value = "帮我看一下桌面上的新文件";
		pressKey(input, "Enter");

		await vi.waitFor(() => expect(harness.hidden).toHaveLength(1));
		expect(input.value).toBe("");

		expect(await harness.store.getActiveSessionId()).toBeUndefined();
		expect(submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
			conversationId: "today", message: "帮我看一下桌面上的新文件",
		}), expect.anything());
		expect(await harness.store.listSessions()).toEqual([]);
		harness.controller.dispose();
		expect(stop).not.toHaveBeenCalled();
	});

	it("supports visible send and collapse buttons alongside keyboard shortcuts", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;
		input.value = "通过按钮发送";
		harness.root.querySelector<HTMLButtonElement>("[data-quick-input-submit]")?.click();
		await vi.waitFor(() => expect(harness.hidden).toHaveLength(1));
		expect(harness.submit).toHaveBeenCalledOnce();

		const second = await mountView();
		second.root.querySelector<HTMLButtonElement>("[data-quick-input-close]")?.click();
		expect(second.hidden).toHaveLength(1);
	});

	it("submits the retained draft with the sole model added back to a retained service", async () => {
		const aiSettingsStore = createTestAiSettingsStore();
		const original = aiSettingsStore.getConfigurations()[0];
		const service = aiSettingsStore.saveConfiguration({ ...original, models: [] });
		const harness = await mountView({ aiSettingsStore });

		try {
			const input = harness.controller.getInput()!;
			input.value = "用新模型继续";
			await harness.controller.submitCurrentDraft();
			expect(harness.submit).not.toHaveBeenCalled();
			expect(input.value).toBe("用新模型继续");

			const replacement = aiSettingsStore.saveConfiguration({ ...service, modelId: "re-added-model", models: [
				{ id: "re-added-model", added: true, enabled: true, source: "manual" },
			] });
			await harness.controller.submitCurrentDraft();

			const sessionId = "today";
			expect(harness.submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
				conversationId: sessionId, message: "用新模型继续",
			}), expect.objectContaining({ route: expect.objectContaining({
				modelId: replacement.modelId, credentialRef: original.credentialRef,
			}) }));
			expect(harness.submit.mock.calls[0][0].companion?.modelSelection).toEqual({
				configurationId: original.id, modelId: replacement.modelId,
			});
			expect(input.value).toBe("");
			expect(harness.hidden).toHaveLength(1);
			expect(aiSettingsStore.getLastUsedModel()).toBeNull();
		} finally {
			harness.controller.dispose();
			harness.root.remove();
		}
	});

	it("ignores IME confirmation and keeps the same main chat on repeated reveals", async () => {
		const h = await mountView();
		const input = h.controller.getInput()!;
		input.value = "原来的话题";
		pressKey(input, "Enter", { isComposing: true });
		expect(h.submit).not.toHaveBeenCalled();
		await h.controller.submitCurrentDraft();
		window.dispatchEvent(new Event("focus"));
		input.value = "接着说";
		pressKey(input, "Enter");
		pressKey(input, "Enter");
		await vi.waitFor(() => expect(h.hidden).toHaveLength(2));
		expect(h.submit.mock.calls.map(([turn]) => [turn.conversationId, turn.message])).toEqual([
			["today", "原来的话题"], ["today", "接着说"],
		]);
		h.controller.dispose();
	});

	it("uses pool priority for a clean session and keeps its model on continuation", async () => {
		const aiSettingsStore = createMemoryAiSettingsStore();
		const first = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible", serviceName: "First account", modelId: "same-model",
			baseURL: "https://first.example.test/v1", authPolicy: "none",
		});
		const second = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible", serviceName: "Second account", modelId: "same-model",
			baseURL: "https://second.example.test/v1", authPolicy: "none",
		});
		const firstSelection = { configurationId: first.id, modelId: first.modelId };
		const secondSelection = { configurationId: second.id, modelId: second.modelId };
		aiSettingsStore.setModelPoolOrder([secondSelection, firstSelection]);
		const store = createMemoryConversationStore();
		await store.createSession({ id: "clean", suiteId: "suite-a" });
		await store.setActiveSession({ sessionId: "clean" });
		const harness = await mountView({ conversationStore: store, aiSettingsStore });
		const input = harness.controller.getInput()!;

		input.value = "首轮";
		await harness.controller.submitCurrentDraft();
		expect(harness.submit).toHaveBeenLastCalledWith(expect.objectContaining({
			conversationId: "today", companion: expect.objectContaining({ modelSelection: secondSelection }),
		}), expect.objectContaining({ route: expect.objectContaining({ credentialRef: second.credentialRef }) }));
		expect((await store.getSession({ sessionId: "clean" }))?.modelSelection).toBeFalsy();

		aiSettingsStore.setModelPoolOrder([firstSelection, secondSelection]);
		input.value = "接续";
		await harness.controller.submitCurrentDraft();
		expect(harness.submit).toHaveBeenLastCalledWith(expect.not.objectContaining({
			firstModelSelection: expect.anything(),
		}), expect.objectContaining({ route: expect.objectContaining({ credentialRef: second.credentialRef }) }));

		aiSettingsStore.saveConfiguration({ ...second, models: second.models.map((model) => ({ ...model, enabled: false })) });
		input.value = "草稿仍在";
		await harness.controller.submitCurrentDraft();
		expect(harness.submit).toHaveBeenCalledTimes(2);
		expect(input.value).toBe("草稿仍在");
		harness.root.querySelector<HTMLButtonElement>("[data-quick-input-action]")?.click();
		expect(harness.openChat).toHaveBeenCalledWith("model");
		harness.controller.dispose();
	});

	it("keeps the composer labelled and its actions outside the draggable portrait", async () => {
		const harness = await mountView();
		expect(harness.root.querySelector("[data-quick-input-avatar]")?.closest("[data-tauri-drag-region]")).toBeTruthy();
		expect(harness.root.querySelector("[data-quick-input-close]")?.closest('[data-tauri-drag-region="deep"]')).toBeNull();
		expect(harness.controller.getInput()?.getAttribute("aria-label")).toBe("给当前桌宠发消息");
		expect(harness.root.querySelector("[data-quick-input-close]")?.classList.contains("pet-ui-icon-button")).toBe(true);
		expect(harness.root.querySelector("[data-quick-input-submit]")?.classList.contains("pet-ui-button--primary")).toBe(true);
		expect(harness.root.querySelector("[data-quick-input-new]")).toBeNull();
		expect(harness.controller.getInput()?.classList.contains("pet-ui-borderless-textarea")).toBe(true);
	});

	it("does not submit an empty draft or a Shift+Enter newline", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;

		pressKey(input, "Enter");
		expect(harness.submit).not.toHaveBeenCalled();
		expect(harness.hidden).toHaveLength(0);

		input.value = "第一行";
		pressKey(input, "Enter", { shiftKey: true });
		expect(harness.submit).not.toHaveBeenCalled();
		expect(harness.controller.getStatusText()).toBe("");
	});

	it("hides the surface on Escape without submitting", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;
		input.value = "先存着";
		pressKey(input, "Escape");

		expect(harness.hidden).toHaveLength(1);
		expect(harness.submit).not.toHaveBeenCalled();
		expect(input.value).toBe("先存着");
	});

	it("hides an unconfigured draft on Escape when clicking Send left focus on the page", async () => {
		const harness = await mountView({ aiSettingsStore: createMemoryAiSettingsStore() });
		const input = harness.controller.getInput()!;
		input.value = "先试一句话";
		input.blur();
		harness.root.querySelector<HTMLButtonElement>("[data-quick-input-submit]")!.click();
		await vi.waitFor(() => expect(harness.controller.getStatusText()).toContain("还没有配置 AI"));

		pressKey(document.body, "Escape");
		expect(harness.hidden).toHaveLength(1);
		expect(harness.submit).not.toHaveBeenCalled();
		expect(input.value).toBe("先试一句话");
		harness.controller.dispose();
		pressKey(document.body, "Escape");
		expect(harness.hidden).toHaveLength(1);
	});

	it("keeps drafts editable across repeated openings", async () => {
		const harness = await mountView();
		const input = harness.controller.getInput()!;
		input.value = "没发出去的草稿";
		pressKey(input, "Escape");
		expect(input.value).toBe("没发出去的草稿");
	});

	it("submits to the host after the shared persistence bootstrap recovers", async () => {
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
		expect(harness.submit).not.toHaveBeenCalled();

		failing.mockReturnValue({
			settings: Promise.resolve(createTestAiSettingsStore()),
			credentials: Promise.resolve(createMemoryAiCredentialStore()),
		});
		bootstrap.retry();
		await vi.waitFor(() => expect(harness.controller.getStatusText()).toBe(""));

		input.value = "恢复后发送";
		pressKey(input, "Enter");
		await vi.waitFor(() => expect(harness.hidden).toHaveLength(1));
		expect(harness.submit).toHaveBeenCalledOnce();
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
			const h = await mountHostedSuiteView({ activeSuiteId: "suite-a" });
			h.controller.getInput()!.value = "第一轮";
			await h.controller.submitCurrentDraft();
			expect(h.submit).toHaveBeenCalledTimes(1);
			h.controller.getInput()!.value = "第二轮";
			await h.controller.submitCurrentDraft();
			expect(h.submit).toHaveBeenCalledTimes(2);

			expect(h.turnContexts.map((input) => input.suiteId)).toEqual(["suite-a", "suite-a"]);
			expect(h.turnContexts.map((input) => input.aiPersona?.identity?.name)).toEqual(["第一套组", "第一套组"]);
			expect(new Set(h.submit.mock.calls.map(([turn]) => turn.conversationId)).size).toBe(1);
			h.controller.dispose();
			h.root.remove();
		});

		it("binds a fresh context to a retry after a failed submission instead of reusing the earlier one", async () => {
			const hostedChat = createAcceptingHostedChat();
			hostedChat.submit.mockRejectedValueOnce(new Error("host unavailable"));
			const h = await mountHostedSuiteView({ activeSuiteId: "suite-a", hostedChat });
			const input = h.controller.getInput()!;
			input.value = "第一次提交";
			await h.controller.submitCurrentDraft();
			await vi.waitFor(() => expect(h.controller.getStatusText()).toContain("暂时无法发送"));
			expect(h.hideWindow).not.toHaveBeenCalled();
			expect(input.value).toBe("第一次提交");

			h.preferences.publish(createSuiteSwitchPreferences("suite-b"));
			input.value = "失败后的重试";
			await h.controller.submitCurrentDraft();
			expect(h.hideWindow).toHaveBeenCalledOnce();
			expect(h.submit).toHaveBeenCalledTimes(2);
			expect(h.turnContexts).toHaveLength(2);
			expect(h.turnContexts[1]).toMatchObject({
				suiteId: "suite-b",
				aiPersona: { identity: { name: "第二套组" } },
			});
			expect(h.submit.mock.calls[1]![0].suiteId).toBe("suite-b");
			expect(input.value).toBe("");
			h.controller.dispose();
			h.root.remove();
		});

		it("keeps the draft instead of submitting when the suite changes while the turn is prepared", async () => {
			const gate = gateNextResolution();
			const h = await mountHostedSuiteView({ hostedChat: gate.hostedChat, activeSuiteId: "suite-a" });
			gate.pause();
			h.controller.getInput()!.value = "A 的请求";
			const submission = h.controller.submitCurrentDraft();
			await gate.waiting;

			// 核对陪伴片段等待中发生 A -> B 切换：提交时的 A 上下文不再属于当前桌宠。
			h.preferences.publish(createSuiteSwitchPreferences("suite-b"));
			gate.resume();
			await submission;
			expect(h.controller.getInput()!.value).toBe("");
			h.preferences.publish(createSuiteSwitchPreferences("suite-a"));
			expect(h.submit).not.toHaveBeenCalled();
			expect(h.hideWindow).not.toHaveBeenCalled();
			expect(h.controller.getInput()!.value).toBe("A 的请求");
			h.controller.dispose();
			h.root.remove();
		});

		it("drops the pending turn on dispose instead of letting a later turn consume it", async () => {
			const gate = gateNextResolution();
			const h = await mountHostedSuiteView({ hostedChat: gate.hostedChat, activeSuiteId: "suite-a" });
			gate.pause();
			h.controller.getInput()!.value = "会被卸载的请求";
			const submission = h.controller.submitCurrentDraft();
			await gate.waiting;

			h.controller.dispose();
			gate.resume();
			await submission;
			expect(h.submit).not.toHaveBeenCalled();
			expect(h.hideWindow).not.toHaveBeenCalled();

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
			await vi.waitFor(() => expect(status?.textContent).toContain("还没有配置 AI"));
			expect(status?.dataset.state).toBe("blocked");
			const actions = [...harness.root.querySelectorAll<HTMLButtonElement>("[data-quick-input-action]")];
			expect(actions.map((button) => button.textContent)).toEqual(["开始配置", "试试演示模式"]);
			expect(actions.every((button) => button.classList.contains("pet-ui-button--ghost"))).toBe(true);
			// 草稿保留，未提交任何回合。
			expect(input.value).toBe("还没有 Key，想先试试");
			expect(harness.submit).not.toHaveBeenCalled();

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
			await vi.waitFor(() => expect(status?.textContent).toContain("还没完成"));
			const actions = [...harness.root.querySelectorAll<HTMLButtonElement>("[data-quick-input-action]")];
			expect(actions.map((button) => button.textContent)).toEqual(["开始配置", "试试演示模式"]);
			expect(input.value).toBe("稍后再配");
			harness.controller.dispose();
		});
	});
});
