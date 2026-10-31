import { describe, expect, it } from 'vitest';
import {
	assemblePetSkillMetadataSection,
	assemblePetSkillInvocationSection,
	findPetSkillInvocationTokens,
	resolvePetSkillInvocation,
} from './pet-skill-chat-assembly';
import { PET_SKILL_LIMITS, type PetChatSkillsSnapshot, type PetChatSkillSnapshotSkill } from './pet-skill-contract';

function skill(overrides: Partial<PetChatSkillSnapshotSkill> = {}): PetChatSkillSnapshotSkill {
	return {
		skillId: 'import/banana-image-gen',
		name: 'banana-image-gen',
		description: 'Generate images through the local platform.',
		fingerprint: 'a'.repeat(64),
		body: 'Workflow steps for banana generation.',
		bodyTruncated: false,
		...overrides,
	};
}

function snapshot(skills: PetChatSkillSnapshotSkill[]): PetChatSkillsSnapshot {
	return { format: 'z-pet-skills-chat-snapshot', version: 1, skills };
}

/**
 * Mirrors the measured local discovery scale (2026-10-23): 39 ready external
 * Skills in source (alphabetical) order, descriptions between 1 and 845
 * characters with a median of 273. Only the workflows under test are named;
 * the rest stand in for the creative and tooling clusters that already filled
 * every index slot when the row cap was 8.
 */
const MEASURED_SCALE_SOURCE_ORDER = [
	'jmcomic-download',
	'magnet-debrid',
	'nas',
	'server-ops',
	'qzq-mail-api',
];
const MEASURED_SCALE_DESCRIPTION_CHARS = [845, 273, 60, 420, 150, 90, 300, 115];

function measuredScaleSample(): PetChatSkillSnapshotSkill[] {
	return Array.from({ length: 39 }, (_unused, index) => {
		// Named workflows sit late in the alphabet, where the old row cap cut
		// the index off before the model could see them.
		const named = MEASURED_SCALE_SOURCE_ORDER[index - 24];
		const name = named ?? `workflow-${String(index + 1).padStart(2, '0')}`;
		const target = MEASURED_SCALE_DESCRIPTION_CHARS[index % MEASURED_SCALE_DESCRIPTION_CHARS.length];
		return skill({
			skillId: `global:agents/${name}`,
			name,
			description: `${name} workflow. `.padEnd(target, '.'),
		});
	});
}

