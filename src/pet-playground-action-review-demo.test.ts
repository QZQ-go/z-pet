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

	it('renders a system category that hosts the idle baseline card with the shared card style', () => {
		const { root, cleanup } = mountDemo();

		const systemNav = getRequiredElement<HTMLButtonElement>(root, '[data-action-review-group-nav="system"]');
		systemNav.click();

		const baselineCard = getRequiredElement<HTMLElement>(root, '[data-action-review-card="idle-baseline"]');
		const baselineTitle = getRequiredElement<HTMLElement>(baselineCard, '[data-action-review-card-title]');
		const baselineTag = getRequiredElement<HTMLElement>(baselineCard, '[data-action-review-card-tag="baseline"]');
		const baselineWarning = getRequiredElement<HTMLElement>(baselineCard, '[data-action-review-card-tag="misaligned-preview"]');
		const baselineDescription = getRequiredElement<HTMLElement>(baselineCard, '[data-action-review-card-intention]');

		expect(systemNav.textContent).toContain('系统');
		expect(baselineTitle.textContent).toContain('默认待机');
		expect(baselineTitle.textContent).toContain('Idle');
		expect(baselineTag.textContent).toContain('基线');
		expect(baselineWarning.textContent).toContain('未对齐');
		expect(baselineDescription.textContent).toContain('不属于动作提案');
		expect(baselineCard.getAttribute('data-action-review-item-role')).toBe('system-baseline');
		expect(baselineCard.getAttribute('data-action-review-item-group')).toBe('system');
		expect(baselineCard.getAttribute('data-action-review-item-base-slot')).toBe('idle');
		expect(root.querySelectorAll('[data-action-review-card]')).toHaveLength(1);

		cleanup();
	});

	it('renders the registered action-review shell with group navigation and healing cards by default', () => {
		const { root, cleanup } = mountDemo();
		const softBreathCard = getRequiredElement<HTMLElement>(root, '[data-action-review-card="soft-breath"]');
		const chineseSemantic = getRequiredElement<HTMLElement>(softBreathCard, '[data-action-review-card-semantic="chinese"]');
		const englishSemantic = getRequiredElement<HTMLElement>(softBreathCard, '[data-action-review-card-semantic="english"]');
		const codeSemantic = getRequiredElement<HTMLElement>(softBreathCard, '[data-action-review-card-semantic="code"]');
		const effectsSemantic = getRequiredElement<HTMLElement>(softBreathCard, '[data-action-review-card-semantic="effects"]');

		expect(root.querySelector('[data-action-review-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-shell]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-preview-pane]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-review-panel]')).not.toBeNull();
		expect(root.querySelectorAll('[data-action-review-group-nav]')).toHaveLength(6);
		expect(getRequiredElement<HTMLButtonElement>(root, '[data-action-review-group-nav="system"]').textContent).toContain('系统');
		expect(getRequiredElement<HTMLButtonElement>(root, '[data-action-review-group-nav="healing"]').textContent).toContain('治愈');
		expect(root.querySelectorAll('[data-action-review-card]')).toHaveLength(5);
		expect(softBreathCard).not.toBeNull();
		expect(root.querySelector('[data-action-review-card="peek-out"]')).toBeNull();
		expect(softBreathCard.getAttribute('data-action-review-item-role')).toBe('action-template');
		expect(chineseSemantic.textContent).toBe('中文语义：轻呼吸');
		expect(englishSemantic.textContent).toBe('English semantic：soft breath');
		expect(codeSemantic.textContent).toBe('Action code：soft-breath');
		expect(effectsSemantic.textContent).toContain('Effect mapping：');
		expect(effectsSemantic.textContent).toContain('上下轻晃');
		expect(effectsSemantic.textContent).toContain('细小歪头');
		expect(root.querySelector('[data-action-review-detail-panel]')).toBeNull();
		expect(root.querySelector('[data-action-review-detail-overlay]')).toBeNull();
		expect(root.textContent).not.toContain('Bilingual semantic layers');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-action-id')).toBe('soft-breath');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-effect-presets')).toBe('translate-y-bob micro-tilt');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-playback-mode')).toBe('loop');
		expect(root.querySelector('[data-action-editor-runtime-preview="action"]')).toBeNull();

		cleanup();
	});

	it('switches the preview to the idle baseline from the system category without turning it into a canonical action', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-group-nav="system"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="idle-baseline"]').click();

		const previewPane = getRequiredElement<HTMLElement>(root, '[data-action-review-preview-pane]');
		const previewStage = getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]');
		const previewWarning = getRequiredElement<HTMLElement>(previewPane, '[data-action-review-preview-chip="misaligned-preview"]');

		expect(previewPane.textContent).toContain('默认待机');
		expect(previewPane.textContent).toContain('基础姿态基线');
		expect(previewWarning.textContent).toContain('未对齐');
		expect(previewStage.getAttribute('data-preview-kind')).toBe('baseline');
		expect(previewStage.getAttribute('data-action-review-preview-item-id')).toBe('idle-baseline');
		expect(previewStage.getAttribute('data-action-review-preview-item-role')).toBe('system-baseline');
		expect(previewStage.getAttribute('data-action-review-preview-item-group')).toBe('system');
		expect(previewStage.getAttribute('data-base-slot-id')).toBe('idle');
		expect(previewStage.getAttribute('data-playback-mode')).toBe('loop');
		expect(previewStage.getAttribute('data-effect-presets')).toBe('translate-y-bob micro-tilt');
		expect(previewStage.getAttribute('data-action-id')).toBeNull();
		expect(root.querySelectorAll('[data-action-review-card]')).toHaveLength(1);

		cleanup();
	});

	it('expands compact inline review details inside the selected card on demand', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="soft-breath"]').click();

		const softBreathCard = getRequiredElement<HTMLElement>(root, '[data-action-review-card="soft-breath"]');
		const detailPanel = getRequiredElement<HTMLElement>(root, '[data-action-review-detail-panel]');

		expect(root.querySelector('[data-action-review-detail-overlay]')).toBeNull();
		expect(detailPanel.closest('[data-action-review-card="soft-breath"]')).toBe(softBreathCard);
		expect(detailPanel.textContent).toContain('基础姿态：待机');
		expect(detailPanel.textContent).toContain('素材状态：复用现有素材');
		expect(detailPanel.textContent).toContain('评审素材：');
		expect(detailPanel.textContent).toContain('第一轮评审里可安全复用的姿态。');
		expect(detailPanel.textContent).not.toContain('Bilingual semantic layers');
		expect(detailPanel.querySelector('[data-action-review-detail-action-semantic]')).toBeNull();
		expect(detailPanel.querySelector('[data-action-review-detail-base-slot-semantic]')).toBeNull();
		expect(detailPanel.querySelector('[data-action-review-detail-motion-preset="translate-y-bob"]')).toBeNull();

		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-detail-close]').click();

		expect(
			getRequiredElement<HTMLElement>(root, '[data-action-review-card="soft-breath"]').querySelector(
				'[data-action-review-detail-panel]',
			),
		).toBeNull();
		expect(root.querySelector('[data-action-review-detail-panel]')).toBeNull();

		cleanup();
	});

	it('switches groups, opens details for the selected card, and updates preview effect attributes', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-group-nav="interaction"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="notice-pop"]').click();

		const noticePopCard = getRequiredElement<HTMLElement>(root, '[data-action-review-card="notice-pop"]');
		const detailPanel = getRequiredElement<HTMLElement>(noticePopCard, '[data-action-review-detail-panel]');

		expect(root.querySelector('[data-action-review-card="soft-breath"]')).toBeNull();
		expect(noticePopCard).not.toBeNull();
		expect(root.querySelector('[data-action-review-detail-overlay]')).toBeNull();
		expect(detailPanel.textContent).toContain('基础姿态：摸头反馈');
		expect(detailPanel.textContent).toContain('效果预设：警觉弹起、上下轻晃');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-action-id')).toBe('notice-pop');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-effect-presets')).toBe('alert-pop translate-y-bob');

		cleanup();
	});

	it('updates playback mode from card controls without needing a permanent details panel', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(
			root,
			'[data-action-review-card-playback="once"][data-action-review-card-playback-action="soft-breath"]',
		).click();

		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-playback-mode')).toBe('once');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-pane]').textContent).toContain('播放一次');

		getRequiredElement<HTMLButtonElement>(
			root,
			'[data-action-review-card-playback="loop"][data-action-review-card-playback-action="soft-breath"]',
		).click();

		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-playback-mode')).toBe('loop');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-pane]').textContent).toContain('循环播放');

		cleanup();
	});

	it('returns preview control to review actions after selecting the idle baseline card', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-group-nav="system"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="idle-baseline"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-group-nav="healing"]').click();
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-playback="once"][data-action-review-card-playback-action="soft-breath"]').click();

		const previewStage = getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]');

		expect(previewStage.getAttribute('data-preview-kind')).toBe('action');
		expect(previewStage.getAttribute('data-action-id')).toBe('soft-breath');
		expect(previewStage.getAttribute('data-base-slot-id')).toBe('idle');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-pane]').textContent).toContain('轻呼吸');

		cleanup();
	});
});
