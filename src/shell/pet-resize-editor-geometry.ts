import type {
	ResizeEditorLogicalSize,
	ResizeEditorOverlayMetrics,
} from "./pet-resize-editor-window";
import type { LogicalPointValue, PhysicalPoint } from "./pet-window";

export interface ResolveResizeEditorSafeMainWindowPositionOptions {
	mainWindowPositionPhysicalPx: PhysicalPoint;
	overlay: ResizeEditorOverlayMetrics;
	subjectAnchorLogicalPx: LogicalPointValue;
	subjectSizeLogicalPx: ResizeEditorLogicalSize;
	controlsSafeAreaLogicalPx?: {
		bottomInset: number;
		height: number;
		horizontalInset: number;
		topOffset: number;
	};
	visibleViewportInsetLogicalPx?: {
		x: number;
		y: number;
	};
}

export const DEFAULT_RESIZE_EDITOR_VISIBLE_VIEWPORT_INSET_LOGICAL_PX = {
	x: 42,
	y: 62,
};

const DEFAULT_RESIZE_EDITOR_SAFE_AREA_LOGICAL_PX = {
	bottomInset: 12,
	height: 96,
	horizontalInset: 12,
	topOffset: 12,
};

function clamp(value: number, min: number, max: number): number {
	if (max < min) {
		return (min + max) / 2;
	}

	return Math.min(max, Math.max(min, value));
}

function roundPhysicalPoint(point: PhysicalPoint): PhysicalPoint {
	return {
		x: Math.round(point.x),
		y: Math.round(point.y),
	};
}

export function arePhysicalPointsEqual(
	left: PhysicalPoint,
	right: PhysicalPoint,
): boolean {
	return Math.round(left.x) === Math.round(right.x)
		&& Math.round(left.y) === Math.round(right.y);
}

export function resolveResizeEditorSafeMainWindowPosition({
	mainWindowPositionPhysicalPx,
	overlay,
	subjectAnchorLogicalPx,
	subjectSizeLogicalPx,
	controlsSafeAreaLogicalPx = DEFAULT_RESIZE_EDITOR_SAFE_AREA_LOGICAL_PX,
	visibleViewportInsetLogicalPx = DEFAULT_RESIZE_EDITOR_VISIBLE_VIEWPORT_INSET_LOGICAL_PX,
}: ResolveResizeEditorSafeMainWindowPositionOptions): PhysicalPoint {
	const scaleFactor = Number.isFinite(overlay.scaleFactor) && overlay.scaleFactor > 0
		? overlay.scaleFactor
		: 1;
	const visibleOverlaySizeLogicalPx = {
		width: Math.max(
			1,
			overlay.sizeLogicalPx.width -
				Math.max(0, visibleViewportInsetLogicalPx.x),
		),
		height: Math.max(
			1,
			overlay.sizeLogicalPx.height -
				Math.max(0, visibleViewportInsetLogicalPx.y),
		),
	};
	const currentAnchorLogicalPx = {
		x:
			(mainWindowPositionPhysicalPx.x - overlay.originPhysicalPx.x) /
				scaleFactor +
			subjectAnchorLogicalPx.x,
		y:
			(mainWindowPositionPhysicalPx.y - overlay.originPhysicalPx.y) /
				scaleFactor +
			subjectAnchorLogicalPx.y,
	};
	const halfSubjectWidth = subjectSizeLogicalPx.width / 2;
	const minAnchorX =
		controlsSafeAreaLogicalPx.horizontalInset + halfSubjectWidth;
	const maxAnchorX =
		visibleOverlaySizeLogicalPx.width -
		controlsSafeAreaLogicalPx.horizontalInset -
		halfSubjectWidth;
	const minAnchorY = subjectSizeLogicalPx.height;
	const maxAnchorY =
		visibleOverlaySizeLogicalPx.height -
		controlsSafeAreaLogicalPx.bottomInset -
		controlsSafeAreaLogicalPx.height -
		controlsSafeAreaLogicalPx.topOffset;
	const safeAnchorLogicalPx = {
		x: clamp(currentAnchorLogicalPx.x, minAnchorX, maxAnchorX),
		y: clamp(currentAnchorLogicalPx.y, minAnchorY, maxAnchorY),
	};

	return roundPhysicalPoint({
		x:
			overlay.originPhysicalPx.x +
			(safeAnchorLogicalPx.x - subjectAnchorLogicalPx.x) * scaleFactor,
		y:
			overlay.originPhysicalPx.y +
			(safeAnchorLogicalPx.y - subjectAnchorLogicalPx.y) * scaleFactor,
	});
}
