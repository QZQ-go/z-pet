import { getCurrentWindow } from '@tauri-apps/api/window';
import type { PetGalleryItem } from '../suite/pet-suite-model';
import { isBuiltinPetSuiteId } from '../suite/pet-suite-policy';
import type { PetPreferences } from '../state/pet-preferences-types';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { PET_CONSOLE_UI_CLASSES } from '../console/ui-classes';
import { mountPetTheme } from '../pet-theme';
import { isTauriRuntime } from '../shell/runtime-environment';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import {
	PET_GALLERY_PREVIEW_STORAGE_KEY,
	type PetGalleryPreviewItemPayload,
	writePetGalleryPreviewPayload,
} from '../shell/pet-gallery-preview-window';

interface GalleryPreviewPayload extends PetGalleryPreviewItemPayload {
	sequence?: readonly PetGalleryPreviewItemPayload[];
}

interface GalleryPreviewMetadata {
	resolution: string;
	fileType: string;
	fileSize: string;
}

interface GalleryPreviewState extends GalleryPreviewPayload {
	/** 打开窗口时带上的浏览序列；缺省为空表示只能看当前这一张。 */
	sequence: readonly PetGalleryPreviewItemPayload[];
	scale: number;
	offsetX: number;
	offsetY: number;
	isDragging: boolean;
	dragStartX: number;
	dragStartY: number;
	dragOriginX: number;
	dragOriginY: number;
	isEditing: boolean;
	editSessionId: number;
	draftName: string;
	metadata: GalleryPreviewMetadata;
}

const GALLERY_PREVIEW_MIN_SCALE = 1;
const GALLERY_PREVIEW_MAX_SCALE = 4;
const GALLERY_PREVIEW_SCALE_STEP = 0.1;
const GALLERY_PREVIEW_FALLBACK_STAGE_WIDTH = 640;
const GALLERY_PREVIEW_FALLBACK_STAGE_HEIGHT = 520;

function createFallbackStorage(): Pick<Storage, 'getItem' | 'setItem'> {
	const map = new Map<string, string>();

	return {
		getItem(key: string): string | null {
			return map.get(key) ?? null;
		},
		setItem(key: string, value: string): void {
			map.set(key, value);
		},
	};
}

function resolveStorage(): Pick<Storage, 'getItem' | 'setItem'> {
	if (
		typeof window !== 'undefined' &&
		window.localStorage &&
		typeof window.localStorage.getItem === 'function' &&
		typeof window.localStorage.setItem === 'function'
	) {
		return window.localStorage;
	}

	return createFallbackStorage();
}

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

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function resolveInitialMetadata(payload: GalleryPreviewPayload): GalleryPreviewMetadata {
	return {
		resolution: '读取中',
		fileType: resolveFileTypeLabel(payload),
		fileSize: resolveFileSizeLabel(payload.src),
	};
}

function createGalleryPreviewState(payload: GalleryPreviewPayload): GalleryPreviewState {
	return {
		...payload,
		sequence: payload.sequence ?? [],
		scale: GALLERY_PREVIEW_MIN_SCALE,
		offsetX: 0,
		offsetY: 0,
		isDragging: false,
		dragStartX: 0,
		dragStartY: 0,
		dragOriginX: 0,
		dragOriginY: 0,
		isEditing: false,
		editSessionId: 0,
		draftName: payload.title,
		metadata: resolveInitialMetadata(payload),
	};
}

function parsePreviewItemPayload(value: unknown): PetGalleryPreviewItemPayload | null {
	if (!value || typeof value !== 'object') {
		return null;
	}

	const candidate = value as Partial<PetGalleryPreviewItemPayload>;
	if (
		typeof candidate.src !== 'string' ||
		candidate.src.length === 0 ||
		typeof candidate.title !== 'string'
	) {
		return null;
	}

	return {
		suiteId: typeof candidate.suiteId === 'string' ? candidate.suiteId : undefined,
		itemId: typeof candidate.itemId === 'string' ? candidate.itemId : null,
		src: candidate.src,
		title: candidate.title,
		fallbackTitle:
			typeof candidate.fallbackTitle === 'string' && candidate.fallbackTitle.trim().length > 0
				? candidate.fallbackTitle.trim()
				: candidate.title,
		originalImageName:
			typeof candidate.originalImageName === 'string' &&
			candidate.originalImageName.trim().length > 0
				? candidate.originalImageName.trim()
				: candidate.title,
		editable: candidate.editable === true,
	};
}

