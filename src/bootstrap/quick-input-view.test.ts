// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiChatEvent } from "../ai/ai-chat-events";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createMemoryConversationStore } from "../chat/conversation-memory-store";
import type { ConversationStore } from "../chat/conversation-store";
import type { PetChatResponderInput } from "../chat/pet-chat-reply-controller";
import type { CompanionTurnDescriptor, CompanionTurnSettledEvent } from "../chat/companion-turn-coordinator";
import { buildPetQuickInputUrl, PET_QUICK_INPUT_VIEW, PET_QUICK_INPUT_WINDOW_LABEL } from "../shell/pet-quick-input-window";
import { mountQuickInputView, type QuickInputViewController } from "./quick-input-view";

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
});
