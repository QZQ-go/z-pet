import { describe, expect, it } from 'vitest';
import { bounceCurve, rest } from './touch-bounce';

describe('touch-bounce trial', () => {
	it('reaches the two reference poses before settling', () => {
		const sample = bounceCurve('B', 1, 0.5, rest);
		expect(sample(0)).toEqual(rest);
		expect(sample(60 / 260)).toEqual({ y: 0, tilt: 0, squeeze: 0.02 });
		expect(sample(150 / 260).squeeze).toBeCloseTo(-0.006);
		expect(sample(1)).toEqual(rest);
	});

	it('lifts A without deforming and tilts C away from each side', () => {
		expect(bounceCurve('A', 1, 0, rest)(0.35)).toEqual({ y: -2.4, squeeze: 0, tilt: 0 });
		const tilt = (x: number) => bounceCurve('C', 1, x, rest)(60 / 260).tilt;
		expect(tilt(0.5)).toBe(0);
		expect(tilt(0.25)).toBeGreaterThan(0);
		expect(tilt(0.75)).toBe(-tilt(0.25));
	});

	it.each(['A', 'B', 'C'] as const)('keeps %s continuous and bounded under rapid taps at maximum strength', mode => {
		let pose = rest;
		for (let i = 0; i < 100; ++i) {
			const sample = bounceCurve(mode, 2, i % 2, pose);
			expect(sample(0)).toEqual(pose);
			pose = sample((i % 37 + 1) / 100);
			expect(Math.abs(pose.y)).toBeLessThanOrEqual(6);
			expect(Math.abs(pose.squeeze)).toBeLessThanOrEqual(0.05);
			expect(Math.abs(pose.tilt)).toBeLessThanOrEqual(4);
			expect(sample(1.1)).toEqual(rest);
		}
	});
});
