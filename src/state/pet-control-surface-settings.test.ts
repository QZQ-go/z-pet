// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createPetControlSurfaceSettings } from './pet-control-surface-settings';
import { createPetPreferencesService } from './pet-preferences-service';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';

function createStorageStub(): Storage {
	const map = new Map<string, string>();

	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

describe('pet-control-surface-settings', () => {
	it('uses the service to preserve unrelated fields during reset', () => {
		const storage = createStorageStub();
		const preferencesService = createPetPreferencesService({ storage });
		preferencesService.setDividerPercent(35);
		preferencesService.setActionEditorActionGroupSetting('rest-phone', {
			durationMs: 6_500,
			selectedAppliedActionId: null,
		});
		preferencesService.setGalleryItems([
			{
				id: 'gallery-1',
				name: 'Quiet idle',
				originalImageName: 'quiet-idle.png',
				suiteId: 'default-suite',
				userImageName: '安静待机',
				src: 'data:image/png;base64,gallery-idle',
			},
		]);

		const settings = createPetControlSurfaceSettings({
			preferencesService,
			resolveAppearancePreviewSources() {
				return {
				idle: '/idle.webp',
				working: '/working.webp',
				'rest-phone': '/rest-phone.webp',
				'rest-tiptoe': '/rest-tiptoe.webp',
				'rest-popsicle': '/rest-popsicle.webp',
				'rest-looking': '/rest-looking.webp',
				'feedback-head-pat': '/feedback-head-pat.webp',
				'feedback-shy': '/feedback-shy.webp',
				'feedback-phone-call': '/feedback-phone-call.webp',
				};
			},
		});

		settings.reset();

		expect(settings.getRestConfig()).toEqual(DEFAULT_PET_REST_CONFIG);
		expect(settings.getAppearanceSources()).toEqual({});
		expect(preferencesService.getSnapshot().dividerPercent).toBe(35);
		expect(preferencesService.getSnapshot().galleryItems).toEqual([
			{
				id: 'gallery-1',
				name: 'Quiet idle',
				originalImageName: 'quiet-idle.png',
				suiteId: 'default-suite',
				userImageName: '安静待机',
				src: 'data:image/png;base64,gallery-idle',
			},
		]);
		expect(preferencesService.getSnapshot().actionEditorActionGroupSettings).toEqual({
			'rest-phone': {
				durationMs: 6_500,
				selectedAppliedActionId: null,
			},
		});
		expect(preferencesService.getSnapshot().restConfig).toEqual(DEFAULT_PET_REST_CONFIG);
		expect(preferencesService.getSnapshot().appearanceSources).toEqual({});
	});

	it('updates appearance overrides and preview sources together', () => {
		const preferencesService = createPetPreferencesService({
			storage: createStorageStub(),
		});

		const settings = createPetControlSurfaceSettings({
			preferencesService,
			resolveAppearancePreviewSources() {
				return {
				idle: '/idle.webp',
				working: '/working.webp',
				'rest-phone': '/rest-phone.webp',
				'rest-tiptoe': '/rest-tiptoe.webp',
				'rest-popsicle': '/rest-popsicle.webp',
				'rest-looking': '/rest-looking.webp',
				'feedback-head-pat': '/feedback-head-pat.webp',
				'feedback-shy': '/feedback-shy.webp',
				'feedback-phone-call': '/feedback-phone-call.webp',
				};
			},
		});

		settings.setAppearanceSource('idle', 'data:image/png;base64,next-idle');

		expect(settings.getAppearanceSources()).toEqual({
			idle: 'data:image/png;base64,next-idle',
		});
		expect(settings.getAppearancePreviewSources().idle).toBe('data:image/png;base64,next-idle');
	});

	it('re-syncs embedded settings from the latest shared snapshot after reload', () => {
		const storage = createStorageStub();
		const preferencesService = createPetPreferencesService({ storage });

		const settings = createPetControlSurfaceSettings({
			preferencesService,
			resolveAppearancePreviewSources() {
				return {
				idle: '/idle.webp',
				working: '/working.webp',
				'rest-phone': '/rest-phone.webp',
				'rest-tiptoe': '/rest-tiptoe.webp',
				'rest-popsicle': '/rest-popsicle.webp',
				'rest-looking': '/rest-looking.webp',
				'feedback-head-pat': '/feedback-head-pat.webp',
				'feedback-shy': '/feedback-shy.webp',
				'feedback-phone-call': '/feedback-phone-call.webp',
				};
			},
		});

		storage.setItem('z-pet:preferences', JSON.stringify({
			petScale: 1,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			appearanceSources: {
				idle: 'data:image/png;base64,external-idle',
			},
			dividerPercent: 35,
		}));
		preferencesService.reloadFromStorage();

		expect(settings.getRestConfig()).toEqual({
			...DEFAULT_PET_REST_CONFIG,
			idleRestDelayMs: 12_000,
			restDurationMs: 4_500,
		});
		expect(settings.getAppearanceSources()).toEqual({
			idle: 'data:image/png;base64,external-idle',
		});
		expect(settings.getAppearancePreviewSources().idle).toBe('data:image/png;base64,external-idle');
	});

	it('falls back to the latest shared preview source after a customization is removed', () => {
		const preferencesService = createPetPreferencesService({
			storage: createStorageStub(),
		});
		let previewSources = {
			idle: 'data:image/png;base64,boot-custom-idle',
			working: '/working.webp',
			'rest-phone': '/rest-phone.webp',
			'rest-tiptoe': '/rest-tiptoe.webp',
			'rest-popsicle': '/rest-popsicle.webp',
			'rest-looking': '/rest-looking.webp',
			'feedback-head-pat': '/feedback-head-pat.webp',
			'feedback-shy': '/feedback-shy.webp',
			'feedback-phone-call': '/feedback-phone-call.webp',
		};

		const settings = createPetControlSurfaceSettings({
			preferencesService,
			resolveAppearancePreviewSources() {
				return previewSources;
			},
		});

		settings.setAppearanceSource('idle', 'data:image/png;base64,next-idle');
		previewSources = {
			...previewSources,
			idle: '/idle.webp',
		};

		settings.resetAppearanceSource('idle');

		expect(settings.getAppearanceSources()).toEqual({});
		expect(settings.getAppearancePreviewSources().idle).toBe('/idle.webp');
	});
});
