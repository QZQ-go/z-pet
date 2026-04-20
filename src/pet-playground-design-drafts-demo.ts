import { mountPetDesignDraftsApp } from './pet-design-drafts-app';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

export const petPlaygroundDesignDraftsDemo: PetPlaygroundDemoDefinition = {
	id: 'design-drafts-comparison',
	label: '设计稿对比评审',
	description: '在 playground 里并排查看三套选图评审稿。',
	render() {
		return '<section data-playground-design-drafts-demo-root></section>';
	},
	setup(container) {
		const root = container.querySelector<HTMLElement>('[data-playground-design-drafts-demo-root]');

		if (!root) {
			throw new Error('Design drafts playground demo failed to mount');
		}

		const previousTitle = document.title;
		const cleanup = mountPetDesignDraftsApp(root);

		return () => {
			cleanup();
			document.title = previousTitle;
		};
	},
};
