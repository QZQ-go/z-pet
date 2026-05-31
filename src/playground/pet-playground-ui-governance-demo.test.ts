// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { getPetPlaygroundDemoById } from './pet-playground-registry';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const demo = getPetPlaygroundDemoById('ui-governance');
	expect(demo).toBeDefined();

	const root = document.createElement('div');
	root.innerHTML = demo?.render() ?? '';
	const cleanup = demo?.setup(root) ?? (() => {});

	return { root, cleanup };
}

describe('pet-playground-ui-governance-demo', () => {
	it('registers the ui governance playground demo', () => {
		const demo = getPetPlaygroundDemoById('ui-governance');

		expect(demo?.label).toBe('UI 治理');
		expect(demo?.description).toContain('Wave 4');
	});

	it('renders the Wave 1 shared token review samples', () => {
		const { root, cleanup } = mountDemo();

		expect(root.textContent).toContain('共享 token、app shell 与 primitive');
		expect(root.textContent).toContain('共享 UI token');
		expect(root.textContent).toContain('--pet-ui-bg');
		expect(root.textContent).toContain('--pet-ui-accent');
		expect(root.textContent).toContain('--pet-ui-font-display');
		expect(root.textContent).toContain('--pet-ui-radius-*');
		expect(root.textContent).toContain('--pet-ui-focus-*');
		expect(root.querySelectorAll('[data-ui-governance-token-swatch]')).toHaveLength(8);
		expect(root.querySelectorAll('[data-ui-governance-type-token]')).toHaveLength(3);

		cleanup();
	});

	it('renders the Wave 2A shared shell review sample', () => {
		const { root, cleanup } = mountDemo();

		expect(root.textContent).toContain('共享 app shell');
		expect(root.textContent).toContain('app-shell.css');
		expect(root.textContent).toContain('Settings Shell');
		expect(root.textContent).toContain('sidebar 220px');
		expect(root.querySelector('[data-ui-governance-shell-preview]')).not.toBeNull();

		cleanup();
	});

	it('renders the Wave 2B shared primitive review samples', () => {
		const { root, cleanup } = mountDemo();

		expect(root.textContent).toContain('共享 primitive');
		expect(root.textContent).toContain('ui-primitives.css');
		expect(root.textContent).toContain('Buttons');
		expect(root.textContent).toContain('Inputs');
		expect(root.textContent).toContain('Empty / Toast');
		expect(root.textContent).toContain('Dialog');
		expect(root.querySelector('[data-ui-governance-primitive-preview]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-button-states]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-field-sample]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-empty-sample]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-toast-sample]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-dialog-sample]')).not.toBeNull();

		cleanup();
	});

	it('renders the Wave 3 console sub-surface review samples', () => {
		const { root, cleanup } = mountDemo();

		expect(root.textContent).toContain('控制台子表面组合');
		expect(root.textContent).toContain('card · menu · tag');
		expect(root.textContent).toContain('休息动作组');
		expect(root.textContent).toContain('图库素材');
		expect(root.textContent).toContain('默认小五套组');
		expect(root.textContent).toContain('OpenAI');
		expect(root.textContent).toContain('Gemini');
		expect(root.querySelector('[data-ui-governance-console-surface-preview]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-action-card-sample]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-gallery-card-sample]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-suite-card-sample]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-ai-card-sample]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-ai-preset-sample]')).not.toBeNull();
		expect(root.querySelector('.pet-action-editor-action-card__menu')).not.toBeNull();
		expect(root.querySelector('.pet-console-suite-menu')).not.toBeNull();
		expect(root.querySelector('[data-action-editor-trigger-tag="pet-click.head"]')).not.toBeNull();

		cleanup();
	});

	it('renders the Wave 4A chat shared-control and message-boundary samples', () => {
		const { root, cleanup } = mountDemo();

		expect(root.textContent).toContain('聊天共享控件与消息边界');
		expect(root.textContent).toContain('sidebar · chip · menu');
		expect(root.textContent).toContain('Companion surface');
		expect(root.textContent).toContain('AI Gateway 已连接 · 文本与 AI 动作');
		expect(root.textContent).toContain('消息气泡仍是 companion chat 专属样式');
		expect(root.textContent).toContain('gpt-4.1-mini');
		expect(root.querySelector('[data-ui-governance-chat-surface-preview]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-chat-search-sample] input')).not.toBeNull();
		expect(root.querySelector('.pet-chat-sidebar__collapse')).not.toBeNull();
		expect(root.querySelector('.pet-chat-sidebar__action')).not.toBeNull();
		expect(root.querySelector('.pet-chat-history__row')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-chat-history-empty-sample]')).not.toBeNull();
		expect(root.querySelector('.pet-chat-history__menu')).not.toBeNull();
		expect(root.querySelector('.pet-chat-composer__route-chip')).not.toBeNull();
		expect(root.querySelector('.pet-chat-composer__route-menu')).not.toBeNull();
		expect(root.querySelector('.pet-chat-composer__surface')).not.toBeNull();
		expect(root.querySelector('.pet-chat-input')).not.toBeNull();
		expect(root.querySelector('.pet-chat-send')).not.toBeNull();
		expect(root.querySelector('.pet-chat-message__bubble')).not.toBeNull();

		cleanup();
	});

	it('renders the Wave 0 surface inventory and migration boundaries', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-ui-governance-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-ui-governance-inventory-table]')).not.toBeNull();
		expect(root.textContent).toContain('控制台');
		expect(root.textContent).toContain('?view=console');
		expect(root.textContent).toContain('聊天窗口');
		expect(root.textContent).toContain('?view=chat');
		expect(root.textContent).toContain('lab');
		expect(root.textContent).toContain('?view=lab');
		expect(root.textContent).toContain('主桌宠');
		expect(root.textContent).toContain('保持独立设计边界');
		expect(root.textContent).toContain('Wave 1 / 2');
		expect(root.querySelectorAll('tbody tr')).toHaveLength(8);

		cleanup();
	});

	it('shows drift notes and screenshot baseline names for the governance review', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelectorAll('[data-ui-governance-drift-item]')).toHaveLength(4);
		expect(root.textContent).toContain('token 命名漂移');
		expect(root.textContent).toContain('--pet-console-*');
		expect(root.textContent).toContain('--pet-lab-*');
		expect(root.textContent).toContain('wave0-console-desktop.png');
		expect(root.textContent).toContain('wave0-chat-desktop.png');
		expect(root.textContent).toContain('wave0-lab-desktop.png');
		expect(root.textContent).toContain('wave0-playground-ui-governance-desktop.png');

		cleanup();
	});
});
