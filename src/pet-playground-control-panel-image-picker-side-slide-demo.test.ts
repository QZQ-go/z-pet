// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { getPetPlaygroundDemoById } from './pet-playground-registry';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const demo = getPetPlaygroundDemoById('control-panel-image-picker-side-slide');
	expect(demo).toBeDefined();

	const root = document.createElement('div');
	document.body.append(root);
	root.innerHTML = demo?.render() ?? '';
	const cleanup = demo?.setup(root) ?? (() => {});

	return { root, cleanup };
}

function getRequiredElement<T extends HTMLElement>(root: HTMLElement, selector: string): T {
	const element = root.querySelector<T>(selector);

	if (!element) {
		throw new Error(`Expected element for selector: ${selector}`);
	}

	return element;
}

describe('pet-playground-control-panel-image-picker-side-slide-demo', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('keeps the group detail visible while opening the picker as a side-slide panel', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-group-card="user-feedback"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-open-picker="feedback-head-pat"]').click();

		expect(root.querySelector('[data-playground-control-group-detail="user-feedback"]')).not.toBeNull();
		expect(root.querySelector('[data-playground-control-slot-card="feedback-head-pat"]')).not.toBeNull();
		expect(root.querySelector('[data-playground-control-picker-side-panel="feedback-head-pat"]')).not.toBeNull();

		cleanup();
	});

	it('applies a searched item from the side panel, then supports resetting the slot back to default', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-group-card="user-feedback"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-open-picker="feedback-head-pat"]').click();

		const searchInput = getRequiredElement<HTMLInputElement>(
			root,
			'[data-playground-control-picker-search]',
		);
		searchInput.value = '轻柔';
		searchInput.dispatchEvent(new Event('input', { bubbles: true }));

		expect(root.querySelectorAll('[data-playground-control-picker-item]').length).toBe(1);

		const gentlePat = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-playground-control-picker-item="user-gentle-pat"]',
		);
		gentlePat.focus();
		expect(gentlePat.getAttribute('data-playground-control-picker-item-current')).toBe('true');

		gentlePat.click();

		expect(root.querySelector('[data-playground-control-picker-side-panel]')).toBeNull();
		expect(
			root.querySelector('[data-playground-control-slot-applied-label="feedback-head-pat"]')?.textContent,
		).toBe('轻柔摸头');
		expect(root.querySelector('[data-playground-control-slot-status="feedback-head-pat"]')?.textContent).toBe(
			'自定义',
		);

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-reset-slot="feedback-head-pat"]').click();

		expect(
			root.querySelector('[data-playground-control-slot-applied-label="feedback-head-pat"]')?.textContent,
		).toBe('摸头反馈 / 系统');
		expect(root.querySelector('[data-playground-control-slot-status="feedback-head-pat"]')?.textContent).toBe(
			'默认',
		);

		cleanup();
	});
});
