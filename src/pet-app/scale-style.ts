import { resolvePetLayoutContract } from "./layout";

export interface ApplyPetScaleStyleOptions {
	root: HTMLElement;
	stage: HTMLElement;
	scale: number;
	resizeLayoutActive?: boolean;
	resizeCanvasScale?: number;
	resizePreviewAnchorScale?: number;
}

export function applyPetScaleStyle({
	root,
	stage,
	scale,
	resizeLayoutActive = false,
	resizeCanvasScale,
	resizePreviewAnchorScale,
}: ApplyPetScaleStyleOptions): void {
	const { subjectFrameSize, controlAllowance } = resolvePetLayoutContract(
		scale,
		resizeLayoutActive,
	);
	const effectiveResizeCanvasScale = typeof resizeCanvasScale === "number"
		? resizeCanvasScale
		: resizePreviewAnchorScale;
	const canvasFrameSize = resizeLayoutActive &&
		typeof effectiveResizeCanvasScale === "number"
		? resolvePetLayoutContract(effectiveResizeCanvasScale, true).subjectFrameSize
		: subjectFrameSize;
	const resizePreviewOffsetX = resizeLayoutActive
		? (canvasFrameSize.width - subjectFrameSize.width) / 2
		: 0;
	const resizePreviewAnchorOffsetY = resizeLayoutActive
		? canvasFrameSize.height - subjectFrameSize.height
		: 0;
	const styleProperties: Array<[string, string]> = [
		["--pet-scale", String(scale)],
		["--pet-subject-frame-width", `${subjectFrameSize.width}px`],
		["--pet-subject-frame-height", `${subjectFrameSize.height}px`],
		["--pet-resize-canvas-frame-width", `${canvasFrameSize.width}px`],
		["--pet-resize-canvas-frame-height", `${canvasFrameSize.height}px`],
		["--pet-resize-preview-offset-x", `${resizePreviewOffsetX}px`],
		[
			"--pet-resize-preview-anchor-offset-y",
			`${resizePreviewAnchorOffsetY}px`,
		],
		[
			"--pet-resize-control-allowance-height",
			`${controlAllowance.height}px`,
		],
	];

	styleProperties.forEach(([property, value]) => {
		root.style.setProperty(property, value);
		stage.style.setProperty(property, value);
	});

	if (resizeLayoutActive) {
		root.dataset.petResizeLayoutActive = "true";
		stage.dataset.petResizeLayoutActive = "true";
		return;
	}

	delete root.dataset.petResizeLayoutActive;
	delete stage.dataset.petResizeLayoutActive;
}
