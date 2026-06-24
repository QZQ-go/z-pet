// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import {
	clampChatSidebarWidth,
	createPetChatSidebarResizeController,
} from './pet-chat-sidebar-resize';

function mountSidebarResizeFixture(): {
	closeTransientMenus: ReturnType<typeof vi.fn>;
	controller: ReturnType<typeof createPetChatSidebarResizeController>;
	getIsCollapsed: () => boolean;
	getWidth: () => number | undefined;
	historyPanel: HTMLElement;
	resizer: HTMLElement;
	root: HTMLElement;
	setCollapsed: (nextCollapsed: boolean) => void;
	shell: HTMLElement;
} {
	const root = document.createElement('div');
	root.innerHTML = `
		<section data-chat-sidebar-collapsed>
			<aside data-chat-history-panel></aside>
			<div data-chat-sidebar-resizer></div>
		</section>
	`;
	document.body.append(root);

	const shell = root.querySelector<HTMLElement>('[data-chat-sidebar-collapsed]');
	const historyPanel = root.querySelector<HTMLElement>('[data-chat-history-panel]');
	const resizer = root.querySelector<HTMLElement>('[data-chat-sidebar-resizer]');
	if (!shell || !historyPanel || !resizer) {
		throw new Error('Expected sidebar resize fixture to mount');
	}

	let isCollapsed = false;
	let width: number | undefined;
	const closeTransientMenus = vi.fn();
	const controller = createPetChatSidebarResizeController({
		root,
		getIsCollapsed: () => isCollapsed,
		getWidth: () => width,
		setWidth: (nextWidth) => {
			width = nextWidth;
		},
		closeTransientMenus,
	});

	return {
		closeTransientMenus,
		controller,
		getIsCollapsed: () => isCollapsed,
		getWidth: () => width,
		historyPanel,
		resizer,
		root,
		setCollapsed: (nextCollapsed) => {
			isCollapsed = nextCollapsed;
		},
		shell,
	};
}

describe('pet chat sidebar resize controller', () => {
	it('clamps sidebar width to leave room for the chat workspace', () => {
		expect(clampChatSidebarWidth(80, 820)).toBe(216);
		expect(clampChatSidebarWidth(760, 820)).toBe(300);
		expect(clampChatSidebarWidth(410.4, 980)).toBe(410);
	});

	it('syncs resize handle ARIA state from width and collapsed state', () => {
		const { controller, getWidth, resizer, setCollapsed, shell } = mountSidebarResizeFixture();

		controller.sync();
		expect(getWidth()).toBeUndefined();
		expect(shell.style.getPropertyValue('--pet-chat-sidebar-user-width')).toBe('');
		expect(resizer.getAttribute('aria-disabled')).toBe('false');
		expect(resizer.getAttribute('tabindex')).toBe('0');
		expect(resizer.getAttribute('aria-valuemin')).toBe('216');
		expect(resizer.getAttribute('aria-valuemax')).toBe('420');

		setCollapsed(true);
		controller.sync();

		expect(resizer.getAttribute('aria-disabled')).toBe('true');
		expect(resizer.getAttribute('tabindex')).toBe('-1');
	});

	it('handles pointer and keyboard resizing', () => {
		const { closeTransientMenus, controller, getWidth, historyPanel, resizer, shell } =
			mountSidebarResizeFixture();

		shell.getBoundingClientRect = () => ({
			x: 0,
			y: 0,
			left: 0,
			top: 0,
			right: 820,
			bottom: 600,
			width: 820,
			height: 600,
			toJSON: () => ({}),
		});
		historyPanel.getBoundingClientRect = () => ({
			x: 0,
			y: 0,
			left: 0,
			top: 0,
			right: 260,
			bottom: 600,
			width: 260,
			height: 600,
			toJSON: () => ({}),
		});

		controller.sync();
		controller.bind();

		resizer.dispatchEvent(new MouseEvent('pointerdown', {
			bubbles: true,
			cancelable: true,
			button: 0,
			clientX: 260,
		}));
		document.dispatchEvent(new MouseEvent('pointerup', {
			bubbles: true,
			cancelable: true,
			clientX: 80,
		}));

		expect(closeTransientMenus).toHaveBeenCalledTimes(1);
		expect(getWidth()).toBe(216);
		expect(shell.style.getPropertyValue('--pet-chat-sidebar-user-width')).toBe('216px');
		expect(resizer.getAttribute('aria-valuenow')).toBe('216');

		resizer.dispatchEvent(new KeyboardEvent('keydown', {
			bubbles: true,
			cancelable: true,
			key: 'ArrowRight',
		}));

		expect(getWidth()).toBe(232);
		expect(shell.style.getPropertyValue('--pet-chat-sidebar-user-width')).toBe('232px');
	});
});
