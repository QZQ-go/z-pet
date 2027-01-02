import type { FirstMeetingMode } from "./first-meeting";

const steps = {
	head: { number: 1, label: "摸摸头" },
	keyboard: { number: 2, label: "快捷对话" },
	menu: { number: 3, label: "打开菜单" },
};
const totalSteps = Object.keys(steps).length;

interface ProgressActions {
	exit(): void;
	openMenu(): void;
}

/** The counter stays on the subject frame while speech, poses and windows change. */
export function createFirstMeetingProgress(stage: HTMLElement, overlays: Set<HTMLElement>, actions: ProgressActions) {
	const doc = stage.ownerDocument;
	const bar = doc.createElement("div");
	bar.className = "pet-meeting-progress";
	bar.dataset.petOverlayHit = "children";
	bar.dataset.tauriDragRegion = "false";
	const status = doc.createElement("span");
	status.setAttribute("role", "status");
	status.setAttribute("aria-atomic", "true");
	const count = doc.createElement("strong");
	const label = doc.createElement("span");
	const menu = doc.createElement("button");
	menu.type = "button";
	menu.dataset.petOverlayHitExtend = "";
	menu.textContent = steps.menu.label;
	menu.addEventListener("click", actions.openMenu);
	const exit = doc.createElement("button");
	exit.type = "button";
	exit.dataset.petOverlayHitExtend = "";
	// Keep the menu open through mouseup so its close button can receive click.
	exit.addEventListener("mousedown", event => event.stopPropagation());
	exit.addEventListener("click", actions.exit);
	bar.append(status, exit);

	function show(mode: FirstMeetingMode | "complete") {
		if (mode === "off") {
			overlays.delete(bar);
			bar.remove();
			bar.removeAttribute("data-pet-overlay-hover");
			return;
		}
		// Opening the input keeps step two and its live announcement intact.
		if (mode === "input") return;
		const complete = mode === "complete";
		bar.toggleAttribute("data-complete", complete);
		const step = complete ? undefined : steps[mode];
		count.textContent = step ? step.number + "/" + totalSteps : "✓";
		label.textContent = step?.label ?? "引导完成";
		status.replaceChildren(count, mode === "menu" ? menu : label);
		exit.textContent = complete ? "收起菜单" : "退出引导";
		if (!bar.isConnected) {
			stage.append(bar);
			overlays.add(bar);
		}
	}

	return { element: bar, show };
}
