import { describe, expect, it } from 'vitest';
import {
	createPetActionTemplateRegistry,
	getBuiltInPetActionTemplateDefinitions,
	registerPetActionTemplate,
	resolvePetActionTemplateDeletion,
	resolvePetActionTemplateIdConflict,
	migratePetActionTemplateDefinition,
	sanitizePetActionTemplateDefinitions,
	validatePetActionTemplateDefinition,
} from './pet-action-template-registry';

const userTemplate = {
	schemaVersion: 1,
	id: 'user/cheer',
	display: {
		label: '小小欢呼',
		englishName: 'Tiny cheer',
		description: 'A user authored motion.',
	},
	baseSlot: 'idle',
	motion: {
		effectPresets: ['scale-pulse'],
		playbackType: 'once',
		motionCycleMs: 900,
	},
	notes: 'created in the action editor',
} as const;

describe('pet-action-template-registry', () => {
	it('projects every built-in catalog item into the portable V1 schema', () => {
		const definitions = getBuiltInPetActionTemplateDefinitions();

		expect(definitions.length).toBeGreaterThan(1);
		expect(definitions.find((definition) => definition.id === 'soft-breath')).toMatchObject({
			schemaVersion: 1,
			baseSlot: 'idle',
			motion: {
				playbackType: 'loop',
				motionCycleMs: 2400,
			},
		});
		expect(definitions.every((definition) => definition.schemaVersion === 1)).toBe(true);
	});

	it('only adapts entries that are explicitly runtime registered', () => {
		const registry = createPetActionTemplateRegistry();

		expect(registry.adapt('idle-baseline', 'idle')).toMatchObject({
			ok: false,
			reasonCode: 'not-runtime-registered',
		});
		expect(registry.adapt('soft-breath', 'feedback-shy')).toMatchObject({
			ok: true,
			targetSlot: 'feedback-shy',
		});
	});

	it('validates structure and reuses the runtime motion contract', () => {
		const result = validatePetActionTemplateDefinition(userTemplate);

		expect(result).toMatchObject({ ok: true, valid: true });
		expect(result.issues).toEqual([]);
		expect(result.motionContract).toMatchObject({ ok: true, requiredDurationMs: 900 });
		expect(result.definition).toEqual(userTemplate);
	});

	it('returns structured failures for unknown presets, duplicate presets, and unsafe once motion', () => {
		const result = validatePetActionTemplateDefinition({
			...userTemplate,
			motion: {
				effectPresets: ['soft-opacity-breath', 'soft-opacity-breath'],
				playbackType: 'once',
				motionCycleMs: 1000,
			},
		});

		expect(result.ok).toBe(false);
		expect(result.issues.map((item) => item.code)).toEqual(
			expect.arrayContaining(['duplicate-effect-preset', 'runtime-once-unsafe-preset']),
		);
		expect(result.issues.every((item) => item.path.length > 0)).toBe(true);
	});

	it('migrates the flat catalog shape and sanitizes invalid entries out', () => {
		const migrated = migratePetActionTemplateDefinition({
			id: 'legacy-template',
			label: '旧模板',
			englishName: 'Legacy template',
			description: 'legacy',
			baseSlot: 'idle',
			effectPresets: ['translate-y-bob'],
			playbackType: 'loop',
			durationMs: 780,
			notes: 'legacy shape',
		});

		expect(migrated.ok).toBe(true);
		if (migrated.ok) {
			expect(migrated.migratedFrom).toBe(0);
			expect(migrated.definition.motion.motionCycleMs).toBe(780);
		}

		expect(
			sanitizePetActionTemplateDefinitions([userTemplate, { ...userTemplate, id: '' }]),
		).toEqual([userTemplate]);
		expect(sanitizePetActionTemplateDefinitions([userTemplate, userTemplate])).toEqual([userTemplate]);
	});

	it('supports builtin, user and imported sources through one registry', () => {
		const builtins = createPetActionTemplateRegistry();
		const userResult = registerPetActionTemplate(builtins, { definition: userTemplate, source: 'user' });
		expect(userResult.ok).toBe(true);
		if (!userResult.ok) return;

		const importedResult = registerPetActionTemplate(userResult.registry, {
			definition: { ...userTemplate, id: 'imported/cheer' },
			source: 'imported',
		});
		expect(importedResult.ok).toBe(true);
		if (!importedResult.ok) return;

		expect(importedResult.registry.list({ source: 'builtin' }).length).toBe(builtins.entries.length);
		expect(importedResult.registry.get('user/cheer')?.source).toBe('user');
		expect(importedResult.registry.get('imported/cheer')?.source).toBe('imported');
	});

	it('can hydrate user and imported definitions through the options factory', () => {
		const registry = createPetActionTemplateRegistry({
			userTemplates: [userTemplate],
			importedTemplates: [{ ...userTemplate, id: 'imported/cheer' }],
		});

		expect(registry.get('user/cheer')?.source).toBe('user');
		expect(registry.get('imported/cheer')?.source).toBe('imported');
	});

	it('handles id conflicts deterministically and protects built-ins', () => {
		const registry = createPetActionTemplateRegistry();
		const conflict = registerPetActionTemplate(registry, { definition: userTemplate, source: 'user' });
		expect(conflict.ok).toBe(true);
		if (!conflict.ok) return;

		const rejected = registerPetActionTemplate(conflict.registry, { definition: userTemplate, source: 'user' });
		expect(rejected).toMatchObject({ ok: false, reasonCode: 'id-conflict' });

		const renamed = registerPetActionTemplate(conflict.registry, { definition: userTemplate, source: 'user' }, { conflictStrategy: 'rename' });
		expect(renamed).toMatchObject({ ok: true, renamedFrom: 'user/cheer' });
		if (renamed.ok) expect(renamed.entry.definition.id).toBe('user/cheer-2');

		const builtin = registerPetActionTemplate(registry, {
			definition: { ...userTemplate, id: 'soft-breath' },
			source: 'user',
		}, { conflictStrategy: 'replace' });
		expect(builtin).toMatchObject({ ok: false, reasonCode: 'builtin-id-reserved' });

		expect(resolvePetActionTemplateIdConflict(['a', 'a-2'], 'a', 'rename')).toEqual({
			ok: true,
			id: 'a-3',
			renamedFrom: 'a',
		});
	});

	it('rejects referenced deletion by default and clears references explicitly', () => {
		const registered = registerPetActionTemplate(createPetActionTemplateRegistry(), {
			definition: userTemplate,
			source: 'user',
		});
		expect(registered.ok).toBe(true);
		if (!registered.ok) return;

		const references = ['user/cheer', null, 'other'];
		expect(resolvePetActionTemplateDeletion(registered.registry, 'user/cheer', references)).toMatchObject({
			ok: false,
			reasonCode: 'template-in-use',
			clearedReferenceCount: 0,
		});

		const deleted = resolvePetActionTemplateDeletion(registered.registry, 'user/cheer', references, {
			strategy: 'clear-references',
		});
		expect(deleted).toMatchObject({ ok: true, reasonCode: null, clearedReferenceCount: 1 });
		expect(deleted.references).toEqual([null, null, 'other']);
		expect(deleted.registry.get('user/cheer')).toBeUndefined();
	});
});
