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
	const visible: PetRuntimePlaybackEvent = { ...event, type: "visible", presentation: "static" };
	const finished: PetRuntimePlaybackEvent = { ...event, type: "finished", outcome: "completed" };
	return { started, visible, finished };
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
		expect(line()?.text).toContain("发带");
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

	it("allows one repeat even when interrupted and keeps the ribbon choice locked", async () => {
		const first = pat();
		const { line, meeting, open } = mount([first.started, first.visible]);
		expect(line()?.text).toContain("发带");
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
		["ribbon", "哼……那就先歪着吧。", "shy"],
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
		expect(stage.expression).toHaveBeenCalledExactlyOnceWith(expression);
		line()!.onEnd();
		expect(line()?.text).toContain("右键");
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
		expect(line()?.text).toContain("右键");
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
