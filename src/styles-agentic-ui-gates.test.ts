import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface SourceTarget {
	readonly id: string;
	readonly path: string;
	readonly content: string;
}

interface GateHit {
	readonly id: string;
	readonly line: number;
	readonly snippet: string;
}

interface GateRule {
	readonly id: string;
	readonly description: string;
	readonly test: (target: SourceTarget) => GateHit[];
}

interface AllowlistEntry {
	readonly ruleId: string;
	readonly targetId: string;
	readonly reason: string;
}

const CSS_TARGETS: SourceTarget[] = [
	readTarget('playground-lab-blueprint-css', './styles/playground-lab-blueprint.css'),
	readTarget('playground-workspace-blueprint-css', './styles/playground-workspace-blueprint.css'),
	readTarget('playground-console-blueprint-css', './styles/playground-console-blueprint.css'),
];

const REAL_CONSOLE_CSS_TARGETS: SourceTarget[] = [
	readTarget('console-app-shell-css', './styles/app-shell.css'),
	readTarget('console-shell-css', './styles/console.css'),
	readTarget('console-ai-settings-css', './styles/console-ai-settings.css'),
	readTarget('console-assets-gallery-css', './styles/console-assets-gallery.css'),
	readTarget('console-divider-css', './styles/console-divider.css'),
	readTarget('console-suite-css', './styles/console-suite.css'),
	readTarget('console-traits-css', './styles/console-traits.css'),
	readTarget('console-responsive-css', './styles/console-responsive.css'),
	readTarget('responsive-css', './styles/responsive.css'),
];

const TS_TARGETS: SourceTarget[] = [
	readTarget('playground-lab-blueprint-ts', './playground/pet-playground-lab-blueprint-demo.ts'),
	readTarget('playground-workspace-blueprint-ts', './playground/pet-playground-workspace-blueprint-demo.ts'),
	readTarget('playground-console-blueprint-ts', './playground/pet-playground-console-blueprint-demo.ts'),
];

const REAL_CONSOLE_TS_TARGETS: SourceTarget[] = [
	readTarget('console-app-rendering-ts', './console/app-rendering.ts'),
	readTarget('console-panels-ts', './console/panels.ts'),
	readTarget('console-persona-ts', './console/persona.ts'),
	readTarget('console-ai-settings-ts', './console/ai-settings.ts'),
	readTarget('console-ai-settings-configuration-card-ts', './console/ai-settings-configuration-card.ts'),
	readTarget('console-ai-settings-diagnostics-ts', './console/ai-settings-diagnostics.ts'),
	readTarget('console-ai-settings-form-dialog-ts', './console/ai-settings-form-dialog.ts'),
	readTarget('console-suite-panel-ts', './console/suite-panel.ts'),
	readTarget('console-action-editor-action-card-list-ts', './console/action-editor-action-card-list.ts'),
	readTarget('console-action-editor-material-pool-ts', './console/action-editor-material-pool.ts'),
	readTarget('console-action-editor-custom-group-form-ts', './console/action-editor-custom-group-form.ts'),
	readTarget('console-gallery-panel-ts', './console/gallery-panel.ts'),
];

