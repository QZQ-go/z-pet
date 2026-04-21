// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPetRuntimeRenderer } from './pet-runtime-renderer';
import {
	PET_FLIP_TO_IDLE_CLASS,
	PET_FLIP_TO_WORKING_CLASS,
	PET_FLIP_TRANSITION_CLASS,
	PET_FLIP_TRANSITION_MS,
} from './pet-runtime-contract';

function createRendererHarness() {
	document.body.innerHTML = `
		<div class="pet-stage pet--idle">
			<button class="pet-card pet-card--front-visible pet-card--idle" type="button">
				<span class="pet-card__face pet-card__face--front">
					<img class="pet-image" alt="front" src="/idle.png" />
				</span>
				<span class="pet-card__face pet-card__face--back">
					<img class="pet-image" alt="back" src="/idle.png" />
				</span>
			</button>
		</div>
	`;

	const stage = document.querySelector<HTMLElement>('.pet-stage');
	const card = document.querySelector<HTMLElement>('.pet-card');
	const frontFace = document.querySelector<HTMLElement>('.pet-card__face--front');
	const backFace = document.querySelector<HTMLElement>('.pet-card__face--back');

	if (!stage || !card || !frontFace || !backFace) {
		throw new Error('Renderer harness failed to mount');
	}

	return { stage, card, frontFace, backFace };
}

