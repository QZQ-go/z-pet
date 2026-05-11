import {
	resolveContainedImageRect,
	type PetVisualGeometry,
} from './pet-geometry';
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
}: CreatePetVisualFrameControllerOptions) {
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

		resizeOverlay.removeAttribute('data-visual-geometry-pending');
	}

	function applyMeasuredVisualFrame(
		geometry: PetVisualGeometry = currentVisualGeometry,
	): void {
		if (isVisualGeometryPending || !isVisualGeometryAvailable) {
			clearVisualPixelProperties();
			return;
		}

		const visibleImage = getVisibleImage();

		if (!visibleImage) {
			clearVisualPixelProperties();
			return;
		}

		const subjectFrameRect = subjectFrame.getBoundingClientRect();
		const imageRect = visibleImage.getBoundingClientRect();

		if (
			subjectFrameRect.width <= 0 ||
			subjectFrameRect.height <= 0 ||
			imageRect.width <= 0 ||
			imageRect.height <= 0
		) {
			clearVisualPixelProperties();
			return;
		}

		const containedRect = resolveContainedImageRect(
			{
				width: imageRect.width,
				height: imageRect.height,
			},
			geometry.imageSize,
		);

		if (containedRect.width <= 0 || containedRect.height <= 0) {
			clearVisualPixelProperties();
			return;
		}

		const imageOffsetLeft = imageRect.left - subjectFrameRect.left;
		const imageOffsetTop = imageRect.top - subjectFrameRect.top;
		const clampHorizontal = (value: number): number =>
			Math.min(subjectFrameRect.width, Math.max(0, value));
		const clampVertical = (value: number): number =>
			Math.min(subjectFrameRect.height, Math.max(0, value));

		const pixelProperties: Array<
			[(typeof PET_VISUAL_PIXEL_PROPERTIES)[number], number]
		> = [
			[
				'--pet-visual-left-px',
				clampHorizontal(
					imageOffsetLeft +
						containedRect.left +
						containedRect.width * geometry.bounds.left,
				),
			],
			[
				'--pet-visual-top-px',
				clampVertical(
					imageOffsetTop +
						containedRect.top +
						containedRect.height * geometry.bounds.top,
				),
			],
			[
				'--pet-visual-right-px',
				clampHorizontal(
					imageOffsetLeft +
						containedRect.left +
						containedRect.width * geometry.bounds.right,
				),
			],
			[
				'--pet-visual-bottom-px',
				clampVertical(
					imageOffsetTop +
						containedRect.top +
						containedRect.height * geometry.bounds.bottom,
				),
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
		if (snapshot.status === 'pending') {
			currentVisualGeometry = snapshot.geometry;
			setVisualGeometryAvailability(true);
			setVisualGeometryPending(true);
			return;
		}

		const geometry = snapshot.geometry;
		currentVisualGeometry = geometry;
		setVisualGeometryPending(false);
		setVisualGeometryAvailability(true);
		const renderedImageRect = resolveContainedImageRect(
			{
				width: stageBaseSize.width,
				height: stageBaseSize.height,
			},
			geometry.imageSize,
		);

		const visualRatioProperties: Array<[string, number]> = [
			[
				'--pet-visual-left-ratio',
				(renderedImageRect.left +
					renderedImageRect.width * geometry.bounds.left) /
					stageBaseSize.width,
			],
			[
				'--pet-visual-top-ratio',
				(renderedImageRect.top +
					renderedImageRect.height * geometry.bounds.top) /
					stageBaseSize.height,
			],
			[
				'--pet-visual-right-ratio',
				(renderedImageRect.left +
					renderedImageRect.width * geometry.bounds.right) /
					stageBaseSize.width,
			],
			[
				'--pet-visual-bottom-ratio',
				(renderedImageRect.top +
					renderedImageRect.height * geometry.bounds.bottom) /
					stageBaseSize.height,
			],
		];

		visualRatioProperties.forEach(([property, value]) => {
			applySharedStyleProperty(property, Number(value).toFixed(6));
		});

		applyMeasuredVisualFrame(geometry);
	}

	return {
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
