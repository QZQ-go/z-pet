// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
	document.body.innerHTML = '';
	vi.resetModules();
});

	describe('pet-design-drafts-app', () => {
		it('renders a standalone review shell with semantic draft headings and a shared picker skeleton', async () => {
		const root = document.createElement('div');
		document.body.append(root);
		const { mountPetDesignDraftsApp } = await import('./pet-design-drafts-app');

		mountPetDesignDraftsApp(root);

		expect(root.querySelector('[data-design-drafts-root]')).not.toBeNull();
		expect(root.querySelector('[data-design-drafts-header]')).not.toBeNull();
		expect(root.querySelector('[data-design-drafts-title]')?.textContent).toContain('Design Drafts');
		expect(root.querySelector('[data-design-drafts-copy]')?.textContent).toContain('review');

		const drafts = Array.from(root.querySelectorAll<HTMLElement>('[data-design-draft]'));
		expect(drafts).toHaveLength(3);

		for (const draft of drafts) {
			expect(draft.querySelector('[data-design-draft-header]')).not.toBeNull();
			const heading = draft.querySelector('[data-design-draft-title]');
			expect(heading).not.toBeNull();
			expect(heading?.textContent).toBeTruthy();
			expect(draft.querySelector('[data-design-draft-note]')?.textContent).toBeTruthy();
			expect(draft.querySelector('[data-design-draft-search-label]')).not.toBeNull();
			expect(draft.querySelector('[data-design-draft-search-copy]')?.textContent).toContain('Search');
			const search = draft.querySelector<HTMLInputElement>('[data-design-draft-search]');
			expect(search).not.toBeNull();
			expect(search?.getAttribute('type')).toBe('search');
			expect(search?.disabled).toBe(false);
			search?.focus();
			expect(document.activeElement).toBe(search);
			expect(draft.querySelector('[data-design-draft-helper-copy]')?.textContent).toContain('picker');
			const grid = draft.querySelector<HTMLElement>('[data-design-draft-grid]');
			expect(grid).not.toBeNull();
			const thumbnails = Array.from(
				draft.querySelectorAll<HTMLElement>('[data-design-draft-item]'),
			);
			expect(thumbnails.length).toBeGreaterThan(0);
			for (const thumbnail of thumbnails) {
				expect(thumbnail.querySelector('[data-design-draft-thumbnail-label]')?.textContent).toBeTruthy();
				const image = thumbnail.querySelector<HTMLImageElement>('[data-design-draft-thumbnail-image]');
				expect(image).not.toBeNull();
				expect(image?.getAttribute('src')).toBeTruthy();
				expect(image?.getAttribute('alt')).toBeTruthy();
			}
			const selectedMarkers = draft.querySelectorAll('[data-design-draft-item][data-selected="true"]');
			expect(selectedMarkers).toHaveLength(1);
			const selected = draft.querySelector('[data-design-draft-selected]');
			expect(selected).not.toBeNull();
			expect(selected?.querySelector('[data-design-draft-selected-heading]')?.textContent).toContain('Selected');
			expect(
				selected?.querySelector<HTMLImageElement>('[data-design-draft-selected-image]')?.getAttribute('src'),
			).toBeTruthy();
			expect(draft.hasAttribute('data-design-draft-variant')).toBe(false);
		}
		});

		it('keeps the third review column as a floating glass hybrid that borrows the Apple Quiet search direction', async () => {
			const root = document.createElement('div');
			document.body.append(root);
			const { mountPetDesignDraftsApp } = await import('./pet-design-drafts-app');

			mountPetDesignDraftsApp(root);

			const drafts = Array.from(root.querySelectorAll<HTMLElement>('[data-design-draft]'));
			expect(drafts.map((draft) => draft.dataset.designDraft)).toEqual([
				'apple-quiet',
				'floating-glass',
				'floating-glass-quiet-search',
			]);

			expect(drafts[0]?.querySelector('[data-design-draft-title]')?.textContent).toBe('Apple Quiet');
			expect(drafts[1]?.querySelector('[data-design-draft-title]')?.textContent).toBe('Floating Glass');

			const hybridDraft = drafts[2];
			expect(hybridDraft).not.toBeUndefined();
			expect(hybridDraft?.querySelector('[data-design-draft-title]')?.textContent).toContain(
				'Floating Glass',
			);
			expect(hybridDraft?.querySelector('[data-design-draft-title]')?.textContent).toContain(
				'Quiet Search',
			);
			expect(hybridDraft?.querySelector('[data-design-draft-note]')?.textContent).toContain(
				'Apple Quiet',
			);
		});

		it('updates selection without replacing the existing draft subtree nodes', async () => {
		const root = document.createElement('div');
		document.body.append(root);
		const { mountPetDesignDraftsApp } = await import('./pet-design-drafts-app');

		mountPetDesignDraftsApp(root);

		const draft = root.querySelector<HTMLElement>('[data-design-draft]');
		expect(draft).not.toBeNull();

		const search = draft?.querySelector<HTMLInputElement>('[data-design-draft-search]');
		const selectedBefore = draft?.querySelector<HTMLElement>('[data-design-draft-item][data-selected="true"]');
		const nextOption = Array.from(
			draft?.querySelectorAll<HTMLElement>('[data-design-draft-item]') ?? [],
		).find((item) => item.dataset.selected !== 'true');
		const selectedLabel = draft?.querySelector<HTMLElement>('[data-design-draft-selected-label]');
		const selectedImage = draft?.querySelector<HTMLImageElement>('[data-design-draft-selected-image]');
		const selectedTextBefore = selectedLabel?.textContent;
		const selectedImageBefore = selectedImage?.getAttribute('src');

		expect(search).not.toBeNull();
		expect(selectedBefore).not.toBeNull();
		expect(nextOption).not.toBeNull();
		expect(selectedLabel?.textContent).toBeTruthy();
		expect(selectedImageBefore).toBeTruthy();

		search?.focus();
		expect(document.activeElement).toBe(search);

		nextOption?.click();

		const selectedAfter = draft?.querySelector<HTMLElement>('[data-design-draft-item][data-selected="true"]');
		expect(selectedAfter).toBe(nextOption);
		expect(selectedBefore?.dataset.selected).toBe('false');
		expect(nextOption?.dataset.selected).toBe('true');
		expect(document.activeElement).toBe(search);
		expect(draft?.querySelector('[data-design-draft-search]')).toBe(search);
		expect(draft?.querySelector('[data-design-draft-selected-label]')).toBe(selectedLabel);
		expect(draft?.querySelector('[data-design-draft-selected-image]')).toBe(selectedImage);
		expect(selectedLabel?.textContent).toBe(
			nextOption?.querySelector('span')?.textContent,
		);
		expect(selectedLabel?.textContent).not.toBe(selectedTextBefore);
		expect(selectedImage?.getAttribute('src')).toBe(
			nextOption?.querySelector<HTMLImageElement>('[data-design-draft-thumbnail-image]')?.getAttribute('src'),
		);
		expect(selectedImage?.getAttribute('src')).not.toBe(selectedImageBefore);
	});

	it('keeps only the latest root click handler active when remounting the page', async () => {
		const root = document.createElement('div');
		document.body.append(root);
		const originalAddEventListener = root.addEventListener.bind(root);
		const clickSignals: AbortSignal[] = [];
		const addEventListenerMock = ((
			type: Parameters<typeof root.addEventListener>[0],
			listener: Parameters<typeof root.addEventListener>[1],
			options: Parameters<typeof root.addEventListener>[2],
		) => {
			if (
				type === 'click' &&
				options &&
				typeof options === 'object' &&
				'signal' in options &&
				options.signal instanceof AbortSignal
			) {
				clickSignals.push(options.signal);
			}

			originalAddEventListener(type, listener, options);
		}) as typeof root.addEventListener;
		vi.spyOn(root, 'addEventListener').mockImplementation(addEventListenerMock);
		const { mountPetDesignDraftsApp } = await import('./pet-design-drafts-app');

		mountPetDesignDraftsApp(root);
		mountPetDesignDraftsApp(root);

		expect(clickSignals).toHaveLength(2);
		expect(clickSignals[0]?.aborted).toBe(true);
		expect(clickSignals[1]?.aborted).toBe(false);

		const draft = root.querySelector<HTMLElement>('[data-design-draft]');
		const nextOption = Array.from(
			draft?.querySelectorAll<HTMLElement>('[data-design-draft-item]') ?? [],
		).find((item) => item.dataset.selected !== 'true');
		expect(nextOption).not.toBeNull();

		nextOption?.click();

		expect(draft?.querySelectorAll('[data-design-draft-item][data-selected="true"]')).toHaveLength(1);
		expect(nextOption?.dataset.selected).toBe('true');
	});
});
