// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { petPlaygroundConsoleToastDemo } from './pet-playground-console-toast-demo';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const root = document.createElement('div');
	root.innerHTML = petPlaygroundConsoleToastDemo.render();
	const cleanup = petPlaygroundConsoleToastDemo.setup(root);
	return { root, cleanup };
}

function getRequiredElement<T extends HTMLElement>(root: ParentNode, selector: string): T {
	const element = root.querySelector<T>(selector);

	if (!element) {
		throw new Error(`Missing required element: ${selector}`);
	}

	return element;
}

describe('pet-playground-console-toast-demo', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('renders a settings-like surface with saved summary, editable controls, and a toast anchor', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-console-toast-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-console-toast-panel]')).not.toBeNull();
		expect(root.querySelector('[data-console-toast-summary-card]')).not.toBeNull();
		expect(getRequiredElement<HTMLSelectElement>(root, '[data-console-toast-template-select]').value).toBe(
			'soft-breath',
		);
		expect(getRequiredElement<HTMLInputElement>(root, '[data-console-toast-duration-range]').value).toBe(
			'6500',
		);
		expect(getRequiredElement<HTMLOutputElement>(root, '[data-console-toast-duration-output]').textContent).toBe(
			'6.5s',
		);
		expect(getRequiredElement<HTMLElement>(root, '[data-console-toast-saved-template]').textContent).toBe(
			'轻呼吸模板',
		);
		expect(root.querySelector('[data-console-toast-region]')).not.toBeNull();
		expect(getRequiredElement<HTMLButtonElement>(root, '[data-console-toast-save]').disabled).toBe(true);

		cleanup();
	});

	it('emits neutral toasts for template and duration changes and a success toast on save', () => {
		const { root, cleanup } = mountDemo();
		const templateSelect = getRequiredElement<HTMLSelectElement>(root, '[data-console-toast-template-select]');
		const durationRange = getRequiredElement<HTMLInputElement>(root, '[data-console-toast-duration-range]');
		const saveButton = getRequiredElement<HTMLButtonElement>(root, '[data-console-toast-save]');

		templateSelect.value = 'notice-pop';
		templateSelect.dispatchEvent(new Event('change', { bubbles: true }));

		expect(getRequiredElement<HTMLElement>(root, '[data-console-toast-template-summary]').textContent).toBe(
			'注意到你',
		);
		expect(root.querySelectorAll('[data-console-toast-item]')).toHaveLength(1);
		expect(root.querySelector('[data-console-toast-item]')?.textContent).toContain('动作模板已更新');
		expect(saveButton.disabled).toBe(false);

		durationRange.value = '9000';
		durationRange.dispatchEvent(new Event('input', { bubbles: true }));
		durationRange.dispatchEvent(new Event('change', { bubbles: true }));

		expect(getRequiredElement<HTMLOutputElement>(root, '[data-console-toast-duration-output]').textContent).toBe(
			'9s',
		);
		expect(root.querySelectorAll('[data-console-toast-item]')).toHaveLength(2);
		expect(root.querySelector('[data-console-toast-item]')?.textContent).toContain('停留时长已更新');

		saveButton.click();

		expect(root.querySelectorAll('[data-console-toast-item]')).toHaveLength(3);
		expect(root.querySelector('[data-tone="success"]')?.textContent).toContain('动作组设置已保存');
		expect(getRequiredElement<HTMLElement>(root, '[data-console-toast-saved-template]').textContent).toBe(
			'注意到你',
		);
		expect(getRequiredElement<HTMLElement>(root, '[data-console-toast-saved-duration]').textContent).toBe(
			'9s',
		);
		expect(saveButton.disabled).toBe(true);

		cleanup();
	});

	it('restores the saved draft when reset is used after an unsaved number change', () => {
		const { root, cleanup } = mountDemo();
		const durationNumber = getRequiredElement<HTMLInputElement>(root, '[data-console-toast-duration-number]');
		const resetButton = getRequiredElement<HTMLButtonElement>(root, '[data-console-toast-reset]');

		durationNumber.value = '8000';
		durationNumber.dispatchEvent(new Event('change', { bubbles: true }));

		expect(getRequiredElement<HTMLOutputElement>(root, '[data-console-toast-duration-output]').textContent).toBe(
			'8s',
		);
		expect(resetButton.disabled).toBe(false);

		resetButton.click();

		expect(getRequiredElement<HTMLOutputElement>(root, '[data-console-toast-duration-output]').textContent).toBe(
			'6.5s',
		);
		expect(getRequiredElement<HTMLInputElement>(root, '[data-console-toast-duration-number]').value).toBe(
			'6500',
		);
		expect(root.querySelector('[data-console-toast-item]')?.textContent).toContain('草稿已恢复');

		cleanup();
	});
});