function parsePayload(value: string | null): GalleryPreviewPayload | null {
	if (!value) {
		return null;
	}

	try {
		const parsed = JSON.parse(value) as unknown;
		if (!parsed || typeof parsed !== 'object') {
			return null;
		}

		const payload = parsePreviewItemPayload(parsed);
		if (!payload) {
			return null;
		}

		const rawSequence = (parsed as { sequence?: unknown }).sequence;
		const sequence = Array.isArray(rawSequence)
			? rawSequence
				.map(parsePreviewItemPayload)
				.filter((entry): entry is PetGalleryPreviewItemPayload => entry !== null)
			: [];

		return { ...payload, sequence };
	} catch {
		return null;
	}
}

/** 当前图片在浏览序列里的位置；匹配不到时返回 -1，表示不提供切换。 */
function resolveSequenceIndex(state: GalleryPreviewState): number {
	const { sequence } = state;
	if (sequence.length === 0) {
		return -1;
	}

	if (state.itemId) {
		const matched = sequence.findIndex((entry) => entry.itemId === state.itemId);
		if (matched >= 0) {
			return matched;
		}
	}

	return sequence.findIndex((entry) => entry.src === state.src);
}

function resolveNavigableIndex(state: GalleryPreviewState): number {
	const index = resolveSequenceIndex(state);

	return state.sequence.length > 1 ? index : -1;
}

function resolveDisplayName(item: PetGalleryItem | null, fallbackTitle: string): string {
	if (!item) {
		return fallbackTitle;
	}

	const candidates = [item.userImageName, item.name, item.originalImageName, fallbackTitle];

	for (const candidate of candidates) {
		if (typeof candidate !== 'string') {
			continue;
		}

		const normalizedCandidate = candidate.trim();

		if (normalizedCandidate.length > 0) {
			return normalizedCandidate;
		}
	}

	return fallbackTitle;
}

function resolveSystemDisplayName(
	snapshot: PetPreferences,
	itemId: string | null,
	fallbackTitle: string,
): string {
	if (!itemId || isBuiltinPetSuiteId(snapshot.suiteLibrary.activeSuiteId)) {
		return fallbackTitle;
	}

	const systemName = snapshot.gallerySystemItemNames[itemId];
	return typeof systemName === 'string' && systemName.trim().length > 0
		? systemName.trim()
		: fallbackTitle;
}

function resolveGalleryDisplayName(
	snapshot: PetPreferences,
	itemId: string | null,
	fallbackTitle: string,
): string {
	const galleryItem = findGalleryItem(snapshot, itemId);
	return galleryItem
		? resolveDisplayName(galleryItem, fallbackTitle)
		: resolveSystemDisplayName(snapshot, itemId, fallbackTitle);
}

function findGalleryItem(snapshot: PetPreferences, itemId: string | null): PetGalleryItem | null {
	if (!itemId) {
		return null;
	}

	return snapshot.galleryItems.find((item) => item.id === itemId) ?? null;
}

function resolveInitialPayload(storage: Pick<Storage, 'getItem'>): GalleryPreviewPayload {
	const url = new URL(window.location.href);
	const src = url.searchParams.get('src');
	const title = url.searchParams.get('title');

	if (src && title) {
		return {
			itemId: null,
			src,
			title,
			fallbackTitle: title,
			originalImageName: url.searchParams.get('originalImageName') ?? title,
			editable: url.searchParams.get('editable') === 'true',
		};
	}

	return parsePayload(storage.getItem(PET_GALLERY_PREVIEW_STORAGE_KEY)) ?? {
		itemId: null,
		src: '',
		title: '图片详情',
		fallbackTitle: '图片详情',
		originalImageName: '图片详情',
		editable: false,
	};
}

