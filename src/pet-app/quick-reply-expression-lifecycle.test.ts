import { describe, expect, it, vi } from "vitest";
import type { PetDesktopReplyBubble } from "../chat/pet-desktop-reply-bubble";
import type { PetQuickTurnSettledPayload } from "../chat/pet-quick-turn-events";
import {
	createPetQuickReplyExpressionLifecycle,
	type PetQuickReplyExpressionDispatchOutcome,
} from "./quick-reply-expression-lifecycle";

function settled(userMessageId: string, overrides: Partial<PetQuickTurnSettledPayload> = {}): PetQuickTurnSettledPayload {
	return {
		sessionId: "session-a",
		userMessageId,
		assistantMessageId: `assistant-${userMessageId}`,
		outcome: "completed",
		suiteId: "suite-a",
		summaryText: "好了。",
		settledAt: 1,
		...overrides,
	};
}

function bubble(userMessageId: string, overrides: Partial<PetDesktopReplyBubble> = {}): PetDesktopReplyBubble {
	return {
		sessionId: "session-a",
		userMessageId,
		assistantMessageId: `assistant-${userMessageId}`,
		outcome: "completed",
		statusLabel: "回复",
		summary: "好了。",
		suiteId: "suite-a",
		settledAt: 1,
		expiresAt: 5_001,
		origin: "quick-input",
		...overrides,
	};
}

function action(userMessageId: string): unknown {
	return {
		type: "pet-action-suggested",
		conversationId: "session-a",
		messageId: userMessageId,
		intent: {
			schemaVersion: 1,
			conversationId: "session-a",
			suiteId: "suite-a",
			source: "assistant-emoji",
			reason: "assistant-reply",
			actionToken: "expression-happy",
			emotion: "happy",
		},
	};
}

function dispatchOutcome(presenceLeaseId: string, stopped: string[]): PetQuickReplyExpressionDispatchOutcome {
	return {
		accepted: true,
		target: { actionToken: "expression-happy" },
		stop: vi.fn(async () => { stopped.push(presenceLeaseId); }),
	};
}

describe("quick reply expression lifecycle", () => {
	it.each(["action-first", "bubble-first"] as const)("pairs one expression when %s", async (order) => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const event = action("user-a");
		const stopped: string[] = [];
		const dispatch = vi.fn(async (_event: unknown, leaseId: string) => dispatchOutcome(leaseId, stopped));

		if (order === "action-first") lifecycle.onActionSuggested(event, dispatch);
		lifecycle.onBubbleShown(bubble("user-a"));
		if (order === "bubble-first") lifecycle.onActionSuggested(event, dispatch);
		lifecycle.onActionSuggested(event, dispatch);

		await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce());
		lifecycle.onBubbleDismissed(bubble("user-a"));
		await vi.waitFor(() => expect(stopped).toHaveLength(1));
		lifecycle.dispose();
	});

	it("does not play a delayed or failed-turn expression after the bubble ends", () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const dispatch = vi.fn(async () => dispatchOutcome("lease", []));
		lifecycle.onBubbleShown(bubble("user-a"));
		lifecycle.onBubbleDismissed(bubble("user-a"));
		lifecycle.onActionSuggested(action("user-a"), dispatch);
		lifecycle.onBubbleShown(bubble("user-b", { outcome: "failed" }));
		lifecycle.onActionSuggested(action("user-b"), dispatch);
		expect(dispatch).not.toHaveBeenCalled();
		lifecycle.dispose();
	});

	it("stops a late A dispatch by A's lease while B keeps the same action group", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const stopped: string[] = [];
		let resolveA!: (outcome: PetQuickReplyExpressionDispatchOutcome) => void;
		const dispatch = vi.fn((event: unknown, leaseId: string) => {
			if ((event as { messageId: string }).messageId === "user-a") {
				return new Promise<PetQuickReplyExpressionDispatchOutcome>((resolve) => { resolveA = resolve; });
			}
			return Promise.resolve(dispatchOutcome(leaseId, stopped));
		});

		lifecycle.onBubbleShown(bubble("user-a"));
		lifecycle.onActionSuggested(action("user-a"), dispatch);
		await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce());
		lifecycle.onBubbleDismissed(bubble("user-a"));
		lifecycle.onQuickTurnStarted({ suiteId: "suite-a", sessionId: "session-a", userMessageId: "user-b" });
		lifecycle.onBubbleShown(bubble("user-b"));
		lifecycle.onActionSuggested(action("user-b"), dispatch);
		await vi.waitFor(() => expect(dispatch).toHaveBeenCalledTimes(2));
		resolveA(dispatchOutcome("lease-a", stopped));
		await vi.waitFor(() => expect(stopped).toEqual(["lease-a"]));

		lifecycle.onBubbleDismissed(bubble("user-b"));
		await vi.waitFor(() => expect(stopped).toHaveLength(2));
		expect(stopped[1]).not.toBe(stopped[0]);
		lifecycle.dispose();
	});

	it("rejects an older settled reply after a newer quick turn starts", () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const dismiss = vi.fn();
		const unbind = lifecycle.bindBubbleDismiss(dismiss);
		lifecycle.onBubbleShown(bubble("user-a"));
		lifecycle.onQuickTurnStarted({ suiteId: "suite-a", sessionId: "session-a", userMessageId: "user-b" });
		expect(lifecycle.canOfferBubble(settled("user-a"))).toBe(false);
		expect(lifecycle.canOfferBubble(settled("user-b"))).toBe(true);
		expect(dismiss).toHaveBeenCalledOnce();
		unbind();
		lifecycle.dispose();
	});

	it("invalidates an old quick turn when the active suite changes", () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		lifecycle.onQuickTurnStarted({ suiteId: "suite-a", sessionId: "session-a", userMessageId: "user-a" });
		lifecycle.onSuiteChanged("suite-b");
		expect(lifecycle.canOfferBubble(settled("user-a"))).toBe(false);
		lifecycle.onActionSuggested(action("user-a"), vi.fn());
		lifecycle.dispose();
	});
});