const ALLOWLIST: AllowlistEntry[] = [
	{
		ruleId: 'large-radius',
		targetId: 'playground-console-blueprint-css',
		reason: 'Wave 5 will harden console blueprint after the detector baseline.',
	},
	{
		ruleId: 'decorative-background',
		targetId: 'playground-console-blueprint-css',
		reason: 'Wave 5 will remove decorative backgrounds from console blueprint hardening.',
	},
	{
		ruleId: 'loose-tool-spacing',
		targetId: 'console-app-shell-css',
		reason: 'Wave 3 records existing chat shell values while the real console shell contract is added.',
	},
	{
		ruleId: 'large-radius',
		targetId: 'console-app-shell-css',
		reason: 'Wave 3 keeps existing chat companion stage floor radius outside console migration scope.',
	},
	{
		ruleId: 'decorative-background',
		targetId: 'console-app-shell-css',
		reason: 'Wave 3 keeps existing chat companion stage decorative backgrounds outside console migration scope.',
	},
	{
		ruleId: 'loose-tool-spacing',
		targetId: 'console-shell-css',
		reason: 'Wave 4 will tighten remaining legacy console panel gaps after the shell scaffold lands.',
	},
	{
		ruleId: 'large-radius',
		targetId: 'console-shell-css',
		reason: 'Wave 4 will replace legacy summary card radius with workspace rows where appropriate.',
	},
	{
		ruleId: 'showcase-intro',
		targetId: 'console-shell-css',
		reason: 'Wave 3 keeps the wide sidebar intro styles while compact nav hides them in narrow windows.',
	},
	{
		ruleId: 'loose-tool-spacing',
		targetId: 'console-ai-settings-css',
		reason: 'Wave 5 will migrate AI settings from card stack form density to provider workspace rows.',
	},
	{
		ruleId: 'large-radius',
		targetId: 'console-ai-settings-css',
		reason: 'Wave 5 will tighten AI settings regular panel radius during provider workspace migration.',
	},
	{
		ruleId: 'large-radius',
		targetId: 'console-assets-gallery-css',
		reason: 'Wave 6 will migrate gallery from legacy card surfaces to asset library workspace rows.',
	},
	{
		ruleId: 'decorative-background',
		targetId: 'console-assets-gallery-css',
		reason: 'Wave 6 will remove gallery decorative radial backgrounds during asset library migration.',
	},
	{
		ruleId: 'large-radius',
		targetId: 'console-divider-css',
		reason: 'Wave 6 keeps divider legacy diagnostics styling until advanced diagnostics migration.',
	},
	{
		ruleId: 'decorative-background',
		targetId: 'console-divider-css',
		reason: 'Wave 6 keeps divider legacy decorative preview treatment until diagnostics migration.',
	},
	{
		ruleId: 'loose-tool-spacing',
		targetId: 'console-suite-css',
		reason: 'Wave 6 will tighten suite resource library spacing during suite workspace migration.',
	},
	{
		ruleId: 'large-radius',
		targetId: 'console-suite-css',
		reason: 'Wave 6 will tighten suite resource library radius during suite workspace migration.',
	},
	{
		ruleId: 'loose-tool-spacing',
		targetId: 'console-traits-css',
		reason: 'Wave 4 will tighten traits preview and inspector spacing during object detail migration.',
	},
	{
		ruleId: 'large-radius',
		targetId: 'console-traits-css',
		reason: 'Wave 4 will tighten traits preview and inspector radius during object detail migration.',
	},
	{
		ruleId: 'showcase-intro',
		targetId: 'console-panels-ts',
		reason: 'Wave 3 keeps the wide sidebar intro while compact nav hides it in narrow windows.',
	},
];

function readTarget(id: string, relativePath: string): SourceTarget {
	return {
		id,
		path: relativePath,
		content: readFileSync(new URL(relativePath, import.meta.url), 'utf8'),
	};
}

function lineNumberForIndex(source: string, index: number): number {
	return source.slice(0, index).split('\n').length;
}

function collectRegexHits(target: SourceTarget, pattern: RegExp): GateHit[] {
	const hits: GateHit[] = [];
	let match: RegExpExecArray | null;

	while ((match = pattern.exec(target.content)) !== null) {
		hits.push({
			id: target.id,
			line: lineNumberForIndex(target.content, match.index),
			snippet: (match[0] ?? '').trim(),
		});
	}

	return hits;
}

function collectDeclarationNumberHits(
	target: SourceTarget,
	declaration: string,
	threshold: number,
): GateHit[] {
	const pattern = new RegExp(`${declaration}:\\s*([0-9]+(?:\\.[0-9]+)?)px\\b`, 'g');

	return collectRegexHits(target, pattern)
		.filter((hit) => {
			const value = Number(hit.snippet.match(/:\s*([0-9]+(?:\.[0-9]+)?)px/)?.[1] ?? 0);
			return value >= threshold;
		});
}

