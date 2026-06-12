// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createDefaultPetAppearanceConfig } from '../asset-store/pet-appearance';
import {
	applySavedAppearanceSources,
	createAppearancePreviewSources,
	createSuiteScopedAppearanceSources,
	createCustomizedSlots,
} from './pet-appearance-preferences';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';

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

	it('leaves missing optional suite-scoped slots blank for non-default suites instead of using system fallback images', () => {
		const sources = createSuiteScopedAppearanceSources({
			appearanceSources: {
				idle: 'data:image/png;base64,ganyu-idle',
			},
			suiteLibrary: {
				activeSuiteId: 'user-ganyu-suite',
				suites: [
					{
						id: 'default-suite',
						name: 'Default',
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
					{
						id: 'user-ganyu-suite',
						name: 'Q版甘雨',
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: 'data:image/png;base64,ganyu-idle',
						},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
				],
			},
		});

		expect(sources).toMatchObject({
			idle: 'data:image/png;base64,ganyu-idle',
			'feedback-thinking': '',
			expression: '',
			'expression-singing': '',
			'expression-crying': '',
			'expression-angry': '',
		});

		expect(
			createAppearancePreviewSources(
				applySavedAppearanceSources(createAppearance(), sources),
			),
		).toMatchObject({
			'feedback-thinking': '',
			expression: '',
			'expression-singing': '',
			'expression-crying': '',
			'expression-angry': '',
		});
	});

	it('keeps system expression fallback sources available for the default suite', () => {
		expect(
			createSuiteScopedAppearanceSources({
				appearanceSources: {},
				suiteLibrary: {
					activeSuiteId: 'default-suite',
					suites: [
						{
							id: 'default-suite',
							name: 'Default',
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			}),
		).toEqual({});
	});
});