function reconcileInitialPayload(
	payload: GalleryPreviewPayload,
	snapshot: PetPreferences,
): GalleryPreviewPayload {
	const suiteId = payload.suiteId ?? snapshot.suiteLibrary.activeSuiteId;
	if (suiteId !== snapshot.suiteLibrary.activeSuiteId) return payload;
	const galleryItem = findGalleryItem(snapshot, payload.itemId);

	return {
		...payload,
		suiteId,
		title: resolveGalleryDisplayName(snapshot, payload.itemId, payload.fallbackTitle),
		originalImageName: galleryItem
			? galleryItem.originalImageName.trim().length > 0
				? galleryItem.originalImageName
				: payload.originalImageName
			: payload.originalImageName,
	};
}

function resolveFileTypeLabel(payload: Pick<GalleryPreviewPayload, 'originalImageName' | 'src'>): string {
	const dataUrlMatch = /^data:image\/([a-zA-Z0-9.+-]+);/u.exec(payload.src);

	if (dataUrlMatch?.[1]) {
		return dataUrlMatch[1].toUpperCase();
	}

	const extensionMatch = /\.([a-zA-Z0-9]+)$/u.exec(payload.originalImageName);

	if (extensionMatch?.[1]) {
		return extensionMatch[1].toUpperCase();
	}

	return '未知';
}

function resolveFileSizeLabel(src: string): string {
	const dataPrefixIndex = src.indexOf('base64,');

	if (dataPrefixIndex === -1) {
		return '—';
	}

	const base64Value = src.slice(dataPrefixIndex + 'base64,'.length);
	const paddingLength = base64Value.endsWith('==') ? 2 : base64Value.endsWith('=') ? 1 : 0;
	const byteLength = Math.max(0, Math.floor((base64Value.length * 3) / 4) - paddingLength);

	if (byteLength >= 1024 * 1024) {
		return `${(byteLength / (1024 * 1024)).toFixed(1)} MB`;
	}

	if (byteLength >= 1024) {
		return `${Math.round(byteLength / 1024)} KB`;
	}

	return `${byteLength} B`;
}

function loadImageResolution(src: string): Promise<string> {
	if (typeof Image === 'undefined') {
		return Promise.resolve('—');
	}

	return new Promise((resolve) => {
		const image = new Image();

		const finalize = (resolution: string): void => {
			image.onload = null;
			image.onerror = null;
			resolve(resolution);
		};

		image.onload = () => {
			const width = image.naturalWidth || image.width;
			const height = image.naturalHeight || image.height;

			if (width > 0 && height > 0) {
				finalize(`${width} × ${height}`);
				return;
			}

			finalize('—');
		};

		image.onerror = () => {
			finalize('—');
		};

		image.src = src;
	});
}

export { PET_GALLERY_PREVIEW_STORAGE_KEY };

