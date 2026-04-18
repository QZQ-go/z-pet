// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { getPetPlaygroundDemoById } from './pet-playground-registry';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const demo = getPetPlaygroundDemoById('control-panel-image-picker-drill-in');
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

describe('pet-playground-control-panel-image-picker-drill-in-demo', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('starts on the terminal-group overview and drills into a child detail page', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-playground-control-panel-demo="drill-in"]')).not.toBeNull();
		expect(root.querySelectorAll('[data-playground-control-group-card]').length).toBe(4);
		expect(root.querySelector('[data-playground-control-group-detail]')).toBeNull();

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-group-card="free-activity"]').click();

		expect(root.querySelector('[data-playground-control-group-detail="free-activity"]')).not.toBeNull();
		expect(root.querySelector('[data-playground-control-slot-card="rest-phone"]')).not.toBeNull();

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-back-to-overview]').click();

		expect(root.querySelector('[data-playground-control-overview]')).not.toBeNull();
		expect(root.querySelector('[data-playground-control-group-detail]')).toBeNull();

		cleanup();
	});

	it('opens a picker child page with search plus current/applied markers and closes without applying changes', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-group-card="free-activity"]').click();

		expect(
			root.querySelector('[data-playground-control-slot-applied-label="rest-phone"]')?.textContent,
		).toBe('月夜手机');

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-open-picker="rest-phone"]').click();

		expect(root.querySelector('[data-playground-control-picker-page="rest-phone"]')).not.toBeNull();
		expect(root.textContent).toContain('搜索');
		expect(root.textContent).toContain('关闭');

		const highlightedItem = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-playground-control-picker-item="user-moonwave-phone"]',
		);
		expect(highlightedItem.getAttribute('data-playground-control-picker-item-applied')).toBe('true');

		const alternateItem = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-playground-control-picker-item="system-rest-phone-card"]',
		);
		alternateItem.focus();
		expect(alternateItem.getAttribute('data-playground-control-picker-item-current')).toBe('true');

		const searchInput = getRequiredElement<HTMLInputElement>(
			root,
			'[data-playground-control-picker-search]',
		);
		searchInput.value = '月夜';
		searchInput.dispatchEvent(new Event('input', { bubbles: true }));

		expect(root.querySelectorAll('[data-playground-control-picker-item]').length).toBe(1);
		expect(root.querySelector('[data-playground-control-picker-item="user-moonwave-phone"]')).not.toBeNull();

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-close-picker]').click();

		expect(root.querySelector('[data-playground-control-picker-page]')).toBeNull();
		expect(
			root.querySelector('[data-playground-control-slot-applied-label="rest-phone"]')?.textContent,
		).toBe('月夜手机');

		cleanup();
	});

	it('keeps the picker search focused across successive input events', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-group-card="free-activity"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-open-picker="rest-phone"]').click();

		const searchInput = getRequiredElement<HTMLInputElement>(
			root,
			'[data-playground-control-picker-search]',
		);
		searchInput.focus();

		searchInput.value = '月';
		searchInput.dispatchEvent(new Event('input', { bubbles: true }));

		const updatedSearchInput = getRequiredElement<HTMLInputElement>(
			root,
			'[data-playground-control-picker-search]',
		);
		expect(updatedSearchInput).toBe(searchInput);
		expect(document.activeElement).toBe(updatedSearchInput);

		updatedSearchInput.value = '月夜';
		updatedSearchInput.dispatchEvent(new Event('input', { bubbles: true }));

		expect(document.activeElement).toBe(updatedSearchInput);
		expect(root.querySelectorAll('[data-playground-control-picker-item]').length).toBe(1);

		cleanup();
	});

	it('does not invent a Current marker before the user focuses a system-default candidate', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-group-card="free-activity"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-playground-control-open-picker="rest-tiptoe"]').click();

		expect(
			root.querySelector('[data-playground-control-picker-item-current="true"]'),
		).toBeNull();

		const appliedItem = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-playground-control-picker-item="system-rest-tiptoe-classic"]',
		);
		expect(appliedItem.getAttribute('data-playground-control-picker-item-applied')).toBe('true');
		expect(
			appliedItem.querySelector('[data-playground-control-marker="applied"]')?.textContent?.trim(),
		).toBe('已应用');
		expect(
			appliedItem.querySelector('[data-playground-control-marker="current"]')?.hasAttribute('hidden'),
		).toBe(true);

		cleanup();
	});
});
