import type { PetRuntime } from "../runtime/pet-runtime";
import type { PetRuntimePlaybackEvent, PetRuntimeTriggerBindingTarget } from "../runtime/pet-runtime-contract";
import type { FirstMeetingRequest, FirstMeetingResult } from "../shell/pet-quick-input-window";
import type { FirstMeetingMode } from "./control-surface";
import type { FirstMeetingLine } from "./first-meeting-bubble";

const invitations = {
	head: "点点我的头吧。初次见面，只许摸一下哦！",
	keyboard: "想找我说话呀？鼠标在我身上停一会儿，点旁边的小键盘就好啦～",
	menu: "还有哦，右键点我，给你看个小把戏～",
};
const responses = {
	hello: "听见啦！我就在你桌上喵～",
	together: "嗯！今天就由我陪着你啦。",
	ribbon: "哼……那就先歪着吧。",
};
type Invitation = keyof typeof invitations;
type Phase = Invitation | "greeting" | "touch" | "input" | "reply" | "opening" | "off";

export interface FirstMeetingStage {
	prepare(): Promise<boolean>;
	setMode(mode: FirstMeetingMode): void;
	dispatch: PetRuntime["dispatch"];
	expression(name: "happy" | "shy"): PetRuntimeTriggerBindingTarget | null;
	idle(): boolean;
}

interface Options {
	stage: FirstMeetingStage;
	present(line: FirstMeetingLine): () => void;
	open(request: FirstMeetingRequest): Promise<void>;
	cancel(request: FirstMeetingRequest): Promise<void>;
	checkInputs(): void;
}

