// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	PET_CHAT_CONNECTION_INTENT_EVENT,
	PET_CHAT_CONNECTION_READY_EVENT,
	type PetChatConnectionIntent,
} from "../chat/pet-chat-connection-intent";
import { PET_CHAT_WINDOW_HIDDEN_EVENT, PET_CHAT_WINDOW_SHOWN_EVENT } from "../shell/pet-chat-window-visibility";
import { PET_QUICK_HISTORY_CHANGED_EVENT } from "../chat/pet-quick-history-events";

const { mountChatMock, contextMock, listenMock, emitMock, applyIntentMock, disposeMock, setWindowHiddenMock, refreshQuickHistoryMock, listeners, unlistenMock, unlistenVisibilityMock, turnSettledEmitMock } = vi.hoisted(() => ({
	turnSettledEmitMock: vi.fn(),
	mountChatMock: vi.fn(),
	contextMock: vi.fn(),
	listenMock: vi.fn(),
	emitMock: vi.fn(async () => undefined),
	applyIntentMock: vi.fn(async () => ({ intentId: "intent-b", status: "applied" })),
	disposeMock: vi.fn(),
	setWindowHiddenMock: vi.fn(),
	refreshQuickHistoryMock: vi.fn(),
	listeners: new Map<string, (event: { payload: unknown }) => void>(),
	unlistenMock: vi.fn(),
	unlistenVisibilityMock: vi.fn(),
}));

vi.mock("../chat/pet-chat-bootstrap", () => ({ mountDefaultPetChatApp: mountChatMock }));
vi.mock("./default-pet-context", () => ({ createDefaultPetBootstrapContext: contextMock }));
vi.mock("../state/pet-preferences-bootstrap", () => ({
	bootstrapPetPreferences: vi.fn(async () => ({ status: "unavailable" })),
}));
vi.mock("../chat/pet-chat-action-events", () => ({
	emitPetChatActionSuggested: vi.fn(async () => undefined),
	emitPetChatPresenceFeedback: vi.fn(async () => undefined),
}));
vi.mock("../chat/pet-quick-turn-events", () => ({
	emitPetChatTurnSettled: turnSettledEmitMock,
	PET_CHAT_TURN_SETTLED_EVENT: "z-pet://chat/turn-settled",
}));
vi.mock("../chat/pet-chat-observability", () => ({
	createAiChatRoundTraceId: vi.fn(),
	defaultAiChatTraceStore: { append: vi.fn() },
}));
vi.mock("../shell/pet-chat-window", () => ({
	PET_CHAT_FOCUS_COMPOSER_EVENT: "z-pet://chat/focus-composer",
	PET_CHAT_LOCATE_MESSAGE_EVENT: "z-pet://chat/locate-message",
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: listenMock, emit: emitMock }));
vi.mock("../shell/pet-chat-event-relay", () => ({
	listenAuthenticatedChatEvent: async (eventName: string, handler: (event: { payload: unknown }) => void) => {
		listeners.set(eventName, handler);
		return unlistenVisibilityMock;
	},
}));

import { defaultAiChatTraceStore } from "../chat/pet-chat-observability";
import type { PetChatTurnSettledPayload } from "../chat/pet-quick-turn-events";
import { mountChatView } from "./chat-view";

