// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { mountPetPlaygroundApp } from './pet-playground-app';
import { PET_PLAYGROUND_DEMOS } from './pet-playground-registry';

describe('pet-playground-app', () => {
	afterEach(() => {
		window.history.replaceState({}, '', 'http://localhost:3000/');
		delete document.body.dataset.playgroundSelection;
	});

	it('renders the standalone playground shell in Chinese and shows the gallery detail demo by default', () => {
		const root = document.createElement('div');

		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-playground-shell]')).not.toBeNull();
		expect(root.querySelectorAll('[data-playground-demo-nav]').length).toBe(PET_PLAYGROUND_DEMOS.length);
		expect(root.textContent).toContain('UI 试验场');
		expect(root.textContent).toContain('临时演示界面');
		expect(root.textContent).toContain('用于承载仅在浏览器里验证的小型界面实验。');
		expect(root.textContent).toContain('Lab 蓝图');
		expect(root.textContent).toContain('聊天工作区蓝图');
		expect(root.textContent).toContain('设置工作区蓝图');
		expect(root.textContent).toContain('桌宠动作开发控制台');
		expect(root.querySelector('[data-playground-demo-stage]')?.textContent).toContain('合并后的图片详情窗');
		expect(root.querySelector('[data-playground-gallery-detail-root]')).not.toBeNull();
		expect(root.querySelector('[data-playground-counter-value]')).toBeNull();
		expect(root.querySelector('[data-playground-standalone-titlebar]')).toBeNull();
	});

	it('selects the registered pet action review demo from the query string without changing the default gallery fallback', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=playground&demo=pet-action-review',
		);
		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-action-review-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-action-review-shell]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-root]')).toBeNull();
		expect(root.querySelectorAll('[data-playground-demo-nav]').length).toBe(PET_PLAYGROUND_DEMOS.length);

		const url = new URL(window.location.href);
		expect(url.searchParams.get('demo')).toBe('pet-action-review');
	});

	it('falls back to the default gallery demo when the query points at a missing or removed demo', () => {
		for (const demoId of [
			'missing-demo',
			'action-group-card-refactor',
			'pet-applied-actions',
			'pet-console-toast-feedback',
			'control-panel-image-picker-drill-in',
			'control-panel-image-picker-side-slide',
		]) {
			const root = document.createElement('div');

			window.history.replaceState(
				{},
				'',
				`http://localhost:3000/?view=playground&demo=${demoId}`,
			);
			mountPetPlaygroundApp(root);

			expect(root.querySelector('[data-playground-demo-stage]')?.textContent).toContain(
				'合并后的图片详情窗',
			);
		}
	});

	it('preserves the playground route when the app mounts with no explicit demo query', () => {
		const root = document.createElement('div');

		window.history.replaceState({}, '', 'http://localhost:3000/?view=playground');
		mountPetPlaygroundApp(root);

		const url = new URL(window.location.href);
		expect(url.searchParams.get('view')).toBe('playground');
		expect(url.searchParams.get('demo')).toBe('gallery-image-detail-window');
	});

	it('renders Chinese gallery detail controls when mounting the default demo', () => {
		const root = document.createElement('div');

		mountPetPlaygroundApp(root);

		expect(root.textContent).toContain('预览区');
		expect(root.textContent).toContain('检查区');
		expect(root.textContent).toContain('编辑');
	});

	it('selects the UI governance demo from the query string as a stable review entry', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=playground&demo=ui-governance',
		);
		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-ui-governance-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-root]')).toBeNull();
		expect(root.textContent).toContain('共享 token、app shell 与 primitive');
		expect(root.textContent).toContain('app-shell.css');
		expect(root.textContent).toContain('ui-primitives.css');

		const url = new URL(window.location.href);
		expect(url.searchParams.get('demo')).toBe('ui-governance');
	});

	it('selects the Lab blueprint demo from the query string as a stable authoring review entry', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=playground&demo=lab-blueprint',
		);
		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-lab-blueprint-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-root]')).toBeNull();
		expect(root.textContent).toContain('桌宠实验室');
		expect(root.textContent).toContain('人设图输入');
		expect(root.textContent).toContain('1100x760');

		const url = new URL(window.location.href);
		expect(url.searchParams.get('demo')).toBe('lab-blueprint');
	});

	it('renders the Lab blueprint in a standalone review frame when requested', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=playground&demo=lab-blueprint&frame=standalone',
		);
		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-playground-shell]')?.getAttribute('data-playground-frame')).toBe('standalone');
		expect(root.querySelector('[data-playground-nav]')).not.toBeNull();
		expect(root.querySelector('[data-lab-blueprint-demo-root]')).not.toBeNull();

		const titlebar = root.querySelector('[data-playground-standalone-titlebar]');
		expect(titlebar).not.toBeNull();
		expect(
			titlebar?.querySelector('.pet-shell-titlebar-drag-region')?.getAttribute('data-tauri-drag-region'),
		).not.toBe('false');
		const backLink = titlebar?.querySelector<HTMLAnchorElement>('.pet-playground-titlebar__back');
		expect(backLink?.getAttribute('href')).toBe('?view=console&section=blueprint');
		expect(backLink?.getAttribute('data-tauri-drag-region')).toBe('false');
		expect(backLink?.textContent).toContain('返回控制台');
		expect(titlebar?.querySelector('[data-playground-titlebar-slot]')?.getAttribute('data-tauri-drag-region')).toBe('false');

		const url = new URL(window.location.href);
		expect(url.searchParams.get('view')).toBe('playground');
		expect(url.searchParams.get('demo')).toBe('lab-blueprint');
		expect(url.searchParams.get('frame')).toBe('standalone');
	});

	it('hosts the action workflow state tabs inside the standalone titlebar slot', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=playground&demo=action-orchestration-workflow&frame=standalone',
		);
		mountPetPlaygroundApp(root);

		const slot = root.querySelector('[data-playground-titlebar-slot]');
		expect(slot?.querySelector('[data-action-workflow-state-navigation]')).not.toBeNull();
		expect(slot?.textContent).toContain('用户反馈');
		expect(root.querySelector('[data-playground-demo-stage] [data-action-workflow-tab-bar]')).toBeNull();

		const stateSelect = slot?.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]');
		expect(stateSelect).not.toBeNull();
		if (stateSelect) {
			stateSelect.value = 'expression';
			stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		}
		expect(root.querySelector('[data-action-workflow-state="expression"]')).not.toBeNull();
	});

	it('selects the conversation workspace blueprint demo from the query string as a stable chat review entry', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=playground&demo=conversation-workspace-blueprint',
		);
		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-workspace-blueprint-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-conversation]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-settings]')).toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-root]')).toBeNull();
		expect(root.textContent).toContain('聊天工作区');

		const url = new URL(window.location.href);
		expect(url.searchParams.get('demo')).toBe('conversation-workspace-blueprint');
	});

	it('selects the settings workspace blueprint demo from the query string as a stable settings review entry', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=playground&demo=settings-workspace-blueprint',
		);
		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-workspace-blueprint-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-conversation]')).toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-settings]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-root]')).toBeNull();
		expect(root.textContent).toContain('设置工作区');

		const url = new URL(window.location.href);
		expect(url.searchParams.get('demo')).toBe('settings-workspace-blueprint');
	});

	it('enables text selection only while the playground shell is mounted', () => {
		const root = document.createElement('div');

		expect(document.body.dataset.playgroundSelection).toBeUndefined();

		const cleanup = mountPetPlaygroundApp(root);

		expect(document.body.dataset.playgroundSelection).toBe('text');

		cleanup();

		expect(document.body.dataset.playgroundSelection).toBeUndefined();
	});
});
