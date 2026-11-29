import {
	type PetVisualGeometry,
} from './pet-geometry';
import {
	applyPetVisualTransform,
	resolvePetLegacyVisualRect,
	resolvePetVisualRect,
} from './pet-visual-scaling';
import type {
	PetAssetGeometryMetadata,
	PetAssetGeometrySnapshot,
	ResolvePetAssetGeometryOptions,
} from './pet-asset-geometry';
import type { PetMode } from '../runtime/pet-state';

interface CreatePetVisualFrameControllerOptions {
	root: HTMLElement;
	stage: HTMLElement;
	resizeOverlay: HTMLElement;
	subjectFrame: HTMLElement;
	getVisibleImage: () => HTMLImageElement | null;
	visualScale?: number;
}

const PET_VISUAL_PIXEL_PROPERTIES = [
	'--pet-visual-left-px',
	'--pet-visual-top-px',
	'--pet-visual-right-px',
	'--pet-visual-bottom-px',
] as const;

const PET_VISUAL_RATIO_PROPERTIES = [
	'--pet-visual-left-ratio',
	'--pet-visual-top-ratio',
	'--pet-visual-right-ratio',
	'--pet-visual-bottom-ratio',
] as const;

interface RefreshVisualBoundsOptions {
	mode: PetMode;
	resolveSnapshot: (mode: PetMode) => {
		hitTestSrc: string;
		geometryMetadata?: PetAssetGeometryMetadata;
	};
	alphaThreshold: number;
	resolveGeometry: (
		options: ResolvePetAssetGeometryOptions,
	) => Promise<PetAssetGeometrySnapshot>;
	stageBaseSize: {
		width: number;
		height: number;
	};
}

