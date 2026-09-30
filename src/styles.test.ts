import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	actionEditorStyles,
	labStyles,
	stylesEntrypoint,
} from './styles-contract-test-helper';

const tokensStyles = readFileSync(new URL('./styles/tokens.css', import.meta.url), 'utf8');

// 语义 token：共享 UI 的最小主题契约，只允许在 tokens.css 的 :root 中定义。
const SEMANTIC_TOKEN_KEYS = [
	'--pet-ui-surface-chrome',
	'--pet-ui-surface-scene',
	'--pet-ui-surface-raised',
	'--pet-ui-surface-hover',
	'--pet-ui-surface-inset',
	'--pet-ui-content-primary',
	'--pet-ui-content-secondary',
	'--pet-ui-content-low',
	'--pet-ui-content-disabled',
	'--pet-ui-action-primary',
	'--pet-ui-action-primary-hover',
	'--pet-ui-action-quiet-hover',
	'--pet-ui-action-quiet-hover-border',
	'--pet-ui-action-selected-bg',
	'--pet-ui-action-selected-text',
	'--pet-ui-on-action',
	'--pet-ui-status-danger',
	'--pet-ui-status-danger-hover',
	'--pet-ui-status-danger-soft',
	'--pet-ui-status-danger-border',
	'--pet-ui-status-danger-border-strong',
	'--pet-ui-status-success',
	'--pet-ui-status-warning',
	'--pet-ui-scrim',
	'--pet-ui-scrim-strong',
	'--pet-ui-focus-ring',
	'--pet-ui-focus-outline',
] as const;

// 语义层依赖的基础色卡 key：缺失即破坏主题契约。
const REQUIRED_BASE_TOKEN_KEYS = [
	'--pet-ui-bg',
	'--pet-ui-sidebar-bg',
	'--pet-ui-surface',
	'--pet-ui-surface-strong',
	'--pet-ui-surface-soft',
	'--pet-ui-border',
	'--pet-ui-border-strong',
	'--pet-ui-text',
	'--pet-ui-text-muted',
	'--pet-ui-text-subtle',
	'--pet-ui-accent',
	'--pet-ui-accent-hover',
	'--pet-ui-danger',
	'--pet-ui-danger-hover',
	'--pet-ui-danger-soft',
	'--pet-ui-danger-border',
	'--pet-ui-danger-border-strong',
] as const;

function collectTokenDeclarationCounts(source: string): Map<string, number> {
	const counts = new Map<string, number>();
	const declarationPattern = /^\s*(--pet-ui-[a-z0-9-]+)\s*:/gm;
	let match: RegExpExecArray | null;

	while ((match = declarationPattern.exec(source)) !== null) {
		const key = match[1] ?? '';
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}

	return counts;
}

function getTokenDeclaration(key: string): string {
	const match = tokensStyles.match(new RegExp(`^\\s*${key}\\s*:\\s*([^;]+);`, 'm'));

	expect(match, `Expected ${key} declaration in tokens.css`).not.toBeNull();

	return (match?.[1] ?? '').trim();
}

function readOtherStylesheets(): { name: string; content: string }[] {
	const stylesDirectory = new URL('./styles/', import.meta.url);

	return [
		{ name: 'src/styles.css', content: readFileSync(new URL('./styles.css', import.meta.url), 'utf8') },
		...readdirSync(stylesDirectory)
			.filter((fileName) => fileName.endsWith('.css') && fileName !== 'tokens.css')
			.map((fileName) => ({
				name: `src/styles/${fileName}`,
				content: readFileSync(new URL(`./styles/${fileName}`, import.meta.url), 'utf8'),
			})),
	];
}

describe('styles entrypoint contract', () => {
	it('loads shared UI layers before view styles and responsive overrides', () => {
		const importOrder = [
			'./styles/base.css',
			'./styles/tokens.css',
			'./styles/app-shell.css',
			'./styles/ui-primitives.css',
			'./styles/ui-primitive-adapters.css',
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
			'./styles/gallery-preview.css',
			'./styles/console-controls.css',
			'./styles/lab.css',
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

describe('semantic token contract', () => {
	it('declares every tokens.css key at most once', () => {
		const duplicatedKeys = [...collectTokenDeclarationCounts(tokensStyles).entries()]
			.filter(([, count]) => count > 1)
			.map(([key]) => key);

		expect(duplicatedKeys).toEqual([]);
	});

	it('keeps the required base palette and semantic theme keys complete', () => {
		const declaredKeys = collectTokenDeclarationCounts(tokensStyles);

		for (const key of REQUIRED_BASE_TOKEN_KEYS) {
			expect(declaredKeys.has(key), `tokens.css is missing base key ${key}`).toBe(true);
		}

		for (const key of SEMANTIC_TOKEN_KEYS) {
			expect(declaredKeys.has(key), `tokens.css is missing semantic key ${key}`).toBe(true);
		}
	});

	it('defines the semantic token layer only in tokens.css', () => {
		for (const sheet of readOtherStylesheets()) {
			for (const key of SEMANTIC_TOKEN_KEYS) {
				expect(
					sheet.content,
					`${sheet.name} must not define semantic token ${key}`,
				).not.toMatch(new RegExp(`${key}\\s*:`));
			}
		}
	});

	it('keeps the semantic layer free of page alias dependencies', () => {
		for (const key of SEMANTIC_TOKEN_KEYS) {
			expect(getTokenDeclaration(key)).not.toMatch(/--pet-(console|chat|lab)-/);
		}
	});

	it('derives accent and danger transparency from their base tokens', () => {
		expect(getTokenDeclaration('--pet-ui-focus-ring')).toMatch(/color-mix\(in srgb, var\(--pet-ui-accent\)\s+10%,\s*transparent\)/);
		expect(getTokenDeclaration('--pet-ui-focus-outline')).toMatch(/var\(--pet-ui-accent\)/);
		expect(getTokenDeclaration('--pet-ui-action-selected-bg')).toMatch(/color-mix\(in srgb, var\(--pet-ui-accent\)/);
		expect(getTokenDeclaration('--pet-ui-action-primary')).toBe('var(--pet-ui-accent)');
		expect(getTokenDeclaration('--pet-ui-on-action')).toBe('#ffffff');

		for (const key of ['--pet-ui-danger-soft', '--pet-ui-danger-border', '--pet-ui-danger-border-strong'] as const) {
			expect(getTokenDeclaration(key)).toMatch(/color-mix\(in srgb, var\(--pet-ui-danger\)/);
		}

		for (const key of [
			'--pet-ui-status-danger',
			'--pet-ui-status-danger-hover',
			'--pet-ui-status-danger-soft',
			'--pet-ui-status-danger-border',
			'--pet-ui-status-danger-border-strong',
		] as const) {
			expect(getTokenDeclaration(key)).toMatch(/var\(--pet-ui-danger/);
		}
	});
});
