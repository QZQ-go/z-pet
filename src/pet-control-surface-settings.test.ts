// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createPetControlSurfaceSettings } from './pet-control-surface-settings';
import { loadPetPreferences, savePetPreferences } from './pet-preferences';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';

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
	it('resets embedded settings while preserving unrelated persisted preferences', () => {
		const storage = createStorageStub();
		savePetPreferences(storage, {
			petScale: 1,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			appearanceSources: {
				idle: 'data:image/png;base64,idle',
			},
			terminalActionGroupSettings: {
				'rest-phone': {
					durationMs: 6_500,
					actionType: 'sway',
				},
			},
			dividerPercent: 35,
		});

		const settings = createPetControlSurfaceSettings({
			preferencesStorage: storage,
			initialRestConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			initialAppearanceSources: {
				idle: 'data:image/png;base64,idle',
			},
			initialAppearancePreviewSources: {
				idle: '/idle.webp',
				working: '/working.webp',
				'rest-phone': '/rest-phone.webp',
				'rest-tiptoe': '/rest-tiptoe.webp',
				'rest-popsicle': '/rest-popsicle.webp',
				'rest-looking': '/rest-looking.webp',
				'feedback-head-pat': '/feedback-head-pat.webp',
				'feedback-shy': '/feedback-shy.webp',
				'feedback-phone-call': '/feedback-phone-call.webp',
			},
		});

		settings.reset();

		expect(settings.getRestConfig()).toEqual(DEFAULT_PET_REST_CONFIG);
		expect(settings.getAppearanceSources()).toEqual({});
		expect(loadPetPreferences(storage).dividerPercent).toBe(35);
		expect(loadPetPreferences(storage).terminalActionGroupSettings).toEqual({
			'rest-phone': {
				durationMs: 6_500,
				actionType: 'sway',
			},
		});
	});

	it('updates appearance overrides and preview sources together', () => {
		const settings = createPetControlSurfaceSettings({
			preferencesStorage: createStorageStub(),
			initialRestConfig: DEFAULT_PET_REST_CONFIG,
			initialAppearanceSources: {},
			initialAppearancePreviewSources: {
				idle: '/idle.webp',
				working: '/working.webp',
				'rest-phone': '/rest-phone.webp',
				'rest-tiptoe': '/rest-tiptoe.webp',
				'rest-popsicle': '/rest-popsicle.webp',
				'rest-looking': '/rest-looking.webp',
				'feedback-head-pat': '/feedback-head-pat.webp',
				'feedback-shy': '/feedback-shy.webp',
				'feedback-phone-call': '/feedback-phone-call.webp',
			},
		});

		settings.setAppearanceSource('idle', 'data:image/png;base64,next-idle');

		expect(settings.getAppearanceSources()).toEqual({
			idle: 'data:image/png;base64,next-idle',
		});
		expect(settings.getAppearancePreviewSources().idle).toBe('data:image/png;base64,next-idle');
	});
});
