import { LogicalSize } from '@tauri-apps/api/dpi';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { resolveNativeToolWindowChrome } from './window-chrome-policy';

export const PET_GALLERY_PREVIEW_WINDOW_LABEL = 'pet-gallery-preview';
export const PET_GALLERY_PREVIEW_STORAGE_KEY = 'z-pet.gallery-preview';

export interface OpenPetGalleryPreviewWindowOptions {
	itemId: string | null;
	src: string;
	title: string;
	fallbackTitle: string;
	originalImageName: string;
	editable: boolean;
}

interface PetGalleryPreviewBounds {
	width: number;
	height: number;
	minWidth: number;
	minHeight: number;
}

interface PetGalleryPreviewDimensions {
	width: number;
	height: number;
}

const LANDSCAPE_PREVIEW_BOUNDS: PetGalleryPreviewBounds = {
	width: 960,
	height: 720,
	minWidth: 480,
	minHeight: 360,
};

const PORTRAIT_PREVIEW_BOUNDS: PetGalleryPreviewBounds = {
	width: 720,
	height: 960,
	minWidth: 360,
	minHeight: 480,
};

const DETAIL_WINDOW_INSPECTOR_WIDTH = 320;
const DETAIL_WINDOW_LAYOUT_GAP = 24;
const DETAIL_WINDOW_HORIZONTAL_PADDING = 48;

function expandPreviewBoundsToDetailWindow(bounds: PetGalleryPreviewBounds): PetGalleryPreviewBounds {
	return {
		width: bounds.width + DETAIL_WINDOW_INSPECTOR_WIDTH + DETAIL_WINDOW_LAYOUT_GAP + DETAIL_WINDOW_HORIZONTAL_PADDING,
		height: bounds.height,
		minWidth: bounds.minWidth + DETAIL_WINDOW_INSPECTOR_WIDTH + DETAIL_WINDOW_LAYOUT_GAP + DETAIL_WINDOW_HORIZONTAL_PADDING,
		minHeight: bounds.minHeight,
	};
}

function buildPetGalleryPreviewUrl(): string {
	const previewUrl = new URL(window.location.href);
	previewUrl.searchParams.set('view', 'gallery-preview');
	previewUrl.searchParams.delete('src');
	previewUrl.searchParams.delete('title');
	previewUrl.searchParams.delete('section');
	return previewUrl.toString();
}

function loadImageDimensions(src: string): Promise<PetGalleryPreviewDimensions | null> {
	if (typeof Image === 'undefined') {
		return Promise.resolve(null);
	}

	return new Promise((resolve) => {
		const image = new Image();

		const finalize = (dimensions: PetGalleryPreviewDimensions | null): void => {
			image.onload = null;
			image.onerror = null;
			resolve(dimensions);
		};

		image.onload = () => {
			const width = image.naturalWidth || image.width;
			const height = image.naturalHeight || image.height;

			if (width > 0 && height > 0) {
				finalize({ width, height });
				return;
			}

			finalize(null);
		};

		image.onerror = () => {
			finalize(null);
		};

		image.src = src;
	});
}

function fitPreviewSizeToBounds(
	aspectRatio: number,
	bounds: Pick<PetGalleryPreviewBounds, 'width' | 'height'>,
): PetGalleryPreviewDimensions {
	const boundsRatio = bounds.width / bounds.height;

	if (aspectRatio >= boundsRatio) {
		return {
			width: bounds.width,
			height: Math.max(1, Math.round(bounds.width / aspectRatio)),
		};
	}

	return {
		width: Math.max(1, Math.round(bounds.height * aspectRatio)),
		height: bounds.height,
	};
}

async function resolvePetGalleryPreviewBounds(src: string): Promise<PetGalleryPreviewBounds> {
	const dimensions = await loadImageDimensions(src);

	if (!dimensions) {
		return expandPreviewBoundsToDetailWindow(LANDSCAPE_PREVIEW_BOUNDS);
	}

	const aspectRatio = dimensions.width / dimensions.height;
	const baseBounds = dimensions.height > dimensions.width
		? PORTRAIT_PREVIEW_BOUNDS
		: LANDSCAPE_PREVIEW_BOUNDS;
	const previewSize = fitPreviewSizeToBounds(aspectRatio, baseBounds);
	const minPreviewSize = fitPreviewSizeToBounds(aspectRatio, {
		width: baseBounds.minWidth,
		height: baseBounds.minHeight,
	});

	return expandPreviewBoundsToDetailWindow({
		width: previewSize.width,
		height: previewSize.height,
		minWidth: minPreviewSize.width,
		minHeight: minPreviewSize.height,
	});
}

export async function openPetGalleryPreviewWindow(
	options: OpenPetGalleryPreviewWindowOptions,
): Promise<void> {
	localStorage.setItem(PET_GALLERY_PREVIEW_STORAGE_KEY, JSON.stringify(options));

	try {
		const previewBounds = await resolvePetGalleryPreviewBounds(options.src);
		const existingWindow = await WebviewWindow.getByLabel(PET_GALLERY_PREVIEW_WINDOW_LABEL);

		if (existingWindow) {
			await existingWindow.setMinSize(
				new LogicalSize(previewBounds.minWidth, previewBounds.minHeight),
			);
			if ('setTitle' in existingWindow && typeof existingWindow.setTitle === 'function') {
				await existingWindow.setTitle(options.title);
			}
			await existingWindow.setSize(new LogicalSize(previewBounds.width, previewBounds.height));
			await existingWindow.show();
			await existingWindow.setFocus();
			return;
		}

		const previewWindow = new WebviewWindow(PET_GALLERY_PREVIEW_WINDOW_LABEL, {
			url: buildPetGalleryPreviewUrl(),
			title: options.title,
			width: previewBounds.width,
			height: previewBounds.height,
			minWidth: previewBounds.minWidth,
			minHeight: previewBounds.minHeight,
			center: true,
			resizable: true,
			...resolveNativeToolWindowChrome({ macTitleBar: 'native' }),
			transparent: false,
			focus: true,
		});

		previewWindow.once('tauri://created', () => {});
		previewWindow.once('tauri://error', () => {});
	} catch {
		window.open(buildPetGalleryPreviewUrl(), '_blank', 'noopener,noreferrer');
	}
}
