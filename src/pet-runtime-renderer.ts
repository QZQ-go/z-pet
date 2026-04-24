import type { PetAppliedPetAction } from './pet-applied-actions';
import type { PetResolvedAppearanceSnapshot } from './pet-image-manager';
import {
	PET_FLIP_TO_IDLE_CLASS,
	PET_FLIP_TO_WORKING_CLASS,
	PET_FLIP_TRANSITION_CLASS,
	PET_FLIP_TRANSITION_MS,
} from './pet-runtime-contract';
import type { PetMode } from './pet-state';

type PetFaceSide = 'front' | 'back';

interface RenderPetRuntimeOptions {
	mode: PetMode;
	visualSlot: PetMode;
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
	resolveSnapshot: (slot: PetMode) => PetResolvedAppearanceSnapshot | null;
	getCurrentMode: () => PetMode;
	onAppliedActionComplete?: (appliedAction: PetAppliedPetAction) => void;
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
	onAppliedActionComplete,
}: CreatePetRuntimeRendererOptions) {
	const frontImage = frontFace?.querySelector<HTMLImageElement>('.pet-image') ?? image ?? null;
	const backImage = backFace?.querySelector<HTMLImageElement>('.pet-image') ?? null;
	const shouldAnimateFlip = Boolean(frontImage && backImage);
	let visibleFaceSide: PetFaceSide = 'front';
	let flipTransitionTimeoutId: number | null = null;
	let appliedActionCompletionTimeoutId: number | null = null;
	let appliedActionCompletionToken = 0;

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

	function syncStageModeClass(mode: PetMode): void {
		stage.className = `pet-stage ${getModeClass(mode)}`;
	}

	function syncVisibleFaceClass(): void {
		card.classList.toggle('pet-card--front-visible', visibleFaceSide === 'front');
		card.classList.toggle('pet-card--back-visible', visibleFaceSide === 'back');
		frontFace?.setAttribute('data-pet-face-visibility', visibleFaceSide === 'front' ? 'visible' : 'hidden');
		backFace?.setAttribute('data-pet-face-visibility', visibleFaceSide === 'back' ? 'visible' : 'hidden');
	}

	function syncCardModeClass(mode: PetMode): void {
		card.classList.remove('pet-card--idle', 'pet-card--working');
		card.classList.add(mode === 'working' ? 'pet-card--working' : 'pet-card--idle');
	}

	function clearFlipClasses(): void {
		card.classList.remove(
			PET_FLIP_TRANSITION_CLASS,
			PET_FLIP_TO_WORKING_CLASS,
			PET_FLIP_TO_IDLE_CLASS,
		);
	}

	function clearFlipTransitionTimeout(): void {
		if (flipTransitionTimeoutId === null) {
			return;
		}

		window.clearTimeout(flipTransitionTimeoutId);
		flipTransitionTimeoutId = null;
	}

	function clearAppliedActionCompletionTimeout(): void {
		if (appliedActionCompletionTimeoutId !== null) {
			window.clearTimeout(appliedActionCompletionTimeoutId);
			appliedActionCompletionTimeoutId = null;
		}

		appliedActionCompletionToken += 1;
	}

	function resolveLivePlaybackMode(appliedAction: PetAppliedPetAction | null): 'once' | 'loop' | null {
		if (!appliedAction) {
			return null;
		}

		if (
			appliedAction.triggerType === 'manual'
			&& appliedAction.mode === 'feedback-head-pat'
			&& appliedAction.playbackMode === 'once'
		) {
			return 'loop';
		}

		return appliedAction.playbackMode;
	}

	function armAppliedActionCompletion(appliedAction: PetAppliedPetAction | null): void {
		clearAppliedActionCompletionTimeout();

		if (!appliedAction || resolveLivePlaybackMode(appliedAction) !== 'once') {
			return;
		}

		const completionToken = appliedActionCompletionToken;
		appliedActionCompletionTimeoutId = window.setTimeout(() => {
			appliedActionCompletionTimeoutId = null;

			if (completionToken !== appliedActionCompletionToken) {
				return;
			}

			onAppliedActionComplete?.(appliedAction);
		}, appliedAction.definition.durationMs);
	}

	function syncAppliedActionDataset(appliedAction: PetAppliedPetAction | null): void {
		if (!appliedAction) {
			delete stage.dataset.petAppliedActionId;
			delete stage.dataset.petAppliedActionLabel;
			delete stage.dataset.petEffectPresets;
			delete stage.dataset.petPlaybackMode;
			return;
		}

		stage.dataset.petAppliedActionId = appliedAction.reviewActionId;
		stage.dataset.petAppliedActionLabel = appliedAction.label;
		stage.dataset.petEffectPresets = appliedAction.effectPresets.join(' ');
		stage.dataset.petPlaybackMode = resolveLivePlaybackMode(appliedAction) ?? undefined;
	}

	function syncRenderedMode(mode: PetMode, slot: PetMode = mode, appliedAction: PetAppliedPetAction | null = null): void {
		syncStageModeClass(mode);
		syncAppliedActionDataset(appliedAction);
		syncCardModeClass(mode);
		syncVisibleFaceClass();

		const snapshot = resolveSnapshot(slot);

		if (!snapshot) {
			return;
		}

		const visibleImage = getFaceImage(visibleFaceSide);
		const hiddenImage = getFaceImage(getHiddenFaceSide());

		if (visibleImage) {
			syncImageSrc(visibleImage, snapshot.src);
		}

		if (hiddenImage && flipTransitionTimeoutId === null) {
			syncImageSrc(hiddenImage, snapshot.src);
		}
	}

	function completeFlipTransition(): void {
		const snapshot = resolveSnapshot(getCurrentMode());

		if (snapshot) {
			const visibleImage = getFaceImage(visibleFaceSide);
			const hiddenImage = getFaceImage(getHiddenFaceSide());

			if (visibleImage) {
				syncImageSrc(visibleImage, snapshot.src);
			}

			if (hiddenImage) {
				syncImageSrc(hiddenImage, snapshot.src);
			}
		}

		clearFlipClasses();
	}

	function startFlipTransition(snapshot: PetResolvedAppearanceSnapshot | null): void {
		const nextVisibleFaceSide = getHiddenFaceSide();
		const nextFlipClass = nextVisibleFaceSide === 'back'
			? PET_FLIP_TO_WORKING_CLASS
			: PET_FLIP_TO_IDLE_CLASS;
		const nextVisibleImage = getFaceImage(nextVisibleFaceSide);

		if (nextVisibleImage && snapshot) {
			syncImageSrc(nextVisibleImage, snapshot.src);
		}

		clearFlipTransitionTimeout();
		clearFlipClasses();
		visibleFaceSide = nextVisibleFaceSide;
		syncVisibleFaceClass();
		card.classList.add(PET_FLIP_TRANSITION_CLASS, nextFlipClass);
		flipTransitionTimeoutId = window.setTimeout(() => {
			flipTransitionTimeoutId = null;
			completeFlipTransition();
		}, PET_FLIP_TRANSITION_MS);
	}

	return {
		shouldAnimateFlip(): boolean {
			return shouldAnimateFlip;
		},
		render({ mode, visualSlot, animateFlip, from, appliedAction = null }: RenderPetRuntimeOptions): void {
			armAppliedActionCompletion(appliedAction);
			const snapshot = resolveSnapshot(visualSlot);

			if (animateFlip && shouldAnimateFlip && from !== mode) {
				syncAppliedActionDataset(appliedAction);
				syncStageModeClass(mode);
				syncCardModeClass(mode);
				startFlipTransition(snapshot);
				return;
			}

			syncRenderedMode(mode, visualSlot, appliedAction);
		},
	};
}
