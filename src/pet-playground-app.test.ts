// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { mountPetPlaygroundApp } from './pet-playground-app';

describe('pet-playground-app', () => {
	afterEach(() => {
		window.history.replaceState({}, '', 'http://localhost:3000/');
	});

	it('renders the standalone playground shell and starter demo by default', () => {
		const root = document.createElement('div');

		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-playground-shell]')).not.toBeNull();
		expect(root.querySelectorAll('[data-playground-demo-nav]').length).toBe(2);
		expect(root.querySelector('[data-playground-demo-stage]')?.textContent).toContain('Local counter');
		expect(root.querySelector('[data-playground-counter-value]')?.textContent).toBe('0');
	});

	it('selects the gallery detail demo from the query string when the demo id is registered', () => {
		const root = document.createElement('div');

		window.history.replaceState(
			{},
			'',
			'http://localhost:3000/?view=playground&demo=gallery-image-detail-window',
		);
		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-playground-gallery-detail-root]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-preview-pane]')).not.toBeNull();
		expect(root.querySelector('[data-playground-gallery-detail-inspector]')).not.toBeNull();
	});

	it('uses the demo query when it matches a registered demo and falls back when it does not', () => {
		const root = document.createElement('div');

		window.history.replaceState({}, '', 'http://localhost:3000/?view=playground&demo=missing-demo');
		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-playground-demo-stage]')?.textContent).toContain('Local counter');
	});

	it('preserves the playground route when the app mounts with no explicit demo query', () => {
		const root = document.createElement('div');

		window.history.replaceState({}, '', 'http://localhost:3000/?view=playground');
		mountPetPlaygroundApp(root);

		const url = new URL(window.location.href);
		expect(url.searchParams.get('view')).toBe('playground');
		expect(url.searchParams.get('demo')).toBe('starter-counter');
	});

	it('keeps starter demo state local to the mounted page', () => {
		const root = document.createElement('div');

		mountPetPlaygroundApp(root);

		root.querySelector<HTMLButtonElement>('[data-playground-counter-increment]')?.click();
		root.querySelector<HTMLButtonElement>('[data-playground-counter-increment]')?.click();

		expect(root.querySelector('[data-playground-counter-value]')?.textContent).toBe('2');
	});
});
