import type { HostedPetActivity, HostedPetActivityPhase } from "./hosted-chat-pet-projection";

// No model text or tool metadata belongs in a desktop activity.
const ACTIVITIES: Record<HostedPetActivityPhase, [string, string]> = {
	reading: ["正在阅读", "M12 6Q7 3 2 5V18Q7 16 12 19Q17 16 22 18V5Q17 3 12 6V19"],
	searching: ["正在搜索", "M17 10.5a6.5 6.5 0 1 1-13 0a6.5 6.5 0 1 1 13 0ZM15 15l6 6"],
	writing: ["正在写入", "M4 20l1-5L16 4a2.8 2.8 0 0 1 4 4L9 19l-5 1ZM14 6l4 4M13 20h7"],
	command: ["正在运行命令", "M4 5l7 7-7 7M13 19h7"],
	working: ["正在处理", "M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8m-7.2 7.2-2.8 2.8"],
	organizing: ["正在整理结果", "M12 3 2 8l10 5 10-5-10-5ZM3 12l9 4.5 9-4.5M3 16l9 4.5 9-4.5"],
	attention: ["请查看聊天", "M12 7v5m0 3v.1M21 11a9 9 0 0 1-12 8.5L3 21l1.5-5A9 9 0 1 1 21 11Z"],
	stopping: ["正在停止", "M6 4h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2V6q0-2 2-2Z"],
};

function renderActivity(host: HTMLElement, phase: HostedPetActivityPhase): void {
	const [label, path] = ACTIVITIES[phase];
	const doc = host.ownerDocument;
	const icon = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
	icon.setAttribute("aria-hidden", "true");
	icon.setAttribute("viewBox", "0 0 24 24");
	const stroke = doc.createElementNS(icon.namespaceURI, "path");
	stroke.setAttribute("d", path);
	icon.append(stroke);
	const content = doc.createElement("span");
	content.className = "pet-reply-bubble__activity";
	content.append(icon, label);
	host.dataset.petActivity = phase;
	host.replaceChildren(content);
	host.hidden = false;
}

/** Display the latest phase only. A settled reply always has the floor. */
export function createDesktopPetActivity({
	host, isDesktopShowing, hasReply, onVisibilityChange,
}: {
	host: HTMLElement;
	isDesktopShowing(): Promise<boolean | undefined>;
	hasReply(): boolean;
	onVisibilityChange(host: HTMLElement | null): void;
}) {
	let latest: HostedPetActivity | undefined;
	let pending: number | undefined;
	let lastChange = 0;
	let generation = 0;
	let visible = true;

	function cancelPending(): void {
		generation++;
		window.clearTimeout(pending);
		pending = undefined;
	}

	function hide(): void {
		cancelPending();
		if (!host.dataset.petActivity) return;
		delete host.dataset.petActivity;
		host.hidden = true;
		host.replaceChildren();
		onVisibilityChange(null);
	}

	function schedule(retry = false): void {
		if (!latest || !visible || hasReply()) return;
		const phase = latest.phase;
		if (phase === host.dataset.petActivity) {
			cancelPending();
			return;
		}
		const urgent = phase === "attention" || phase === "stopping";
		// Coalesce bursts without postponing the first paint indefinitely.
		if (pending !== undefined && !urgent) return;
		cancelPending();
		const version = generation;
		const delay = retry ? 350 : urgent ? 0 : host.dataset.petActivity ? Math.max(0, lastChange + 650 - Date.now()) : 180;
		pending = window.setTimeout(async () => {
			const showing = await isDesktopShowing();
			if (generation !== version) return;
			pending = undefined;
			if (!showing) {
				hide();
				if (showing === undefined && !retry) schedule(true);
				return;
			}
			if (!latest || hasReply()) return;
			const initial = !host.dataset.petActivity;
			renderActivity(host, latest.phase);
			lastChange = Date.now();
			// A phase change keeps the same dimensions, anchor and placement.
			if (initial) onVisibilityChange(host);
		}, delay);
	}

	return {
		update(next: HostedPetActivity | undefined) {
			latest = next;
			if (!next) hide();
			else schedule();
		},
		setVisible(next: boolean) {
			visible = next;
			if (!visible) hide();
			else schedule();
		},
		yieldToReply() {
			cancelPending();
			delete host.dataset.petActivity;
		},
		resume: schedule,
	};
}
