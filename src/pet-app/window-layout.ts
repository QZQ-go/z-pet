import type { ResizeCorner } from "./control-surface";
import {
	type PetWindowLayoutMode,
	resolvePetLayoutContract,
	resolvePetWindowLayoutMode,
} from "./layout";
import type {
	LogicalPointValue,
	LogicalSizeValue,
	PetWindowResizeAnchor,
	PhysicalPoint,
} from "../shell/pet-window";
import type { PetVisualCalibration } from "../asset-store/pet-visual-scaling";

export function resolveResizeAnchorFromActiveCorner(
	corner: ResizeCorner,
): PetWindowResizeAnchor {
	switch (corner) {
		case "top-left":
			return "bottom-right";
		case "top-right":
			return "bottom-left";
		case "bottom-left":
			return "top-right";
		case "bottom-right":
			return "top-left";
	}
}

export function resolveSubjectFrameAnchorPoint(
	petScale: number,
	isEditing: boolean,
	anchor: PetWindowResizeAnchor,
	layoutMode: PetWindowLayoutMode = resolvePetWindowLayoutMode(isEditing),
	visualCalibration?: PetVisualCalibration,
): LogicalPointValue {
	const contract = resolvePetLayoutContract(petScale, isEditing, layoutMode, visualCalibration);
	const left = contract.subjectFrameOffset.x;
	const top = contract.subjectFrameOffset.y;
	const right = left + contract.subjectFrameSize.width;
	const bottom = top + contract.subjectFrameSize.height;

	switch (anchor) {
		case "top-left":
			return { x: left, y: top };
		case "top-right":
			return { x: right, y: top };
		case "bottom-left":
			return { x: left, y: bottom };
		case "bottom-center":
			return { x: left + contract.subjectFrameSize.width / 2, y: bottom };
		case "bottom-right":
			return { x: right, y: bottom };
	}
}

export function resolveCenteredSubjectFrameAnchorPoint(
	windowSize: LogicalSizeValue,
	petScale: number,
	anchor: PetWindowResizeAnchor,
): LogicalPointValue {
	const { subjectFrameSize } = resolvePetLayoutContract(petScale, true);
	const left = (windowSize.width - subjectFrameSize.width) / 2;
	const top = (windowSize.height - subjectFrameSize.height) / 2;
	const right = left + subjectFrameSize.width;
	const bottom = top + subjectFrameSize.height;

	switch (anchor) {
		case "top-left":
			return { x: left, y: top };
		case "top-right":
			return { x: right, y: top };
		case "bottom-left":
			return { x: left, y: bottom };
		case "bottom-center":
			return { x: left + subjectFrameSize.width / 2, y: bottom };
		case "bottom-right":
			return { x: right, y: bottom };
	}
}

function resolveScreenAvailableRect(): {
	left: number;
	top: number;
	width: number;
	height: number;
} | null {
	const screenWithPosition = window.screen as Screen & {
		availLeft?: unknown;
		availTop?: unknown;
	};
	const width =
		Number.isFinite(window.screen?.availWidth) && window.screen.availWidth > 0
			? window.screen.availWidth
			: window.screen?.width;
	const height =
		Number.isFinite(window.screen?.availHeight) && window.screen.availHeight > 0
			? window.screen.availHeight
			: window.screen?.height;

	if (
		!Number.isFinite(width) ||
		!Number.isFinite(height) ||
		width <= 0 ||
		height <= 0
	) {
		return null;
	}

	return {
		left:
			typeof screenWithPosition.availLeft === "number" &&
			Number.isFinite(screenWithPosition.availLeft)
				? screenWithPosition.availLeft
				: 0,
		top:
			typeof screenWithPosition.availTop === "number" &&
			Number.isFinite(screenWithPosition.availTop)
				? screenWithPosition.availTop
				: 0,
		width,
		height,
	};
}

export function isPetWindowPositionVisibleOnCurrentScreen(
	position: PhysicalPoint,
	windowSize: LogicalSizeValue,
): boolean {
	const screenRect = resolveScreenAvailableRect();

	if (!screenRect) {
		return true;
	}

	const windowLeft = position.x;
	const windowTop = position.y;
	const windowRight = position.x + windowSize.width;
	const windowBottom = position.y + windowSize.height;
	const screenRight = screenRect.left + screenRect.width;
	const screenBottom = screenRect.top + screenRect.height;

	return (
		windowLeft >= screenRect.left &&
		windowTop >= screenRect.top &&
		windowRight <= screenRight &&
		windowBottom <= screenBottom
	);
}

export function resolveFallbackWindowPosition(
	windowSize: LogicalSizeValue,
): PhysicalPoint | null {
	const screenRect = resolveScreenAvailableRect();

	if (!screenRect) {
		return null;
	}

	return {
		x: Math.round(
			screenRect.left + Math.max(0, (screenRect.width - windowSize.width) / 2),
		),
		y: Math.round(
			screenRect.top + Math.max(0, (screenRect.height - windowSize.height) / 2),
		),
	};
}
