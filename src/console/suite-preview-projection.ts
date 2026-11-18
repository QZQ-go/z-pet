import {
	resolveContainedImageRect,
	type PetImageSize,
	type PetVisualGeometry,
} from "../asset-store/pet-geometry";
import type { PetIdleAnimationPolicy } from "../runtime/pet-performance-profile";

export function resolveSuitePreviewImageRect(
	stageSize: PetImageSize,
	{ imageSize, bounds }: PetVisualGeometry,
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

	const imageScale = visibleRect.width / visualWidth;
	const width = imageSize.width * imageScale;
	const height = imageSize.height * imageScale;
	return {
		left: insetX + visibleRect.left - bounds.left * width,
		top: insetY + visibleRect.top - bounds.top * height,
		width,
		height,
	};
}
