import type { PetAppliedPetAction } from './pet-applied-actions';
import { prepareClip, type PreparedPetClip } from './pet-clip-player';
import type { PetClipDescription } from './pet-runtime-contract';
import { renderPetMotionLayerStack } from './pet-stage';
import type { PetHitTestArgs, PetHitTester, PetHitTestSnapshot } from './pet-hit-test';
import type { PetResolvedAppearanceSnapshot } from '../asset-store/pet-image-manager';
import type { PetIdleAnimationDriver } from './pet-idle-animation-driver';
import { filterPetActionEffectPresets, type PetActionEffectPreset } from './pet-motion-contract';
import {
	PET_FLIP_TO_IDLE_CLASS,
	PET_FLIP_TO_WORKING_CLASS,
	PET_FLIP_TRANSITION_CLASS,
	PET_FLIP_TRANSITION_MS,
} from './pet-runtime-contract';
import type { PetMode } from './pet-state';
import type { PetVisualSlot } from '../asset-store/pet-visual-slots';

type PetFaceSide = 'front' | 'back';
const HOVER_FADE_MS = 150;

export interface PreparedPetPresentation {
	kind: PetClipDescription['kind'];
	flipOnEntry: boolean;
	frame: NonNullable<PetHitTestArgs['clipFrame']>;
	player: PreparedPetClip;
}

interface RenderPetRuntimeOptions {
	mode: PetMode;
	clip?: PreparedPetPresentation;
	visualSlot: PetVisualSlot;
	animateFlip: boolean;
	from: PetMode;
	appliedAction?: PetAppliedPetAction | null;
}

interface CreatePetRuntimeRendererOptions {
	stage: HTMLElement;
	card: HTMLElement;
	image?: HTMLImageElement;
	frontFace?: HTMLElement;
	backFace?: HTMLElement;
	getModeClass: (mode: PetMode) => string;
	resolveSnapshot: (slot: PetVisualSlot) => PetResolvedAppearanceSnapshot | null;
	getCurrentMode: () => PetMode;
	getCurrentVisualSlot?: () => PetVisualSlot;
	resolveLivePlaybackMode: (appliedAction: PetAppliedPetAction | null) => 'once' | 'loop' | null;
	resolveDisabledLoopEffectPresets?: () => readonly PetActionEffectPreset[];
	syncIdleAnimation?: PetIdleAnimationDriver['sync'];
	onVisualTransitionComplete?: () => void;
}

