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
	createPetActionTemplateDefinitionFromDraft,
	createPetActionTemplateDefinitionFromCatalog,
	copyPetActionTemplateDefinition,
	clonePetActionTemplateDefinition,
} from './pet-action-template-registry';
import type { PetVisualSlot } from '../asset-store/pet-appearance';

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
				timingPolicy: 'preset',
			},
		});
		expect(definitions.every((definition) => definition.schemaVersion === 1)).toBe(true);
		expect(definitions.every((definition) => definition.motion.timingPolicy === 'preset')).toBe(true);
	});

	it.each(['preset', 'uniform'] as const)('preserves explicit %s timing through validation, migration and copying', (timingPolicy) => {
		const definition = { ...userTemplate, motion: { ...userTemplate.motion, timingPolicy } };
		expect(validatePetActionTemplateDefinition(definition).definition).toEqual(definition);
		expect(migratePetActionTemplateDefinition(definition)).toMatchObject({ ok: true, definition });
		expect(clonePetActionTemplateDefinition(definition)).toEqual(definition);
		expect(copyPetActionTemplateDefinition(definition, {})?.motion.timingPolicy).toBe(timingPolicy);
	});

	it('rejects unknown timing policies without changing definitions that omit the field', () => {
		expect(validatePetActionTemplateDefinition({
			...userTemplate, motion: { ...userTemplate.motion, timingPolicy: 'source-dependent' },
		})).toMatchObject({
			ok: false,
			issues: [expect.objectContaining({ code: 'invalid-timing-policy', path: 'motion.timingPolicy' })],
		});
		expect(copyPetActionTemplateDefinition(userTemplate, {})?.motion).toEqual(userTemplate.motion);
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
			expect(migrated.definition.motion).not.toHaveProperty('timingPolicy');
		}

		expect(
			sanitizePetActionTemplateDefinitions([userTemplate, { ...userTemplate, id: '' }]),
		).toEqual([userTemplate]);
		expect(sanitizePetActionTemplateDefinitions([userTemplate, userTemplate])).toEqual([userTemplate]);
	});

	it('keeps the named legacy catalog adapter equivalent to the flat migration boundary', () => {
		const legacy = {
			id: 'legacy/adapter', label: '旧适配', englishName: 'Legacy adapter', description: 'legacy',
			baseSlot: 'idle' as const, effectPresets: ['translate-y-bob'] as const,
			durationMs: 900, playbackType: 'loop' as const, notes: 'adapter',
		};
		expect(createPetActionTemplateDefinitionFromCatalog(legacy)).toEqual({
			schemaVersion: 1, id: legacy.id,
			display: { label: legacy.label, englishName: legacy.englishName, description: legacy.description },
			baseSlot: legacy.baseSlot,
			motion: { effectPresets: [...legacy.effectPresets], playbackType: legacy.playbackType, motionCycleMs: legacy.durationMs },
			notes: legacy.notes,
		});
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
		expect(importedResult.registry.get('imported/cheer')?.metadata).toMatchObject({
			group: 'work-interruption',
			role: 'action-template',
		});
	});

	it('can hydrate user and imported definitions through the options factory', () => {
		const registry = createPetActionTemplateRegistry({
			userTemplates: [userTemplate],
			importedTemplates: [{ ...userTemplate, id: 'imported/cheer' }],
		});

		expect(registry.get('user/cheer')?.source).toBe('user');
		expect(registry.get('imported/cheer')?.source).toBe('imported');
	});

	it('adapts a user template outside its authored base slot', () => {
		const registry = createPetActionTemplateRegistry({ userTemplates: [userTemplate] });

		expect(registry.adapt('user/cheer', 'working')).toMatchObject({
			ok: true,
			targetSlot: 'working',
		});
	});

	it('uses the same target-slot contract for builtin, user, and imported entries', () => {
		const registry = createPetActionTemplateRegistry({
			userTemplates: [userTemplate],
			importedTemplates: [{ ...userTemplate, id: 'imported/cheer' }],
		});
		for (const id of ['soft-breath', 'user/cheer', 'imported/cheer']) {
			expect(registry.adapt(id, 'free-activity')).toMatchObject({ ok: true, targetSlot: 'free-activity' });
			expect(registry.adapt(id, 'unknown-slot' as PetVisualSlot)).toMatchObject({
				ok: false,
				reasonCode: 'incompatible-target-slot',
				issues: [expect.objectContaining({ code: 'incompatible-target-slot', path: 'targetSlot' })],
			});
		}
	});

	it('keeps invalid definitions diagnosable while excluding them from playable entries', () => {
		const malformed = { ...userTemplate, display: { label: '' } };
		const tooShort = { ...userTemplate, id: 'user/short', motion: { ...userTemplate.motion, motionCycleMs: 700 } };
		const registry = createPetActionTemplateRegistry({ userTemplates: [malformed, tooShort] });

		expect(registry.get(userTemplate.id)).toBeUndefined();
		expect(registry.resolve(userTemplate.id)).toMatchObject({
			ok: false, reasonCode: 'invalid-template',
			issues: [expect.objectContaining({ code: 'invalid-display', path: 'display.label' })],
		});
		expect(registry.adapt('user/short', 'working')).toMatchObject({
			ok: false, reasonCode: 'duration-too-short',
			issues: [expect.objectContaining({ code: 'duration-too-short', requiredDurationMs: 900 })],
		});
		expect(registry.adapt('missing', 'working')).toMatchObject({
			ok: false, reasonCode: 'missing-template',
			issues: [expect.objectContaining({ code: 'missing-template' })],
		});
	});

	it('applies the motion contract minimum to once playback without imposing it on loops', () => {
		const shortLoop = { ...userTemplate, motion: { ...userTemplate.motion, playbackType: 'loop', motionCycleMs: 700 } };
		expect(validatePetActionTemplateDefinition(shortLoop)).toMatchObject({
			ok: true, motionContract: { ok: true, requiredDurationMs: 900 },
		});
		expect(createPetActionTemplateRegistry({ userTemplates: [shortLoop] }).adapt(userTemplate.id, 'working')).toMatchObject({ ok: true });
	});

	it.each([1, 499, 500.5, 60_001, Number.MAX_SAFE_INTEGER])('rejects out-of-range or fractional imported cycle %s', (motionCycleMs) => {
		const invalid = { ...userTemplate, motion: { ...userTemplate.motion, playbackType: 'loop', motionCycleMs } };
		expect(migratePetActionTemplateDefinition(invalid)).toMatchObject({
			ok: false, issues: [expect.objectContaining({ code: 'invalid-motion-cycle', path: 'motion.motionCycleMs' })],
		});
	});

	it('accepts cycle range endpoints and keeps existing builtin cycles inside the range', () => {
		for (const motionCycleMs of [500, 60_000]) {
			expect(validatePetActionTemplateDefinition({ ...userTemplate, motion: { ...userTemplate.motion, playbackType: 'loop', motionCycleMs } }).ok).toBe(true);
		}
		for (const definition of getBuiltInPetActionTemplateDefinitions()) {
			expect(definition.motion.motionCycleMs).toBeGreaterThanOrEqual(500);
			expect(definition.motion.motionCycleMs).toBeLessThanOrEqual(60_000);
		}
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

	it('creates and copies bounded authoring drafts deterministically', () => {
		const created = createPetActionTemplateDefinitionFromDraft({
			id: 'user/cheer-draft',
			label: '欢呼',
			baseSlot: 'idle',
			effectPresets: ['scale-pulse'],
			playbackType: 'once',
			motionCycleMs: 900,
		});
		expect(created).toMatchObject({ id: 'user/cheer-draft', schemaVersion: 1 });
		if (!created) return;
		const copied = copyPetActionTemplateDefinition(created, {
			existingIds: ['user/cheer-draft', 'user/cheer-draft-copy'],
		});
		expect(copied?.id).toBe('user/cheer-draft-copy-2');
	});
});
