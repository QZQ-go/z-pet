// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createDefaultPetAppearanceConfig } from './pet-appearance';
import {
	applySavedAppearanceSources,
	createAppearancePreviewSources,
	createCustomizedSlots,
} from './pet-appearance-preferences';

function createAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: '/idle.webp',
		working: '/working.webp',
		'rest-phone': '/rest-phone.webp',
		'rest-tiptoe': '/rest-tiptoe.webp',
		'rest-popsicle': '/rest-popsicle.webp',
		'rest-looking': '/rest-looking.webp',
		'feedback-head-pat': '/feedback-head-pat.webp',
		'feedback-shy': '/feedback-shy.webp',
		'feedback-phone-call': '/feedback-phone-call.webp',
	});
}

describe('pet-appearance-preferences', () => {
	it('applies saved appearance overrides by slot', () => {
		const appearance = applySavedAppearanceSources(createAppearance(), {
			idle: 'data:image/png;base64,idle',
			'feedback-shy': 'data:image/png;base64,shy',
		});

		expect(createAppearancePreviewSources(appearance)).toMatchObject({
			idle: 'data:image/png;base64,idle',
			'feedback-shy': 'data:image/png;base64,shy',
			working: '/working.webp',
		});
	});

	it('reports which visual slots are customized', () => {
		expect(
			createCustomizedSlots({
				idle: 'data:image/png;base64,idle',
				'rest-phone': 'data:image/png;base64,phone',
			}),
		).toEqual({
			idle: true,
			'rest-phone': true,
		});
	});
});
