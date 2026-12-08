import type { PetAppliedPetAction } from './pet-applied-actions';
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

interface RenderPetRuntimeOptions {
	mode: PetMode;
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
	/** Selects post-face-sync target updates and flip suppression for the WAAPI candidate. */
	idleAnimationExperiment?: boolean;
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
	idleAnimationExperiment = false,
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
	let experimentIdleInput: Parameters<PetIdleAnimationDriver['sync']>[0] | undefined;

	function syncExperimentIdleAnimation(): void {
		if (!experimentIdleInput) return;
		syncIdleAnimation?.({ ...experimentIdleInput, transitioning: flipTransitionMode !== null });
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

	function syncAppliedActionDataset(appliedAction: PetAppliedPetAction | null): void {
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

		const playbackMode = resolveLivePlaybackMode(appliedAction);
		const effectPresets = filterPetActionEffectPresets(appliedAction.effectPresets, {
			playbackMode,
			disabledLoopEffectPresets: resolveDisabledLoopEffectPresets(),
		});

		syncAttribute(stage, 'data-pet-applied-action-id', appliedAction.reviewActionId);
		syncAttribute(stage, 'data-pet-applied-action-label', appliedAction.label);
		syncAttribute(stage, 'data-pet-effect-presets', effectPresets.length > 0 ? effectPresets.join(' ') : null);
		syncAttribute(stage, 'data-pet-playback-mode', playbackMode);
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
		syncExperimentIdleAnimation();
		onVisualTransitionComplete?.();
	}

	function startFlipTransition(mode: PetMode, snapshot: PetResolvedAppearanceSnapshot | null): void {
		const nextVisibleFaceSide = getHiddenFaceSide();
		const nextFlipClass = nextVisibleFaceSide === 'back'
			? PET_FLIP_TO_WORKING_CLASS
			: PET_FLIP_TO_IDLE_CLASS;
		if (snapshot) syncFace(nextVisibleFaceSide, snapshot);
		if (mode === 'idle' && snapshot) syncFace(visibleFaceSide, snapshot);

		clearFlipTransitionTimeout();
		clearFlipClasses();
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
		/** The same immutable material snapshot that was assigned to this face. */
		getHitTestVisual() {
			return {
				revision: visualRevision,
				snapshot: faceSnapshots.get(visibleFaceSide) ?? null,
				image: getFaceImage(visibleFaceSide),
				transitioning: disposed || flipTransitionMode !== null,
			};
		},
		shouldAnimateFlip(): boolean {
			return shouldAnimateFlip;
		},
		render({ mode, visualSlot, animateFlip, from, appliedAction = null }: RenderPetRuntimeOptions): void {
			if (disposed) {
				return;
			}
			visualRevision += 1;
			const snapshot = resolveSnapshot(visualSlot);
			if (idleAnimationExperiment) {
				experimentIdleInput = { mode, appliedAction };
			} else {
				syncIdleAnimation?.({ mode, appliedAction });
			}

			if (animateFlip && shouldAnimateFlip && from !== mode) {
				syncAppliedActionDataset(appliedAction);
				syncStageModeClass(mode);
				syncCardModeClass(mode);
				startFlipTransition(mode, snapshot);
				syncExperimentIdleAnimation();
				return;
			}

			if (flipTransitionMode !== null && flipTransitionMode !== mode) {
				clearFlipTransitionTimeout();
				clearFlipClasses();
			}
			syncRenderedMode(mode, visualSlot, appliedAction);
			syncExperimentIdleAnimation();
			if (flipTransitionTimeoutId === null) {
				onVisualTransitionComplete?.();
			}
		},
		dispose(): void {
			disposed = true;
			clearFlipTransitionTimeout();
			clearFlipClasses();
		},
	};
}
