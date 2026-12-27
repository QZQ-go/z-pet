// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import type { SetReplyBubble } from "./reply-bubble-placement";
import { attachDesktopReplyBubbleSurface } from "./desktop-reply-bubble-surface";
import type { PetDesktopReplyBubblePayload } from "../chat/pet-desktop-reply-bubble";
import type { PetPresenceSnapshot } from "../shell/pet-visibility-reason";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { PetPreferences } from "../state/pet-preferences";
import type { HostedPetActivityListener, HostedPetTurnSettledListener } from "./hosted-chat-pet-projection";
import { createPetQuickReplyExpressionLifecycle, type PetQuickReplyExpressionLifecycle } from "./quick-reply-expression-lifecycle";

const payload: PetDesktopReplyBubblePayload = {
	sessionId: "session-1",
	userMessageId: "message-user",
	assistantMessageId: "message-assistant",
	outcome: "completed",
	suiteId: "suite-a",
	summaryText: "已经整理好了。",
	settledAt: 0,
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
		setReplyBubbleDurationSeconds(seconds: number) {
			preferences.replyBubbleDurationSeconds = seconds;
			onChange?.(preferences);
		},
		unsubscribe,
	};
}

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
const reply = (overrides: Partial<PetDesktopReplyBubblePayload> = {}): PetDesktopReplyBubblePayload => {
	return { ...payload, settledAt: Date.now(), ...overrides };
};

function harness(options: {
	readPresenceSnapshot?: () => Promise<PetPresenceSnapshot | null>;
	quickReplyExpressionLifecycle?: PetQuickReplyExpressionLifecycle;
	preferencesService?: ReturnType<typeof createPreferencesFixture>;
	onInteractiveOverlayChange?: (element: HTMLElement | null) => void;
} = {}) {
	let receiveHosted: HostedPetTurnSettledListener | undefined;
	let activity: HostedPetActivityListener;
	const unsubscribeHosted = vi.fn(() => { receiveHosted = undefined; });
	let petVisibility: ((visible: boolean) => void) | undefined;
	const unsubscribePetVisibility = vi.fn();
	const openChat = vi.fn();
	const onBubbleVisibilityChange = vi.fn<SetReplyBubble>((_host, speech) => {
		speech?.measure(348);
		speech?.play();
	});
	const readPresenceSnapshot = vi.fn(options.readPresenceSnapshot ?? (async () => desktopSnapshot()));
	const detach = attachDesktopReplyBubbleSurface({
		preferencesService: options.preferencesService ?? createPreferencesFixture(),
		quickReplyExpressionLifecycle: options.quickReplyExpressionLifecycle,
		listenHosted: (handler, onActivity) => {
			receiveHosted = handler;
			activity = onActivity;
			return unsubscribeHosted;
		},
		readPresenceSnapshot,
		onPetVisibilityChanged(listener) { petVisibility = listener; return unsubscribePetVisibility; },
		openChat,
		onBubbleVisibilityChange,
		onInteractiveOverlayChange: options.onInteractiveOverlayChange,
	});
	return {
		detach,
		readPresenceSnapshot,
		unsubscribePetVisibility,
		openChat,
		onBubbleVisibilityChange,
		unsubscribeHosted,
		receiveQuick: (value: PetDesktopReplyBubblePayload) => receiveHosted?.(value, "quick-input", () => {}),
		receiveChatTurn: (value: PetDesktopReplyBubblePayload) => receiveHosted?.(value, "full-chat", () => {}),
		receiveHosted: (...args: Parameters<HostedPetTurnSettledListener>) => receiveHosted?.(...args),
		activity: (value: Parameters<HostedPetActivityListener>[0]) => activity(value),
		setPetVisible: (visible: boolean) => petVisibility?.(visible),
	};
}