export function createPetVisualFrameController({
	root,
	stage,
	resizeOverlay,
	subjectFrame,
	getVisibleImage,
	visualScale: initialVisualScale = 1,
}: CreatePetVisualFrameControllerOptions) {
	let visualScale = initialVisualScale;
	let currentStageBaseSize = { width: 320, height: 440 };
	let currentVisualGeometry: PetVisualGeometry = {
		bounds: {
			left: 0,
			top: 0,
			right: 1,
			bottom: 1,
		},
		imageSize: {
			width: 1,
			height: 1,
		},
	};
	let currentGeometryReady = false;
	let isVisualCalibrationPending = false;
	let isVisualGeometryPending = false;
	let isVisualGeometryAvailable = true;
	let visualBoundsRequestId = 0;

	function applySharedStyleProperty(property: string, value: string): void {
		root.style.setProperty(property, value);
		stage.style.setProperty(property, value);
	}

	function clearVisualPixelProperties(): void {
		PET_VISUAL_PIXEL_PROPERTIES.forEach((property) => {
			root.style.removeProperty(property);
			stage.style.removeProperty(property);
		});
	}

	function clearVisualRatioProperties(): void {
		PET_VISUAL_RATIO_PROPERTIES.forEach((property) => {
			root.style.removeProperty(property);
			stage.style.removeProperty(property);
		});
	}

	function setVisualGeometryAvailability(available: boolean): void {
		isVisualGeometryAvailable = available;

		if (available) {
			resizeOverlay.removeAttribute('data-visual-geometry-unavailable');
			return;
		}

		resizeOverlay.setAttribute('data-visual-geometry-unavailable', 'true');
		clearVisualPixelProperties();
		clearVisualRatioProperties();
	}

	function setVisualGeometryPending(pending: boolean): void {
		isVisualGeometryPending = pending;

		if (pending) {
			resizeOverlay.setAttribute('data-visual-geometry-pending', 'true');
			clearVisualPixelProperties();
			return;
		}

		resizeOverlay.toggleAttribute('data-visual-geometry-pending', isVisualCalibrationPending);
	}

	function applyMeasuredVisualFrame(
		geometry: PetVisualGeometry = currentVisualGeometry,
	): void {
		if (isVisualGeometryPending || isVisualCalibrationPending || !isVisualGeometryAvailable) {
			clearVisualPixelProperties();
			return;
		}

		const visibleImage = getVisibleImage();

		if (!visibleImage) {
			clearVisualPixelProperties();
			return;
		}

		const subjectFrameRect = subjectFrame.getBoundingClientRect();
		if (
			subjectFrameRect.width <= 0 ||
			subjectFrameRect.height <= 0
		) {
			clearVisualPixelProperties();
			return;
		}

		const subjectSize = {
			width: subjectFrameRect.width,
			height: subjectFrameRect.height,
		};
		if (!currentGeometryReady) {
			visibleImage.style.removeProperty('transform');
			visibleImage.style.removeProperty('transform-origin');
		}
		const visualRect = currentGeometryReady
			? applyPetVisualTransform(visibleImage, geometry, subjectSize, visualScale)
			: resolvePetLegacyVisualRect(geometry, subjectSize);

		const pixelProperties: Array<
			[(typeof PET_VISUAL_PIXEL_PROPERTIES)[number], number]
		> = [
			[
				'--pet-visual-left-px',
				visualRect.left,
			],
			[
				'--pet-visual-top-px',
				visualRect.top,
			],
			[
				'--pet-visual-right-px',
				visualRect.right,
			],
			[
				'--pet-visual-bottom-px',
				visualRect.bottom,
			],
		];

		pixelProperties.forEach(([property, value]) => {
			applySharedStyleProperty(property, `${value.toFixed(6)}px`);
		});
	}

	function applyGeometrySnapshot(
		snapshot: PetAssetGeometrySnapshot,
		stageBaseSize: { width: number; height: number } = {
			width: 320,
			height: 440,
		},
	): void {
		currentStageBaseSize = stageBaseSize;
		if (snapshot.status === 'pending') {
			currentVisualGeometry = snapshot.geometry;
			setVisualGeometryAvailability(true);
			setVisualGeometryPending(true);
			return;
		}

		const geometry = snapshot.geometry;
		currentVisualGeometry = geometry;
		currentGeometryReady = snapshot.status === 'ready';
		setVisualGeometryPending(false);
		setVisualGeometryAvailability(true);
		if (isVisualCalibrationPending) {
			return;
		}
		const visualRect = currentGeometryReady
			? resolvePetVisualRect(geometry, stageBaseSize, visualScale)
			: resolvePetLegacyVisualRect(geometry, stageBaseSize);

		const visualRatioProperties: Array<[string, number]> = [
			[
				'--pet-visual-left-ratio',
				visualRect.left / stageBaseSize.width,
			],
			[
				'--pet-visual-top-ratio',
				visualRect.top / stageBaseSize.height,
			],
			[
				'--pet-visual-right-ratio',
				visualRect.right / stageBaseSize.width,
			],
			[
				'--pet-visual-bottom-ratio',
				visualRect.bottom / stageBaseSize.height,
			],
		];

		visualRatioProperties.forEach(([property, value]) => {
			applySharedStyleProperty(property, Number(value).toFixed(6));
		});

		applyMeasuredVisualFrame(geometry);
	}

	return {
		setVisualCalibrationPending(pending: boolean): void {
			isVisualCalibrationPending = pending;
			resizeOverlay.toggleAttribute('data-visual-geometry-pending', pending || isVisualGeometryPending);
			if (pending) {
				clearVisualPixelProperties();
				return;
			}
			if (!isVisualGeometryPending) {
				applyGeometrySnapshot({
					status: currentGeometryReady ? 'ready' : 'fallback',
					imageUrl: '',
					alphaThreshold: 0,
					geometry: currentVisualGeometry,
					source: currentGeometryReady ? 'computed' : 'full-frame-fallback',
				}, currentStageBaseSize);
			}
		},
		setVisualScale(nextVisualScale: number): void {
			visualScale =
				Number.isFinite(nextVisualScale) && nextVisualScale > 0
					? nextVisualScale
					: 1;
			if (isVisualGeometryPending || isVisualCalibrationPending) {
				return;
			}
			applyGeometrySnapshot({
				status: currentGeometryReady ? 'ready' : 'fallback',
				imageUrl: '',
				alphaThreshold: 0,
				geometry: currentVisualGeometry,
				source: currentGeometryReady ? 'computed' : 'full-frame-fallback',
			}, currentStageBaseSize);
		},
		setVisualGeometryPending,
		applyMeasuredVisualFrame,
		applyVisualGeometry(
			geometry: PetVisualGeometry,
			stageBaseSize: { width: number; height: number } = {
				width: 320,
				height: 440,
			},
		): void {
			applyGeometrySnapshot({
				status: 'ready',
				imageUrl: '',
				alphaThreshold: 0,
				geometry,
				source: 'computed',
			}, stageBaseSize);
		},
		applyGeometrySnapshot,
		refreshVisualBounds({
			mode,
			resolveSnapshot,
			alphaThreshold,
			resolveGeometry,
			stageBaseSize,
		}: RefreshVisualBoundsOptions): void {
			const requestId = visualBoundsRequestId + 1;
			visualBoundsRequestId = requestId;
			const resolvedAsset = resolveSnapshot(mode);
			setVisualGeometryPending(true);

			void resolveGeometry({
				imageUrl: resolvedAsset.hitTestSrc,
				alphaThreshold,
				stageBaseSize,
				metadata: resolvedAsset.geometryMetadata,
			}).then((snapshot) => {
				if (requestId !== visualBoundsRequestId) {
					return;
				}

				applyGeometrySnapshot(snapshot, stageBaseSize);
			});
		},
	};
}
