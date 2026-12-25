import { afterEach, describe, expect, it, vi } from "vitest";
import type { HostedChatClient, HostedChatSnapshot, HostedTurn } from "../chat/hosted-chat";
import { PET_PRESENCE_HEARTBEAT_INTERVAL_MS } from "../runtime/pet-runtime-contract";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { attachHostedChatPetProjection, type HostedPetActivityListener } from "./hosted-chat-pet-projection";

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
	const onActivity = vi.fn<HostedPetActivityListener>();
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
		onActivity,
	});
	return {
		runtime, onSettled, onActivity, dispose,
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
	it("ignores self-reported work, coalesces identical phases and clears on suite changes or disposal", () => {
		const h = harness();
		h.update("suite-a", 1, [turn("a", { liveReply: "正在读文件 /private/note" })]);
		h.update("suite-a", 2, [turn("a", { desktopPhase: "/private/note" as HostedTurn["desktopPhase"] })]);
		expect(h.onActivity).not.toHaveBeenCalled();
		const reading = turn("a", { worked: true, desktopPhase: "reading", detail: "/private/note" });
		h.update("suite-a", 3, [reading]);
		h.update("suite-a", 4, [reading]);
		h.update("suite-a", 3, [turn("a", { desktopPhase: "command" })]);
		expect(h.onActivity).toHaveBeenCalledExactlyOnceWith({
			suiteId: "suite-a", sessionId: "session-a", attemptId: "a", phase: "reading",
		});
		h.update("suite-a", 5, [{ ...reading, desktopPhase: "organizing" }]);
		h.switchSuite("suite-b");
		h.update("suite-a", 6, [reading], 0);
		h.update("suite-b", 7, [reading, turn("b", { desktopPhase: "command" }, "suite-b")]);
		h.dispose();
		expect(h.onActivity.mock.calls.map(([value]) => value?.phase)).toEqual([
			"reading", "organizing", undefined, "command", undefined,
		]);
	});

	it("keeps concurrent work stable, prioritizes a pending handoff, then resumes the remaining attempt", () => {
		const h = harness();
		const a = turn("a", { worked: true, desktopPhase: "writing" });
		const b = turn("b", { worked: true, desktopPhase: "searching" });
		h.update("suite-a", 1, [a]);
		h.update("suite-a", 2, [a, b]);
		h.update("suite-a", 3, [b, a]);
		h.update("suite-a", 4, [{ ...b, desktopPhase: "attention" }, a]);
		h.update("suite-a", 5, [a, { ...b, state: "cancelled" }]);
		h.update("suite-a", 6, [{ ...a, state: "stopping", desktopPhase: "stopping" }]);
		h.update("suite-a", 7, [{ ...a, state: "succeeded" }]);
		expect(h.onActivity.mock.calls.map(([value]) => value?.phase)).toEqual([
			"writing", "attention", "writing", "stopping", undefined,
		]);
		h.dispose();
	});

	it.each(["failed", "cancelled"] as const)("sends a %s outcome from full chat without partial text", (state) => {
		vi.useFakeTimers();
		const h = harness();
		h.update("suite-a", 1, [turn("a", { desktopPhase: "command" })]);
		const settled = turn("a", {
			state, worked: true, completedVersion: 2, completedAtMs: Date.now(),
			desktopVisibleAtCompletion: true, reply: "partial /private/content", detail: "command output",
		});
		h.update("suite-a", 2, [settled]);
		h.update("suite-a", 3, [settled]);
		expect(h.onActivity).toHaveBeenLastCalledWith(undefined);
		expect(h.onSettled).toHaveBeenCalledExactlyOnceWith({
			assistantMessageId: "a", sessionId: "session-a", userMessageId: "message-a",
			suiteId: "suite-a", settledAt: Date.now(), outcome: state, summaryText: undefined,
		}, "full-chat", expect.any(Function));
		expect(h.runtime.projectHostedAction).not.toHaveBeenCalled();
		h.dispose();
	});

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

	it("delivers the original quick paragraphs and cutoff only after saving, even across a newer completion", () => {
		vi.useFakeTimers();
		const h = harness();
		const quick = turn("q", {
			origin: "pet-quick-input", state: "succeeded", completedVersion: 1, completedAtMs: Date.now(),
			reply: "第一句。\n\n第二句未", replyTruncated: true, desktopVisibleAtCompletion: true,
		});
		const other = turn("other", {
			state: "succeeded", completedVersion: 2, completedAtMs: Date.now(), desktopVisibleAtCompletion: true,
		});
		h.update("suite-a", 1, [{ ...quick, projectionPending: true }, other]);
		expect(h.onSettled).toHaveBeenCalledOnce();
		h.update("suite-a", 2, [quick, other]);
		h.update("suite-a", 3, [quick, other]);
		expect(h.onSettled).toHaveBeenCalledTimes(2);
		expect(h.onSettled).toHaveBeenLastCalledWith(expect.objectContaining({
			summaryText: quick.reply, replyTruncated: true, assistantMessageId: "q",
		}), "quick-input", expect.any(Function));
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
