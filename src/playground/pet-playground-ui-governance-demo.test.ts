// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { petPlaygroundUiGovernanceDemo as demo } from './pet-playground-ui-governance-demo';

const cleanups: (() => void)[] = [];

function mountDemo(): HTMLElement {
	const root = document.createElement('div');
	root.innerHTML = demo.render();
	document.body.append(root);
	cleanups.push(demo.setup(root));
	return root;
}

afterEach(() => {
	cleanups.splice(0).forEach((cleanup) => cleanup());
	document.body.replaceChildren();
});

describe('UI reference', () => {
	it('links to the three accepted production surfaces instead of copying their markup', () => {
		const root = mountDemo();
		expect(Array.from(root.querySelectorAll('[aria-labelledby="ui-reference-pages"] a'), (link) => link.getAttribute('href'))).toEqual([
			'?view=console&section=ai',
			'?view=console&section=blueprint',
			'?view=console&section=advanced',
		]);
		expect(root.querySelector('[data-console-workspace], .pet-ai-config-card, iframe')).toBeNull();
	});

	it('reads and refreshes actual CSS tokens rather than carrying copied color values', () => {
		const root = document.createElement('div');
		root.innerHTML = demo.render();
		const reference = root.querySelector<HTMLElement>('[data-ui-governance-demo-root]')!;
		reference.style.setProperty('--pet-ui-bg', '#123456');
		document.body.append(root);
		cleanups.push(demo.setup(root));
		const value = root.querySelector('[data-ui-reference-token="--pet-ui-bg"]');
		expect(value?.textContent).toBe('#123456');
		reference.style.setProperty('--pet-ui-bg', '#abcdef');
		root.querySelector<HTMLButtonElement>('[data-ui-reference-refresh]')?.click();
		expect(value?.textContent).toBe('#abcdef');
	});

	it('exercises local button and selection states and removes handlers on cleanup', () => {
		const root = mountDemo();
		const feedback = root.querySelector('[data-ui-reference-feedback]');
		root.querySelector<HTMLButtonElement>('[data-ui-reference-action]')?.click();
		expect(feedback?.textContent).toBe('已触发：主要操作');
		root.querySelector<HTMLButtonElement>('button:disabled')?.click();
		expect(feedback?.textContent).toBe('已触发：主要操作');
		const modes = root.querySelectorAll<HTMLButtonElement>('[data-ui-reference-mode]');
		modes[1].click();
		expect(Array.from(modes, (mode) => mode.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
		expect(feedback?.textContent).toBe('已选择：预览');
		cleanups.pop()?.();
		modes[0].click();
		expect(feedback?.textContent).toBe('已选择：预览');
	});

	it('renders the compact component state matrix with real shared classes', () => {
		const root = mountDemo();
		// 按钮密度：compact 与 header-pill 均来自共享具名变体。
		expect(root.querySelector('.pet-ui-button--compact')).not.toBeNull();
		expect(root.querySelectorAll('.pet-ui-button--header-pill').length).toBeGreaterThanOrEqual(2);
		// 按钮状态：busy、busy+disabled、语义禁用、ghost-danger。
		expect(root.querySelector('.pet-ui-button[aria-busy="true"]:not([disabled])')).not.toBeNull();
		expect(root.querySelector('.pet-ui-button[aria-busy="true"][disabled]')).not.toBeNull();
		expect(root.querySelector('.pet-ui-button[aria-disabled="true"]')).not.toBeNull();
		expect(root.querySelector('.pet-ui-button--ghost-danger')).not.toBeNull();
		// 菜单项：danger 与 disabled。
		expect(root.querySelector('.pet-ui-menu__item--danger')).not.toBeNull();
		expect(root.querySelector('button.pet-ui-menu__item[disabled]')).not.toBeNull();
		// 字段反馈：默认 muted 与 danger。
		expect(root.querySelector('.pet-ui-field-feedback:not(.pet-ui-field-feedback--danger)')).not.toBeNull();
		expect(root.querySelector('.pet-ui-field-feedback--danger')).not.toBeNull();
		// 紧凑二级窗口静态部件：header / body / footer / footer-note / close 齐全。
		const secondary = root.querySelector<HTMLElement>('[data-ui-reference-secondary-sample]');
		expect(secondary?.classList.contains('pet-ui-secondary-window--compact')).toBe(true);
		for (const part of ['__header', '__body', '__footer', '__footer-note', '__close', '__copy', '__eyebrow', '__title']) {
			expect(secondary?.querySelector(`.pet-ui-secondary-window${part}`)).not.toBeNull();
		}
		// 非模态：不渲染 modal 外壳与 scrim，真实弹窗行为仍链接 AI 场景。
		expect(root.querySelector('.pet-ui-modal, .pet-ui-modal__scrim, .pet-ui-secondary-window-modal')).toBeNull();
		expect(root.querySelector('[data-ui-reference-secondary-sample][aria-modal="true"], [role="dialog"]')).toBeNull();
	});

	it('keeps menu item interactions local and skips disabled items', () => {
		const root = mountDemo();
		const feedback = root.querySelector('[data-ui-reference-feedback]');
		root.querySelector<HTMLButtonElement>('.pet-ui-menu__item--danger')?.click();
		expect(feedback?.textContent).toBe('已触发：危险菜单项');
		root.querySelector<HTMLButtonElement>('button.pet-ui-menu__item[disabled]')?.click();
		expect(feedback?.textContent).toBe('已触发：危险菜单项');
	});

	it('keeps the semantic token display reading computed values', () => {
		const root = mountDemo();
		for (const token of [
			'--pet-ui-surface-raised',
			'--pet-ui-action-primary',
			'--pet-ui-action-quiet-hover',
			'--pet-ui-status-danger',
			'--pet-ui-on-action',
			'--pet-ui-scrim',
			'--pet-ui-scrim-strong',
			'--pet-ui-focus-ring',
			'--pet-ui-focus-outline',
		]) {
			expect(root.querySelector(`[data-ui-reference-token="${token}"]`), token).not.toBeNull();
		}
	});

	it('never writes business storage: demo source and runtime stay local-only', () => {
		// jsdom 下 import.meta.url 不是 file 协议，改从仓库根解析源文件做静态守卫。
		const source = readFileSync(resolve(process.cwd(), 'src/playground/pet-playground-ui-governance-demo.ts'), 'utf8');
		expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB/);
		expect(source).not.toMatch(/pet-console-storage|ai-settings-storage/);
		const setItem = vi.spyOn(Storage.prototype, 'setItem');
		const root = mountDemo();
		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-ui-reference-action]')) {
			button.click();
		}
		for (const mode of root.querySelectorAll<HTMLButtonElement>('[data-ui-reference-mode]')) {
			mode.click();
		}
		root.querySelector<HTMLButtonElement>('[data-ui-reference-refresh]')?.click();
		expect(setItem).not.toHaveBeenCalled();
	});
});
