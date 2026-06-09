// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import {
	resolveMaxPetScaleForScreenHeight,
	resolvePetLayoutContract,
	resolvePetResizeEditorSliderWindowLayout,
	resolvePetScaleFromWindowSize,
} from './layout';

describe('pet-layout', () => {
	it('returns the centered default layout contract at scale 1', () => {
		expect(resolvePetLayoutContract(1, false)).toEqual({
			safeInsets: {
				top: 72,
				right: 72,
				bottom: 72,
				left: 72,
			},
			controlAllowance: {
				width: 0,
				height: 0,
			},
			subjectFrameSize: {
				width: 320,
				height: 440,
			},
			subjectFrameOffset: {
				x: 72,
				y: 72,
			},
			subjectFrameCenter: {
				x: 232,
				y: 292,
			},
			windowSize: {
				width: 464,
				height: 584,
			},
		});
	});

	it('derives an editing scale from the outer window size while respecting min and max bounds', () => {
		expect(
			resolvePetScaleFromWindowSize(
				{
					width: 624,
					height: 918,
				},
				2,
				true,
			),
		).toBeCloseTo(1.5, 2);
	});

	it('keeps 100 percent available when the edit layout fits on the current screen', () => {
		expect(resolvePetLayoutContract(1, true).windowSize.height).toBeLessThanOrEqual(827);
		expect(resolveMaxPetScaleForScreenHeight(827)).toBeGreaterThanOrEqual(1);
	});

	it('budgets the Windows slider resize editor for the separate bottom controls cluster', () => {
		expect(resolvePetResizeEditorSliderWindowLayout(1)).toEqual({
			width: 464,
			height: 692,
		});
	});
});