describe("chat view connection handoff", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		listeners.clear();
		window.history.replaceState({}, "", "/?view=chat");
		Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
		contextMock.mockResolvedValue({ installedAssetRegistry: {}, appearance: {} });
		mountChatMock.mockResolvedValue({
			controller: {
				applyConnectionIntent: applyIntentMock, dispose: disposeMock, setWindowHidden: setWindowHiddenMock,
				refreshQuickInputHistory: refreshQuickHistoryMock,
			},
		});
		listenMock.mockImplementation(async (eventName: string, handler: (event: { payload: unknown }) => void) => {
			listeners.set(eventName, handler);
			return unlistenMock;
		});
	});

	afterEach(() => {
		window.dispatchEvent(new Event("beforeunload"));
		delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
	});

	it("passes a cold-start connection intent to bootstrap and removes one-shot URL parameters", async () => {
		window.history.replaceState({}, "", "/?view=chat&connectionIntentId=intent-b&configurationId=account-b&modelId=b-2");
		await mountChatView(document.createElement("div"));
		expect(mountChatMock).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({
			initialConnectionIntent: { intentId: "intent-b", configurationId: "account-b", modelId: "b-2" },
		}));
		expect(new URL(window.location.href).searchParams.has("connectionIntentId")).toBe(false);
		expect(new URL(window.location.href).searchParams.has("configurationId")).toBe(false);
		expect(new URL(window.location.href).searchParams.has("modelId")).toBe(false);
		expect(applyIntentMock).not.toHaveBeenCalled();
		const options = mountChatMock.mock.calls[0][1] as { readPendingConnectionIntent: () => PetChatConnectionIntent | undefined };
		expect(options.readPendingConnectionIntent()).toBeUndefined();
	});

	it("installs the handoff listener before asynchronous bootstrap and retains its latest request", async () => {
		let resolveContext!: (context: unknown) => void;
		contextMock.mockReturnValue(new Promise((resolve) => { resolveContext = resolve; }));
		const mounting = mountChatView(document.createElement("div"));
		await vi.waitFor(() => expect(contextMock).toHaveBeenCalled());
		expect(listeners.has(PET_CHAT_CONNECTION_INTENT_EVENT)).toBe(true);
		expect(emitMock).toHaveBeenCalledWith(PET_CHAT_CONNECTION_READY_EVENT, { windowLabel: "pet-chat" });
		listeners.get(PET_CHAT_CONNECTION_INTENT_EVENT)?.({ payload: { intentId: "intent-a", configurationId: "account-a" } });
		listeners.get(PET_CHAT_CONNECTION_INTENT_EVENT)?.({ payload: { intentId: "intent-b", configurationId: "account-b", modelId: "b-2" } });
		resolveContext({ installedAssetRegistry: {}, appearance: {} });
		await mounting;
		expect(mountChatMock).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({
			initialConnectionIntent: { intentId: "intent-b", configurationId: "account-b", modelId: "b-2" },
		}));
		expect(applyIntentMock).not.toHaveBeenCalled();
	});

	it("exposes the newest event during async mount without replaying it through the getter after mount", async () => {
		window.history.replaceState({}, "", "/?view=chat&connectionIntentId=intent-a&configurationId=account-a");
		let releaseMount!: () => void;
		const mountingDelay = new Promise<void>((resolve) => { releaseMount = resolve; });
		let readPending!: () => PetChatConnectionIntent | undefined;
		mountChatMock.mockImplementationOnce(async (_root, options: {
			initialConnectionIntent: PetChatConnectionIntent;
			readPendingConnectionIntent: () => PetChatConnectionIntent | undefined;
		}) => {
			expect(options.initialConnectionIntent).toEqual({ intentId: "intent-a", configurationId: "account-a" });
			readPending = options.readPendingConnectionIntent;
			await mountingDelay;
			expect(readPending()).toEqual({ intentId: "intent-b", configurationId: "account-b", modelId: "b-2" });
			return { controller: { applyConnectionIntent: applyIntentMock, dispose: disposeMock, setWindowHidden: setWindowHiddenMock } };
		});
		const mounting = mountChatView(document.createElement("div"));
		await vi.waitFor(() => expect(mountChatMock).toHaveBeenCalledOnce());
		listeners.get(PET_CHAT_CONNECTION_INTENT_EVENT)?.({ payload: { intentId: "intent-b", configurationId: "account-b", modelId: "b-2" } });
		expect(readPending()).toEqual({ intentId: "intent-b", configurationId: "account-b", modelId: "b-2" });
		releaseMount();
		await mounting;
		expect(applyIntentMock).toHaveBeenCalledWith({ intentId: "intent-b", configurationId: "account-b", modelId: "b-2" });
		expect(readPending()).toBeUndefined();
		listeners.get(PET_CHAT_CONNECTION_INTENT_EVENT)?.({ payload: { intentId: "intent-c", configurationId: "account-c" } });
		expect(applyIntentMock).toHaveBeenLastCalledWith({ intentId: "intent-c", configurationId: "account-c" });
		expect(readPending()).toBeUndefined();
	});

	it("forwards valid events after mount and unregisters on window unload", async () => {
		await mountChatView(document.createElement("div"));
		listeners.get(PET_CHAT_CONNECTION_INTENT_EVENT)?.({ payload: { intentId: "intent-b", configurationId: "account-b" } });
		listeners.get(PET_CHAT_CONNECTION_INTENT_EVENT)?.({ payload: { configurationId: "account-a" } });
		listeners.get(PET_CHAT_CONNECTION_INTENT_EVENT)?.({ payload: { intentId: "intent-a", configurationId: "account-a", modelId: " " } });
		expect(applyIntentMock).toHaveBeenCalledTimes(1);
		window.dispatchEvent(new Event("beforeunload"));
		expect(unlistenMock).toHaveBeenCalledOnce();
		expect(disposeMock).toHaveBeenCalledOnce();
	});

	it("buffers the latest authenticated quick history change during bootstrap", async () => {
		let resolveContext!: (context: unknown) => void;
		contextMock.mockReturnValue(new Promise((resolve) => { resolveContext = resolve; }));
		const mounting = mountChatView(document.createElement("div"));
		await vi.waitFor(() => expect(contextMock).toHaveBeenCalled());
		const handler = listeners.get(PET_QUICK_HISTORY_CHANGED_EVENT)!;
		const latest = { sessionId: "session-1", assistantMessageId: "assistant-1", streaming: true, sequence: 2 };
		handler({ payload: latest });
		handler({ payload: { sessionId: "session-1", streaming: false, sequence: 1 } });
		handler({ payload: { ...latest, sequence: "3" } });
		resolveContext({ installedAssetRegistry: {}, appearance: {} });
		await mounting;
		expect(refreshQuickHistoryMock).toHaveBeenCalledExactlyOnceWith(latest);
		const terminal = { ...latest, streaming: false, sequence: 3 };
		handler({ payload: terminal });
		expect(refreshQuickHistoryMock).toHaveBeenLastCalledWith(terminal);
	});

	it("forwards a settled full chat turn to the native relay and traces the outcome (ZP-2026-0194)", async () => {
		await mountChatView(document.createElement("div"));
		const options = mountChatMock.mock.calls[0]![1] as { onTurnSettled: (payload: PetChatTurnSettledPayload) => Promise<void> };
		const payload: PetChatTurnSettledPayload = {
			sessionId: "session-1",
			userMessageId: "message-user",
			assistantMessageId: "message-assistant",
			outcome: "completed",
			suiteId: "suite-a",
			summaryText: "两个文件内容相同，只有文件名不同。",
			settledAt: 1,
		};
		const traceAppend = vi.mocked(defaultAiChatTraceStore.append);

		turnSettledEmitMock.mockResolvedValueOnce({
			transportId: "turn-1",
			targetWindow: "main",
			ack: { status: "received" },
		});
		await options.onTurnSettled(payload);
		expect(turnSettledEmitMock).toHaveBeenCalledWith(payload);
		expect(traceAppend).toHaveBeenLastCalledWith(expect.objectContaining({
			step: "event-emit",
			conversationId: "session-1",
			result: "ok",
			// The reply text itself stays out of the trace.
			payloadSummary: expect.objectContaining({ eventType: "z-pet://chat/turn-settled", ackStatus: "received" }),
		}));

		turnSettledEmitMock.mockRejectedValueOnce(new Error("transport-ack-timeout"));
		await expect(options.onTurnSettled(payload)).resolves.toBeUndefined();
		expect(traceAppend).toHaveBeenLastCalledWith(expect.objectContaining({ step: "event-emit", result: "failed", reason: "transport-ack-timeout" }));
		window.dispatchEvent(new Event("beforeunload"));
	});

	it("ordinary opens restore chat without an explicit connection selection", async () => {
		await mountChatView(document.createElement("div"));
		expect(mountChatMock).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({
			initialConnectionIntent: undefined,
		}));
		expect(applyIntentMock).not.toHaveBeenCalled();
	});

	it("applies the latest native visibility event to the same controller", async () => {
		let resolveContext!: (context: unknown) => void;
		contextMock.mockReturnValue(new Promise((resolve) => { resolveContext = resolve; }));
		const mounting = mountChatView(document.createElement("div"));
		await vi.waitFor(() => expect(contextMock).toHaveBeenCalledOnce());
		listeners.get(PET_CHAT_WINDOW_HIDDEN_EVENT)?.({ payload: { revision: 1 } });
		resolveContext({ installedAssetRegistry: {}, appearance: {} });
		await mounting;

		listeners.get(PET_CHAT_WINDOW_SHOWN_EVENT)?.({ payload: { revision: 2 } });
		listeners.get(PET_CHAT_WINDOW_HIDDEN_EVENT)?.({ payload: { revision: 1 } });
		expect(setWindowHiddenMock.mock.calls).toEqual([[true], [false]]);
		expect(mountChatMock).toHaveBeenCalledOnce();
		expect(disposeMock).not.toHaveBeenCalled();
		window.dispatchEvent(new Event("beforeunload"));
		expect(unlistenVisibilityMock).toHaveBeenCalledTimes(3);
	});
});
