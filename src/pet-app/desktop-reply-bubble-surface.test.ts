// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { attachDesktopReplyBubbleSurface } from "./desktop-reply-bubble-surface";
import type { PetQuickTurnSettledPayload } from "../chat/pet-quick-turn-events";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { PetPreferences } from "../state/pet-preferences";
import { createPetQuickReplyExpressionLifecycle } from "./quick-reply-expression-lifecycle";

const payload: PetQuickTurnSettledPayload = {
	sessionId: "session-1",
	userMessageId: "message-user",
	assistantMessageId: "message-assistant",
	outcome: "completed",
	suiteId: "suite-a",
	summaryText: "已经整理好了。",
	settledAt: 1,
};

function createPreferencesFixture() {
	const preferences = createDefaultPetPreferences();
	preferences.suiteLibrary.activeSuiteId = "suite-a";
	let onChange: ((next: PetPreferences) => void) | undefined;
	const unsubscribe = vi.fn(() => { onChange = undefined; });
	return {
		getSnapshot: () => preferences,
		subscribe(listener: (next: PetPreferences) => void) {
			onChange = listener;
			return unsubscribe;
		},
		publish(activeSuiteId: string) {
			preferences.suiteLibrary.activeSuiteId = activeSuiteId;
			onChange?.(preferences);
		},
		unsubscribe,
	};
}

describe("desktop reply bubble surface", () => {
	it("measures the rendered dialogue once per reply and collapses only on dismissal", async () => {
		let receive!: (value: unknown) => void;
		const seen: (string | null)[] = [];
		const detach = attachDesktopReplyBubbleSurface({
			preferencesService: createPreferencesFixture(),
			listen: async (handler) => {
				receive = handler;
				return () => {};
			},
			onBubbleVisibilityChange: (host) => seen.push(host?.dataset.petReplyBubbleOutcome ?? null),
		});
		await Promise.resolve();
		const current = { ...payload, settledAt: Date.now() };
		receive(current);
		const host = document.querySelector<HTMLElement>("[data-pet-reply-bubble-host]")!;
		expect(host.querySelector(".pet-reply-bubble__status")).toBeNull();
		expect(host.querySelector("[data-pet-reply-bubble-open]")?.textContent).toBe(current.summaryText);

		receive({ ...current, assistantMessageId: "failed-2", outcome: "failed" });
		expect(host.querySelector(".pet-reply-bubble__status")?.textContent).toBe("没答上来");
		expect(seen).toEqual(["completed", "failed"]);
		host.querySelector("button")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(host.hidden).toBe(true);
		expect(seen).toEqual(["completed", "failed", null]);
		detach();
	});

	it("closes the previous suite's bubble and ignores late replies while another suite is active", () => {
		let receive!: (value: unknown) => void;
		const preferencesService = createPreferencesFixture();
		const onBubbleVisibilityChange = vi.fn();
		const detach = attachDesktopReplyBubbleSurface({
			preferencesService,
			listen: async (handler) => {
				receive = handler;
				return () => {};
			},
			onBubbleVisibilityChange,
		});
		try {
			const current = { ...payload, settledAt: Date.now() };
			receive(current);
			const host = document.querySelector<HTMLElement>("[data-pet-reply-bubble-host]")!;
			expect(host.hidden).toBe(false);

			preferencesService.publish("suite-a");
			expect(host.hidden).toBe(false);
			preferencesService.publish("suite-b");
			expect(host.hidden).toBe(true);
			expect(onBubbleVisibilityChange).toHaveBeenLastCalledWith(null);

			receive({ ...current, assistantMessageId: "late-a" });
			receive({ ...current, assistantMessageId: "unknown-suite", suiteId: undefined });
			expect(host.hidden).toBe(true);

			receive({ ...current, assistantMessageId: "reply-b", suiteId: "suite-b", summaryText: "我是第二只桌宠。" });
			expect(host.hidden).toBe(false);
			expect(host.querySelector(".pet-reply-bubble__text")?.textContent).toBe("我是第二只桌宠。");
			receive({ ...current, assistantMessageId: "later-a" });
			expect(host.querySelector(".pet-reply-bubble__text")?.textContent).toBe("我是第二只桌宠。");
		} finally {
			detach();
		}
		expect(preferencesService.unsubscribe).toHaveBeenCalledOnce();
	});

	it("registers an interactive overlay and keeps close separate from opening chat", async () => {
		let receive: ((value: unknown) => void) | undefined;
		const openChat = vi.fn();
		const overlayChanges: Array<HTMLElement | null> = [];
		const detach = attachDesktopReplyBubbleSurface({
			preferencesService: createPreferencesFixture(),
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
		const actions = host.querySelector<HTMLElement>(".pet-reply-bubble__actions")!;
		expect(actions.dataset.petOverlayHitExtend).toBe("true");
		expect(actions.contains(close)).toBe(true);
		close.click();
		expect(openChat).not.toHaveBeenCalled();

		receive?.({ ...payload, assistantMessageId: "message-assistant-2" });
		const open = host.querySelector<HTMLButtonElement>("[data-pet-reply-bubble-open]")!;
		open.click();
		expect(openChat).toHaveBeenCalledWith({ sessionId: "session-1", messageId: "message-assistant-2" });
		detach();
		expect(overlayChanges[overlayChanges.length - 1]).toBeNull();
	});

	it("releases the matched expression when the visible bubble is closed", async () => {
		let receive!: (value: unknown) => void;
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const stop = vi.fn(async () => {});
		const dispatch = vi.fn(async () => ({
			accepted: true,
			target: { actionToken: "expression-happy" as const },
			stop,
		}));
		const detach = attachDesktopReplyBubbleSurface({
			preferencesService: createPreferencesFixture(),
			quickReplyExpressionLifecycle: lifecycle,
			listen: async (handler) => {
				receive = handler;
				return () => {};
			},
		});
		await Promise.resolve();
		receive({ ...payload, settledAt: Date.now() });
		lifecycle.onActionSuggested({
			type: "pet-action-suggested",
			conversationId: payload.sessionId,
			messageId: payload.userMessageId,
			intent: { schemaVersion: 1, suiteId: payload.suiteId, conversationId: payload.sessionId },
		}, dispatch);
		await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce());

		document.querySelector<HTMLButtonElement>("[data-pet-reply-bubble-close]")?.click();
		await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
		detach();
	});
});
