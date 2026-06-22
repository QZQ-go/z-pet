// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { getPetPlaygroundDemoById } from './pet-playground-registry';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const demo = getPetPlaygroundDemoById('console-blueprint');
	expect(demo).toBeDefined();

	const root = document.createElement('div');
	root.innerHTML = demo?.render() ?? '';
	const cleanup = demo?.setup(root) ?? (() => {});

	return { root, cleanup };
}

describe('pet-playground-console-blueprint-demo', () => {
	it('registers the control console blueprint playground demo', () => {
		const demo = getPetPlaygroundDemoById('console-blueprint');

		expect(demo?.label).toBe('控制台蓝图');
		expect(demo?.description).toContain('settings workspace');
	});

	it('renders the default traits entry blueprint with stable anchors and shared primitives', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-console-blueprint-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-state="traits"]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-version="v1"]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-topbar]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-toolbar]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-status-summary]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-traits-entry]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-traits-inspector]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-traits-summary]')).not.toBeNull();
		expect(root.textContent).toContain('桌宠控制台');
		expect(root.textContent).toContain('settings workspace blueprint');
		expect(root.textContent).toContain('桌宠属性');
		expect(root.textContent).toContain('默认进入可编辑的身份、人设和偏好');
		expect(root.textContent).toContain('保存属性');
		expect(root.textContent).toContain('灵魂设定');
		expect(root.textContent).not.toContain('控制台概览');
		expect(root.querySelectorAll('.pet-ui-status-strip')).toHaveLength(3);
		expect(root.querySelectorAll('.pet-ui-field')).toHaveLength(3);
		expect(root.querySelector('.pet-ui-button--primary')).not.toBeNull();
		expect(root.querySelector('.pet-ui-button--ghost')).not.toBeNull();

		cleanup();
	});

	it('documents the desktop layout review contracts', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-console-blueprint-layout-size="1100x760"]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-layout-size="820x620"]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-layout-size="560x420"]')).not.toBeNull();
		expect(root.textContent).toContain('settings workspace split');
		expect(root.textContent).toContain('stacked detail');
		expect(root.textContent).toContain('single scroll surface');

		cleanup();
	});

	it('switches between console blueprint states without business dependencies', () => {
		const { root, cleanup } = mountDemo();
		const stateButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-console-blueprint-state-nav]'));

		expect(stateButtons).toHaveLength(5);
		expect(stateButtons.map((button) => button.dataset.consoleBlueprintStateNav)).toEqual([
			'traits',
			'suite',
			'ai-settings',
			'authoring',
			'advanced',
		]);

		stateButtons[1]?.click();
		expect(root.querySelector('[data-console-blueprint-state="suite"]')).not.toBeNull();
		expect(root.textContent).toContain('Suite Workspace');
		expect(root.textContent).toContain('套组、外观覆盖和导入导出');
		expect(root.querySelector('[data-console-blueprint-suite-detail]')).not.toBeNull();
		expect(root.querySelector('.pet-ui-segmented-control')).not.toBeNull();

		root.querySelector<HTMLButtonElement>('[data-console-blueprint-state-nav="ai-settings"]')?.click();
		expect(root.querySelector('[data-console-blueprint-state="ai-settings"]')).not.toBeNull();
		expect(root.textContent).toContain('AI Settings Workspace');
		expect(root.textContent).toContain('Cherry Studio detail');
		expect(root.textContent).toContain('连接列表、当前连接详情');
		expect(root.querySelector('[data-console-blueprint-provider-list]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-provider-detail]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-model-manager]')).not.toBeNull();
		expect(root.querySelectorAll('[data-console-blueprint-provider-row]')).toHaveLength(3);
		expect(root.querySelectorAll('.pet-ui-field')).toHaveLength(4);
		expect(root.querySelector('.pet-ui-disclosure')).not.toBeNull();
		expect(root.textContent).not.toContain('Authorization');

		root.querySelector<HTMLButtonElement>('[data-console-blueprint-state-nav="authoring"]')?.click();
		expect(root.querySelector('[data-console-blueprint-state="authoring"]')).not.toBeNull();
		expect(root.textContent).toContain('Authoring Workspace');
		expect(root.textContent).toContain('Open WebUI artifact');
		expect(root.querySelector('[data-console-blueprint-authoring-preview]')).not.toBeNull();
		expect(root.querySelector('[data-console-blueprint-authoring-inspector]')).not.toBeNull();
		expect(root.querySelectorAll('[data-console-blueprint-asset-row]')).toHaveLength(4);

		root.querySelector<HTMLButtonElement>('[data-console-blueprint-state-nav="advanced"]')?.click();
		expect(root.querySelector('[data-console-blueprint-state="advanced"]')).not.toBeNull();
		expect(root.textContent).toContain('Advanced Diagnostics');
		expect(root.textContent).toContain('不展示');
		expect(root.textContent).toContain('导出诊断日志');
		expect(root.textContent).not.toContain('provider 原始响应');
		expect(root.querySelector('[data-console-blueprint-diagnostics]')).not.toBeNull();

		cleanup();
	});

	it('keeps the blueprint on shared primitive shells', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('.pet-console-blueprint__window')).not.toBeNull();
		expect(root.querySelectorAll('.pet-ui-status-strip')).toHaveLength(3);

		root.querySelector<HTMLButtonElement>('[data-console-blueprint-state-nav="ai-settings"]')?.click();
		expect(root.querySelectorAll('.pet-ui-field').length).toBeGreaterThanOrEqual(3);
		expect(root.querySelectorAll('.pet-ui-list-row').length).toBeGreaterThanOrEqual(5);
		expect(root.querySelector('.pet-ui-disclosure')).not.toBeNull();

		root.querySelector<HTMLButtonElement>('[data-console-blueprint-state-nav="advanced"]')?.click();
		expect(root.querySelectorAll('.pet-ui-button')).toHaveLength(3);
		expect(root.querySelectorAll('.pet-ui-list-row')).toHaveLength(0);
		expect(root.querySelector('.pet-ui-disclosure')).toBeNull();

		cleanup();
	});
});
