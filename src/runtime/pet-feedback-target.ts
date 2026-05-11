import { clampDividerPercent } from '../state/pet-preferences';

interface ResolvePetFeedbackTargetOptions {
	cardRect: Pick<DOMRect, 'top' | 'height'>;
	clientY: number;
	dividerPercent: number;
}

export function resolvePetFeedbackTarget({
	cardRect,
	clientY,
	dividerPercent,
}: ResolvePetFeedbackTargetOptions): 'feedback-head-pat' | 'feedback-shy' {
	const clickOffsetY = clientY - cardRect.top;
	const headRegionRatio = clampDividerPercent(dividerPercent) / 100;

	return clickOffsetY <= cardRect.height * headRegionRatio
		? 'feedback-head-pat'
		: 'feedback-shy';
}
