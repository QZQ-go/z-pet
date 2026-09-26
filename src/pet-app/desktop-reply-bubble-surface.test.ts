// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { attachDesktopReplyBubbleSurface } from "./desktop-reply-bubble-surface";
import type { PetQuickTurnSettledPayload } from "../chat/pet-quick-turn-events";

const payload: PetQuickTurnSettledPayload = {
	sessionId: "session-1",
	userMessageId: "message-user",
	assistantMessageId: "message-assistant",
	outcome: "completed",
	suiteId: "suite-a",
	summaryText: "已经整理好了。",
	settledAt: 1,
};

describe("desktop reply bubble surface", () => {
	it("registers an interactive overlay and keeps close separate from opening chat", async () => {
		let receive: ((value: unknown) => void) | undefined;
		const openChat = vi.fn();
		const overlayChanges: Array<HTMLElement | null> = [];
		const detach = attachDesktopReplyBubbleSurface({
			listen: async (handler) => {
				receive = handler;
				return () => { receive = undefined; };
			},
			openChat,
			onInteractiveOverlayChange: (element) => overlayChanges.push(element),
		});

		await Promise.resolve();
		expect(overlayChanges[0]).toBeInstanceOf(HTMLElement);
		receive?.(payload);
		const host = document.querySelector<HTMLElement>("[data-pet-reply-bubble-host]")!;
		const close = host.querySelector<HTMLButtonElement>("[data-pet-reply-bubble-close]")!;
		close.click();
		expect(openChat).not.toHaveBeenCalled();

		receive?.({ ...payload, assistantMessageId: "message-assistant-2" });
		const open = host.querySelector<HTMLButtonElement>("[data-pet-reply-bubble-open]")!;
		open.click();
		expect(openChat).toHaveBeenCalledWith({ sessionId: "session-1", messageId: "message-assistant-2" });
		detach();
		expect(overlayChanges[overlayChanges.length - 1]).toBeNull();
	});
});
