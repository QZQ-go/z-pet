// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { resolvePetFeedbackTarget } from './pet-feedback-target';

describe('pet-feedback-target', () => {
	it('resolves head-pat when the pointer lands within the configured head region', () => {
		expect(
			resolvePetFeedbackTarget({
				cardRect: {
					top: 30,
					height: 160,
				} as DOMRect,
				clientY: 40,
				dividerPercent: 40,
			}),
		).toBe('feedback-head-pat');
	});

	it('resolves shy when the pointer lands below the configured head region', () => {
		expect(
			resolvePetFeedbackTarget({
				cardRect: {
					top: 30,
					height: 160,
				} as DOMRect,
				clientY: 140,
				dividerPercent: 40,
			}),
		).toBe('feedback-shy');
	});
});
