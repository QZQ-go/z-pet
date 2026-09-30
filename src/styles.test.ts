import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	actionEditorStyles,
	labStyles,
	stylesEntrypoint,
} from './styles-contract-test-helper';

const tokensStyles = readFileSync(new URL('./styles/tokens.css', import.meta.url), 'utf8');

// 系统尺度 key：只允许出现在 tokens.css 的纯 `:root` 作用域；主题作用域不得重定义尺度。
const SCALE_KEY_PATTERN = /^--pet-ui-(font|space|shell|radius|motion)-/;

// 主题契约的 canonical key 集合：每个主题作用域（当前仅 light；dark 落地后同一集合）
// 都必须完整提供这组 key，出现未登记 key 视为破坏契约。
const THEME_TOKEN_KEYS: readonly string[] = [
	// 基础色卡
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
	// 语义 surface
	'--pet-ui-surface-chrome',
	'--pet-ui-surface-scene',
	'--pet-ui-surface-raised',
	'--pet-ui-surface-hover',
	'--pet-ui-surface-inset',
	// overlay / scrim
	'--pet-ui-overlay-surface',
	'--pet-ui-overlay-border',
	'--pet-ui-dialog-surface',
	'--pet-ui-scrim',
	'--pet-ui-scrim-strong',
	// 语义 content
	'--pet-ui-content-primary',
	'--pet-ui-content-secondary',
	'--pet-ui-content-low',
	'--pet-ui-content-disabled',
	// 语义 action
	'--pet-ui-action-primary',
	'--pet-ui-action-primary-hover',
	'--pet-ui-action-pressed',
	'--pet-ui-action-quiet-hover',
	'--pet-ui-action-quiet-hover-border',
	'--pet-ui-action-selected-bg',
	'--pet-ui-action-selected-text',
	// on-action
	'--pet-ui-on-action',
	// 语义 status
	'--pet-ui-status-danger',
	'--pet-ui-status-danger-hover',
	'--pet-ui-status-danger-soft',
	'--pet-ui-status-danger-border',
	'--pet-ui-status-danger-border-strong',
	'--pet-ui-status-success',
	'--pet-ui-status-warning',
	// 语义 focus
	'--pet-ui-focus-ring',
	'--pet-ui-focus-outline',
	'--pet-ui-focus-field-outline',
	'--pet-ui-focus-quiet-bg',
	'--pet-ui-focus-quiet-ring',
	// 语义 field / state
	'--pet-ui-field-bg',
	'--pet-ui-disabled-opacity',
	// shadow（独立暗色值）
	'--pet-ui-shadow-soft',
	'--pet-ui-shadow-card',
	'--pet-ui-shadow-surface',
	'--pet-ui-shadow-dialog',
	'--pet-ui-shadow-secondary-window',
	'--pet-ui-shadow-toast',
];

interface TokensScope {
	selector: string;
	body: string;
	keys: string[];
	declarations: Map<string, string>;
}

