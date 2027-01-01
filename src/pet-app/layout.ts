import { clampPetScale, MIN_PET_SCALE } from '../state/pet-preferences';
import type { LogicalPointValue, LogicalSizeValue } from '../shell/pet-window';
import type { PetVisualCalibration } from '../asset-store/pet-visual-scaling';
import {
	PET_STAGE_BASE_HEIGHT_PX,
	PET_STAGE_BASE_WIDTH_PX,
} from "../runtime/pet-runtime-contract";
export { PET_STAGE_BASE_HEIGHT_PX, PET_STAGE_BASE_WIDTH_PX } from "../runtime/pet-runtime-contract";

export interface PetLayoutContract {
	visualCalibration?: PetVisualCalibration;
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

export type PetWindowLayoutMode =
	| "idle"
	| "interactive-overlay"
	| "resize-editing";

export const PET_IDLE_SAFE_INSET_PX = 36;
export const PET_INTERACTIVE_OVERLAY_SAFE_INSET_PX = 72;
export const PET_LAYOUT_SAFE_INSET_PX = PET_INTERACTIVE_OVERLAY_SAFE_INSET_PX;
export const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX = 76;
export const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_MIN_PX = 44;
export const PET_RESIZE_EDITOR_SLIDER_CONTROLS_HEIGHT_PX = 96;
export const PET_RESIZE_EDITOR_SLIDER_CONTROLS_GAP_PX = 12;
export const MAX_RESIZE_CONFIGURABLE_PET_SCALE = 1;

export function resolvePetWindowLayoutMode(
	isEditing: boolean,
	hasInteractiveOverlay = false,
): PetWindowLayoutMode {
	if (isEditing) {
		return "resize-editing";
	}

	return hasInteractiveOverlay ? "interactive-overlay" : "idle";
}

function resolveSafeInsetForWindowLayoutMode(
	layoutMode: PetWindowLayoutMode,
): number {
	return layoutMode === "idle"
		? PET_IDLE_SAFE_INSET_PX
		: PET_INTERACTIVE_OVERLAY_SAFE_INSET_PX;
}

export function resolvePetLayoutContract(
	petScale: number,
	isEditing: boolean,
	layoutMode: PetWindowLayoutMode = resolvePetWindowLayoutMode(isEditing),
	visualCalibration?: PetVisualCalibration,
): PetLayoutContract {
	const safeInset = resolveSafeInsetForWindowLayoutMode(layoutMode);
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
	const visibleWidth = visualCalibration && Number.isFinite(visualCalibration.visibleWidth)
		? visualCalibration.visibleWidth * petScale
		: 0;
	const visibleHeight = visualCalibration && Number.isFinite(visualCalibration.visibleHeight)
		? visualCalibration.visibleHeight * petScale
		: 0;
	const windowSize = {
		width: Math.ceil(Math.max(subjectFrameSize.width, visibleWidth) + safeInset * 2 + controlAllowance.width),
		height: Math.ceil(Math.max(subjectFrameSize.height, visibleHeight) + safeInset * 2 + controlAllowance.height),
	} satisfies LogicalSizeValue;
	const subjectFrameOffset = {
		x: (windowSize.width - subjectFrameSize.width) / 2,
		y: windowSize.height - safeInset - controlAllowance.height - subjectFrameSize.height,
	} satisfies LogicalPointValue;

	return {
		...(visualCalibration ? { visualCalibration } : {}),
		safeInsets: {
			top: safeInset,
			right: safeInset,
			bottom: safeInset,
			left: safeInset,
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
	layoutMode: PetWindowLayoutMode = resolvePetWindowLayoutMode(isEditing),
	visualCalibration?: PetVisualCalibration,
): LogicalSizeValue {
	return resolvePetLayoutContract(petScale, isEditing, layoutMode, visualCalibration).windowSize;
}

export function resolvePetResizeEditorSliderWindowLayout(
	petScale: number,
	visualCalibration?: PetVisualCalibration,
): LogicalSizeValue {
	const baseLayout = resolvePetLayoutContract(
		petScale,
		false,
		"interactive-overlay",
		visualCalibration,
	);

	return {
		width: baseLayout.windowSize.width,
		height:
			baseLayout.windowSize.height +
			PET_RESIZE_EDITOR_SLIDER_CONTROLS_HEIGHT_PX +
			PET_RESIZE_EDITOR_SLIDER_CONTROLS_GAP_PX,
	};
}

export function resolveMaxPetScaleForScreenHeight(
	screenHeight: number,
	visualCalibration?: PetVisualCalibration,
	screenWidth?: number,
): number {
	if (!Number.isFinite(screenHeight) || screenHeight <= 0) {
		return MAX_RESIZE_CONFIGURABLE_PET_SCALE;
	}

	let minimumScale = MIN_PET_SCALE;
	let maximumScale = MAX_RESIZE_CONFIGURABLE_PET_SCALE;
	const effectiveScreenWidth = Number.isFinite(screenWidth) && screenWidth !== undefined && screenWidth > 0
		? screenWidth
		: undefined;
	const fitsScreen = (scale: number): boolean => {
		const layout = resolvePetLayoutContract(scale, true, undefined, visualCalibration);
		return layout.windowSize.height <= screenHeight
			&& (effectiveScreenWidth === undefined || layout.windowSize.width <= effectiveScreenWidth);
	};

	if (!fitsScreen(minimumScale)) {
		return MIN_PET_SCALE;
	}

	if (fitsScreen(maximumScale)) {
		return MAX_RESIZE_CONFIGURABLE_PET_SCALE;
	}

	for (let iteration = 0; iteration < 24; iteration += 1) {
		const candidateScale = (minimumScale + maximumScale) / 2;

		if (fitsScreen(candidateScale)) {
			minimumScale = candidateScale;
			continue;
		}

		maximumScale = candidateScale;
	}

	return clampPetScale(minimumScale);
}

/** Authoring and desktop playback need the same logical frame, even when
 * a saved scale exceeds what the current screen can display. */
export function resolvePetScaleForScreen(configured: number, screen: Pick<Screen, 'availHeight' | 'availWidth'>) {
	const maxPetScale = resolveMaxPetScaleForScreenHeight(screen?.availHeight ?? 0, undefined, screen?.availWidth);
	return { maxPetScale, effectivePetScale: clampPetScale(configured, { max: maxPetScale }) };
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
	layoutMode: PetWindowLayoutMode = resolvePetWindowLayoutMode(isEditing),
	visualCalibration?: PetVisualCalibration,
): number {
	if (!Number.isFinite(size.width) || size.width <= 0) {
		return 1;
	}

	if (size.width <= 0 || size.height <= 0) {
		return 1;
	}
	let minimumScale = MIN_PET_SCALE;
	let maximumScale = maxPetScale;

	for (let iteration = 0; iteration < 24; iteration += 1) {
		const candidateScale = (minimumScale + maximumScale) / 2;
		const candidateSize = resolvePetWindowLayout(
			candidateScale,
			isEditing,
			layoutMode,
			visualCalibration,
		);

		if (candidateSize.width <= size.width && candidateSize.height <= size.height) {
			minimumScale = candidateScale;
			continue;
		}

		maximumScale = candidateScale;
	}

	return clampPetScale(minimumScale, {
		max: maxPetScale,
	});
}
