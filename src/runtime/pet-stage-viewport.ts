export interface PetStageViewportRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface PetStageViewportInsets {
	top?: number;
	right?: number;
	bottom?: number;
	left?: number;
}

export interface PetStageViewportVisualBounds {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export type PetStageViewportVisualGeometryStatus =
	| "ready"
	| "fallback"
	| "pending"
	| "failed";

export type PetStageViewportMinScalePolicy =
	| "report-unfit"
	| "prefer-contain";

export interface PetStageViewportInput {
	viewportWidth: number;
	viewportHeight: number;
	subjectBaseWidth: number;
	subjectBaseHeight: number;
	visualBounds: PetStageViewportVisualBounds;
	visualGeometryStatus?: PetStageViewportVisualGeometryStatus;
	minScale: number;
	maxScale: number;
	minScalePolicy?: PetStageViewportMinScalePolicy;
	fitMode: "contain";
	anchor: "bottom-center" | "center";
	reservedInsets?: PetStageViewportInsets;
}

export interface PetStageViewportLayout {
	availableRect: PetStageViewportRect;
	scale: number;
	subjectFrameWidth: number;
	subjectFrameHeight: number;
	offsetX: number;
	offsetY: number;
	visualRect: PetStageViewportRect;
	fits: boolean;
	overflow: {
		x: boolean;
		y: boolean;
	};
	isConstrainedBy:
		| "width"
		| "height"
		| "min-scale"
		| "max-scale"
		| "profile"
		| "unfit";
	unfitReason?:
		| "invalid-viewport"
		| "invalid-visual-bounds"
		| "viewport-too-small";
	visualGeometryStatus?: PetStageViewportVisualGeometryStatus;
	isBelowMinScale?: boolean;
}

const PET_STAGE_VIEWPORT_OVERFLOW_EPSILON = 0.001;

function isPositiveFinite(value: number): boolean {
	return Number.isFinite(value) && value > 0;
}

function resolveInset(value: number | undefined): number {
	if (!Number.isFinite(value) || value === undefined || value <= 0) {
		return 0;
	}

	return value;
}

function resolveAvailableRect(input: Pick<
	PetStageViewportInput,
	"viewportWidth" | "viewportHeight" | "reservedInsets"
>): PetStageViewportRect {
	const top = resolveInset(input.reservedInsets?.top);
	const right = resolveInset(input.reservedInsets?.right);
	const bottom = resolveInset(input.reservedInsets?.bottom);
	const left = resolveInset(input.reservedInsets?.left);

	return {
		x: left,
		y: top,
		width: Math.max(0, input.viewportWidth - left - right),
		height: Math.max(0, input.viewportHeight - top - bottom),
	};
}

function isValidVisualBounds(bounds: PetStageViewportVisualBounds): boolean {
	return (
		Number.isFinite(bounds.left)
		&& Number.isFinite(bounds.top)
		&& Number.isFinite(bounds.right)
		&& Number.isFinite(bounds.bottom)
		&& bounds.left >= 0
		&& bounds.top >= 0
		&& bounds.right <= 1
		&& bounds.bottom <= 1
		&& bounds.right > bounds.left
		&& bounds.bottom > bounds.top
	);
}

function createUnfitLayout(
	input: PetStageViewportInput,
	availableRect: PetStageViewportRect,
	unfitReason: NonNullable<PetStageViewportLayout["unfitReason"]>,
): PetStageViewportLayout {
	const fallbackScale = isPositiveFinite(input.minScale) ? input.minScale : 0;
	const subjectFrameWidth = input.subjectBaseWidth > 0
		? input.subjectBaseWidth * fallbackScale
		: 0;
	const subjectFrameHeight = input.subjectBaseHeight > 0
		? input.subjectBaseHeight * fallbackScale
		: 0;
	const visualWidth = isValidVisualBounds(input.visualBounds)
		? subjectFrameWidth * (input.visualBounds.right - input.visualBounds.left)
		: subjectFrameWidth;
	const visualHeight = isValidVisualBounds(input.visualBounds)
		? subjectFrameHeight * (input.visualBounds.bottom - input.visualBounds.top)
		: subjectFrameHeight;
	const visualRect = {
		x: availableRect.x,
		y: availableRect.y,
		width: visualWidth,
		height: visualHeight,
	};

	return {
		availableRect,
		scale: fallbackScale,
		subjectFrameWidth,
		subjectFrameHeight,
		offsetX: availableRect.x,
		offsetY: availableRect.y,
		visualRect,
		fits: false,
		overflow: {
			x: visualRect.width - availableRect.width > PET_STAGE_VIEWPORT_OVERFLOW_EPSILON,
			y: visualRect.height - availableRect.height > PET_STAGE_VIEWPORT_OVERFLOW_EPSILON,
		},
		isConstrainedBy: "unfit",
		unfitReason,
		visualGeometryStatus: input.visualGeometryStatus,
		isBelowMinScale: false,
	};
}

function resolveConstrainedBy({
	widthScale,
	heightScale,
	containScale,
	scale,
	minScale,
	maxScale,
}: {
	widthScale: number;
	heightScale: number;
	containScale: number;
	scale: number;
	minScale: number;
	maxScale: number;
}): PetStageViewportLayout["isConstrainedBy"] {
	if (scale === maxScale && containScale > maxScale) {
		return "max-scale";
	}

	if (scale === minScale && containScale < minScale) {
		return "min-scale";
	}

	return widthScale <= heightScale ? "width" : "height";
}

export function resolvePetStageViewportLayout(
	input: PetStageViewportInput,
): PetStageViewportLayout {
	const availableRect = resolveAvailableRect(input);

	if (
		!isPositiveFinite(input.viewportWidth)
		|| !isPositiveFinite(input.viewportHeight)
		|| !isPositiveFinite(input.subjectBaseWidth)
		|| !isPositiveFinite(input.subjectBaseHeight)
		|| !isPositiveFinite(input.minScale)
		|| !isPositiveFinite(input.maxScale)
		|| input.maxScale < input.minScale
		|| availableRect.width <= 0
		|| availableRect.height <= 0
	) {
		return createUnfitLayout(input, availableRect, "invalid-viewport");
	}

	if (input.fitMode !== "contain" || !isValidVisualBounds(input.visualBounds)) {
		return createUnfitLayout(input, availableRect, "invalid-visual-bounds");
	}

	const visualBaseWidth = input.subjectBaseWidth * (input.visualBounds.right - input.visualBounds.left);
	const visualBaseHeight = input.subjectBaseHeight * (input.visualBounds.bottom - input.visualBounds.top);
	const widthScale = availableRect.width / visualBaseWidth;
	const heightScale = availableRect.height / visualBaseHeight;
	const containScale = Math.min(widthScale, heightScale);
	const targetScale = Math.min(input.maxScale, containScale);
	const isBelowMinScale = targetScale < input.minScale;
	const minScalePolicy = input.minScalePolicy ?? "report-unfit";

	if (isBelowMinScale && minScalePolicy === "report-unfit") {
		return createUnfitLayout(input, availableRect, "viewport-too-small");
	}

	const scale = isBelowMinScale ? targetScale : Math.max(input.minScale, targetScale);
	const subjectFrameWidth = input.subjectBaseWidth * scale;
	const subjectFrameHeight = input.subjectBaseHeight * scale;
	const visualWidth = visualBaseWidth * scale;
	const visualHeight = visualBaseHeight * scale;
	const visualOffsetX = input.visualBounds.left * subjectFrameWidth;
	const visualOffsetY = input.visualBounds.top * subjectFrameHeight;
	const offsetX = availableRect.x + (availableRect.width / 2) - visualOffsetX - (visualWidth / 2);
	const offsetY = input.anchor === "bottom-center"
		? availableRect.y + availableRect.height - visualOffsetY - visualHeight
		: availableRect.y + (availableRect.height / 2) - visualOffsetY - (visualHeight / 2);
	const visualRect = {
		x: offsetX + visualOffsetX,
		y: offsetY + visualOffsetY,
		width: visualWidth,
		height: visualHeight,
	};
	const overflow = {
		x: visualRect.x < availableRect.x - PET_STAGE_VIEWPORT_OVERFLOW_EPSILON
			|| visualRect.x + visualRect.width > availableRect.x + availableRect.width + PET_STAGE_VIEWPORT_OVERFLOW_EPSILON,
		y: visualRect.y < availableRect.y - PET_STAGE_VIEWPORT_OVERFLOW_EPSILON
			|| visualRect.y + visualRect.height > availableRect.y + availableRect.height + PET_STAGE_VIEWPORT_OVERFLOW_EPSILON,
	};

	return {
		availableRect,
		scale,
		subjectFrameWidth,
		subjectFrameHeight,
		offsetX,
		offsetY,
		visualRect,
		fits: !overflow.x && !overflow.y,
		overflow,
		isConstrainedBy: resolveConstrainedBy({
			widthScale,
			heightScale,
			containScale,
			scale,
			minScale: input.minScale,
			maxScale: input.maxScale,
		}),
		visualGeometryStatus: input.visualGeometryStatus,
		isBelowMinScale,
	};
}

/**
 * Suite-owned presentation override applied on top of the automatic fit.
 * Values are normalized (scale multiplier + available-rect offset ratios) so
 * the intent survives rail width, window size and DPR changes.
 */
export interface PetStageViewportProfileTransform {
	scaleMultiplier: number;
	offsetX: number;
	offsetY: number;
}

export interface PetStageViewportProfileLayoutInput extends PetStageViewportInput {
	profile: PetStageViewportProfileTransform;
	/**
	 * Optional floor for the post-multiplier scale so a presentation profile
	 * cannot shrink the subject below the caller's visibility threshold.
	 */
	minProfileScale?: number;
}

export interface PetStageViewportProfileFit {
	requestedMultiplier: number;
	effectiveMultiplier: number;
	minMultiplier: number;
	maxMultiplier: number;
	limit: "width" | "height" | "visibility" | undefined;
	allowedOffsetX: { min: number; max: number };
	allowedOffsetY: { min: number; max: number };
}

export interface PetStageViewportProfileLayout extends PetStageViewportLayout {
	profileFit?: PetStageViewportProfileFit;
}

/** Apply a suite profile while preserving the automatic fit as the multiplier baseline. */
export function resolvePetStageViewportProfileLayout(
	input: PetStageViewportProfileLayoutInput,
): PetStageViewportProfileLayout {
	const { profile, minProfileScale, ...baseInput } = input;
	const autoLayout = resolvePetStageViewportLayout(baseInput);
	if (autoLayout.unfitReason) return autoLayout;

	const { availableRect } = autoLayout;
	const visualBaseWidth = autoLayout.visualRect.width / autoLayout.scale;
	const visualBaseHeight = autoLayout.visualRect.height / autoLayout.scale;
	const widthScale = availableRect.width / visualBaseWidth;
	const heightScale = availableRect.height / visualBaseHeight;
	const containScale = Math.min(widthScale, heightScale);
	const floorScale = minProfileScale !== undefined && isPositiveFinite(minProfileScale)
		? Math.min(minProfileScale, containScale)
		: 0;
	const desiredScale = autoLayout.scale * profile.scaleMultiplier;
	const scale = Math.min(containScale, Math.max(floorScale, desiredScale));
	const visualWidth = visualBaseWidth * scale;
	const visualHeight = visualBaseHeight * scale;
	const slackX = Math.max(0, availableRect.width - visualWidth) / availableRect.width;
	const slackY = Math.max(0, availableRect.height - visualHeight) / availableRect.height;
	const verticalAnchor = input.anchor === "bottom-center" ? 1 : 0.5;
	const allowedOffsetX = { min: -slackX / 2, max: slackX / 2 };
	const allowedOffsetY = { min: -slackY * verticalAnchor, max: slackY * (1 - verticalAnchor) };
	const limit = desiredScale >= containScale - PET_STAGE_VIEWPORT_OVERFLOW_EPSILON
		? (widthScale <= heightScale ? "width" : "height")
		: desiredScale < floorScale ? "visibility" : undefined;
	const profileFit: PetStageViewportProfileFit = {
		requestedMultiplier: profile.scaleMultiplier,
		effectiveMultiplier: scale / autoLayout.scale,
		minMultiplier: floorScale / autoLayout.scale,
		maxMultiplier: containScale / autoLayout.scale,
		limit,
		allowedOffsetX,
		allowedOffsetY,
	};

	if (scale === autoLayout.scale && profile.offsetX === 0 && profile.offsetY === 0) {
		return { ...autoLayout, profileFit };
	}

	const subjectFrameWidth = input.subjectBaseWidth * scale;
	const subjectFrameHeight = input.subjectBaseHeight * scale;
	const visualX = availableRect.x + availableRect.width
		* (allowedOffsetX.max + Math.min(allowedOffsetX.max, Math.max(allowedOffsetX.min, profile.offsetX)));
	const visualY = availableRect.y + availableRect.height
		* (-allowedOffsetY.min + Math.min(allowedOffsetY.max, Math.max(allowedOffsetY.min, profile.offsetY)));

	return {
		availableRect,
		scale,
		subjectFrameWidth,
		subjectFrameHeight,
		offsetX: visualX - input.visualBounds.left * subjectFrameWidth,
		offsetY: visualY - input.visualBounds.top * subjectFrameHeight,
		visualRect: { x: visualX, y: visualY, width: visualWidth, height: visualHeight },
		fits: true,
		overflow: { x: false, y: false },
		isConstrainedBy: limit === "width" || limit === "height" ? limit : "profile",
		visualGeometryStatus: input.visualGeometryStatus,
		isBelowMinScale: scale < baseInput.minScale,
		profileFit,
	};
}
