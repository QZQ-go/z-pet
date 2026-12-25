// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createPetDesktopReplyBubbleController,
	summarizeReplyBubbleText,
	type PetDesktopReplyBubble,
	type PetDesktopReplyBubblePayload,
} from "./pet-desktop-reply-bubble";

function settledPayload(overrides: Partial<PetDesktopReplyBubblePayload> = {}): PetDesktopReplyBubblePayload {
	return {
		sessionId: "session-1",
		userMessageId: "message-user",
		assistantMessageId: "message-assistant",
		outcome: "completed",
		suiteId: "suite-a",
		summaryText: "好的，资料已经看完，重点有三条。",
		settledAt: 1_000,
		...overrides,
	};
}

function createHarness(overrides: Partial<Parameters<typeof createPetDesktopReplyBubbleController>[0]> = {}) {
	const shown: PetDesktopReplyBubble[] = [];
	const dismissed: Array<{ bubble: PetDesktopReplyBubble; reason: string }> = [];
	const opened: Array<{ sessionId: string; messageId: string | undefined }> = [];
	const timers: Array<() => void> = [];
	const controller = createPetDesktopReplyBubbleController({
		now: () => 1_000,
		setTimeout: (handler) => {
			timers.push(handler);
			return timers.length;
		},
		clearTimeout: () => undefined,
		onBubbleShown: (bubble) => { shown.push(bubble); },
		onBubbleDismissed: (bubble, reason) => { dismissed.push({ bubble, reason }); },
		onOpenChat: (target) => { opened.push(target); },
		...overrides,
	});
	return { controller, shown, dismissed, opened, timers };
}

describe("summarizeReplyBubbleText", () => {
	it("strips markdown structure and keeps a bounded single-line summary", () => {
		const raw = "# 标题\n\n这是**重点**内容，`code` 和 [链接](https://example.com)。\n\n```js\nconsole.log(1)\n```\n- 列表项";
		expect(summarizeReplyBubbleText(raw)).toContain("这是重点内容，code 和 链接。");
		expect(summarizeReplyBubbleText(raw)).toContain("（代码）");
		expect(summarizeReplyBubbleText("# " + "长".repeat(200))).toHaveLength(121);
	});

	it("returns undefined for empty input", () => {
		expect(summarizeReplyBubbleText(undefined)).toBeUndefined();
		expect(summarizeReplyBubbleText("   \n  ")).toBeUndefined();
	});

	it("preserves a whole grapheme at the preview boundary", () => {
		const end = "好".repeat(119) + "👩🏽‍💻";
		expect(summarizeReplyBubbleText(end)).toBe(end);
		expect(summarizeReplyBubbleText(end + "！")).toBe(end + "…");
	});
});

describe("createPetDesktopReplyBubbleController", () => {
	beforeEach(() => {
		vi.useRealTimers();
	});

	afterEach(() => {
		document.body.replaceChildren();
	});

	it("shows a bubble for a settled quick turn", () => {
		const harness = createHarness();
		const bubble = harness.controller.offer(settledPayload());

		expect(bubble?.statusLabel).toBe("回复");
		expect(bubble?.speech).toEqual({ text: settledPayload().summaryText, durationMs: 5_000 });
		expect(bubble?.expiresAt).toBeUndefined();
		expect(harness.timers).toHaveLength(0);
		expect(harness.shown).toHaveLength(1);
		expect(harness.controller.getActive()).toBeDefined();
	});

	it("never replays the same message identity from duplicate events", () => {
		const harness = createHarness();
		expect(harness.controller.offer(settledPayload())).toBeDefined();
		expect(harness.controller.offer(settledPayload())).toBeUndefined();
		expect(harness.controller.offer(settledPayload({ assistantMessageId: "message-assistant-2" }))).toBeDefined();
	});

	it("expires the bubble with the scheduled timeout", () => {
		const harness = createHarness();
		harness.controller.offer(settledPayload(), "full-chat");
		expect(harness.timers).toHaveLength(1);

		harness.timers[0]!();
		expect(harness.controller.getActive()).toBeUndefined();
		expect(harness.dismissed.map((entry) => entry.reason)).toContain("expired");
	});

	it("reads the configured lifetime for each new bubble", () => {
		let ttlMs = 3_000;
		const harness = createHarness({ getTtlMs: () => ttlMs });
		const first = harness.controller.offer(settledPayload(), "full-chat");
		ttlMs = 12_000;
		const second = harness.controller.offer(settledPayload({
			assistantMessageId: "message-assistant-2",
			settledAt: 2_000,
		}), "full-chat");

		expect(first?.expiresAt).toBe(4_000);
		expect(second?.expiresAt).toBe(14_000);
	});

	it("supersedes the previous bubble when a new turn settles", () => {
		const harness = createHarness();
		harness.controller.offer(settledPayload());
		harness.controller.offer(settledPayload({
			sessionId: "session-2",
			userMessageId: "message-user-2",
			assistantMessageId: "message-assistant-2",
		}));

		expect(harness.dismissed.map((entry) => entry.reason)).toContain("superseded");
		expect(harness.controller.getActive()?.sessionId).toBe("session-2");
	});

	it("routes openActive to the chat locate target", () => {
		const harness = createHarness();
		harness.controller.offer(settledPayload());
		harness.controller.openActive();

		expect(harness.opened).toEqual([{ suiteId: "suite-a", sessionId: "session-1", messageId: "message-assistant" }]);
	});

	it("falls back to the user message id when the turn has no assistant message", () => {
		const harness = createHarness();
		harness.controller.offer(settledPayload({ outcome: "cancelled", assistantMessageId: undefined }));
		expect(harness.controller.getActive()?.statusLabel).toBe("已停下");
		harness.controller.openActive();
		expect(harness.opened).toEqual([{ suiteId: "suite-a", sessionId: "session-1", messageId: "message-user" }]);
	});

	it("records which window settled the turn and dedups a replayed reply across origins (ZP-2026-0194)", () => {
		const harness = createHarness();
		expect(harness.controller.offer(settledPayload())?.origin).toBe("quick-input");

		const fullChat = settledPayload({ sessionId: "session-2", assistantMessageId: "message-assistant-2" });
		expect(harness.controller.offer(fullChat, "full-chat")?.origin).toBe("full-chat");
		// A retried delivery of the same reply never replays its bubble, whichever window it claims.
		expect(harness.controller.offer({ ...fullChat, summaryText: "重投的答复。" }, "full-chat")).toBeUndefined();
		expect(harness.controller.offer(fullChat)).toBeUndefined();
		expect(harness.controller.getActive()?.sessionId).toBe("session-2");
	});

	it("dismiss clears the active bubble", () => {
		const harness = createHarness();
		harness.controller.offer(settledPayload());
		harness.controller.dismiss();
		expect(harness.controller.getActive()).toBeUndefined();
		expect(harness.dismissed.map((entry) => entry.reason)).toContain("dismissed");
	});
});
