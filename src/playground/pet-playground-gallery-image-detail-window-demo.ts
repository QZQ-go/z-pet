import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

interface GalleryImageDetailDemoState {
	name: string;
	draftName: string;
	scale: number;
	offsetX: number;
	offsetY: number;
	isDragging: boolean;
	dragStartX: number;
	dragStartY: number;
	dragOriginX: number;
	dragOriginY: number;
	isEditing: boolean;
}

const GALLERY_DETAIL_DEMO_MIN_SCALE = 1;
const GALLERY_DETAIL_DEMO_MAX_SCALE = 4;
const GALLERY_DETAIL_DEMO_SCALE_STEP = 0.1;
const GALLERY_DETAIL_DEMO_FALLBACK_STAGE_WIDTH = 720;
const GALLERY_DETAIL_DEMO_FALLBACK_STAGE_HEIGHT = 520;
const GALLERY_DETAIL_DEMO_INITIAL_NAME = '默认静息素材';
const GALLERY_DETAIL_DEMO_INITIAL_FILE_NAME = 'pet-xiaoz-idle.webp';
const GALLERY_DETAIL_DEMO_IMAGE_URL = DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle;

function clampGalleryDetailScale(value: number): number {
	return Math.max(
		GALLERY_DETAIL_DEMO_MIN_SCALE,
		Math.min(GALLERY_DETAIL_DEMO_MAX_SCALE, Number(value.toFixed(2))),
	);
}

function clampGalleryDetailOffset(offset: number, scale: number, stageSize: number): number {
	if (scale <= GALLERY_DETAIL_DEMO_MIN_SCALE) {
		return 0;
	}

	const measuredStageSize = stageSize > 0 ? stageSize : GALLERY_DETAIL_DEMO_FALLBACK_STAGE_WIDTH;
	const maxOffset = ((scale - 1) * measuredStageSize) / 2;

	return Math.max(-maxOffset, Math.min(maxOffset, offset));
}

function formatGalleryDetailTransform(state: Pick<GalleryImageDetailDemoState, 'offsetX' | 'offsetY' | 'scale'>): string {
	return `translate(${state.offsetX}px, ${state.offsetY}px) scale(${state.scale})`;
}

function formatGalleryDetailOffsetLabel(offsetX: number, offsetY: number): string {
	return `${Math.round(offsetX)}px, ${Math.round(offsetY)}px`;
}

function normalizeGalleryDetailName(value: string, fallback: string): string {
	const trimmedValue = value.trim();
	return trimmedValue.length > 0 ? trimmedValue : fallback;
}

function escapeGalleryDetailHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export const petPlaygroundGalleryImageDetailWindowDemo: PetPlaygroundDemoDefinition = {
	id: 'gallery-image-detail-window',
	label: '图库图片详情窗',
	description: '以预览为主的图片详情界面，右侧保留安静的检查区，并支持本地编辑模式。',
	render: () => `
		<section class="pet-playground-demo pet-playground-gallery-detail" data-playground-gallery-detail-root>
			<p class="pet-playground-demo__eyebrow">试验场演示</p>
			<h2 class="pet-playground-demo__title">合并后的图片详情窗</h2>
			<p class="pet-playground-demo__copy">先验证预览区与检查区合并后的结构，再接入正式图库流程。</p>
			<div class="pet-playground-gallery-detail__layout">
				<section class="pet-playground-gallery-detail__preview-pane" data-playground-gallery-detail-preview-pane>
					<div class="pet-playground-gallery-detail__preview-shell">
						<div class="pet-playground-gallery-detail__preview-header">
							<div>
								<p class="pet-playground-gallery-detail__preview-eyebrow">预览区</p>
								<h3 class="pet-playground-gallery-detail__preview-title">以图片为主的查看</h3>
							</div>
							<p class="pet-playground-gallery-detail__preview-copy">滚轮缩放；仅在放大后可拖拽。</p>
						</div>
						<div class="pet-playground-gallery-detail__preview-stage" data-playground-gallery-detail-preview-stage tabindex="0">
							<img
								class="pet-playground-gallery-detail__image"
								data-playground-gallery-detail-image
								src="${GALLERY_DETAIL_DEMO_IMAGE_URL}"
								alt="${GALLERY_DETAIL_DEMO_INITIAL_NAME}"
								draggable="false"
							/>
						</div>
						<div class="pet-playground-gallery-detail__preview-status" aria-live="polite">
							<span class="pet-playground-gallery-detail__preview-metric" data-playground-gallery-detail-preview-scale>100%</span>
							<span class="pet-playground-gallery-detail__preview-metric" data-playground-gallery-detail-preview-offset>0px, 0px</span>
						</div>
					</div>
				</section>
				<aside
					class="pet-playground-gallery-detail__inspector"
					data-playground-gallery-detail-inspector
					data-playground-gallery-detail-mode="read"
				>
					<div class="pet-playground-gallery-detail__inspector-header">
						<div class="pet-playground-gallery-detail__inspector-copy">
							<p class="pet-playground-gallery-detail__preview-eyebrow">检查区</p>
							<h3 class="pet-playground-gallery-detail__inspector-title" data-playground-gallery-detail-current-name>${GALLERY_DETAIL_DEMO_INITIAL_NAME}</h3>
							<p class="pet-playground-gallery-detail__inspector-note">仅保留本地试验场状态 · 元数据保持只读。</p>
						</div>
						<div class="pet-playground-gallery-detail__header-actions" data-playground-gallery-detail-header-actions></div>
					</div>
					<section class="pet-playground-gallery-detail__inspector-section" aria-labelledby="playground-gallery-detail-basic-info">
						<div class="pet-playground-gallery-detail__section-header">
							<h4 id="playground-gallery-detail-basic-info">基础信息</h4>
						</div>
						<div class="pet-playground-gallery-detail__row">
							<span class="pet-playground-gallery-detail__row-label">名称</span>
							<div class="pet-playground-gallery-detail__name-field" data-playground-gallery-detail-name-field></div>
						</div>
					</section>
					<section class="pet-playground-gallery-detail__inspector-section" aria-labelledby="playground-gallery-detail-metadata">
						<div class="pet-playground-gallery-detail__section-header">
							<h4 id="playground-gallery-detail-metadata">元数据</h4>
						</div>
						<div class="pet-playground-gallery-detail__row">
							<span class="pet-playground-gallery-detail__row-label">原始文件名</span>
							<span class="pet-playground-gallery-detail__row-value" data-playground-gallery-detail-meta="original-name">${GALLERY_DETAIL_DEMO_INITIAL_FILE_NAME}</span>
						</div>
						<div class="pet-playground-gallery-detail__row">
							<span class="pet-playground-gallery-detail__row-label">分辨率</span>
							<span class="pet-playground-gallery-detail__row-value" data-playground-gallery-detail-meta="resolution">1529 × 2048</span>
						</div>
						<div class="pet-playground-gallery-detail__row">
							<span class="pet-playground-gallery-detail__row-label">文件类型</span>
							<span class="pet-playground-gallery-detail__row-value" data-playground-gallery-detail-meta="file-type">WEBP</span>
						</div>
						<div class="pet-playground-gallery-detail__row">
							<span class="pet-playground-gallery-detail__row-label">文件大小</span>
							<span class="pet-playground-gallery-detail__row-value" data-playground-gallery-detail-meta="file-size">301 KB</span>
						</div>
					</section>
				</aside>
			</div>
		</section>
	`.trim(),
	setup: (container) => {
		const stage = container.querySelector<HTMLElement>('[data-playground-gallery-detail-preview-stage]');
		const image = container.querySelector<HTMLImageElement>('[data-playground-gallery-detail-image]');
		const inspector = container.querySelector<HTMLElement>('[data-playground-gallery-detail-inspector]');
		const headerActions = container.querySelector<HTMLElement>('[data-playground-gallery-detail-header-actions]');
		const currentName = container.querySelector<HTMLElement>('[data-playground-gallery-detail-current-name]');
		const nameField = container.querySelector<HTMLElement>('[data-playground-gallery-detail-name-field]');
		const scaleMetric = container.querySelector<HTMLElement>('[data-playground-gallery-detail-preview-scale]');
		const offsetMetric = container.querySelector<HTMLElement>('[data-playground-gallery-detail-preview-offset]');

		if (
			!stage ||
			!image ||
			!inspector ||
			!headerActions ||
			!currentName ||
			!nameField ||
			!scaleMetric ||
			!offsetMetric
		) {
			throw new Error('Gallery image detail playground demo failed to mount');
		}

		const state: GalleryImageDetailDemoState = {
			name: GALLERY_DETAIL_DEMO_INITIAL_NAME,
			draftName: GALLERY_DETAIL_DEMO_INITIAL_NAME,
			scale: GALLERY_DETAIL_DEMO_MIN_SCALE,
			offsetX: 0,
			offsetY: 0,
			isDragging: false,
			dragStartX: 0,
			dragStartY: 0,
			dragOriginX: 0,
			dragOriginY: 0,
			isEditing: false,
		};

		const syncInspector = (): void => {
			inspector.dataset.playgroundGalleryDetailMode = state.isEditing ? 'edit' : 'read';
			currentName.textContent = state.name;

			if (state.isEditing) {
				headerActions.innerHTML = `
					<button class="pet-playground-gallery-detail__mode-action pet-playground-gallery-detail__mode-action--primary" type="button" data-playground-gallery-detail-save>保存</button>
					<button class="pet-playground-gallery-detail__mode-action" type="button" data-playground-gallery-detail-cancel>取消</button>
				`.trim();
				nameField.innerHTML = `
					<div class="pet-playground-gallery-detail__name-editor">
						<input
							class="pet-playground-gallery-detail__name-input"
							data-playground-gallery-detail-name-input
							type="text"
							value="${escapeGalleryDetailHtml(state.draftName)}"
							autocomplete="off"
							spellcheck="false"
						/>
					</div>
				`.trim();
				nameField.querySelector<HTMLInputElement>('[data-playground-gallery-detail-name-input]')?.focus();
				return;
			}

			headerActions.innerHTML = `
				<button class="pet-playground-gallery-detail__mode-action" type="button" data-playground-gallery-detail-edit>编辑</button>
			`.trim();
			nameField.replaceChildren();
			const nameValue = document.createElement('p');
			nameValue.className = 'pet-playground-gallery-detail__name-value';
			nameValue.dataset.playgroundGalleryDetailName = '';
			nameValue.textContent = state.name;
			nameField.append(nameValue);
		};

		const syncPreview = (): void => {
			image.style.transform = formatGalleryDetailTransform(state);
			stage.dataset.playgroundGalleryDetailZoomed =
				state.scale > GALLERY_DETAIL_DEMO_MIN_SCALE ? 'true' : 'false';
			stage.dataset.playgroundGalleryDetailDragging = state.isDragging ? 'true' : 'false';
			stage.style.cursor =
				state.scale > GALLERY_DETAIL_DEMO_MIN_SCALE
					? state.isDragging
						? 'grabbing'
						: 'grab'
					: 'zoom-in';
			scaleMetric.textContent = `${Math.round(state.scale * 100)}%`;
			offsetMetric.textContent = formatGalleryDetailOffsetLabel(state.offsetX, state.offsetY);
		};

		const sync = (): void => {
			syncInspector();
			syncPreview();
		};

		const handleWheel = (event: WheelEvent): void => {
			event.preventDefault();

			const direction = event.deltaY < 0 ? 1 : -1;
			const nextScale = clampGalleryDetailScale(
				state.scale + direction * GALLERY_DETAIL_DEMO_SCALE_STEP,
			);

			if (nextScale === state.scale) {
				return;
			}

			const stageWidth = stage.clientWidth || GALLERY_DETAIL_DEMO_FALLBACK_STAGE_WIDTH;
			const stageHeight = stage.clientHeight || GALLERY_DETAIL_DEMO_FALLBACK_STAGE_HEIGHT;

			state.scale = nextScale;
			state.offsetX = clampGalleryDetailOffset(state.offsetX, nextScale, stageWidth);
			state.offsetY = clampGalleryDetailOffset(state.offsetY, nextScale, stageHeight);

			if (nextScale === GALLERY_DETAIL_DEMO_MIN_SCALE) {
				state.offsetX = 0;
				state.offsetY = 0;
				state.isDragging = false;
			}

			syncPreview();
		};

		const handleMouseDown = (event: MouseEvent): void => {
			if (state.scale <= GALLERY_DETAIL_DEMO_MIN_SCALE || event.button !== 0) {
				return;
			}

			event.preventDefault();
			state.isDragging = true;
			state.dragStartX = event.clientX;
			state.dragStartY = event.clientY;
			state.dragOriginX = state.offsetX;
			state.dragOriginY = state.offsetY;
			syncPreview();
		};

		const handleMouseMove = (event: MouseEvent): void => {
			if (!state.isDragging) {
				return;
			}

			const stageWidth = stage.clientWidth || GALLERY_DETAIL_DEMO_FALLBACK_STAGE_WIDTH;
			const stageHeight = stage.clientHeight || GALLERY_DETAIL_DEMO_FALLBACK_STAGE_HEIGHT;
			const deltaX = event.clientX - state.dragStartX;
			const deltaY = event.clientY - state.dragStartY;

			state.offsetX = clampGalleryDetailOffset(
				state.dragOriginX + deltaX,
				state.scale,
				stageWidth,
			);
			state.offsetY = clampGalleryDetailOffset(
				state.dragOriginY + deltaY,
				state.scale,
				stageHeight,
			);
			syncPreview();
		};

		const handleMouseUp = (): void => {
			if (!state.isDragging) {
				return;
			}

			state.isDragging = false;
			syncPreview();
		};

		const handleInspectorClick = (event: Event): void => {
			const target = event.target;
			if (!(target instanceof HTMLElement)) {
				return;
			}

			if (target.closest('[data-playground-gallery-detail-edit]')) {
				state.isEditing = true;
				state.draftName = state.name;
				syncInspector();
				return;
			}

			if (target.closest('[data-playground-gallery-detail-save]')) {
				state.name = normalizeGalleryDetailName(state.draftName, state.name);
				state.draftName = state.name;
				state.isEditing = false;
				syncInspector();
				return;
			}

			if (target.closest('[data-playground-gallery-detail-cancel]')) {
				state.draftName = state.name;
				state.isEditing = false;
				syncInspector();
			}
		};

		const handleInspectorInput = (event: Event): void => {
			const target = event.target;
			if (!(target instanceof HTMLInputElement)) {
				return;
			}

			if (target.matches('[data-playground-gallery-detail-name-input]')) {
				state.draftName = target.value;
			}
		};

		stage.addEventListener('wheel', handleWheel, { passive: false });
		stage.addEventListener('mousedown', handleMouseDown);
		window.addEventListener('mousemove', handleMouseMove);
		window.addEventListener('mouseup', handleMouseUp);
		inspector.addEventListener('click', handleInspectorClick);
		inspector.addEventListener('input', handleInspectorInput);

		sync();

		return () => {
			stage.removeEventListener('wheel', handleWheel);
			stage.removeEventListener('mousedown', handleMouseDown);
			window.removeEventListener('mousemove', handleMouseMove);
			window.removeEventListener('mouseup', handleMouseUp);
			inspector.removeEventListener('click', handleInspectorClick);
			inspector.removeEventListener('input', handleInspectorInput);
		};
	},
};