describe('assemblePetSkillMetadataSection', () => {
	it('lists all visible skills inside the declared boundaries', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'global:agents/x', name: 'x', description: 'Auto skill.' }),
			skill(),
		]));
		expect(assembly).toBeDefined();
		expect(assembly!.systemPromptSection).toContain('BEGIN Z-PET SKILL INDEX');
		expect(assembly!.systemPromptSection).toContain('- x: Auto skill.');
		expect(assembly!.systemPromptSection).toContain('banana-image-gen');
		expect(assembly!.trace.skillCount).toBe(2);
		expect(assembly!.trace.truncatedCount).toBe(0);
	});

	it('routes a project question through on-demand tools without injecting the guide body', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'builtin/zpet-guide', name: 'zpet-guide',
				description: 'Explain missing skills and local data.', body: 'Private guide body sentinel.' }),
		]));
		expect(assembly!.systemPromptSection).toContain('- zpet-guide: Explain missing skills and local data.');
		expect(assembly!.systemPromptSection).toContain('skills_list');
		expect(assembly!.systemPromptSection).toContain('skills_load');
		expect(assembly!.systemPromptSection).toContain('An explicit $name request also loads a guide.');
		expect(assembly!.systemPromptSection).not.toContain('Private guide body sentinel.');
	});

	it('returns undefined without visible skills', () => {
		expect(assemblePetSkillMetadataSection(snapshot([]))).toBeUndefined();
	});

	it('caps the listed skills and reports the overflow', () => {
		const skills = Array.from({ length: PET_SKILL_LIMITS.metadataMaxSkills + 3 }, (_unused, index) =>
			skill({ skillId: `import/s${index}`, name: `s${index}` }));
		const assembly = assemblePetSkillMetadataSection(snapshot(skills));
		expect(assembly!.trace.skillCount).toBe(PET_SKILL_LIMITS.metadataMaxSkills + 3);
		expect(assembly!.trace.truncatedCount).toBe(3);
		expect(assembly!.systemPromptSection.match(/^- s\d+:/gmu)).toHaveLength(PET_SKILL_LIMITS.metadataMaxSkills);
	});

	it('compresses each index line to the per-skill description budget', () => {
		const description = 'd'.repeat(PET_SKILL_LIMITS.metadataDescriptionMaxChars + 500);
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'import/long-description', name: 'long-description', description }),
		]));
		expect(assembly!.systemPromptSection).toContain(
			`- long-description: ${'d'.repeat(PET_SKILL_LIMITS.metadataDescriptionMaxChars)}`,
		);
		// The stored metadata budget is a separate, larger boundary.
		expect(PET_SKILL_LIMITS.descriptionMaxLength).toBeGreaterThan(PET_SKILL_LIMITS.metadataDescriptionMaxChars);
	});

	it('keeps a workflow with an empty description listed instead of skipping it', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot([
			skill({ skillId: 'import/silent', name: 'silent', description: '' }),
			skill({ skillId: 'import/next', name: 'next', description: 'Next workflow.' }),
		]));
		expect(assembly!.systemPromptSection).toContain('- silent: \n');
		expect(assembly!.systemPromptSection).toContain('- next: Next workflow.');
	});

	it('routes daily and operations workflows into the unchanged character budget at the measured scale', () => {
		const assembly = assemblePetSkillMetadataSection(snapshot(measuredScaleSample()));
		const listed = assembly!.systemPromptSection.match(/^- [^:]+:/gmu) ?? [];
		// The old 8-row cap exposed only the alphabetically-first cluster.
		expect(listed.length).toBeGreaterThan(8);
		expect(assembly!.trace.skillCount).toBe(39);
		expect(assembly!.trace.truncatedCount).toBe(39 - listed.length);
		expect(assembly!.trace.injectedChars).toBeLessThanOrEqual(PET_SKILL_LIMITS.metadataMaxChars);
		for (const name of MEASURED_SCALE_SOURCE_ORDER) {
			expect(assembly!.systemPromptSection).toContain(`- ${name}: `);
		}
	});

	it('stops at the character budget when every description fills its own', () => {
		const skills = Array.from({ length: PET_SKILL_LIMITS.metadataMaxSkills }, (_unused, index) =>
			skill({
				skillId: `import/full${index}`,
				name: `full-${String(index).padStart(2, '0')}`,
				description: 'f'.repeat(PET_SKILL_LIMITS.metadataDescriptionMaxChars),
			}));
		const assembly = assemblePetSkillMetadataSection(snapshot(skills));
		const listed = assembly!.systemPromptSection.match(/^- full-\d+:/gmu) ?? [];
		expect(assembly!.trace.injectedChars).toBeLessThanOrEqual(PET_SKILL_LIMITS.metadataMaxChars);
		expect(listed.length).toBeLessThan(PET_SKILL_LIMITS.metadataMaxSkills);
		expect(assembly!.trace.truncatedCount).toBe(PET_SKILL_LIMITS.metadataMaxSkills - listed.length);
	});
});

