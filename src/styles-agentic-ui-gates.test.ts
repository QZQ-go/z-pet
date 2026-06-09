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
	readTarget('real-lab-css', './styles/lab.css'),
];

const TS_TARGETS: SourceTarget[] = [
	readTarget('playground-lab-blueprint-ts', './playground/pet-playground-lab-blueprint-demo.ts'),
	readTarget('playground-workspace-blueprint-ts', './playground/pet-playground-workspace-blueprint-demo.ts'),
	readTarget('playground-console-blueprint-ts', './playground/pet-playground-console-blueprint-demo.ts'),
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

function collectLargeRegularRadiusHits(target: SourceTarget): GateHit[] {
	return collectDeclarationNumberHits(target, 'border-radius', 12)
		.filter((hit) => !/:\s*999px\b/.test(hit.snippet));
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
		description: 'Tool surfaces should avoid 28px+ title typography unless explicitly exempted.',
		test: (target) => collectDeclarationNumberHits(target, 'font-size', 28),
	},
	{
		id: 'loose-tool-spacing',
		description: 'Tool surfaces should avoid 18px+ gaps and 24px+ padding in main chrome.',
		test: (target) => [
			...collectDeclarationNumberHits(target, 'gap', 18),
			...collectDeclarationNumberHits(target, 'padding', 24),
		],
	},
	{
		id: 'large-radius',
		description: 'Tool surfaces should avoid 12px+ regular panel radius before an explicit quiet-pass exemption.',
		test: collectLargeRegularRadiusHits,
	},
	{
		id: 'decorative-background',
		description: 'Tool surfaces should avoid decorative radial backgrounds.',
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
			const rule = rules.find((candidate) => candidate.id === entry.ruleId);
			const target = [...CSS_TARGETS, ...TS_TARGETS].find((candidate) => candidate.id === entry.targetId);

			expect(rule, `Missing rule for allowlist ${entry.ruleId}:${entry.targetId}`).toBeDefined();
			expect(target, `Missing target for allowlist ${entry.ruleId}:${entry.targetId}`).toBeDefined();
			expect(
				rule && target ? rule.test(target) : [],
				`Allowlist ${entry.ruleId}:${entry.targetId} no longer has hits and should be removed`,
			).not.toHaveLength(0);
		}
	});

	it('keeps tool CSS within the UI Agent Contract budgets or an explicit allowlist', () => {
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
});