describe("desktop reply bubble surface", () => {
	it("shows a fixed reply through the bubble controller with the overlay demo shortcut", () => {
		vi.stubGlobal("__zpetPetWindowMode", "single-display-overlay");
		vi.stubGlobal("__zpetPetOverlayDevFixtures", true);
		const h = harness();
		window.dispatchEvent(new KeyboardEvent("keydown", {
			key: "R",
			code: "KeyR",
			altKey: true,
			shiftKey: true,
		}));
		window.dispatchEvent(new KeyboardEvent("keydown", {
			key: "R",
			code: "KeyR",
			altKey: true,
			shiftKey: true,
		}));
		expect(host().hidden).toBe(false);
		expect(bubbleText()).toContain("检查一，拖动角色到工作区边缘");
		expect(h.onBubbleVisibilityChange).toHaveBeenCalledTimes(2);
		h.detach();
		vi.unstubAllGlobals();
	});

	it.each(["quick input", "folded chat"] as const)("uses the latest reply duration for %s", async (origin) => {
		vi.useFakeTimers();
		const preferencesService = createPreferencesFixture();
		const h = harness({ preferencesService });
		preferencesService.setReplyBubbleDurationSeconds(3);

		await (origin === "quick input" ? h.receiveQuick : h.receiveChatTurn)(reply());
		expect(host().hidden).toBe(false);
		const hold = origin === "quick input" ? (1600 + 70 * payload.summaryText!.length) * 0.6 : 3000;
		await vi.advanceTimersByTimeAsync(hold - 1);
		expect(host().hidden).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(host().hidden).toBe(true);
		h.detach();
		vi.useRealTimers();
	});

	it("measures the rendered dialogue once per reply and collapses only on dismissal", async () => {
		const h = harness();
		const current = reply();
		await h.receiveQuick(current);
		expect(host().querySelector(".pet-reply-bubble__status")).toBeNull();
		expect(bubbleText()).toBe(current.summaryText);
		expect(host().querySelector<HTMLElement>("[data-pet-reply-bubble-more]")?.hidden).toBe(true);

		await h.receiveQuick({ ...current, assistantMessageId: "failed-2", outcome: "failed" });
		expect(host().querySelector(".pet-reply-bubble__status")?.textContent).toBe("没答上来");
		expect(h.onBubbleVisibilityChange).toHaveBeenCalledTimes(2);
		host().querySelector("button")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(host().hidden).toBe(true);
		expect(h.onBubbleVisibilityChange).toHaveBeenCalledTimes(3);
		expect(h.onBubbleVisibilityChange).toHaveBeenLastCalledWith(null);
		h.detach();
	});

	it("closes the previous suite's bubble and ignores late replies while another suite is active", async () => {
		const preferencesService = createPreferencesFixture();
		const h = harness({ preferencesService });
		try {
			await h.receiveQuick(reply());
			expect(host().hidden).toBe(false);

			preferencesService.publish("suite-a");
			expect(host().hidden).toBe(false);
			preferencesService.publish("suite-b");
			expect(host().hidden).toBe(true);
			expect(h.onBubbleVisibilityChange).toHaveBeenLastCalledWith(null);

			await h.receiveQuick(reply({ assistantMessageId: "late-a" }));
			await h.receiveQuick(reply({ assistantMessageId: "unknown-suite", suiteId: undefined }));
			expect(host().hidden).toBe(true);

			await h.receiveQuick(reply({
				assistantMessageId: "reply-b", suiteId: "suite-b", summaryText: "我是第二只桌宠。",
			}));
			expect(host().hidden).toBe(false);
			expect(bubbleText()).toBe("我是第二只桌宠。");
			await h.receiveQuick(reply({ assistantMessageId: "later-a" }));
			expect(bubbleText()).toBe("我是第二只桌宠。");
		} finally {
			h.detach();
		}
		expect(preferencesService.unsubscribe).toHaveBeenCalledOnce();
	});

	it("registers an interactive overlay and keeps close separate from opening chat", async () => {
		const onInteractiveOverlayChange = vi.fn();
		const h = harness({ onInteractiveOverlayChange });
		expect(onInteractiveOverlayChange).toHaveBeenCalledWith(host());

		await h.receiveQuick(reply());
		const close = host().querySelector<HTMLButtonElement>("[data-pet-reply-bubble-close]")!;
		const actions = host().querySelector<HTMLElement>(".pet-reply-bubble__actions")!;
		expect(actions.hasAttribute("data-pet-overlay-hit-extend")).toBe(false);
		host().dispatchEvent(new Event("pointerenter"));
		expect(actions.hasAttribute("data-pet-overlay-hit-extend")).toBe(true);
		expect(actions.contains(close)).toBe(true);
		close.click();
		expect(h.openChat).not.toHaveBeenCalled();

		await h.receiveQuick(reply({ assistantMessageId: "message-assistant-2" }));
		const open = host().querySelector<HTMLButtonElement>("[data-pet-reply-bubble-open]")!;
		open.click();
		expect(h.openChat).toHaveBeenCalledWith({ suiteId: payload.suiteId, sessionId: "session-1", messageId: "message-assistant-2" });
		h.detach();
		expect(onInteractiveOverlayChange).toHaveBeenLastCalledWith(null);
	});

	it("releases the matched expression when the visible bubble is closed", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const stop = vi.fn(async () => {});
		const dispatch = vi.fn(async () => ({
			accepted: true,
			target: { actionToken: "expression-happy" as const },
			stop,
		}));
		const h = harness({ quickReplyExpressionLifecycle: lifecycle });
		const reaction = () => lifecycle.onActionSuggested({
			type: "pet-action-suggested",
			conversationId: payload.sessionId,
			messageId: payload.userMessageId,
			intent: { schemaVersion: 1, suiteId: payload.suiteId, conversationId: payload.sessionId },
		}, dispatch);
		await h.receiveHosted(reply(), "quick-input", reaction);
		await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce());

		host().querySelector<HTMLButtonElement>("[data-pet-reply-bubble-close]")?.click();
		await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
		h.detach();
	});
});

