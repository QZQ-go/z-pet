import {
	resolveContainedImageRect,
	type PetImageSize,
	type PetVisualGeometry,
} from "../asset-store/pet-geometry";
import type { PetIdleAnimationPolicy } from "../runtime/pet-performance-profile";

export const SUITE_PREVIEW_MAX_VISIBLE_PIXEL_RATIO = 0.06;
export const SUITE_PREVIEW_DENSE_MASCOT_MIN_ASPECT_RATIO = 0.85;
export const SUITE_PREVIEW_MAX_COMPOSITION_OFFSET_RATIO = 0.08;

export function resolveSuitePreviewImageRect(
	stageSize: PetImageSize,
	{ imageSize, bounds, visiblePixelRatio }: PetVisualGeometry,
	idle: PetIdleAnimationPolicy,
): ReturnType<typeof resolveContainedImageRect> | null {
	const visualWidth = (bounds.right - bounds.left) * imageSize.width;
	const visualHeight = (bounds.bottom - bounds.top) * imageSize.height;
	const animated = idle.enabled && idle.cadence === "continuous";
	const scale = animated ? 1 + idle.scaleAmplitude : 1;
	const crossAxis = animated
		? Math.min(1, Math.abs(idle.rotateDeg) * Math.PI / 180) * scale
		: 0;
	// The motion frame rotates around the center of the stage. Reserve both
	// axes' maximum expansion and the upward translation before fitting.
	const insetX = (stageSize.width * (scale - 1) + stageSize.height * crossAxis) / 2;
	const insetY = (stageSize.height * (scale - 1) + stageSize.width * crossAxis) / 2
		+ (animated ? idle.translateYPx : 0);
	const visibleRect = resolveContainedImageRect(
		{ width: stageSize.width - insetX * 2, height: stageSize.height - insetY * 2 },
		{ width: visualWidth, height: visualHeight },
	);
	if (visibleRect.width <= 0 || visibleRect.height <= 0) {
		return null;
	}

	const containScale = visibleRect.width / visualWidth;
	const compactMascotAspectRatio = visualWidth / visualHeight;
	const projectedVisiblePixelRatio = compactMascotAspectRatio >= SUITE_PREVIEW_DENSE_MASCOT_MIN_ASPECT_RATIO
		&& visiblePixelRatio !== undefined
		&& Number.isFinite(visiblePixelRatio)
		&& visiblePixelRatio >= 0
		&& stageSize.width > 0
		&& stageSize.height > 0
		? visiblePixelRatio
			* visibleRect.width
			* visibleRect.height
			/ (stageSize.width * stageSize.height)
		: 0;
	const areaScale = projectedVisiblePixelRatio > SUITE_PREVIEW_MAX_VISIBLE_PIXEL_RATIO
		? Math.sqrt(SUITE_PREVIEW_MAX_VISIBLE_PIXEL_RATIO / projectedVisiblePixelRatio)
		: 1;
	const imageScale = containScale * areaScale;
	const width = imageSize.width * imageScale;
	const height = imageSize.height * imageScale;
	const canvasCompositionOffsetY = areaScale < 1
		? ((bounds.top + bounds.bottom) / 2 - 0.5) * height
		: 0;
	const maxCompositionOffsetY = stageSize.height * SUITE_PREVIEW_MAX_COMPOSITION_OFFSET_RATIO;
	const compositionOffsetY = Math.max(
		-maxCompositionOffsetY,
		Math.min(maxCompositionOffsetY, canvasCompositionOffsetY),
	);
	const visibleCenterX = insetX + visibleRect.left + visibleRect.width / 2;
	const visibleCenterY = insetY + visibleRect.top + visibleRect.height / 2 + compositionOffsetY;
	return {
		left: visibleCenterX - bounds.left * width - visualWidth * imageScale / 2,
		top: visibleCenterY - bounds.top * height - visualHeight * imageScale / 2,
		width,
		height,
	};
}
