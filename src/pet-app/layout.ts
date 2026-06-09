import { clampPetScale, MIN_PET_SCALE } from '../state/pet-preferences';
import type { LogicalPointValue, LogicalSizeValue } from '../shell/pet-window';

export interface PetLayoutContract {
	safeInsets: {
		top: number;
		right: number;
		bottom: number;
		left: number;
	};
	controlAllowance: LogicalSizeValue;
	subjectFrameSize: LogicalSizeValue;
	subjectFrameOffset: LogicalPointValue;
	subjectFrameCenter: LogicalPointValue;
	windowSize: LogicalSizeValue;
}

export const PET_STAGE_BASE_WIDTH_PX = 320;
export const PET_STAGE_BASE_HEIGHT_PX = 440;
export const PET_LAYOUT_SAFE_INSET_PX = 72;
export const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX = 76;
export const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_MIN_PX = 44;
export const PET_RESIZE_EDITOR_SLIDER_CONTROLS_HEIGHT_PX = 96;
export const PET_RESIZE_EDITOR_SLIDER_CONTROLS_GAP_PX = 12;
export const MAX_RESIZE_CONFIGURABLE_PET_SCALE = 1;

export function resolvePetLayoutContract(
	petScale: number,
	isEditing: boolean,
): PetLayoutContract {
	const subjectFrameSize = {
		width: Math.round(PET_STAGE_BASE_WIDTH_PX * petScale),
		height: Math.round(PET_STAGE_BASE_HEIGHT_PX * petScale),
	} satisfies LogicalSizeValue;
	const controlAllowance = {
		width: 0,
		height: isEditing
			? Math.max(
					PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_MIN_PX,
					Math.round(PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX * petScale),
				)
			: 0,
	} satisfies LogicalSizeValue;
	const windowSize = {
		width:
			subjectFrameSize.width +
			PET_LAYOUT_SAFE_INSET_PX * 2 +
			controlAllowance.width,
		height:
			subjectFrameSize.height +
			PET_LAYOUT_SAFE_INSET_PX * 2 +
			controlAllowance.height,
	} satisfies LogicalSizeValue;
	const subjectFrameOffset = {
		x: (windowSize.width - subjectFrameSize.width) / 2,
		y:
			(windowSize.height - subjectFrameSize.height - controlAllowance.height) /
			2,
	} satisfies LogicalPointValue;

	return {
		safeInsets: {
			top: PET_LAYOUT_SAFE_INSET_PX,
			right: PET_LAYOUT_SAFE_INSET_PX,
			bottom: PET_LAYOUT_SAFE_INSET_PX,
			left: PET_LAYOUT_SAFE_INSET_PX,
		},
		controlAllowance,
		subjectFrameSize,
		subjectFrameOffset,
		subjectFrameCenter: {
			x: subjectFrameOffset.x + subjectFrameSize.width / 2,
			y: subjectFrameOffset.y + subjectFrameSize.height / 2,
		},
		windowSize,
	};
}

export function resolvePetWindowLayout(
	petScale: number,
	isEditing: boolean,
): LogicalSizeValue {
	return resolvePetLayoutContract(petScale, isEditing).windowSize;
}

export function resolvePetResizeEditorSliderWindowLayout(
	petScale: number,
): LogicalSizeValue {
	const baseLayout = resolvePetLayoutContract(petScale, false);

	return {
		width: baseLayout.windowSize.width,
		height:
			baseLayout.windowSize.height +
			PET_RESIZE_EDITOR_SLIDER_CONTROLS_HEIGHT_PX +
			PET_RESIZE_EDITOR_SLIDER_CONTROLS_GAP_PX,
	};
}

export function resolveMaxPetScaleForScreenHeight(screenHeight: number): number {
	if (!Number.isFinite(screenHeight) || screenHeight <= 0) {
		return MAX_RESIZE_CONFIGURABLE_PET_SCALE;
	}

	let minimumScale = MIN_PET_SCALE;
	let maximumScale = MAX_RESIZE_CONFIGURABLE_PET_SCALE;

	if (resolvePetWindowLayout(minimumScale, true).height > screenHeight) {
		return MIN_PET_SCALE;
	}

	if (resolvePetWindowLayout(maximumScale, true).height <= screenHeight) {
		return MAX_RESIZE_CONFIGURABLE_PET_SCALE;
	}

	for (let iteration = 0; iteration < 24; iteration += 1) {
		const candidateScale = (minimumScale + maximumScale) / 2;

		if (resolvePetWindowLayout(candidateScale, true).height <= screenHeight) {
			minimumScale = candidateScale;
			continue;
		}

		maximumScale = candidateScale;
	}

	return clampPetScale(minimumScale);
}

export function areLogicalSizesEqual(
	left: LogicalSizeValue | null,
	right: LogicalSizeValue | null,
): boolean {
	return left?.width === right?.width && left?.height === right?.height;
}

export function resolvePetScaleFromWindowSize(
	size: LogicalSizeValue,
	maxPetScale: number,
	isEditing: boolean,
): number {
	if (!Number.isFinite(size.width) || size.width <= 0) {
		return 1;
	}

	const subjectFrameWidth = size.width - PET_LAYOUT_SAFE_INSET_PX * 2;

	if (subjectFrameWidth <= 0) {
		return 1;
	}

	const widthBoundScale = clampPetScale(
		subjectFrameWidth / PET_STAGE_BASE_WIDTH_PX,
		{
			max: maxPetScale,
		},
	);

	if (!isEditing || !Number.isFinite(size.height) || size.height <= 0) {
		return widthBoundScale;
	}

	let minimumScale = MIN_PET_SCALE;
	let maximumScale = widthBoundScale;

	for (let iteration = 0; iteration < 24; iteration += 1) {
		const candidateScale = (minimumScale + maximumScale) / 2;
		const candidateLayout = resolvePetWindowLayout(candidateScale, true);

		if (candidateLayout.height <= size.height) {
			minimumScale = candidateScale;
			continue;
		}

		maximumScale = candidateScale;
	}

	return clampPetScale(minimumScale, {
		max: Math.min(maxPetScale, widthBoundScale),
	});
}
