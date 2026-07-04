import { describe, expect, it } from 'vitest';
import {
	actionEditorStyles,
	labStyles,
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
			'./styles/console-ai-settings.css',
			'./styles/console-divider.css',
			'./styles/console-traits.css',
			'./styles/console-suite.css',
			'./styles/console-responsive.css',
			'./styles/action-editor.css',
			'./styles/action-editor-card.css',
			'./styles/action-editor-picker-page.css',
			'./styles/action-editor-create-group.css',
			'./styles/action-editor-picker.css',
			'./styles/action-editor-material-pool.css',
			'./styles/console-assets-gallery.css',
			'./styles/playground.css',
			'./styles/playground-ui-governance.css',
			'./styles/playground-console-blueprint.css',
			'./styles/playground-lab-blueprint.css',
			'./styles/playground-workspace-blueprint.css',
			'./styles/playground-action-review.css',
			'./styles/gallery-preview.css',
			'./styles/console-controls.css',
			'./styles/lab.css',
			'./styles/playground-card-refactor.css',
			'./styles/chat.css',
			'./styles/resize-editor.css',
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

	it('keeps Lab on shared UI primitives instead of redefining base controls', () => {
		expect(labStyles).not.toMatch(/\.pet-lab-hero\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-grid\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-panel\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-button\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-button--primary\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-field\s+(?:input|textarea)\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-field\s+(?:input|textarea):focus\b/);

		const forbiddenBaseShellDeclarations = [
			/\.pet-lab-panel\s*\{[^}]*\bborder\s*:/,
			/\.pet-lab-panel\s*\{[^}]*\bbackground\s*:/,
			/\.pet-lab-panel\s*\{[^}]*\bborder-radius\s*:/,
			/\.pet-lab-task\s*\{[^}]*\bborder\s*:/,
			/\.pet-lab-task\s*\{[^}]*\bbackground\s*:/,
			/\.pet-lab-package-review\s*\{[^}]*\bborder\s*:/,
			/\.pet-lab-package-review\s*\{[^}]*\bbackground\s*:/,
		];

		for (const declaration of forbiddenBaseShellDeclarations) {
			expect(labStyles).not.toMatch(declaration);
		}
	});

	it('lets large action authoring stages show runtime motion without clipping', () => {
		expect(actionEditorStyles).toMatch(
			/\.pet-action-editor-action-card__runtime-preview-stage\.pet-stage\[data-console-pet-stage-variant="authoring-main"\]\s*\{[^}]*\boverflow:\s*visible;/,
		);
	});
});
