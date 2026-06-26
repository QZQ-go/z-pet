import { describe, expect, it } from "vitest";
import { resolvePetLayoutContract } from "../pet-app/layout";
import { resolveSubjectFrameAnchorPoint } from "../pet-app/window-layout";
import { resolveResizeEditorSafeMainWindowPosition } from "./pet-resize-editor-geometry";

describe("pet resize editor geometry", () => {
	it("keeps a safe bottom controls area visible when the pet starts near the work area edge", () => {
		const layout = resolvePetLayoutContract(1, false);
		const safePosition = resolveResizeEditorSafeMainWindowPosition({
			mainWindowPositionPhysicalPx: { x: 100, y: 420 },
			overlay: {
				originPhysicalPx: { x: 0, y: 0 },
				sizePhysicalPx: { width: 800, height: 700 },
				sizeLogicalPx: { width: 800, height: 700 },
				scaleFactor: 1,
				boundsKind: "work-area",
			},
			subjectAnchorLogicalPx: resolveSubjectFrameAnchorPoint(
				1,
				false,
				"bottom-center",
			),
			subjectSizeLogicalPx: layout.subjectFrameSize,
		});

		expect(safePosition).toEqual({ x: 100, y: 42 });
	});

	it("leaves an already safe pet position unchanged", () => {
		const layout = resolvePetLayoutContract(1, false);
		const safePosition = resolveResizeEditorSafeMainWindowPosition({
			mainWindowPositionPhysicalPx: { x: 100, y: 6 },
			overlay: {
				originPhysicalPx: { x: 0, y: 0 },
				sizePhysicalPx: { width: 800, height: 700 },
				sizeLogicalPx: { width: 800, height: 700 },
				scaleFactor: 1,
				boundsKind: "work-area",
			},
			subjectAnchorLogicalPx: resolveSubjectFrameAnchorPoint(
				1,
				false,
				"bottom-center",
			),
			subjectSizeLogicalPx: layout.subjectFrameSize,
		});

		expect(safePosition).toEqual({ x: 100, y: 6 });
	});

	it("budgets against the editor's visible viewport when the webview inner size is smaller than the requested overlay", () => {
		const safePosition = resolveResizeEditorSafeMainWindowPosition({
			mainWindowPositionPhysicalPx: { x: 2093, y: 650 },
			overlay: {
				originPhysicalPx: { x: 1864, y: 330 },
				sizePhysicalPx: { width: 696, height: 1038 },
				sizeLogicalPx: { width: 464, height: 692 },
				scaleFactor: 1.5,
				boundsKind: "work-area",
			},
			subjectAnchorLogicalPx: resolveSubjectFrameAnchorPoint(
				0.69,
				false,
				"bottom-center",
			),
			subjectSizeLogicalPx: resolvePetLayoutContract(1, false).subjectFrameSize,
		});

		expect(safePosition).toEqual({ x: 2019, y: 585 });
	});
});
