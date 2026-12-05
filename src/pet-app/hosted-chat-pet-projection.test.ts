import { afterEach, describe, expect, it, vi } from "vitest";
import type { HostedChatClient, HostedChatSnapshot, HostedTurn } from "../chat/hosted-chat";
import { PET_PRESENCE_HEARTBEAT_INTERVAL_MS } from "../runtime/pet-runtime-contract";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { attachHostedChatPetProjection } from "./hosted-chat-pet-projection";

function harness(initialSuite = "suite-a") {
	const listeners: Array<(snapshot: HostedChatSnapshot) => void> = [];
	const preferences = createDefaultPetPreferences();
	preferences.suiteLibrary.activeSuiteId = initialSuite;
	let updatePreferences = (_value: typeof preferences) => {};
	const runtime = {
		projectHostedPresence: vi.fn(),
		projectHostedAction: vi.fn(),
		beginHostedQuickExpression: vi.fn(),
	};
	const onSettled = vi.fn((_payload: unknown, _origin: unknown, presentReaction: () => void) => presentReaction());
	const dispose = attachHostedChatPetProjection({
		client: {
			subscribe(_suite, receive) {
				listeners.push(receive);
				return () => {};
			},
		} as HostedChatClient,
		preferencesService: {
			getSnapshot: () => preferences,
			subscribe(listener) {
				updatePreferences = listener;
				return () => {};
			},
		},
		runtime,
		onSettled,
	});
	return {
		runtime, onSettled, dispose,
		update(suiteId: string, revision: number, turns: HostedTurn[], listener = listeners.length - 1) {
			listeners[listener]?.({ suiteId, revision, turns, forkCreationEnabled: true });
		},
		switchSuite(activeSuiteId: string) {
			updatePreferences({ ...preferences, suiteLibrary: { ...preferences.suiteLibrary, activeSuiteId } });
		},
	};
}

function turn(attemptId: string, fields: Partial<HostedTurn> = {}, suiteId = "suite-a"): HostedTurn {
	return {
		target: { suiteId, conversationId: `session-${attemptId}`, attemptId },
		submissionId: `submit-${attemptId}`,
		messageId: `message-${attemptId}`,
		message: "",
		createdAt: new Date().toISOString(),
		state: "running",
		projectionPending: false,
		origin: "pet-chat",
		...fields,
	};
}

afterEach(() => vi.useRealTimers());

describe("hosted desktop pet projection", () => {
	it("reconstructs working from a snapshot, holds it between tool calls, and releases only the completed attempt", () => {
		vi.useFakeTimers();
		const h = harness();
		h.update("suite-a", 1, [turn("a", { state: "accepted" })]);
		h.update("suite-a", 2, [turn("a", { worked: true }), turn("b")]);
		h.update("suite-a", 3, [turn("a", { worked: true, liveReply: "收到" }), turn("b")]);
		h.update("suite-a", 4, [
			turn("a", {
				state: "succeeded", completedVersion: 4, completedAtMs: Date.now(),
				desktopVisibleAtCompletion: true, reply: "完成了 😊",
			}),
			turn("b"),
		]);
		expect(h.runtime.projectHostedPresence.mock.calls.map(([signal]) => [signal.type, signal.turnId, signal.slot])).toEqual([
			["presence-started", "a", "thinking"],
			["presence-started", "a", "working"],
			["presence-started", "b", "thinking"],
			["presence-ended", "a", "thinking"],
			["presence-ended", "a", "working"],
		]);
		expect(h.onSettled).toHaveBeenCalledOnce();
		expect(h.runtime.projectHostedAction).not.toHaveBeenCalled();
		vi.advanceTimersByTime(PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
		expect(h.runtime.projectHostedPresence).toHaveBeenLastCalledWith(expect.objectContaining({
			type: "presence-renewed", turnId: "b", slot: "thinking",
		}));
		h.dispose();
	});

	it("reconciles delayed completions once and ignores recovered, hidden and previous-suite replies", () => {
		vi.useFakeTimers();
		const h = harness();
		const settledAt = Date.now();
		const live = turn("live", {
			state: "succeeded", origin: "pet-quick-input", completedVersion: 3,
			completedAtMs: settledAt, desktopVisibleAtCompletion: true, reply: "做好了 😊",
		});
		h.update("suite-a", 3, [
			turn("old", { state: "succeeded", completedVersion: 1, completedAtMs: settledAt - 100, desktopVisibleAtCompletion: true }),
			turn("hidden", { state: "succeeded", completedVersion: 2, completedAtMs: settledAt, desktopVisibleAtCompletion: false }),
			live,
		]);
		h.update("suite-a", 4, [live]);
		h.update("suite-a", 3, [live]);
		h.switchSuite("suite-b");
		h.update("suite-a", 5, [turn("late")], 0);
		h.update("suite-b", 6, [turn("wrong-suite"), turn("current", { worked: true }, "suite-b")]);
		h.switchSuite("suite-a");
		h.update("suite-a", 8, [turn("still-late")], 0);
		expect(h.onSettled).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
			sessionId: "session-live", assistantMessageId: "live", summaryText: "做好了 😊",
		}), "quick-input", expect.any(Function));
		expect(h.runtime.projectHostedAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
			turnId: "live", messageId: "message-live",
			intent: expect.objectContaining({ source: "assistant-emoji", suiteId: "suite-a" }),
		}), true);
		expect(h.runtime.projectHostedPresence).toHaveBeenCalledTimes(2);
		expect(h.runtime.projectHostedPresence).toHaveBeenNthCalledWith(1, expect.objectContaining({
			type: "presence-started", turnId: "current", slot: "working",
		}));
		h.dispose();
	});
});
