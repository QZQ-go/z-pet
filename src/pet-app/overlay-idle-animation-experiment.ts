import { canUsePetOverlayDevFixtures } from "./window-mode";

/** The two arms retain the same motion curve and input path. */
export function startOverlayIdleRendererExperiment(
	setRenderer: (renderer: "raf" | "waapi") => void,
	root: HTMLElement,
	interactiveOverlays: Set<HTMLElement>,
): () => void {
	if (!canUsePetOverlayDevFixtures() || import.meta.env.VITE_ZPET_OVERLAY_IDLE_AB !== "1") return () => {};

	const button = document.createElement("button");
	button.type = "button";
	button.className = "pet-overlay-idle-experiment";
	let renderer: "raf" | "waapi" = "raf";
	function render(): void {
		const label = renderer === "waapi" ? "WAAPI" : "rAF";
		button.textContent = `${renderer === "waapi" ? "A" : "B"} · 静息 ${label}`;
		button.setAttribute("aria-label", `切换静息动画驱动，当前为 ${label}`);
		button.setAttribute("aria-pressed", String(renderer === "raf"));
	}

	function toggle(): void {
		renderer = renderer === "waapi" ? "raf" : "waapi";
		setRenderer(renderer);
		render();
	}

	render();
	button.addEventListener("click", toggle);
	root.append(button);
	interactiveOverlays.add(button);
	return () => {
		button.removeEventListener("click", toggle);
		interactiveOverlays.delete(button);
		button.remove();
	};
}