describe("desktop reply bubble surface: hosted turns", () => {
	it("invalidates a pending hosted reply when the desktop goes away before the presence read", async () => {
		const pending: Array<(value: PetPresenceSnapshot) => void> = [];
		const h = harness({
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
		expect(h.openChat).toHaveBeenCalledWith({ suiteId: payload.suiteId, sessionId: "session-1", messageId: "message-assistant" });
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

	it("ignores replies from another suite and duplicate deliveries", async () => {
		const h = harness();
		h.receiveChatTurn(reply({ suiteId: "suite-b" }));
		await settle();
		expect(h.readPresenceSnapshot).not.toHaveBeenCalled();
		expect(host().hidden).toBe(true);

		h.receiveChatTurn(reply());
		await vi.waitFor(() => expect(host().hidden).toBe(false));
		// A duplicate carries the same session and assistant message identity.
		h.receiveChatTurn(reply({ settledAt: Date.now() + 1 }));
		await settle();
		expect(host().hidden).toBe(false);
		expect(h.onBubbleVisibilityChange.mock.calls.filter(([element]) => element)).toHaveLength(1);
		h.detach();
	});

	it("keeps a quick reply paired and clickable through a background completion", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const onBubbleShown = vi.spyOn(lifecycle, "onBubbleShown");
		const onBubbleDismissed = vi.spyOn(lifecycle, "onBubbleDismissed");
		const h = harness({ quickReplyExpressionLifecycle: lifecycle });

		await h.receiveQuick(reply());
		await vi.waitFor(() => expect(bubbleText()).toBe("已经整理好了。"));

		await h.receiveChatTurn(reply({
			sessionId: "session-2",
			userMessageId: "message-user-2",
			assistantMessageId: "message-assistant-2",
			summaryText: "完整聊天的答复。",
		}));
		expect(bubbleText()).toBe(payload.summaryText);
		expect(onBubbleShown).toHaveBeenCalledTimes(1);
		expect(onBubbleDismissed).not.toHaveBeenCalled();
		host().querySelector("button")!.click();
		expect(h.openChat).toHaveBeenCalledWith({ suiteId: payload.suiteId, sessionId: payload.sessionId, messageId: payload.assistantMessageId });
		expect(onBubbleDismissed.mock.calls[0]![0]).toMatchObject({ sessionId: "session-1", origin: "quick-input" });

		await h.receiveQuick(reply({
			sessionId: "session-3",
			userMessageId: "message-user-3",
			assistantMessageId: "message-assistant-3",
			summaryText: "又一条快捷回复。",
		}));
		await vi.waitFor(() => expect(bubbleText()).toBe("又一条快捷回复。"));
		expect(onBubbleShown).toHaveBeenCalledTimes(2);
		expect(onBubbleDismissed).toHaveBeenCalledTimes(1);
		h.detach();
	});

	it("dismisses either reply bubble when the pet is hidden", async () => {
		const h = harness();
		h.receiveChatTurn(reply());
		await vi.waitFor(() => expect(host().hidden).toBe(false));

		h.setPetVisible(false);
		expect(host().hidden).toBe(true);
		h.setPetVisible(true);
		expect(host().hidden).toBe(true);

		await h.receiveQuick(reply({ assistantMessageId: "message-assistant-2" }));
		expect(host().hidden).toBe(false);
		h.setPetVisible(false);
		expect(host().hidden).toBe(true);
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
		expect(h.unsubscribeHosted).toHaveBeenCalledOnce();
		expect(host()).toBeNull();
	});
});

describe("desktop activity and reading", () => {
	const attempt = { suiteId: "suite-a", sessionId: "b", attemptId: "other" };
	it("hides a stale label when a presence read fails and retries once", async () => {
		vi.useFakeTimers();
		const h = harness();
		try {
			h.activity({ ...attempt, phase: "reading" });
			await vi.advanceTimersByTimeAsync(200);
			expect(host().dataset.petActivity).toBe("reading");
			h.readPresenceSnapshot.mockRejectedValueOnce(new Error("snapshot unavailable"));
			h.activity({ ...attempt, phase: "command" });
			await vi.advanceTimersByTimeAsync(650);
			expect(host().hidden).toBe(true);
			await vi.advanceTimersByTimeAsync(350);
			expect(host().dataset.petActivity).toBe("command");
			h.readPresenceSnapshot.mockResolvedValue(null);
			h.activity({ ...attempt, phase: "organizing" });
			await vi.advanceTimersByTimeAsync(5000);
			expect(host().hidden).toBe(true);
			expect(h.readPresenceSnapshot).toHaveBeenCalledTimes(5);
		} finally {
			h.detach();
			vi.useRealTimers();
		}
	});

	it("resumes expiry on window blur even if the button remains the active element", async () => {
		vi.useFakeTimers();
		const h = harness();
		const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
		try {
			await h.receiveChatTurn(reply());
			host().querySelector("button")!.focus();
			await vi.advanceTimersByTimeAsync(6000);
			expect(host().hidden).toBe(false);
			focus.mockReturnValue(false);
			window.dispatchEvent(new Event("blur"));
			expect(host().contains(document.activeElement)).toBe(true);
			await vi.advanceTimersByTimeAsync(5000);
			expect(host().hidden).toBe(true);
		} finally {
			focus.mockRestore();
			h.detach();
			vi.useRealTimers();
		}
	});

	it("coalesces phases in place, yields to a concurrent reply and resumes only current work", async () => {
		vi.useFakeTimers();
		const hit = vi.fn();
		const h = harness({ onInteractiveOverlayChange: hit });
		try {
			h.activity({ ...attempt, phase: "reading" });
			await vi.advanceTimersByTimeAsync(100);
			h.activity({ ...attempt, phase: "searching" });
			expect(host().hidden).toBe(true);
			await vi.advanceTimersByTimeAsync(100);
			expect(host().textContent).toBe("正在搜索");
			expect(hit).toHaveBeenLastCalledWith(null);
			expect(host().querySelector("button")).toBeNull();
			h.activity({ ...attempt, phase: "writing" });
			h.activity({ ...attempt, phase: "command" });
			await vi.advanceTimersByTimeAsync(400);
			expect(host().textContent).toBe("正在搜索");
			await vi.advanceTimersByTimeAsync(300);
			expect(host().textContent).toBe("正在运行命令");
			expect(h.onBubbleVisibilityChange).toHaveBeenCalledOnce();
			await h.receiveQuick(reply());
			expect(hit).toHaveBeenLastCalledWith(host());
			h.activity({ ...attempt, phase: "organizing" });
			await vi.advanceTimersByTimeAsync(1000);
			expect(bubbleText()).toBe(payload.summaryText);
			host().querySelector<HTMLButtonElement>("[data-pet-reply-bubble-close]")!.click();
			await vi.advanceTimersByTimeAsync(200);
			expect(host().textContent).toBe("正在整理结果");
			h.activity({ ...attempt, phase: "reading" });
			h.activity(undefined);
			await vi.advanceTimersByTimeAsync(1000);
			expect(host().hidden).toBe(true);
		} finally {
			h.detach();
			vi.useRealTimers();
		}
	});

	it("rechecks an ongoing phase after chat closes and drops stale presence reads on a suite switch", async () => {
		vi.useFakeTimers();
		const preferencesService = createPreferencesFixture();
		let resolve!: (snapshot: PetPresenceSnapshot) => void;
		const h = harness({ preferencesService, readPresenceSnapshot: () => new Promise(done => { resolve = done; }) });
		try {
			h.activity({ ...attempt, phase: "reading" });
			await vi.advanceTimersByTimeAsync(200);
			resolve(desktopSnapshot({ chatWindowOpen: true }));
			await vi.advanceTimersByTimeAsync(0);
			expect(host().hidden).toBe(true);
			h.setPetVisible(true);
			await vi.advanceTimersByTimeAsync(200);
			resolve(desktopSnapshot());
			await vi.advanceTimersByTimeAsync(0);
			expect(host().dataset.petActivity).toBe("reading");
			h.activity({ ...attempt, phase: "stopping" });
			await vi.advanceTimersByTimeAsync(1);
			preferencesService.publish("suite-b");
			resolve(desktopSnapshot());
			await vi.advanceTimersByTimeAsync(1000);
			expect(host().hidden).toBe(true);
			expect(host().dataset.petActivity).toBeUndefined();
		} finally {
			h.detach();
			vi.useRealTimers();
		}
	});

	it("keeps the whole spoken line accessible and pauses expiry across native hover and keyboard focus", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("matchMedia", () => ({ matches: true }));
		const h = harness();
		try {
			const line = "好呀，👨‍👩‍👧‍👦！";
			await h.receiveChatTurn(reply({ summaryText: line }));
			const open = host().querySelector<HTMLButtonElement>("[data-pet-reply-bubble-open]")!;
			expect(open.getAttribute("aria-label")).toBe(line);
			expect(open.querySelectorAll(".pet-reply-bubble__text > span")).toHaveLength(5);
			await vi.advanceTimersByTimeAsync(300);
			host().setAttribute("data-pet-overlay-hover", "");
			await vi.advanceTimersByTimeAsync(7000);
			expect(host().hidden).toBe(false);
			expect(host().hasAttribute("data-pet-revealing")).toBe(false);
			open.focus();
			host().removeAttribute("data-pet-overlay-hover");
			await vi.advanceTimersByTimeAsync(7000);
			expect(host().hidden).toBe(false);
			open.blur();
			await vi.advanceTimersByTimeAsync(4699);
			expect(host().hidden).toBe(false);
			await vi.advanceTimersByTimeAsync(1);
			expect(host().hidden).toBe(true);
		} finally {
			h.detach();
			vi.unstubAllGlobals();
			vi.useRealTimers();
		}
	});

	it("opens a truncated answer directly and keeps unsuccessful text out of the preview", async () => {
		const h = harness();
		try {
			await h.receiveChatTurn(reply({ summaryText: "长".repeat(140) }));
			const more = host().querySelector<HTMLElement>("[data-pet-reply-bubble-more]")!;
			expect(more.hidden).toBe(false);
			more.click();
			expect(h.openChat).toHaveBeenCalledWith({ suiteId: payload.suiteId, sessionId: payload.sessionId, messageId: payload.assistantMessageId });
			await h.receiveChatTurn(reply({ assistantMessageId: "failure", outcome: "failed", summaryText: "private" }));
			expect(host().textContent).not.toContain("private");
			expect(host().textContent).toContain("重试");
		} finally {
			h.detach();
		}
	});
});

describe("quick speech playback", () => {
	const lines = ["嘘，你看窗台。", "昨天来这儿偷吃面包屑的那只小麻雀，又来啦。", "这回，它还带了个朋友！"];
	const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

	it("starts at placement, speaks at punctuation speed and gives the full last hold after the old deadline", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("matchMedia", () => ({ matches: true }));
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const start = vi.spyOn(lifecycle, "onBubbleShown");
		const end = vi.spyOn(lifecycle, "onBubbleDismissed");
		// ZP-2026-0229: each paragraph's pose is prepared before its bubble is positioned.
		const segment = vi.spyOn(lifecycle, "prepareSpeechSegment");
		const h = harness({ quickReplyExpressionLifecycle: lifecycle });
		try {
			const value = reply({ summaryText: lines.join("\n\n"), settledAt: Date.now() - 4900 });
			const react = vi.fn();
			await h.receiveHosted(value, "quick-input", react);
			await h.receiveHosted(value, "quick-input", react);
			await tick(0);
			expect(react).toHaveBeenCalledOnce();
			expect(start).toHaveBeenCalledOnce();
			expect(bubbleText()).toBe("嘘");
			expect(host().querySelector("button")!.getAttribute("aria-label")).toBe(lines[0]);
			await tick(299);
			expect(bubbleText()).toBe("嘘，");
			await tick(201);
			expect(bubbleText()).toBe(lines[0]);
			await tick(1110 + 130);
			expect(bubbleText()).toBe("昨");
			await tick(1200);
			expect(bubbleText()).toBe(lines[1]);
			await tick(1530 + 130);
			expect(bubbleText()).toBe("这");
			await tick(700 + 2370 + 129);
			expect(bubbleText()).toBe(lines[2]);
			expect(segment.mock.calls.map(([, s]) => s.text)).toEqual(lines);
			expect(segment.mock.calls.map(([, s]) => s.paragraph)).toEqual([0, 1, 2]);
			expect(start).toHaveBeenCalledOnce();
			expect(start.mock.calls[0]?.[1]?.paragraphs.map(paragraph => paragraph.text)).toEqual(lines);
			expect(end).not.toHaveBeenCalled();
			await tick(1);
			expect(host().hidden).toBe(true);
			expect(end).toHaveBeenCalledOnce();
		} finally {
			h.detach();
			vi.useRealTimers();
			vi.unstubAllGlobals();
		}
	});

	it("shows only complete speech from a host prefix and links structured-only replies to the saved message", async () => {
		const h = harness();
		try {
			await h.receiveQuick(reply({ summaryText: "第一批好了。第二批有", replyTruncated: true }));
			expect(bubbleText()).toBe("第一批好了。");
			expect(host().querySelector<HTMLElement>("[data-pet-reply-bubble-more]")!.hidden).toBe(false);
			await h.receiveQuick(reply({ summaryText: "~~~ts\nconst x = 1;\n~~~", assistantMessageId: "code" }));
			expect(bubbleText()).toBe("回复已保存。");
			host().querySelector<HTMLElement>("[data-pet-reply-bubble-more]")!.click();
			expect(h.openChat).toHaveBeenCalledWith(expect.objectContaining({ messageId: "code" }));
		} finally {
			h.detach();
		}
	});

	it.each([3, 5, 15])("reads four whole segments with reduced motion at preference %i", async seconds => {
		vi.useFakeTimers();
		const preferencesService = createPreferencesFixture();
		preferencesService.setReplyBubbleDurationSeconds(seconds);
		const h = harness({ preferencesService });
		try {
			const all = [...lines, "👩🏽‍💻好！"];
			await h.receiveQuick(reply({ summaryText: all.join("\n\n") }));
			preferencesService.setReplyBubbleDurationSeconds(7);
			for (const line of all) {
				expect(bubbleText()).toBe(line);
				const n = Array.from(new Intl.Segmenter().segment(line)).length;
				const hold = line === all[3] ? 1600 + 70 * n : 900 + 30 * n;
				await tick(Math.round(hold * seconds / 5));
			}
			expect(host().hidden).toBe(true);
		} finally {
			h.detach();
			vi.useRealTimers();
		}
	});

	it.each([20, 700, 1650])("holds across simultaneous hover and focus at %i ms, then opens the same message", async ms => {
		vi.useFakeTimers();
		vi.stubGlobal("matchMedia", () => ({ matches: true }));
		const h = harness();
		try {
			await h.receiveQuick(reply({ summaryText: lines.join("\n\n") }));
			const button = host().querySelector("button")!;
			await tick(ms);
			host().dispatchEvent(new Event("pointerenter"));
			button.focus();
			host().dispatchEvent(new Event("pointerleave"));
			await tick(125_000);
			expect(bubbleText()).toBe(lines[0]);
			button.blur();
			await tick((ms < 500 ? 1240 : 1740 - ms) + 1200);
			expect(bubbleText()).toBe(lines[1]);
			button.click();
			expect(h.openChat).toHaveBeenCalledWith({ suiteId: payload.suiteId, sessionId: payload.sessionId, messageId: payload.assistantMessageId });
			await tick(20000);
			expect(host().hidden).toBe(true);
		} finally {
			h.detach();
			vi.useRealTimers();
			vi.unstubAllGlobals();
		}
	});

	it.each(["escape", "close", "accepted", "suite", "hidden", "detach"])("discards every pending segment on %s", async action => {
		vi.useFakeTimers();
		vi.stubGlobal("matchMedia", () => ({ matches: true }));
		const preferencesService = createPreferencesFixture();
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const end = vi.spyOn(lifecycle, "onBubbleDismissed");
		const h = harness({ preferencesService, quickReplyExpressionLifecycle: lifecycle });
		try {
			await h.receiveQuick(reply({ summaryText: lines.join("\n\n") }));
			await tick(action === "accepted" || action === "close" ? 1700 : action === "suite" ? 800 : 25);
			switch (action) {
				case "escape": host().querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); break;
				case "close": host().querySelector<HTMLButtonElement>("[data-pet-reply-bubble-close]")!.click(); break;
				case "accepted": lifecycle.onQuickTurnStarted({ suiteId: "suite-a", sessionId: "session-1", userMessageId: "new" }); break;
				case "suite": preferencesService.publish("suite-b"); preferencesService.publish("suite-a"); break;
				case "hidden": h.setPetVisible(false); h.setPetVisible(true); break;
				case "detach": h.detach(); break;
			}
			await tick(20000);
			expect(end).toHaveBeenCalledOnce();
			expect(h.onBubbleVisibilityChange).toHaveBeenCalledTimes(2);
			expect(h.onBubbleVisibilityChange).toHaveBeenLastCalledWith(null);
			expect(h.openChat).not.toHaveBeenCalled();
		} finally {
			if (action !== "detach") h.detach();
			vi.useRealTimers();
			vi.unstubAllGlobals();
		}
	});
});
