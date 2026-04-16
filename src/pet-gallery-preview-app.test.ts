// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	mountPetGalleryPreviewApp,
	PET_GALLERY_PREVIEW_STORAGE_KEY,
} from './pet-gallery-preview-app';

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

describe('pet-gallery-preview-app', () => {
	beforeEach(() => {
		vi.stubGlobal('localStorage', createStorageStub());
	});

	afterEach(() => {
		vi.restoreAllMocks();
		window.history.replaceState({}, '', 'http://localhost:3000/');
	});

	it('renders a standalone preview window as a fit-first native canvas without in-window close controls', () => {
		const root = document.createElement('div');
		const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => undefined);

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=gallery-preview&src=%2Fidle.webp&title=%E5%BE%85%E6%9C%BA%E9%BB%98%E8%AE%A4',
		);

		mountPetGalleryPreviewApp(root);

		const image = getPreviewImage(root);
		const stage = getPreviewStage(root);

		expect(image.getAttribute('src')).toBe('/idle.webp');
		expect(image.getAttribute('alt')).toBe('待机默认');
		expect(image.style.transform).toBe('translate(0px, 0px) scale(1)');
		expect(stage.style.cursor).toBe('zoom-in');
		expect(root.querySelector('.pet-gallery-preview-window__toolbar')).toBeNull();
		expect(root.querySelector('[data-gallery-preview-window-close]')).toBeNull();
		expect(root.querySelector('[data-gallery-preview-window-copy]')).toBeNull();

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

		expect(closeSpy).toHaveBeenCalledOnce();
	});

	it('zooms and pans the standalone preview image after wheel input', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=gallery-preview&src=%2Fidle.webp&title=%E5%BE%85%E6%9C%BA%E9%BB%98%E8%AE%A4',
		);

		mountPetGalleryPreviewApp(root);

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
		expect(stage.style.cursor).toBe('grabbing');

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
	});

	it('updates the preview image when another window writes a new payload', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=gallery-preview&src=%2Fidle.webp&title=%E5%BE%85%E6%9C%BA%E9%BB%98%E8%AE%A4',
		);

		mountPetGalleryPreviewApp(root);

		window.dispatchEvent(
			new StorageEvent('storage', {
				key: PET_GALLERY_PREVIEW_STORAGE_KEY,
				newValue: JSON.stringify({
					src: '/working.webp',
					title: '工作状态',
				}),
			}),
		);

		expect(getPreviewImage(root).getAttribute('src')).toBe('/working.webp');
		expect(getPreviewImage(root).getAttribute('alt')).toBe('工作状态');
		expect(getPreviewImage(root).style.transform).toBe('translate(0px, 0px) scale(1)');
	});

	it('falls back to the stored payload when the preview route has no src params', () => {
		const root = document.createElement('div');

		localStorage.setItem(
			PET_GALLERY_PREVIEW_STORAGE_KEY,
			JSON.stringify({
				src: '/working.webp',
				title: '工作状态',
			}),
		);
		window.history.replaceState({}, '', 'http://localhost:3000/?view=gallery-preview');

		mountPetGalleryPreviewApp(root);

		expect(getPreviewImage(root).getAttribute('src')).toBe('/working.webp');
		expect(getPreviewImage(root).getAttribute('alt')).toBe('工作状态');
		expect(getPreviewImage(root).style.transform).toBe('translate(0px, 0px) scale(1)');
	});
});
