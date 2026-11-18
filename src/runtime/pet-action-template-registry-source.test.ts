import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getBuiltInPetActionTemplateEntries } from './pet-action-template-registry';
import { PET_ACTION_TEMPLATE_PRE_MIGRATION_FIXTURE } from './pet-action-template-registry-migration-fixture';

describe('action template registry source boundary', () => {
	it('preserves the frozen baseline while registering distinct loop templates', () => {
		const entries = getBuiltInPetActionTemplateEntries();
		expect(entries).toHaveLength(14);
		expect(PET_ACTION_TEMPLATE_PRE_MIGRATION_FIXTURE).toHaveLength(12);
		expect(entries.filter((entry) => entry.runtimeRegistered)).toHaveLength(13);
		expect(entries.filter((entry) => !entry.runtimeRegistered)).toEqual([
			expect.objectContaining({
				definition: expect.objectContaining({ id: 'idle-baseline' }),
				isFallbackAnchor: true,
			}),
		]);
		for (const expected of PET_ACTION_TEMPLATE_PRE_MIGRATION_FIXTURE) {
			const entry = entries.find((candidate) => candidate.definition.id === expected.id);
			expect(entry).toBeDefined();
			if (!entry) continue;
			// The fixture freezes definition and lifecycle metadata from before the
			// V1 source switch; runtime registration is a separate, evolving fact
			// asserted by the expected id list below.
			const { runtimeRegistered: _frozenRuntimeRegistered, ...frozenFacts } = expected;
			expect({
				id: entry.definition.id,
				label: entry.definition.display.label,
				englishName: entry.definition.display.englishName,
				baseSlot: entry.definition.baseSlot,
				effectPresets: entry.definition.motion.effectPresets,
				playbackType: entry.definition.motion.playbackType,
				motionCycleMs: entry.definition.motion.motionCycleMs,
				role: entry.metadata?.role,
				group: entry.metadata?.group,
				requiresNewArt: entry.metadata?.requiresNewArt,
				deletable: entry.deletable,
				isFallbackAnchor: entry.isFallbackAnchor,
			}).toMatchObject(frozenFacts);
		}
		expect(
			entries
				.filter((entry) => entry.runtimeRegistered)
				.map((entry) => entry.definition.id)
				.sort(),
		).toEqual([
			'expression-angry-pop', 'expression-pop', 'expression-singing-pop',
			'happy-sway', 'loading-sway', 'notice-loop', 'shy-hide',
			'sleepy-float', 'slow-blink', 'smug-tilt', 'soft-breath',
			'thinking-tilt', 'tiny-wave',
		]);
		expect(entries.find((entry) => entry.definition.id === 'happy-sway')).toMatchObject({
			definition: {
				id: 'happy-sway',
				display: { label: '快乐摇摆' },
				baseSlot: 'feedback-head-pat',
				motion: { effectPresets: ['peek-hide-reveal', 'micro-tilt'], playbackType: 'loop', timingPolicy: 'preset' },
			},
			runtimeRegistered: true,
			isFallbackAnchor: false,
		});
		expect(entries.find((entry) => entry.definition.id === 'notice-loop')).toMatchObject({
			definition: {
				id: 'notice-loop',
				display: { label: '轻快回应' },
				baseSlot: 'feedback-head-pat',
				motion: { effectPresets: ['alert-pop', 'translate-y-bob'], playbackType: 'loop', timingPolicy: 'preset' },
			},
			runtimeRegistered: true,
			isFallbackAnchor: false,
		});
		expect(entries.find((entry) => entry.definition.id === 'expression-singing-pop')).toMatchObject({
			definition: {
				display: { label: '探头显现', englishName: 'peek out' },
				motion: { effectPresets: ['scale-pulse', 'micro-tilt'], playbackType: 'once' },
			},
			runtimeRegistered: true,
		});
		expect(entries.find((entry) => entry.definition.id === 'double-take')).toBeUndefined();
		expect(entries.find((entry) => entry.definition.id === 'notice-pop')).toBeUndefined();
		expect(entries.find((entry) => entry.definition.id === 'expression-crying-pop')).toBeUndefined();
		expect(entries.find((entry) => entry.definition.id === 'expression-pop')).toMatchObject({
			definition: {
				display: {
					label: '弹起回落',
					englishName: 'pop and settle',
					description: '放大并向上弹起，再轻轻回弹，恢复原位。',
				},
				motion: { effectPresets: ['alert-pop', 'scale-pulse'], playbackType: 'once', motionCycleMs: 1200 },
			},
			runtimeRegistered: true,
		});
	});

	it('keeps the registry implementation independent from the legacy catalog', () => {
		const source = readFileSync(resolve(__dirname, 'pet-action-template-registry.ts'), 'utf8');
		expect(source).not.toMatch(/pet-action-template-catalog/);
		expect(source).toMatch(/pet-action-template-builtin/);
	});

	it('keeps legacy catalog imports out of production TypeScript', () => {
		const sourceRoot = resolve(__dirname, '..');
		const files: string[] = [];
		const visit = (directory: string): void => {
			for (const entry of readdirSync(directory, { withFileTypes: true })) {
				const path = resolve(directory, entry.name);
				if (entry.isDirectory()) visit(path);
				else if (entry.isFile() && path.endsWith('.ts') && !path.endsWith('.test.ts')) files.push(path);
			}
		};
		visit(sourceRoot);

		const legacyImports = files.flatMap((path) => {
			if (path.endsWith('/runtime/pet-action-template-catalog.ts')) return [];
			const contents = readFileSync(path, 'utf8');
			return /(?:from|import\s*\()\s*["'][^"']*pet-action-template-catalog(?:\.ts)?["']/.test(contents)
				? [path]
				: [];
		});
		expect(legacyImports).toEqual([]);
	});
});
