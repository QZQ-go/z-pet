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

function isIdentityProfileTransform(profile: PetStageViewportProfileTransform): boolean {
	return profile.scaleMultiplier === 1
		&& profile.offsetX === 0
		&& profile.offsetY === 0;
}

/**
 * Resolve the automatic fit first, then apply the suite profile transform:
 *
 *   real visual bounds -> auto fit -> profile scale / normalized offset
 *     -> final visual rect clamped to the available rect.
 *
 * The stage's available rect stays the hard constraint: the final visible
 * subject can never outgrow it, and a free offset can never push the subject
 * out of the stage. An unfit base layout is returned untouched — a
 * presentation profile must not rescue an unusable viewport.
 */
export function resolvePetStageViewportProfileLayout(
	input: PetStageViewportProfileLayoutInput,
): PetStageViewportLayout {
	const { profile, minProfileScale, ...baseInput } = input;
	const autoLayout = resolvePetStageViewportLayout(baseInput);

	if (autoLayout.unfitReason || isIdentityProfileTransform(profile)) {
		return autoLayout;
	}

	const { availableRect } = autoLayout;
	const visualBaseWidth = baseInput.subjectBaseWidth
		* (baseInput.visualBounds.right - baseInput.visualBounds.left);
	const visualBaseHeight = baseInput.subjectBaseHeight
		* (baseInput.visualBounds.bottom - baseInput.visualBounds.top);
	const containVisualScale = Math.min(
		availableRect.width / visualBaseWidth,
		availableRect.height / visualBaseHeight,
	);
	const profileFloorScale = minProfileScale !== undefined && isPositiveFinite(minProfileScale)
		? minProfileScale
		: 0;
	const desiredScale = autoLayout.scale * profile.scaleMultiplier;
	const scale = Math.min(containVisualScale, Math.max(profileFloorScale, desiredScale));

	const subjectFrameWidth = baseInput.subjectBaseWidth * scale;
	const subjectFrameHeight = baseInput.subjectBaseHeight * scale;
	const visualWidth = visualBaseWidth * scale;
	const visualHeight = visualBaseHeight * scale;
	const visualOffsetX = baseInput.visualBounds.left * subjectFrameWidth;
	const visualOffsetY = baseInput.visualBounds.top * subjectFrameHeight;
	const anchoredVisualX = availableRect.x + (availableRect.width / 2) - (visualWidth / 2);
	const anchoredVisualY = baseInput.anchor === "bottom-center"
		? availableRect.y + availableRect.height - visualHeight
		: availableRect.y + (availableRect.height / 2) - (visualHeight / 2);
	const shiftedVisualX = anchoredVisualX + profile.offsetX * availableRect.width;
	const shiftedVisualY = anchoredVisualY + profile.offsetY * availableRect.height;
	const visualX = Math.min(
		Math.max(shiftedVisualX, availableRect.x),
		availableRect.x + availableRect.width - visualWidth,
	);
	const visualY = Math.min(
		Math.max(shiftedVisualY, availableRect.y),
		availableRect.y + availableRect.height - visualHeight,
	);
	const offsetX = visualX - visualOffsetX;
	const offsetY = visualY - visualOffsetY;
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
		isConstrainedBy: "profile",
		visualGeometryStatus: input.visualGeometryStatus,
		isBelowMinScale: scale < baseInput.minScale,
	};
}