function parseTokensScopes(source: string): TokensScope[] {
	const scopes: TokensScope[] = [];
	const commentFreeSource = source.replace(/\/\*[\s\S]*?\*\//g, '');
	const rulePattern = /(^|\n)([^{}@]+)\{([^{}]*)\}/g;
	let match: RegExpExecArray | null;

	while ((match = rulePattern.exec(commentFreeSource)) !== null) {
		const selector = (match[2] ?? '').trim();
		const body = match[3] ?? '';
		if (!selector || !body.includes('--pet-ui-')) continue;

		const keys: string[] = [];
		const declarations = new Map<string, string>();
		const declarationPattern = /^\s*(--pet-ui-[a-z0-9-]+)\s*:\s*([^;]+);/gm;
		let declaration: RegExpExecArray | null;

		while ((declaration = declarationPattern.exec(body)) !== null) {
			const key = declaration[1] ?? '';
			keys.push(key);
			declarations.set(key, (declaration[2] ?? '').trim());
		}

		scopes.push({ selector, body, keys, declarations });
	}

	return scopes;
}

const tokenScopes = parseTokensScopes(tokensStyles);
const scaleScopes = tokenScopes.filter((scope) => scope.selector === ':root');
const themeScopes = tokenScopes.filter((scope) => scope.selector.includes('[data-pet-theme='));
const lightThemeScope = themeScopes.find((scope) => scope.selector.includes('[data-pet-theme="light"]'));

function getTokenDeclaration(scope: TokensScope, key: string): string {
	const value = scope.declarations.get(key);

	expect(value, `Expected ${key} declaration in tokens.css scope ${scope.selector}`).toBeDefined();

	return value ?? '';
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
	it('splits system scale and theme values into separate scopes', () => {
		expect(scaleScopes, 'tokens.css must declare exactly one plain :root system scale scope').toHaveLength(1);
		expect(themeScopes.length, 'tokens.css must declare at least one theme scope').toBeGreaterThan(0);
		expect(lightThemeScope, 'tokens.css must declare the light theme scope').toBeDefined();

		// 默认（未设置 data-pet-theme）必须解析到 light：light 作用域选择器需包含纯 :root。
		expect(
			lightThemeScope?.selector.split(',').map((part) => part.trim()),
			'light theme scope must also match plain :root so the default theme resolves to light',
		).toContain(':root');

		const scaleScope = scaleScopes[0] as TokensScope;

		for (const key of scaleScope.keys) {
			expect(SCALE_KEY_PATTERN.test(key), `plain :root must only hold system scale keys, found ${key}`).toBe(true);
		}

		for (const scope of themeScopes) {
			for (const key of scope.keys) {
				expect(SCALE_KEY_PATTERN.test(key), `theme scope must not redefine system scale key ${key}`).toBe(false);
			}
		}

		// tokens.css 只声明 token：任何作用域都不填充背景等真实属性。
		for (const scope of tokenScopes) {
			const declarationLines = scope.body
				.replace(/\/\*[\s\S]*?\*\//g, '')
				.split('\n')
				.map((line) => line.trim())
				.filter(Boolean);

			for (const line of declarationLines) {
				expect(
					/^--pet-ui-[a-z0-9-]+\s*:[^;]+;$/.test(line),
					`tokens.css scope ${scope.selector} must only declare tokens, found "${line}"`,
				).toBe(true);
			}
		}
	});

	it('declares every token key at most once per scope', () => {
		for (const scope of tokenScopes) {
			const duplicatedKeys = scope.keys.filter((key, index) => scope.keys.indexOf(key) !== index);

			expect(duplicatedKeys, `scope ${scope.selector} duplicates keys`).toEqual([]);
		}
	});

	it('keeps the canonical theme key set complete and registration closed per theme', () => {
		// 当前仅 light；dark 主题落地后走同一集合检查。
		for (const scope of themeScopes) {
			const declaredKeys = new Set(scope.keys);

			for (const key of THEME_TOKEN_KEYS) {
				expect(declaredKeys.has(key), `theme scope ${scope.selector} is missing canonical key ${key}`).toBe(true);
			}

			for (const key of declaredKeys) {
				expect(THEME_TOKEN_KEYS.includes(key), `theme scope ${scope.selector} declares unregistered key ${key}`).toBe(true);
			}
		}
	});

	it('defines theme tokens only in tokens.css', () => {
		for (const sheet of readOtherStylesheets()) {
			for (const key of THEME_TOKEN_KEYS) {
				expect(
					sheet.content,
					`${sheet.name} must not define theme token ${key}`,
				).not.toMatch(new RegExp(`${key}\\s*:`));
			}
		}
	});

	it('keeps shared tokens free of page alias dependencies', () => {
		for (const scope of tokenScopes) {
			for (const [key, value] of scope.declarations) {
				expect(value, `token ${key} must not reference page aliases`).not.toMatch(/--pet-(console|chat|lab)-/);
			}
		}
	});

	it('derives accent and danger transparency from their base tokens', () => {
		expect(lightThemeScope).toBeDefined();
		const theme = lightThemeScope as TokensScope;

		expect(getTokenDeclaration(theme, '--pet-ui-focus-ring')).toMatch(/color-mix\(in srgb, var\(--pet-ui-accent\)\s+10%,\s*transparent\)/);
		expect(getTokenDeclaration(theme, '--pet-ui-focus-outline')).toMatch(/var\(--pet-ui-accent\)/);
		expect(getTokenDeclaration(theme, '--pet-ui-focus-field-outline')).toMatch(/color-mix\(in srgb, var\(--pet-ui-accent\)\s+72%,\s*white\s+28%\)/);
		expect(getTokenDeclaration(theme, '--pet-ui-action-selected-bg')).toMatch(/color-mix\(in srgb, var\(--pet-ui-accent\)/);
		expect(getTokenDeclaration(theme, '--pet-ui-action-primary')).toBe('var(--pet-ui-accent)');
		expect(getTokenDeclaration(theme, '--pet-ui-action-primary-hover')).toBe('var(--pet-ui-accent-hover)');
		expect(getTokenDeclaration(theme, '--pet-ui-action-pressed')).toBe('var(--pet-ui-accent-hover)');
		expect(getTokenDeclaration(theme, '--pet-ui-status-success')).toBe('var(--pet-ui-accent-hover)');

		for (const key of ['--pet-ui-danger-soft', '--pet-ui-danger-border', '--pet-ui-danger-border-strong'] as const) {
			expect(getTokenDeclaration(theme, key)).toMatch(/color-mix\(in srgb, var\(--pet-ui-danger\)/);
		}

		for (const key of [
			'--pet-ui-status-danger',
			'--pet-ui-status-danger-hover',
			'--pet-ui-status-danger-soft',
			'--pet-ui-status-danger-border',
			'--pet-ui-status-danger-border-strong',
		] as const) {
			expect(getTokenDeclaration(theme, key)).toMatch(/var\(--pet-ui-danger/);
		}
	});

	it('keeps scrim, shadows and on-action as independent dark or fixed values', () => {
		expect(lightThemeScope).toBeDefined();
		const theme = lightThemeScope as TokensScope;

		// scrim 与 shadow 用独立暗色值：dark 下 text 变亮，遮罩和投影不能跟着变亮。
		expect(getTokenDeclaration(theme, '--pet-ui-scrim')).toBe('rgba(29, 29, 31, 0.18)');
		expect(getTokenDeclaration(theme, '--pet-ui-scrim-strong')).toBe('rgba(29, 29, 31, 0.28)');

		for (const key of [
			'--pet-ui-shadow-soft',
			'--pet-ui-shadow-card',
			'--pet-ui-shadow-surface',
			'--pet-ui-shadow-dialog',
			'--pet-ui-shadow-secondary-window',
			'--pet-ui-shadow-toast',
		] as const) {
			const value = getTokenDeclaration(theme, key);
			expect(value, `${key} must be a raw dark shadow`).toMatch(/rgba\(/);
			expect(value, `${key} must not derive from text`).not.toMatch(/var\(--pet-ui-text\)/);
		}

		// on-action 独立白：主操作表面上的文字不随 surface / text 反转。
		expect(getTokenDeclaration(theme, '--pet-ui-on-action')).toBe('#ffffff');
	});
});