describe('pet-runtime-renderer', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	it('renders a stable non-flip mode immediately onto both faces', () => {
		const harness = createRendererHarness();
		const renderer = createPetRuntimeRenderer({
			stage: harness.stage,
			card: harness.card,
			frontFace: harness.frontFace,
			backFace: harness.backFace,
			getModeClass: (mode) => `pet--${mode}`,
			resolveSnapshot: (slot) => ({
				slot,
				assetKey: slot,
				src: `/${slot}.png`,
				hitTestSrc: `/${slot}.png`,
			}),
			getCurrentMode: () => 'working',
		});

		renderer.render({ mode: 'working', visualSlot: 'working', animateFlip: false, from: 'idle' });

		expect(harness.stage.className).toBe('pet-stage pet--working');
		expect(harness.card.classList.contains('pet-card--working')).toBe(true);
		expect(harness.card.classList.contains('pet-card--front-visible')).toBe(true);
		expect(harness.frontFace.querySelector('img')?.getAttribute('src')).toBe('/working.png');
		expect(harness.backFace.querySelector('img')?.getAttribute('src')).toBe('/working.png');
	});

	it('writes and clears applied action dataset attributes with each render', () => {
		const harness = createRendererHarness();
		const renderer = createPetRuntimeRenderer({
			stage: harness.stage,
			card: harness.card,
			frontFace: harness.frontFace,
			backFace: harness.backFace,
			getModeClass: (mode) => `pet--${mode}`,
			resolveSnapshot: (slot) => ({
				slot,
				assetKey: slot,
				src: `/${slot}.png`,
				hitTestSrc: `/${slot}.png`,
			}),
			getCurrentMode: () => 'feedback-shy',
		});

		renderer.render({
			mode: 'feedback-shy',
			visualSlot: 'feedback-shy',
			animateFlip: false,
			from: 'idle',
			appliedAction: {
				reviewActionId: 'panic-shake',
				mode: 'feedback-shy',
				triggerType: 'manual',
				label: '害羞抖动',
				effectPresets: ['alert-pop', 'micro-tilt'],
				playbackMode: 'once',
				definition: {
					id: 'panic-shake',
					group: 'mischievous',
					label: '害羞抖动',
					description: '在小尺寸下也能读清楚的害羞抖动。',
					baseSlot: 'feedback-shy',
					baseAssetSrc: '/feedback-shy.png',
					effectPresets: ['alert-pop', 'micro-tilt'],
					durationMs: 900,
					loopMode: 'once',
					requiresNewArt: true,
					notes: '测试用动作。',
				},
			},
		});

		expect(harness.stage.dataset.petAppliedActionId).toBe('panic-shake');
		expect(harness.stage.dataset.petAppliedActionLabel).toBe('害羞抖动');
		expect(harness.stage.dataset.petEffectPresets).toBe('alert-pop micro-tilt');
		expect(harness.stage.dataset.petPlaybackMode).toBe('once');

		renderer.render({
			mode: 'idle',
			visualSlot: 'idle',
			animateFlip: false,
			from: 'feedback-shy',
			appliedAction: null,
		});

		expect(harness.stage.dataset.petAppliedActionId).toBeUndefined();
		expect(harness.stage.dataset.petAppliedActionLabel).toBeUndefined();
		expect(harness.stage.dataset.petEffectPresets).toBeUndefined();
		expect(harness.stage.dataset.petPlaybackMode).toBeUndefined();
	});

	it('preloads the hidden face and completes a flip transition onto the landed side', async () => {
		const harness = createRendererHarness();
		let currentMode: 'idle' | 'feedback-head-pat' = 'feedback-head-pat';
		const renderer = createPetRuntimeRenderer({
			stage: harness.stage,
			card: harness.card,
			frontFace: harness.frontFace,
			backFace: harness.backFace,
			getModeClass: (mode) => `pet--${mode}`,
			resolveSnapshot: (slot) => ({
				slot,
				assetKey: slot,
				src: `/${slot}.png`,
				hitTestSrc: `/${slot}.png`,
			}),
			getCurrentMode: () => currentMode,
		});

		renderer.render({
			mode: 'feedback-head-pat',
			visualSlot: 'feedback-head-pat',
			animateFlip: true,
			from: 'idle',
		});

		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
		expect(harness.card.classList.contains(PET_FLIP_TO_WORKING_CLASS)).toBe(true);
		expect(harness.card.classList.contains(PET_FLIP_TO_IDLE_CLASS)).toBe(false);
		expect(harness.card.classList.contains('pet-card--back-visible')).toBe(true);
		expect(harness.backFace.querySelector('img')?.getAttribute('src')).toBe('/feedback-head-pat.png');

		expect(harness.stage.dataset.petAppliedActionId).toBeUndefined();
		expect(harness.stage.dataset.petEffectPresets).toBeUndefined();

		currentMode = 'feedback-head-pat';
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
		expect(harness.frontFace.querySelector('img')?.getAttribute('src')).toBe('/feedback-head-pat.png');
		expect(harness.backFace.querySelector('img')?.getAttribute('src')).toBe('/feedback-head-pat.png');
	});

	it('pre-arms applied action dataset attributes during the flip transition', async () => {
		const harness = createRendererHarness();
		let currentMode: 'idle' | 'feedback-head-pat' = 'feedback-head-pat';
		const renderer = createPetRuntimeRenderer({
			stage: harness.stage,
			card: harness.card,
			frontFace: harness.frontFace,
			backFace: harness.backFace,
			getModeClass: (mode) => `pet--${mode}`,
			resolveSnapshot: (slot) => ({
				slot,
				assetKey: slot,
				src: `/${slot}.png`,
				hitTestSrc: `/${slot}.png`,
			}),
			getCurrentMode: () => currentMode,
		});

		renderer.render({
			mode: 'feedback-head-pat',
			visualSlot: 'feedback-head-pat',
			animateFlip: true,
			from: 'idle',
			appliedAction: {
				reviewActionId: 'peek-out',
				mode: 'feedback-head-pat',
				triggerType: 'manual',
				label: '快乐摇摆',
				effectPresets: ['peek-hide-reveal', 'micro-tilt'],
				playbackMode: 'once',
				definition: {
					id: 'peek-out',
					group: 'mischievous',
					label: '快乐摇摆',
					description: '测试用动作。',
					baseSlot: 'feedback-head-pat',
					baseAssetSrc: '/feedback-head-pat.png',
					effectPresets: ['peek-hide-reveal', 'micro-tilt'],
					durationMs: 1500,
					loopMode: 'once',
					requiresNewArt: true,
					notes: '测试用动作。',
				},
			},
		});

		expect(harness.stage.dataset.petAppliedActionId).toBe('peek-out');
		expect(harness.stage.dataset.petAppliedActionLabel).toBe('快乐摇摆');
		expect(harness.stage.dataset.petEffectPresets).toBe('peek-hide-reveal micro-tilt');
		expect(harness.stage.dataset.petPlaybackMode).toBe('once');
		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);

		currentMode = 'feedback-head-pat';
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

		expect(harness.stage.dataset.petAppliedActionId).toBe('peek-out');
		expect(harness.stage.dataset.petAppliedActionLabel).toBe('快乐摇摆');
		expect(harness.stage.dataset.petEffectPresets).toBe('peek-hide-reveal micro-tilt');
		expect(harness.stage.dataset.petPlaybackMode).toBe('once');
	});

	it('marks the newly revealed face as visible as soon as the flip handoff starts', () => {
		const harness = createRendererHarness();
		const renderer = createPetRuntimeRenderer({
			stage: harness.stage,
			card: harness.card,
			frontFace: harness.frontFace,
			backFace: harness.backFace,
			getModeClass: (mode) => `pet--${mode}`,
			resolveSnapshot: (slot) => ({
				slot,
				assetKey: slot,
				src: `/${slot}.png`,
				hitTestSrc: `/${slot}.png`,
			}),
			getCurrentMode: () => 'feedback-head-pat',
		});

		renderer.render({
			mode: 'feedback-head-pat',
			visualSlot: 'feedback-head-pat',
			animateFlip: true,
			from: 'idle',
			appliedAction: {
				reviewActionId: 'peek-out',
				mode: 'feedback-head-pat',
				triggerType: 'manual',
				label: '快乐摇摆',
				effectPresets: ['peek-hide-reveal', 'micro-tilt'],
				playbackMode: 'once',
				definition: {
					id: 'peek-out',
					group: 'mischievous',
					label: '快乐摇摆',
					description: '测试用动作。',
					baseSlot: 'feedback-head-pat',
					baseAssetSrc: '/feedback-head-pat.png',
					effectPresets: ['peek-hide-reveal', 'micro-tilt'],
					durationMs: 1500,
					loopMode: 'once',
					requiresNewArt: true,
					notes: '测试用动作。',
				},
			},
		});

		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
		expect(harness.frontFace.dataset.petFaceVisibility).toBe('hidden');
		expect(harness.backFace.dataset.petFaceVisibility).toBe('visible');
	});
});