export async function mountPetGalleryPreviewApp(root: HTMLElement): Promise<() => void> {
	const storage = resolveStorage();
	const bootstrap = await bootstrapPetPreferences();

	if (bootstrap.status !== 'ready') {
		// 初始化失败不得静默退回 localStorage：给出明确失败表面，保留可重试入口。
		root.innerHTML = `
			<div class="pet-gallery-preview-window" data-gallery-detail-window>
				<section class="pet-gallery-preview-window__preview-pane" data-gallery-detail-preview-pane>
					<p>偏好设置暂不可用（${bootstrap.status}）。请关闭本窗口后从控制台重试或恢复。</p>
				</section>
			</div>
		`.trim();

		return () => {
			root.innerHTML = '';
		};
	}

	const { service, operations } = bootstrap;
	const unmountPetTheme = mountPetTheme(service);
	let previewState = createGalleryPreviewState(
		reconcileInitialPayload(resolveInitialPayload(storage), service.getSnapshot()!),
	);
	const canRename = (): boolean => Boolean(previewState.itemId && previewState.editable && previewState.suiteId
		&& previewState.suiteId === service.getSnapshot()?.suiteLibrary.activeSuiteId
		&& !isBuiltinPetSuiteId(previewState.suiteId));

	root.innerHTML = `
		<div class="pet-gallery-preview-window" data-gallery-detail-window>
			<section class="pet-gallery-preview-window__preview-pane" data-gallery-detail-preview-pane>
				<div class="pet-gallery-preview-window__viewport">
					<div class="pet-gallery-preview-window__stage" data-gallery-preview-window-stage tabindex="0">
						<img class="pet-gallery-preview-window__image" data-gallery-preview-window-image src="" alt="" draggable="false" />
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost} pet-gallery-preview-window__nav pet-gallery-preview-window__nav--previous" type="button" data-gallery-preview-nav="previous" aria-label="上一张" title="上一张（←）" hidden>
						<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 4-4 4 4 4"/></svg>
					</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost} pet-gallery-preview-window__nav pet-gallery-preview-window__nav--next" type="button" data-gallery-preview-nav="next" aria-label="下一张" title="下一张（→）" hidden>
						<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 4 4 4-4 4"/></svg>
					</button>
					<p class="pet-gallery-preview-window__position" data-gallery-preview-position aria-live="polite" hidden></p>
				</div>
			</section>
			<aside class="pet-gallery-preview-window__inspector-pane" data-gallery-detail-inspector-pane></aside>
		</div>
	`.trim();

	const stage = root.querySelector<HTMLElement>('[data-gallery-preview-window-stage]');
	const image = root.querySelector<HTMLImageElement>('[data-gallery-preview-window-image]');
	const inspectorPane = root.querySelector<HTMLElement>('[data-gallery-detail-inspector-pane]');
	const previousNav = root.querySelector<HTMLButtonElement>('[data-gallery-preview-nav="previous"]');
	const nextNav = root.querySelector<HTMLButtonElement>('[data-gallery-preview-nav="next"]');
	const positionLabel = root.querySelector<HTMLElement>('[data-gallery-preview-position]');

	if (!stage || !image || !inspectorPane || !previousNav || !nextNav || !positionLabel) {
		throw new Error('Gallery preview window failed to mount');
	}

	// 编辑流关闭（取消 / 保存成功 / Escape）后，把焦点交还给新的编辑入口，
	// 而不是让重渲染把焦点甩回 body。
	const focusEditAction = (): void => {
		inspectorPane.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.focus();
	};

	// 外部提交触发的重渲染不得抢走用户当前焦点：记录检查栏内被聚焦控件的
	// data anchor，重渲染后按同一 anchor 恢复；舞台等非检查栏焦点不动。
	const syncWindowPreservingInspectorFocus = (): void => {
		const activeElement =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		let focusAnchor: string | null = null;

		if (activeElement && inspectorPane.contains(activeElement)) {
			const action = activeElement.getAttribute('data-gallery-detail-action');
			if (action) {
				focusAnchor = `[data-gallery-detail-action="${action}"]`;
			} else if (activeElement.hasAttribute('data-gallery-detail-name-input')) {
				focusAnchor = '[data-gallery-detail-name-input]';
			}
		}

		syncWindow();

		if (focusAnchor) {
			inspectorPane.querySelector<HTMLElement>(focusAnchor)?.focus();
		}
	};

	// 左右切换的可见与可用状态：没有相邻图片时整组不出现；序列两端和命名编辑中
	// 只置灰禁用，不静默丢掉未保存的命名草稿，也不让控件忽隐忽现。
	const syncBrowseControls = (): void => {
		const sequenceIndex = resolveNavigableIndex(previewState);
		const hasSequence = sequenceIndex >= 0;
		previousNav.hidden = !hasSequence;
		nextNav.hidden = !hasSequence;
		previousNav.disabled = !hasSequence || previewState.isEditing || sequenceIndex <= 0;
		nextNav.disabled = !hasSequence
			|| previewState.isEditing
			|| sequenceIndex >= previewState.sequence.length - 1;
		positionLabel.hidden = !hasSequence;
		positionLabel.textContent = hasSequence
			? `${sequenceIndex + 1} / ${previewState.sequence.length}`
			: '';
	};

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
		syncBrowseControls();
		document.title = previewState.title ? `${previewState.title} · 图片详情` : '图片详情';
	};

	const syncInspector = (): void => {
		const editable = canRename();
		if (!editable && previewState.isEditing) {
			previewState.isEditing = false;
			previewState.editSessionId += 1;
			previewState.draftName = previewState.title;
		}
		const displayName = escapeHtml(previewState.title);
		const originalImageName = escapeHtml(previewState.originalImageName || '—');
		const resolution = escapeHtml(previewState.metadata.resolution);
		const fileType = escapeHtml(previewState.metadata.fileType);
		const fileSize = escapeHtml(previewState.metadata.fileSize);
		const draftName = escapeHtml(previewState.draftName);

		inspectorPane.innerHTML = `
			<div class="pet-gallery-preview-window__inspector-header">
				<div class="pet-gallery-preview-window__inspector-copy">
					<p class="pet-gallery-preview-window__eyebrow">图片详情</p>
					<h1 class="pet-gallery-preview-window__title" data-gallery-detail-display-name>${displayName}</h1>
					<p class="pet-gallery-preview-window__subtitle">滚轮缩放图片，放大后可拖动查看。</p>
				</div>
				<div class="pet-gallery-preview-window__actions">
					${editable
						? previewState.isEditing
							? `
								<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-gallery-detail-action="save">保存</button>
								<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-gallery-detail-action="cancel">取消</button>
							`.trim()
							: `<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-gallery-detail-action="edit">编辑</button>`
						: ''}
				</div>
			</div>
			<section class="pet-gallery-preview-window__section">
				<div class="pet-gallery-preview-window__section-header">
					<h2 class="pet-gallery-preview-window__section-title">基本信息</h2>
				</div>
				<div class="pet-gallery-preview-window__field-row">
					${previewState.isEditing
						? `<label class="pet-gallery-preview-window__field-label" for="pet-gallery-detail-name-input">显示名称</label>
						<input id="pet-gallery-detail-name-input" class="pet-ui-text-input pet-gallery-preview-window__name-input" data-gallery-detail-name-input type="text" value="${draftName}" />`
						: `<span class="pet-gallery-preview-window__field-label">显示名称</span>
						<span class="pet-gallery-preview-window__field-value">${displayName}</span>`}
				</div>
			</section>
			<section class="pet-gallery-preview-window__section">
				<div class="pet-gallery-preview-window__section-header">
					<h2 class="pet-gallery-preview-window__section-title">元数据</h2>
				</div>
				<dl class="pet-gallery-preview-window__metadata">
					<div class="pet-gallery-preview-window__metadata-row">
						<dt>原始名称</dt>
						<dd>${originalImageName}</dd>
					</div>
					<div class="pet-gallery-preview-window__metadata-row">
						<dt>分辨率</dt>
						<dd>${resolution}</dd>
					</div>
					<div class="pet-gallery-preview-window__metadata-row">
						<dt>文件类型</dt>
						<dd>${fileType}</dd>
					</div>
					<div class="pet-gallery-preview-window__metadata-row">
						<dt>文件大小</dt>
						<dd>${fileSize}</dd>
					</div>
				</dl>
			</section>
		`.trim();

		const editAction = inspectorPane.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]');
		const saveAction = inspectorPane.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]');
		const cancelAction = inspectorPane.querySelector<HTMLButtonElement>('[data-gallery-detail-action="cancel"]');
		const nameInput = inspectorPane.querySelector<HTMLInputElement>('[data-gallery-detail-name-input]');

		editAction?.addEventListener('click', () => {
			if (!canRename() || !inspectorPane.contains(editAction)) return;
			previewState.editSessionId += 1;
			previewState.isEditing = true;
			previewState.draftName = previewState.title;
			syncInspector();
			inspectorPane.querySelector<HTMLInputElement>('[data-gallery-detail-name-input]')?.focus();
		});

		nameInput?.addEventListener('input', () => {
			previewState.draftName = nameInput.value;
		});

		cancelAction?.addEventListener('click', () => {
			previewState.isEditing = false;
			previewState.editSessionId += 1;
			previewState.draftName = previewState.title;
			syncInspector();
			focusEditAction();
		});

		saveAction?.addEventListener('click', () => {
			void (async () => {
				if (!previewState.itemId || !canRename() || !inspectorPane.contains(saveAction)) return;

				const editingStateAtSubmit = previewState;
				const editSessionAtSubmit = previewState.editSessionId;
				const nextDraftName = previewState.draftName.trim();
				const currentSnapshot = service.getSnapshot();
				if (!currentSnapshot) {
					return;
				}

				const isGalleryItem = Boolean(findGalleryItem(currentSnapshot, previewState.itemId));
				const outcome = isGalleryItem
					? await operations.setGalleryItemUserImageName(previewState.itemId, nextDraftName)
					: await operations.setGallerySystemItemName(previewState.itemId, nextDraftName);

				if (outcome.status !== 'committed' && outcome.status !== 'unchanged') {
					// 保存失败或冲突未解决：保留编辑态与草稿，不显示虚假成功。
					return;
				}

				// 异步保存回包时，编辑流可能已被关闭 / 被新一轮编辑或新载荷取代 / 窗口已卸载。
				// 此时不再重绘、不写预览载荷、不抢焦点；提交结果由偏好订阅自行追平显示名。
				if (
					previewState !== editingStateAtSubmit ||
					previewState.editSessionId !== editSessionAtSubmit ||
					!inspectorPane.isConnected
				) {
					return;
				}

				const nextSnapshot = outcome.snapshot;
				const updatedItem = findGalleryItem(nextSnapshot, previewState.itemId);
				previewState.title = updatedItem
					? resolveDisplayName(updatedItem, previewState.fallbackTitle)
					: resolveSystemDisplayName(nextSnapshot, previewState.itemId, previewState.fallbackTitle);
				previewState.originalImageName = updatedItem?.originalImageName || previewState.originalImageName;
				previewState.draftName = previewState.title;
				previewState.isEditing = false;
				previewState.editSessionId += 1;
				writePetGalleryPreviewPayload(storage, previewState);
				syncPreview();
				syncInspector();
				focusEditAction();
			})();
		});

		// 编辑态切换只重绘检查栏，切换按钮的可用状态要跟着刷新。
		syncBrowseControls();
	};

	const syncWindow = (): void => {
		syncPreview();
		syncInspector();
	};

	const refreshResolution = async (): Promise<void> => {
		const stateAtRequest = previewState;
		const resolution = await loadImageResolution(stateAtRequest.src);

		// 只有当前载荷仍是发起请求的那一份时才回写，切换到另一张后旧结果不再覆盖新图信息。
		if (previewState !== stateAtRequest) {
			return;
		}

		previewState.metadata = {
			...previewState.metadata,
			resolution,
		};
		syncInspector();
	};

	const replacePayload = (
		payload: GalleryPreviewPayload,
		options: { focusStage?: boolean; persist?: boolean } = {},
	): void => {
		previewState = createGalleryPreviewState(payload);
		syncWindow();
		void refreshResolution();

		if (options.persist) {
			writePetGalleryPreviewPayload(storage, previewState);
		}

		if (options.focusStage !== false) {
			stage.focus();
		}
	};

	// 上一张 / 下一张：沿打开窗口时的图库筛选顺序移动，并按最新快照追平名称。
	const navigatePreview = (delta: number): void => {
		if (previewState.isEditing) {
			return;
		}

		const sequenceIndex = resolveNavigableIndex(previewState);
		if (sequenceIndex < 0) {
			return;
		}

		const target = previewState.sequence[sequenceIndex + delta];
		if (!target) {
			return;
		}

		const snapshot = service.getSnapshot();
		const ownedTarget = { ...target, suiteId: previewState.suiteId };
		const nextPayload = snapshot ? reconcileInitialPayload(ownedTarget, snapshot) : ownedTarget;
		const { sequence } = previewState;
		const navHadFocus = document.activeElement === previousNav || document.activeElement === nextNav;

		replacePayload({ ...nextPayload, sequence }, { focusStage: false, persist: true });

		// 走到序列端点时按钮变为 disabled 会丢焦点：交给可缩放舞台，键盘浏览不中断。
		if (
			navHadFocus &&
			document.activeElement !== previousNav &&
			document.activeElement !== nextNav
		) {
			stage.focus();
		}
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
		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
				return;
			}

			const target = event.target;
			// 命名输入等可编辑控件里的左右键属于光标移动，不抢来切换图片。
			if (
				previewState.isEditing ||
				(target instanceof HTMLElement &&
					(target.isContentEditable || target.matches('input, textarea, select')))
			) {
				return;
			}

			if (resolveNavigableIndex(previewState) < 0) {
				return;
			}

			event.preventDefault();
			navigatePreview(event.key === 'ArrowLeft' ? -1 : 1);
			return;
		}

		if (event.key !== 'Escape') {
			return;
		}

		if (previewState.isEditing) {
			previewState.isEditing = false;
			previewState.draftName = previewState.title;
			previewState.editSessionId += 1;
			syncInspector();
			focusEditAction();
			return;
		}

		if (isTauriRuntime()) {
			void getCurrentWindow().close().catch((error: unknown) => {
				recordRendererDiagnostic({
					surface: 'gallery-preview',
					category: 'gallery-preview-close',
					severity: 'warn',
					message: 'Failed to close gallery preview window',
					error,
				});
			});
		} else {
			window.close();
		}
	};

	const refreshTitleFromSnapshot = (): void => {
		const nextSnapshot = service.getSnapshot();
		if (!nextSnapshot || previewState.suiteId !== nextSnapshot.suiteLibrary.activeSuiteId) {
			syncWindowPreservingInspectorFocus();
			return;
		}

		const updatedItem = findGalleryItem(nextSnapshot, previewState.itemId);
		previewState.title = updatedItem
			? resolveDisplayName(updatedItem, previewState.fallbackTitle)
			: resolveSystemDisplayName(nextSnapshot, previewState.itemId, previewState.fallbackTitle);
		previewState.originalImageName = updatedItem
			? updatedItem.originalImageName.trim().length > 0
				? updatedItem.originalImageName
				: previewState.originalImageName
			: previewState.originalImageName;
		if (!previewState.isEditing) {
			previewState.draftName = previewState.title;
		}
		// 外部提交的重渲染走焦点保留版本，不把用户焦点甩回 body。
		syncWindowPreservingInspectorFocus();
	};

	// 其他窗口的 revision 变化：订阅 service 快照，追平显示名。
	const unsubscribePreferences = service.subscribe(() => {
		refreshTitleFromSnapshot();
	});

	const handleStorage = (event: StorageEvent): void => {
		if (event.key !== PET_GALLERY_PREVIEW_STORAGE_KEY) {
			return;
		}

		const payload = parsePayload(event.newValue);
		if (payload) {
			replacePayload({ ...payload, suiteId: payload.suiteId ?? service.getSnapshot()?.suiteLibrary.activeSuiteId });
		}
	};

	stage.addEventListener('wheel', handleWheel, { passive: false });
	stage.addEventListener('mousedown', handleMouseDown);
	previousNav.addEventListener('click', () => navigatePreview(-1));
	nextNav.addEventListener('click', () => navigatePreview(1));
	window.addEventListener('mousemove', handleMouseMove);
	window.addEventListener('mouseup', handleMouseUp);
	window.addEventListener('keydown', handleWindowKeyDown);
	window.addEventListener('storage', handleStorage);

	syncWindow();
	void refreshResolution();

	return () => {
		unmountPetTheme();
		unsubscribePreferences();
		window.removeEventListener('mousemove', handleMouseMove);
		window.removeEventListener('mouseup', handleMouseUp);
		window.removeEventListener('keydown', handleWindowKeyDown);
		window.removeEventListener('storage', handleStorage);
	};
}
