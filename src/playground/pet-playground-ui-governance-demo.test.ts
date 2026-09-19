// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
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
});
