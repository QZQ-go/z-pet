import { describe, expect, it } from 'vitest';
import {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	PET_MOTION_PRESET_ONCE_DURATIONS_MS,
	PET_MOTION_PRESET_LOOP_DURATIONS_MS,
	UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS,
} from './runtime/pet-motion-contract';
import { getBuiltInPetActionTemplateEntries } from './runtime/pet-action-template-registry';
import {
	styles,
	runtimeOnceActionPresets,
	oncePresetCssContracts,
	expectRuleContains,
	expectNoRule,
	getKeyframesThroughNextBlock,
	getAnimationDurationMs,
} from './styles-contract-test-helper';

describe('runtime motion styles contract', () => {
	it('composes runtime sleepy-float through independent frame and image layers', () => {
		const bobLoopSelector = '.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-bob';
		const bobOnceSelector = '.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-bob';
		const opacityLoopSelector = '.pet-stage[data-pet-effect-presets~="soft-opacity-breath"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image';
		const opacityOnceSelector = '.pet-stage[data-pet-effect-presets~="soft-opacity-breath"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image';

		expectRuleContains(bobLoopSelector, [
			/animation:\s*pet-action-review-bob-loop\s+2\.8s\s+ease-in-out\s+infinite;/,
		]);
		expectRuleContains(bobOnceSelector, [
			/animation:\s*pet-action-review-bob-once\s+780ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains(opacityLoopSelector, [
			/animation:\s*pet-action-review-opacity-loop\s+2\.6s\s+ease-in-out\s+infinite;/,
		]);
		expectRuleContains(opacityOnceSelector, [
			/animation:\s*pet-action-review-opacity-once\s+1s\s+ease-in-out\s+1\s+both;/,
		]);
		expectNoRule('.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-effect-presets~="soft-opacity-breath"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-effect-presets~="soft-opacity-breath"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
	});

	it('keeps same-frame runtime presets on separate sublayers so current combinations compose', () => {
		const bobOnceSelector = '.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-bob';
		const freezeOnceSelector = '.pet-stage[data-pet-effect-presets~="freeze-then-release"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-freeze';
		const alertOnceSelector = '.pet-stage[data-pet-effect-presets~="alert-pop"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-alert';

		expectRuleContains(bobOnceSelector, [
			/animation:\s*pet-action-review-bob-once\s+780ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains(freezeOnceSelector, [
			/animation:\s*pet-action-review-freeze-once\s+1\.2s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains(alertOnceSelector, [
			/animation:\s*pet-action-review-alert-once\s+780ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
		]);
		expectNoRule('.pet-stage[data-pet-effect-presets~="translate-y-bob"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame');
		expectNoRule('.pet-stage[data-pet-effect-presets~="freeze-then-release"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame');
		expectNoRule('.pet-stage[data-pet-effect-presets~="alert-pop"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame');
	});

	it('maps every runtime preset playback selector to its layer-owned target', () => {
		const cases = [
			{
				preset: 'translate-y-bob',
				target: '.pet-motion-frame-bob',
				loop: /animation:\s*pet-action-review-bob-loop\s+2\.8s\s+ease-in-out\s+infinite;/,
				once: /animation:\s*pet-action-review-bob-once\s+780ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'scale-pulse',
				target: '.pet-motion-scale',
				loop: /animation:\s*pet-action-review-scale-loop\s+2\.2s\s+ease-in-out\s+infinite;/,
				once: /animation:\s*pet-action-review-scale-once\s+900ms\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'micro-tilt',
				target: '.pet-motion-tilt',
				loop: /animation:\s*pet-action-review-tilt-loop\s+1\.8s\s+ease-in-out\s+infinite;/,
				once: /animation:\s*pet-action-review-tilt-once\s+900ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'overshoot-bounce',
				target: '.pet-motion-frame-overshoot',
				loop: /animation:\s*pet-action-review-overshoot-loop\s+1\.8s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+infinite;/,
				once: /animation:\s*pet-action-review-overshoot-once\s+980ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'freeze-then-release',
				target: '.pet-motion-frame-freeze',
				loop: /animation:\s*pet-action-review-freeze-loop\s+2\.2s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+infinite;/,
				once: /animation:\s*pet-action-review-freeze-once\s+1\.2s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'peek-hide-reveal',
				target: '.pet-motion-mask',
				loop: /animation:\s*pet-action-review-peek-loop\s+1\.8s\s+cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)\s+infinite;/,
				once: /animation:\s*pet-action-review-peek-once\s+1\.1s\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
			},
			{
				preset: 'soft-opacity-breath',
				target: '.pet-image',
				loop: /animation:\s*pet-action-review-opacity-loop\s+2\.6s\s+ease-in-out\s+infinite;/,
				once: /animation:\s*pet-action-review-opacity-once\s+1s\s+ease-in-out\s+1\s+both;/,
			},
			{
				preset: 'alert-pop',
				target: '.pet-motion-frame-alert',
				loop: /animation:\s*pet-action-review-alert-loop\s+1\.3s\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+infinite;/,
				once: /animation:\s*pet-action-review-alert-once\s+780ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
			},
		] as const;

		for (const { preset, target, loop, once } of cases) {
			expectRuleContains(`.pet-stage[data-pet-effect-presets~="${preset}"][data-pet-playback-mode="loop"] .pet-card__face[data-pet-face-visibility="visible"] ${target}`, [loop]);
			expectRuleContains(`.pet-stage[data-pet-effect-presets~="${preset}"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] ${target}`, [once]);
			expect(getAnimationDurationMs(loop)).toBe(PET_MOTION_PRESET_LOOP_DURATIONS_MS[preset]);
		}
	});

	it('adds runtime applied-action selectors on canonical motion layers without leaking playground hooks into the live pet stage', () => {
		expectRuleContains('.pet-stage[data-pet-effect-presets~="overshoot-bounce"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame-overshoot', [
			/animation:\s*pet-action-review-overshoot-once\s+980ms\s+cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains('.pet-stage[data-pet-effect-presets~="micro-tilt"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-tilt', [
			/animation:\s*pet-action-review-tilt-once\s+900ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains('.pet-stage[data-pet-effect-presets~="peek-hide-reveal"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-mask', [
			/animation:\s*pet-action-review-peek-once\s+1\.1s\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
		]);
		expectRuleContains('.pet-stage[data-pet-effect-presets~="scale-pulse"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-motion-scale', [
			/animation:\s*pet-action-review-scale-once\s+900ms\s+cubic-bezier\(0\.2,\s*0\.9,\s*0\.2,\s*1\)\s+1\s+both;/,
		]);
		expectNoRule('.pet-stage[data-pet-effect-presets~="overshoot-bounce"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="micro-tilt"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="peek-hide-reveal"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="scale-pulse"][data-pet-playback-mode="once"] .pet-card__face[data-pet-face-visibility="visible"] .pet-image');
		expectNoRule('.pet-stage[data-pet-effect-presets~="overshoot-bounce"][data-pet-playback-mode="once"] .pet-card:not(.pet-card--flipping) .pet-card__flip-layer');
		expectNoRule('.pet-stage[data-pet-effect-presets~="micro-tilt"][data-pet-playback-mode="once"] .pet-card:not(.pet-card--flipping)');
		expect(styles).not.toMatch(/\.pet-stage[^\n]*pet-playground-action-review__/);
	});

	it('keeps applied-action compositing hints off the base pet image layer', () => {
		expect(styles).not.toMatch(/\.pet-stage\[data-pet-effect-presets\]\s+\.pet-image\s*{[\s\S]*will-change:/);
		expect(styles).toMatch(/\.pet-stage\[data-pet-effect-presets\]\s+\.pet-motion-scale,[\s\S]*\.pet-stage\[data-pet-effect-presets\]\s+\.pet-motion-mask\s*{[\s\S]*will-change:\s*transform,\s*opacity,\s*filter,\s*clip-path;/);
	});

	it('lets the live peek-once action settle back to a neutral end pose', () => {
		expect(styles).toMatch(/@keyframes\s+pet-action-review-peek-once\s*{[\s\S]*100%\s*{[\s\S]*clip-path:\s*inset\(0\s+0\s+0\s+0\s+round\s+18px\);[\s\S]*transform:\s*translateX\(0\);[\s\S]*}/);
	});

	it('verifies runtime once-action handoff metadata against CSS actionEditor poses', () => {
		expect(runtimeOnceActionPresets.length).toBeGreaterThan(0);

		for (const preset of runtimeOnceActionPresets) {
			const handoff = PET_ACTION_EFFECT_PRESET_SEMANTICS[preset].handoff;
			const cssContract = oncePresetCssContracts[preset];

			expect(handoff, `Expected ${preset} to declare semantic handoff metadata`).toBeDefined();
			expect(cssContract, `Expected ${preset} to declare CSS handoff adapter`).toBeDefined();

			if (!handoff || !cssContract) {
				continue;
			}

			const keyframes = getKeyframesThroughNextBlock(cssContract.keyframesName, cssContract.keyframesUntil);

			for (const property of handoff.ownsProperties) {
				const neutralExpectation = cssContract.neutralProperties[property];

				expect(neutralExpectation, `Expected ${preset} CSS adapter to declare neutral ${property}`).toBeDefined();

				if (!neutralExpectation) {
					continue;
				}

				expect(keyframes, `Expected ${preset} to neutralize ${property} at 100%`).toMatch(neutralExpectation);
			}
		}
	});

	it('keeps runtime once-action CSS animation durations within action durations', () => {
		const runtimeOnceActions = getBuiltInPetActionTemplateEntries().filter(
			(entry) => entry.runtimeRegistered && !entry.isFallbackAnchor && entry.definition.motion.playbackType === 'once',
		);

		expect(runtimeOnceActions.length).toBeGreaterThan(0);

		for (const action of runtimeOnceActions) {
			for (const preset of action.definition.motion.effectPresets) {
				const cssContract = oncePresetCssContracts[preset];

				expect(cssContract, `Expected ${action.definition.id}/${preset} to have a CSS duration contract`).toBeDefined();

				if (!cssContract) {
					continue;
				}

				const durationMs = getAnimationDurationMs(cssContract.onceAnimation);

				expect(durationMs).toBe(PET_MOTION_PRESET_ONCE_DURATIONS_MS[preset]);
				expect(durationMs, `Expected ${preset} CSS once animation to fit inside ${action.definition.id} duration`).toBeLessThanOrEqual(action.definition.motion.motionCycleMs);
			}
		}
	});

	it('keeps runtime once actions off image-layer base animation presets', () => {
		for (const preset of UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS) {
			expect(runtimeOnceActionPresets).not.toContain(preset);
		}
	});

	it('lets the live tilt-once action settle back to a neutral end pose', () => {
		const tiltOnceKeyframes = styles.match(
			/@keyframes\s+pet-action-review-tilt-once\s*{[\s\S]*?}\s*@keyframes\s+pet-action-review-overshoot-loop/,
		);

		expect(tiltOnceKeyframes, 'Expected tilt-once keyframes block').not.toBeNull();
		expect(tiltOnceKeyframes?.[0]).toMatch(/100%\s*{[\s\S]*transform:\s*rotate\(0deg\);[\s\S]*}/);
	});

	it('lets the live alert-once action settle without stacking extra rotation over base sway', () => {
		const alertOnceKeyframes = styles.match(
			/@keyframes\s+pet-action-review-alert-once\s*{[\s\S]*?}\s*@keyframes\s+pet-action-review-alert-halo/,
		);

		expect(alertOnceKeyframes, 'Expected alert-once keyframes block').not.toBeNull();
		expect(alertOnceKeyframes?.[0]).toMatch(/100%\s*{[\s\S]*transform:\s*translateY\(0\)\s+scale\(1\);[\s\S]*rotate:\s*0deg;/);
		expect(alertOnceKeyframes?.[0]).not.toMatch(/100%\s*{[\s\S]*rotate:\s*-1deg;/);
	});

	it('lets freeze-once settle before applied-action cleanup removes the motion layer', () => {
		const freezeOnceKeyframes = styles.match(
			/@keyframes\s+pet-action-review-freeze-once\s*{[\s\S]*?}\s*@keyframes\s+pet-action-review-peek-loop/,
		);

		expect(freezeOnceKeyframes, 'Expected freeze-once keyframes block').not.toBeNull();
		expect(styles).not.toMatch(/pet-action-review-freeze-once\s+1\.2s\s+steps\(1,\s*end\)/);
		expect(freezeOnceKeyframes?.[0]).toMatch(/82%,\s*100%\s*{[\s\S]*transform:\s*translateY\(0\);[\s\S]*filter:\s*saturate\(1\);[\s\S]*}/);
	});

	it('lets the live overshoot-once action settle without stacking extra rotation over base sway', () => {
		const overshootOnceKeyframes = styles.match(
			/@keyframes\s+pet-action-review-overshoot-once\s*{[\s\S]*?}\s*@keyframes\s+pet-action-review-freeze-loop/,
		);

		expect(overshootOnceKeyframes, 'Expected overshoot-once keyframes block').not.toBeNull();
		expect(overshootOnceKeyframes?.[0]).toMatch(/100%\s*{[\s\S]*transform:\s*translateY\(0\)\s+scale\(1\);[\s\S]*rotate:\s*0deg;/);
	});
});
