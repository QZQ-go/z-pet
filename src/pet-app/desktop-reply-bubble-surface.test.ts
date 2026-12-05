// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { attachDesktopReplyBubbleSurface } from "./desktop-reply-bubble-surface";
import type { PetChatTurnSettledPayload, PetQuickTurnSettledPayload } from "../chat/pet-quick-turn-events";
import type { PetPresenceSnapshot } from "../shell/pet-visibility-reason";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { PetPreferences } from "../state/pet-preferences";
import type { HostedPetTurnSettledListener } from "./hosted-chat-pet-projection";
import { createPetQuickReplyExpressionLifecycle, type PetQuickReplyExpressionLifecycle } from "./quick-reply-expression-lifecycle";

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


describe("desktop reply bubble surface: full chat turns (ZP-2026-0194)", () => {
	function desktopSnapshot(overrides: Partial<PetPresenceSnapshot> = {}): PetPresenceSnapshot {
		return {
			activePresence: "desktop",
			visibilityReason: "visible",
			mainWindowVisible: true,
			chatWindowOpen: false,
			chatPresenceFolded: false,
			...overrides,
		};
	}

	const host = () => document.querySelector<HTMLElement>("[data-pet-reply-bubble-host]")!;
	const bubbleText = () => host().querySelector(".pet-reply-bubble__text")?.textContent ?? null;
	const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });
	/** A settled full chat reply; `settledAt` is refreshed like the sender does. */
	const reply = (overrides: Partial<PetChatTurnSettledPayload> = {}): PetChatTurnSettledPayload => {
		return { ...payload, outcome: "completed", settledAt: Date.now(), ...overrides };
	};

	function harness(options: {
		readPresenceSnapshot?: () => Promise<PetPresenceSnapshot | null>;
		quickReplyExpressionLifecycle?: PetQuickReplyExpressionLifecycle;
		preferencesService?: ReturnType<typeof createPreferencesFixture>;
		hosted?: boolean;
	} = {}) {
		const receivers: {
			quick?: (value: unknown) => void;
			chatTurn?: (value: unknown) => void;
			hosted?: HostedPetTurnSettledListener;
		} = {};
		let petVisibility: ((visible: boolean) => void) | undefined;
		const unsubscribePetVisibility = vi.fn();
		const openChat = vi.fn();
		const onBubbleVisibilityChange = vi.fn();
		const readPresenceSnapshot = vi.fn(options.readPresenceSnapshot ?? (async () => desktopSnapshot()));
		const detach = attachDesktopReplyBubbleSurface({
			preferencesService: options.preferencesService ?? createPreferencesFixture(),
			quickReplyExpressionLifecycle: options.quickReplyExpressionLifecycle,
			listen: async (handler) => { receivers.quick = handler; return () => {}; },
			listenChatTurn: async (handler) => { receivers.chatTurn = handler; return () => {}; },
			listenHosted: options.hosted ? (handler) => {
				receivers.hosted = handler;
				return () => { receivers.hosted = undefined; };
			} : undefined,
			readPresenceSnapshot,
			onPetVisibilityChanged(listener) { petVisibility = listener; return unsubscribePetVisibility; },
			openChat,
			onBubbleVisibilityChange,
		});
		return {
			detach,
			readPresenceSnapshot,
			unsubscribePetVisibility,
			openChat,
			onBubbleVisibilityChange,
			receiveQuick: (value: unknown) => receivers.quick?.(value),
			receiveChatTurn: (value: unknown) => receivers.chatTurn?.(value),
			receiveHosted: (...args: Parameters<HostedPetTurnSettledListener>) => receivers.hosted?.(...args),
			setPetVisible: (visible: boolean) => petVisibility?.(visible),
		};
	}

	it("invalidates a pending hosted reply when the desktop goes away before the presence read", async () => {
		const pending: Array<(value: PetPresenceSnapshot) => void> = [];
		const h = harness({
			hosted: true,
			readPresenceSnapshot: () => new Promise(resolve => pending.push(resolve)),
		});
		const reaction = vi.fn();
		h.receiveHosted(reply(), "quick-input", reaction);
		h.setPetVisible(false);
		h.setPetVisible(true);
		pending[0]!(desktopSnapshot());
		await settle();
		expect(host().hidden).toBe(true);
		expect(reaction).not.toHaveBeenCalled();

		h.receiveHosted(reply({ assistantMessageId: "next" }), "quick-input", reaction);
		pending[1]!(desktopSnapshot());
		await vi.waitFor(() => expect(host().hidden).toBe(false));
		expect(reaction).toHaveBeenCalledOnce();
		h.setPetVisible(false);
		expect(host().hidden).toBe(true);
		h.detach();
	});

	it("shows the reply beside the visible pet, opens the chat at the message and stays out of the quick reply expression pairing", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const canOfferBubble = vi.spyOn(lifecycle, "canOfferBubble");
		const onBubbleShown = vi.spyOn(lifecycle, "onBubbleShown");
		const onBubbleDismissed = vi.spyOn(lifecycle, "onBubbleDismissed");
		const h = harness({ quickReplyExpressionLifecycle: lifecycle });

		h.receiveChatTurn(reply({ summaryText: "两个文件内容相同，只有文件名不同。" }));
		await vi.waitFor(() => expect(host().hidden).toBe(false));
		expect(bubbleText()).toBe("两个文件内容相同，只有文件名不同。");
		expect(host().querySelector(".pet-reply-bubble__status")).toBeNull();
		expect(canOfferBubble).not.toHaveBeenCalled();
		expect(onBubbleShown).not.toHaveBeenCalled();

		host().querySelector<HTMLButtonElement>("[data-pet-reply-bubble-open]")!.click();
		expect(h.openChat).toHaveBeenCalledWith({ sessionId: "session-1", messageId: "message-assistant" });
		expect(host().hidden).toBe(true);
		expect(onBubbleDismissed).not.toHaveBeenCalled();
		h.detach();
	});

	it("collapses on close and on Escape without opening the chat", async () => {
		const h = harness();
		h.receiveChatTurn(reply());
		await vi.waitFor(() => expect(host().hidden).toBe(false));
		host().querySelector<HTMLButtonElement>("[data-pet-reply-bubble-close]")!.click();
		expect(host().hidden).toBe(true);

		h.receiveChatTurn(reply({ assistantMessageId: "message-assistant-2" }));
		await vi.waitFor(() => expect(host().hidden).toBe(false));
		host().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(host().hidden).toBe(true);
		expect(h.openChat).not.toHaveBeenCalled();
		h.detach();
	});

	it("shows nothing before the desktop presence is confirmed", async () => {
		const pending: Array<(value: PetPresenceSnapshot | null) => void> = [];
		const h = harness({ readPresenceSnapshot: () => new Promise((resolve) => { pending.push(resolve); }) });

		h.receiveChatTurn(reply());
		await vi.waitFor(() => expect(pending).toHaveLength(1));
		expect(host().hidden).toBe(true);

		pending[0]!(desktopSnapshot());
		await vi.waitFor(() => expect(host().hidden).toBe(false));
		h.detach();
	});

	it("drops replies while the pet is hidden or the chat window is open, and never replays them", async () => {
		let snapshot: PetPresenceSnapshot | null = desktopSnapshot();
		const h = harness({ readPresenceSnapshot: async () => snapshot });

		// The user hid the pet before the reply arrived.
		snapshot = desktopSnapshot({ visibilityReason: "hidden-by-user", mainWindowVisible: false });
		h.receiveChatTurn(reply());
		await vi.waitFor(() => expect(h.readPresenceSnapshot).toHaveBeenCalledOnce());
		await settle();
		expect(host().hidden).toBe(true);
		// Showing the pet later does not replay the old bubble.
		snapshot = desktopSnapshot();
		await settle();
		expect(host().hidden).toBe(true);

		// The chat window is visible, so the answer is read in its timeline instead.
		snapshot = desktopSnapshot({
			activePresence: "chatDocked",
			visibilityReason: "hidden-by-chat-handoff",
			mainWindowVisible: false,
			chatWindowOpen: true,
		});
		h.receiveChatTurn(reply({ assistantMessageId: "message-assistant-2" }));
		await vi.waitFor(() => expect(h.readPresenceSnapshot).toHaveBeenCalledTimes(2));
		await settle();
		expect(host().hidden).toBe(true);

		for (const unreadable of [async () => null, async () => { throw new Error("presence-unavailable"); }]) {
			const unknown = harness({ readPresenceSnapshot: unreadable as () => Promise<PetPresenceSnapshot | null> });
			unknown.receiveChatTurn(reply());
			await vi.waitFor(() => expect(unknown.readPresenceSnapshot).toHaveBeenCalledOnce());
			await settle();
			expect(host().hidden).toBe(true);
			unknown.detach();
		}
		h.detach();
	});

	it("ignores replies from another suite, non-final outcomes and duplicate deliveries", async () => {
		const h = harness();
		h.receiveChatTurn(reply({ suiteId: "suite-b" }));
		h.receiveChatTurn({ ...reply(), outcome: "failed" });
		h.receiveChatTurn(null);
		await settle();
		expect(h.readPresenceSnapshot).not.toHaveBeenCalled();
		expect(host().hidden).toBe(true);

		h.receiveChatTurn(reply());
		await vi.waitFor(() => expect(host().hidden).toBe(false));
		// A retried delivery carries the same session and assistant message identity.
		h.receiveChatTurn(reply({ settledAt: Date.now() + 1 }));
		await settle();
		expect(host().hidden).toBe(false);
		expect(h.onBubbleVisibilityChange.mock.calls.filter(([element]) => element)).toHaveLength(1);
		h.detach();
	});

	it("lets full chat and quick replies replace each other while only quick replies join the expression lifecycle", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const onBubbleShown = vi.spyOn(lifecycle, "onBubbleShown");
		const onBubbleDismissed = vi.spyOn(lifecycle, "onBubbleDismissed");
		const h = harness({ quickReplyExpressionLifecycle: lifecycle });

		h.receiveQuick({ ...payload, settledAt: Date.now() });
		expect(bubbleText()).toBe("已经整理好了。");

		h.receiveChatTurn(reply({
			sessionId: "session-2",
			userMessageId: "message-user-2",
			assistantMessageId: "message-assistant-2",
			summaryText: "完整聊天的答复。",
		}));
		await vi.waitFor(() => expect(bubbleText()).toBe("完整聊天的答复。"));
		// Only the superseded quick bubble reaches the lifecycle, to release its expression.
		expect(onBubbleShown).toHaveBeenCalledTimes(1);
		expect(onBubbleDismissed).toHaveBeenCalledTimes(1);
		expect(onBubbleDismissed.mock.calls[0]![0]).toMatchObject({ sessionId: "session-1", origin: "quick-input" });

		h.receiveQuick({
			...payload,
			sessionId: "session-3",
			userMessageId: "message-user-3",
			assistantMessageId: "message-assistant-3",
			settledAt: Date.now(),
			summaryText: "又一条快捷回复。",
		});
		expect(bubbleText()).toBe("又一条快捷回复。");
		expect(onBubbleShown).toHaveBeenCalledTimes(2);
		expect(onBubbleDismissed).toHaveBeenCalledTimes(1);
		h.detach();
	});

	it("drops the full chat bubble when the pet is hidden but leaves a quick reply bubble alone", async () => {
		const h = harness();
		h.receiveChatTurn(reply());
		await vi.waitFor(() => expect(host().hidden).toBe(false));

		h.setPetVisible(false);
		expect(host().hidden).toBe(true);
		h.setPetVisible(true);
		expect(host().hidden).toBe(true);

		h.receiveQuick({ ...payload, settledAt: Date.now(), assistantMessageId: "message-assistant-2" });
		expect(host().hidden).toBe(false);
		h.setPetVisible(false);
		expect(host().hidden).toBe(false);
		h.detach();
	});

	it("keeps the newest reply when presence reads resolve out of order", async () => {
		const pending: Array<(value: PetPresenceSnapshot | null) => void> = [];
		const h = harness({ readPresenceSnapshot: () => new Promise((resolve) => { pending.push(resolve); }) });

		h.receiveChatTurn(reply({ assistantMessageId: "message-assistant-1", summaryText: "先到的旧答复。" }));
		h.receiveChatTurn(reply({ assistantMessageId: "message-assistant-2", summaryText: "后到的新答复。" }));
		await vi.waitFor(() => expect(pending).toHaveLength(2));

		pending[1]!(desktopSnapshot());
		await vi.waitFor(() => expect(bubbleText()).toBe("后到的新答复。"));
		pending[0]!(desktopSnapshot());
		await settle();
		expect(bubbleText()).toBe("后到的新答复。");
		h.detach();
	});

	it("re-checks the active suite after the presence read", async () => {
		const preferencesService = createPreferencesFixture();
		let confirmPresence!: (value: PetPresenceSnapshot | null) => void;
		const h = harness({
			preferencesService,
			readPresenceSnapshot: () => new Promise((resolve) => { confirmPresence = resolve; }),
		});

		h.receiveChatTurn(reply());
		await vi.waitFor(() => expect(h.readPresenceSnapshot).toHaveBeenCalledOnce());
		// The user switches pet while the desktop presence is being read.
		preferencesService.publish("suite-b");
		confirmPresence(desktopSnapshot());
		await settle();
		expect(host().hidden).toBe(true);
		h.detach();
	});

	it("stops listening and unsubscribes from pet visibility on detach", async () => {
		const h = harness();
		h.receiveChatTurn(reply());
		await vi.waitFor(() => expect(host().hidden).toBe(false));
		h.detach();
		expect(h.unsubscribePetVisibility).toHaveBeenCalledOnce();
		expect(host()).toBeNull();
	});
});
