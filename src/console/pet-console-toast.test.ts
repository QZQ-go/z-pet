// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPetConsoleToastController } from './pet-console-toast';

describe('pet-console-toast', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		document.body.innerHTML = '';
		vi.runOnlyPendingTimers();
		vi.useRealTimers();
	});

	it('renders queued toasts, supports manual dismiss, and auto-expires each toast independently', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const controller = createPetConsoleToastController(host, { defaultDurationMs: 2000 });

		const firstToastId = controller.show({
			title: '动作模板已更新',
			message: '摸头反馈改为 注意到你。',
		});
		controller.show({
			title: '动作组设置已保存',
			message: '已应用 6.5s。',
			tone: 'success',
			durationMs: 4000,
		});

		expect(host.querySelector('[data-console-toast-region]')).not.toBeNull();
		expect(host.querySelector('[data-console-toast-region]')?.classList.contains('pet-ui-toast-region')).toBe(true);
		expect(host.querySelector('[data-console-toast-announcer]')?.getAttribute('aria-live')).toBe('polite');
		expect(host.querySelector('[data-console-toast-announcer]')?.classList.contains('pet-ui-toast-region__announcer')).toBe(true);
		expect(host.querySelector('[data-console-toast-announcer]')?.classList.contains('pet-console-toast-region__announcer')).toBe(true);
		expect(host.querySelector('[data-console-toast-list]')?.classList.contains('pet-ui-toast-list')).toBe(true);
		expect(host.querySelectorAll('[data-console-toast-item]')).toHaveLength(2);
		expect(host.querySelector('[data-console-toast-item]')?.classList.contains('pet-ui-toast')).toBe(true);
		expect(host.querySelector(`[data-console-toast-item="${firstToastId}"]`)?.textContent).toContain(
			'动作模板已更新',
		);
		expect(host.querySelector('[data-tone="success"]')?.textContent).toContain('动作组设置已保存');

		const firstToast = host.querySelector<HTMLElement>(`[data-console-toast-item="${firstToastId}"]`);
		const firstCopy = firstToast?.querySelector<HTMLElement>('.pet-ui-toast__copy');

		expect(firstCopy).not.toBeNull();
		expect(firstCopy?.classList.contains('pet-console-toast__copy')).toBe(true);
		expect(firstToast?.querySelector('.pet-ui-toast__eyebrow')?.classList.contains('pet-console-toast__eyebrow')).toBe(true);
		expect(firstToast?.querySelector('.pet-ui-toast__eyebrow')?.textContent).toBe('提示');
		expect(firstToast?.querySelector('.pet-ui-toast__title')?.classList.contains('pet-console-toast__title')).toBe(true);
		expect(firstToast?.querySelector('.pet-ui-toast__title')?.textContent).toBe('动作模板已更新');
		expect(firstToast?.querySelector('.pet-ui-toast__message')?.classList.contains('pet-console-toast__message')).toBe(true);
		expect(firstToast?.querySelector('.pet-ui-toast__message')?.textContent).toBe('摸头反馈改为 注意到你。');
		expect(firstToast?.querySelector('.pet-ui-toast__actions')?.classList.contains('pet-console-toast__actions')).toBe(true);
		expect(firstToast?.querySelector('.pet-ui-toast__action')).toBeNull();
		expect(host.querySelector('[data-tone="success"] .pet-ui-toast__eyebrow')?.textContent).toBe('已保存');

		const dismissButton = host.querySelector<HTMLButtonElement>(
			`[data-console-toast-dismiss="${firstToastId}"]`,
		);

		if (!dismissButton) {
			throw new Error('Missing dismiss button');
		}

		expect(dismissButton.classList.contains('pet-ui-button')).toBe(true);
		expect(dismissButton.classList.contains('pet-ui-toast__dismiss')).toBe(true);
		expect(dismissButton.classList.contains('pet-console-toast__dismiss')).toBe(true);
		expect(dismissButton.getAttribute('aria-label')).toBe('关闭通知：动作模板已更新');

		dismissButton.click();

		expect(host.querySelectorAll('[data-console-toast-item]')).toHaveLength(1);

		vi.advanceTimersByTime(3999);
		expect(host.querySelectorAll('[data-console-toast-item]')).toHaveLength(1);

		vi.advanceTimersByTime(1);
		expect(host.querySelectorAll('[data-console-toast-item]')).toHaveLength(0);

		controller.destroy();
		expect(host.innerHTML).toBe('');
	});

	it('supports a compact toast action without dismissing the toast', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const controller = createPetConsoleToastController(host, { defaultDurationMs: 0 });
		const onClick = vi.fn();

		const toastId = controller.show({
			title: '连接正常',
			message: 'OpenAI / gpt-4o-mini 可以使用。',
			tone: 'success',
			action: {
				label: '复制摘要',
				onClick,
			},
		});

		const actionButton = host.querySelector<HTMLButtonElement>(
			`[data-console-toast-action="${toastId}"]`,
		);

		if (!actionButton) {
			throw new Error('Missing toast action button');
		}

		expect(actionButton.classList.contains('pet-ui-button')).toBe(true);
		expect(actionButton.classList.contains('pet-ui-button--ghost')).toBe(true);
		expect(actionButton.classList.contains('pet-ui-toast__action')).toBe(true);
		expect(actionButton.classList.contains('pet-console-toast__action')).toBe(true);
		expect(actionButton.textContent).toContain('复制摘要');

		actionButton.click();

		expect(onClick).toHaveBeenCalledTimes(1);
		expect(host.querySelector(`[data-console-toast-item="${toastId}"]`)).not.toBeNull();

		controller.destroy();
	});
});