/** One in-memory performance. Only a trusted, accepted click can own the head-pat cue. */
export function createPetFirstMeeting({ stage, present, open, cancel, checkInputs }: Options) {
	let phase: Phase = "off";
	let suiteId: string;
	let playbackId: string;
	let pose: PetRuntimeTriggerBindingTarget | null;
	let removeLine: (() => void) | undefined;
	let pending: Invitation | undefined;
	let dragging = false;
	let sawRibbon = false;
	let headPats = 0;
	let touch: { id: number; visible: boolean; repeated: boolean } | undefined;
	let request: FirstMeetingRequest | undefined;
	let answer: FirstMeetingResult["choice"] = null;

	function clearLine() {
		removeLine?.();
		removeLine = undefined;
	}

	function releasePose() {
		if (!pose) return;
		const target = pose;
		pose = null;
		void stage.dispatch({ type: "stop-action-group", ...target, presenceLeaseId: playbackId });
	}

	function resetScene() {
		clearLine();
		touch = undefined;
		pending = undefined;
		answer = null;
		if (request) void cancel(request).catch(() => {});
		request = undefined;
		releasePose();
	}

	function finish() {
		if (phase === "off") return;
		phase = "off";
		resetScene();
		stage.setMode("off");
		void stage.dispatch({ type: "end-speech-playback", playbackId });
	}

	function setKeyboard(enabled: boolean) {
		void stage.dispatch({
			type: "begin-speech-playback", playbackId, allowQuickActions: enabled,
			allowPetClicks: phase === "greeting" || phase === "head",
		});
		stage.setMode(enabled ? "keyboard" : "quiet");
	}

	function invite(next: Invitation, text = invitations[next]) {
		phase = next;
		pending = undefined;
		setKeyboard(next === "keyboard");
		removeLine = present({ text, invitation: true, onDismiss: finish, onEnd: finish });
	}

	function onIdle() {
		if (!pending || dragging || touch || removeLine || !stage.idle()) return;
		invite(pending);
	}

	function speak(text: string, expression: "happy" | "shy", next: Invitation) {
		pose = stage.expression(expression);
		if (pose) void stage.dispatch({ type: "play-action-group", ...pose, presenceLeaseId: playbackId });
		removeLine = present({
			text, onDismiss: finish,
			onEnd() {
				clearLine();
				pending = next;
				releasePose();
				onIdle();
			},
		});
	}

	function start(id: string, earlyTouch: PetRuntimePlaybackEvent[] = []) {
		finish();
		phase = "greeting";
		suiteId = id;
		playbackId = crypto.randomUUID();
		dragging = false;
		sawRibbon = false;
		headPats = 0;
		setKeyboard(false);
		for (const event of earlyTouch) handle(event);
		if (phase === "greeting") speak("喵～你好呀！我是小 Z，以后就陪你啦！", "happy", "head");
		else onIdle();
	}

	function speakPat(repeated: boolean) {
		let active = true;
		const release = present({
			text: repeated ? "说好只摸一下的嘛……" : "轻一点点喵，发带要歪啦～",
			onDismiss: finish,
			onRevealed() { if (active && !repeated) sawRibbon = true; },
			onEnd() {
				if (!active) return;
				clearLine();
				// The first sentence keeps its full reveal and reading time even
				// when the pose has already ended. Follow it at most once.
				if (!repeated && headPats > 1) speakPat(true);
				else onIdle();
			},
		});
		removeLine = () => {
			active = false;
			release();
		};
	}

	function countPat() {
		if (headPats >= 2) return;
		headPats++;
		if (!removeLine) speakPat(headPats === 2);
	}

	function handle(event: PetRuntimePlaybackEvent) {
		if (dragging || (phase !== "greeting" && phase !== "head" && phase !== "touch")) return;
		const { selection, playbackId: id } = event;
		if (!selection.userTouch || selection.suiteId !== suiteId) return;
		if (selection.source !== "pet-click.head" && selection.source !== "pet-click.body") return;
		if (event.type === "started") {
			// Another accepted action can start after a completed pose while
			// the last sentence is still being read.
			if (phase !== "touch" || touch) clearLine();
			// The accepted click has already displaced the greeting pose. Never
			// dispatch another action from inside the runtime's selection callback.
			pose = null;
			if (selection.source === "pet-click.body") {
				phase = headPats ? "touch" : "head";
				touch = undefined;
				pending = headPats ? "keyboard" : "head";
				return;
			}
			phase = "touch";
			pending = "keyboard";
			touch = { id, visible: false, repeated: false };
			return;
		}
		if (!touch || id !== touch.id || selection.source !== "pet-click.head") return;
		if (event.type === "touch-repeat") {
			if (touch.visible) countPat();
			else touch.repeated = true;
		}
		if (event.type === "visible" && !touch.visible) {
			touch.visible = true;
			countPat();
			if (touch.repeated) countPat();
		}
		if (event.type === "finished") {
			if (!headPats) pending = "head";
			if (event.outcome !== "completed") clearLine();
			touch = undefined;
			// The runtime returns to idle *after* emitting finished. Its rendered
			// idle face, or the later end of the line, releases the invitation.
		}
	}

	async function openQuickInput() {
		if (phase !== "keyboard" || dragging) return;
		phase = "input";
		clearLine();
		setKeyboard(false);
		const current = { requestId: crypto.randomUUID(), suiteId, ribbon: sawRibbon };
		request = current;
		try {
			await open(current);
		} catch {
			if (request !== current) return;
			request = undefined;
			invite("keyboard", "小键盘没打开，再点一下试试吧～");
		}
	}

	function received(result: FirstMeetingResult) {
		if (!request || result.requestId !== request.requestId || result.suiteId !== suiteId) return;
		request = undefined;
		if (!result.choice || !Object.prototype.hasOwnProperty.call(responses, result.choice) || (result.choice === "ribbon" && !sawRibbon)) {
			finish();
			return;
		}
		answer = result.choice;
		checkInputs();
	}

	function inputsChecked(chat: boolean, quick: boolean) {
		if (phase === "off" || phase === "opening") return;
		if (chat || (quick && !request)) return finish();
		if (!answer || dragging) return;
		phase = "reply";
		const choice = answer;
		answer = null;
		speak(responses[choice], choice === "ribbon" ? "shy" : "happy", "menu");
	}

	function onDragChange(active: boolean) {
		if (phase === "off" || phase === "opening" || dragging === active) return;
		dragging = active;
		if (phase === "input") {
			if (!active && answer) checkInputs();
			return;
		}
		if (!active) return onIdle();
		clearLine();
		touch = undefined;
		pose = null;
		if (phase === "reply" || phase === "menu") pending = "menu";
		else if (phase === "keyboard" || headPats) pending = "keyboard";
		else pending = "head";
	}

	return {
		get active() { return phase !== "off"; },
		start, handle, onIdle, received, inputsChecked, openQuickInput, onDragChange,
		onDismiss: finish,
		onMenuOpening() {
			if (phase === "off") return;
			phase = "opening";
			resetScene();
			setKeyboard(false);
		},
		onMenuReady: finish,
		onMenuFailed() { if (phase === "opening") invite("menu"); },
	};
}

export type PetFirstMeeting = ReturnType<typeof createPetFirstMeeting>;
