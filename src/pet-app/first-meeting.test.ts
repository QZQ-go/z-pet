import { describe, expect, it, vi } from "vitest";
import type { PetRuntimeMaterialSelection, PetRuntimePlaybackEvent } from "../runtime/pet-runtime-contract";
import type { FirstMeetingRequest } from "../shell/pet-quick-input-window";
import { createPetFirstMeeting, type FirstMeetingStage } from "./first-meeting";
import type { FirstMeetingLine } from "./first-meeting-bubble";

const suiteId = "default-suite";

function pat(playbackId = 1, part: "head" | "body" = "head") {
	const selection: PetRuntimeMaterialSelection = {
		source: part === "head" ? "pet-click.head" : "pet-click.body", userTouch: true,
		suiteId, actionGroupId: part, materialId: "still", kind: "static", reason: "unbound",
	};
	const event = { playbackId, selection, revision: "1" };
	const started: PetRuntimePlaybackEvent = { ...event, type: "started" };
	const repeat: PetRuntimePlaybackEvent = { ...event, type: "touch-repeat" };
	const visible: PetRuntimePlaybackEvent = { ...event, type: "visible", presentation: "static" };
	const finished: PetRuntimePlaybackEvent = { ...event, type: "finished", outcome: "completed" };
	return { started, repeat, visible, finished };
}

function mount(early?: PetRuntimePlaybackEvent[]) {
	const stage = {
		prepare: vi.fn(async () => true),
		idle: vi.fn(() => true),
		expression: vi.fn<FirstMeetingStage["expression"]>(name => ({
			actionGroupId: name, actionToken: name === "happy" ? "expression-happy" : "feedback-shy",
		})),
		dispatch: vi.fn<FirstMeetingStage["dispatch"]>(),
		setMode: vi.fn<FirstMeetingStage["setMode"]>(),
	};
	const open = vi.fn<(request: FirstMeetingRequest) => Promise<void>>().mockResolvedValue(undefined);
	const cancel = vi.fn<typeof open>().mockResolvedValue(undefined);
	const checkInputs = vi.fn();
	let current: FirstMeetingLine | undefined;
	const meeting = createPetFirstMeeting({
		stage, open, cancel, checkInputs,
		present(line) {
			expect(current).toBeUndefined();
			current = line;
			return () => { current = undefined; };
		},
	});
	meeting.start(suiteId, early);
	return { meeting, stage, open, cancel, checkInputs, line: () => current };
}

async function openAfterPat() {
	const { started, visible, finished } = pat();
	const view = mount([started, visible]);
	view.line()!.onRevealed!();
	view.line()!.onEnd();
	expect(view.line()).toBeUndefined();
	view.meeting.handle(finished);
	view.meeting.onIdle();
	expect(view.line()?.text).toContain("小键盘");
	await view.meeting.openQuickInput();
	return { ...view, request: view.open.mock.calls[0][0] };
}

