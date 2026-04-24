// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PetAppliedPetAction } from './pet-applied-actions';
import {
	PET_FLIP_TO_IDLE_CLASS,
	PET_FLIP_TO_WORKING_CLASS,
	PET_FLIP_TRANSITION_CLASS,
	PET_FLIP_TRANSITION_MS,
} from './pet-runtime-contract';
import { createPetRuntimeRenderer } from './pet-runtime-renderer';

function createRendererHarness() {
	document.body.innerHTML = `
		<div class="pet-stage pet--idle">
			<button class="pet-card pet-card--front-visible pet-card--idle" type="button">
				<span class="pet-card__face pet-card__face--front">
					<span data-pet-motion-layer="frame"><span data-pet-motion-sublayer="translate-y-bob"><span data-pet-motion-sublayer="overshoot-bounce"><span data-pet-motion-sublayer="freeze-then-release"><span data-pet-motion-sublayer="alert-pop"><span data-pet-motion-layer="tilt"><span data-pet-motion-layer="scale"><span data-pet-motion-layer="mask">
						<img class="pet-image" alt="front" src="/idle.png" />
					</span></span></span></span></span></span></span></span>
				</span>
				<span class="pet-card__face pet-card__face--back">
					<span data-pet-motion-layer="frame"><span data-pet-motion-sublayer="translate-y-bob"><span data-pet-motion-sublayer="overshoot-bounce"><span data-pet-motion-sublayer="freeze-then-release"><span data-pet-motion-sublayer="alert-pop"><span data-pet-motion-layer="tilt"><span data-pet-motion-layer="scale"><span data-pet-motion-layer="mask">
						<img class="pet-image" alt="back" src="/idle.png" />
					</span></span></span></span></span></span></span></span>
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

function createStretchPopAppliedAction(): PetAppliedPetAction {
	return {
		reviewActionId: 'stretch-pop',
		mode: 'rest-tiptoe',
		triggerType: 'automatic',
		label: '跳一跳',
		effectPresets: ['overshoot-bounce', 'scale-pulse'],
		playbackMode: 'once',
		definition: {
			id: 'stretch-pop',
			group: 'mischievous',
			label: '跳一跳',
			englishName: 'stretch pop',
			description: '测试用动作。',
			baseSlot: 'rest-tiptoe',
			baseAssetSrc: '/rest-tiptoe.png',
			effectPresets: ['overshoot-bounce', 'scale-pulse'],
			durationMs: 900,
			playbackType: 'once',
			requiresNewArt: true,
			notes: '测试用动作。',
		},
	};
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
					englishName: 'panic shake',
					description: '在小尺寸下也能读清楚的害羞抖动。',
					baseSlot: 'feedback-shy',
					baseAssetSrc: '/feedback-shy.png',
					effectPresets: ['alert-pop', 'micro-tilt'],
					durationMs: 900,
		playbackType: 'once',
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

	it('does not restart the rest-tiptoe once action when the same handoff state is rendered again', async () => {
		const harness = createRendererHarness();
		const onAppliedActionComplete = vi.fn();
		const appliedAction = createStretchPopAppliedAction();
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
			getCurrentMode: () => 'rest-tiptoe',
			onAppliedActionComplete,
		});

		renderer.render({
			mode: 'rest-tiptoe',
			visualSlot: 'rest-tiptoe',
			animateFlip: false,
			from: 'idle',
			appliedAction,
		});

		await vi.advanceTimersByTimeAsync(450);
		renderer.render({
			mode: 'rest-tiptoe',
			visualSlot: 'rest-tiptoe',
			animateFlip: false,
			from: 'idle',
			appliedAction,
		});
		await vi.advanceTimersByTimeAsync(449);

		expect(onAppliedActionComplete).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);

		expect(onAppliedActionComplete).toHaveBeenCalledOnce();
		expect(onAppliedActionComplete).toHaveBeenCalledWith(appliedAction);
	});

	it('does not rewrite class or face visibility attributes on identical stable renders', () => {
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
			getCurrentMode: () => 'rest-tiptoe',
		});

		renderer.render({
			mode: 'rest-tiptoe',
			visualSlot: 'rest-tiptoe',
			animateFlip: false,
			from: 'idle',
		});

		const stageClassAssignments: string[] = [];
		let trackedStageClassName = harness.stage.className;
		Object.defineProperty(harness.stage, 'className', {
			configurable: true,
			get() {
				return trackedStageClassName;
			},
			set(value: string) {
				stageClassAssignments.push(value);
				trackedStageClassName = value;
			},
		});
		const cardClassAdd = vi.spyOn(harness.card.classList, 'add');
		const cardClassRemove = vi.spyOn(harness.card.classList, 'remove');
		const cardClassToggle = vi.spyOn(harness.card.classList, 'toggle');
		const frontFaceSetAttribute = vi.spyOn(harness.frontFace, 'setAttribute');
		const backFaceSetAttribute = vi.spyOn(harness.backFace, 'setAttribute');

		renderer.render({
			mode: 'rest-tiptoe',
			visualSlot: 'rest-tiptoe',
			animateFlip: false,
			from: 'idle',
		});

		expect(stageClassAssignments).toEqual([]);
		expect(cardClassAdd).not.toHaveBeenCalled();
		expect(cardClassRemove).not.toHaveBeenCalled();
		expect(cardClassToggle).not.toHaveBeenCalled();
		expect(frontFaceSetAttribute).not.toHaveBeenCalled();
		expect(backFaceSetAttribute).not.toHaveBeenCalled();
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

	it('does not rewrite the landed face src again when a return flip completes', async () => {
		const harness = createRendererHarness();
		const frontImage = harness.frontFace.querySelector<HTMLImageElement>('img');

		if (!frontImage) {
			throw new Error('Expected front image to exist');
		}

		const frontSrcAssignments: string[] = [];
		let trackedFrontSrc = frontImage.getAttribute('src') ?? '';
		Object.defineProperty(frontImage, 'src', {
			configurable: true,
			get() {
				return trackedFrontSrc;
			},
			set(value: string) {
				frontSrcAssignments.push(value);
				trackedFrontSrc = value;
				frontImage.setAttribute('src', value);
			},
		});

		let currentMode: 'idle' | 'rest-tiptoe' = 'rest-tiptoe';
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
			mode: 'rest-tiptoe',
			visualSlot: 'rest-tiptoe',
			animateFlip: true,
			from: 'idle',
		});
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

		currentMode = 'idle';
		frontSrcAssignments.length = 0;
		renderer.render({
			mode: 'idle',
			visualSlot: 'idle',
			animateFlip: true,
			from: 'rest-tiptoe',
		});

		expect(frontSrcAssignments).toEqual(['/idle.png']);

		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

		expect(frontSrcAssignments).toEqual(['/idle.png']);
	});

	it('preloads both faces at the start of a return flip to avoid delayed idle src writes', async () => {
		const harness = createRendererHarness();
		const backImage = harness.backFace.querySelector<HTMLImageElement>('img');

		if (!backImage) {
			throw new Error('Expected back image to exist');
		}

		const backSrcAssignments: string[] = [];
		let trackedBackSrc = backImage.getAttribute('src') ?? '';
		Object.defineProperty(backImage, 'src', {
			configurable: true,
			get() {
				return trackedBackSrc;
			},
			set(value: string) {
				backSrcAssignments.push(value);
				trackedBackSrc = value;
				backImage.setAttribute('src', value);
			},
		});

		let currentMode: 'idle' | 'rest-looking' = 'rest-looking';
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
			mode: 'rest-looking',
			visualSlot: 'rest-looking',
			animateFlip: true,
			from: 'idle',
		});
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

		currentMode = 'idle';
		backSrcAssignments.length = 0;
		renderer.render({
			mode: 'idle',
			visualSlot: 'idle',
			animateFlip: true,
			from: 'rest-looking',
		});

		expect(backSrcAssignments).toEqual(['/idle.png']);

		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

		expect(backSrcAssignments).toEqual(['/idle.png']);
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
					englishName: 'peek out',
					description: '测试用动作。',
					baseSlot: 'feedback-head-pat',
					baseAssetSrc: '/feedback-head-pat.png',
					effectPresets: ['peek-hide-reveal', 'micro-tilt'],
					durationMs: 1500,
		playbackType: 'once',
					requiresNewArt: true,
					notes: '测试用动作。',
				},
			},
		});

		expect(harness.stage.dataset.petAppliedActionId).toBe('peek-out');
		expect(harness.stage.dataset.petAppliedActionLabel).toBe('快乐摇摆');
		expect(harness.stage.dataset.petEffectPresets).toBe('peek-hide-reveal micro-tilt');
		expect(harness.stage.dataset.petPlaybackMode).toBe('loop');
		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);

		currentMode = 'feedback-head-pat';
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

		expect(harness.stage.dataset.petAppliedActionId).toBe('peek-out');
		expect(harness.stage.dataset.petAppliedActionLabel).toBe('快乐摇摆');
		expect(harness.stage.dataset.petEffectPresets).toBe('peek-hide-reveal micro-tilt');
		expect(harness.stage.dataset.petPlaybackMode).toBe('loop');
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
					englishName: 'peek out',
					description: '测试用动作。',
					baseSlot: 'feedback-head-pat',
					baseAssetSrc: '/feedback-head-pat.png',
					effectPresets: ['peek-hide-reveal', 'micro-tilt'],
					durationMs: 1500,
		playbackType: 'once',
					requiresNewArt: true,
					notes: '测试用动作。',
				},
			},
		});

		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
		expect(harness.frontFace.dataset.petFaceVisibility).toBe('hidden');
		expect(harness.backFace.dataset.petFaceVisibility).toBe('visible');
	});

	it('calls back when a once applied action completes', async () => {
		const harness = createRendererHarness();
		const onAppliedActionComplete = vi.fn();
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
			getCurrentMode: () => 'feedback-phone-call',
			onAppliedActionComplete,
		});

		const appliedAction: PetAppliedPetAction = {
			reviewActionId: 'double-take',
			mode: 'feedback-phone-call' as const,
			triggerType: 'manual' as const,
			label: '嘿！',
			effectPresets: ['alert-pop', 'freeze-then-release'] as const,
			playbackMode: 'once' as const,
			definition: {
				id: 'double-take',
				group: 'mischievous',
				label: '嘿！',
				englishName: 'double take',
				description: '测试用动作。',
				baseSlot: 'feedback-phone-call' as const,
				baseAssetSrc: '/feedback-phone-call.png',
				effectPresets: ['alert-pop', 'freeze-then-release'] as const,
				durationMs: 1200,
		playbackType: 'once' as const,
				requiresNewArt: true,
				notes: '测试用动作。',
			},
		};

		renderer.render({
			mode: 'feedback-phone-call',
			visualSlot: 'feedback-phone-call',
			animateFlip: false,
			from: 'idle',
			appliedAction,
		});

		await vi.advanceTimersByTimeAsync(1199);
		expect(onAppliedActionComplete).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		expect(onAppliedActionComplete).toHaveBeenCalledOnce();
		expect(onAppliedActionComplete).toHaveBeenCalledWith(appliedAction);
	});

	it('calls back for a once applied action even when it starts during a flip transition', async () => {
		const harness = createRendererHarness();
		const onAppliedActionComplete = vi.fn();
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
			getCurrentMode: () => 'feedback-phone-call',
			onAppliedActionComplete,
		});

		const appliedAction: PetAppliedPetAction = {
			reviewActionId: 'double-take',
			mode: 'feedback-phone-call',
			triggerType: 'manual',
			label: '嘿！',
			effectPresets: ['alert-pop', 'freeze-then-release'],
			playbackMode: 'once',
			definition: {
				id: 'double-take',
				group: 'mischievous',
				label: '嘿！',
				englishName: 'double take',
				description: '测试用动作。',
				baseSlot: 'feedback-phone-call',
				baseAssetSrc: '/feedback-phone-call.png',
				effectPresets: ['alert-pop', 'freeze-then-release'],
				durationMs: 1200,
		playbackType: 'once',
				requiresNewArt: true,
				notes: '测试用动作。',
			},
		};

		renderer.render({
			mode: 'feedback-phone-call',
			visualSlot: 'feedback-phone-call',
			animateFlip: true,
			from: 'idle',
			appliedAction,
		});

		await vi.advanceTimersByTimeAsync(1_199);
		expect(onAppliedActionComplete).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		expect(onAppliedActionComplete).toHaveBeenCalledOnce();
		expect(onAppliedActionComplete).toHaveBeenCalledWith(appliedAction);
	});

	it('does not call back for loop applied actions', async () => {
		const harness = createRendererHarness();
		const onAppliedActionComplete = vi.fn();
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
			onAppliedActionComplete,
		});

		renderer.render({
			mode: 'feedback-shy',
			visualSlot: 'feedback-shy',
			animateFlip: false,
			from: 'idle',
			appliedAction: {
				reviewActionId: 'smug-tilt',
				mode: 'feedback-shy',
				triggerType: 'manual',
				label: '得意歪头',
				effectPresets: ['micro-tilt', 'scale-pulse'],
				playbackMode: 'loop',
				definition: {
					id: 'smug-tilt',
					group: 'mischievous',
					label: '得意歪头',
					englishName: 'smug tilt',
					description: '测试用动作。',
					baseSlot: 'feedback-shy',
					baseAssetSrc: '/feedback-shy.png',
					effectPresets: ['micro-tilt', 'scale-pulse'],
					durationMs: 1400,
		playbackType: 'loop',
					requiresNewArt: true,
					notes: '测试用动作。',
				},
			},
		});

		await vi.advanceTimersByTimeAsync(5_000);
		expect(onAppliedActionComplete).not.toHaveBeenCalled();
	});

	it('ignores stale once-action completion after a newer render replaces it', async () => {
		const harness = createRendererHarness();
		const onAppliedActionComplete = vi.fn();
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
			getCurrentMode: () => 'idle',
			onAppliedActionComplete,
		});

		renderer.render({
			mode: 'feedback-phone-call',
			visualSlot: 'feedback-phone-call',
			animateFlip: false,
			from: 'idle',
			appliedAction: {
				reviewActionId: 'double-take',
				mode: 'feedback-phone-call',
				triggerType: 'manual',
				label: '嘿！',
				effectPresets: ['alert-pop', 'freeze-then-release'],
				playbackMode: 'once',
				definition: {
					id: 'double-take',
					group: 'mischievous',
					label: '嘿！',
					englishName: 'double take',
					description: '测试用动作。',
					baseSlot: 'feedback-phone-call',
					baseAssetSrc: '/feedback-phone-call.png',
					effectPresets: ['alert-pop', 'freeze-then-release'],
					durationMs: 1200,
		playbackType: 'once',
					requiresNewArt: true,
					notes: '测试用动作。',
				},
			},
		});

		await vi.advanceTimersByTimeAsync(600);
		renderer.render({
			mode: 'idle',
			visualSlot: 'idle',
			animateFlip: false,
			from: 'feedback-phone-call',
			appliedAction: null,
		});

		await vi.advanceTimersByTimeAsync(5_000);
		expect(onAppliedActionComplete).not.toHaveBeenCalled();
	});
});
