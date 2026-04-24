// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { petPlaygroundActionGroupCardRefactorDemo } from './pet-playground-action-group-card-refactor-demo';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const root = document.createElement('div');
	root.innerHTML = petPlaygroundActionGroupCardRefactorDemo.render();
	document.body.appendChild(root);
	const cleanup = petPlaygroundActionGroupCardRefactorDemo.setup(root);
	return { root, cleanup };
}

function getRequiredElement<T extends HTMLElement>(
	root: ParentNode,
	selector: string,
): T {
	const element = root.querySelector<T>(selector);

	if (!element) {
		throw new Error(`Missing required element: ${selector}`);
	}

	return element;
}

describe('pet-playground-action-group-card-refactor-demo', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('exposes a stable demo definition', () => {
		expect(petPlaygroundActionGroupCardRefactorDemo.id).toBe(
			'action-group-card-refactor',
		);
		expect(petPlaygroundActionGroupCardRefactorDemo.label).toBe('动作组卡片重构');
	});

	it('renders three side-by-side variants with explanatory header copy', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-card-refactor-demo-root]')).not.toBeNull();
		expect(root.textContent).toContain('动作组卡片备选方案');
		expect(root.querySelectorAll('[data-card-variant]').length).toBe(3);
		expect(root.querySelector('[data-card-variant="overlay"]')).not.toBeNull();
		expect(root.querySelector('[data-card-variant="strip"]')).not.toBeNull();
		expect(root.querySelector('[data-card-variant="tile"]')).not.toBeNull();

		cleanup();
	});

	it('seeds every variant with default editable state aligned to the primary action group', () => {
		const { root, cleanup } = mountDemo();

		const overlayDuration = getRequiredElement<HTMLInputElement>(
			root,
			'[data-overlay-duration-input]',
		);
		const overlayTemplate = getRequiredElement<HTMLSelectElement>(
			root,
			'[data-overlay-template]',
		);
		const overlayStatus = getRequiredElement<HTMLElement>(
			root,
			'[data-overlay-status-label]',
		);
		const tileDuration = getRequiredElement<HTMLInputElement>(
			root,
			'[data-tile-duration]',
		);
		const tileStatus = getRequiredElement<HTMLElement>(
			root,
			'[data-tile-status]',
		);
		const stripStatus = getRequiredElement<HTMLElement>(
			root,
			'[data-strip-status="idle"]',
		);

		expect(overlayDuration.value).toBe('6000');
		expect(overlayTemplate.value).toBe('soft-breath');
		expect(overlayStatus.textContent).toBe('Default');
		expect(tileDuration.value).toBe('6000');
		expect(tileStatus.textContent).toBe('Default');
		expect(stripStatus.textContent).toBe('Default');

		cleanup();
	});

	it('updates the overlay summary, status and popover when editing duration or template', () => {
		const { root, cleanup } = mountDemo();

		const trigger = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-overlay-duration-trigger]',
		);
		const popover = getRequiredElement<HTMLElement>(
			root,
			'[data-overlay-duration-popover]',
		);
		const durationInput = getRequiredElement<HTMLInputElement>(
			root,
			'[data-overlay-duration-input]',
		);
		const durationOutput = getRequiredElement<HTMLElement>(
			root,
			'[data-overlay-duration-output]',
		);
		const templateSelect = getRequiredElement<HTMLSelectElement>(
			root,
			'[data-overlay-template]',
		);
		const summary = getRequiredElement<HTMLElement>(
			root,
			'[data-overlay-summary]',
		);
		const status = getRequiredElement<HTMLElement>(
			root,
			'[data-overlay-status-label]',
		);

		expect(popover.hidden).toBe(true);

		trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(popover.hidden).toBe(false);
		expect(trigger.getAttribute('aria-expanded')).toBe('true');

		durationInput.value = '9000';
		durationInput.dispatchEvent(new Event('input', { bubbles: true }));
		expect(durationOutput.textContent).toBe('9s');
		expect(status.textContent).toBe('Custom');
		expect(summary.textContent).toContain('9s');

		templateSelect.value = 'subtle-lift';
		templateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(summary.textContent).toContain('轻轻抬头');
		expect(summary.textContent).toContain('播放一次');

		cleanup();
	});

	it('allows resetting the overlay variant back to the default action group values', () => {
		const { root, cleanup } = mountDemo();

		const durationInput = getRequiredElement<HTMLInputElement>(
			root,
			'[data-overlay-duration-input]',
		);
		const templateSelect = getRequiredElement<HTMLSelectElement>(
			root,
			'[data-overlay-template]',
		);
		const resetButton = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-overlay-reset]',
		);
		const status = getRequiredElement<HTMLElement>(
			root,
			'[data-overlay-status-label]',
		);
		const activity = getRequiredElement<HTMLElement>(
			root,
			'[data-overlay-activity]',
		);

		durationInput.value = '12000';
		durationInput.dispatchEvent(new Event('input', { bubbles: true }));
		templateSelect.value = 'idle-pulse';
		templateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(status.textContent).toBe('Custom');

		resetButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));

		expect(durationInput.value).toBe('6000');
		expect(templateSelect.value).toBe('soft-breath');
		expect(status.textContent).toBe('Default');
		expect(activity.textContent).toBe('已恢复默认');

		cleanup();
	});

	it('edits each strip row independently and reports the last changed group via the activity line', () => {
		const { root, cleanup } = mountDemo();

		const restPhoneDuration = getRequiredElement<HTMLInputElement>(
			root,
			'[data-strip-duration="rest-phone"]',
		);
		const restPhoneOutput = getRequiredElement<HTMLElement>(
			root,
			'[data-strip-duration-output="rest-phone"]',
		);
		const restPhoneStatus = getRequiredElement<HTMLElement>(
			root,
			'[data-strip-status="rest-phone"]',
		);
		const headPatTemplate = getRequiredElement<HTMLSelectElement>(
			root,
			'[data-strip-template="feedback-head-pat"]',
		);
		const headPatStatus = getRequiredElement<HTMLElement>(
			root,
			'[data-strip-status="feedback-head-pat"]',
		);
		const idleStatus = getRequiredElement<HTMLElement>(
			root,
			'[data-strip-status="idle"]',
		);
		const activity = getRequiredElement<HTMLElement>(
			root,
			'[data-strip-activity]',
		);

		restPhoneDuration.value = '10000';
		restPhoneDuration.dispatchEvent(new Event('input', { bubbles: true }));
		expect(restPhoneOutput.textContent).toBe('10s');
		expect(restPhoneStatus.textContent).toBe('Custom');
		expect(idleStatus.textContent).toBe('Default');

		headPatTemplate.value = 'head-pat-bounce';
		headPatTemplate.dispatchEvent(new Event('change', { bubbles: true }));
		expect(headPatStatus.textContent).toBe('Custom');
		expect(activity.textContent).toContain('摸头反馈');
		expect(activity.textContent).toContain('摸头蹦跳');

		cleanup();
	});

	it('toggles the tile editor visibility and keeps caption meta in sync with edits', () => {
		const { root, cleanup } = mountDemo();

		const toggle = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-tile-toggle]',
		);
		const toggleLabel = getRequiredElement<HTMLElement>(
			root,
			'[data-tile-toggle-label]',
		);
		const editor = getRequiredElement<HTMLElement>(
			root,
			'[data-tile-editor]',
		);
		const durationInput = getRequiredElement<HTMLInputElement>(
			root,
			'[data-tile-duration]',
		);
		const templateSelect = getRequiredElement<HTMLSelectElement>(
			root,
			'[data-tile-template]',
		);
		const caption = getRequiredElement<HTMLElement>(
			root,
			'[data-tile-caption-meta]',
		);
		const status = getRequiredElement<HTMLElement>(
			root,
			'[data-tile-status]',
		);

		expect(editor.hidden).toBe(false);
		expect(toggleLabel.textContent).toBe('收起编辑');

		toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(editor.hidden).toBe(true);
		expect(toggleLabel.textContent).toBe('编辑');

		toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(editor.hidden).toBe(false);

		durationInput.value = '4000';
		durationInput.dispatchEvent(new Event('input', { bubbles: true }));
		templateSelect.value = 'idle-pulse';
		templateSelect.dispatchEvent(new Event('change', { bubbles: true }));

		expect(caption.textContent).toContain('4s');
		expect(caption.textContent).toContain('缓慢呼吸');
		expect(status.textContent).toBe('Custom');

		cleanup();
	});

	it('announces image picker intent via the per-variant activity lines without changing stored state', () => {
		const { root, cleanup } = mountDemo();

		const overlayPick = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-overlay-pick-image]',
		);
		const overlayActivity = getRequiredElement<HTMLElement>(
			root,
			'[data-overlay-activity]',
		);
		const tilePick = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-tile-pick-image]',
		);
		const tileActivity = getRequiredElement<HTMLElement>(
			root,
			'[data-tile-activity]',
		);
		const stripActivity = getRequiredElement<HTMLElement>(
			root,
			'[data-strip-activity]',
		);
		const idleThumb = getRequiredElement<HTMLButtonElement>(
			root,
			'[data-strip-pick-image="idle"]',
		);

		overlayPick.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(overlayActivity.textContent).toContain('打开图库选择');

		tilePick.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(tileActivity.textContent).toContain('打开图库选择');

		idleThumb.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(stripActivity.textContent).toContain('轻呼吸');
		expect(stripActivity.textContent).toContain('打开图库选择');

		cleanup();
	});
});
