import { PET_GALLERY_PREVIEW_STORAGE_KEY } from './pet-gallery-preview-window';

interface GalleryPreviewPayload {
	src: string;
	title: string;
}

interface GalleryPreviewState extends GalleryPreviewPayload {
	scale: number;
	offsetX: number;
	offsetY: number;
	isDragging: boolean;
	dragStartX: number;
	dragStartY: number;
	dragOriginX: number;
	dragOriginY: number;
}

const GALLERY_PREVIEW_MIN_SCALE = 1;
const GALLERY_PREVIEW_MAX_SCALE = 4;
const GALLERY_PREVIEW_SCALE_STEP = 0.1;
const GALLERY_PREVIEW_FALLBACK_STAGE_WIDTH = 640;
const GALLERY_PREVIEW_FALLBACK_STAGE_HEIGHT = 520;

function clampGalleryPreviewScale(value: number): number {
	return Math.max(
		GALLERY_PREVIEW_MIN_SCALE,
		Math.min(GALLERY_PREVIEW_MAX_SCALE, Number(value.toFixed(2))),
	);
}

function clampGalleryPreviewOffset(offset: number, scale: number, stageSize: number): number {
	if (scale <= GALLERY_PREVIEW_MIN_SCALE) {
		return 0;
	}

	const measuredStageSize = stageSize > 0 ? stageSize : GALLERY_PREVIEW_FALLBACK_STAGE_WIDTH;
	const maxOffset = ((scale - 1) * measuredStageSize) / 2;

	return Math.max(-maxOffset, Math.min(maxOffset, offset));
}

function formatGalleryPreviewTransform(state: Pick<GalleryPreviewState, 'offsetX' | 'offsetY' | 'scale'>): string {
	return `translate(${state.offsetX}px, ${state.offsetY}px) scale(${state.scale})`;
}

function createGalleryPreviewState(payload: GalleryPreviewPayload): GalleryPreviewState {
	return {
		...payload,
		scale: GALLERY_PREVIEW_MIN_SCALE,
		offsetX: 0,
		offsetY: 0,
		isDragging: false,
		dragStartX: 0,
		dragStartY: 0,
		dragOriginX: 0,
		dragOriginY: 0,
	};
}

function parsePayload(value: string | null): GalleryPreviewPayload | null {
	if (!value) {
		return null;
	}

	try {
		const parsed = JSON.parse(value) as Partial<GalleryPreviewPayload>;
		if (typeof parsed.src !== 'string' || parsed.src.length === 0 || typeof parsed.title !== 'string') {
			return null;
		}
		return {
			src: parsed.src,
			title: parsed.title,
		};
	} catch {
		return null;
	}
}

function resolveInitialPayload(): GalleryPreviewPayload {
	const url = new URL(window.location.href);
	const src = url.searchParams.get('src');
	const title = url.searchParams.get('title');

	if (src && title) {
		return { src, title };
	}

	return parsePayload(localStorage.getItem(PET_GALLERY_PREVIEW_STORAGE_KEY)) ?? {
		src: '',
		title: '图片预览',
	};
}

export { PET_GALLERY_PREVIEW_STORAGE_KEY };

