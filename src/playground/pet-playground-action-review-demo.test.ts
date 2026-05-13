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

function selectGroup(root: ParentNode, groupId: string): void {
	const groupSelect = getRequiredElement<HTMLSelectElement>(root, '[data-action-review-group-select]');
	groupSelect.value = groupId;
	groupSelect.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('pet-playground-action-review-demo integration', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('mounts as the desktop pet action development console with three comparison panes', () => {
		const { root, cleanup } = mountDemo();

		const consoleRoot = getRequiredElement<HTMLElement>(root, '[data-action-development-console-root]');
		const canonicalPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="canonical"]');
		const authoringPreviewPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="authoring-preview"]');
		const runtimePane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="runtime"]');

		expect(consoleRoot.textContent).toContain('桌宠动作开发控制台');
		expect(consoleRoot.getAttribute('data-action-development-console-id')).toBe('pet-action-review');
		expect(canonicalPane.getAttribute('data-action-console-selected-action-id')).toBe('soft-breath');
		expect(authoringPreviewPane.getAttribute('data-action-console-selected-action-id')).toBe('soft-breath');
		expect(runtimePane.getAttribute('data-action-console-selected-action-id')).toBe('soft-breath');
		expect(canonicalPane.textContent).toContain('Canonical action definition');
		expect(authoringPreviewPane.textContent).toContain('Authoring preview rendering');
		expect(runtimePane.textContent).toContain('Runtime actual rendering');

		cleanup();
	});

	it('shows canonical soft-breath definition fields with stable console data attributes by default', () => {
		const { root, cleanup } = mountDemo();

		const canonicalPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="canonical"]');
		const actionId = getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="action-id"]');
		const chineseLabel = getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="label-zh"]');
		const englishName = getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="name-en"]');
		const baseSlot = getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="base-slot"]');
		const motionTokens = getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="motion-tokens"]');
		const duration = getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="duration-ms"]');
		const notes = getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="notes"]');

		expect(canonicalPane.getAttribute('data-action-console-selected-action-id')).toBe('soft-breath');
		expect(actionId.textContent).toContain('soft-breath');
		expect(chineseLabel.textContent).toContain('轻呼吸');
		expect(englishName.textContent).toContain('soft breath');
		expect(baseSlot.textContent).toContain('idle');
		expect(baseSlot.textContent).toContain('待机');
		expect(motionTokens.textContent).toContain('translate-y-bob');
		expect(motionTokens.textContent).toContain('micro-tilt');
		expect(duration.textContent).toContain('2400');
		expect(notes.textContent).toContain('第一轮评审里可安全复用的姿态。');

		cleanup();
	});

	it('moves the selected action preview summary into the canonical information pane', () => {
		const { root, cleanup } = mountDemo();

		const canonicalPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="canonical"]');
		const authoringPreviewPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="authoring-preview"]');
		const previewSummary = getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-preview-summary]');

		expect(previewSummary.textContent).toContain('效果预览');
		expect(previewSummary.textContent).toContain('轻呼吸');
		expect(previewSummary.textContent).toContain('soft breath');
		expect(previewSummary.textContent).toContain('当前以循环播放查看');
		expect(authoringPreviewPane.querySelector('.pet-playground-action-review__preview-copy')).toBeNull();
		expect(authoringPreviewPane.textContent).not.toContain('soft breath');
		expect(authoringPreviewPane.textContent).not.toContain('当前以循环播放查看');

		getRequiredElement<HTMLButtonElement>(
			root,
			'[data-action-review-card-playback="once"][data-action-review-card-playback-action="soft-breath"]',
		).click();

		expect(getRequiredElement<HTMLElement>(root, '[data-action-console-preview-summary]').textContent).toContain('当前以播放一次查看');

		cleanup();
	});

	it('renders the default soft-breath runtime pane as a runtime-compatible pet stage', () => {
		const { root, cleanup } = mountDemo();

		const runtimePane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="runtime"]');
		const runtimeStage = getRequiredElement<HTMLElement>(runtimePane, '.pet-stage[data-pet-applied-action-id]');

		expect(runtimePane.getAttribute('data-action-console-selected-action-id')).toBe('soft-breath');
		expect(runtimePane.getAttribute('data-action-console-runtime-registration')).toBe('registered');
		expect(runtimeStage.getAttribute('data-pet-applied-action-id')).toBe('soft-breath');
		expect(runtimeStage.getAttribute('data-pet-applied-action-label')).toBe('静息');
		expect(runtimeStage.getAttribute('data-pet-effect-presets')).toBe('translate-y-bob micro-tilt');
		expect(runtimeStage.getAttribute('data-pet-playback-mode')).toBe('loop');
		expect(runtimeStage.classList.contains('pet--idle')).toBe(true);
		expect(runtimeStage.getAttribute('data-action-review-runtime-lifecycle')).toBe('snapshot');
		expect(runtimePane.textContent).toContain('静息');

		cleanup();
	});

	it('keeps canonical, authoring preview, and runtime panes aligned when selecting notice-pop', () => {
		const { root, cleanup } = mountDemo();

		selectGroup(root, 'interaction');
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="notice-pop"]').click();

		const canonicalPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="canonical"]');
		const authoringPreviewPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="authoring-preview"]');
		const runtimePane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="runtime"]');
		const authoringStage = getRequiredElement<HTMLElement>(authoringPreviewPane, '[data-action-review-preview-stage]');
		const runtimeStage = getRequiredElement<HTMLElement>(runtimePane, '.pet-stage[data-pet-applied-action-id]');

		expect(canonicalPane.getAttribute('data-action-console-selected-action-id')).toBe('notice-pop');
		expect(authoringPreviewPane.getAttribute('data-action-console-selected-action-id')).toBe('notice-pop');
		expect(runtimePane.getAttribute('data-action-console-selected-action-id')).toBe('notice-pop');
		expect(getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="action-id"]').textContent).toContain('notice-pop');
		expect(getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="label-zh"]').textContent).toContain('注意到你');
		expect(authoringStage.getAttribute('data-action-id')).toBe('notice-pop');
		expect(authoringStage.getAttribute('data-effect-presets')).toBe('alert-pop translate-y-bob');
		expect(runtimePane.getAttribute('data-action-console-runtime-registration')).toBe('registered');
		expect(runtimeStage.getAttribute('data-pet-applied-action-id')).toBe('notice-pop');
		expect(runtimeStage.getAttribute('data-pet-applied-action-label')).toBe('注意到你');
		expect(runtimeStage.getAttribute('data-pet-effect-presets')).toBe('alert-pop translate-y-bob');
		expect(runtimeStage.getAttribute('data-pet-playback-mode')).toBe('loop');
		expect(runtimeStage.classList.contains('pet--feedback-head-pat')).toBe(true);
		expect(runtimePane.textContent).toContain('live playback · loop');
		expect(runtimePane.textContent).toContain('handoff · clears after 1100ms');

		cleanup();
	});

	it('renders registered once actions as runtime snapshots with mode classes and handoff copy', () => {
		const { root, cleanup } = mountDemo();

		selectGroup(root, 'healing');
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="stretch-pop"]').click();

		const runtimePane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="runtime"]');
		const runtimeStage = getRequiredElement<HTMLElement>(runtimePane, '.pet-stage[data-pet-applied-action-id]');

		expect(runtimePane.getAttribute('data-action-console-selected-action-id')).toBe('stretch-pop');
		expect(runtimePane.getAttribute('data-action-console-runtime-registration')).toBe('registered');
		expect(runtimeStage.getAttribute('data-pet-applied-action-id')).toBe('stretch-pop');
		expect(runtimeStage.getAttribute('data-pet-playback-mode')).toBe('once');
		expect(runtimeStage.classList.contains('pet--rest-tiptoe')).toBe(true);
		expect(runtimeStage.getAttribute('data-action-review-runtime-lifecycle')).toBe('snapshot');
		expect(runtimePane.textContent).toContain('live playback · once');
		expect(runtimePane.textContent).toContain('handoff · clears after 1600ms');

		cleanup();
	});

	it('marks loading-sway as missing from runtime without inventing a runtime stage', () => {
		const { root, cleanup } = mountDemo();

		selectGroup(root, 'work-interruption');
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="loading-sway"]').click();

		const canonicalPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="canonical"]');
		const authoringPreviewPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="authoring-preview"]');
		const runtimePane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="runtime"]');
		const authoringStage = getRequiredElement<HTMLElement>(authoringPreviewPane, '[data-action-review-preview-stage]');

		expect(canonicalPane.getAttribute('data-action-console-selected-action-id')).toBe('loading-sway');
		expect(authoringPreviewPane.getAttribute('data-action-console-selected-action-id')).toBe('loading-sway');
		expect(runtimePane.getAttribute('data-action-console-selected-action-id')).toBe('loading-sway');
		expect(getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="action-id"]').textContent).toContain('loading-sway');
		expect(getRequiredElement<HTMLElement>(canonicalPane, '[data-action-console-canonical-field="label-zh"]').textContent).toContain('加载摇摆');
		expect(authoringStage.getAttribute('data-action-id')).toBe('loading-sway');
		expect(authoringStage.getAttribute('data-effect-presets')).toBe('translate-y-bob soft-opacity-breath');
		expect(runtimePane.getAttribute('data-action-console-runtime-registration')).toBe('missing');
		expect(runtimePane.textContent).toContain('runtime 未注册');
		expect(runtimePane.querySelector('.pet-stage[data-pet-applied-action-id]')).toBeNull();

		cleanup();
	});

	it('renders a system category that hosts the idle baseline card with the shared card style', () => {
		const { root, cleanup } = mountDemo();

		selectGroup(root, 'system');

		const baselineCard = getRequiredElement<HTMLElement>(root, '[data-action-review-card="idle-baseline"]');
		const baselineTitle = getRequiredElement<HTMLElement>(baselineCard, '[data-action-review-card-title]');
		const baselineSwitch = getRequiredElement<HTMLButtonElement>(baselineCard, '[data-action-review-card-trigger="idle-baseline"]');

		expect(getRequiredElement<HTMLSelectElement>(root, '[data-action-review-group-select]').value).toBe('system');
		expect(baselineTitle.textContent).toContain('默认待机');
		expect(baselineTitle.textContent).toContain('Idle');
		expect(baselineSwitch.textContent).toContain('切换基线');
		expect(baselineCard.getAttribute('data-action-review-item-role')).toBe('system-baseline');
		expect(baselineCard.getAttribute('data-action-review-item-group')).toBe('system');
		expect(baselineCard.getAttribute('data-action-review-item-base-slot')).toBe('idle');
		expect(baselineCard.querySelector('[data-action-review-card-intention]')).toBeNull();
		expect(baselineCard.querySelector('[data-action-review-card-status]')).toBeNull();
		expect(root.querySelectorAll('[data-action-review-card]')).toHaveLength(1);

		cleanup();
	});

	it('renders the registered action-review shell with group navigation and healing cards by default', () => {
		const { root, cleanup } = mountDemo();
		const softBreathCard = getRequiredElement<HTMLElement>(root, '[data-action-review-card="soft-breath"]');
		const softBreathSwitch = getRequiredElement<HTMLButtonElement>(softBreathCard, '[data-action-review-card-trigger="soft-breath"]');

		expect(root.querySelector('[data-action-review-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-shell]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-preview-pane]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-review-panel]')).not.toBeNull();
		const groupSelect = getRequiredElement<HTMLSelectElement>(root, '[data-action-review-group-select]');
		expect(root.querySelectorAll('[data-action-review-group-nav]')).toHaveLength(0);
		expect(groupSelect.value).toBe('healing');
		expect(Array.from(groupSelect.options).map((option) => option.textContent)).toEqual([
			'系统',
			'治愈',
			'搞怪',
			'互动',
			'工作打断',
			'边缘行为',
		]);
		expect(root.querySelectorAll('[data-action-review-card]')).toHaveLength(5);
		expect(softBreathCard).not.toBeNull();
		expect(root.querySelector('[data-action-review-card="peek-out"]')).toBeNull();
		expect(softBreathCard.getAttribute('data-action-review-item-role')).toBe('action-template');
		expect(softBreathSwitch.textContent).toContain('切换');
		expect(softBreathCard.querySelector('[data-action-review-card-semantic]')).toBeNull();
		expect(softBreathCard.querySelector('[data-action-review-card-intention]')).toBeNull();
		expect(root.querySelector('[data-action-review-detail-panel]')).toBeNull();
		expect(root.querySelector('[data-action-review-detail-overlay]')).toBeNull();
		expect(root.textContent).not.toContain('Bilingual semantic layers');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-action-id')).toBe('soft-breath');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-effect-presets')).toBe('translate-y-bob micro-tilt');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-playback-mode')).toBe('loop');
		expect(root.querySelector('[data-action-editor-runtime-preview="action"]')).toBeNull();

		cleanup();
	});

	it('keeps the right panel as a compact action switcher instead of duplicating the information board', () => {
		const { root, cleanup } = mountDemo();

		const reviewPanel = getRequiredElement<HTMLElement>(root, '[data-action-review-review-panel]');
		const softBreathCard = getRequiredElement<HTMLElement>(reviewPanel, '[data-action-review-card="soft-breath"]');
		const switchButton = getRequiredElement<HTMLButtonElement>(softBreathCard, '[data-action-review-card-trigger="soft-breath"]');

		expect(reviewPanel.getAttribute('data-action-review-switcher-panel')).toBe('true');
		expect(switchButton.textContent).toContain('切换');
		expect(reviewPanel.querySelector('[data-action-review-card-semantic]')).toBeNull();
		expect(reviewPanel.querySelector('[data-action-review-card-intention]')).toBeNull();
		expect(reviewPanel.querySelector('[data-action-review-card-status]')).toBeNull();
		expect(reviewPanel.textContent).not.toContain('Effect mapping');
		expect(reviewPanel.textContent).not.toContain('复用现有素材');
		expect(reviewPanel.textContent).not.toContain('由 LLM 建议触发');

		cleanup();
	});

	it('switches the preview to the idle baseline from the system category without turning it into a canonical action', () => {
		const { root, cleanup } = mountDemo();

		selectGroup(root, 'system');
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="idle-baseline"]').click();

		const previewPane = getRequiredElement<HTMLElement>(root, '[data-action-review-preview-pane]');
		const canonicalPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="canonical"]');
		const previewStage = getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]');
		const previewWarning = getRequiredElement<HTMLElement>(previewPane, '[data-action-review-preview-chip="misaligned-preview"]');

		expect(canonicalPane.textContent).toContain('默认待机');
		expect(canonicalPane.textContent).toContain('基础姿态基线');
		expect(previewPane.textContent).not.toContain('默认待机');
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

	it('switches selection from compact cards without opening inline details', () => {
		const { root, cleanup } = mountDemo();

		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="stretch-pop"]').click();

		const stretchPopCard = getRequiredElement<HTMLElement>(root, '[data-action-review-card="stretch-pop"]');
		const canonicalPane = getRequiredElement<HTMLElement>(root, '[data-action-development-console-pane="canonical"]');

		expect(root.querySelector('[data-action-review-detail-overlay]')).toBeNull();
		expect(root.querySelector('[data-action-review-detail-panel]')).toBeNull();
		expect(stretchPopCard.getAttribute('data-selected')).toBe('true');
		expect(canonicalPane.getAttribute('data-action-console-selected-action-id')).toBe('stretch-pop');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]').getAttribute('data-action-id')).toBe('stretch-pop');

		cleanup();
	});

	it('switches groups from the compact rail and updates preview effect attributes', () => {
		const { root, cleanup } = mountDemo();

		selectGroup(root, 'interaction');
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="notice-pop"]').click();

		const noticePopCard = getRequiredElement<HTMLElement>(root, '[data-action-review-card="notice-pop"]');

		expect(root.querySelector('[data-action-review-card="soft-breath"]')).toBeNull();
		expect(noticePopCard).not.toBeNull();
		expect(noticePopCard.getAttribute('data-selected')).toBe('true');
		expect(root.querySelector('[data-action-review-detail-overlay]')).toBeNull();
		expect(root.querySelector('[data-action-review-detail-panel]')).toBeNull();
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

		selectGroup(root, 'system');
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-trigger="idle-baseline"]').click();
		selectGroup(root, 'healing');
		getRequiredElement<HTMLButtonElement>(root, '[data-action-review-card-playback="once"][data-action-review-card-playback-action="soft-breath"]').click();

		const previewStage = getRequiredElement<HTMLElement>(root, '[data-action-review-preview-stage]');

		expect(previewStage.getAttribute('data-preview-kind')).toBe('action');
		expect(previewStage.getAttribute('data-action-id')).toBe('soft-breath');
		expect(previewStage.getAttribute('data-base-slot-id')).toBe('idle');
		expect(getRequiredElement<HTMLElement>(root, '[data-action-console-preview-summary]').textContent).toContain('轻呼吸');

		cleanup();
	});
});
