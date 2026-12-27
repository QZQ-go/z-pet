import { describe, expect, it, vi } from "vitest";
import type { PetDesktopReplyBubble, PetDesktopReplyBubblePayload } from "../chat/pet-desktop-reply-bubble";
import { extractSpeechParagraphs } from "../chat/quick-reply-speech";
import {
	createPetQuickReplyExpressionLifecycle,
	type PetQuickReplyExpressionDispatchOutcome,
	type PetQuickReplyPoseRequest,
} from "./quick-reply-expression-lifecycle";

function settled(userMessageId: string, overrides: Partial<PetDesktopReplyBubblePayload> = {}): PetDesktopReplyBubblePayload {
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

function action(userMessageId: string, source: "assistant-emoji" | "llm-tool-call" = "assistant-emoji"): unknown {
	return {
		type: "pet-action-suggested",
		conversationId: "session-a",
		messageId: userMessageId,
		intent: {
			schemaVersion: 1,
			conversationId: "session-a",
			suiteId: "suite-a",
			source,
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

const speech = (text: string) => extractSpeechParagraphs(text);
const segment = (paragraph: number, index: number, last: boolean) => ({ index, paragraph, text: `p${paragraph}`, last });

describe("quick reply expression lifecycle", () => {
	it("canOfferBubble gates on the latest started turn and finished identities", () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		expect(lifecycle.canOfferBubble(settled("a"))).toBe(true);
		lifecycle.onQuickTurnStarted({ suiteId: "suite-a", sessionId: "session-a", userMessageId: "a" });
		expect(lifecycle.canOfferBubble(settled("b"))).toBe(false);
		expect(lifecycle.canOfferBubble(settled("a"))).toBe(true);
		lifecycle.onBubbleShown(bubble("a", { outcome: "failed" }));
		expect(lifecycle.canOfferBubble(settled("a"))).toBe(false);
	});

	it("ZP-2026-0229: applies one pose per paragraph, keeps it across a split paragraph and returns to it after an emotion", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.5 });
		const presented: PetQuickReplyPoseRequest[] = [];
		const stopped: string[] = [];
		const talk = { actionToken: "expression" as const, actionGroupId: "talk", materialIds: ["m1", "m2"] };
		lifecycle.bindSpeechPoses({
			read: () => ({ candidates: [talk], frequency: "reply" }),
			present: async (_identity, request, lease) => {
				presented.push(request);
				return dispatchOutcome(lease, stopped);
			},
		});
		const reply = bubble("a");
		const plan = speech("看窗台。\n\n小麻雀 😂 又来啦，还带了个朋友，一起吃面包屑。\n\n它走了。");
		lifecycle.onBubbleShown(reply, plan);

		await lifecycle.prepareSpeechSegment(reply, segment(0, 0, false));
		await lifecycle.prepareSpeechSegment(reply, segment(1, 1, false));
		await lifecycle.prepareSpeechSegment(reply, segment(1, 2, false));
		await lifecycle.prepareSpeechSegment(reply, segment(2, 3, true));
		expect(presented.map((request) => request.kind === "emotion" ? request.actionToken : request.materialId)).toEqual(["m1", "expression-happy", "m1"]);
		// The emotion replaced the speaking pose only once accepted; the previous pose was then stopped.
		expect(stopped).toHaveLength(2);
		lifecycle.onBubbleDismissed(reply);
		expect(stopped).toHaveLength(3);
	});

	it("ZP-2026-0229: falls back from a refused emotion to the speaking pose, then to idle when nothing is available", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.5 });
		const presented: PetQuickReplyPoseRequest[] = [];
		const stopped: string[] = [];
		lifecycle.bindSpeechPoses({
			read: () => ({ candidates: [{ actionToken: "expression", actionGroupId: "talk", materialIds: [] }], frequency: "reply" }),
			present: async (_identity, request, lease) => {
				presented.push(request);
				return request.kind === "emotion" ? { accepted: false, async stop() {} } : dispatchOutcome(lease, stopped);
			},
		});
		const reply = bubble("a");
		lifecycle.onBubbleShown(reply, speech("难过 😢。\n\n平静。"));
		await lifecycle.prepareSpeechSegment(reply, segment(0, 0, false));
		expect(presented.map((request) => request.kind)).toEqual(["emotion", "speech"]);
		await lifecycle.prepareSpeechSegment(reply, segment(1, 1, true));
		expect(presented).toHaveLength(2);

		const bare = createPetQuickReplyExpressionLifecycle();
		const seen: PetQuickReplyPoseRequest[] = [];
		bare.bindSpeechPoses({ read: () => ({ candidates: [], frequency: "reply" }), present: async (_i, request) => { seen.push(request); return { accepted: false, async stop() {} }; } });
		const reply2 = bubble("b");
		bare.onBubbleShown(reply2, speech("开心 😊。"));
		await bare.prepareSpeechSegment(reply2, segment(0, 0, true));
		expect(seen.map((request) => request.kind)).toEqual(["emotion"]);
	});

	it("ZP-2026-0229: re-draws per paragraph only when the suite asks for it, and keeps a pinned material after an emotion", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.5 });
		const played: string[] = [];
		lifecycle.bindSpeechPoses({
			read: () => ({
				candidates: [
					{ actionToken: "expression", actionGroupId: "talk-a", materialIds: [] },
					{ actionToken: "expression", actionGroupId: "talk-b", materialIds: [] },
				],
				frequency: "paragraph",
			}),
			present: async (_identity, request) => {
				if (request.kind === "speech") played.push(request.actionGroupId);
				return { accepted: true, target: { actionToken: "expression" }, async stop() {} };
			},
		});
		const reply = bubble("a");
		lifecycle.onBubbleShown(reply, speech("一。\n\n二。\n\n三。"));
		await lifecycle.prepareSpeechSegment(reply, segment(0, 0, false));
		await lifecycle.prepareSpeechSegment(reply, segment(1, 1, false));
		await lifecycle.prepareSpeechSegment(reply, segment(2, 2, true));
		expect(played.length).toBe(3);
		expect(new Set(played).size).toBeGreaterThan(1);
	});

	it("ZP-2026-0229: occupies the pet for the whole reply and releases on dismissal, new turn, suite change and dispose", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.5 });
		const holds: string[] = [];
		lifecycle.bindSpeechPoses({ read: () => undefined, present: async () => ({ accepted: false, async stop() {} }) });
		lifecycle.bindSpeechOccupancy(async (identity) => {
			holds.push(`begin ${identity.userMessageId}`);
			return async () => { holds.push(`end ${identity.userMessageId}`); };
		});
		// The surface dismisses the active bubble when a new quick turn is accepted.
		let active: PetDesktopReplyBubble | undefined;
		lifecycle.bindBubbleDismiss(() => { if (active) lifecycle.onBubbleDismissed(active); });
		const show = (reply: PetDesktopReplyBubble, text: string) => { active = reply; lifecycle.onBubbleShown(reply, speech(text)); };
		const reply = bubble("a");
		show(reply, "一。\n\n二。");
		await lifecycle.prepareSpeechSegment(reply, segment(0, 0, false));
		await lifecycle.prepareSpeechSegment(reply, segment(1, 1, true));
		expect(holds).toEqual(["begin a"]);
		lifecycle.onBubbleDismissed(reply);
		expect(holds).toEqual(["begin a", "end a"]);

		const reply2 = bubble("b");
		show(reply2, "好。");
		await lifecycle.prepareSpeechSegment(reply2, segment(0, 0, true));
		lifecycle.onQuickTurnStarted({ suiteId: "suite-a", sessionId: "session-a", userMessageId: "c" });
		expect(holds).toEqual(["begin a", "end a", "begin b", "end b"]);

		const reply3 = bubble("c");
		show(reply3, "好。");
		await lifecycle.prepareSpeechSegment(reply3, segment(0, 0, true));
		lifecycle.onSuiteChanged("suite-b");
		expect(holds[holds.length - 1]).toBe("end c");

		const reply4 = bubble("d");
		lifecycle.onBubbleShown(reply4, speech("好。"));
		await lifecycle.prepareSpeechSegment(reply4, segment(0, 0, true));
		lifecycle.dispose();
		expect(holds[holds.length - 1]).toBe("end d");
	});

	it("a whole-reply emoji suggestion is superseded by the paragraph scan, while a structured one is consumed at the final paragraph", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.5 });
		const presented: PetQuickReplyPoseRequest[] = [];
		const adapter: string[] = [];
		lifecycle.bindSpeechPoses({
			read: () => ({ candidates: [{ actionToken: "expression", actionGroupId: "talk", materialIds: [] }], frequency: "reply" }),
			present: async (_identity, request, lease) => { presented.push(request); return dispatchOutcome(lease, []); },
		});
		const reply = bubble("a");
		lifecycle.onBubbleShown(reply, speech("一。\n\n二 😊。"));
		lifecycle.onActionSuggested(action("a"), async (_event, lease) => { adapter.push(lease); return dispatchOutcome(lease, []); });
		await lifecycle.prepareSpeechSegment(reply, segment(0, 0, false));
		await lifecycle.prepareSpeechSegment(reply, segment(1, 1, true));
		expect(adapter).toEqual([]);
		expect(presented.map((request) => request.kind === "emotion" ? request.actionToken : request.kind)).toEqual(["speech", "expression-happy"]);

		const structured = createPetQuickReplyExpressionLifecycle({ random: () => 0.5 });
		const shown: PetQuickReplyPoseRequest[] = [];
		structured.bindSpeechPoses({ read: () => ({ candidates: [], frequency: "reply" }), present: async (_i, request) => { shown.push(request); return { accepted: false, async stop() {} }; } });
		const reply2 = bubble("b");
		structured.onBubbleShown(reply2, speech("一。\n\n二。"));
		structured.onActionSuggested(action("b", "llm-tool-call"), async (_event, lease) => { adapter.push(lease); return dispatchOutcome(lease, []); });
		await structured.prepareSpeechSegment(reply2, segment(0, 0, false));
		expect(adapter).toEqual([]);
		await structured.prepareSpeechSegment(reply2, segment(1, 1, true));
		expect(adapter).toHaveLength(1);
		expect(shown).toEqual([]);
	});

	it("a late acknowledgement after a new turn cannot stop the new pose and the pet is released once", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.5 });
		const stops: string[] = [];
		let resolveFirst!: (outcome: PetQuickReplyExpressionDispatchOutcome) => void;
		let calls = 0;
		lifecycle.bindSpeechPoses({
			read: () => ({ candidates: [{ actionToken: "expression", actionGroupId: "talk", materialIds: [] }], frequency: "reply" }),
			present: async (_identity, _request, lease) => {
				calls += 1;
				if (calls === 1) return new Promise<PetQuickReplyExpressionDispatchOutcome>((resolve) => { resolveFirst = resolve; });
				return dispatchOutcome(lease, stops);
			},
		});
		const holds: string[] = [];
		lifecycle.bindSpeechOccupancy(async () => async () => { holds.push("end"); });
		const reply = bubble("a");
		lifecycle.onBubbleShown(reply, speech("一。"));
		const first = lifecycle.prepareSpeechSegment(reply, segment(0, 0, true));
		await new Promise<void>((resolve) => setTimeout(resolve, 0));
		lifecycle.onQuickTurnStarted({ suiteId: "suite-a", sessionId: "session-a", userMessageId: "b" });
		resolveFirst(dispatchOutcome("late", stops));
		await first;
		const reply2 = bubble("b");
		lifecycle.onBubbleShown(reply2, speech("二。"));
		await lifecycle.prepareSpeechSegment(reply2, segment(0, 0, true));
		expect(stops).toEqual(["late"]);
		lifecycle.onBubbleDismissed(reply2);
		expect(stops).toEqual(["late", expect.any(String)]);
		// The interrupted reply and the new reply each release their own occupancy.
		expect(holds).toEqual(["end", "end"]);
	});

	it("chooses only the structured action for a one-paragraph reply when offered immediately after the bubble", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const pose = vi.fn(async () => dispatchOutcome("local", []));
		lifecycle.bindSpeechPoses({ read: () => undefined, present: pose });
		const reply = bubble("one");
		lifecycle.onBubbleShown(reply, speech("收到 😢。"));
		const prepared = lifecycle.prepareSpeechSegment(reply, segment(0, 0, true));
		const structured = vi.fn(async () => dispatchOutcome("structured", []));
		lifecycle.onActionSuggested(action("one", "llm-tool-call"), structured);
		await prepared;
		expect(structured).toHaveBeenCalledOnce();
		expect(pose).not.toHaveBeenCalled();
		lifecycle.dispose();
	});

	it("draws only for ordinary paragraphs even when an expression spans three bubbles", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.9 });
		const played: Array<string | undefined> = [];
		lifecycle.bindSpeechPoses({
			read: () => ({
				candidates: [{ actionToken: "expression", actionGroupId: "talk", materialIds: ["A", "B", "C"] }],
				frequency: "paragraph",
			}),
			present: async (_identity, request, lease) => {
				played.push(request.kind === "speech" ? request.materialId : request.actionToken);
				return dispatchOutcome(lease, []);
			},
		});
		const reply = bubble("a");
		lifecycle.onBubbleShown(reply, speech("昨天。\n\n它说了很长一段。\n同段继续。\n一句告别 😢。\n\n明天。"));
		for (const [index, paragraph] of [0, 1, 1, 1, 2].entries()) {
			await lifecycle.prepareSpeechSegment(reply, segment(paragraph, index, paragraph === 2));
		}
		expect(played).toEqual(["A", "expression-crying", "B"]);
		lifecycle.dispose();
	});

	it.each(["refused", "failed", "accepted"])("ignores a timed-out %s pose after a newer paragraph was accepted", async result => {
		vi.useFakeTimers();
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		try {
			let answer!: () => void;
			const stopped: string[] = [];
			const played: string[] = [];
			lifecycle.bindSpeechPoses({
				read: () => ({ candidates: [{ actionToken: "expression", actionGroupId: "talk", materialIds: [] }], frequency: "reply" }),
				present: async (_identity, request) => {
					played.push(request.actionToken);
					if (request.actionToken === "expression-crying") {
						return new Promise<PetQuickReplyExpressionDispatchOutcome>((resolve, reject) => {
							answer = () => {
								if (result === "failed") reject(new Error("disconnected"));
								else if (result === "refused") resolve({ accepted: false, async stop() {} });
								else resolve(dispatchOutcome("old", stopped));
							};
						});
					}
					return dispatchOutcome("new", stopped);
				},
			});
			const reply = bubble("a");
			lifecycle.onBubbleShown(reply, speech("😢\n\n😊\n\n😊"));
			const first = lifecycle.prepareSpeechSegment(reply, segment(0, 0, false));
			await vi.advanceTimersByTimeAsync(1_500);
			await first;
			await lifecycle.prepareSpeechSegment(reply, segment(1, 1, false));
			answer();
			await vi.advanceTimersByTimeAsync(0);
			await lifecycle.prepareSpeechSegment(reply, segment(2, 2, true));
			expect(played).toEqual(["expression-crying", "expression-happy"]);
			lifecycle.onBubbleDismissed(reply);
			expect(stopped).toEqual(result === "accepted" ? ["old", "new"] : ["new"]);
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			lifecycle.dispose();
			vi.useRealTimers();
		}
	});

	it("cancels the deadline on dismissal while waiting for a pose with no acknowledgement", async () => {
		vi.useFakeTimers();
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		try {
			const release = vi.fn(async () => {});
			lifecycle.bindSpeechOccupancy(async () => release);
			lifecycle.bindSpeechPoses({
				read: () => undefined,
				present: () => new Promise(() => {}),
			});
			const reply = bubble("a");
			lifecycle.onBubbleShown(reply, speech("好 😊。"));
			const wait = lifecycle.prepareSpeechSegment(reply, segment(0, 0, true));
			await vi.advanceTimersByTimeAsync(0);
			lifecycle.onBubbleDismissed(reply);
			expect(vi.getTimerCount()).toBe(0);
			await wait;
			expect(release).toHaveBeenCalledOnce();
		} finally {
			lifecycle.dispose();
			vi.useRealTimers();
		}
	});

	it("single preview bubbles still show the whole-reply expression at once", async () => {
		const lifecycle = createPetQuickReplyExpressionLifecycle();
		const stopped: string[] = [];
		const reply = bubble("a", { speech: undefined, summary: "好了。", replyPreview: "好了。" } as Partial<PetDesktopReplyBubble>);
		lifecycle.onBubbleShown(reply);
		lifecycle.onActionSuggested(action("a"), async (_event, lease) => dispatchOutcome(lease, stopped));
		await vi.waitFor(() => expect(stopped).toHaveLength(0));
		lifecycle.onBubbleDismissed(reply);
		await vi.waitFor(() => expect(stopped).toHaveLength(1));
	});
});
