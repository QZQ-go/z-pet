import {
	type PetLayoutContract,
	type PetWindowLayoutMode,
	resolvePetLayoutContract,
	resolvePetWindowLayoutMode,
} from "./layout";

export interface ApplyPetScaleStyleOptions {
	root: HTMLElement;
	stage: HTMLElement;
	scale: number;
	resizeLayoutActive?: boolean;
	layoutMode?: PetWindowLayoutMode;
	layoutContract?: PetLayoutContract;
	layoutTransitionFrom?: PetLayoutContract;
}

export function applyPetScaleStyle({
	root,
	stage,
	scale,
	resizeLayoutActive = false,
	layoutMode = resolvePetWindowLayoutMode(resizeLayoutActive),
	layoutContract,
	layoutTransitionFrom,
}: ApplyPetScaleStyleOptions): void {
	const { safeInsets, subjectFrameSize, controlAllowance, subjectFrameOffset, windowSize } = layoutContract ?? resolvePetLayoutContract(
		scale,
		resizeLayoutActive,
		layoutMode,
	);
	const styleProperties: Array<[string, string]> = [
		["--pet-scale", String(scale)],
		["--pet-safe-inset", `${safeInsets.top}px`],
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

	// A menu can grow the canvas in one direction. Pin the stage explicitly so
	// grid centering cannot move the pet while native resize events propagate.
	root.toggleAttribute('data-pet-menu-layout', Boolean(layoutContract || layoutTransitionFrom));
	for (const [axis, extent, viewportUnit] of [['x', 'width', 'vw'], ['y', 'height', 'vh']] as const) {
		const previousSize = layoutTransitionFrom?.windowSize[extent];
		const previousOffset = layoutTransitionFrom?.subjectFrameOffset[axis];
		const sizeDelta = previousSize === undefined ? 0 : windowSize[extent] - previousSize;
		const value = sizeDelta && previousOffset !== undefined
			? `calc(${previousOffset}px + (100${viewportUnit} - ${previousSize}px) * ${(subjectFrameOffset[axis] - previousOffset) / sizeDelta})`
			: `${subjectFrameOffset[axis]}px`;
		root.style.setProperty(`--pet-menu-subject-${axis}`, value);
	}

	if (resizeLayoutActive) {
		root.dataset.petResizeLayoutActive = "true";
		stage.dataset.petResizeLayoutActive = "true";
		return;
	}

	delete root.dataset.petResizeLayoutActive;
	delete stage.dataset.petResizeLayoutActive;
}
