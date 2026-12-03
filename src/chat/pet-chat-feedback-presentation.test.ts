import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";
import { createPetChatFeedbackPresentation } from "./pet-chat-feedback-presentation";
import { PET_PRESENCE_HEARTBEAT_INTERVAL_MS } from "../runtime/pet-runtime-contract";

const working: AiChatPresenceFeedbackSignal = {
  type: "presence-started", slot: "working", conversationId: "chat", messageId: "round-1",
};
const workEnded: AiChatPresenceFeedbackSignal = { ...working, type: "presence-ended", reason: "completed" };
const thinking: AiChatPresenceFeedbackSignal = { ...working, slot: "thinking" };
const action: AiPetActionSuggestedEvent = {
  type: "pet-action-suggested", conversationId: "chat", messageId: "round-1",
  intent: { schemaVersion: 1, conversationId: "chat", suiteId: "suite", source: "llm-tool-call", reason: "assistant-reply", actionToken: "expression-happy" },
};

function setup(dispatchPresence = vi.fn(async (_signal: AiChatPresenceFeedbackSignal) => {})) {
  const dispatchAction = vi.fn(async (_event: AiPetActionSuggestedEvent) => {});
  const dispatchDesktopPresence = vi.fn(async (_signal: AiChatPresenceFeedbackSignal) => {});
  const dispatchDesktopAction = vi.fn(async (_event: AiPetActionSuggestedEvent) => {});
  const onPresenceError = vi.fn();
  const controller = createPetChatFeedbackPresentation({
    dispatchPresence, dispatchAction, dispatchDesktopPresence, dispatchDesktopAction, onPresenceError, onActionError: vi.fn(),
  });
  return { controller, dispatchPresence, dispatchAction, dispatchDesktopPresence, dispatchDesktopAction, onPresenceError };
}

