import { describe, expect, it } from 'vitest';
import {
	stylesEntrypoint,
} from './styles-contract-test-helper';

describe('styles entrypoint contract', () => {
	it('loads shared UI layers before view styles and responsive overrides', () => {
		const importOrder = [
			'./styles/base.css',
			'./styles/tokens.css',
			'./styles/app-shell.css',
			'./styles/ui-primitives.css',
			'./styles/ui-primitive-adapters.css',
			'./styles/design-drafts.css',
			'./styles/console.css',
			'./styles/playground.css',
			'./styles/playground-ui-governance.css',
			'./styles/playground-lab-blueprint.css',
			'./styles/playground-action-review.css',
			'./styles/gallery-preview.css',
			'./styles/chat.css',
			'./styles/responsive.css',
			'./styles/motion-keyframes.css',
		].map((importPath) => stylesEntrypoint.indexOf(`@import "${importPath}";`));

		for (const index of importOrder) {
			expect(index).toBeGreaterThanOrEqual(0);
		}

		for (let i = 1; i < importOrder.length; i += 1) {
			expect(importOrder[i]).toBeGreaterThan(importOrder[i - 1]);
		}
	});
});
