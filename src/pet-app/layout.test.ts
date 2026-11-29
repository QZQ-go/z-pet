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
				top: 36,
				right: 36,
				bottom: 36,
				left: 36,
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
				x: 36,
				y: 36,
			},
			subjectFrameCenter: {
				x: 196,
				y: 256,
			},
			windowSize: {
				width: 392,
				height: 512,
			},
		});
	});

	it('expands the layout contract while a local overlay needs safe room', () => {
		expect(resolvePetLayoutContract(1, false, "interactive-overlay")).toEqual(
			expect.objectContaining({
				safeInsets: {
					top: 72,
					right: 72,
					bottom: 72,
					left: 72,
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
			}),
		);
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
				"resize-editing",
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

	it("expands the window envelope for a square suite's calibrated visible width", () => {
		const calibration = { visibleWidth: 400, visibleHeight: 400 };
		const layout = resolvePetLayoutContract(1, false, undefined, calibration);

		expect(layout.windowSize).toEqual({ width: 472, height: 512 });
		expect(layout.subjectFrameOffset).toEqual({ x: 76, y: 36 });
		expect(resolvePetResizeEditorSliderWindowLayout(1, calibration).width).toBe(544);
	});

	it("derives resize scale from the calibrated visual envelope", () => {
		expect(
			resolvePetScaleFromWindowSize(
				{ width: 600, height: 1000 },
				2,
				true,
				"resize-editing",
				{ visibleWidth: 400, visibleHeight: 400 },
			),
		).toBeCloseTo(1.14, 2);
		expect(
			resolveMaxPetScaleForScreenHeight(1000, { visibleWidth: 400, visibleHeight: 400 }, 350),
		).toBeCloseTo(0.515, 2);
		expect(
			resolveMaxPetScaleForScreenHeight(420, { visibleWidth: 400, visibleHeight: 400 }, 560),
		).toBeCloseTo(0.527, 2);
	});
});