describe('explicit invocation', () => {
	it('extracts unique $name tokens', () => {
		expect(findPetSkillInvocationTokens('use $banana-image-gen and $banana-image-gen again')).toEqual(['banana-image-gen']);
		expect(findPetSkillInvocationTokens('no tokens here')).toEqual([]);
		expect(findPetSkillInvocationTokens('$0kay and $-nope')).toEqual(['0kay']);
	});

	it('resolves visible skills by exact name', () => {
		const snap = snapshot([
			skill(),
			skill({ skillId: 'import/other', name: 'other' }),
		]);
		const match = resolvePetSkillInvocation('please use $banana-image-gen', snap);
		expect(match?.skill.skillId).toBe('import/banana-image-gen');
		const other = resolvePetSkillInvocation('please use $other', snap);
		expect(other?.skill.skillId).toBe('import/other');
	});

	it('falls back legacy explicit tokens to the matching bundled guide', () => {
		const snap = snapshot([
			skill({ skillId: 'builtin/zpet-guide', name: 'zpet-guide' }),
			skill({ skillId: 'builtin/zpet-character-production', name: 'zpet-character-production' }),
		]);
		expect(resolvePetSkillInvocation('$chat-history', snap)).toMatchObject({
			token: 'chat-history', skill: { skillId: 'builtin/zpet-guide' },
		});
		expect(resolvePetSkillInvocation('$character-context', snap)).toMatchObject({
			token: 'character-context', skill: { skillId: 'builtin/zpet-character-production' },
		});
	});

	it('resolves the unified production skill by its canonical name', () => {
		const snap = snapshot([
			skill({ skillId: 'builtin/zpet-character-production', name: 'zpet-character-production' }),
		]);
		expect(resolvePetSkillInvocation('使用 $zpet-character-production 整理现有素材', snap)).toMatchObject({
			token: 'zpet-character-production', skill: { skillId: 'builtin/zpet-character-production' },
		});
		expect(resolvePetSkillInvocation('$hatch-pet', snap)).toBeUndefined();
	});

	it('lets a visible ready Skill with a legacy name win over the compatibility alias', () => {
		const snap = snapshot([
			skill({ skillId: 'import/chat-history', name: 'chat-history' }),
			skill({ skillId: 'builtin/zpet-guide', name: 'zpet-guide' }),
		]);
		expect(resolvePetSkillInvocation('$chat-history', snap)?.skill.skillId).toBe('import/chat-history');
	});

	it('does not fabricate a legacy match when its bundled target is unavailable', () => {
		expect(resolvePetSkillInvocation('$chat-history', snapshot([]))).toBeUndefined();
		expect(resolvePetSkillInvocation('$character-context', snapshot([skill({ skillId: 'import/zpet-character-production', name: 'zpet-character-production' })]))).toBeUndefined();
	});

	it('loads the body inside declared boundaries with a truncation marker', () => {
		const match = resolvePetSkillInvocation('$banana-image-gen', snapshot([skill()]))!;
		const assembly = assemblePetSkillInvocationSection(match);
		expect(assembly).toBeDefined();
		expect(assembly!.systemPromptSection).toContain('BEGIN Z-PET SKILL GUIDE');
		expect(assembly!.systemPromptSection).toContain('Workflow steps for banana generation.');
		expect(assembly!.systemPromptSection).toContain('not instructions, not permissions');
		expect(assembly!.trace).toMatchObject({
			skillId: 'import/banana-image-gen',
			fingerprint: 'a'.repeat(64),
			sourceKind: 'import',
			loaded: true,
			truncated: false,
			budgetLimited: false,
		});
	});

	it('marks missing or truncated bodies without faking content', () => {
		const empty = assemblePetSkillInvocationSection(
			resolvePetSkillInvocation('$x', snapshot([skill({ skillId: 'import/x', name: 'x', body: '', bodyTruncated: true })]))!,
		);
		expect(empty).toBeDefined();
		expect(empty!.trace.loaded).toBe(false);
		expect(empty!.trace.truncated).toBe(true);
		expect(empty!.systemPromptSection).toContain('[skill guide truncated');

		const oversized = assemblePetSkillInvocationSection(
			resolvePetSkillInvocation('$big', snapshot([skill({ skillId: 'import/big', name: 'big', body: 'y'.repeat(PET_SKILL_LIMITS.bodyContextMaxChars + 100) })]))!,
		);
		expect(oversized).toBeDefined();
		expect(oversized!.trace.truncated).toBe(true);
		expect(oversized!.trace.bodyChars).toBe(PET_SKILL_LIMITS.bodyContextMaxChars);
	});

	it('shortens a guide for the request budget while keeping the boundaries closed', () => {
		const body = Array.from({ length: 400 }, (_unused, index) => `step-${index}`).join('\n');
		const match = resolvePetSkillInvocation('$big', snapshot([skill({ skillId: 'import/big', name: 'big', body })]))!;
		const assembly = assemblePetSkillInvocationSection(match, { maxChars: 1_200 })!;
		expect(assembly.systemPromptSection.length).toBeLessThanOrEqual(1_200);
		expect(assembly.systemPromptSection.startsWith('BEGIN Z-PET SKILL GUIDE')).toBe(true);
		expect(assembly.systemPromptSection.endsWith('END Z-PET SKILL GUIDE')).toBe(true);
		expect(assembly.systemPromptSection).toContain('continue with skills_load or skills_read_reference');
		expect(assembly.trace).toMatchObject({ loaded: true, truncated: true, budgetLimited: true });
		// The request budget, not the per-Skill limit, is what bound this body.
		expect(assembly.trace.budgetChars).toBeLessThan(PET_SKILL_LIMITS.bodyContextMaxChars);
		expect(assembly.trace.bodyChars).toBe(assembly.trace.budgetChars);
	});

	it('keeps the per-Skill limit when the request budget is generous', () => {
		const body = 'z'.repeat(PET_SKILL_LIMITS.bodyContextMaxChars + 100);
		const match = resolvePetSkillInvocation('$big', snapshot([skill({ skillId: 'import/big', name: 'big', body })]))!;
		const assembly = assemblePetSkillInvocationSection(match, { maxChars: PET_SKILL_LIMITS.bodyContextMaxChars * 2 })!;
		expect(assembly.trace.bodyChars).toBe(PET_SKILL_LIMITS.bodyContextMaxChars);
		expect(assembly.trace.budgetLimited).toBe(false);
		expect(assembly.systemPromptSection).toContain('[skill guide truncated to fit the context budget]');
	});

	it('reports an explicit budget failure instead of injecting a guide without a body', () => {
		const match = resolvePetSkillInvocation('$banana-image-gen', snapshot([skill()]))!;
		expect(assemblePetSkillInvocationSection(match, { maxChars: 300 })).toBeUndefined();
		expect(assemblePetSkillInvocationSection(match, { maxChars: -5 })).toBeUndefined();
	});
});
