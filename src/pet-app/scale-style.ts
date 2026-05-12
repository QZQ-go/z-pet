import { resolvePetLayoutContract } from "../pet-layout";

export interface ApplyPetScaleStyleOptions {
	root: HTMLElement;
	stage: HTMLElement;
	scale: number;
}

export function applyPetScaleStyle({
	root,
	stage,
	scale,
}: ApplyPetScaleStyleOptions): void {
	const { subjectFrameSize } = resolvePetLayoutContract(scale, false);
	const styleProperties: Array<[string, string]> = [
		["--pet-scale", String(scale)],
		["--pet-subject-frame-width", `${subjectFrameSize.width}px`],
		["--pet-subject-frame-height", `${subjectFrameSize.height}px`],
	];

	styleProperties.forEach(([property, value]) => {
		root.style.setProperty(property, value);
		stage.style.setProperty(property, value);
	});
}
