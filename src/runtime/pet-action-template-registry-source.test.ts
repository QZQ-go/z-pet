import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getBuiltInPetActionTemplateEntries } from './pet-action-template-registry';
import { PET_ACTION_TEMPLATE_PRE_MIGRATION_FIXTURE } from './pet-action-template-registry-migration-fixture';

describe('action template registry source boundary', () => {
	it('preserves the frozen pre-migration builtin registry baseline', () => {
		const entries = getBuiltInPetActionTemplateEntries();
		expect(entries).toHaveLength(16);
		expect(PET_ACTION_TEMPLATE_PRE_MIGRATION_FIXTURE).toHaveLength(16);
		expect(entries.filter((entry) => entry.runtimeRegistered)).toHaveLength(11);
		expect(entries.filter((entry) => !entry.runtimeRegistered && !entry.isFallbackAnchor)).toHaveLength(4);
		expect(entries.filter((entry) => entry.isFallbackAnchor)).toHaveLength(1);
		for (const expected of PET_ACTION_TEMPLATE_PRE_MIGRATION_FIXTURE) {
			const entry = entries.find((candidate) => candidate.definition.id === expected.id);
			expect(entry).toBeDefined();
			if (!entry) continue;
			expect({
				id: entry.definition.id,
				label: entry.definition.display.label,
				englishName: entry.definition.display.englishName,
				baseSlot: entry.definition.baseSlot,
				effectPresets: entry.definition.motion.effectPresets,
				playbackType: entry.definition.motion.playbackType,
				motionCycleMs: entry.definition.motion.motionCycleMs,
				...entry.metadata,
				runtimeRegistered: entry.runtimeRegistered,
				deletable: entry.deletable,
				isFallbackAnchor: entry.isFallbackAnchor,
			}).toMatchObject(expected);
		}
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
