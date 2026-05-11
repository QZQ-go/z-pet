// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	mountPetGalleryPreviewApp,
	PET_GALLERY_PREVIEW_STORAGE_KEY,
} from './pet-gallery-preview-app';
import { loadPetPreferences, PREFERENCES_KEY, savePetPreferences } from '../state/pet-preferences';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';

function createStorageStub(): Storage {
	const map = new Map<string, string>();

	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

function seedDetailPayload(storage: Storage, overrides: Partial<{
	itemId: string | null;
	src: string;
	title: string;
	fallbackTitle: string;
	originalImageName: string;
	editable: boolean;
}> = {}): void {
	storage.setItem(
		PET_GALLERY_PREVIEW_STORAGE_KEY,
		JSON.stringify({
			itemId: 'gallery-1',
			src: '/idle.webp',
			title: 'Quiet idle',
			fallbackTitle: 'Quiet idle',
			originalImageName: 'quiet-idle.png',
			editable: true,
			...overrides,
		}),
	);
}

function seedPreferences(storage: Storage): void {
	savePetPreferences(storage, {
		petScale: 1,
		restConfig: DEFAULT_PET_REST_CONFIG,
		appearanceSources: {},
		actionEditorActionGroupSettings: {},
		galleryItems: [
			{
				id: 'gallery-1',
				name: 'Quiet idle',
				originalImageName: 'quiet-idle.png',
				userImageName: '安静待机',
				src: '/idle.webp',
			},
		],
		gallerySystemItemNames: {},
		dividerPercent: 50,
	});
}

function getPreviewImage(root: HTMLElement): HTMLImageElement {
	const image = root.querySelector<HTMLImageElement>('[data-gallery-preview-window-image]');

	if (!image) {
		throw new Error('Expected gallery preview image to mount');
	}

	return image;
}

function getPreviewStage(root: HTMLElement): HTMLElement {
	const stage = root.querySelector<HTMLElement>('[data-gallery-preview-window-stage]');

	if (!stage) {
		throw new Error('Expected gallery preview stage to mount');
	}

	return stage;
}

function getDisplayName(root: HTMLElement): HTMLElement {
	const element = root.querySelector<HTMLElement>('[data-gallery-detail-display-name]');

	if (!element) {
		throw new Error('Expected gallery detail display name to mount');
	}

	return element;
}

function getNameInput(root: HTMLElement): HTMLInputElement {
	const input = root.querySelector<HTMLInputElement>('[data-gallery-detail-name-input]');

	if (!input) {
		throw new Error('Expected gallery detail name input to mount');
	}

	return input;
}

function mountDetailWindow(): { root: HTMLElement; cleanup: () => void } {
	const root = document.createElement('div');
	const cleanup = mountPetGalleryPreviewApp(root);
	return { root, cleanup };
}

describe('pet-gallery-preview-app', () => {
	beforeEach(() => {
		const storage = createStorageStub();
		vi.stubGlobal('localStorage', storage);
		seedDetailPayload(storage);
		seedPreferences(storage);
		window.history.replaceState({}, '', 'http://localhost:3000/?view=gallery-preview');
	});

	afterEach(() => {
		vi.restoreAllMocks();
		window.history.replaceState({}, '', 'http://localhost:3000/');
	});

	it('renders a dedicated detail window with preview-left and inspector-right sections in default read mode', () => {
		const { root, cleanup } = mountDetailWindow();


		expect(root.querySelector('[data-gallery-detail-window]')).not.toBeNull();
		expect(root.querySelector('[data-gallery-detail-preview-pane]')).not.toBeNull();
		expect(root.querySelector('[data-gallery-detail-inspector-pane]')).not.toBeNull();
		expect(getPreviewImage(root).getAttribute('src')).toBe('/idle.webp');
		expect(getPreviewImage(root).getAttribute('alt')).toBe('安静待机');
		expect(getDisplayName(root).textContent).toContain('安静待机');
		expect(root.textContent).toContain('基本信息');
		expect(root.textContent).toContain('原始名称');
		expect(root.textContent).toContain('分辨率');
		expect(root.textContent).toContain('文件类型');
		expect(root.textContent).toContain('文件大小');
		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-action="cancel"]')).toBeNull();

		cleanup();
	});

	it('enters edit mode, saves the edited display name, and persists it to preferences.galleryItems[].userImageName', () => {
		const { root, cleanup } = mountDetailWindow();

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();

		const input = getNameInput(root);
		input.value = '休息室待机';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]')?.click();

		expect(getDisplayName(root).textContent).toContain('休息室待机');
		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		expect(loadPetPreferences(localStorage).galleryItems).toEqual([
			{
				id: 'gallery-1',
				name: 'Quiet idle',
				originalImageName: 'quiet-idle.png',
				suiteId: 'default-suite',
				userImageName: '休息室待机',
				src: '/idle.webp',
			},
		]);

		cleanup();
	});

	it('allows system gallery images to be renamed for search and persists the override separately', () => {
		const storage = createStorageStub();
		vi.stubGlobal('localStorage', storage);
		seedDetailPayload(storage, {
			itemId: 'idle',
			title: '待机默认',
			fallbackTitle: '待机默认',
			originalImageName: 'pet-idle.webp',
			editable: true,
		});
		seedPreferences(storage);
		window.history.replaceState({}, '', 'http://localhost:3000/?view=gallery-preview');

		const { root, cleanup } = mountDetailWindow();

		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();
		const input = getNameInput(root);
		input.value = '默认待机姿势';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]')?.click();

		expect(getDisplayName(root).textContent).toContain('默认待机姿势');
		expect(loadPetPreferences(localStorage).gallerySystemItemNames).toEqual({
			idle: '默认待机姿势',
		});
		expect(loadPetPreferences(localStorage).galleryItems[0]?.userImageName).toBe('安静待机');

		cleanup();
	});

	it('cancels local edits without mutating persisted gallery preferences', () => {
		const { root, cleanup } = mountDetailWindow();

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();

		const input = getNameInput(root);
		input.value = '不会保存';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="cancel"]')?.click();

		expect(getDisplayName(root).textContent).toContain('安静待机');
		expect(loadPetPreferences(localStorage).galleryItems[0]?.userImageName).toBe('安静待机');

		cleanup();
	});

	it('cancels edit mode on Escape before closing the window', () => {
		const { root, cleanup } = mountDetailWindow();
		const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => undefined);

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();
		const input = getNameInput(root);
		input.value = '不会保存';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

		expect(closeSpy).not.toHaveBeenCalled();
		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-action="cancel"]')).toBeNull();
		expect(getDisplayName(root).textContent).toContain('安静待机');

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

		expect(closeSpy).toHaveBeenCalledOnce();

		cleanup();
	});

	it('refreshes the displayed name when shared preferences storage changes for the same gallery item', () => {
		const { root, cleanup } = mountDetailWindow();

		savePetPreferences(localStorage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: 'gallery-1',
					name: 'Quiet idle',
					originalImageName: 'quiet-idle.png',
					userImageName: '跨窗口更新',
					src: '/idle.webp',
				},
			],
			dividerPercent: 50,
		});

		window.dispatchEvent(
			new StorageEvent('storage', {
				key: PREFERENCES_KEY,
				newValue: localStorage.getItem(PREFERENCES_KEY),
			}),
		);

		expect(getDisplayName(root).textContent).toContain('跨窗口更新');
		expect(getPreviewImage(root).getAttribute('alt')).toBe('跨窗口更新');

		cleanup();
	});

	it('updates the detail window payload from storage writes while keeping zoom and pan behavior', () => {
		const { root, cleanup } = mountDetailWindow();

		const image = getPreviewImage(root);
		const stage = getPreviewStage(root);

		stage.dispatchEvent(
			new WheelEvent('wheel', {
				deltaY: -120,
				bubbles: true,
				cancelable: true,
			}),
		);

		expect(stage.style.cursor).toBe('grab');
		expect(image.style.transform).toContain('scale(1.1)');

		stage.dispatchEvent(
			new MouseEvent('mousedown', {
				button: 0,
				buttons: 1,
				clientX: 120,
				clientY: 90,
				bubbles: true,
			}),
		);
		window.dispatchEvent(
			new MouseEvent('mousemove', {
				buttons: 1,
				clientX: 152,
				clientY: 114,
				bubbles: true,
			}),
		);
		window.dispatchEvent(
			new MouseEvent('mouseup', {
				button: 0,
				clientX: 152,
				clientY: 114,
				bubbles: true,
			}),
		);

		expect(stage.style.cursor).toBe('grab');
		expect(image.style.transform).toContain('translate(32px, 24px)');

		window.dispatchEvent(
			new StorageEvent('storage', {
				key: PET_GALLERY_PREVIEW_STORAGE_KEY,
				newValue: JSON.stringify({
					itemId: 'gallery-1',
					src: '/working.webp',
					title: '工作状态',
					originalImageName: 'working.webp',
					editable: true,
				}),
			}),
		);

		expect(getPreviewImage(root).getAttribute('src')).toBe('/working.webp');
		expect(getPreviewImage(root).getAttribute('alt')).toBe('工作状态');
		expect(getPreviewImage(root).style.transform).toBe('translate(0px, 0px) scale(1)');

		cleanup();
	});
});
