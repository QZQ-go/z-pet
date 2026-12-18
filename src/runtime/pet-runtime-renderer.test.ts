// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adaptAppliedPetActionForMode, getAppliedPetActionForMode, type PetAppliedPetAction } from './pet-applied-actions';
import {
	PET_FLIP_TO_IDLE_CLASS,
	PET_FLIP_TO_WORKING_CLASS,
	PET_FLIP_TRANSITION_CLASS,
	PET_FLIP_TRANSITION_MS,
} from './pet-runtime-contract';
import { createPetRuntimeRenderer } from './pet-runtime-renderer';
import { createPetMotionLifecycle, resolveAppliedActionLivePlaybackMode, resolveAppliedActionMotionDurationMs } from './pet-motion-lifecycle';
import type { PetMode } from './pet-state';
import type { PetActionEffectPreset } from './pet-motion-contract';
import { createPetIdleAnimationDriver } from './pet-idle-animation-driver';
import { DEFAULT_PET_IDLE_ANIMATION_POLICY } from './pet-performance-profile';

function createTestTemplateDefinition(input: {
	id: string;
	label: string;
	englishName: string;
	description: string;
	baseSlot: PetMode;
	effectPresets: readonly PetActionEffectPreset[];
	motionCycleMs: number;
	playbackType: 'once' | 'loop';
	notes: string;
}) {
	return {
		schemaVersion: 1 as const,
		id: input.id,
		display: {
			label: input.label,
			englishName: input.englishName,
			description: input.description,
		},
		baseSlot: input.baseSlot,
		motion: {
			effectPresets: input.effectPresets,
			motionCycleMs: input.motionCycleMs,
			playbackType: input.playbackType,
		},
		notes: input.notes,
	};
}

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

function resolveTestLivePlaybackMode(appliedAction: PetAppliedPetAction | null): 'once' | 'loop' | null {
	return resolveAppliedActionLivePlaybackMode(appliedAction);
}

function createTransitionRendererHarness() {
	const harness = createRendererHarness();
	let currentMode: PetMode = 'idle';
	const onVisualTransitionComplete = vi.fn(() => ({
		flipping: harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS),
		frontSrc: harness.frontFace.querySelector('img')?.getAttribute('src'),
		backSrc: harness.backFace.querySelector('img')?.getAttribute('src'),
	}));
	const renderer = createPetRuntimeRenderer({
		...harness,
		getModeClass: (mode) => `pet--${mode}`,
		resolveSnapshot: (slot) => ({
			slot,
			assetKey: slot,
			src: `/${slot}.png`,
			hitTestSrc: `/${slot}.png`,
		}),
		getCurrentMode: () => currentMode,
		resolveLivePlaybackMode: resolveTestLivePlaybackMode,
		onVisualTransitionComplete,
	});

	return {
		...harness,
		renderer,
		onVisualTransitionComplete,
		render(mode: PetMode, animateFlip = true, appliedAction: PetAppliedPetAction | null = null) {
			const from = currentMode;
			currentMode = mode;
			renderer.render({ mode, visualSlot: mode, animateFlip, from, appliedAction });
		},
	};
}

