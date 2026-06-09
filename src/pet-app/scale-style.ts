import { resolvePetLayoutContract } from "./layout";

export interface ApplyPetScaleStyleOptions {
	root: HTMLElement;
	stage: HTMLElement;
	scale: number;
	resizeLayoutActive?: boolean;
}

export function applyPetScaleStyle({
	root,
	stage,
	scale,
	resizeLayoutActive = false,
}: ApplyPetScaleStyleOptions): void {
	const { subjectFrameSize, controlAllowance } = resolvePetLayoutContract(
		scale,
		resizeLayoutActive,
	);
	const styleProperties: Array<[string, string]> = [
		["--pet-scale", String(scale)],
		["--pet-subject-frame-width", `${subjectFrameSize.width}px`],
		["--pet-subject-frame-height", `${subjectFrameSize.height}px`],
		["--pet-resize-canvas-frame-width", `${subjectFrameSize.width}px`],
		["--pet-resize-canvas-frame-height", `${subjectFrameSize.height}px`],
		["--pet-resize-preview-offset-x", "0px"],
		["--pet-resize-preview-anchor-offset-y", "0px"],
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