describe("小 Z 的初次见面", () => {
	it("allows a real pat during the greeting or head invitation and hands off to keyboard-only interaction", () => {
		const { meeting, stage, line } = mount();
		const greeting = stage.dispatch.mock.calls[0][0];
		expect(stage.setMode).toHaveBeenLastCalledWith("head");
		expect(greeting).toMatchObject({ type: "begin-speech-playback", allowPetClicks: true, allowQuickActions: false });
		line()!.onEnd();
		expect(stage.dispatch).toHaveBeenLastCalledWith(greeting);
		const { started, visible, finished } = pat();
		meeting.handle(started);
		meeting.handle(visible);
		meeting.handle(finished);
		line()!.onEnd();
		expect(stage.dispatch).toHaveBeenLastCalledWith({ ...greeting, allowPetClicks: false, allowQuickActions: true });
		expect(stage.setMode).toHaveBeenLastCalledWith("keyboard");
	});

	it.each(["preparing", "speaking", "reading"])("finishes the head-pat line before a single repeat while %s", async when => {
		const { started, repeat, visible, finished } = pat();
		const { meeting, line, open } = mount(when === "preparing" ? [started, repeat] : [started]);
		expect(line()).toBeUndefined();
		meeting.handle({ ...visible, presentation: "clip", durationMs: 2_500 });
		const patLine = line()!;
		expect(patLine.text).toBe("最喜欢主人摸头啦～");
		if (when === "speaking") meeting.handle(repeat);
		expect(line()).toBe(patLine);
		patLine.onRevealed!();
		if (when === "reading") meeting.handle(repeat);
		expect(line()).toBe(patLine);
		meeting.handle(finished);
		meeting.onIdle();
		patLine.onEnd();
		expect(line()?.text).toContain("说好只摸一下");
		line()!.onEnd();
		expect(line()?.text).toContain("小键盘");
		await meeting.openQuickInput();
		expect(open).toHaveBeenCalledWith(expect.objectContaining({ ribbon: true }));
	});

	it("can add one response after the first line ends while the clip is still playing", () => {
		const { meeting, line } = mount();
		const { started, repeat, visible, finished } = pat();
		meeting.handle(started);
		meeting.handle(visible);
		meeting.handle(pat(2).repeat);
		meeting.handle(pat(1, "body").repeat);
		line()!.onEnd();
		expect(line()).toBeUndefined();
		meeting.handle(repeat);
		const response = line();
		expect(response?.text).toContain("说好只摸一下");
		meeting.handle(repeat);
		expect(line()).toBe(response);
		response!.onEnd();
		meeting.handle(repeat);
		expect(line()).toBeUndefined();
		meeting.handle(finished);
		meeting.onIdle();
		expect(line()?.text).toContain("小键盘");
	});

	it("keeps a short pose's pending head-pat sentence intact when a second pose starts", () => {
		const first = pat();
		const { meeting, line } = mount([first.started, first.visible, first.finished]);
		const patLine = line()!;
		const second = pat(2);
		meeting.handle(second.started);
		meeting.handle(second.visible);
		expect(line()).toBe(patLine);
		patLine.onEnd();
		expect(line()?.text).toContain("说好只摸一下");
	});

	it("discards repeats when the head pose fails before the first frame", () => {
		const first = pat();
		const { meeting, line } = mount([first.started, first.repeat]);
		meeting.handle({ ...first.finished, outcome: "failed" });
		meeting.onIdle();
		expect(line()?.text).toContain("点点我的头");
		const second = pat(2);
		meeting.handle(second.started);
		meeting.handle(second.visible);
		meeting.handle(second.finished);
		line()!.onEnd();
		expect(line()?.text).toContain("小键盘");
	});

	it("discards an unread head-pat line and its repeat when dragging takes over", async () => {
		const { started, visible, repeat } = pat();
		const { meeting, line, open } = mount([started, visible, repeat]);
		const displaced = line()!;
		meeting.onDragChange(true);
		meeting.onDragChange(false);
		displaced.onRevealed!();
		displaced.onEnd();
		expect(line()?.text).toContain("小键盘");
		await meeting.openQuickInput();
		expect(open).toHaveBeenCalledWith(expect.objectContaining({ ribbon: false }));
	});

	it("waits for the accepted touch, its visible frame, the full sentence and the return flip", async () => {
		const { meeting, stage, open, line } = mount();
		const { started, visible, finished } = pat();
		expect(line()?.text).toContain("我是小 Z");
		line()!.onEnd();
		meeting.handle({ ...started, selection: { ...started.selection, userTouch: undefined } });
		meeting.handle({ ...started, selection: { ...started.selection, suiteId: "other" } });
		meeting.handle(visible);
		expect(line()?.text).toContain("点点我的头");
		stage.idle.mockReturnValue(false);
		meeting.handle(started);
		meeting.handle(pat(2).visible);
		expect(line()).toBeUndefined();
		meeting.handle(visible);
		expect(line()?.text).toBe("最喜欢主人摸头啦～");
		meeting.handle(finished);
		meeting.onIdle();
		line()!.onRevealed!();
		line()!.onEnd();
		await meeting.openQuickInput();
		expect(open).not.toHaveBeenCalled();
		stage.idle.mockReturnValue(true);
		meeting.onIdle();
		expect(stage.setMode).toHaveBeenLastCalledWith("keyboard");
		await meeting.openQuickInput();
		expect(open).toHaveBeenCalledExactlyOnceWith({ suiteId, ribbon: true, requestId: expect.any(String) });
	});

	it("resumes after an early body touch and a drag without counting the suppressed click", () => {
		const body = pat(1, "body");
		const { line, meeting, stage } = mount([body.started, body.visible, body.finished]);
		expect(stage.expression).not.toHaveBeenCalled();
		expect(line()?.text).toContain("点点我的头");
		meeting.onDragChange(true);
		meeting.handle(pat(2).started);
		expect(line()).toBeUndefined();
		meeting.onDragChange(false);
		expect(line()?.text).toContain("点点我的头");
	});

	it("allows one repeat even when interrupted and keeps the head-pat choice locked", async () => {
		const first = pat();
		const { line, meeting, open } = mount([first.started, first.visible]);
		expect(line()?.text).toBe("最喜欢主人摸头啦～");
		const second = pat(2);
		meeting.handle(second.started);
		meeting.handle(second.visible);
		meeting.handle(first.finished);
		expect(line()?.text).toContain("说好只摸一下");
		const third = pat(3);
		meeting.handle(third.started);
		meeting.handle(third.visible);
		expect(line()).toBeUndefined();
		meeting.handle(third.finished);
		meeting.onIdle();
		await meeting.openQuickInput();
		const [request] = open.mock.calls[0];
		expect(request.ribbon).toBe(false);
		meeting.received({ ...request, choice: "ribbon" });
		expect(meeting.active).toBe(false);
	});

	it.each([
		["hello", "听见啦！我就在你桌上喵～", "happy"],
		["together", "嗯！今天就由我陪着你啦。", "happy"],
		["ribbon", "嗯！这次可以多摸几下喵～", "shy"],
	] as const)("replies to %s only after a matching close and an unoccupied check", async (choice, text, expression) => {
		const { meeting, request, stage, line, checkInputs } = await openAfterPat();
		meeting.inputsChecked(false, true);
		meeting.received({ ...request, choice, suiteId: "other" });
		meeting.received({ ...request, choice, requestId: "obsolete" });
		expect(checkInputs).not.toHaveBeenCalled();
		meeting.received({ ...request, choice });
		meeting.received({ ...request, choice });
		expect(checkInputs).toHaveBeenCalledOnce();
		expect(line()).toBeUndefined();
		meeting.inputsChecked(false, false);
		meeting.inputsChecked(false, false);
		expect(line()?.text).toBe(text);
		expect(stage.setMode).toHaveBeenLastCalledWith("input");
		expect(stage.expression).toHaveBeenCalledExactlyOnceWith(expression);
		line()!.onEnd();
		expect(stage.setMode).toHaveBeenLastCalledWith("menu");
		expect(line()?.text).toMatch(/右键.*菜单/);
		meeting.onMenuOpening();
		expect(line()).toBeUndefined();
		expect(meeting.active).toBe(true);
		meeting.onMenuReady();
		expect(meeting.active).toBe(false);
		expect(stage.setMode).toHaveBeenLastCalledWith("off");
	});

	it("retries an early menu on positioning failure and discards a late answer", async () => {
		const { meeting, request, cancel, checkInputs, line } = await openAfterPat();
		meeting.onMenuOpening();
		expect(cancel).toHaveBeenCalledExactlyOnceWith(request);
		meeting.received({ ...request, choice: "hello" });
		expect(checkInputs).not.toHaveBeenCalled();
		meeting.onMenuFailed();
		expect(line()?.text).toMatch(/没打开.*右键/);
		meeting.onMenuReady();
		expect(meeting.active).toBe(true);
		line()!.onDismiss();
		meeting.onMenuFailed();
		expect(line()).toBeUndefined();
		expect(meeting.active).toBe(false);
	});

	it("offers a retry after an opening failure and lets a new ordinary input take over", async () => {
		const { started, visible } = pat();
		const { meeting, open, line } = mount([started, visible]);
		meeting.onDragChange(true);
		meeting.onDragChange(false);
		open.mockRejectedValueOnce(new Error("open failed"));
		await meeting.openQuickInput();
		expect(line()?.text).toContain("再点一下");
		await meeting.openQuickInput();
		const [[old], [request]] = open.mock.calls;
		expect(request.requestId).not.toBe(old.requestId);
		meeting.received({ ...request, choice: "together" });
		meeting.inputsChecked(false, true);
		meeting.inputsChecked(false, false);
		expect(line()).toBeUndefined();
		expect(meeting.active).toBe(false);
	});
});
