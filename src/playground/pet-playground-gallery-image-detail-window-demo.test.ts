// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { petPlaygroundGalleryImageDetailWindowDemo } from './pet-playground-gallery-image-detail-window-demo';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const root = document.createElement('div');
	root.innerHTML = petPlaygroundGalleryImageDetailWindowDemo.render();
	const cleanup = petPlaygroundGalleryImageDetailWindowDemo.setup(root);
	return { root, cleanup };
}

function getRequiredElement<T extends HTMLElement>(root: HTMLElement, selector: string): T {
	const element = root.querySelector<T>(selector);

	if (!element) {
		throw new Error(`Expected element for selector: ${selector}`);
	}

	return element;
}

describe('pet-playground-gallery-image-detail-window-demo', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('renders a Chinese preview-first layout with a quiet inspector in read mode by default', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-playground-gallery-detail-root]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-preview-pane]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-preview-stage]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-inspector]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-mode]')?.getAttribute('data-playground-gallery-detail-mode')).toBe('read');
		expect(root.querySelector('[data-playground-gallery-detail-name]')?.textContent).toContain('默认静息素材');
		expect(root.querySelector('[data-playground-gallery-detail-image]')?.getAttribute('src')).toContain('pet-xiaoz-idle.webp');
		expect(root.querySelector('[data-playground-gallery-detail-meta="original-name"]')?.textContent).toBe('pet-xiaoz-idle.webp');
		expect(root.querySelector('[data-playground-gallery-detail-name-input]')).toBeNull();
		expect(root.textContent).toContain('试验场演示');
		expect(root.textContent).toContain('合并后的图片详情窗');
		expect(root.textContent).toContain('预览区');
		expect(root.textContent).toContain('检查区');
		expect(root.textContent).toContain('基础信息');
		expect(root.textContent).toContain('元数据');
		expect(getRequiredElement<HTMLButtonElement>(root, '[data-playground-gallery-detail-edit]').textContent).toBe('编辑');

		cleanup();
	});

	it('edits the demo name locally while keeping metadata rows read-only', () => {
		const { root, cleanup } = mountDemo();
		const originalName = root.querySelector('[data-playground-gallery-detail-meta="original-name"]')?.textContent;
		const resolution = root.querySelector('[data-playground-gallery-detail-meta="resolution"]')?.textContent;

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-gallery-detail-edit]').click();

		expect(root.querySelector('[data-playground-gallery-detail-mode]')?.getAttribute('data-playground-gallery-detail-mode')).toBe('edit');

		const nameInput = getRequiredElement<HTMLInputElement>(root, '[data-playground-gallery-detail-name-input]');
		nameInput.value = '静态星光';
		nameInput.dispatchEvent(new Event('input', { bubbles: true }));
		expect(getRequiredElement<HTMLButtonElement>(root, '[data-playground-gallery-detail-save]').textContent).toBe('保存');
		expect(getRequiredElement<HTMLButtonElement>(root, '[data-playground-gallery-detail-cancel]').textContent).toBe('取消');
		getRequiredElement<HTMLButtonElement>(root, '[data-playground-gallery-detail-save]').click();

		expect(root.querySelector('[data-playground-gallery-detail-name]')?.textContent).toBe('静态星光');
		expect(root.querySelector('[data-playground-gallery-detail-meta="original-name"]')?.textContent).toBe(originalName);
		expect(root.querySelector('[data-playground-gallery-detail-meta="resolution"]')?.textContent).toBe(resolution);

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-gallery-detail-edit]').click();
		const secondInput = getRequiredElement<HTMLInputElement>(root, '[data-playground-gallery-detail-name-input]');
		secondInput.value = '不会保存';
		secondInput.dispatchEvent(new Event('input', { bubbles: true }));
		getRequiredElement<HTMLButtonElement>(root, '[data-playground-gallery-detail-cancel]').click();

		expect(root.querySelector('[data-playground-gallery-detail-name]')?.textContent).toBe('静态星光');
		expect(root.querySelector('[data-playground-gallery-detail-name-input]')).toBeNull();

		cleanup();
	});

	it('renders saved HTML-like names as plain text in read mode', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-gallery-detail-edit]').click();

		const nameInput = getRequiredElement<HTMLInputElement>(root, '[data-playground-gallery-detail-name-input]');
		nameInput.value = '<img src=x onerror=alert(1)>静态星光';
		nameInput.dispatchEvent(new Event('input', { bubbles: true }));
		getRequiredElement<HTMLButtonElement>(root, '[data-playground-gallery-detail-save]').click();

		const nameValue = getRequiredElement<HTMLElement>(root, '[data-playground-gallery-detail-name]');
		expect(nameValue.textContent).toBe('<img src=x onerror=alert(1)>静态星光');
		expect(nameValue.querySelector('img')).toBeNull();

		cleanup();
	});

	it('exposes observable zoom and pan state changes on the demo preview', () => {
		const { root, cleanup } = mountDemo();
		const stage = getRequiredElement<HTMLElement>(root, '[data-playground-gallery-detail-preview-stage]');
		const image = getRequiredElement<HTMLImageElement>(root, '[data-playground-gallery-detail-image]');

		expect(root.textContent).toContain('滚轮缩放；仅在放大后可拖拽。');
		expect(image.style.transform).toBe('translate(0px, 0px) scale(1)');
		expect(stage.style.cursor).toBe('zoom-in');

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
				clientX: 148,
				clientY: 108,
				bubbles: true,
			}),
		);
		window.dispatchEvent(
			new MouseEvent('mouseup', {
				button: 0,
				clientX: 148,
				clientY: 108,
				bubbles: true,
			}),
		);

		expect(stage.style.cursor).toBe('grab');
		expect(image.style.transform).toContain('translate(28px, 18px)');

		stage.dispatchEvent(
			new WheelEvent('wheel', {
				deltaY: 120,
				bubbles: true,
				cancelable: true,
			}),
		);

		expect(stage.style.cursor).toBe('zoom-in');
		expect(image.style.transform).toBe('translate(0px, 0px) scale(1)');

		cleanup();
	});
});
