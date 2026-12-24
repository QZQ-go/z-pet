import type { LogicalSizeValue } from "../shell/pet-window";
import type { ContextMenuWorkArea } from "./control-surface-menu";

/** Keep the overlay's handles and actions reachable without moving the pet. */
export function resolveOverlayResizeLayout(
	visual: ContextMenuWorkArea,
	viewport: LogicalSizeValue,
	toolbar: LogicalSizeValue,
	padding: number,
) {
	const margin = 6;
	const gap = 18;
	const left = Math.max(margin, visual.x - padding);
	const right = Math.min(viewport.width - margin, visual.x + visual.width + padding);
	const top = Math.max(margin, visual.y - padding);
	const bottom = Math.min(viewport.height - margin, visual.y + visual.height + padding);
	const center = (left + right) / 2;
	let x = center - toolbar.width / 2;
	let y = bottom + gap;
	if (y + toolbar.height > viewport.height - margin) {
		y = top - gap - toolbar.height;
		if (y < margin) {
			// Short work area. Use the longer free side of the frame.
			x = center < viewport.width / 2 ? right + gap : left - gap - toolbar.width;
			y = (top + bottom - toolbar.height) / 2;
		}
	}
	return {
		frame: { left, right, top, bottom },
		toolbar: {
			x: Math.max(margin, Math.min(x, viewport.width - margin - toolbar.width)),
			y: Math.max(margin, Math.min(y, viewport.height - margin - toolbar.height)),
		},
	};
}
