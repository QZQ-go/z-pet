import { clampDividerPercent } from '../state/pet-preferences';

export function isPetClickSource(source: string | undefined): source is 'pet-click.head' | 'pet-click.body' {
	return source === 'pet-click.head' || source === 'pet-click.body';
}

interface ResolvePetFeedbackTargetOptions {
	cardRect: Pick<DOMRect, 'top' | 'height'>;
	clientY: number;
	dividerPercent: number;
}

export function resolvePetFeedbackTarget({
	cardRect,
	clientY,
	dividerPercent,
}: ResolvePetFeedbackTargetOptions): 'pet-click.head' | 'pet-click.body' {
	const clickOffsetY = clientY - cardRect.top;
	const headRegionRatio = clampDividerPercent(dividerPercent) / 100;

	return clickOffsetY <= cardRect.height * headRegionRatio
		? 'pet-click.head'
		: 'pet-click.body';
}