function collectCardInCardHits(target: SourceTarget): GateHit[] {
	const hits = collectRegexHits(target, /pet-ui-surface-card[^`]*?(?:__card|__panel|__summary|pet-ui-surface-card)/g);

	return hits.filter((hit) => !hit.snippet.includes('pet-lab-blueprint__review-summary'));
}

function isAllowed(ruleId: string, targetId: string): boolean {
	return ALLOWLIST.some((entry) => entry.ruleId === ruleId && entry.targetId === targetId);
}

function formatHits(rule: GateRule, hits: GateHit[]): string {
	return [
		`${rule.id}: ${rule.description}`,
		...hits.map((hit) => `- ${hit.id}:${hit.line} ${hit.snippet}`),
	].join('\n');
}

const CSS_RULES: GateRule[] = [
	{
		id: 'large-tool-title',
		description: 'Blueprint tool surfaces should avoid 28px+ title typography unless explicitly exempted.',
		test: (target) => collectDeclarationNumberHits(target, 'font-size', 28),
	},
	{
		id: 'loose-tool-spacing',
		description: 'Blueprint tool surfaces should avoid 18px+ gaps and 24px+ padding in main chrome.',
		test: (target) => [
			...collectDeclarationNumberHits(target, 'gap', 18),
			...collectDeclarationNumberHits(target, 'padding', 24),
		],
	},
	{
		id: 'large-radius',
		description: 'Blueprint tool surfaces should avoid 12px+ regular panel radius before an explicit quiet-pass exemption.',
		test: (target) => collectDeclarationNumberHits(target, 'border-radius', 12),
	},
	{
		id: 'decorative-background',
		description: 'Blueprint tool surfaces should avoid decorative radial backgrounds.',
		test: (target) => collectRegexHits(target, /radial-gradient\([^;]+;/g),
	},
	{
		id: 'showcase-intro',
		description: 'Blueprint styles should avoid showcase intro shells.',
		test: (target) => collectRegexHits(target, /__intro\b/g),
	},
];

const TS_RULES: GateRule[] = [
	{
		id: 'showcase-intro',
		description: 'Blueprint markup should avoid showcase intro copy and multi-window presentation wrappers.',
		test: (target) => collectRegexHits(target, /__intro\b|__stack\b|Conversation \/ Settings Workspace/g),
	},
	{
		id: 'card-in-card',
		description: 'Blueprint markup should avoid pet-ui-surface-card wrapping card/panel/summary shells.',
		test: collectCardInCardHits,
	},
];

describe('agentic UI blueprint gates', () => {
	it('documents every active gate allowlist entry with a Wave reason', () => {
		for (const entry of ALLOWLIST) {
			expect(
				entry.reason,
				`${entry.ruleId}:${entry.targetId} must explain the cleanup wave`,
			).toMatch(/Wave \d+/);
		}
	});

	it('keeps allowlist entries tied to an active detector hit', () => {
		for (const entry of ALLOWLIST) {
			const rules = [...CSS_RULES, ...TS_RULES];
			const targets = [
				...CSS_TARGETS,
				...REAL_CONSOLE_CSS_TARGETS,
				...TS_TARGETS,
				...REAL_CONSOLE_TS_TARGETS,
			];
			const rule = rules.find((candidate) => candidate.id === entry.ruleId);
			const target = targets.find((candidate) => candidate.id === entry.targetId);

			expect(rule, `Missing rule for allowlist ${entry.ruleId}:${entry.targetId}`).toBeDefined();
			expect(target, `Missing target for allowlist ${entry.ruleId}:${entry.targetId}`).toBeDefined();
			expect(
				rule && target ? rule.test(target) : [],
				`Allowlist ${entry.ruleId}:${entry.targetId} no longer has hits and should be removed`,
			).not.toHaveLength(0);
		}
	});

	it('keeps blueprint CSS within the UI Agent Contract budgets or an explicit allowlist', () => {
		for (const rule of CSS_RULES) {
			const unapprovedHits = CSS_TARGETS.flatMap((target) => (
				isAllowed(rule.id, target.id) ? [] : rule.test(target)
			));

			expect(unapprovedHits, formatHits(rule, unapprovedHits)).toHaveLength(0);
		}
	});

	it('keeps blueprint markup from drifting into showcase and card-in-card patterns', () => {
		for (const rule of TS_RULES) {
			const unapprovedHits = TS_TARGETS.flatMap((target) => (
				isAllowed(rule.id, target.id) ? [] : rule.test(target)
			));

			expect(unapprovedHits, formatHits(rule, unapprovedHits)).toHaveLength(0);
		}
	});

	it('keeps real console framework anchors and compact navigation wired into markup and CSS', () => {
		const appRendering = REAL_CONSOLE_TS_TARGETS.find((target) => target.id === 'console-app-rendering-ts')?.content ?? '';
		const panels = REAL_CONSOLE_TS_TARGETS.find((target) => target.id === 'console-panels-ts')?.content ?? '';
		const consoleCss = REAL_CONSOLE_CSS_TARGETS.find((target) => target.id === 'console-shell-css')?.content ?? '';
		const appShellCss = REAL_CONSOLE_CSS_TARGETS.find((target) => target.id === 'console-app-shell-css')?.content ?? '';
		const responsiveCss = REAL_CONSOLE_CSS_TARGETS.find((target) => target.id === 'responsive-css')?.content ?? '';

		expect(appRendering).toContain('data-console-main-scroll');
		expect(appRendering).toContain('data-console-workspace="${sectionMeta.id}"');
		expect(appRendering).toContain('data-console-workspace-header');
		expect(appRendering).toContain('data-console-workspace-status');
		expect(appRendering).toContain('data-console-workspace-body');
		expect(appRendering).toContain('${panelMarkup}');
		expect(panels).toContain('data-console-compact-nav');
		expect(panels).toContain('data-console-compact-nav-item="${section.id}"');
		expect(appShellCss).toMatch(/\.pet-console-main\s*{[\s\S]*?min-width:\s*0;[\s\S]*?overflow:\s*auto;/);
		expect(consoleCss).toMatch(/\.pet-console-workspace\s*{[\s\S]*?min-width:\s*0;/);
		expect(consoleCss).toMatch(/\.pet-console-workspace\s*>\s*\*\s*{[\s\S]*?min-width:\s*0;/);
		expect(consoleCss).toMatch(/\.pet-console-compact-nav__actions\s*{[\s\S]*?overflow-x:\s*auto;/);
		expect(responsiveCss).toMatch(/@media\s*\(max-width:\s*980px\)\s*{[\s\S]*?\.pet-console-sidebar\s*{[\s\S]*?display:\s*none;/);
		expect(responsiveCss).toMatch(/@media\s*\(max-width:\s*980px\)\s*{[\s\S]*?\.pet-console-compact-nav\s*{[\s\S]*?display:\s*flex;/);
	});

	it('keeps real console CSS within UI budgets except documented migration debt', () => {
		for (const rule of CSS_RULES) {
			const unapprovedHits = REAL_CONSOLE_CSS_TARGETS.flatMap((target) => (
				isAllowed(rule.id, target.id) ? [] : rule.test(target)
			));

			expect(unapprovedHits, formatHits(rule, unapprovedHits)).toHaveLength(0);
		}
	});

	it('keeps real console markup from reintroducing overview showcase wrappers or card-in-card drift', () => {
		for (const rule of TS_RULES) {
			const unapprovedHits = REAL_CONSOLE_TS_TARGETS.flatMap((target) => (
				isAllowed(rule.id, target.id) ? [] : rule.test(target)
			));

			expect(unapprovedHits, formatHits(rule, unapprovedHits)).toHaveLength(0);
		}
	});
});
