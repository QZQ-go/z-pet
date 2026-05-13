// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { resolvePetFeedbackTarget } from './pet-feedback-target';

describe('pet-feedback-target', () => {
	it('resolves the head click token when the pointer lands within the configured head region', () => {
		expect(
			resolvePetFeedbackTarget({
				cardRect: {
					top: 30,
					height: 160,
				} as DOMRect,
				clientY: 40,
				dividerPercent: 40,
			}),
		).toBe('pet-click.head');
	});

	it('resolves the body click token when the pointer lands below the configured head region', () => {
		expect(
			resolvePetFeedbackTarget({
				cardRect: {
					top: 30,
					height: 160,
				} as DOMRect,
				clientY: 140,
				dividerPercent: 40,
			}),
		).toBe('pet-click.body');
	});
});