export function mountPetGalleryPreviewApp(root: HTMLElement): () => void {
	let previewState = createGalleryPreviewState(resolveInitialPayload());

	root.innerHTML = `
		<div class="pet-gallery-preview-window" data-gallery-preview-window>
			<div class="pet-gallery-preview-window__viewport">
				<div class="pet-gallery-preview-window__stage" data-gallery-preview-window-stage tabindex="0">
					<img class="pet-gallery-preview-window__image" data-gallery-preview-window-image src="" alt="" draggable="false" />
				</div>
			</div>
		</div>
	`.trim();

	const stage = root.querySelector<HTMLElement>('[data-gallery-preview-window-stage]');
	const image = root.querySelector<HTMLImageElement>('[data-gallery-preview-window-image]');

	if (!stage || !image) {
		throw new Error('Gallery preview window failed to mount');
	}

	const syncPreview = (): void => {
		image.src = previewState.src;
		image.alt = previewState.title;
		image.style.transform = formatGalleryPreviewTransform(previewState);
		stage.dataset.galleryPreviewZoomed =
			previewState.scale > GALLERY_PREVIEW_MIN_SCALE ? 'true' : 'false';
		stage.style.cursor =
			previewState.scale > GALLERY_PREVIEW_MIN_SCALE
				? previewState.isDragging
					? 'grabbing'
					: 'grab'
				: 'zoom-in';
		document.title = previewState.title ? `${previewState.title} · Preview` : '图片预览';
	};

	const replacePayload = (payload: GalleryPreviewPayload): void => {
		previewState = createGalleryPreviewState(payload);
		syncPreview();
		stage.focus();
	};

	const handleWheel = (event: WheelEvent): void => {
		event.preventDefault();
		const direction = event.deltaY < 0 ? 1 : -1;
		const nextScale = clampGalleryPreviewScale(
			previewState.scale + direction * GALLERY_PREVIEW_SCALE_STEP,
		);

		if (nextScale === previewState.scale) {
			return;
		}

		const stageWidth = stage.clientWidth || GALLERY_PREVIEW_FALLBACK_STAGE_WIDTH;
		const stageHeight = stage.clientHeight || GALLERY_PREVIEW_FALLBACK_STAGE_HEIGHT;

		previewState.scale = nextScale;
		previewState.offsetX = clampGalleryPreviewOffset(previewState.offsetX, nextScale, stageWidth);
		previewState.offsetY = clampGalleryPreviewOffset(previewState.offsetY, nextScale, stageHeight);

		if (nextScale === GALLERY_PREVIEW_MIN_SCALE) {
			previewState.offsetX = 0;
			previewState.offsetY = 0;
		}

		syncPreview();
	};

	const handleMouseDown = (event: MouseEvent): void => {
		if (previewState.scale <= GALLERY_PREVIEW_MIN_SCALE || event.button !== 0) {
			return;
		}

		event.preventDefault();
		previewState.isDragging = true;
		previewState.dragStartX = event.clientX;
		previewState.dragStartY = event.clientY;
		previewState.dragOriginX = previewState.offsetX;
		previewState.dragOriginY = previewState.offsetY;
		syncPreview();
	};

	const handleMouseMove = (event: MouseEvent): void => {
		if (!previewState.isDragging) {
			return;
		}

		const stageWidth = stage.clientWidth || GALLERY_PREVIEW_FALLBACK_STAGE_WIDTH;
		const stageHeight = stage.clientHeight || GALLERY_PREVIEW_FALLBACK_STAGE_HEIGHT;
		const deltaX = event.clientX - previewState.dragStartX;
		const deltaY = event.clientY - previewState.dragStartY;

		previewState.offsetX = clampGalleryPreviewOffset(
			previewState.dragOriginX + deltaX,
			previewState.scale,
			stageWidth,
		);
		previewState.offsetY = clampGalleryPreviewOffset(
			previewState.dragOriginY + deltaY,
			previewState.scale,
			stageHeight,
		);
		syncPreview();
	};

	const handleMouseUp = (): void => {
		if (!previewState.isDragging) {
			return;
		}

		previewState.isDragging = false;
		syncPreview();
	};

	const handleWindowKeyDown = (event: KeyboardEvent): void => {
		if (event.key !== 'Escape') {
			return;
		}

		window.close();
	};

	const handleStorage = (event: StorageEvent): void => {
		if (event.key !== PET_GALLERY_PREVIEW_STORAGE_KEY) {
			return;
		}

		const payload = parsePayload(event.newValue);
		if (payload) {
			replacePayload(payload);
		}
	};

	stage.addEventListener('wheel', handleWheel, { passive: false });
	stage.addEventListener('mousedown', handleMouseDown);
	window.addEventListener('mousemove', handleMouseMove);
	window.addEventListener('mouseup', handleMouseUp);
	window.addEventListener('keydown', handleWindowKeyDown);
	window.addEventListener('storage', handleStorage);

	syncPreview();

	return () => {
		window.removeEventListener('mousemove', handleMouseMove);
		window.removeEventListener('mouseup', handleMouseUp);
		window.removeEventListener('keydown', handleWindowKeyDown);
		window.removeEventListener('storage', handleStorage);
	};
}
