// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { getPetPlaygroundDemoById } from './pet-playground-registry';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const demo = getPetPlaygroundDemoById('pet-action-review');
	expect(demo).toBeDefined();

	const root = document.createElement('div');
	document.body.append(root);
	root.innerHTML = demo?.render() ?? '';
	const cleanup = demo?.setup(root) ?? (() => {});

	return { root, cleanup };
}

function getRequiredElement<T extends Element>(root: ParentNode, selector: string): T {
	const element = root.querySelector<T>(selector);

	if (!element) {
		throw new Error(`Missing required element: ${selector}`);
	}

	return element;
}

describe('pet-playground-action-review-demo integration', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('renders the registered action-review shell with group navigation and healing cards by default', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-action-review-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-shell]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-preview-pane]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-review-panel]')).not.toBeNull();
		expect(root.querySelectorAll('[data-action-review-group-nav]')).toHaveLength(5);
		expect(getRequiredElement<HTMLButtonElement>(root, '[data-action-review-group-nav="healing"]').textContent).toContain('治愈');
		expect(root.querySelectorAll('[data-action-review-card]')).toHaveLength(5);
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-applied-title]').textContent).toContain('桌宠动作已应用');
		expect(root.querySelectorAll('[data-action-review-applied-group]')).toHaveLength(2);
		expect(root.querySelectorAll('[data-action-review-applied-card]')).toHaveLength(5);
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-applied-card="stretch-pop"]').textContent).toContain('跳一跳');
		expect(root.querySelector('[data-action-review-card="soft-breath"]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-card="peek-out"]')).toBeNull();
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-focus-title]').textContent).toContain('轻呼吸');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-action-id')).toBe('soft-breath');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-playback-mode')).toBe('loop');

		cleanup();
	});

	it('switches groups, focuses the selected card, and updates preview effect attributes', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-group-nav="interaction"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="notice-pop"]').click();

		expect(root.querySelector('[data-action-review-card="soft-breath"]')).toBeNull();
		expect(root.querySelector('[data-action-review-card="notice-pop"]')).not.toBeNull();
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-focus-title]').textContent).toContain('注意到你');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-focus]').textContent).toContain('基础姿态：摸头反馈');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-action-id')).toBe('notice-pop');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-effect-presets')).toBe('alert-pop translate-y-bob');

		cleanup();
	});

	it('updates playback mode from both card controls and focus controls', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(
			root,
			'[data-action-review-card-playback="once"][data-action-review-card-playback-action="soft-breath"]',
		).click();

		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-focus]').getAttribute('data-playback-mode')).toBe('once');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-playback-mode')).toBe('once');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-focus-loop-mode]').textContent).toContain('播放一次');

		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-playback="loop"]').click();

		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-focus]').getAttribute('data-playback-mode')).toBe('loop');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-playback-mode')).toBe('loop');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-focus-loop-mode]').textContent).toContain('循环播放');

		cleanup();
	});
});
