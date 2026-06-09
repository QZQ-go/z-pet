// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { getPetPlaygroundDemoById } from './pet-playground-registry';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const demo = getPetPlaygroundDemoById('conversation-workspace-blueprint');
	expect(demo).toBeDefined();

	const root = document.createElement('div');
	root.innerHTML = demo?.render() ?? '';
	const cleanup = demo?.setup(root) ?? (() => {});

	return { root, cleanup };
}

describe('pet-playground-workspace-blueprint-demo', () => {
	it('registers the split workspace blueprint playground demos', () => {
		const conversationDemo = getPetPlaygroundDemoById('conversation-workspace-blueprint');
		const settingsDemo = getPetPlaygroundDemoById('settings-workspace-blueprint');

		expect(getPetPlaygroundDemoById('workspace-blueprint')).toBeUndefined();
		expect(conversationDemo?.label).toBe('聊天工作区蓝图');
		expect(conversationDemo?.description).toContain('Companion conversation');
		expect(settingsDemo?.label).toBe('设置工作区蓝图');
		expect(settingsDemo?.description).toContain('Provider settings');
	});

	it('renders the conversation workspace structure with shared primitives', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-workspace-blueprint-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-conversation]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-settings]')).toBeNull();
		expect(root.textContent).toContain('history sidebar · message list · composer');
		expect(root.textContent).toContain('小智');
		expect(root.querySelector('.pet-ui-search-input')).not.toBeNull();
		expect(root.querySelectorAll('.pet-ui-sidebar-row')).toHaveLength(3);
		expect(root.querySelector('[data-workspace-blueprint-message-list]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-artifact-preview]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-context-pane]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-attachment-tray]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-composer]')).not.toBeNull();
		expect(root.querySelector('.pet-ui-composer-surface')).not.toBeNull();
		expect(root.querySelector('.pet-ui-borderless-textarea')).not.toBeNull();
		expect(root.querySelectorAll('.pet-ui-pill-action')).toHaveLength(2);

		cleanup();
	});

	it('renders the settings workspace structure without provider wiring', () => {
		const demo = getPetPlaygroundDemoById('settings-workspace-blueprint');
		expect(demo).toBeDefined();
		const root = document.createElement('div');
		root.innerHTML = demo?.render() ?? '';
		const cleanup = demo?.setup(root) ?? (() => {});

		expect(root.querySelector('[data-workspace-blueprint-conversation]')).toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-settings]')).not.toBeNull();
		expect(root.textContent).toContain('provider list · detail · diagnostics');
		expect(root.textContent).toContain('OpenAI Compatible');
		expect(root.textContent).toContain('API Key');
		expect(root.textContent).toContain('只展示保存状态，不回填明文 secret。');
		expect(root.textContent).toContain('高级诊断');
		expect(root.querySelector('[data-workspace-blueprint-credential-section]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-model-manager]')).not.toBeNull();
		expect(root.querySelector('[data-workspace-blueprint-diagnostics-panel]')).not.toBeNull();
		expect(root.querySelector('.pet-ui-disclosure')).not.toBeNull();
		expect(root.querySelectorAll('.pet-ui-field')).toHaveLength(2);
		expect(root.querySelectorAll('.pet-ui-text-input')).toHaveLength(2);
		expect(root.querySelectorAll('.pet-ui-tag').length).toBeGreaterThanOrEqual(5);

		cleanup();
	});

	it('stays static and avoids real conversation or credential dependencies', () => {
		const { root, cleanup } = mountDemo();
		const demo = getPetPlaygroundDemoById('conversation-workspace-blueprint');

		expect(demo?.setup(root)).toEqual(expect.any(Function));
		expect(root.textContent).not.toContain('fetch(');
		expect(root.textContent).not.toContain('invoke(');

		cleanup();
	});
});
