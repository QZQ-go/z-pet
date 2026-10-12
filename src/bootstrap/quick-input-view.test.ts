// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiChatEvent } from "../ai/ai-chat-events";
import { deferAiFirstRunSetup } from "../ai/ai-first-run-setup";
import { createMemoryAiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import { bootstrapAiPersistence } from "../ai/ai-persistence-bootstrap";
import { createMemoryAiCredentialStore, type AiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore, type AiSettingsStore } from "../ai/ai-settings-store";
import { createMemoryConversationStore } from "../chat/conversation-memory-store";
import type { ConversationStore } from "../chat/conversation-store";
import type { PetChatResponderInput } from "../chat/pet-chat-reply-controller";
import type { CompanionTurnDescriptor, CompanionTurnSettledEvent } from "../chat/companion-turn-coordinator";
import { buildPetQuickInputUrl, PET_QUICK_INPUT_VIEW, PET_QUICK_INPUT_WINDOW_LABEL } from "../shell/pet-quick-input-window";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { PetPreferences } from "../state/pet-preferences-types";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { mountQuickInputView, type QuickInputViewController } from "./quick-input-view";

const { createDefaultPetChatAiResponderMock } = vi.hoisted(() => ({
	createDefaultPetChatAiResponderMock: vi.fn(),
}));

vi.mock("../chat/pet-chat-ai-responder", () => ({
	createDefaultPetChatAiResponder: createDefaultPetChatAiResponderMock,
}));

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

	it("wires close, submit and the composer onto shared UI primitives (ZP-2026-0097.5)", async () => {
		const harness = await mountView();
		expect(harness.root.querySelector("[data-quick-input-surface]")?.querySelector(".quick-input-surface__header")?.getAttribute("data-tauri-drag-region")).toBe("deep");
		expect(harness.root.querySelector("[data-quick-input-close]")?.getAttribute("data-tauri-drag-region")).toBe("false");
		expect(harness.controller.getInput()?.getAttribute("aria-labelledby")).toBe("quick-input-label");
		expect(harness.root.querySelector("#quick-input-label")?.tagName).toBe("SPAN");
		expect(harness.root.querySelector("[data-quick-input-close]")?.classList.contains("pet-ui-icon-button")).toBe(true);
		expect(harness.root.querySelector("[data-quick-input-submit]")?.classList.contains("pet-ui-button--primary")).toBe(true);
		expect(harness.controller.getInput()?.classList.contains("pet-ui-textarea--quiet")).toBe(true);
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
					permission: "full",
					files: [],
					tasks: [{
						id: "chat-1",
						suiteId: "suite-a",
						title: "整理桌面",
						status: "running",
						startedAt: Date.now(),
						finishedAt: null,
						approval: null,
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

	it("renders the current companion name and updates it from the canonical preference subscription", async () => {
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

		expect(root.querySelector(".quick-input-surface__label")?.textContent).toBe("初始桌宠");
		const next = createDefaultPetPreferences();
		next.suiteLibrary.suites[0]!.aiPersona = {
			...next.suiteLibrary.suites[0]!.aiPersona!,
			identity: { ...next.suiteLibrary.suites[0]!.aiPersona!.identity, name: "切换后的桌宠" },
		};
		harness.publish(next);
		expect(root.querySelector(".quick-input-surface__label")?.textContent).toBe("切换后的桌宠");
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
