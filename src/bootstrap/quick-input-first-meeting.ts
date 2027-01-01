import type { FirstMeetingRequest, FirstMeetingResult } from "../shell/pet-quick-input-window";

type Choice = NonNullable<FirstMeetingResult["choice"]>;
const lines: Record<Choice, string> = {
	hello: "你好呀，小 Z！",
	together: "以后请多关照啦！",
	ribbon: "发带歪了也很可爱。",
};

/** This opening owns its buttons and preview. Never overwrite the actual textarea. */
export function createFirstMeetingInput(
	request: FirstMeetingRequest,
	submit: () => void,
	close: () => void,
) {
	const panel = document.createElement("section");
	panel.className = "quick-input-surface__meeting";
	panel.setAttribute("aria-labelledby", "quick-input-meeting-title");
	panel.innerHTML = `
		<div class="quick-input-surface__intro" data-tauri-drag-region="deep">
			<strong id="quick-input-meeting-title">初次见面 · 预设对白</strong>
			<span id="quick-input-meeting-help">选一句试试。自由聊天需要连接 AI。</span>
		</div>
		<button class="pet-ui-icon-button quick-input-surface__close" type="button" data-quick-input-close aria-label="收起快速输入" title="收起 (Esc)">×</button>
		<div class="quick-input-surface__choices" role="group" aria-labelledby="quick-input-meeting-title" aria-describedby="quick-input-meeting-help"></div>
		<div class="quick-input-surface__footer" data-tauri-drag-region>
			<output aria-label="已选对白" data-tauri-drag-region="deep"></output>
			<div class="quick-input-surface__actions">
				<button class="pet-ui-button pet-ui-button--primary quick-input-surface__submit" type="button" data-quick-input-submit title="Enter 发送" disabled>发送<span class="quick-input-surface__return" aria-hidden="true">↵</span></button>
			</div>
		</div>
	`;
	const choices = panel.querySelector<HTMLElement>("[role=group]")!;
	const preview = panel.querySelector("output")!;
	const sendButton = panel.querySelector<HTMLButtonElement>("[data-quick-input-submit]")!;
	const closeButton = panel.querySelector<HTMLButtonElement>("[data-quick-input-close]")!;
	const help = panel.querySelector<HTMLElement>("#quick-input-meeting-help")!;
	const buttons: HTMLButtonElement[] = [];
	let choice: Choice | null = null;
	for (const id of Object.keys(lines) as Choice[]) {
		if (id === "ribbon" && !request.ribbon) continue;
		const button = document.createElement("button");
		button.type = "button";
		button.className = "pet-ui-button pet-ui-button--ghost";
		button.dataset.choice = id;
		button.textContent = lines[id];
		button.setAttribute("aria-pressed", "false");
		button.addEventListener("click", () => {
			choice = id;
			preview.textContent = lines[id];
			for (const option of buttons) option.setAttribute("aria-pressed", String(option === button));
			sendButton.disabled = false;
			sendButton.focus({ preventScroll: true });
		});
		choices.append(button);
		buttons.push(button);
	}
	sendButton.addEventListener("click", submit);
	closeButton.addEventListener("click", close);

	// The pet window cannot observe focus or hover inside the native input.
	let focused = document.hasFocus();
	let hovered = false;
	let timer: number | undefined;
	function scheduleDismiss() {
		window.clearTimeout(timer);
		if (!focused && !hovered) timer = window.setTimeout(close, 20_000);
	}
	function onFocus() { focused = true; scheduleDismiss(); }
	function onBlur() { focused = false; scheduleDismiss(); }
	window.addEventListener("focus", onFocus);
	window.addEventListener("blur", onBlur);
	panel.addEventListener("pointerenter", () => { hovered = true; scheduleDismiss(); });
	panel.addEventListener("pointerleave", () => { hovered = false; scheduleDismiss(); });
	scheduleDismiss();

	return {
		panel,
		dispose() {
			window.clearTimeout(timer);
			window.removeEventListener("focus", onFocus);
			window.removeEventListener("blur", onBlur);
		},
		get choice() { return choice; },
		focus() { (choice ? sendButton : buttons[0]).focus({ preventScroll: true }); },
		setPending(pending: boolean) {
			for (const button of buttons) button.disabled = pending;
			sendButton.disabled = pending || !choice;
			closeButton.disabled = pending;
		},
		showError(message: string) {
			help.setAttribute("role", "alert");
			help.textContent = message;
			closeButton.disabled = false;
		},
	};
}
