import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";
import {
	createAiChatThinkingPresenceVisibilityController,
	PET_CHAT_THINKING_MIN_VISIBLE_MS,
} from "./pet-chat-thinking-presence-visibility";

const startedSignal: AiChatPresenceFeedbackSignal = {
	type: "presence-started",
	slot: "thinking",
	conversationId: "conversation-1",
	messageId: "reply-1",
};

const endedSignal: AiChatPresenceFeedbackSignal = {
	type: "presence-ended",
	slot: "thinking",
	conversationId: "conversation-1",
	messageId: "reply-1",
	reason: "first-text-delta",
};

type TestDispatchResult =
	| { status: "accepted" }
	| { status: "rejected" };

function isAcceptedTestResult(result: TestDispatchResult): boolean {
	return result.status === "accepted";
}

describe("pet chat thinking presence visibility", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("delays ending an accepted thinking presence until the minimum visible duration", async () => {
		vi.useFakeTimers();
		const dispatchSignal = vi.fn(async () => ({ status: "accepted" as const }));
		const onDelayedDispatch = vi.fn();
		const controller = createAiChatThinkingPresenceVisibilityController({
			isAcceptedResult: isAcceptedTestResult,
			dispatchSignal,
			onDelayedDispatch,
		});

		await expect(controller.handle(startedSignal)).resolves.toEqual({
			status: "dispatched",
			result: { status: "accepted" },
		});
		await vi.advanceTimersByTimeAsync(100);

		await expect(controller.handle(endedSignal)).resolves.toEqual({
			status: "scheduled",
			delayMs: PET_CHAT_THINKING_MIN_VISIBLE_MS - 100,
		});
		expect(dispatchSignal).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(PET_CHAT_THINKING_MIN_VISIBLE_MS - 101);
		expect(dispatchSignal).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(1);
		expect(dispatchSignal).toHaveBeenCalledTimes(2);
		expect(dispatchSignal).toHaveBeenLastCalledWith(endedSignal);
		expect(onDelayedDispatch).toHaveBeenCalledWith(endedSignal, {
			status: "accepted",
		});
	});

	it("does not delay ending when the thinking start was rejected", async () => {
		vi.useFakeTimers();
		const dispatchSignal = vi
			.fn<() => Promise<TestDispatchResult>>()
			.mockResolvedValueOnce({ status: "rejected" as const })
			.mockResolvedValueOnce({ status: "accepted" as const });
		const controller = createAiChatThinkingPresenceVisibilityController({
			isAcceptedResult: isAcceptedTestResult,
			dispatchSignal,
		});

		await expect(controller.handle(startedSignal)).resolves.toEqual({
			status: "dispatched",
			result: { status: "rejected" },
		});
		await expect(controller.handle(endedSignal)).resolves.toEqual({
			status: "dispatched",
			result: { status: "accepted" },
		});
		expect(dispatchSignal).toHaveBeenCalledTimes(2);
	});

	it("flushes a pending stop before a new thinking round starts", async () => {
		vi.useFakeTimers();
		const nextStartedSignal: AiChatPresenceFeedbackSignal = {
			...startedSignal,
			messageId: "reply-2",
		};
		const dispatchSignal = vi.fn(async () => ({ status: "accepted" as const }));
		const controller = createAiChatThinkingPresenceVisibilityController({
			isAcceptedResult: isAcceptedTestResult,
			dispatchSignal,
		});

		await controller.handle(startedSignal);
		await vi.advanceTimersByTimeAsync(100);
		await controller.handle(endedSignal);
		await controller.handle(nextStartedSignal);
		await vi.advanceTimersByTimeAsync(PET_CHAT_THINKING_MIN_VISIBLE_MS);

		expect(dispatchSignal).toHaveBeenCalledTimes(3);
		expect(dispatchSignal).toHaveBeenNthCalledWith(1, startedSignal);
		expect(dispatchSignal).toHaveBeenNthCalledWith(2, endedSignal);
		expect(dispatchSignal).toHaveBeenNthCalledWith(3, nextStartedSignal);
	});

	it("ends thinking immediately when execution starts", async () => {
		vi.useFakeTimers();
		const dispatchSignal = vi.fn(async () => ({ status: "accepted" as const }));
		const controller = createAiChatThinkingPresenceVisibilityController({
			isAcceptedResult: isAcceptedTestResult,
			dispatchSignal,
		});
		const executionEndedSignal: AiChatPresenceFeedbackSignal = {
			...endedSignal,
			reason: "execution-started",
		};

		await controller.handle(startedSignal);
		await expect(controller.handle(executionEndedSignal)).resolves.toEqual({
			status: "dispatched",
			result: { status: "accepted" },
		});
		expect(dispatchSignal).toHaveBeenLastCalledWith(executionEndedSignal);
	});

	it("does not let a delayed end from an old turn stop a retried turn", async () => {
		vi.useFakeTimers();
		const dispatchSignal = vi.fn(async () => ({ status: "accepted" as const }));
		const controller = createAiChatThinkingPresenceVisibilityController({
			isAcceptedResult: isAcceptedTestResult,
			dispatchSignal,
		});
		const firstStarted: AiChatPresenceFeedbackSignal = { ...startedSignal, turnId: "turn-1" };
		const firstEnded: AiChatPresenceFeedbackSignal = { ...endedSignal, turnId: "turn-1" };
		const secondStarted: AiChatPresenceFeedbackSignal = { ...startedSignal, turnId: "turn-2" };

		await controller.handle(firstStarted);
		await vi.advanceTimersByTimeAsync(100);
		await controller.handle(firstEnded);
		await controller.handle(secondStarted);
		await vi.advanceTimersByTimeAsync(PET_CHAT_THINKING_MIN_VISIBLE_MS);

		expect(dispatchSignal).toHaveBeenCalledWith(firstEnded);
		expect(dispatchSignal).toHaveBeenLastCalledWith(secondStarted);
	});
});