export function createPetRuntimeRenderer({
	stage,
	card,
	image,
	frontFace,
	backFace,
	getModeClass,
	resolveSnapshot,
	getCurrentMode,
	getCurrentVisualSlot = () => getCurrentMode() as PetVisualSlot,
	resolveLivePlaybackMode,
	resolveDisabledLoopEffectPresets = () => [],
	syncIdleAnimation,
	onVisualTransitionComplete,
}: CreatePetRuntimeRendererOptions) {
	const frontImage = frontFace?.querySelector<HTMLImageElement>('.pet-image') ?? image ?? null;
	const backImage = backFace?.querySelector<HTMLImageElement>('.pet-image') ?? null;
	const shouldAnimateFlip = Boolean(frontImage && backImage);
	let visibleFaceSide: PetFaceSide = 'front';
	let flipTransitionTimeoutId: number | null = null;
	let flipTransitionMode: PetMode | null = null;
	let flipTransitionGeneration = 0;
	let disposed = false;
	const faceSnapshots = new Map<PetFaceSide, PetResolvedAppearanceSnapshot>();
	let visualRevision = 0;
	let hoverLayer: (NonNullable<PetHitTestArgs['hoverLayer']> & { frame: HTMLElement }) | undefined;
	let hoverCleanup: number | undefined;
	let hoverFade: Promise<void> | undefined;
	let finishHoverFade: (() => void) | undefined;
	let hoverPending = false;
	let clipFrame: PetHitTestArgs['clipFrame'];
	let outgoingFrame: HTMLCanvasElement | undefined;
	// Preparation never changes the current face or publishes a hidden hit mask.
	async function preparePresentation(
		id: string, clip: PetClipDescription, signal: AbortSignal, startAtMs?: number,
	): Promise<PreparedPetPresentation> {
		if (!frontImage || (clip.kind === 'flip' && !backImage) || disposed) throw new Error('Missing clip face');
		const canvas = document.createElement('canvas');
		canvas.className = 'pet-clip';
		canvas.dataset.clip = id;
		canvas.setAttribute('aria-hidden', 'true');
		const { centerX, baselineY, scale } = clip.alignment;
		canvas.style.height = String(scale * 100) + '%';
		canvas.style.transform = 'translate(' + (-centerX / clip.width * 100) + '%, ' + (-baselineY / clip.height * 100) + '%)';
		const frame: PreparedPetPresentation['frame'] = { canvas, mask: new Uint8Array() };
		const player = await prepareClip(clip, canvas, signal, (mask, index) => {
			if (signal.aborted || disposed) return;
			canvas.dataset.frame = String(index);
			frame.mask = mask;
			if (clipFrame === frame) visualRevision++;
		}, startAtMs);
		signal.throwIfAborted();
		return { kind: clip.kind, flipOnEntry: clip.kind === 'flip', frame, player };
	}

	function installClip(side: PetFaceSide, clip?: PreparedPetPresentation): void {
		if (!clip) return;
		clipFrame = clip.frame;
		getFaceImage(side)?.after(clip.frame.canvas);
	}

	/** Ease any current WAAPI or frame-driven breathing transform back to
	 * neutral once, before revealing an idle clip. No per-frame layout reads. */
	async function settleBreathing(signal: AbortSignal, pause: () => void): Promise<void> {
		// Fade the hover pose and settle breathing in parallel. Both must
		// finish before the idle-aligned first frame becomes visible.
		const frame = getFaceImage(visibleFaceSide)?.closest<HTMLElement>('.pet-motion-frame');
		const transform = frame && stage.dataset.petIdleDriver && getComputedStyle(frame).transform;
		pause();
		if (!frame?.animate || !transform || transform === 'none') return hoverFade;
		const animation = frame.animate([{ transform }, { transform: 'none' }], {duration: 150, easing: 'ease-out'});
		const cancel = () => animation.cancel();
		signal.addEventListener('abort', cancel, {once: true});
		try {
			await Promise.all([animation.finished, hoverFade]);
		} finally {
			signal.removeEventListener('abort', cancel);
		}
	}

	let idleAnimationInput: Parameters<PetIdleAnimationDriver['sync']>[0] | undefined;

	function syncIdleAfterFaces(): void {
		if (!idleAnimationInput) return;
		syncIdleAnimation?.({ ...idleAnimationInput, transitioning: flipTransitionMode !== null });
	}

	function syncFace(side: PetFaceSide, snapshot: PetResolvedAppearanceSnapshot): void {
		const faceImage = getFaceImage(side);
		if (!faceImage) return;
		syncImageSrc(faceImage, snapshot.src);
		faceSnapshots.set(side, { ...snapshot });
	}

	function getFaceImage(side: PetFaceSide): HTMLImageElement | null {
		return side === 'front' ? frontImage : backImage;
	}

	function getHiddenFaceSide(): PetFaceSide {
		return visibleFaceSide === 'front' ? 'back' : 'front';
	}

	function syncImageSrc(image: HTMLImageElement, src: string): void {
		if (image.getAttribute('src') === src) {
			return;
		}

		image.src = src;
	}

	function syncAttribute(element: HTMLElement | null | undefined, attribute: string, value: string | null): void {
		if (!element) {
			return;
		}

		if (value === null) {
			if (element.hasAttribute(attribute)) {
				element.removeAttribute(attribute);
			}

			return;
		}

		if (element.getAttribute(attribute) === value) {
			return;
		}

		element.setAttribute(attribute, value);
	}

	function syncClassName(element: HTMLElement, className: string): void {
		if (element.className === className) {
			return;
		}

		element.className = className;
	}

	function syncClassToken(element: HTMLElement, token: string, enabled: boolean): void {
		if (element.classList.contains(token) === enabled) {
			return;
		}

		if (enabled) {
			element.classList.add(token);
			return;
		}

		element.classList.remove(token);
	}

	function syncStageModeClass(mode: PetMode): void {
		const embeddedClass = stage.classList.contains('pet-stage--embedded')
			? ' pet-stage--embedded'
			: '';
		syncClassName(stage, `pet-stage ${getModeClass(mode)}${embeddedClass}`);
	}

	function syncVisibleFaceClass(): void {
		syncClassToken(card, 'pet-card--front-visible', visibleFaceSide === 'front');
		syncClassToken(card, 'pet-card--back-visible', visibleFaceSide === 'back');
		syncAttribute(frontFace, 'data-pet-face-visibility', visibleFaceSide === 'front' ? 'visible' : 'hidden');
		syncAttribute(backFace, 'data-pet-face-visibility', visibleFaceSide === 'back' ? 'visible' : 'hidden');
	}

	function syncCardModeClass(mode: PetMode): void {
		syncClassToken(card, 'pet-card--idle', mode !== 'working');
		syncClassToken(card, 'pet-card--working', mode === 'working');
	}

	function clearFlipClasses(): void {
		outgoingFrame?.remove();
		outgoingFrame = undefined;
		card.classList.remove(
			PET_FLIP_TRANSITION_CLASS,
			PET_FLIP_TO_WORKING_CLASS,
			PET_FLIP_TO_IDLE_CLASS,
		);
	}

	function clearFlipTransitionTimeout(): void {
		flipTransitionGeneration += 1;
		if (flipTransitionTimeoutId !== null) {
			window.clearTimeout(flipTransitionTimeoutId);
		}

		flipTransitionTimeoutId = null;
		flipTransitionMode = null;
	}

	function syncAppliedActionDataset(appliedAction: PetAppliedPetAction | null, playbackMode = resolveLivePlaybackMode(appliedAction)): void {
		const motionCycleMs = appliedAction?.motionCycleMs;
		syncAttribute(stage, 'data-pet-motion-cycle-ms', motionCycleMs === undefined ? null : String(motionCycleMs));
		if (motionCycleMs === undefined) {
			stage.style.removeProperty('--pet-action-motion-cycle');
		} else {
			stage.style.setProperty('--pet-action-motion-cycle', `${motionCycleMs}ms`);
		}
		if (!appliedAction) {
			syncAttribute(stage, 'data-pet-applied-action-id', null);
			syncAttribute(stage, 'data-pet-applied-action-label', null);
			syncAttribute(stage, 'data-pet-effect-presets', null);
			syncAttribute(stage, 'data-pet-playback-mode', null);
			return;
		}

		const effectPresets = filterPetActionEffectPresets(appliedAction.effectPresets, {
			playbackMode,
			disabledLoopEffectPresets: resolveDisabledLoopEffectPresets(),
		});

		syncAttribute(stage, 'data-pet-applied-action-id', appliedAction.reviewActionId);
		syncAttribute(stage, 'data-pet-applied-action-label', appliedAction.label);
		syncAttribute(stage, 'data-pet-effect-presets', effectPresets.length > 0 ? effectPresets.join(' ') : null);
		syncAttribute(stage, 'data-pet-playback-mode', playbackMode);
	}

	// Hover lives on the current face. Keep its idle image and calibrated
	// transform intact so a pointer gesture can take over without a flip.
	function clearHover(): void {
		if (!hoverPending && !hoverLayer && !stage.hasAttribute('data-pet-hover')) return;
		visualRevision++;
		hoverPending = false;
		window.clearTimeout(hoverCleanup);
		hoverCleanup = undefined;
		finishHoverFade?.();
		finishHoverFade = undefined;
		hoverFade = undefined;
		hoverLayer?.frame.remove();
		hoverLayer = undefined;
		delete stage.dataset.petHover;
		stage.style.removeProperty('--pet-hover-fade');
		syncAppliedActionDataset(idleAnimationInput?.appliedAction ?? null);
	}

	async function showHover(
		direction: 'left' | 'right',
		snapshot: PetHitTestSnapshot | undefined,
		motion: PetAppliedPetAction | null,
		tester: PetHitTester,
	): Promise<void> {
		clearHover();
		const base = getFaceImage(visibleFaceSide);
		if (disposed || !base || flipTransitionMode !== null) return;
		stage.style.setProperty('--pet-hover-fade', HOVER_FADE_MS + 'ms');
		if (!snapshot?.src || (snapshot.src === base.getAttribute('src') && !motion)) {
			stage.dataset.petHover = direction;
			return;
		}
		const revision = ++visualRevision;
		hoverPending = true;
		const pose = new Image();
		pose.className = 'pet-image pet-hover-image';
		pose.draggable = false;
		pose.src = snapshot.src;
		// Don't fade the idle away until both the displayed image and the
		// mask used by mouse-down are ready, including on a cold cache.
		const ready = await Promise.all([pose.decode?.(), tester.prepare?.(snapshot) ?? true])
			.then(([, maskReady]) => maskReady, () => false);
		if (disposed || revision !== visualRevision) return;
		hoverPending = false;
		if (!ready) {
			stage.dataset.petHover = direction;
			return;
		}
		pose.style.transform = base.style.transform;
		pose.style.transformOrigin = base.style.transformOrigin;
		// A still shares the idle animation (including WAAPI). A loop needs
		// its own stack so it cannot scale or tilt the fading idle image.
		let frame: HTMLElement = pose;
		if (motion) {
			const host = document.createElement('div');
			host.innerHTML = renderPetMotionLayerStack('');
			frame = host.querySelector<HTMLElement>('.pet-motion-frame')!;
			frame.querySelector('.pet-motion-mask')!.append(pose);
		}
		frame.classList.add('pet-hover-layer');
		frame.setAttribute('aria-hidden', 'true');
		const anchor = motion ? base.closest('.pet-motion-frame') ?? base : base;
		anchor.after(frame);
		hoverLayer = { frame, image: pose, snapshot };
		visualRevision++;
		// Commit both starting opacities before starting the CSS transition.
		void pose.offsetWidth;
		stage.dataset.petHover = 'pose';
		if (motion) syncAppliedActionDataset(motion, 'loop');
	}

	function hideHover(immediate: boolean): void {
		if (immediate || !stage.dataset.petHover) return clearHover();
		if (hoverFade) return;
		hoverFade = new Promise(resolve => { finishHoverFade = resolve; });
		stage.dataset.petHover = 'leaving';
		hoverCleanup = window.setTimeout(clearHover, HOVER_FADE_MS);
	}

	function syncRenderedMode(mode: PetMode, slot: PetVisualSlot = mode as PetVisualSlot, appliedAction: PetAppliedPetAction | null = null): void {
		syncStageModeClass(mode);
		syncAppliedActionDataset(appliedAction);
		syncCardModeClass(mode);
		syncVisibleFaceClass();

		const snapshot = resolveSnapshot(slot);

		if (!snapshot) {
			return;
		}

		syncFace(visibleFaceSide, snapshot);
		if (flipTransitionTimeoutId === null) syncFace(getHiddenFaceSide(), snapshot);
	}

	function completeFlipTransition(): void {
		const snapshot = resolveSnapshot(getCurrentVisualSlot());

		if (snapshot) {
			syncFace(visibleFaceSide, snapshot);
			syncFace(getHiddenFaceSide(), snapshot);
		}

		clearFlipClasses();
		visualRevision += 1;
		syncIdleAfterFaces();
		onVisualTransitionComplete?.();
	}

	function startFlipTransition(mode: PetMode, snapshot: PetResolvedAppearanceSnapshot | null, clip?: PreparedPetPresentation): void {
		clearFlipTransitionTimeout();
		clearFlipClasses();
		// Leave the last painted frame on the outgoing face until it turns away.
		outgoingFrame = clipFrame?.canvas;
		clipFrame = undefined;
		const nextVisibleFaceSide = getHiddenFaceSide();
		const nextFlipClass = nextVisibleFaceSide === 'back'
			? PET_FLIP_TO_WORKING_CLASS
			: PET_FLIP_TO_IDLE_CLASS;
		if (snapshot) syncFace(nextVisibleFaceSide, snapshot);
		installClip(nextVisibleFaceSide, clip);
		if (mode === 'idle' && snapshot && !outgoingFrame) syncFace(visibleFaceSide, snapshot);

		visibleFaceSide = nextVisibleFaceSide;
		syncVisibleFaceClass();
		card.classList.add(PET_FLIP_TRANSITION_CLASS, nextFlipClass);
		flipTransitionMode = mode;
		const generation = flipTransitionGeneration;
		flipTransitionTimeoutId = window.setTimeout(() => {
			if (disposed || generation !== flipTransitionGeneration) {
				return;
			}
			flipTransitionTimeoutId = null;
			flipTransitionMode = null;
			completeFlipTransition();
		}, PET_FLIP_TRANSITION_MS);
	}

	return {
		preparePresentation,
		settleBreathing,
		showHover,
		hideHover,
		clearHover,
		isHoverPending: () => hoverPending,
		/** The same immutable material snapshot that was assigned to this face. */
		getHitTestVisual() {
			return {
				revision: visualRevision,
				clipFrame,
				hoverLayer,
				snapshot: faceSnapshots.get(visibleFaceSide) ?? null,
				image: getFaceImage(visibleFaceSide),
				transitioning: disposed || flipTransitionMode !== null,
			};
		},
		shouldAnimateFlip(): boolean {
			return shouldAnimateFlip;
		},
		render({ mode, visualSlot, animateFlip, from, clip, appliedAction = null }: RenderPetRuntimeOptions): void {
			if (disposed) {
				return;
			}
			clearHover();
			visualRevision += 1;
			const snapshot = resolveSnapshot(visualSlot);
			idleAnimationInput = { mode, appliedAction };

			if (animateFlip && shouldAnimateFlip && (from !== mode || clipFrame || clip)) {
				syncAppliedActionDataset(appliedAction);
				syncStageModeClass(mode);
				syncCardModeClass(mode);
				startFlipTransition(mode, snapshot, clip);
				syncIdleAfterFaces();
				return;
			}

			if (flipTransitionMode !== null && flipTransitionMode !== mode) {
				clearFlipTransitionTimeout();
				clearFlipClasses();
			}
			if (clipFrame !== clip?.frame) {
				clipFrame?.canvas.remove();
				clipFrame = undefined;
				installClip(visibleFaceSide, clip);
			}
			syncRenderedMode(mode, visualSlot, appliedAction);
			syncIdleAfterFaces();
			if (flipTransitionTimeoutId === null) {
				onVisualTransitionComplete?.();
			}
		},
		dispose(): void {
			disposed = true;
			clearHover();
			clipFrame?.canvas.remove();
			clipFrame = undefined;
			clearFlipTransitionTimeout();
			clearFlipClasses();
		},
	};
}