describe("chat feedback presentation", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("finishes a fast round after one working hold, then presents the final expression", async () => {
    const { controller, dispatchPresence, dispatchAction } = setup();
    controller.enqueuePresence(working);
    await vi.advanceTimersByTimeAsync(36);
    controller.enqueuePresence(workEnded);
    controller.enqueueAction(action);
    await vi.advanceTimersByTimeAsync(1343);
    expect(dispatchPresence.mock.calls.map(([signal]) => signal)).toEqual([working]);
    expect(dispatchAction).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(dispatchPresence.mock.calls.map(([signal]) => signal)).toEqual([working, workEnded]);
    expect(dispatchAction).toHaveBeenCalledExactlyOnceWith(action);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not add a delay after work that was already visible long enough", async () => {
    const { controller, dispatchPresence } = setup();
    controller.enqueuePresence(working);
    await vi.advanceTimersByTimeAsync(1500);
    controller.enqueuePresence(workEnded);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence).toHaveBeenLastCalledWith(workEnded);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["failed", "cancelled", "superseded"] as const)("%s interrupts the visual hold and drops queued thinking and expression", async (reason) => {
    const { controller, dispatchPresence, dispatchAction } = setup();
    controller.enqueuePresence(working);
    await vi.advanceTimersByTimeAsync(36);
    controller.enqueuePresence(workEnded);
    controller.enqueuePresence(thinking);
    controller.enqueueAction(action);
    await vi.advanceTimersByTimeAsync(0);
    controller.interrupt(reason);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence.mock.calls.map(([signal]) => signal)).toEqual([
      working, { ...working, type: "presence-ended", reason },
    ]);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(dispatchPresence).toHaveBeenCalledTimes(2);
    expect(dispatchAction).not.toHaveBeenCalled();
  });

  it("cleans an in-flight start before dispatching the next round", async () => {
    let finishStart!: () => void;
    const dispatchPresence = vi.fn(async (_signal: AiChatPresenceFeedbackSignal) => {});
    dispatchPresence.mockImplementationOnce(() => new Promise<void>((resolve) => { finishStart = resolve; }));
    const { controller } = setup(dispatchPresence);
    controller.enqueuePresence(working);
    await vi.advanceTimersByTimeAsync(0);
    controller.interrupt("superseded");
    const next = { ...thinking, messageId: "round-2" };
    controller.enqueuePresence(next);
    finishStart();
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence.mock.calls.map(([signal]) => signal)).toEqual([
      working, { ...working, type: "presence-ended", reason: "superseded" }, next,
    ]);
  });

  it("disposal cancels the final working hold and prevents any later feedback", async () => {
    const { controller, dispatchPresence, dispatchAction } = setup();
    controller.enqueuePresence(working);
    controller.enqueuePresence(workEnded);
    controller.enqueueAction(action);
    await vi.advanceTimersByTimeAsync(100);
    controller.dispose();
    controller.enqueuePresence(working);
    controller.enqueueAction(action);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence).toHaveBeenLastCalledWith({ ...working, type: "presence-ended", reason: "cancelled" });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(dispatchPresence).toHaveBeenCalledTimes(2);
    expect(dispatchAction).not.toHaveBeenCalled();
  });

  it("does not hold or wedge the queue when a start throws", async () => {
    const dispatchPresence = vi.fn(async (_signal: AiChatPresenceFeedbackSignal) => {});
    dispatchPresence.mockRejectedValueOnce(new Error("runtime unavailable"));
    const { controller, dispatchAction, onPresenceError } = setup(dispatchPresence);
    controller.enqueuePresence(working);
    controller.enqueuePresence(workEnded);
    controller.enqueueAction(action);
    await vi.advanceTimersByTimeAsync(0);
    expect(onPresenceError).toHaveBeenCalledOnce();
    expect(dispatchAction).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retries a failed heartbeat without replaying the start and stops renewing after disposal", async () => {
    const { controller, dispatchPresence, onPresenceError } = setup();
    controller.enqueuePresence(thinking);
    await vi.advanceTimersByTimeAsync(0);
    dispatchPresence.mockRejectedValueOnce(new Error("bridge unavailable"));
    await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS * 2);
    expect(onPresenceError).toHaveBeenCalledOnce();
    expect(dispatchPresence.mock.calls.map(([signal]) => signal.type)).toEqual([
      "presence-started", "presence-renewed", "presence-renewed",
    ]);
    controller.dispose();
    await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS * 2);
    expect(dispatchPresence).toHaveBeenCalledTimes(4);
    expect(dispatchPresence).toHaveBeenLastCalledWith({ ...thinking, type: "presence-ended", reason: "cancelled" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not pile up blocked heartbeats or rearm an old round after it finishes", async () => {
    const { controller, dispatchPresence } = setup();
    controller.enqueuePresence(thinking);
    await vi.advanceTimersByTimeAsync(0);
    let finishRenew!: () => void;
    dispatchPresence.mockImplementationOnce(() => new Promise<void>((resolve) => { finishRenew = resolve; }));
    await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS * 3);
    expect(dispatchPresence).toHaveBeenCalledTimes(2);
    controller.interrupt("cancelled");
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence).toHaveBeenLastCalledWith({ ...thinking, type: "presence-ended", reason: "cancelled" });
    finishRenew();
    await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS * 2);
    expect(dispatchPresence).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pauses working immediately while approval is pending and resumes the current presence once', async () => {
    const { controller, dispatchPresence } = setup();
    controller.enqueuePresence(working);
    await vi.advanceTimersByTimeAsync(20);
    controller.setApprovalWaiting(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence).toHaveBeenLastCalledWith({ ...working, type: 'presence-ended', reason: 'superseded' });
    controller.enqueuePresence(thinking);
    await vi.advanceTimersByTimeAsync(2000);
    expect(dispatchPresence).toHaveBeenCalledTimes(2);
    controller.setApprovalWaiting(false, working as Extract<AiChatPresenceFeedbackSignal, { type: 'presence-started' }>);
    controller.setApprovalWaiting(false, working as Extract<AiChatPresenceFeedbackSignal, { type: 'presence-started' }>);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence).toHaveBeenCalledTimes(3);
    expect(dispatchPresence).toHaveBeenLastCalledWith(working);
  });

  it('does not resume a pending presence after cancellation or disposal', async () => {
    const { controller, dispatchPresence } = setup();
    controller.enqueuePresence(thinking);
    await vi.advanceTimersByTimeAsync(0);
    controller.setApprovalWaiting(true);
    controller.setApprovalWaiting(false);
    controller.interrupt('cancelled');
    controller.dispose();
    await vi.advanceTimersByTimeAsync(2000);
    expect(dispatchPresence.mock.calls.filter(([signal]) => signal.type === 'presence-started')).toHaveLength(1);
  });

  it.each([thinking, working])("moves the active $slot lease between chat and desktop", async (presence) => {
    const signal = { ...presence, suiteId: "suite-a", turnId: "turn-a" };
    const { controller, dispatchPresence, dispatchDesktopPresence } = setup();
    controller.enqueuePresence(signal);
    await vi.advanceTimersByTimeAsync(0);
    controller.setOnDesktop(true);
    await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
    const release = { ...signal, type: "presence-ended", reason: "superseded" };
    expect(dispatchPresence.mock.calls.map(([event]) => event)).toEqual([signal, release]);
    expect(dispatchDesktopPresence.mock.calls.map(([event]) => event)).toEqual([
      signal, { ...signal, type: "presence-renewed" },
    ]);
    controller.setOnDesktop(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchDesktopPresence).toHaveBeenLastCalledWith(release);
    expect(dispatchPresence).toHaveBeenLastCalledWith(signal);
    controller.interrupt("cancelled");
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence).toHaveBeenLastCalledWith({ ...signal, type: "presence-ended", reason: "cancelled" });
  });

  it("reopens an approval wait without reviving work before authorization", async () => {
    const { controller, dispatchPresence, dispatchDesktopPresence } = setup();
    controller.enqueuePresence(working);
    await vi.advanceTimersByTimeAsync(0);
    controller.setOnDesktop(true);
    await vi.advanceTimersByTimeAsync(0);
    controller.setApprovalWaiting(true);
    controller.setOnDesktop(false);
    await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
    expect(dispatchPresence).toHaveBeenCalledTimes(2);
    expect(dispatchDesktopPresence.mock.calls.map(([signal]) => signal.type)).toEqual(["presence-started", "presence-ended"]);
    controller.setApprovalWaiting(false, working);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence).toHaveBeenLastCalledWith(working);
  });

  it("does not transfer a completed round held for minimum visibility", async () => {
    const { controller, dispatchPresence, dispatchDesktopPresence, dispatchDesktopAction } = setup();
    controller.enqueuePresence(working);
    await vi.advanceTimersByTimeAsync(0);
    controller.enqueuePresence(workEnded);
    controller.setOnDesktop(true);
    controller.enqueueAction(action);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence).toHaveBeenLastCalledWith(workEnded);
    expect(dispatchDesktopPresence).not.toHaveBeenCalled();
    expect(dispatchDesktopAction).toHaveBeenCalledExactlyOnceWith(action);
  });

  it("suspends stage dispatch while parked on none and resumes when returning to stage or moving to desktop", async () => {
    const { controller, dispatchPresence, dispatchDesktopPresence, dispatchAction } = setup();
    controller.enqueuePresence(working);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchPresence).toHaveBeenCalledExactlyOnceWith(working);

    // Park session into background ('none'): stops stage pose without cancelling the live signal.
    controller.setSurface("none");
    await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS * 2);
    expect(dispatchPresence.mock.calls.map(([s]) => s.type)).toEqual(["presence-started", "presence-ended"]);
    expect(dispatchDesktopPresence).not.toHaveBeenCalled();

    // Background action suggestions while parked do not hijack the visible stage.
    controller.enqueueAction(action);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchAction).not.toHaveBeenCalled();

    // Hiding chat window promotes parked active round straight onto desktop.
    controller.setSurface("desktop");
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchDesktopPresence).toHaveBeenCalledExactlyOnceWith(working);

    // Returning to active stage moves it back from desktop to stage.
    controller.setSurface("stage");
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatchDesktopPresence.mock.calls.map(([s]) => s.type)).toEqual(["presence-started", "presence-ended"]);
    expect(dispatchPresence).toHaveBeenLastCalledWith(working);
  });
});