describe('pet-runtime-renderer', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	it('keeps the WebView handoff reference through replacement, once completion and return', () => {
		const h = createTransitionRendererHarness();
		const completed: string[] = [];
		const lifecycle = createPetMotionLifecycle({
			onAppliedActionComplete(action) {
				completed.push(action.reviewActionId);
				lifecycle.syncAppliedAction(null);
				h.render('working', false);
			},
		});
		const happy = adaptAppliedPetActionForMode('happy-sway', 'feedback-head-pat')!;
		const entry = adaptAppliedPetActionForMode('expression-angry-pop', 'working')!;
		expect(PET_FLIP_TRANSITION_MS).toBe(680);
		expect(happy.definition.motion.motionCycleMs).toBe(1800);
		expect(resolveAppliedActionMotionDurationMs(entry)).toBe(900);
		lifecycle.syncAppliedAction(happy);
		h.render('feedback-head-pat', true, happy);
		expect(h.stage.dataset.petPlaybackMode).toBe('loop');
		expect(h.backFace.querySelector('img')?.getAttribute('src')).toBe('/feedback-head-pat.png');
		expect(h.frontFace.querySelector('img')?.getAttribute('src')).toBe('/idle.png');
		vi.advanceTimersByTime(340);
		lifecycle.syncAppliedAction(entry);
		h.render('working', true, entry);
		const image = h.renderer.getHitTestVisual().image!;
		const writes = vi.spyOn(image, 'src', 'set');
		vi.advanceTimersByTime(340);
		expect(h.renderer.getHitTestVisual().transitioning).toBe(true);
		lifecycle.syncAppliedAction(entry);
		h.render('working', false, entry);
		vi.advanceTimersByTime(340);
		expect(h.renderer.getHitTestVisual().transitioning).toBe(false);
		vi.advanceTimersByTime(219);
		expect(completed).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(completed).toEqual(['expression-angry-pop']);
		expect(h.stage.dataset.petAppliedActionId).toBeUndefined();
		expect(h.stage.classList.contains('pet--working')).toBe(true);
		expect(h.renderer.getHitTestVisual().snapshot?.slot).toBe('working');
		expect(h.renderer.getHitTestVisual().image).toBe(image);
		expect(writes).not.toHaveBeenCalled();
		writes.mockRestore();
		h.render('idle');
		vi.advanceTimersByTime(680);
		const idle = h.renderer.getHitTestVisual();
		expect(idle.snapshot?.slot).toBe('idle');
		const reload = vi.spyOn(idle.image!, 'src', 'set');
		h.render('idle', false);
		vi.advanceTimersByTime(5600);
		expect(reload).not.toHaveBeenCalled();
		expect(completed).toEqual(['expression-angry-pop']);
		reload.mockRestore();
		h.renderer.dispose();
		lifecycle.clear();
	});

	it('projects custom template cycles to CSS and clears the override for built-in or idle playback', () => {
		const harness = createTransitionRendererHarness();
		for (const [motionCycleMs, playbackType] of [[3_400, 'once'], [6_000, 'loop']] as const) {
			const action = adaptAppliedPetActionForMode('user/slow-tilt', 'working', [{
				schemaVersion: 1, id: 'user/slow-tilt', display: { label: 'Slow tilt' }, baseSlot: 'idle',
				motion: { effectPresets: ['micro-tilt'], playbackType, motionCycleMs },
			}]);
			harness.render('working', false, action);
			expect(harness.stage.dataset.petMotionCycleMs).toBe(String(motionCycleMs));
			expect(harness.stage.style.getPropertyValue('--pet-action-motion-cycle')).toBe(`${motionCycleMs}ms`);
			expect(harness.stage.dataset.petPlaybackMode).toBe(playbackType);
		}
		harness.render('working', false, getAppliedPetActionForMode('working'));
		expect(harness.stage.dataset.petMotionCycleMs).toBeUndefined();
		expect(harness.stage.style.getPropertyValue('--pet-action-motion-cycle')).toBe('');
		harness.render('idle', false);
		expect(harness.stage.style.getPropertyValue('--pet-action-motion-cycle')).toBe('');
	});

	it('notifies immediately after a static render has settled both faces', () => {
		const harness = createTransitionRendererHarness();
		harness.render('working', false);

		expect(harness.onVisualTransitionComplete).toHaveReturnedWith({
			flipping: false,
			frontSrc: '/working.png',
			backSrc: '/working.png',
		});
	});

	it('notifies only after the flip classes and face sources have settled', () => {
		const harness = createTransitionRendererHarness();
		harness.render('feedback-shy');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS - 1);
		expect(harness.onVisualTransitionComplete).not.toHaveBeenCalled();

		vi.advanceTimersByTime(1);
		expect(harness.onVisualTransitionComplete).toHaveBeenCalledTimes(1);
		expect(harness.onVisualTransitionComplete).toHaveReturnedWith({
			flipping: false,
			frontSrc: '/feedback-shy.png',
			backSrc: '/feedback-shy.png',
		});
	});

	it('keeps an in-flight flip pending when its applied action is cleared by a same-mode render', () => {
		const harness = createTransitionRendererHarness();
		harness.render('feedback-shy', true, getAppliedPetActionForMode('feedback-shy'));
		expect(harness.stage.dataset.petAppliedActionId).toBeDefined();
		vi.advanceTimersByTime(300);
		harness.render('feedback-shy', false);

		expect(harness.stage.dataset.petAppliedActionId).toBeUndefined();
		expect(harness.onVisualTransitionComplete).not.toHaveBeenCalled();
		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS - 300);
		expect(harness.onVisualTransitionComplete).toHaveBeenCalledTimes(1);
	});

	it('releases the Web Animation to actions and flips, and resumes on the landed face', () => {
		const harness = createRendererHarness();
		const frontFrame = harness.frontFace.querySelector<HTMLElement>('[data-pet-motion-layer="frame"]')!;
		const backFrame = harness.backFace.querySelector<HTMLElement>('[data-pet-motion-layer="frame"]')!;
		frontFrame.classList.add('pet-motion-frame');
		backFrame.classList.add('pet-motion-frame');
		const frontCancel = vi.fn();
		const backCancel = vi.fn();
		const frontAnimate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({
			cancel: frontCancel,
		}));
		const backAnimate = vi.fn(() => ({ cancel: backCancel }));
		Object.defineProperty(frontFrame, 'animate', { value: frontAnimate });
		Object.defineProperty(backFrame, 'animate', { value: backAnimate });
		const documentRef = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
		const driver = createPetIdleAnimationDriver({
			stage: harness.stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			preferredRenderer: 'waapi',
			documentRef,
		});
		const renderer = createPetRuntimeRenderer({
			...harness,
			getModeClass: (mode) => `pet--${mode}`,
			resolveSnapshot: () => null,
			getCurrentMode: () => 'working',
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
			syncIdleAnimation: driver.sync,
		});

		driver.attach();
		renderer.render({ mode: 'idle', visualSlot: 'idle', animateFlip: false, from: 'idle' });
		const neutral = { transform: 'translateY(0px) rotate(0deg) scale(1)' };
		expect(frontAnimate).toHaveBeenCalledTimes(1);
		const [frames, animationOptions] = frontAnimate.mock.calls[0];
		expect(animationOptions).toEqual({ duration: 33_600, easing: 'linear', fill: 'both', iterations: Infinity });
		expect(frames).toHaveLength(337);
		expect(frames[0]).toEqual(neutral);
		expect(frames[24]).toEqual({ transform: 'translateY(-4px) rotate(0.6942deg) scale(1.018)' });
		expect(frames[frames.length - 1]).toEqual(neutral);
		renderer.render({
			mode: 'feedback-head-pat', visualSlot: 'feedback-head-pat', animateFlip: false, from: 'idle',
			appliedAction: getAppliedPetActionForMode('feedback-head-pat'),
		});
		expect(frontCancel).toHaveBeenCalledTimes(1);
		expect(harness.stage.dataset.petIdleDriver).toBeUndefined();
		renderer.render({ mode: 'idle', visualSlot: 'idle', animateFlip: false, from: 'feedback-head-pat' });
		expect(frontAnimate).toHaveBeenCalledTimes(2);
		renderer.render({ mode: 'working', visualSlot: 'working', animateFlip: true, from: 'idle' });
		expect(frontCancel).toHaveBeenCalledTimes(2);
		expect(backAnimate).not.toHaveBeenCalled();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(backAnimate).toHaveBeenCalledTimes(1);
		expect(harness.stage.dataset.petIdleDriver).toBe('waapi');
		driver.setRenderingActive(false);
		expect(backCancel).toHaveBeenCalledTimes(1);
		driver.setRenderingActive(true);
		expect(backAnimate).toHaveBeenCalledTimes(2);
		documentRef.visibilityState = 'hidden';
		documentRef.dispatchEvent(new Event('visibilitychange'));
		expect(backCancel).toHaveBeenCalledTimes(2);
		documentRef.visibilityState = 'visible';
		documentRef.dispatchEvent(new Event('visibilitychange'));
		expect(backAnimate).toHaveBeenCalledTimes(3);
		driver.detach();
		expect(backCancel).toHaveBeenCalledTimes(3);
	});

	it('cancels the superseded flip without settling or changing the newer transition', () => {
		const harness = createTransitionRendererHarness();
		harness.render('feedback-shy');
		vi.advanceTimersByTime(300);
		harness.render('idle');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS - 300);

		expect(harness.onVisualTransitionComplete).not.toHaveBeenCalled();
		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
		vi.advanceTimersByTime(300);
		expect(harness.onVisualTransitionComplete).toHaveBeenCalledTimes(1);
		expect(harness.onVisualTransitionComplete).toHaveReturnedWith({
			flipping: false,
			frontSrc: '/idle.png',
			backSrc: '/idle.png',
		});
	});

	it('settles a new static mode and discards the previous flip completion', () => {
		const harness = createTransitionRendererHarness();
		harness.render('feedback-shy');
		vi.advanceTimersByTime(300);
		harness.render('idle', false);

		expect(harness.onVisualTransitionComplete).toHaveBeenCalledTimes(1);
		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(harness.onVisualTransitionComplete).toHaveBeenCalledTimes(1);
	});

	it('disposes pending transitions without later callbacks or DOM writes', () => {
		const harness = createTransitionRendererHarness();
		harness.render('feedback-shy');
		vi.advanceTimersByTime(300);
		harness.renderer.dispose();

		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
		const disposedMarkup = harness.stage.outerHTML;
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		harness.render('idle');
		expect(harness.onVisualTransitionComplete).not.toHaveBeenCalled();
		expect(harness.stage.outerHTML).toBe(disposedMarkup);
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
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
		});

		renderer.render({ mode: 'working', visualSlot: 'working', animateFlip: false, from: 'idle' });

		expect(harness.stage.className).toBe('pet-stage pet--working');
		expect(harness.card.classList.contains('pet-card--working')).toBe(true);
		expect(harness.card.classList.contains('pet-card--front-visible')).toBe(true);
		expect(harness.frontFace.querySelector('img')?.getAttribute('src')).toBe('/working.png');
		expect(harness.backFace.querySelector('img')?.getAttribute('src')).toBe('/working.png');
	});

	it('preserves embedded stage class while syncing runtime mode classes', () => {
		const harness = createRendererHarness();
		harness.stage.classList.add('pet-stage--embedded');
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
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
		});

		renderer.render({ mode: 'working', visualSlot: 'working', animateFlip: false, from: 'idle' });

		expect(harness.stage.className).toBe('pet-stage pet--working pet-stage--embedded');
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
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
		});

		renderer.render({
			mode: 'feedback-shy',
			visualSlot: 'feedback-shy',
			animateFlip: false,
			from: 'idle',
			appliedAction: {
				reviewActionId: 'expression-angry-pop',
				mode: 'feedback-shy',
				triggerType: 'manual',
				label: '强力回弹',
				effectPresets: ['alert-pop', 'micro-tilt'],
				playbackMode: 'once',
				definition: createTestTemplateDefinition({
					id: 'expression-angry-pop', label: '强力回弹', englishName: 'alert tilt expression pop',
					description: '用警觉弹起和细小歪头表达不满或强烈反应。', baseSlot: 'expression-angry',
					effectPresets: ['alert-pop', 'micro-tilt'], motionCycleMs: 1200, playbackType: 'once',
					notes: '代表性组合：警觉弹起 + 细小歪头；保留一组更强的情绪强调。',
				}),
			},
		});

		expect(harness.stage.dataset.petAppliedActionId).toBe('expression-angry-pop');
		expect(harness.stage.dataset.petAppliedActionLabel).toBe('强力回弹');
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

	it('uses the injected live playback mode when writing applied-action dataset', () => {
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
			resolveLivePlaybackMode: () => 'loop',
		});

		renderer.render({
			mode: 'feedback-head-pat',
			visualSlot: 'feedback-head-pat',
			animateFlip: false,
			from: 'feedback-head-pat',
			appliedAction: {
				reviewActionId: 'expression-singing-pop',
				mode: 'feedback-head-pat',
				triggerType: 'manual',
				label: '探头显现',
				effectPresets: ['scale-pulse', 'micro-tilt'],
				playbackMode: 'once',
				definition: createTestTemplateDefinition({
					id: 'expression-singing-pop', label: '探头显现', englishName: 'peek out', description: '测试用动作。',
					baseSlot: 'expression-singing', effectPresets: ['scale-pulse', 'micro-tilt'],
					motionCycleMs: 1200, playbackType: 'once', notes: '测试用动作。',
				}),
			},
		});

		expect(harness.stage.getAttribute('data-pet-playback-mode')).toBe('loop');
	});

	it('filters expensive loop effects while keeping the applied action metadata', () => {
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
			resolveLivePlaybackMode: () => 'loop',
			resolveDisabledLoopEffectPresets: () => ['peek-hide-reveal', 'alert-pop'],
		});

		renderer.render({
			mode: 'feedback-head-pat',
			visualSlot: 'feedback-head-pat',
			animateFlip: false,
			from: 'feedback-head-pat',
			appliedAction: {
				reviewActionId: 'expression-singing-pop',
				mode: 'feedback-head-pat',
				triggerType: 'manual',
				label: '探头显现',
				effectPresets: ['scale-pulse', 'micro-tilt', 'alert-pop'],
				playbackMode: 'once',
				definition: createTestTemplateDefinition({
					id: 'expression-singing-pop', label: '探头显现', englishName: 'peek out', description: '测试用动作。',
					baseSlot: 'expression-singing', effectPresets: ['scale-pulse', 'micro-tilt', 'alert-pop'],
					motionCycleMs: 1200, playbackType: 'once', notes: '测试用动作。',
				}),
			},
		});

		expect(harness.stage.dataset.petAppliedActionId).toBe('expression-singing-pop');
		expect(harness.stage.dataset.petEffectPresets).toBe('scale-pulse micro-tilt');
		expect(harness.stage.dataset.petPlaybackMode).toBe('loop');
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
			getCurrentMode: () => 'free-activity',
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
		});

		renderer.render({
			mode: 'free-activity',
			visualSlot: 'free-activity',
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
			mode: 'free-activity',
			visualSlot: 'free-activity',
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
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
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

		let currentMode: 'idle' | 'free-activity' = 'free-activity';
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
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
		});

		renderer.render({
			mode: 'free-activity',
			visualSlot: 'free-activity',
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
			from: 'free-activity',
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

		let currentMode: 'idle' | 'free-activity' = 'free-activity';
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
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
		});

		renderer.render({
			mode: 'free-activity',
			visualSlot: 'free-activity',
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
			from: 'free-activity',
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
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
		});

		renderer.render({
			mode: 'feedback-head-pat',
			visualSlot: 'feedback-head-pat',
			animateFlip: true,
			from: 'idle',
			appliedAction: adaptAppliedPetActionForMode('happy-sway', 'feedback-head-pat'),
		});

		expect(harness.stage.dataset.petAppliedActionId).toBe('happy-sway');
		expect(harness.stage.dataset.petAppliedActionLabel).toBe('快乐摇摆');
		expect(harness.stage.dataset.petEffectPresets).toBe('peek-hide-reveal micro-tilt');
		expect(harness.stage.dataset.petPlaybackMode).toBe('loop');
		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);

		currentMode = 'feedback-head-pat';
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

		expect(harness.stage.dataset.petAppliedActionId).toBe('happy-sway');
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
			resolveLivePlaybackMode: resolveTestLivePlaybackMode,
		});

		renderer.render({
			mode: 'feedback-head-pat',
			visualSlot: 'feedback-head-pat',
			animateFlip: true,
			from: 'idle',
			appliedAction: adaptAppliedPetActionForMode('happy-sway', 'feedback-head-pat'),
		});

		expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
		expect(harness.frontFace.dataset.petFaceVisibility).toBe('hidden');
		expect(harness.backFace.dataset.petFaceVisibility).toBe('visible');
	});

});
