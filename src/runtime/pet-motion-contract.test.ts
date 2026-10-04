import { describe, expect, it } from 'vitest';
import {
	PET_ACTION_EFFECT_PRESET_PRESENTATIONS,
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	PET_MOTION_PRESET_LAYERS,
	PET_MOTION_PRESET_ONCE_DURATIONS_MS,
	UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS,
	getPetActionEffectPresetLabel,
	getPetActionEffectPresetPresentation,
	getPetMotionPresetLayer,
	getRequiredMotionDurationMsForPresets,
	checkRuntimeActionMotionContract,
	filterPetActionEffectPresets,
	isRuntimeOnceSafeEffectPreset,
	validateRuntimeActionMotionContract,
	type PetActionEffectPreset,
} from './pet-motion-contract';

const allPresets = Object.keys(PET_ACTION_EFFECT_PRESET_SEMANTICS) as PetActionEffectPreset[];

describe('pet motion contract', () => {
	it('declares a canonical layer for every effect preset', () => {
		expect(allPresets).toEqual([
			'translate-y-bob',
			'scale-pulse',
			'micro-tilt',
			'overshoot-bounce',
			'freeze-then-release',
			'peek-hide-reveal',
			'soft-opacity-breath',
			'alert-pop',
		]);

		for (const preset of allPresets) {
			expect(PET_MOTION_PRESET_LAYERS[preset], `Expected ${preset} to declare a layer`).toBeDefined();
			expect(getPetMotionPresetLayer(preset)).toBe(PET_MOTION_PRESET_LAYERS[preset]);
		}
	});

	it('keeps image-layer opacity out of runtime once actions', () => {
		expect(UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS).toEqual(['soft-opacity-breath']);
		expect(isRuntimeOnceSafeEffectPreset('soft-opacity-breath')).toBe(false);
		expect(isRuntimeOnceSafeEffectPreset('overshoot-bounce')).toBe(true);
	});

	it('declares once animation durations for every runtime-once-safe preset', () => {
		for (const preset of allPresets) {
			if (!isRuntimeOnceSafeEffectPreset(preset)) {
				continue;
			}

			expect(PET_MOTION_PRESET_ONCE_DURATIONS_MS[preset], `Expected ${preset} once duration`).toBeGreaterThan(0);
		}
	});

	it('keeps labels available outside the review model', () => {
		expect(getPetActionEffectPresetLabel('scale-pulse')).toBe('轻微缩放');
	});

	it('declares user-readable presentation metadata for every effect preset', () => {
		for (const preset of allPresets) {
			const presentation = PET_ACTION_EFFECT_PRESET_PRESENTATIONS[preset];

			expect(presentation.summary, `Expected ${preset} presentation summary`).toBe(
				PET_ACTION_EFFECT_PRESET_SEMANTICS[preset].label,
			);
			expect(presentation.properties.length, `Expected ${preset} presentation properties`).toBeGreaterThan(0);

			for (const property of presentation.properties) {
				expect(property, `Expected ${preset} property to stay qualitative`).not.toMatch(
					/px|deg|%|clip-path|transform|rotate|filter|opacity|scale/i,
				);
			}

			expect(['subtle', 'noticeable', 'strong'], `Expected ${preset} intensity token`).toContain(
				presentation.intensity,
			);
			expect(getPetActionEffectPresetPresentation(preset)).toBe(presentation);
		}
	});

	it('accepts safe runtime once action definitions', () => {
		expect(() => validateRuntimeActionMotionContract({
			actionId: 'expression-pop',
			effectPresets: ['overshoot-bounce', 'scale-pulse'],
			playbackType: 'once',
			durationMs: 1600,
		})).not.toThrow();
	});

	it('rejects runtime once actions that use unsafe image-layer presets', () => {
		expect(() => validateRuntimeActionMotionContract({
			actionId: 'unsafe-blink',
			effectPresets: ['soft-opacity-breath'],
			playbackType: 'once',
			durationMs: 1200,
		})).toThrow('unsafe-blink uses runtime-once-unsafe motion preset soft-opacity-breath.');
	});

	it('returns typed failure reasons for runtime action compatibility checks', () => {
		expect(checkRuntimeActionMotionContract({
			actionId: 'unsafe-blink',
			effectPresets: ['soft-opacity-breath'],
			playbackType: 'once',
			durationMs: 1200,
		})).toMatchObject({
			ok: false,
			reasonCode: 'runtime-once-unsafe-preset',
			requiredDurationMs: 1000,
		});

		expect(checkRuntimeActionMotionContract({
			actionId: 'too-short-peek',
			effectPresets: ['peek-hide-reveal'],
			playbackType: 'once',
			durationMs: 900,
		})).toMatchObject({
			ok: false,
			reasonCode: 'duration-too-short',
			requiredDurationMs: 1100,
		});
	});

	it('rejects runtime once actions shorter than their required motion duration', () => {
		expect(() => validateRuntimeActionMotionContract({
			actionId: 'too-short-peek',
			effectPresets: ['peek-hide-reveal'],
			playbackType: 'once',
			durationMs: 900,
		})).toThrow('too-short-peek duration 900ms is shorter than required motion duration 1100ms.');
	});

	it('returns required duration for selected action presets', () => {
		expect(getRequiredMotionDurationMsForPresets(['overshoot-bounce', 'scale-pulse'])).toBe(980);
		expect(getRequiredMotionDurationMsForPresets(['peek-hide-reveal', 'alert-pop'])).toBe(1100);
	});

	it('filters only disabled loop presets while preserving once motion semantics', () => {
		const presets: PetActionEffectPreset[] = ['peek-hide-reveal', 'micro-tilt', 'alert-pop'];

		expect(filterPetActionEffectPresets(presets, {
			playbackMode: 'loop',
			disabledLoopEffectPresets: ['peek-hide-reveal', 'alert-pop'],
		})).toEqual(['micro-tilt']);

		expect(filterPetActionEffectPresets(presets, {
			playbackMode: 'once',
			disabledLoopEffectPresets: ['peek-hide-reveal', 'alert-pop'],
		})).toEqual(presets);
	});
});
